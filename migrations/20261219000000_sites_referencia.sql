-- ============================================================================
-- SOLITUDESCAN — MEMÓRIA DE SITES DE REFERÊNCIA
-- O painel passa a lembrar quais sites serviram de referência para layout,
-- catálogo, leitor e conteúdo. Leitura: staff (ADM TOTAL, ADM, cooperador).
-- Escrita: staff. Exclusão: apenas ADM TOTAL.
-- ============================================================================

begin;

create table if not exists public.reference_sites (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 2 and 120),
  url text not null check (url ~* '^https?://[^\s]+$' and char_length(url) <= 300),
  categoria text not null default 'layout'
    check (categoria in ('layout', 'catalogo', 'leitor', 'conteudo')),
  notas text check (notas is null or char_length(notas) <= 500),
  ordem integer not null default 0,
  criado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reference_sites_url_unica unique (url)
);

create index if not exists reference_sites_ordem_idx
  on public.reference_sites (ordem, created_at desc);
create index if not exists reference_sites_categoria_idx
  on public.reference_sites (categoria);

-- updated_at automático (mantém o registro auditável)
create or replace function public.touch_reference_sites()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  new.updated_at := now();
  new.nome := btrim(new.nome);
  new.url := btrim(new.url);
  return new;
end;
$$;

drop trigger if exists reference_sites_touch on public.reference_sites;
create trigger reference_sites_touch
  before insert or update on public.reference_sites
  for each row execute function public.touch_reference_sites();

alter table public.reference_sites enable row level security;

-- Nada de acesso anônimo: é memória interna da operação.
revoke all on table public.reference_sites from anon;
grant select, insert, update, delete on table public.reference_sites to authenticated;

drop policy if exists reference_sites_leitura_staff on public.reference_sites;
create policy reference_sites_leitura_staff
  on public.reference_sites for select
  to authenticated
  using (public.eh_staff());

drop policy if exists reference_sites_insercao_staff on public.reference_sites;
create policy reference_sites_insercao_staff
  on public.reference_sites for insert
  to authenticated
  with check (public.eh_staff() and (criado_por is null or criado_por = auth.uid()));

drop policy if exists reference_sites_atualizacao_staff on public.reference_sites;
create policy reference_sites_atualizacao_staff
  on public.reference_sites for update
  to authenticated
  using (public.eh_staff())
  with check (public.eh_staff());

drop policy if exists reference_sites_exclusao_adm_total on public.reference_sites;
create policy reference_sites_exclusao_adm_total
  on public.reference_sites for delete
  to authenticated
  using (public.eh_admin());

comment on table public.reference_sites is
  'Memória de sites de referência do produto (layout, catálogo, leitor, conteúdo).';

commit;
