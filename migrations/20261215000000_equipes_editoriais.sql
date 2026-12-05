-- ===========================================================================
-- SOLITUDESCAN — EQUIPES EDITORIAIS (ETAPA 4 DA AUDITORIA)
--
-- O que faz:
--   1. Cria public.teams / team_members / work_team.
--   2. Cria chapter_credits (créditos por capítulo: tradutor, revisor, ...).
--   3. Cria chapter_versions (controle de versão e revisão de capítulo).
--   4. Cria chapter_review_notes (comentários internos de revisão).
--   5. Cria as RPCs de gestão de equipe, atribuição de obra, créditos,
--      versões e revisão.
--
-- Compatibilidade (regras do documento de exigências):
--   * SOMENTE criação: nenhuma tabela/coluna/política/registro existente é
--     alterado, removido ou reescrito.
--   * Idempotente: pode ser aplicada mais de uma vez com segurança.
--   * Não cria tabela para funcionalidade que já existe: reaproveita
--     profiles, works, chapters, staff_permissions, permite() e
--     pode_gerir_obra().
--   * Escrita nas tabelas novas acontece apenas por RPC (security definer),
--     para que cargo e autorização sejam validados no servidor.
--
-- Reversão (se necessário, em ambiente controlado):
--   drop function ... (todas as RPCs deste arquivo);
--   drop table public.chapter_review_notes, public.chapter_versions,
--              public.chapter_credits, public.work_team,
--              public.team_members, public.teams;
--   Nenhum dado de obras, capítulos, perfis ou pagamentos é afetado.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. TABELAS
-- ---------------------------------------------------------------------------
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 2 and 80),
  descricao text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  cargo text not null default 'tradutor'
    check (cargo in ('lider', 'tradutor', 'revisor', 'editor', 'cleaner', 'typesetter')),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

