-- SolitudeScan — etapa s7: segurança da conta
--
-- Objetivos (todos idempotentes e sem operação destrutiva):
--   1. O titular passa a ler o próprio log de segurança (security_events).
--   2. Solicitação de exclusão de conta feita por RPC: o servidor usa auth.uid()
--      em vez de confiar no user_id enviado pelo cliente.
--   3. Índice de apoio para a listagem do log por usuário.
--
-- Nada é apagado aqui: a exclusão efetiva continua sendo um processo
-- administrativo auditado (a tabela account_deletion_requests já existe).

-- ============================================================
-- 1) Leitura do próprio log de segurança
-- ============================================================

alter table if exists public.security_events enable row level security;

create index if not exists security_events_user_created_idx
  on public.security_events (user_id, created_at desc);

-- O log é gravado apenas por public.log_security_event (security definer),
-- portanto não concedemos insert/update/delete ao cliente.
revoke insert, update, delete, truncate on public.security_events from anon, authenticated;
grant select on public.security_events to authenticated;

drop policy if exists security_events_self_read on public.security_events;
create policy security_events_self_read
  on public.security_events for select to authenticated
  using (user_id = auth.uid());

-- ============================================================
-- 2) Pedido de exclusão feito pelo titular autenticado
-- ============================================================

create or replace function public.solicitar_exclusao_conta()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_pedido uuid;
begin
  if v_user is null then
    raise exception 'autenticacao obrigatoria' using errcode = '28000';
  end if;

  -- Idempotente: se já existe pedido pendente, devolve o mesmo registro.
  select id into v_pedido
  from public.account_deletion_requests
  where user_id = v_user
    and status = 'pending'
  order by requested_at desc
  limit 1;

  if v_pedido is null then
    insert into public.account_deletion_requests (user_id, requested_at, status)
    values (v_user, now(), 'pending')
    returning id into v_pedido;
  end if;

  insert into public.security_events (user_id, event, detail)
  values (v_user, 'exclusao_solicitada', jsonb_build_object('pedido_id', v_pedido));

  return v_pedido;
end;
$$;

revoke all on function public.solicitar_exclusao_conta() from public;
grant execute on function public.solicitar_exclusao_conta() to authenticated;

-- ============================================================
-- 3) Verificação rápida (executar manualmente após aplicar)
-- ============================================================
-- select relname, relrowsecurity from pg_class where relname = 'security_events';
-- select polname from pg_policy where polrelid = 'public.security_events'::regclass;
-- select proname from pg_proc where proname = 'solicitar_exclusao_conta';
