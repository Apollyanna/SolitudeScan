"""Memória de sites de referência no painel administrativo.

Garante que o recurso existe de ponta a ponta: tabela com RLS, aba no painel,
formulário e funções de carregar/salvar/remover com validação de URL.
"""

from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MIGRATION = RAIZ / "migrations" / "20261219000000_sites_referencia.sql"


def _texto(nome):
    return (RAIZ / nome).read_text(encoding="utf-8")


def _migration():
    return MIGRATION.read_text(encoding="utf-8").lower()


def test_migration_cria_tabela_de_referencias():
    sql = _migration()
    assert MIGRATION.exists()
    assert "create table if not exists public.reference_sites" in sql
    for coluna in ("nome text not null", "url text not null", "categoria text",
                   "notas text", "ordem integer", "criado_por uuid", "updated_at"):
        assert coluna in sql


def test_referencias_tem_rls_e_politicas_por_papel():
    sql = _migration()
    assert "alter table public.reference_sites enable row level security" in sql
    # Leitura/escrita para staff (ADM TOTAL, ADM, cooperador).
    assert sql.count("public.eh_staff()") >= 3
    # Exclusão só para ADM TOTAL.
    assert "reference_sites_exclusao_adm_total" in sql
    assert "public.eh_admin()" in sql
    # Anônimo não lê a memória interna.
    assert "revoke all on table public.reference_sites from anon" in sql


def test_url_so_aceita_http_ou_https():
    sql = _migration()
    assert "url ~* '^https?://" in sql


def test_painel_tem_aba_de_referencias():
    html = _texto("index.html")
    assert 'data-tab="referencias"' in html
    assert 'id="adminTabReferencias"' in html
    assert 'id="referenciaForm"' in html
    assert 'id="adminReferenciasLista"' in html
    # Campos do formulário
    for campo in ("referenciaNome", "referenciaUrl", "referenciaCategoria", "referenciaNotas"):
        assert 'id="' + campo + '"' in html


def test_js_salva_e_lembra_referencias():
    js = _texto("script.js")
    for funcao in ("normalizarUrlReferencia", "carregarReferenciasAdmin",
                   "salvarReferenciaAdmin", "removerReferenciaAdmin"):
        assert "function " + funcao in js
    assert "from('reference_sites')" in js
    # A aba dispara o carregamento.
    assert "referencias: carregarReferenciasAdmin" in js


def test_normalizar_url_rejeita_javascript_e_aceita_https():
    js = _texto("script.js")
    trecho = js.split("function normalizarUrlReferencia", 1)[1][:400]
    assert "http:" in trecho and "https:" in trecho
    # Sem liberar esquemas perigosos.
    assert "javascript:" not in trecho
    assert "new URL(bruto)" in trecho


def test_remocao_exige_adm_total():
    js = _texto("script.js")
    trecho = js.split("async function removerReferenciaAdmin", 1)[1][:260]
    assert "ehAdmTotal()" in trecho
