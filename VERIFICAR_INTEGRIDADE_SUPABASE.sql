-- ===========================================================================
-- SOLITUDESCAN — VERIFICAÇÃO DE INTEGRIDADE DO BANCO (SOMENTE LEITURA)
--
-- Como usar:
--   Supabase -> SQL Editor -> cole este arquivo inteiro -> Run
--   Leia a aba "Messages" (NOTICE) e a última consulta (tabela de resultado).
--
-- Garantias:
--   * Nenhum INSERT/UPDATE/DELETE/ALTER/DROP. Apenas SELECT e RAISE NOTICE.
--   * Seguro para rodar em produção e quantas vezes quiser.
--   * Não cria tabela, função ou objeto temporário permanente.
--
-- O que verifica:
--   A. Estrutura: RLS, políticas, funções, índices de chave estrangeira.
--   B. Colunas esperadas pelo frontend (detecta divergência de schema).
--   C. Integridade de dados: registros órfãos e inconsistências.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- A. ESTRUTURA
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_total int := 0;
begin
  raise notice '--- A. ESTRUTURA ---';

  for r in
    select c.relname as tabela
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    order by c.relname
  loop
    raise notice 'SEM RLS: public.%', r.tabela;
    v_total := v_total + 1;
  end loop;
  raise notice 'tabelas sem RLS: %', v_total;

  for r in
    select c.relname as tabela, count(p.polname) as politicas
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_policy p on p.polrelid = c.oid
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
    group by c.relname
    having count(p.polname) = 0
    order by c.relname
  loop
    raise notice 'RLS SEM POLÍTICA (ninguém lê): public.%', r.tabela;
  end loop;

  for r in
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and (p.proconfig is null or not exists (
        select 1 from unnest(p.proconfig) cfg where cfg like 'search_path=%'
      ))
    order by p.proname
  loop
    raise notice 'SECURITY DEFINER SEM search_path: public.%', r.proname;
  end loop;

  for r in
    select con.conrelid::regclass::text as tabela, con.conname as chave
    from pg_constraint con
    where con.contype = 'f'
      and con.connamespace = 'public'::regnamespace
      and not exists (
        select 1 from pg_index i
        where i.indrelid = con.conrelid
          and (i.indkey::int2[])[0:array_length(con.conkey, 1) - 1] = con.conkey
      )
    order by 1, 2
  loop
    raise notice 'FK SEM ÍNDICE: % (%)', r.tabela, r.chave;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- B. COLUNAS QUE O FRONTEND USA (divergência de schema)
-- ---------------------------------------------------------------------------
with esperadas(tabela, coluna) as (
  values
    ('profiles', 'is_admin'), ('profiles', 'is_vip'), ('profiles', 'vip_plan'),
    ('profiles', 'vip_expires_at'), ('profiles', 'avatar_url'), ('profiles', 'username'),
    ('works', 'submitted_by'), ('works', 'approval_status'),
    ('chapters', 'work_id'), ('chapters', 'chapter_number'), ('chapters', 'is_vip'),
    ('pages', 'chapter_id'),
    ('payment_requests', 'plano'), ('payment_requests', 'email'),
    ('payment_requests', 'status'), ('payment_requests', 'expires_at'),
    ('reading_progress', 'chapter_id'), ('reading_progress', 'page_number')
)
select e.tabela, e.coluna,
       case when t.table_name is null then 'TABELA AUSENTE'
            when c.column_name is null then 'COLUNA AUSENTE'
            else 'ok' end as situacao
from esperadas e
left join information_schema.tables t
       on t.table_schema = 'public' and t.table_name = e.tabela
left join information_schema.columns c
       on c.table_schema = 'public' and c.table_name = e.tabela and c.column_name = e.coluna
where c.column_name is null or t.table_name is null
order by 1, 2;

-- ---------------------------------------------------------------------------
-- C. INTEGRIDADE DE DADOS
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  raise notice '--- C. DADOS ---';

  if to_regclass('public.chapters') is not null and to_regclass('public.works') is not null then
    for r in execute $q$
      select 'capitulos_sem_obra' as verificacao, count(*) as quantidade
      from public.chapters c
      where c.work_id is null
         or not exists (select 1 from public.works w where w.id = c.work_id)
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.pages') is not null and to_regclass('public.chapters') is not null then
    for r in execute $q$
      select 'paginas_sem_capitulo' as verificacao, count(*) as quantidade
      from public.pages p
      where p.chapter_id is null
         or not exists (select 1 from public.chapters c where c.id = p.chapter_id)
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.chapters') is not null then
    for r in execute $q$
      select 'capitulos_com_numero_duplicado' as verificacao, count(*) as quantidade
      from (
        select work_id, chapter_number
        from public.chapters
        where chapter_number is not null
        group by work_id, chapter_number
        having count(*) > 1
      ) d
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.profiles') is not null then
    for r in execute $q$
      select 'vip_ativo_com_data_vencida' as verificacao, count(*) as quantidade
      from public.profiles
      where is_vip = true
        and vip_expires_at is not null
        and vip_expires_at < now()
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;

    for r in execute $q$
      select 'vip_sem_data_de_expiracao' as verificacao, count(*) as quantidade
      from public.profiles
      where is_vip = true and vip_expires_at is null
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.payment_requests') is not null then
    for r in execute $q$
      select 'pagamentos_confirmados_sem_conta' as verificacao, count(*) as quantidade
      from public.payment_requests pr
      where pr.status = 'confirmado'
        and not exists (
          select 1 from auth.users u where lower(u.email) = lower(pr.email)
        )
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;

    for r in execute $q$
      select 'pagamentos_pendentes_vencidos' as verificacao, count(*) as quantidade
      from public.payment_requests
      where status in ('pendente', 'aguardando_confirmacao')
        and expires_at is not null
        and expires_at < now()
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.staff_permissions') is not null then
    for r in execute $q$
      select 'permissoes_de_usuario_inexistente' as verificacao, count(*) as quantidade
      from public.staff_permissions sp
      where not exists (select 1 from public.profiles p where p.id = sp.user_id)
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  if to_regclass('public.chapter_versions') is not null then
    for r in execute $q$
      select 'versoes_em_revisao_paradas' as verificacao, count(*) as quantidade
      from public.chapter_versions
      where status = 'em_revisao' and updated_at < now() - interval '7 days'
    $q$ loop
      raise notice '%: %', r.verificacao, r.quantidade;
    end loop;
  end if;

  raise notice '--- FIM (nada foi alterado) ---';
end $$;

-- ---------------------------------------------------------------------------
-- D. VISÃO CONSOLIDADA (última consulta)
-- ---------------------------------------------------------------------------
select
  'public.' || t.table_name as objeto,
  (select count(*) from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = t.table_name) as colunas,
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = t.table_name) as politicas,
  (select c.relrowsecurity from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = t.table_name) as rls
from information_schema.tables t
where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
order by t.table_name;
