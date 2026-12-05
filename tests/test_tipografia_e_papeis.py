"""Contratos de tipografia (escala fluida), wordmark e papéis de acesso.

Estes testes garantem o que o proprietário pediu explicitamente:
- letras/tamanhos configurados de forma consistente (tokens com clamp);
- nome "SolitudeScan" com metade branca e metade rosa, com lettering;
- papéis ADM TOTAL, ADM e leitor existindo de verdade no código.
"""

import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def _texto(nome):
    return (RAIZ / nome).read_text(encoding="utf-8")


def test_escala_tipografica_fluida_e_completa():
    css = _texto("style.css")
    for token in ["--fs-xs", "--fs-sm", "--fs-md", "--fs-lg", "--fs-xl", "--fs-2xl", "--fs-3xl"]:
        assert re.search(re.escape(token) + r":\s*clamp\(", css), f"{token} deveria usar clamp()"
    for token in ["--lh-titulo", "--lh-texto", "--tracking-titulo"]:
        assert token + ":" in css, f"token {token} ausente"


def test_titulos_e_textos_herdam_a_escala():
    css = _texto("style.css")
    assert "TIPOGRAFIA v4" in css
    for regra in [".hero-title", ".section-title", ".section-sub", ".manga-title", ".footer-col h4"]:
        assert regra in css
    # Nenhum título deve ficar preso a um tamanho fixo antigo no bloco novo.
    bloco = css.split("TIPOGRAFIA v4", 1)[1]
    assert "h1 { font-size: var(--fs-3xl); }" in bloco
    assert ".section-title { font-size: var(--fs-xl);" in bloco


def test_logo_metade_branca_metade_rosa_com_lettering():
    css = _texto("style.css")
    bloco = css.split(".logo-text {", 1)[1][:700]
    assert "-webkit-text-fill-color: #ffffff" in bloco, "metade 'Solitude' deve ser branca"
    assert "letter-spacing" in bloco, "wordmark precisa de lettering"
    assert "background: none" in bloco, "gradiente antigo cobria as duas metades"
    destaque = css.split(".logo-text .highlight {", 1)[1][:400]
    assert "var(--primaria)" in destaque, "metade 'Scan' deve ser rosa"

    html = _texto("index.html")
    assert 'Solitude<span class="highlight">Scan</span>' in html


def test_css_versionado_nos_html():
    for pagina in RAIZ.glob("*.html"):
        conteudo = pagina.read_text(encoding="utf-8")
        if "style.css" in conteudo:
            assert "style.css?v=7" in conteudo, f"{pagina.name} usa versão antiga do CSS"


def test_papeis_adm_total_adm_e_leitor():
    js = _texto("script.js")
    assert "function ehAdmTotal" in js
    assert "function ehEquipe" in js
    assert "function rotuloPapel" in js
    assert "papel: 'leitor'" in js
    assert "from('staff_permissions')" in js
    assert "'ADM TOTAL'" in js and "'ADM'" in js

    # Painel: ADM TOTAL e ADM entram; leitor não.
    painel = js.split("function abrirPainelAdmin", 1)[1][:420]
    assert "ehEquipe()" in painel
    assert "AppState.usuario.isAdmin)" not in painel


def test_badge_e_visibilidade_seguem_o_papel():
    js = _texto("script.js")
    vip = js.split("function atualizarDisplayVip", 1)[1][:900]
    assert "ehAdmTotal()" in vip
    assert "ADM TOTAL" in vip
    assert "u.papel === 'adm'" in vip
    visibilidade = js.split("function atualizarVisibilidadeAdmin", 1)[1][:300]
    assert "ehEquipe()" in visibilidade
