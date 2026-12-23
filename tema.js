/* ============================================================================
   Tema compartilhado — páginas legais, 404 e afins
   - aplica a preferência salva em localStorage ('solitude_theme'), a mesma do app
   - liga botões [data-tema-toggle] e [data-copiar]
   - mantém o <meta name="theme-color"> coerente com o tema ativo
   ========================================================================== */
(function () {
  var CHAVE = 'solitude_theme';
  var html = document.documentElement;

  function lerSalvo() {
    try { return localStorage.getItem(CHAVE); } catch (e) { return null; }
  }

  function aplicar(tema) {
    html.classList.toggle('dark', tema !== 'light');
    html.classList.toggle('light', tema === 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', tema === 'light' ? '#f7f5fa' : '#0c070f');
    var icone = document.querySelectorAll('[data-tema-toggle] i');
    for (var i = 0; i < icone.length; i++) {
      icone[i].className = tema === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
    }
  }

  function temaSalvo() {
    var salvo = lerSalvo();
    if (salvo === 'light' || salvo === 'dark') return salvo;
    var h = new Date().getHours();
    return (h >= 18 || h < 6) ? 'dark' : 'light';
  }

  aplicar(temaSalvo());

  function alternarTema() {
    var atual = html.classList.contains('light') ? 'light' : 'dark';
    var novo = atual === 'light' ? 'dark' : 'light';
    aplicar(novo);
    try { localStorage.setItem(CHAVE, novo); } catch (e) {}
  }

  function copiarFallback(texto, feito) {
    var area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(area);
    if (ok) feito();
  }

  function copiarTexto(texto, botao) {
    var marcar = function () {
      var original = botao.innerHTML;
      botao.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Copiado';
      setTimeout(function () { botao.innerHTML = original; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(marcar).catch(function () {
        copiarFallback(texto, marcar);
      });
    } else {
      copiarFallback(texto, marcar);
    }
  }

  function ligar() {
    aplicar(temaSalvo());
    var toggles = document.querySelectorAll('[data-tema-toggle]');
    for (var i = 0; i < toggles.length; i++) toggles[i].addEventListener('click', alternarTema);
    var copias = document.querySelectorAll('[data-copiar]');
    for (var j = 0; j < copias.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          copiarTexto(btn.getAttribute('data-copiar'), btn);
        });
      })(copias[j]);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar);
  else ligar();
})();
