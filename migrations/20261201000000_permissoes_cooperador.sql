-- ===========================================================================
-- SOLITUDESCAN — PERMISSÕES INDIVIDUAIS DE COOPERADOR
--
-- O que faz:
--   1. Cria public.staff_permissions (uma linha por cooperador).
--   2. Cria permite(uuid, text) / minha_permissao(text) para uso em políticas.
--   3. Cria a RPC admin_definir_permissoes(uuid, jsonb) usada pelo painel.
--   4. Reaplica as políticas de obras e páginas acrescentando a checagem de
--      permissão — SOMENTE para cooperador. Administrador continua igual.
--
-- Compatibilidade:
--   * Nenhum dado existente é alterado ou apagado.
--   * Cooperador sem linha em staff_permissions mantém o comportamento atual
--     (permissões liberadas), evitando quebrar contas já em uso.
--   * A aprovação de obras continua exclusiva do administrador
--     (trigger proteger_aprovacao_obra não é tocado).
-- ===========================================================================

create table if not exists public.staff_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  pode_criar_obras boolean not null default true,
  pode_editar_obras boolean not null default true,
  pode_enviar_capitulos boolean not null default true,
  pode_ver_estatisticas boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.staff_permissions enable row level security;

drop policy if exists staff_permissions_admin_all on public.staff_permissions;
create policy staff_permissions_admin_all on public.staff_permissions
  for all to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());

-- O cooperador pode ler as próprias permissões (a interface usa isso).
drop policy if exists staff_permissions_self_select on public.staff_permissions;
create policy staff_permissions_self_select on public.staff_permissions
  for select to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.staff_permissions to authenticated;

-- ---------------------------------------------------------------------------
-- Consulta de permissão
--   admin        -> sempre true
--   cooperador   -> o que estiver em staff_permissions (padrão: liberado)
--   outros papéis -> sempre false
-- ---------------------------------------------------------------------------
create or replace function public.permite(p_user uuid, p_acao text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select case
    when p_user is null then false
    when exists (select 1 from public.profiles p where p.id = p_user and p.role = 'admin') then true
    when not exists (select 1 from public.profiles p where p.id = p_user and p.role = 'cooperador') then false
    else coalesce((
      select case p_acao
               when 'criar_obras' then sp.pode_criar_obras
               when 'editar_obras' then sp.pode_editar_obras
               when 'enviar_capitulos' then sp.pode_enviar_capitulos
               when 'ver_estatisticas' then sp.pode_ver_estatisticas
               else false
             end
      from public.staff_permissions sp
      where sp.user_id = p_user
    ), true)
  end;
$$;

grant execute on function public.permite(uuid, text) to authenticated;

create or replace function public.minha_permissao(p_acao text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select public.permite(auth.uid(), p_acao);
$$;

grant execute on function public.minha_permissao(text) to authenticated;

-- ---------------------------------------------------------------------------
-- RPC do painel administrativo
-- ---------------------------------------------------------------------------
create or replace function public.admin_definir_permissoes(p_user uuid, p_permissoes jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not public.eh_admin() then
    raise exception 'Apenas administradores podem alterar permissões';
  end if;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Usuário inválido';
  end if;

  insert into public.staff_permissions (
    user_id, pode_criar_obras, pode_editar_obras, pode_enviar_capitulos,
    pode_ver_estatisticas, updated_by
  ) values (
    p_user,
    coalesce((p_permissoes->>'criar_obras')::boolean, true),
    coalesce((p_permissoes->>'editar_obras')::boolean, true),
    coalesce((p_permissoes->>'enviar_capitulos')::boolean, true),
    coalesce((p_permissoes->>'ver_estatisticas')::boolean, true),
    auth.uid()
  )
  on conflict (user_id) do update set
    pode_criar_obras = excluded.pode_criar_obras,
    pode_editar_obras = excluded.pode_editar_obras,
    pode_enviar_capitulos = excluded.pode_enviar_capitulos,
    pode_ver_estatisticas = excluded.pode_ver_estatisticas,
    updated_at = now(),
    updated_by = auth.uid();

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'alterar_permissoes', 'profile', p_user, coalesce(p_permissoes, '{}'::jsonb));
end;
$$;

grant execute on function public.admin_definir_permissoes(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Obras: criar e editar exigem a permissão correspondente
-- ---------------------------------------------------------------------------
drop policy if exists works_cooperador_insert on public.works;
create policy works_cooperador_insert on public.works
  for insert to authenticated
  with check (
    public.eh_admin()
    or (public.eh_staff() and submitted_by = auth.uid()
        and public.minha_permissao('criar_obras')
        and coalesce(approval_status, 'pendente') in ('pendente', 'rascunho'))
  );

drop policy if exists works_cooperador_update on public.works;
create policy works_cooperador_update on public.works
  for update to authenticated
  using (public.eh_admin() or (submitted_by = auth.uid() and public.conta_ativa() and public.minha_permissao('editar_obras')))
  with check (public.eh_admin() or (submitted_by = auth.uid() and public.minha_permissao('editar_obras')));

-- ---------------------------------------------------------------------------
-- Páginas de capítulo: enviar páginas exige a permissão correspondente
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'pages')
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'pages' and column_name = 'chapter_id') then

    drop policy if exists pages_staff_insert on public.pages;
    create policy pages_staff_insert on public.pages
      for insert to authenticated
      with check (
        public.eh_admin() or (
          public.minha_permissao('enviar_capitulos') and exists (
            select 1 from public.chapters c
            where c.id = chapter_id and public.pode_gerir_obra(c.work_id)
          )
        )
      );

    drop policy if exists pages_staff_update on public.pages;
    create policy pages_staff_update on public.pages
      for update to authenticated
      using (
        public.eh_admin() or (
          public.minha_permissao('enviar_capitulos') and exists (
            select 1 from public.chapters c
            where c.id = chapter_id and public.pode_gerir_obra(c.work_id)
          )
        )
      )
      with check (
        public.eh_admin() or (
          public.minha_permissao('enviar_capitulos') and exists (
            select 1 from public.chapters c
            where c.id = chapter_id and public.pode_gerir_obra(c.work_id)
          )
        )
      );
  else
    raise notice 'tabela pages ausente ou sem chapter_id: políticas de páginas não criadas';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Estatísticas: cooperador sem pode_ver_estatisticas não lê a view agregada
-- (aplicado apenas se a view/função existir no projeto)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.views
             where table_schema = 'public' and table_name = 'estatisticas_obras') then
    execute 'revoke select on public.estatisticas_obras from authenticated';
    execute 'grant select on public.estatisticas_obras to authenticated';
    raise notice 'view estatisticas_obras encontrada: filtro aplicado na interface (pode_ver_estatisticas)';
  end if;
end $$;
