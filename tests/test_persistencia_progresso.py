"""Verifica a persistência do progresso de leitura e a limpeza visual.

Estes testes são de fiação (source wiring): garantem que o leitor grava em
public.reading_progress, que o progresso remoto é carregado no login e que
não voltaram emojis decorativos para a interface.
"""
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SCRIPT = (RAIZ / "script.js").read_text(encoding="utf-8")
INDEX = (RAIZ / "index.html").read_text(encoding="utf-8")
RLS = (RAIZ / "migrations" / "20261127130000_rls_completo.sql").read_text(encoding="utf-8")
MIGRACAO = (RAIZ / "migrations" / "20261127150000_plataforma.sql").read_text(encoding="utf-8")

EMOJI = re.compile("[\U0001F300-\U0001FAFF\u2705\u2714\u2713\u2B50\u2728]")


def test_leitor_grava_progresso_no_supabase():
    assert "from('reading_progress')" in SCRIPT, "o leitor precisa gravar em reading_progress"
    assert "onConflict: 'user_id,work_id'" in SCRIPT, "upsert deve respeitar a unique(user_id, work_id)"
    assert "async function salvarProgressoRemoto" in SCRIPT
    # gravação disparada pelo scroll do leitor e ao fechar
    assert "agendarProgressoRemoto(pct)" in SCRIPT
    assert "salvarProgressoRemoto(_progressoUltimoPct)" in SCRIPT


def test_progresso_remoto_carregado_ao_entrar():
    assert "async function carregarProgressoRemoto" in SCRIPT
    entrada = SCRIPT.index("await carregarFavoritosRemotos(userId);")
    trecho = SCRIPT[entrada:entrada + 400]
    assert "carregarProgressoRemoto(userId)" in trecho, "o login deve buscar o progresso remoto"


def test_progresso_tolera_tabela_ausente():
    # Sem a migração aplicada o app não pode quebrar: a falha é apenas avisada.
    trecho = SCRIPT[SCRIPT.index("async function salvarProgressoRemoto"):]
    trecho = trecho[:trecho.index("function agendarProgressoRemoto")]
    assert "catch (err)" in trecho
    assert "return false" in trecho


def test_tabela_reading_progress_protege_por_usuario():
    assert "create table if not exists public.reading_progress" in MIGRACAO
    assert "unique (user_id, work_id)" in MIGRACAO
    assert "reading_progress_own_update" in MIGRACAO
    assert "user_id = auth.uid()" in MIGRACAO


def test_pagamento_nao_pode_ser_autoaprovado():
    # A confirmação de pagamento é exclusiva da equipe, validada no banco.
    assert "protect_payment_request_fields" in RLS
    assert "somente a equipe pode aprovar ou rejeitar pagamentos" in RLS


def test_sem_emojis_decorativos_na_interface():
    assert not EMOJI.search(SCRIPT), f"emoji decorativo em script.js: {EMOJI.search(SCRIPT).group()}"
    assert not EMOJI.search(INDEX), f"emoji decorativo em index.html: {EMOJI.search(INDEX).group()}"


def test_ranking_usa_numeracao_textual():
    assert "const medalha = '#' + (i + 1);" in SCRIPT
    assert "'VIP · '" in SCRIPT
