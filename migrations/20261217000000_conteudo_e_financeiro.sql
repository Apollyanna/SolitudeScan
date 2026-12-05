-- ===========================================================================
-- SOLITUDESCAN — PROTEÇÃO DE CONTEÚDO E CONTROLE FINANCEIRO
-- (itens 1 e 5 do documento de exigências finais)
--
-- O que faz:
--   1. public.content_audit  -> quem criou/editou/removeu obra ou capítulo,
--      com o antes/depois em JSONB. Alimentado por trigger, não pelo cliente.
--   2. public.rights_requests -> autorização de publicação, denúncia de
--      conteúdo e pedido de remoção por titular, com decisão administrativa.
--   3. public.plan_price_history -> histórico de mudanças de preço.
--   4. public.vw_divergencias_vip -> conciliação entre pagamento e VIP.
--   5. public.relatorio_financeiro(intervalo) -> totais por status para o
--      painel administrativo.
--
-- Compatibilidade:
--   * Somente CREATE. Nada de DROP/ALTER em tabela existente.
--   * Toda criação de trigger em works/chapters é condicional: se a tabela não
--     existir nesta instalação, o bloco é ignorado sem erro.
--   * Idempotente (pode ser aplicada novamente).
--
-- Reversão:
--   drop function public.relatorio_financeiro(interval);
--   drop view public.vw_divergencias_vip;
--   drop table public.plan_price_history, public.rights_requests, public.content_audit;
--   drop function public.registrar_auditoria_conteudo();
--   Os triggers caem junto com a função. Nenhum dado de obra/capítulo muda.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. HISTÓRICO DE AUTORIA E ALTERAÇÕES DE CONTEÚDO
-- ---------------------------------------------------------------------------
create table if not exists public.content_audit (
  id bigserial primary key,
  tabela text not null,
  registro_id uuid,
  acao text not null check (acao in ('criado', 'editado', 'removido')),
  actor_id uuid,
  antes jsonb,
  depois jsonb,
  em timestamptz not null default now()
);

create index if not exists content_audit_registro_idx
  on public.content_audit (tabela, registro_id, em desc);
create index if not exists content_audit_em_idx
  on public.content_audit (em desc);

alter table public.content_audit enable row level security;

-- O cliente não escreve auditoria: só o trigger (security definer) grava.
revoke all on public.content_audit from anon, authenticated;
grant select on public.content_audit to authenticated;

drop policy if exists content_audit_admin_select on public.content_audit;
create policy content_audit_admin_select on public.content_audit
  for select to authenticated
  using (public.eh_admin());

create or replace function public.registrar_auditoria_conteudo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_acao text;
  v_antes jsonb;
  v_depois jsonb;
  v_id uuid;
begin
  if tg_op = 'INSERT' then
    v_acao := 'criado';
    v_antes := null;
    v_depois := to_jsonb(new);
    v_id := new.id;
  elsif tg_op = 'UPDATE' then
    v_acao := 'editado';
    v_antes := to_jsonb(old);
    v_depois := to_jsonb(new);
    v_id := new.id;
    -- Nada relevante mudou? Não polui o histórico.
    if v_antes = v_depois then
      return new;
    end if;
  else
    v_acao := 'removido';
    v_antes := to_jsonb(old);
    v_depois := null;
    v_id := old.id;
  end if;

  insert into public.content_audit (tabela, registro_id, acao, actor_id, antes, depois)
  values (tg_table_name, v_id, v_acao, auth.uid(), v_antes, v_depois);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.works') is not null then
    drop trigger if exists works_auditoria on public.works;
    create trigger works_auditoria
      after insert or update or delete on public.works
      for each row execute function public.registrar_auditoria_conteudo();
  end if;

  if to_regclass('public.chapters') is not null then
    drop trigger if exists chapters_auditoria on public.chapters;
    create trigger chapters_auditoria
      after insert or update or delete on public.chapters
      for each row execute function public.registrar_auditoria_conteudo();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. AUTORIZAÇÃO DE PUBLICAÇÃO / DENÚNCIA / REMOÇÃO
