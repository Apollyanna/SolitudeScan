"""Contratos da etapa 6/5 — proteção de conteúdo e controle financeiro.

Regras que estes testes protegem:

* auditoria de conteúdo é gravada por trigger, nunca pelo cliente;
* denúncia/remoção exige descrição mínima e tem freio contra enxurrada;
* decisão sobre direitos é exclusiva do administrador;
* preço tem histórico e a conciliação paga↔VIP é auditável;
* nada destrutivo entra em migration;
* a view de divergência não quebra instalação com schema divergente.
"""

import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MIGRATION = RAIZ / "migrations" / "20261217000000_conteudo_e_financeiro.sql"


def _sem_comentarios(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    return re.sub(r"--[^\n]*", " ", sql)


def _corpo() -> str:
    assert MIGRATION.exists(), "migration de conteúdo/financeiro ausente"
    return _sem_comentarios(MIGRATION.read_text(encoding="utf-8")).lower()


def test_cria_as_tres_tabelas_novas():
    corpo = _corpo()
    for tabela in ("content_audit", "rights_requests", "plan_price_history"):
        assert f"create table if not exists public.{tabela}" in corpo, tabela


def test_toda_tabela_nova_tem_rls():
    corpo = _corpo()
    for tabela in ("content_audit", "rights_requests", "plan_price_history"):
        assert f"alter table public.{tabela} enable row level security" in corpo, tabela


def test_auditoria_de_conteudo_nao_e_gravavel_pelo_cliente():
    corpo = _corpo()
    assert "revoke all on public.content_audit from anon, authenticated" in corpo
    # Somente o administrador lê; a escrita vem do trigger security definer.
    assert "create policy content_audit_admin_select" in corpo
    assert "public.eh_admin()" in corpo


def test_trigger_de_auditoria_registra_autoria_e_diferenca():
    corpo = _corpo()
    assert "create or replace function public.registrar_auditoria_conteudo" in corpo
    assert "tg_table_name" in corpo
    assert "auth.uid()" in corpo
    assert "to_jsonb(new)" in corpo and "to_jsonb(old)" in corpo
    # DELETE precisa devolver OLD (coalesce(new, old) falha em runtime).
    assert "if tg_op = 'delete' then" in corpo
    assert "return coalesce(new, old)" not in corpo


def test_triggers_sao_condicionais_a_tabela_existir():
    corpo = _corpo()
    assert corpo.count("to_regclass('public.works')") >= 1
    assert corpo.count("to_regclass('public.chapters')") >= 1
    assert "create trigger works_auditoria" in corpo
    assert "create trigger chapters_auditoria" in corpo


def test_registro_de_direitos_tem_validacao_e_freio():
    corpo = _corpo()
    assert "create or replace function public.registrar_direitos" in corpo
    assert "length(trim(p_descricao)) < 20" in corpo
    assert "interval '1 hour'" in corpo
    assert "v_recentes >= 5" in corpo
    # Precisa ser utilizável por quem denuncia sem login.
    assert "to anon, authenticated" in corpo


def test_decisao_sobre_direitos_exige_admin():
    corpo = _corpo()
    assert "create or replace function public.admin_decidir_direitos" in corpo
    assert "if not public.eh_admin() then" in corpo
    assert "revoke all on function public.admin_decidir_direitos(uuid, text, text) from anon" in corpo


def test_historico_de_preco_e_conciliacao_existem():
    corpo = _corpo()
    assert "create trigger plan_prices_historico" in corpo
    assert "create or replace view public.vw_divergencias_vip" in corpo
    assert "'pago_sem_vip'" in corpo and "'vip_sem_pagamento'" in corpo
    assert "create or replace function public.relatorio_financeiro" in corpo


def test_view_nao_quebra_schema_divergente():
    corpo = _corpo()
    # A view é criada dentro de um guard que confere as colunas antes.
    assert "information_schema.columns" in corpo
    assert "vw_divergencias_vip nao criada" in corpo
    # E o relatório tolera a ausência da view.
    assert "exception when undefined_table" in corpo


def test_relatorio_financeiro_exige_admin():
    corpo = _corpo()
    trecho = corpo.split("create or replace function public.relatorio_financeiro")[1]
    assert "if not public.eh_admin() then" in trecho[:600]
    assert "returns jsonb" in trecho[:200]


def test_migration_nao_altera_tabelas_existentes():
    corpo = _corpo()
    for tabela in ("works", "chapters", "profiles", "payment_requests", "plan_prices"):
        assert f"alter table public.{tabela}" not in corpo, tabela
    for termo in ("drop table", "drop column", "truncate"):
        assert termo not in corpo, termo


def test_frontend_nao_escreve_auditoria_nem_libera_vip():
    for arquivo in RAIZ.glob("*.js"):
        texto = arquivo.read_text(encoding="utf-8")
        for proibido in ("content_audit", "confirmar_pagamento_pix", "vip_expires_at ="):
            assert proibido not in texto, f"{arquivo.name} não pode conter {proibido}"
