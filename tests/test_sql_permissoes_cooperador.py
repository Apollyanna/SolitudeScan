"""Contrato da migracao de permissoes individuais de cooperador.

A migracao 20261201000000_permissoes_cooperador.sql e o unico lugar onde as
permissoes por cooperador viram regra de banco. Se alguem reescrever o arquivo
e remover a checagem de permissao de uma politica, o painel continuaria
mostrando as caixas de selecao e o banco voltaria a liberar tudo sem aviso.
Estes testes travam esse contrato.

Nao executam SQL: leem o arquivo como texto, como os demais testes de SQL do
projeto, para rodar sem servidor Postgres.
"""

import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MIGRACAO = RAIZ / "migrations" / "20261201000000_permissoes_cooperador.sql"
SQL = MIGRACAO.read_text(encoding="utf-8")
SQL_NORMALIZADO = re.sub(r"\s+", " ", SQL)


def test_arquivo_existe_e_e_idempotente():
    """Rodar a migracao duas vezes nao pode falhar."""
    assert "create table if not exists public.staff_permissions" in SQL_NORMALIZADO
    # Toda politica criada precisa de um drop anterior, para reaplicacao segura.
    criadas = re.findall(r"create policy (\w+) on public\.(\w+)", SQL_NORMALIZADO)
    assert criadas, "nenhuma politica encontrada na migracao"
    for nome, tabela in criadas:
        assert f"drop policy if exists {nome} on public.{tabela}" in SQL_NORMALIZADO, (
            f"politica {nome} em {tabela} sem 'drop policy if exists' antes"
        )


def test_tabela_de_permissoes_tem_rls_e_isolamento():
    assert "alter table public.staff_permissions enable row level security" in SQL_NORMALIZADO
    # Administrador gerencia; cooperador le apenas a propria linha.
    assert re.search(
        r"create policy staff_permissions_admin_all on public\.staff_permissions .*?public\.eh_admin\(\)",
        SQL_NORMALIZADO,
    ), "politica de administrador ausente ou sem eh_admin()"
    assert re.search(
        r"create policy staff_permissions_self_select on public\.staff_permissions .*?user_id = auth\.uid\(\)",
        SQL_NORMALIZADO,
    ), "cooperador precisa poder ler apenas a propria permissao"
    # Nada de acesso anonimo.
    assert "to anon" not in SQL_NORMALIZADO, "migracao nao deve conceder acesso a anon"


def test_permite_respeita_papel_e_padrao_liberado():
    assert "create or replace function public.permite(p_user uuid, p_acao text)" in SQL_NORMALIZADO
    assert "create or replace function public.minha_permissao(p_acao text)" in SQL_NORMALIZADO
    corpo = SQL_NORMALIZADO[SQL_NORMALIZADO.index("function public.permite") :]
    # Admin sempre pode, e quem nao e cooperador nunca pode.
    assert "p.id = p_user and p.role = 'admin') then true" in corpo
    assert "p.id = p_user and p.role = 'cooperador') then false" in corpo
    # Cooperador sem linha em staff_permissions mantem o comportamento atual.
    assert re.search(r"\), true\) end;", corpo), "padrao para cooperador sem registro deve ser liberado"


def test_permissoes_de_cooperador_sao_checadas_nas_politicas():
    esperado = {
        "works_cooperador_insert": "minha_permissao('criar_obras')",
        "works_cooperador_update": "minha_permissao('editar_obras')",
    }
    for politica, regra in esperado.items():
        trecho = SQL_NORMALIZADO[SQL_NORMALIZADO.index(f"create policy {politica}") :]
        trecho = trecho[: trecho.index(";")]
        assert regra in trecho, f"{politica} sem {regra}"

    # Paginas de capitulo ficam dentro de um bloco condicional (tabela opcional).
    assert "pages_staff_insert" in SQL_NORMALIZADO and "pages_staff_update" in SQL_NORMALIZADO
    for politica in ("pages_staff_insert", "pages_staff_update"):
        trecho = SQL_NORMALIZADO[SQL_NORMALIZADO.index(f"create policy {politica}") :]
        trecho = trecho[: trecho.index(";")]
        assert "minha_permissao('enviar_capitulos')" in trecho, f"{politica} sem checagem de permissao"
        assert "pode_gerir_obra" in trecho, f"{politica} sem vinculo com a obra"


def test_rpc_so_admin_grava_e_registra_auditoria():
    assert "create or replace function public.admin_definir_permissoes(p_user uuid, p_permissoes jsonb)" in SQL_NORMALIZADO
    corpo = SQL_NORMALIZADO[SQL_NORMALIZADO.index("function public.admin_definir_permissoes") :]
    assert "if not public.eh_admin() then raise exception" in corpo, "RPC precisa barrar quem nao e admin"
    assert "insert into public.admin_audit_log" in corpo, "alteracao de permissao precisa de auditoria"
    assert "on conflict (user_id) do update" in corpo, "RPC precisa ser idempotente por cooperador"
    assert "grant execute on function public.admin_definir_permissoes(uuid, jsonb) to authenticated" in SQL_NORMALIZADO


def test_aprovacao_de_obra_continua_exclusiva_do_admin():
    """A migracao de permissoes nao pode afrouxar o fluxo de aprovacao.

    O nome do trigger pode aparecer em comentario explicativo; o que nao pode
    existir aqui e uma redefinicao da funcao ou do trigger.
    """
    assert "create or replace function public.proteger_aprovacao_obra" not in SQL_NORMALIZADO, (
        "a migracao de permissoes nao deve redefinir a funcao de aprovacao"
    )
    assert "create trigger proteger_aprovacao_obra" not in SQL_NORMALIZADO, (
        "a migracao de permissoes nao deve recriar o trigger de aprovacao"
    )