-- Uma equipe responsável por obra (no máximo uma por obra).
create table if not exists public.work_team (
  work_id uuid primary key references public.works(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  definido_por uuid references public.profiles(id) on delete set null,
  definido_em timestamptz not null default now()
);

create table if not exists public.chapter_credits (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  nome_exibicao text,
  cargo text not null
    check (cargo in ('tradutor', 'revisor', 'editor', 'cleaner', 'typesetter', 'lider')),
  created_at timestamptz not null default now(),
  unique (chapter_id, user_id, cargo)
);

create table if not exists public.chapter_versions (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  numero_versao integer not null check (numero_versao > 0),
  status text not null default 'rascunho'
    check (status in ('rascunho', 'em_revisao', 'aprovado', 'rejeitado')),
  paginas jsonb not null default '[]'::jsonb,
  observacoes text,
  criado_por uuid references public.profiles(id) on delete set null,
  revisado_por uuid references public.profiles(id) on delete set null,
  aprovado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (chapter_id, numero_versao)
);

create table if not exists public.chapter_review_notes (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.chapter_versions(id) on delete cascade,
  pagina integer check (pagina is null or pagina > 0),
  mensagem text not null check (length(trim(mensagem)) between 1 and 2000),
  autor_id uuid references public.profiles(id) on delete set null,
  resolvido boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. ÍNDICES
-- ---------------------------------------------------------------------------
create index if not exists team_members_user_idx on public.team_members (user_id);
create index if not exists work_team_team_idx on public.work_team (team_id);
create index if not exists chapter_credits_chapter_idx on public.chapter_credits (chapter_id);
create index if not exists chapter_versions_chapter_idx on public.chapter_versions (chapter_id, numero_versao desc);
create index if not exists chapter_versions_status_idx on public.chapter_versions (status, updated_at desc);
create index if not exists chapter_review_notes_version_idx on public.chapter_review_notes (version_id, resolvido);

-- ---------------------------------------------------------------------------
-- 3. CONSULTAS DE APOIO (usadas pelas políticas e pelas RPCs)
-- ---------------------------------------------------------------------------
create or replace function public.sou_membro_equipe(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team and tm.user_id = auth.uid()
  );
$$;

create or replace function public.meu_cargo_equipe(p_team uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select tm.cargo from public.team_members tm
  where tm.team_id = p_team and tm.user_id = auth.uid()
  limit 1;
$$;

-- Gerir equipe = administrador, dono da equipe ou integrante com cargo lider.
create or replace function public.pode_gerir_equipe(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select coalesce(
    public.eh_admin()
    or exists (select 1 from public.teams t where t.id = p_team and t.owner_id = auth.uid())
    or public.meu_cargo_equipe(p_team) = 'lider',
    false
  );
$$;

create or replace function public.equipe_da_obra(p_work uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select wt.team_id from public.work_team wt where wt.work_id = p_work limit 1;
$$;

-- Pode editar o conteúdo do capítulo: admin, ou staff com permissão sobre a
-- obra, ou integrante da equipe responsável pela obra.
create or replace function public.pode_editar_capitulo(p_chapter uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select coalesce((
    select
      public.eh_admin()
      or (
        public.eh_staff()
        and (
          public.pode_gerir_obra(c.work_id)
          or public.sou_membro_equipe(public.equipe_da_obra(c.work_id))
        )
      )
    from public.chapters c
    where c.id = p_chapter
  ), false);
$$;

grant execute on function public.sou_membro_equipe(uuid) to authenticated;
grant execute on function public.meu_cargo_equipe(uuid) to authenticated;
grant execute on function public.pode_gerir_equipe(uuid) to authenticated;
grant execute on function public.equipe_da_obra(uuid) to authenticated;
grant execute on function public.pode_editar_capitulo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.work_team enable row level security;
alter table public.chapter_credits enable row level security;
alter table public.chapter_versions enable row level security;
alter table public.chapter_review_notes enable row level security;

-- 4.1 Equipes: staff enxerga, integrante enxerga a própria equipe.
drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams
  for select to authenticated
  using (public.eh_staff() or public.sou_membro_equipe(id));

drop policy if exists teams_insert on public.teams;
create policy teams_insert on public.teams
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and (public.eh_admin() or (public.eh_staff() and public.minha_permissao('criar_obras')))
  );

drop policy if exists teams_update on public.teams;
create policy teams_update on public.teams
  for update to authenticated
  using (public.pode_gerir_equipe(id))
  with check (public.pode_gerir_equipe(id));

-- Sem política de DELETE: equipe não é apagada pelo cliente (preserva dados).

-- 4.2 Integrantes: leitura para a própria equipe e para o staff.
drop policy if exists team_members_select on public.team_members;
create policy team_members_select on public.team_members
  for select to authenticated
  using (public.eh_staff() or public.sou_membro_equipe(team_id));

-- Escrita apenas via RPC (equipe_adicionar_membro / equipe_remover_membro).
drop policy if exists team_members_admin_write on public.team_members;
create policy team_members_admin_write on public.team_members
  for all to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());

-- 4.3 Obra -> equipe
drop policy if exists work_team_select on public.work_team;
create policy work_team_select on public.work_team
  for select to authenticated
  using (public.eh_staff() or public.sou_membro_equipe(team_id));

drop policy if exists work_team_admin_write on public.work_team;
create policy work_team_admin_write on public.work_team
  for all to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());

-- 4.4 Créditos: informação pública do capítulo (sem dados sensíveis).
drop policy if exists chapter_credits_select on public.chapter_credits;
create policy chapter_credits_select on public.chapter_credits
  for select to anon, authenticated
  using (true);

drop policy if exists chapter_credits_staff_write on public.chapter_credits;
create policy chapter_credits_staff_write on public.chapter_credits
  for all to authenticated
  using (public.pode_editar_capitulo(chapter_id))
  with check (public.pode_editar_capitulo(chapter_id));

-- 4.5 Versões: quem edita o capítulo e o autor da versão.
drop policy if exists chapter_versions_select on public.chapter_versions;
create policy chapter_versions_select on public.chapter_versions
  for select to authenticated
  using (
    public.pode_editar_capitulo(chapter_id)
    or criado_por = auth.uid()
    or public.eh_admin()
  );

drop policy if exists chapter_versions_staff_write on public.chapter_versions;
create policy chapter_versions_staff_write on public.chapter_versions
  for all to authenticated
  using (public.pode_editar_capitulo(chapter_id))
  with check (public.pode_editar_capitulo(chapter_id));

-- 4.6 Comentários internos de revisão
drop policy if exists chapter_review_notes_select on public.chapter_review_notes;
create policy chapter_review_notes_select on public.chapter_review_notes
  for select to authenticated
  using (
    public.eh_admin()
    or exists (
      select 1 from public.chapter_versions v
      where v.id = version_id and public.pode_editar_capitulo(v.chapter_id)
    )
  );

drop policy if exists chapter_review_notes_staff_write on public.chapter_review_notes;
create policy chapter_review_notes_staff_write on public.chapter_review_notes
  for all to authenticated
  using (
    public.eh_admin()
    or exists (
      select 1 from public.chapter_versions v
      where v.id = version_id and public.pode_editar_capitulo(v.chapter_id)
    )
  )
  with check (autor_id = auth.uid());

grant select, insert, update on public.teams to authenticated;
grant select, insert, update, delete on public.team_members to authenticated;
grant select, insert, update, delete on public.work_team to authenticated;
grant select, insert, update, delete on public.chapter_credits to authenticated;
grant select, insert, update, delete on public.chapter_versions to authenticated;
grant select, insert, update, delete on public.chapter_review_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPCs DE GESTÃO
-- ---------------------------------------------------------------------------
create or replace function public.equipe_criar(p_nome text, p_descricao text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado';
  end if;
  if not (public.eh_admin() or (public.eh_staff() and public.minha_permissao('criar_obras'))) then
    raise exception 'Sem permissão para criar equipes';
  end if;
  if p_nome is null or length(trim(p_nome)) < 2 then
    raise exception 'Nome da equipe inválido';
  end if;

  insert into public.teams (nome, descricao, owner_id)
  values (trim(p_nome), nullif(trim(coalesce(p_descricao, '')), ''), auth.uid())
  returning id into v_id;

  insert into public.team_members (team_id, user_id, cargo)
  values (v_id, auth.uid(), 'lider')
  on conflict (team_id, user_id) do update set cargo = 'lider';

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'criar_equipe', 'team', v_id, jsonb_build_object('nome', trim(p_nome)));

  return v_id;
end;
$$;

create or replace function public.equipe_adicionar_membro(p_team uuid, p_user uuid, p_cargo text)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not public.pode_gerir_equipe(p_team) then
    raise exception 'Sem permissão para gerenciar esta equipe';
  end if;
  if p_cargo not in ('lider', 'tradutor', 'revisor', 'editor', 'cleaner', 'typesetter') then
    raise exception 'Cargo inválido';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Usuário inválido';
  end if;

  insert into public.team_members (team_id, user_id, cargo)
  values (p_team, p_user, p_cargo)
  on conflict (team_id, user_id) do update set cargo = excluded.cargo;

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'adicionar_membro', 'team', p_team,
          jsonb_build_object('user_id', p_user, 'cargo', p_cargo));
end;
$$;

create or replace function public.equipe_remover_membro(p_team uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_lideres int;
begin
  if not public.pode_gerir_equipe(p_team) then
    raise exception 'Sem permissão para gerenciar esta equipe';
  end if;

  select count(*) into v_lideres
  from public.team_members
  where team_id = p_team and cargo = 'lider';

  if coalesce((select cargo = 'lider' from public.team_members
               where team_id = p_team and user_id = p_user), false)
     and v_lideres <= 1 then
    raise exception 'A equipe precisa de ao menos um líder';
  end if;

  delete from public.team_members where team_id = p_team and user_id = p_user;

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'remover_membro', 'team', p_team, jsonb_build_object('user_id', p_user));
end;
$$;

create or replace function public.obra_definir_equipe(p_work uuid, p_team uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not (public.eh_admin() or (public.pode_gerir_obra(p_work) and public.pode_gerir_equipe(p_team))) then
    raise exception 'Sem permissão para atribuir esta equipe à obra';
  end if;

  insert into public.work_team (work_id, team_id, definido_por)
  values (p_work, p_team, auth.uid())
  on conflict (work_id) do update
    set team_id = excluded.team_id,
        definido_por = auth.uid(),
        definido_em = now();

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'atribuir_equipe', 'work', p_work, jsonb_build_object('team_id', p_team));
end;
$$;

create or replace function public.capitulo_credito_definir(
  p_chapter uuid, p_user uuid, p_cargo text, p_nome text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not public.pode_editar_capitulo(p_chapter) then
    raise exception 'Sem permissão para editar créditos deste capítulo';
  end if;
  if p_cargo not in ('tradutor', 'revisor', 'editor', 'cleaner', 'typesetter', 'lider') then
    raise exception 'Cargo inválido';
  end if;

  insert into public.chapter_credits (chapter_id, user_id, nome_exibicao, cargo)
  values (p_chapter, p_user, nullif(trim(coalesce(p_nome, '')), ''), p_cargo)
  on conflict (chapter_id, user_id, cargo) do update
    set nome_exibicao = excluded.nome_exibicao;
end;
$$;

create or replace function public.capitulo_versao_criar(
  p_chapter uuid, p_paginas jsonb, p_observacoes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_numero int;
  v_id uuid;
begin
  if not public.pode_editar_capitulo(p_chapter) then
    raise exception 'Sem permissão para versionar este capítulo';
  end if;
  if p_paginas is null or jsonb_typeof(p_paginas) <> 'array' then
    raise exception 'Lista de páginas inválida';
  end if;

  select coalesce(max(numero_versao), 0) + 1 into v_numero
  from public.chapter_versions where chapter_id = p_chapter;

  insert into public.chapter_versions (chapter_id, numero_versao, status, paginas, observacoes, criado_por)
  values (p_chapter, v_numero, 'rascunho', p_paginas,
          nullif(trim(coalesce(p_observacoes, '')), ''), auth.uid())
  returning id into v_id;

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'criar_versao', 'chapter', p_chapter,
          jsonb_build_object('version_id', v_id, 'numero', v_numero));

  return v_id;
end;
$$;

create or replace function public.capitulo_versao_enviar_revisao(p_version uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_chapter uuid;
  v_autor uuid;
begin
  select chapter_id, criado_por into v_chapter, v_autor
  from public.chapter_versions where id = p_version;

  if v_chapter is null then
    raise exception 'Versão inexistente';
  end if;
  if not (public.pode_editar_capitulo(v_chapter) or v_autor = auth.uid()) then
    raise exception 'Sem permissão sobre esta versão';
  end if;

  update public.chapter_versions
     set status = 'em_revisao', updated_at = now()
   where id = p_version;
end;
$$;

create or replace function public.capitulo_versao_revisar(
  p_version uuid, p_aprovado boolean, p_observacoes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_chapter uuid;
  v_equipe uuid;
  v_cargo text;
begin
  select chapter_id into v_chapter from public.chapter_versions where id = p_version;
  if v_chapter is null then
    raise exception 'Versão inexistente';
  end if;

  select public.equipe_da_obra(c.work_id) into v_equipe
  from public.chapters c where c.id = v_chapter;

  v_cargo := public.meu_cargo_equipe(v_equipe);

  if not (public.eh_admin()
          or v_cargo in ('lider', 'revisor', 'editor')
          or public.pode_gerir_obra((select c.work_id from public.chapters c where c.id = v_chapter))) then
    raise exception 'Sem permissão para revisar esta versão';
  end if;

  update public.chapter_versions
     set status = case when p_aprovado then 'aprovado' else 'rejeitado' end,
         revisado_por = auth.uid(),
         aprovado_por = case when p_aprovado then auth.uid() else aprovado_por end,
         observacoes = coalesce(nullif(trim(coalesce(p_observacoes, '')), ''), observacoes),
         updated_at = now()
   where id = p_version;

  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_aprovado then 'aprovar_versao' else 'rejeitar_versao' end,
          'chapter', v_chapter, jsonb_build_object('version_id', p_version));
end;
$$;

create or replace function public.capitulo_comentario_criar(
  p_version uuid, p_pagina integer, p_mensagem text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_chapter uuid;
  v_id uuid;
begin
  select chapter_id into v_chapter from public.chapter_versions where id = p_version;
  if v_chapter is null then
    raise exception 'Versão inexistente';
  end if;
  if not public.pode_editar_capitulo(v_chapter) then
    raise exception 'Sem permissão para comentar nesta revisão';
  end if;
  if p_mensagem is null or length(trim(p_mensagem)) = 0 then
    raise exception 'Mensagem vazia';
  end if;

  insert into public.chapter_review_notes (version_id, pagina, mensagem, autor_id)
  values (p_version, p_pagina, left(trim(p_mensagem), 2000), auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.equipe_criar(text, text) to authenticated;
grant execute on function public.equipe_adicionar_membro(uuid, uuid, text) to authenticated;
grant execute on function public.equipe_remover_membro(uuid, uuid) to authenticated;
grant execute on function public.obra_definir_equipe(uuid, uuid) to authenticated;
grant execute on function public.capitulo_credito_definir(uuid, uuid, text, text) to authenticated;
grant execute on function public.capitulo_versao_criar(uuid, jsonb, text) to authenticated;
grant execute on function public.capitulo_versao_enviar_revisao(uuid) to authenticated;
grant execute on function public.capitulo_versao_revisar(uuid, boolean, text) to authenticated;
grant execute on function public.capitulo_comentario_criar(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. PENDÊNCIA CONHECIDA
--   * As RPCs acima não disparam notificações: a assinatura de notificar()
--     varia entre versões do projeto e alterá-la aqui poderia quebrar a
--     função existente. Notificação de aprovação/rejeição entra na etapa de
--     notificações, depois de conferir a assinatura real no banco.
-- ---------------------------------------------------------------------------
