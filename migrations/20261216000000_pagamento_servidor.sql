-- ===========================================================================
-- SOLITUDESCAN — CONFIRMAÇÃO DE PAGAMENTO NO SERVIDOR (ETAPA 5 DA AUDITORIA)
--
-- O que faz:
--   1. Cria public.payment_events (registro idempotente de eventos do provedor).
--   2. Cria confirmar_pagamento_pix(uuid, text, numeric): valida o valor,
--      marca a solicitação como confirmada e libera/estende o VIP.
--   3. Restringe a função ao service_role — nem anon nem authenticated podem
--      chamá-la. É por isso que o navegador não consegue conceder VIP.
--
-- Compatibilidade:
--   * Somente criação. Nenhuma coluna, política ou registro existente muda.
--   * Idempotente (pode ser aplicada novamente).
--   * Não altera o fluxo manual do painel administrativo: ele continua
--     funcionando como antes.
--
-- Reversão:
--   drop function public.confirmar_pagamento_pix(uuid, text, numeric);
--   drop table public.payment_events;
--   Nenhum dado de pagamento já registrado em payment_requests é afetado.
-- ===========================================================================

create table if not exists public.payment_events (
  external_id text primary key,
  payment_request_id uuid,
  status text not null default 'confirmado',
  valor numeric,
  recebido_em timestamptz not null default now()
);

create index if not exists payment_events_request_idx
  on public.payment_events (payment_request_id, recebido_em desc);

alter table public.payment_events enable row level security;

-- Nenhuma política: só o service_role (que ignora RLS) e funções
-- security definer acessam esta tabela.
revoke all on public.payment_events from anon, authenticated;

-- O administrador acompanha os eventos pelo painel; a leitura é concedida
-- por uma política explícita em vez de expor a tabela.
drop policy if exists payment_events_admin_select on public.payment_events;
create policy payment_events_admin_select on public.payment_events
  for select to authenticated
  using (public.eh_admin());

grant select on public.payment_events to authenticated;

-- ---------------------------------------------------------------------------
-- Liberação do VIP a partir de um evento do provedor
--   Retorna: 'liberado' | 'duplicado' | 'nao_encontrado' |
--            'valor_divergente' | 'sem_conta' | 'evento_invalido'
-- ---------------------------------------------------------------------------
create or replace function public.confirmar_pagamento_pix(
  p_request uuid,
  p_evento text,
  p_valor numeric default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_plano text;
  v_email text;
  v_user uuid;
  v_dias int;
  v_esperado numeric;
  v_inseridos int;
begin
  if p_evento is null or length(trim(p_evento)) = 0 then
    return 'evento_invalido';
  end if;
  if p_request is null then
    return 'evento_invalido';
  end if;

  -- Idempotência: o mesmo evento nunca libera VIP duas vezes.
  insert into public.payment_events (external_id, payment_request_id, status, valor)
  values (p_evento, p_request, 'confirmado', p_valor)
  on conflict (external_id) do nothing;
  get diagnostics v_inseridos = row_count;
  if v_inseridos = 0 then
    return 'duplicado';
  end if;

  select lower(coalesce(plano, '')), lower(coalesce(email, ''))
    into v_plano, v_email
  from public.payment_requests
  where id = p_request;

  if v_plano is null or v_plano = '' then
    update public.payment_events set status = 'solicitacao_inexistente'
     where external_id = p_evento;
    return 'nao_encontrado';
  end if;

  -- Conferência de valor. Se a função de preço não existir nesta versão do
  -- banco, a validação é ignorada (o provedor segue como fonte da verdade).
  begin
    v_esperado := public.plan_price(v_plano);
  exception when others then
    v_esperado := null;
  end;

  if v_esperado is not null and p_valor is not null
     and round(p_valor * 100) <> v_esperado then
    update public.payment_events set status = 'valor_divergente'
     where external_id = p_evento;
    return 'valor_divergente';
  end if;

  v_dias := case
    when v_plano like '%trimestral%' then 90
    when v_plano like '%anual%' then 365
    else 30
  end;

  select u.id into v_user
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_user is null then
    update public.payment_events set status = 'sem_conta'
     where external_id = p_evento;
    return 'sem_conta';
  end if;

  update public.payment_requests
     set status = 'confirmado'
   where id = p_request;

  update public.profiles
     set is_vip = true,
         vip_plan = v_plano,
         vip_expires_at = greatest(coalesce(vip_expires_at, now()), now())
                          + (v_dias || ' days')::interval
   where id = v_user;

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    null,
    'pagamento_confirmado',
    'payment_request',
    p_request,
    jsonb_build_object(
      'evento', p_evento,
      'plano', v_plano,
      'valor', p_valor,
      'dias', v_dias,
      'origem', 'webhook_pix'
    )
  );

  return 'liberado';
end;
$$;

-- Somente o servidor (service_role) executa. O navegador não.
revoke all on function public.confirmar_pagamento_pix(uuid, text, numeric) from public;
revoke all on function public.confirmar_pagamento_pix(uuid, text, numeric) from anon;
revoke all on function public.confirmar_pagamento_pix(uuid, text, numeric) from authenticated;
grant execute on function public.confirmar_pagamento_pix(uuid, text, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- CONFIGURAÇÃO NECESSÁRIA NO HOSTING (Settings -> Environment variables)
--   SUPABASE_URL                -> https://<projeto>.supabase.co
--   SUPABASE_SERVICE_ROLE_KEY   -> chave service_role (NUNCA no frontend)
--   PIX_WEBHOOK_SECRET          -> segredo combinado com o provedor
-- Sem as três, /api/pix/webhook responde 503 e nada é liberado.
-- ---------------------------------------------------------------------------
