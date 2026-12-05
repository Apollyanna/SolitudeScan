/* ==========================================================================
   SOLITUDESCAN — CAMADA DE QUALIDADE (MONITORAMENTO + ATALHO DE TECLADO)
   Arquivo isolado: não interfere em script.js, plataforma.js nem efeitos.js.
   Nenhum dado pessoal é enviado: apenas mensagem, arquivo, linha e rota.
   ========================================================================== */
(function () {
  'use strict';

  var LIMITE_ENVIOS = 8;
  var enviados = 0;
  var vistos = {};

  function limpar(valor, maximo) {
    return String(valor == null ? '' : valor).slice(0, maximo);
  }

  function enviar(dados) {
    if (enviados >= LIMITE_ENVIOS) return;
    var chave = (dados.mensagem || '') + '|' + (dados.arquivo || '');
    if (vistos[chave]) return;
    vistos[chave] = true;
    enviados += 1;
    try {
      fetch('/api/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
        keepalive: true
      }).catch(function () { /* falha de telemetria nunca quebra a página */ });
    } catch (erro) { /* ambiente sem fetch: silêncio proposital */ }
  }

  // Erros de JavaScript e falhas de recurso (script, estilo, imagem).
  window.addEventListener('error', function (evento) {
    var alvo = evento.target || {};
    var tag = (alvo.tagName || '').toUpperCase();
    if (tag && tag !== 'SCRIPT' && tag !== 'LINK' && tag !== 'IMG') return;
    enviar({
      tipo: tag ? 'recurso' : 'erro',
      mensagem: limpar(evento.message || ('falha ao carregar ' + tag), 300),
      arquivo: limpar(String(evento.filename || alvo.src || alvo.href || '').split('?')[0], 200),
      linha: Number(evento.lineno || 0),
      pagina: limpar(location.pathname, 120)
    });
  }, true);

  // Promessas rejeitadas sem tratamento (inclui chamadas ao Supabase).
  window.addEventListener('unhandledrejection', function (evento) {
    var motivo = evento.reason || {};
    enviar({
      tipo: 'promessa',
      mensagem: limpar(motivo.message || motivo, 300),
      arquivo: '',
      linha: 0,
      pagina: limpar(location.pathname, 120)
    });
  });

  // Atalho "pular para o conteúdo": acessibilidade por teclado.
  function inserirAtalho() {
    if (document.querySelector('.pular-para-conteudo')) return;
    var principal = document.querySelector(
      'main, #conteudoPrincipal, [role="main"], #app, #mainContent'
    );
    if (!principal) return;
    if (!principal.id) principal.id = 'conteudoPrincipal';
    if (!principal.hasAttribute('tabindex')) principal.setAttribute('tabindex', '-1');
    var link = document.createElement('a');
    link.className = 'pular-para-conteudo';
    link.href = '#' + principal.id;
    link.textContent = 'Pular para o conteúdo';
    document.body.insertBefore(link, document.body.firstChild);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inserirAtalho);
  } else {
    inserirAtalho();
  }
})();