-- ---------------------------------------------------------------------------
create table if not exists public.rights_requests (
  id uuid primary key default gen_random_uuid(),
  work_id uuid,
  chapter_id uuid,
  tipo text not null check (tipo in ('autorizacao', 'denuncia', 'remocao')),
  requerente_id uuid,
  requerente_email text,
  requerente_nome text,
  descricao text not null,
  status text not null default 'aberto'
    check (status in ('aberto', 'em_analise', 'deferido', 'indeferido')),
  decisao text,
  decidido_por uuid,
  decidido_em timestamptz,
  criado_em timestamptz not null default now()
);

create index if not exists rights_requests_status_idx
  on public.rights_requests (status, criado_em desc);
create index if not exists rights_requests_work_idx
  on public.rights_requests (work_id);

alter table public.rights_requests enable row level security;

drop policy if exists rights_requests_admin_all on public.rights_requests;
create policy rights_requests_admin_all on public.rights_requests
  for all to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());

-- O titular autenticado vê o próprio pedido; o anônimo só registra via RPC.
drop policy if exists rights_requests_proprio_select on public.rights_requests;
create policy rights_requests_proprio_select on public.rights_requests
  for select to authenticated
  using (requerente_id = auth.uid());

revoke all on public.rights_requests from anon;
grant select on public.rights_requests to authenticated;

