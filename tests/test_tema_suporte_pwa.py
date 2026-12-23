"""Regressões de tema (claro/escuro), canais de suporte e base PWA."""
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
LEGAIS = ["contato.html", "faq.html", "sobre.html", "termos.html",
          "privacidade.html", "denuncia.html", "404.html"]


def _texto(nome):
    return (RAIZ / nome).read_text(encoding="utf-8")


def _luminancia(hexa):
    h = hexa.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    canais = []
    for i in (0, 2, 4):
        v = int(h[i:i + 2], 16) / 255
        canais.append(v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4)
    r, g, b = canais
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contraste(frente, fundo):
    a, b = _luminancia(frente), _luminancia(fundo)
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


def _bloco(css, seletor):
    blocos = re.findall(re.escape(seletor) + r"\s*\{([^}]*)\}", css)
    assert blocos, f"bloco CSS {seletor} não encontrado"
    return "\n".join(blocos)


def _token(css, seletor, nome):
    bloco = _bloco(css, seletor)
    achados = re.findall(re.escape(nome) + r":\s*(#[0-9a-fA-F]{3,6})", bloco)
    assert achados, f"token {nome} ausente em {seletor}"
    return achados[-1]  # vale o último bloco (regra de cascata)


# --------------------------------------------------------------------- tema


def test_paginas_legais_carregam_tema_compartilhado():
    for pagina in LEGAIS:
        html = _texto(pagina)
        assert "/tema.js" in html, f"{pagina} sem tema.js"
        assert "data-tema-toggle" in html, f"{pagina} sem botão de tema"
        if "legal-back" in html:
            assert "legal-top" in html, f"{pagina} sem cabeçalho com voltar/tema"


def test_tema_js_usa_a_mesma_chave_do_app():
    tema = _texto("tema.js")
    app = _texto("script.js")
    assert "solitude_theme" in tema
    assert "solitude_theme" in app
    assert "html.classList.contains('light')" in tema


def test_app_aplica_tema_no_carregamento():
    app = _texto("script.js")
    assert "aplicarTemaAutomatico();" in app
    assert "inicializarBotaoTema();" in app


def test_contraste_modo_claro_atende_aa():
    css = _texto("style.css")
    bloco = _bloco(css, "html.light")
    fundo = _token(css, "html.light", "--fundo")
    card = _token(css, "html.light", "--fundo-card")
    texto = _token(css, "html.light", "--texto")
    texto2 = _token(css, "html.light", "--texto-2")
    texto3 = _token(css, "html.light", "--texto-3")
    primaria = _token(css, "html.light", "--primaria")
    rosa = _token(css, "html.light", "--rosa-claro")
    assert "--texto-3" in bloco and "--primaria" in bloco, "tokens do claro ausentes"
    assert _contraste(texto, fundo) >= 7
    assert _contraste(texto2, fundo) >= 4.5
    assert _contraste(texto3, fundo) >= 4.5, "texto-3 do claro precisa de 4.5:1"
    assert _contraste(texto3, card) >= 4.5
    assert _contraste(primaria, card) >= 4.5, "primária como texto no claro"
    assert _contraste(rosa, fundo) >= 4.5, "links/rotulos com --rosa-claro no claro"
    assert _contraste(rosa, card) >= 4.5


def test_contraste_modo_escuro_atende_aa():
    css = _texto("style.css")
    fundo = _token(css, ":root", "--fundo")
    card = _token(css, ":root", "--fundo-card")
    assert _contraste(_token(css, ":root", "--texto"), fundo) >= 7
    assert _contraste(_token(css, ":root", "--texto-2"), card) >= 4.5
    assert _contraste(_token(css, ":root", "--texto-3"), card) >= 4.5


def test_hovers_do_claro_nao_herdam_branco():
    css = _texto("style.css")
    for seletor in ("html.light .nav-btn:hover", "html.light .btn-secondary:hover",
                    "html.light .legal-page a:hover", "html.light .legal-back:hover",
                    "html.light .btn-ghost:hover", "html.light .close-btn:hover",
                    "html.light .search-clear:hover", "html.light .btn-danger:hover"):
        assert seletor in css, f"falta override de contraste: {seletor}"


def test_item_ativo_do_menu_legivel_no_claro():
    css = _texto("style.css")
    assert "html.light .nav-link.active { background: var(--primaria); color: #fff; }" in css
    assert "html.light .nav-link.active i { color: #fff; }" in css
    # fundo sólido no claro: #be185d com branco fica acima de 4.5:1
    assert _contraste("#be185d", "#ffffff") >= 4.5


def test_link_das_paginas_legais_usa_token_corrigido_no_claro():
    css = _texto("style.css")
    assert ".legal-page a { color: var(--rosa-claro)" in css
    bloco = _bloco(css, "html.light")
    assert "--rosa-claro: #c2185b" in bloco, "token de link precisa escurecer no claro"


def test_paginas_legais_sem_tema_escuro_fixo_em_linha():
    # class="dark" no <html> é só o estado inicial; tema.js troca para .light
    for pagina in LEGAIS:
        html = _texto(pagina)
        assert 'class="dark"' in html
        assert 'html.light' not in html


# ------------------------------------------------------------------ suporte


def test_contato_tem_canais_de_suporte_funcionais():
    html = _texto("contato.html")
    assert 'mailto:solitudescanoficial@gmail.com' in html
    assert 'subject=' in html, "mailto sem assunto pronto"
    assert 'data-copiar="solitudescanoficial@gmail.com"' in html
    assert 'href="https://discord.gg/' in html
    assert "Se o convite estiver expirado" in html


def test_nenhum_link_de_suporte_vazio_ou_placeholder():
    for pagina in LEGAIS:
        html = _texto(pagina)
        for href in re.findall(r'href="([^"]*)"', html):
            assert href.strip() not in ("", "#"), f"{pagina} com link vazio: {href!r}"
            assert "exemplo.com" not in href and "TODO" not in href


def test_pagina_de_contato_alcancavel_pelo_app():
    app = _texto("script.js")
    index = _texto("index.html")
    assert "/contato" in index
    assert "solitudescanoficial@gmail.com" in app


# ---------------------------------------------------------------------- PWA


def test_service_worker_tem_cache_novo_com_tema_e_paginas():
    sw = _texto("sw.js")
    m = re.search(r"const CACHE = 'solitude-v(\d+)'", sw)
    assert m and int(m.group(1)) >= 13, "cache do service worker não foi atualizado"
    for arquivo in ("/tema.js", "/contato.html", "/termos.html",
                    "/privacidade.html", "/denuncia.html"):
        assert arquivo in sw, f"service worker sem {arquivo}"


def test_manifest_e_app_instalavel():
    manifest = json.loads(_texto("manifest.webmanifest"))
    assert manifest["display"] == "standalone"
    assert manifest["start_url"] == "/"
    atalhos = {s["url"] for s in manifest["shortcuts"]}
    assert "/contato" in atalhos
    for icone in manifest["icons"]:
        assert (RAIZ / icone["src"].lstrip("/")).exists(), f"ícone ausente: {icone}"
    assert manifest["theme_color"].startswith("#")


def test_manifest_registrado_e_icones_presentes():
    for pagina in LEGAIS:
        html = _texto(pagina)
        assert 'rel="manifest"' in html, f"{pagina} sem manifest"
        assert 'rel="icon"' in html, f"{pagina} sem favicon"
        if pagina != "404.html":
            assert 'rel="canonical"' in html, f"{pagina} sem canonical"
    for archivo in ("icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"):
        assert (RAIZ / archivo).exists()
