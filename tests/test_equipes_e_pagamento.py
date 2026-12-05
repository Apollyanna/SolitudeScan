"""Contratos da etapa 4 (equipes editoriais) e da etapa 5 (pagamento no servidor).

Estes testes protegem regras que não podem regredir:

* migrations são incrementais (nunca DROP/DELETE/TRUNCATE de dados);
* toda tabela nova nasce com RLS e política explícita;
* funções SECURITY DEFINER declaram search_path;
* a liberação de VIP é exclusiva do servidor (service_role) e o navegador
  não pode chamá-la;
* o webhook recusa requisição sem assinatura HMAC válida;
* sem configuração, o webhook responde 503 em vez de fingir sucesso;
* nenhum segredo aparece em arquivo servido ao navegador.
"""

import hashlib
import hmac
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
EQUIPES = RAIZ / "migrations" / "20261215000000_equipes_editoriais.sql"
PAGAMENTO = RAIZ / "migrations" / "20261216000000_pagamento_servidor.sql"
SERVE = RAIZ / "serve.py"

TABELAS_EQUIPES = [
    "teams",
    "team_members",
    "work_team",
    "chapter_credits",
    "chapter_versions",
    "chapter_review_notes",
]


def _sql(caminho: Path) -> str:
    return caminho.read_text(encoding="utf-8")


def _sem_comentarios(sql: str) -> str:
    """Remove comentários para não confundir documentação com código."""
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    return re.sub(r"--[^\n]*", " ", sql)


# ---------------------------------------------------------------------------
# Etapa 4 — equipes editoriais
# ---------------------------------------------------------------------------
def test_migration_de_equipes_existe_e_cria_todas_as_tabelas():
    assert EQUIPES.exists(), "migration de equipes ausente"
    corpo = _sem_comentarios(_sql(EQUIPES)).lower()
    for tabela in TABELAS_EQUIPES:
        assert f"create table if not exists public.{tabela}" in corpo, tabela


def test_toda_tabela_de_equipe_tem_rls_e_politica():
    corpo = _sem_comentarios(_sql(EQUIPES)).lower()
    for tabela in TABELAS_EQUIPES:
        assert f"alter table public.{tabela} enable row level security" in corpo, tabela
        assert f"on public.{tabela}" in corpo, f"sem política para {tabela}"


def test_migrations_nao_sao_destrutivas():
    """Nenhuma migration pode remover objetos ou dados de conteúdo.

    Um DELETE de vínculo dentro da RPC de remover membro é legítimo; o que não
    pode existir é remoção de tabela, coluna ou de registros de conteúdo.
    """
    proibidos = ("drop table", "drop column", "truncate")
    conteudo = (
        "delete from public.works",
        "delete from public.chapters",
        "delete from public.pages",
        "delete from public.profiles",
        "delete from public.payment_requests",
        "delete from public.user_lists",
        "delete from public.favorites",
    )
    for caminho in (EQUIPES, PAGAMENTO):
        corpo = _sem_comentarios(_sql(caminho)).lower()
        for termo in proibidos + conteudo:
            assert termo not in corpo, f"{caminho.name} contém '{termo}'"


def test_funcoes_security_definer_declaram_search_path():
    for caminho in (EQUIPES, PAGAMENTO):
        # Comentários são removidos: eles citam "security definer" sem serem código.
        corpo = _sem_comentarios(_sql(caminho)).lower()
        blocos = corpo.split("security definer")
        for bloco in blocos[1:]:
            trecho = bloco[:400]
            assert "set search_path" in trecho, (
                f"função security definer sem search_path em {caminho.name}"
            )


def test_equipes_nao_expoem_dados_para_quem_nao_participa():
    corpo = _sem_comentarios(_sql(EQUIPES)).lower()
    # As políticas de leitura precisam citar a participação na equipe.
    assert "team_members" in corpo
    assert "sou_membro_equipe" in corpo or "meu_cargo_equipe" in corpo, (
        "leitura de equipe precisa passar por participação explícita"
    )


# ---------------------------------------------------------------------------
# Etapa 5 — pagamento confirmado no servidor
# ---------------------------------------------------------------------------
def test_migration_de_pagamento_libera_vip_com_idempotencia():
    corpo = _sem_comentarios(_sql(PAGAMENTO)).lower()
    assert "create or replace function public.confirmar_pagamento_pix" in corpo
    assert "on conflict (external_id) do nothing" in corpo
    assert "payment_events" in corpo
    assert "vip_expires_at" in corpo


def test_liberacao_de_vip_e_exclusiva_do_service_role():
    corpo = _sem_comentarios(_sql(PAGAMENTO)).lower()
    assert (
        "grant execute on function public.confirmar_pagamento_pix" in corpo
        and "to service_role" in corpo
    )
    for papel in ("anon", "authenticated"):
        assert re.search(
            r"revoke all on function public\.confirmar_pagamento_pix[^;]*from[^;]*"
            + papel,
            corpo,
        ), f"{papel} precisa ser revogado"


def test_navegador_nao_chama_a_funcao_de_liberacao():
    """Nenhum arquivo servido ao cliente pode conceder VIP diretamente."""
    for arquivo in RAIZ.glob("*.js"):
        assert "confirmar_pagamento_pix" not in arquivo.read_text(encoding="utf-8"), (
            f"{arquivo.name} não pode liberar VIP pelo navegador"
        )
    for arquivo in RAIZ.glob("*.html"):
        assert "confirmar_pagamento_pix" not in arquivo.read_text(encoding="utf-8")


