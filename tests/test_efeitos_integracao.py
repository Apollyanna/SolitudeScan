"""Contrato de integracao da camada de efeitos visuais.

Os efeitos vivem em dois arquivos (efeitos.css / efeitos.js) e precisam estar
ligados em TODAS as paginas publicas e no precache do service worker. Se uma
pagina nova esquecer o <link> ou o <script>, ela cai silenciosamente para o
visual estatico — sem erro de console, sem teste falhando. Estes testes travam
essa integracao e as salvaguardas de acessibilidade.

Nao testam aparencia: verificam presenca e contrato estrutural.
"""

from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

PAGINAS = [
    "index.html",
    "404.html",
    "contato.html",
    "denuncia.html",
    "privacidade.html",
    "termos.html",
]

CSS = (RAIZ / "efeitos.css").read_text(encoding="utf-8")
JS = (RAIZ / "efeitos.js").read_text(encoding="utf-8")
SW = (RAIZ / "sw.js").read_text(encoding="utf-8")


def test_toda_pagina_carrega_os_efeitos():
    for pagina in PAGINAS:
        html = (RAIZ / pagina).read_text(encoding="utf-8")
        assert "efeitos.css" in html, f"{pagina} nao carrega efeitos.css"
        assert "efeitos.js" in html, f"{pagina} nao carrega efeitos.js"


def test_efeitos_entram_no_precache_do_service_worker():
    assert "'/efeitos.css'" in SW, "efeitos.css fora do CORE do service worker"
    assert "'/efeitos.js'" in SW, "efeitos.js fora do CORE do service worker"


def test_css_respeita_reducao_de_movimento():
    assert "prefers-reduced-motion" in CSS, "falta a media query de reducao de movimento"
    # O conteudo so pode ser ocultado quando o JS confirmou que vai animar.
    assert "fx-ready" in CSS, "as regras de ocultacao precisam exigir html.fx-ready"


def test_js_respeita_reducao_de_movimento():
    assert "prefers-reduced-motion" in JS
    assert "matchMedia" in JS
    assert "fx-ready" in JS, "o JS precisa sinalizar a inicializacao no html"


def test_revelacao_usa_observador_de_interseccao():
    assert "IntersectionObserver" in JS, "sem IntersectionObserver a revelacao vira poll"
    assert "fx-reveal" in CSS and "fx-reveal" in JS, "classe de revelacao precisa existir nos dois"


def test_planos_vip_tem_superficie_de_vidro():
    assert ".vip-card" in CSS, "os planos VIP precisam de regra propria"
    assert "backdrop-filter" in CSS, "glassmorphism exige backdrop-filter"


def test_cinema_e_tilt_existem_nos_dois_arquivos():
    for marca in ("fx-tilt", "fx-cinema"):
        assert marca in CSS, f"{marca} sem regra de estilo"
        assert marca in JS, f"{marca} sem comportamento"


def test_escrita_no_html_nao_usa_innerhtml_em_entrada_de_usuario():
    """O modulo nao pode introduzir superficie de XSS.

    As unicas escritas em innerHTML no efeitos.js sao icones fixos de interface
    (expandir/fechar). Este teste falha se alguem passar a interpolar dados.
    """
    for linha in JS.splitlines():
        if "innerHTML" in linha:
            assert "${" not in linha and " + " not in linha, (
                "innerHTML com interpolacao no efeitos.js: " + linha.strip()
            )