-- Registro público (denúncia/remoção) sem exigir login, com limite simples.
create or replace function public.registrar_direitos(
  p_tipo text,
  p_descricao text,
  p_work uuid default null,
  p_chapter uuid default null,
  p_email text default null,
  p_nome text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_id uuid;
  v_recentes int;
begin
  if p_tipo not in ('autorizacao', 'denuncia', 'remocao') then
    raise exception 'tipo invalido' using errcode = '22023';
  end if;
  if p_descricao is null or length(trim(p_descricao)) < 20 then
    raise exception 'descricao muito curta' using errcode = '22023';
  end if;
  if length(p_descricao) > 4000 then
    raise exception 'descricao muito longa' using errcode = '22023';
  end if;

  -- Freio simples contra enxurrada: 5 pedidos por e-mail por hora.
  if p_email is not null then
    select count(*) into v_recentes
    from public.rights_requests
    where lower(requerente_email) = lower(p_email)
      and criado_em > now() - interval '1 hour';
    if v_recentes >= 5 then
      raise exception 'muitas solicitacoes, tente novamente mais tarde'
        using errcode = '22023';
    end if;
  end if;

  insert into public.rights_requests (
    work_id, chapter_id, tipo, requerente_id,
    requerente_email, requerente_nome, descricao
  )
  values (
    p_work, p_chapter, p_tipo, auth.uid(),
    nullif(trim(coalesce(p_email, '')), ''),
    nullif(trim(coalesce(p_nome, '')), ''),
    trim(p_descricao)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.registrar_direitos(text, text, uuid, uuid, text, text) from public;
grant execute on function public.registrar_direitos(text, text, uuid, uuid, text, text)
  to anon, authenticated;

create or replace function public.admin_decidir_direitos(
  p_id uuid,
  p_status text,
  p_decisao text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not public.eh_admin() then
    raise exception 'sem permissao' using errcode = '42501';
  end if;
  if p_status not in ('em_analise', 'deferido', 'indeferido') then
    raise exception 'status invalido' using errcode = '22023';
  end if;

  update public.rights_requests
     set status = p_status,
         decisao = p_decisao,
         decidido_por = auth.uid(),
         decidido_em = now()
   where id = p_id;

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'direitos_decididos', 'rights_request', p_id,
    jsonb_build_object('status', p_status, 'decisao', left(coalesce(p_decisao, ''), 500))
  );

  return true;
end;
$$;

revoke all on function public.admin_decidir_direitos(uuid, text, text) from public;
revoke all on function public.admin_decidir_direitos(uuid, text, text) from anon;
grant execute on function public.admin_decidir_direitos(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. HISTÓRICO DE PREÇOS
-- ---------------------------------------------------------------------------
create table if not exists public.plan_price_history (
  id bigserial primary key,
  plano text not null,
  preco_centavos integer not null,
  dias integer not null,
  ativo boolean not null default true,
  alterado_por uuid,
  em timestamptz not null default now()
);

alter table public.plan_price_history enable row level security;
revoke all on public.plan_price_history from anon;
grant select on public.plan_price_history to authenticated;

drop policy if exists plan_price_history_admin_select on public.plan_price_history;
create policy plan_price_history_admin_select on public.plan_price_history
  for select to authenticated
  using (public.eh_admin());

create or replace function public.registrar_historico_preco()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  insert into public.plan_price_history (plano, preco_centavos, dias, ativo, alterado_por)
  values (new.nome, new.preco_centavos, new.dias, new.ativo, auth.uid());
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.plan_prices') is not null then
    drop trigger if exists plan_prices_historico on public.plan_prices;
    create trigger plan_prices_historico
      after insert or update on public.plan_prices
      for each row execute function public.registrar_historico_preco();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. CONCILIAÇÃO ENTRE PAGAMENTO E VIP
-- ---------------------------------------------------------------------------
do $guard$
declare
  v_ok boolean;
begin
  select count(*) = 6 into v_ok
  from information_schema.columns
  where table_schema = 'public'
    and (
      (table_name = 'payment_requests' and column_name in ('created_at', 'email', 'status', 'valor'))
      or (table_name = 'profiles' and column_name in ('is_vip', 'vip_expires_at'))
    );

  if not v_ok then
    raise notice 'vw_divergencias_vip NAO criada: colunas esperadas ausentes em payment_requests/profiles';
    return;
  end if;

  execute $view$
create or replace view public.vw_divergencias_vip as
select
  'pago_sem_vip' as divergencia,
  pr.id as payment_request_id,
  pr.email,
  pr.plano,
  pr.status,
  pr.created_at
from public.payment_requests pr
left join auth.users u on lower(u.email) = lower(pr.email)
left join public.profiles p on p.id = u.id
where pr.status = 'confirmado'
  and (p.id is null or coalesce(p.is_vip, false) = false
       or p.vip_expires_at is null or p.vip_expires_at < now())
union all
select
  'vip_sem_pagamento' as divergencia,
  null::uuid,
  u.email,
  p.vip_plan,
  'vip_ativo' as status,
  p.vip_expires_at as created_at
from public.profiles p
join auth.users u on u.id = p.id
where coalesce(p.is_vip, false) = true
  and coalesce(p.vip_expires_at, now()) > now()
  and not exists (
    select 1 from public.payment_requests pr
    where lower(pr.email) = lower(u.email)
      and pr.status = 'confirmado'
      and pr.created_at > now() - interval '400 days'
  );
$view$;

  execute 'revoke all on public.vw_divergencias_vip from anon';
end $guard$;

-- ---------------------------------------------------------------------------
-- 5. RELATÓRIO FINANCEIRO DO PAINEL
-- ---------------------------------------------------------------------------
create or replace function public.relatorio_financeiro(p_dias integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_json jsonb;
  v_div int := 0;
begin
  if not public.eh_admin() then
    raise exception 'sem permissao' using errcode = '42501';
  end if;

  -- A view pode não existir em instalações com schema divergente.
  begin
    select count(*) into v_div from public.vw_divergencias_vip;
  exception when undefined_table or insufficient_privilege then
    v_div := 0;
  end;

  select jsonb_build_object(
    'periodo_dias', p_dias,
    'por_status', coalesce((
      select jsonb_object_agg(status, qtd)
      from (
        select coalesce(status, 'sem_status') as status, count(*) as qtd
        from public.payment_requests
        where created_at > now() - (p_dias || ' days')::interval
        group by 1
      ) s
    ), '{}'::jsonb),
    'total_confirmado_centavos', coalesce((
      select sum(round(coalesce(valor, 0) * 100))::bigint
      from public.payment_requests
      where status = 'confirmado'
        and created_at > now() - (p_dias || ' days')::interval
    ), 0),
    'eventos_recebidos', coalesce((
      select count(*) from public.payment_events
      where recebido_em > now() - (p_dias || ' days')::interval
    ), 0),
    'divergencias', v_div
  ) into v_json;

  return v_json;
end;
$$;

revoke all on function public.relatorio_financeiro(integer) from public;
revoke all on function public.relatorio_financeiro(integer) from anon;
grant execute on function public.relatorio_financeiro(integer) to authenticated;
