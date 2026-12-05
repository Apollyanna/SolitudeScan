"""Contratos da etapa final: segurança de conta (s7), SEO (s9), equipes (EDI-05)
e auditoria do leitor (s10).

O que estes testes protegem:

* o titular enxerga o próprio log de segurança, e o log continua fechado para escrita
  pelo cliente (só a função security definer grava);
* pedido de exclusão passa por RPC que usa auth.uid(), nunca pelo user_id do cliente;
* encerrar sessões usa escopo global e limpa o estado local;
* troca de e-mail exige confirmação do Supabase Auth;
* áreas privadas não são indexáveis (X-Robots-Tag no servidor) e as páginas públicas
  mantêm canonical + Open Graph;
* painel administrativo expõe a aba de equipes ligada às tabelas reais;
* o leitor mantém as garantias auditadas: gate VIP, progresso salvo, atalhos e
  imagens sanitizadas.
"""

import importlib.util
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MIGRATION = RAIZ / "migrations" / "20261218000000_seguranca_conta.sql"


def _texto(nome: str) -> str:
    caminho = RAIZ / nome
    assert caminho.exists(), f"{nome} ausente"
    return caminho.read_text(encoding="utf-8")


def _sem_comentarios(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    return re.sub(r"--[^\n]*", " ", sql)


def _sql() -> str:
    assert MIGRATION.exists(), "migration de segurança da conta ausente"
    return _sem_comentarios(MIGRATION.read_text(encoding="utf-8")).lower()


# ----------------------------------------------------------------------
# s7 — migration de segurança da conta
# ----------------------------------------------------------------------

def test_log_de_seguranca_tem_politica_de_leitura_do_titular():
    corpo = _sql()
    assert "security_events_self_read" in corpo
    assert "using (user_id = auth.uid())" in corpo
    assert "grant select on public.security_events to authenticated" in corpo


def test_cliente_nao_escreve_no_log_de_seguranca():
    corpo = _sql()
    assert "revoke insert, update, delete, truncate on public.security_events" in corpo


def test_rpc_de_exclusao_usa_auth_uid_e_nao_confia_no_cliente():
    corpo = _sql()
    assert "create or replace function public.solicitar_exclusao_conta()" in corpo
    assert "security definer" in corpo
    assert "v_user uuid := auth.uid()" in corpo
    assert "grant execute on function public.solicitar_exclusao_conta() to authenticated" in corpo
    # O pedido nunca recebe user_id vindo do payload do cliente.
    assert "p_user_id" not in corpo


def test_rpc_de_exclusao_e_idempotente_e_auditada():
    corpo = _sql()
    assert "status = 'pending'" in corpo
    assert "'exclusao_solicitada'" in corpo


def test_migration_de_seguranca_nao_e_destrutiva():
    corpo = _sql()
    for proibido in ("drop table", "truncate table", "delete from"):
        assert proibido not in corpo, proibido


# ----------------------------------------------------------------------
# s7 — interface de segurança da conta
# ----------------------------------------------------------------------

def test_painel_de_conta_oferece_as_quatro_acoes_de_seguranca():
    html = _texto("index.html")
    assert "abrirAlteracaoEmail()" in html
    assert "encerrarSessoesOutrosDispositivos()" in html
    assert "solicitarExclusaoConta()" in html
    assert 'id="logSegurancaContainer"' in html
    assert 'id="emailModal"' in html and 'id="novoEmail"' in html


def test_alterar_email_exige_confirmacao_do_supabase():
    js = _texto("script.js")
    assert "auth.updateUser(" in js
    assert "emailRedirectTo" in js
    assert "executarAlteracaoEmail" in js


def test_encerrar_sessoes_usa_escopo_global_e_limpa_estado():
    js = _texto("script.js")
    assert "signOut({ scope: 'global' })" in js
    assert "limparEstadoSessaoLocal()" in js
    assert "sessoes_encerradas" in js


def test_exclusao_de_conta_chama_a_rpc_do_servidor():
    js = _texto("script.js")
    assert "rpc('solicitar_exclusao_conta')" in js
    # O caminho antigo, que mandava user_id do cliente, não deve voltar.
    assert "account_deletion_requests').insert" not in js


def test_log_de_seguranca_do_titular_e_lido_e_rotulado():
    js = _texto("script.js")
    assert "from('security_events')" in js
    assert ".eq('user_id', AppState.usuario.id)" in js
    assert "carregarLogSeguranca" in js
    for evento in ("logout", "sessoes_encerradas", "email_alteracao_solicitada", "exclusao_solicitada"):
        assert evento in js, evento


def test_log_de_seguranca_nao_vaza_detalhe_bruto_na_tela():
    js = _texto("script.js")
    # A renderização usa rótulo + data; o jsonb de detalhe não vai para o DOM.
    trecho = js.split("async function carregarLogSeguranca", 1)[1][:2500]
    assert "item.detail" not in trecho
    assert "escaparHtml(rotulo)" in trecho


# ----------------------------------------------------------------------
# s9 — SEO e noindex de áreas privadas
# ----------------------------------------------------------------------

def _servidor():
    spec = importlib.util.spec_from_file_location("serve_solitude", RAIZ / "serve.py")
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_servidor_marca_areas_privadas_como_noindex():
    serve = _servidor()
    for rota in ("/painel", "/conta", "/perfil", "/biblioteca", "/admin", "/api/pix/webhook"):
        assert serve.rota_privada(rota), rota
    for rota in ("/", "/sobre", "/faq", "/termos", "/privacidade", "/contato", "/denuncia"):
        assert not serve.rota_privada(rota), rota


def test_servidor_entrega_area_privada_e_cabecalho_de_bloqueio():
    serve = _servidor()
    assert serve.URLS_LIMPA["/painel"] == "index.html"
    assert "X-Robots-Tag" in Path(RAIZ / "serve.py").read_text(encoding="utf-8")


def test_paginas_publicas_tem_canonical_e_open_graph():
    paginas = {
        "index.html": "https://solitudescan.com/",
        "sobre.html": "https://solitudescan.com/sobre",
        "faq.html": "https://solitudescan.com/faq",
        "termos.html": "https://solitudescan.com/termos",
        "privacidade.html": "https://solitudescan.com/privacidade",
        "contato.html": "https://solitudescan.com/contato",
        "denuncia.html": "https://solitudescan.com/denuncia",
    }
    for arquivo, canonical in paginas.items():
        html = _texto(arquivo)
        assert f'rel="canonical" href="{canonical}"' in html, arquivo
        assert 'property="og:title"' in html, arquivo
        assert 'property="og:url"' in html, arquivo
        assert 'property="og:image"' in html, arquivo
        assert 'name="twitter:card"' in html, arquivo


def test_pagina_404_e_paginas_publicas_nao_se_confundem():
    assert 'content="noindex"' in _texto("404.html")
    for arquivo in ("index.html", "sobre.html", "faq.html", "termos.html", "privacidade.html"):
        assert "noindex" not in _texto(arquivo).lower(), arquivo


# ----------------------------------------------------------------------
# EDI-05 — UI de equipes no painel
# ----------------------------------------------------------------------

def test_painel_admin_tem_aba_de_equipes_ligada_as_tabelas():
    html = _texto("index.html")
    js = _texto("script.js")
    assert 'data-tab="equipes"' in html
    assert 'id="adminTabEquipes"' in html
    assert 'id="equipeForm"' in html and 'id="equipeNome"' in html
    assert "equipes: carregarEquipesAdmin" in js
    assert "from('teams')" in js
    assert "from('team_members')" in js
    assert "from('work_team')" in js


def test_criacao_de_equipe_exige_admin_e_nome_valido():
    js = _texto("script.js")
    trecho = js.split("async function criarEquipeAdmin", 1)[1][:900]
    assert "AppState.usuario.isAdmin" in trecho
    assert "nome.length < 2" in trecho


# ----------------------------------------------------------------------
# s10 — auditoria do leitor
# ----------------------------------------------------------------------

def test_leitor_bloqueia_capitulo_vip_para_nao_assinante():
    js = _texto("script.js")
    trecho = js.split("async function abrirLeitor", 1)[1][:1200]
    assert "capitulo.vipOnly" in trecho
    assert "abrirModalVip()" in trecho


def test_leitor_salva_progresso_ao_fechar_e_periodicamente():
    js = _texto("script.js")
    fechar = js.split("function fecharLeitor", 1)[1][:400]
    assert "salvarProgressoRemoto(_progressoUltimoPct)" in fechar
    assert "_progressoTimer = setTimeout(" in js


def test_leitor_sanitiza_paginas_e_mantem_atalhos():
    js = _texto("script.js")
    assert "function prepararImagensLeitor" in js
    assert "function iniciarAtalhosTecladoLeitor" in js
    # As páginas nunca usam image_url cru: passam por URL assinada + sanitização.
    trecho = js.split("async function carregarPaginasCapitulo", 1)[1][:2000]
    assert "criarUrlAssinadaPagina" in trecho
    assinada = js.split("async function criarUrlAssinadaPagina", 1)[1][:900]
    assert "createSignedUrl" in assinada
    assert "sanitizarUrlImagem" in assinada


def test_leitor_tem_navegacao_entre_capitulos():
    js = _texto("script.js")
    assert "function navegarCapitulo(direcao)" in js
    assert "function inverterOrdemCapitulos" in js
