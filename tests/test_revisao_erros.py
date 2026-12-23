"""Testes de regressão da revisão geral de código (bugs corrigidos)."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def ler(nome):
    return (RAIZ / nome).read_text(encoding="utf-8")


def test_filtrar_por_ordem_re_renderiza_catalogo():
    js = ler("script.js")
    trecho = js.split("function filtrarPorOrdem")[1].split("\n}")[0]
    assert "dispatchEvent(new Event('change'" in trecho
    assert "aplicarFiltros" not in trecho


def test_csp_do_servidor_alinhada_ao_meta_e_headers():
    py = ler("serve.py")
    assert "https://cdn.jsdelivr.net" in py
    assert "object-src 'none'" in py
    assert "manifest-src 'self'" in py


def test_nav_painel_tem_id_e_e_removido_de_nao_staff():
    js = ler("plataforma.js")
    trecho = js.split("function injetarNavegacao")[1].split("/* ---")[0]
    assert "b.id = 'pfNavPainel'" in trecho
    assert "antigo.remove()" in trecho


def test_onclick_de_comentarios_usa_escapar_js_arg():
    js = ler("script.js")
    assert "function escaparJsArg" in js
    assert "curtirComentario('${id}'" not in js
    assert "confirmarExclusaoComentario('${id}'" not in js
    assert "curtirComentario(${idJs}, ${obraJs})" in js
    assert "confirmarExclusaoComentario(${idJs}, ${obraJs})" in js