def test_nenhum_segredo_fica_no_frontend():
    segredos = ("service_role", "SERVICE_ROLE_KEY", "PIX_WEBHOOK_SECRET")
    for arquivo in list(RAIZ.glob("*.js")) + list(RAIZ.glob("*.html")):
        texto = arquivo.read_text(encoding="utf-8")
        for segredo in segredos:
            assert segredo not in texto, f"{arquivo.name} expõe {segredo}"


def test_serve_py_importa_e_tem_o_endpoint():
    codigo = (
        "import importlib.util\n"
        "spec = importlib.util.spec_from_file_location('serve', 'serve.py')\n"
        "m = importlib.util.module_from_spec(spec)\n"
        "spec.loader.exec_module(m)\n"
        "print('POST', hasattr(m.Handler, 'do_POST'))\n"
        "print('WEBHOOK', hasattr(m.Handler, '_webhook_pix'))\n"
        "print('STATUS', 'pago' in m.STATUS_PAGO and 'paid' in m.STATUS_PAGO)\n"
    )
    saida = subprocess.run(
        [sys.executable, "-c", codigo], cwd=RAIZ, capture_output=True, text=True, timeout=60
    )
    assert saida.returncode == 0, saida.stderr
    assert "POST True" in saida.stdout
    assert "WEBHOOK True" in saida.stdout
    assert "STATUS True" in saida.stdout


# ---------------------------------------------------------------------------
# Comportamento real do endpoint (HTTP, sem tocar em produção)
# ---------------------------------------------------------------------------
def _porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _subir_servidor(env_extra: dict):
    porta = _porta_livre()
    env = dict(os.environ)
    env.update({"PORT": str(porta), "HOST": "127.0.0.1"})
    env.update(env_extra)
    processo = subprocess.Popen(
        [sys.executable, "serve.py"],
        cwd=RAIZ,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = f"http://127.0.0.1:{porta}"
    limite = time.time() + 20
    while time.time() < limite:
        try:
            urllib.request.urlopen(base + "/", timeout=1).read(1)
            return processo, base
        except Exception:
            time.sleep(0.2)
    processo.kill()
    raise AssertionError("servidor não respondeu")


def _post(url: str, dados: dict, cabecalhos: dict | None = None):
    corpo = json.dumps(dados).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="POST", headers=cabecalhos or {})
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=15) as resposta:
            return resposta.status, resposta.read().decode("utf-8")
    except urllib.error.HTTPError as erro:
        return erro.code, erro.read().decode("utf-8")


def test_webhook_sem_configuracao_responde_503():
    processo, base = _subir_servidor(
        {"PIX_WEBHOOK_SECRET": "", "SUPABASE_URL": "", "SUPABASE_SERVICE_ROLE_KEY": ""}
    )
    try:
        status, corpo = _post(base + "/api/pix/webhook", {"id": "e1", "payment_request_id": "p1"})
        assert status == 503, (status, corpo)
        assert "webhook_nao_configurado" in corpo
    finally:
        processo.kill()
        processo.wait(timeout=10)


def test_webhook_recusa_assinatura_invalida_e_aceita_a_valida():
    segredo = "segredo-de-teste-nao-real"
    processo, base = _subir_servidor(
        {
            "PIX_WEBHOOK_SECRET": segredo,
            # Porta fechada: prova que a chamada sai do servidor, sem banco real.
            "SUPABASE_URL": "http://127.0.0.1:9",
            "SUPABASE_SERVICE_ROLE_KEY": "chave-falsa-de-teste",
        }
    )
    try:
        evento = {"id": "evt-1", "payment_request_id": "req-1", "status": "pago", "valor": 14.90}

        status, corpo = _post(
            base + "/api/pix/webhook", evento, {"X-Pix-Signature": "sha256=deadbeef"}
        )
        assert status == 401, (status, corpo)
        assert "assinatura_invalida" in corpo

        corpo_bruto = json.dumps(evento).encode("utf-8")
        assinatura = hmac.new(segredo.encode(), corpo_bruto, hashlib.sha256).hexdigest()
        status, corpo = _post(
            base + "/api/pix/webhook", evento, {"X-Pix-Signature": "sha256=" + assinatura}
        )
        # Assinatura correta: passa da autenticação e tenta o Supabase.
        assert status == 502, (status, corpo)
        assert "falha_supabase" in corpo
    finally:
        processo.kill()
        processo.wait(timeout=10)


def test_webhook_ignora_evento_nao_pago():
    segredo = "segredo-de-teste-nao-real"
    processo, base = _subir_servidor(
        {
            "PIX_WEBHOOK_SECRET": segredo,
            "SUPABASE_URL": "http://127.0.0.1:9",
            "SUPABASE_SERVICE_ROLE_KEY": "chave-falsa-de-teste",
        }
    )
    try:
        evento = {"id": "evt-2", "payment_request_id": "req-2", "status": "pendente"}
        corpo_bruto = json.dumps(evento).encode("utf-8")
        assinatura = hmac.new(segredo.encode(), corpo_bruto, hashlib.sha256).hexdigest()
        status, corpo = _post(
            base + "/api/pix/webhook", evento, {"X-Pix-Signature": assinatura}
        )
        assert status == 200, (status, corpo)
        assert "ignorado" in corpo
    finally:
        processo.kill()
        processo.wait(timeout=10)


def test_registro_de_erro_do_cliente_aceita_post_simples():
    processo, base = _subir_servidor({})
    try:
        status, corpo = _post(
            base + "/api/client-error",
            {"mensagem": "TypeError: x is undefined", "pagina": "/index.html", "linha": "12"},
        )
        assert status == 200, (status, corpo)
        assert '"ok": true' in corpo.replace("'", '"')
    finally:
        processo.kill()
        processo.wait(timeout=10)
