/* ============================================================================
   SOLITUDESCAN — efeitos.js
   Camada de movimento do site. Não conhece dados, banco ou autenticação:
   apenas observa o DOM (inclusive o que o script.js renderiza depois) e
   aplica profundidade, revelação e interação.

   Regras:
   - Sem JS ou com erro: nada é escondido (as regras de ocultação exigem
     html.fx-ready, adicionada só no fim da inicialização).
   - prefers-reduced-motion: o módulo se desliga por completo e reage a
     mudanças em tempo real.
   - Um único rAF para todos os cálculos de ponteiro e rolagem.
   - Leitores e modais ficam fora: nada de tilt, spotlight ou revelação
     atrasando a leitura.
   ========================================================================== */
(function () {
  'use strict';

  var raiz = document.documentElement;
  var mediaMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mediaFino = window.matchMedia('(hover: hover) and (pointer: fine)');

  var ativo = false;
  var observador = null;
  var observadorMutacao = null;
  var diagonais = [];
  var quadro = 0;
  var eventoPendente = null;
  var alvoTilt = null;

  var SELETOR_BLOCOS = [
    '.section-title',
    '.info-card',
    '.faq-item',
    '.profile-card',
    '.action-card',
    '.footer-col',
    '.empty-state',
    '.payment-row',
    '.genre-card',
    '.vip-compare',
    '.vip-transparency',
    '.vip-account'
  ].join(',');

  /* ------------------------------------------------------------------ apoio */

  function animavel(el) {
    if (!el || !el.getBoundingClientRect) return false;
    if (el.closest('.modal, .reader-modal, #readerModal, [hidden]')) return false;
    var painel = el.closest('[role="tabpanel"]');
    if (painel && !painel.classList.contains('active')) return false;
    return true;
  }

  function pedirQuadro(fn) {
    if (quadro) return;
    quadro = window.requestAnimationFrame(function () {
      quadro = 0;
      fn();
    });
  }

  function definir(el, nome, valor) {
    if (el && el.style) el.style.setProperty(nome, valor);
  }

  /* --------------------------------------------------------------- revelação */

  function configurarObservador() {
    if (!('IntersectionObserver' in window)) {
      revelarTudo();
      return;
    }
    observador = new IntersectionObserver(function (entradas) {
      for (var i = 0; i < entradas.length; i++) {
        var entrada = entradas[i];
        if (!entrada.isIntersecting) continue;
        entrada.target.classList.add('fx-in');
        observador.unobserve(entrada.target);
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  }

  function observar(el) {
    if (observador) observador.observe(el);
    else el.classList.add('fx-in');
  }

  function preparar(el, classes, atraso) {
    if (!el || el.hasAttribute('data-fx-marcado') || !animavel(el)) return;
    el.setAttribute('data-fx-marcado', '');
    el.className += ' ' + classes;
    if (typeof atraso === 'number') definir(el, '--fx-delay', atraso + 'ms');
    observar(el);
  }

  function adicionarBrilho(el) {
    if (!el || el.querySelector(':scope > .fx-glare')) return;
    var brilho = document.createElement('span');
    brilho.className = 'fx-glare';
    brilho.setAttribute('aria-hidden', 'true');
    el.appendChild(brilho);
  }

  function revelarTudo() {
    var pendentes = document.querySelectorAll('.fx-reveal, .fx-reveal--mascara');
    for (var i = 0; i < pendentes.length; i++) pendentes[i].classList.add('fx-in');
  }

  /* Garantia: nada fica invisível se um observador não disparar. */
  function revelarVisiveis() {
    var pendentes = document.querySelectorAll('.fx-reveal:not(.fx-in), .fx-reveal--mascara:not(.fx-in)');
    var altura = window.innerHeight || 800;
    for (var i = 0; i < pendentes.length; i++) {
      var r = pendentes[i].getBoundingClientRect();
      if (r.top < altura * 1.1 && r.bottom > -160) pendentes[i].classList.add('fx-in');
    }
  }

  /* ------------------------------------------------------------------ marcação */

  function marcarCartoes() {
    var cartoes = document.querySelectorAll('.manga-card:not([data-fx-marcado])');
    for (var i = 0; i < cartoes.length; i++) {
      var el = cartoes[i];
      if (!animavel(el)) continue;
      var pai = el.parentElement;
      var indice = pai ? Array.prototype.indexOf.call(pai.children, el) : 0;
      preparar(el, 'fx-reveal fx-tilt', Math.min(indice, 7) * 55);
      adicionarBrilho(el);
    }
  }

  function marcarVip() {
    var planos = document.querySelectorAll('.vip-card:not([data-fx-marcado])');
    for (var i = 0; i < planos.length; i++) {
      preparar(planos[i], 'fx-reveal fx-tilt', i * 90);
      adicionarBrilho(planos[i]);
    }
  }

  function marcarBlocos() {
    var blocos = document.querySelectorAll(SELETOR_BLOCOS + ':not([data-fx-marcado])');
    for (var i = 0; i < blocos.length; i++) {
      var el = blocos[i];
      if (el.classList.contains('section-title')) {
        preparar(el, 'fx-reveal fx-titulo');
      } else {
        preparar(el, 'fx-reveal');
      }
    }
  }

  function marcarTitulos() {
    var titulos = document.querySelectorAll('.section-title:not([data-fx-marcado])');
    for (var i = 0; i < titulos.length; i++) {
      preparar(titulos[i], 'fx-reveal fx-titulo');
    }
  }

  function marcarDiagonais() {
    var candidatos = document.querySelectorAll('.hero-slide .hero-bg');
    for (var i = 0; i < candidatos.length; i++) {
      if (candidatos[i].hasAttribute('data-fx-diag')) continue;
      candidatos[i].setAttribute('data-fx-diag', mediaFino.matches ? '0.8' : '0.45');
    }
    diagonais = Array.prototype.slice.call(document.querySelectorAll('[data-fx-diag]'));
  }

  function marcarSecoes() {
    var secoes = document.querySelectorAll('#heroBannerSection, .vip-hero, .vip-plans-grid');
    for (var i = 0; i < secoes.length; i++) {
      var secao = secoes[i];
      if (secao.hasAttribute('data-fx-spot')) continue;
      secao.setAttribute('data-fx-spot', '');
      var brilho = document.createElement('span');
      brilho.className = 'fx-spot';
      brilho.setAttribute('aria-hidden', 'true');
      secao.insertBefore(brilho, secao.firstChild);
    }
    adicionarOrnamentos('#heroBannerSection', '.vip-hero');
  }

  function adicionarOrnamentos() {
    var alvos = document.querySelectorAll('#heroBannerSection, .vip-hero');
    for (var i = 0; i < alvos.length; i++) {
      var alvo = alvos[i];
      if (alvo.querySelector(':scope > .fx-orb')) continue;
      var orbA = document.createElement('span');
      orbA.className = 'fx-orb fx-orb--a';
      orbA.setAttribute('aria-hidden', 'true');
      var orbB = document.createElement('span');
      orbB.className = 'fx-orb fx-orb--b';
      orbB.setAttribute('aria-hidden', 'true');
      alvo.appendChild(orbA);
      alvo.appendChild(orbB);
    }
  }

  function marcarBotoes() {
    var botoes = document.querySelectorAll('.btn-primary:not([data-fx-marcado])');
    for (var i = 0; i < botoes.length; i++) {
      var botao = botoes[i];
      if (!animavel(botao)) continue;
      botao.setAttribute('data-fx-marcado', '');
      botao.classList.add('fx-liquid');
      var fluxo = document.createElement('span');
      fluxo.className = 'fx-liquid-fluxo';
      fluxo.setAttribute('aria-hidden', 'true');
      var luz = document.createElement('span');
      luz.className = 'fx-liquid-luz';
      luz.setAttribute('aria-hidden', 'true');
      botao.insertBefore(luz, botao.firstChild);
      botao.insertBefore(fluxo, botao.firstChild);
    }
  }

  function marcarTudo() {
    marcarCartoes();
    marcarVip();
    marcarTitulos();
    marcarBlocos();
    marcarBotoes();
    marcarDiagonais();
    marcarSecoes();
    configurarCinema();
    atualizarDiagonais();
  }

  /* ------------------------------------------------------------ cinema / vídeo */

  var cinemaAberto = null;
  var focoAnterior = null;

  function configurarCinema() {
    var slides = document.querySelectorAll('.hero-slide');
    for (var i = 0; i < slides.length; i++) {
      var slide = slides[i];
      if (slide.querySelector(':scope > .fx-expand-btn')) continue;
      var midia = slide.querySelector('.hero-bg, video');
      if (!midia) continue;
      var botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'fx-expand-btn';
      botao.setAttribute('aria-label', 'Expandir banner em tela cheia');
      botao.innerHTML = '<i class="fa-solid fa-expand" aria-hidden="true"></i>';
      botao.addEventListener('click', function (evento) {
        evento.preventDefault();
        evento.stopPropagation();
        var alvo = evento.currentTarget.parentElement;
        var fonte = alvo ? alvo.querySelector('.hero-bg, video') : null;
        if (fonte) abrirCinema(fonte);
      });
      slide.appendChild(botao);
    }
  }

  function abrirCinema(midia) {
    fecharCinema();
    focoAnterior = document.activeElement;
    var sobreposicao = document.createElement('div');
    sobreposicao.className = 'fx-cinema';
    sobreposicao.setAttribute('role', 'dialog');
    sobreposicao.setAttribute('aria-modal', 'true');
    sobreposicao.setAttribute('aria-label', 'Banner em tela cheia');

    var caixa = document.createElement('div');
    caixa.className = 'fx-cinema-midia';

    var clone;
    if (midia.tagName === 'VIDEO') {
      clone = document.createElement('video');
      clone.src = midia.currentSrc || midia.src;
      clone.controls = true;
      clone.autoplay = true;
      clone.muted = true;
      clone.playsInline = true;
      if (midia.poster) clone.poster = midia.poster;
    } else {
      clone = document.createElement('img');
      clone.src = midia.currentSrc || midia.src;
      clone.alt = midia.alt || 'Banner da obra';
    }

    var fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'fx-cinema-fechar';
    fechar.setAttribute('aria-label', 'Fechar tela cheia');
    fechar.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

    caixa.appendChild(clone);
    sobreposicao.appendChild(caixa);
    sobreposicao.appendChild(fechar);
    document.body.appendChild(sobreposicao);
    document.body.classList.add('fx-trava-scroll');
    cinemaAberto = sobreposicao;

    sobreposicao.addEventListener('click', function (evento) {
      if (evento.target === sobreposicao) fecharCinema();
    });
    fechar.addEventListener('click', fecharCinema);
    document.addEventListener('keydown', aoTeclarCinema);

    window.requestAnimationFrame(function () {
      sobreposicao.classList.add('fx-cinema-aberto');
    });
    fechar.focus();
  }

  function aoTeclarCinema(evento) {
    if (evento.key === 'Escape') fecharCinema();
  }

  function fecharCinema() {
    if (!cinemaAberto) return;
    document.removeEventListener('keydown', aoTeclarCinema);
    var caixa = cinemaAberto.querySelector('video');
    if (caixa) { try { caixa.pause(); } catch (erro) { /* ignore */ } }
    cinemaAberto.remove();
    cinemaAberto = null;
    document.body.classList.remove('fx-trava-scroll');
    if (focoAnterior && focoAnterior.focus) {
      try { focoAnterior.focus(); } catch (erro) { /* ignore */ }
    }
    focoAnterior = null;
  }

  /* -------------------------------------------------------------- ponteiro */

  function aoMoverPonteiro(evento) {
    if (!mediaFino.matches) return;
    eventoPendente = evento;
    pedirQuadro(aplicarPonteiro);
  }

  function aplicarPonteiro() {
    var evento = eventoPendente;
    eventoPendente = null;
    if (!evento) return;
    var alvo = evento.target;
    if (!alvo || !alvo.closest) return;

    var cartao = alvo.closest('.fx-tilt');
    if (cartao !== alvoTilt) {
      if (alvoTilt) alvoTilt.classList.remove('fx-live');
      alvoTilt = cartao;
    }
    if (cartao) {
      var r = cartao.getBoundingClientRect();
      if (r.width && r.height) {
        var px = (evento.clientX - r.left) / r.width - 0.5;
        var py = (evento.clientY - r.top) / r.height - 0.5;
        var limite = cartao.classList.contains('vip-card') ? 5 : 8;
        definir(cartao, '--fx-ry', (px * limite).toFixed(2) + 'deg');
        definir(cartao, '--fx-rx', (-py * limite).toFixed(2) + 'deg');
        definir(cartao, '--fx-gx', ((px + 0.5) * 100).toFixed(1) + '%');
        definir(cartao, '--fx-gy', ((py + 0.5) * 100).toFixed(1) + '%');
        cartao.classList.add('fx-live');
      }
    }

    var secao = alvo.closest('[data-fx-spot]');
    if (secao) {
      var rs = secao.getBoundingClientRect();
      definir(secao, '--fx-mx', Math.round(evento.clientX - rs.left) + 'px');
      definir(secao, '--fx-my', Math.round(evento.clientY - rs.top) + 'px');
    }

    var liquido = alvo.closest('.fx-liquid');
    if (liquido) {
      var rl = liquido.getBoundingClientRect();
      definir(liquido, '--fx-lx', Math.round(evento.clientX - rl.left) + 'px');
      definir(liquido, '--fx-ly', Math.round(evento.clientY - rl.top) + 'px');
    }
  }

  function aoSairPonteiro(evento) {
    var destino = evento.relatedTarget;
    if (alvoTilt && (!destino || !alvoTilt.contains(destino))) {
      alvoTilt.classList.remove('fx-live');
      alvoTilt = null;
    }
  }

  /* ------------------------------------------------------------ rolagem diagonal */

  function atualizarDiagonais() {
    if (!diagonais.length) return;
    var altura = window.innerHeight || 800;
    var escala = mediaFino.matches ? 1 : 0.5;
    for (var i = 0; i < diagonais.length; i++) {
      var el = diagonais[i];
      var r = el.getBoundingClientRect();
      if (r.bottom < -240 || r.top > altura + 240) continue;
      var centro = r.top + r.height / 2;
      var progresso = Math.max(-1, Math.min(1, (centro - altura / 2) / altura));
      var velocidade = parseFloat(el.getAttribute('data-fx-diag')) || 0.6;
      definir(el, '--fx-diagx', (progresso * 26 * velocidade * escala).toFixed(1) + 'px');
      definir(el, '--fx-diagy', (progresso * -18 * velocidade * escala).toFixed(1) + 'px');
    }
  }

  function aoRolar() {
    pedirQuadro(atualizarDiagonais);
  }

  /* -------------------------------------------------------------- inicialização */

  function iniciar() {
    if (ativo || mediaMovimento.matches) return;
    ativo = true;
    raiz.classList.remove('fx-off');
    raiz.classList.add('fx-ready');

    configurarObservador();
    marcarTudo();
    revelarVisiveis();

    document.addEventListener('pointermove', aoMoverPonteiro, { passive: true });
    document.addEventListener('pointerout', aoSairPonteiro, { passive: true });
    window.addEventListener('scroll', aoRolar, { passive: true });
    window.addEventListener('resize', aoRolar, { passive: true });

    document.addEventListener('click', function (evento) {
      var aba = evento.target && evento.target.closest ? evento.target.closest('[data-tab]') : null;
      if (!aba) return;
      window.setTimeout(function () {
        marcarTudo();
        revelarVisiveis();
      }, 90);
    });

    if ('MutationObserver' in window) {
      var agendado = false;
      observadorMutacao = new MutationObserver(function () {
        if (agendado) return;
        agendado = true;
        window.setTimeout(function () {
          agendado = false;
          marcarTudo();
          revelarVisiveis();
        }, 120);
      });
      observadorMutacao.observe(document.body, { childList: true, subtree: true });
    }

    window.setTimeout(revelarVisiveis, 1500);
  }

  function desativar() {
    ativo = false;
    raiz.classList.remove('fx-ready');
    raiz.classList.add('fx-off');
    revelarTudo();
    fecharCinema();
    if (observador) { observador.disconnect(); observador = null; }
    if (observadorMutacao) { observadorMutacao.disconnect(); observadorMutacao = null; }
    document.removeEventListener('pointermove', aoMoverPonteiro);
    document.removeEventListener('pointerout', aoSairPonteiro);
    window.removeEventListener('scroll', aoRolar);
    window.removeEventListener('resize', aoRolar);
  }

  function aoMudarMovimento() {
    if (mediaMovimento.matches) desativar();
    else iniciar();
  }

  if (mediaMovimento.addEventListener) mediaMovimento.addEventListener('change', aoMudarMovimento);
  else if (mediaMovimento.addListener) mediaMovimento.addListener(aoMudarMovimento);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  } else {
    iniciar();
  }

  /* Exposto apenas para depuração/verificação manual. */
  window.SolitudeEfeitos = {
    iniciar: iniciar,
    desativar: desativar,
    abrirCinema: abrirCinema,
    fecharCinema: fecharCinema
  };
})();
