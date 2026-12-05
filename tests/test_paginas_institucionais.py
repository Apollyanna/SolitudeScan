"""Contrato das páginas institucionais do SolitudeScan.

Garante que as páginas /sobre e /faq existam, sigam a identidade visual das
demais páginas legais, estejam ligadas na navegação, no sitemap, no service
worker e sejam resolvidas pelas URLs limpas do servidor.
"""

import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def ler(nome):
    with open(os.path.join(RAIZ, nome), encoding="utf-8") as f:
        return f.read()


PAGINAS = {
    "sobre.html": "Sobre o SolitudeScan",
    "faq.html": "Perguntas frequentes",
}


def test_paginas_institucionais_existem_com_identidade():
    for arquivo, titulo in PAGINAS.items():
        html = ler(arquivo)
        assert titulo in html, f"{arquivo} sem título esperado"
        assert 'class="legal-page"' in html, f"{arquivo} fora do padrão legal-page"
        assert "style.css" in html, f"{arquivo} sem o CSS principal"
        assert "efeitos.css" in html, f"{arquivo} sem a camada de efeitos"
        assert "efeitos.js" in html, f"{arquivo} sem o script de efeitos"
        assert 'lang="pt-BR"' in html
        assert 'rel="canonical"' in html
        # Nada de página "crua": precisa de seções estruturadas.
        assert html.count("<h2>") >= 3, f"{arquivo} com estrutura insuficiente"


def test_paginas_nao_prometem_automacao_inexistente():
    """A confirmação de Pix é manual; nenhuma página pode afirmar o contrário."""
    for arquivo in PAGINAS:
        html = ler(arquivo).lower()
        assert "liberação automática" not in html
        assert "liberacao automatica" not in html


def test_serve_py_resolve_urls_limpas():
    servidor = ler("serve.py")
    assert '"/sobre": "sobre.html"' in servidor
    assert '"/faq": "faq.html"' in servidor


def test_service_worker_precacheia_paginas():
    sw = ler("sw.js")
    assert "'/sobre.html'" in sw
    assert "'/faq.html'" in sw
    versao = re.search(r"const CACHE = 'solitude-v(\d+)';", sw)
    assert versao and int(versao.group(1)) >= 11, "cache do service worker não foi versionado"


def test_sitemap_lista_paginas():
    mapa = ler("sitemap.xml")
    assert "https://solitudescan.com/sobre" in mapa
    assert "https://solitudescan.com/faq" in mapa


def test_rodape_do_index_liga_as_paginas():
    index = ler("index.html")
    assert 'href="/sobre"' in index
    assert 'href="/faq"' in index


def test_paginas_cruzam_links_entre_si():
    for arquivo in PAGINAS:
        html = ler(arquivo)
        assert 'href="/termos"' in html
        assert 'href="/privacidade"' in html
        assert 'href="/contato"' in html
        assert 'href="/denuncia"' in html
