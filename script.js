'use strict';

const CONFIG = Object.freeze({
  SUPABASE_URL: "https://zvpehjzbwastofjytogn.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp2cGVoanpid2FzdG9manl0b2duIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU1NDU0NjMsImV4cCI6MjEwMTEyMTQ2M30.KoB3qd86M5sVr_mcsixFAhBqv6rQxmW2LOWNs0_C1lg",
  CHAVE_PIX: "solitudescanoficial@gmail.com",
  TEMPO_PIX_SEGUNDOS: 270,
  DISCORD_URL: "https://discord.gg/fX3wUZBvk",
  PLANOS_DURACAO: Object.freeze({ 'VIP Mensal': 30, 'VIP Trimestral': 90, 'VIP Anual': 365 }),
  MAX_UPLOAD_SIZE: 50 * 1024 * 1024,
  RATE_LIMIT_COMENTARIO: 5000,
  MAX_COMENTARIO_LENGTH: 500,
  MAX_HISTORICO_ITEMS: 50
});

const PLACEHOLDERS = Object.freeze({
  AVATAR_SVG: "data:image/svg+xml," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' fill='#1a0f1e'/><circle cx='32' cy='24' r='12' fill='#ec4899'/><path d='M12 56c2-12 10-18 20-18s18 6 20 18z' fill='#ec4899'/></svg>"
  ),
  CAPA_PLACEHOLDER: "data:image/svg+xml," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 450'><rect width='300' height='450' fill='#1a0f1e'/><text x='150' y='225' fill='#ec4899' text-anchor='middle' font-size='14' font-family='sans-serif'>SolitudeScan</text></svg>"
  ),
  PAGINA_PLACEHOLDER: "data:image/svg+xml," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 1200'><rect width='800' height='1200' fill='#0c070f'/><text x='400' y='600' fill='#ec4899' text-anchor='middle' font-size='20' font-family='sans-serif'>Página indisponível</text></svg>"
  )
});

function lerLocal(chave, padrao) {
  try {
    const valor = JSON.parse(localStorage.getItem(chave) || 'null');
    return valor === null ? padrao : valor;
  } catch (e) {
    return padrao;
  }
}

const AppState = {
  supabase: null,
  usuario: {
    logado: false, id: null, nome: "LeitorSolitude", email: "",
    foto: PLACEHOLDERS.AVATAR_SVG, telefone: "",
    isVip: false, isAdmin: false, papel: 'leitor', planoVip: null, vipExpiraEm: null,
    favoritos: lerLocal('solitude_favoritos', []),
    historico: lerLocal('solitude_historico', [])
  },
  catalogo: { obrasRemotas: [], listaObras: [], generoAtual: 'Todos', termoBusca: '', statusFiltro: 'Todos', ordemFiltro: 'recentes' },
  leitor: { obraAtualId: null, capitulosObraAtual: [], indiceCapituloAtual: 0, ordemInvertida: false, nivelZoom: 100, modoImersivo: false },
  comentarios: { ultimoComentarioEm: 0, cache: {}, responderAComentarioId: null },
  notificacoes: { lista: [], dropdownAberto: false, canal: null },
  pix: { planoAtual: { plano: '', valor: '' }, solicitacaoAtual: null, timerInterval: null, expirado: false },
  hero: { indice: 0, obras: [], interval: null },
  listas: { personalizadas: [], modalEmEdicaoId: null, obraParaAdicionarId: null },
  perfil: { abaAtiva: 'historico' },
  admin: { editandoObraId: null, editandoCapituloId: null, obraAtualAdmin: null, capituloAtualAdmin: null, obrasCarregadas: false, usuariosCarregados: false, pagamentosCarregados: false },
  denuncia: { alvoAtual: null, tipo: '' },
  pwa: { deferredInstallPrompt: null },
  ui: { acaoConfirmada: null, ordemCapitulosInvertida: false, modalAtual: null },
  modais: { listaObras: [], listaUsuarios: [], listaPagamentos: [] }
};

if (!Array.isArray(AppState.usuario.favoritos)) AppState.usuario.favoritos = [];
if (!Array.isArray(AppState.usuario.historico)) AppState.usuario.historico = [];

try {
  if (typeof supabase !== 'undefined') {
    AppState.supabase = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  }
} catch (e) {
  console.warn('[SolitudeScan] Supabase indisponível, modo offline.');
}

function escaparHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Serializa um valor como literal JS seguro para uso dentro de atributos HTML.
// JSON.stringify cuida de aspas/escapes em JS; escaparHtml impede a quebra do atributo.
function escaparJsArg(valor) {
  return escaparHtml(JSON.stringify(String(valor ?? '')));
}

function sanitizarUrlImagem(url, fallback, paraHtml = true) {
  const valor = String(url ?? '').trim();
  if (!valor) return fallback;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(valor)) return valor;
  try {
    const parsed = new URL(valor, window.location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return paraHtml ? escaparHtml(parsed.href) : parsed.href;
    }
  } catch (e) {}
  return fallback;
}

function extrairPathStorage(referencia, bucket = 'chapters') {
  const valor = String(referencia ?? '').trim();
  if (!valor) return '';
  const marcadores = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/storage/v1/object/authenticated/${bucket}/`
  ];
  for (const marcador of marcadores) {
    const indice = valor.indexOf(marcador);
    if (indice !== -1) return decodeURIComponent(valor.slice(indice + marcador.length).split('?')[0]);
  }
  return valor.startsWith(`${bucket}/`) ? valor.slice(bucket.length + 1) : valor;
}

async function criarUrlAssinadaPagina(referencia) {
  if (!AppState.supabase) return '';
  const path = extrairPathStorage(referencia);
  if (!path) return '';
  const { data, error } = await AppState.supabase.storage.from('chapters').createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) {
    console.error('[SolitudeScan] Erro ao gerar URL assinada da página:', error);
    return '';
  }
  return sanitizarUrlImagem(data.signedUrl, '');
}

function validarEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function validarSenhaForte(senha) {
  return senha.length >= 8 && /[a-zA-Z]/.test(senha) && /[0-9]/.test(senha) && /[^a-zA-Z0-9]/.test(senha);
}

function ehUuid(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
}

function formatarNumero(num) {
  num = Number(num) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return String(num);
}

function formatarMoeda(valor) {
  if (typeof valor === 'string') {
    valor = Number(valor.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  }
  const numero = Number(valor);
  return 'R$ ' + (Number.isFinite(numero) ? numero : 0).toFixed(2).replace('.', ',');
}

function dataRelativa(iso) {
  if (!iso) return '';
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return 'há ' + min + ' min';
  const h = Math.floor(min / 60);
  if (h < 24) return 'há ' + h + 'h';
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 30) return 'há ' + d + ' dias';
  return new Date(iso).toLocaleDateString('pt-BR');
}

function formatarDataCompleta(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function debounce(fn, wait) {
  let t;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}

function mostrarToast(mensagem, tipo = 'info', duracao = 4000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const icons = { sucesso: 'fa-circle-check', erro: 'fa-circle-xmark', alerta: 'fa-triangle-exclamation', info: 'fa-circle-info' };
  const toast = document.createElement('div');
  toast.className = 'toast toast-' + tipo;
  toast.innerHTML = '<i class="fa-solid ' + (icons[tipo] || icons.info) + '" aria-hidden="true"></i><span>' + escaparHtml(mensagem) + '</span>';
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('toast-sair');
    setTimeout(() => toast.remove(), 300);
  }, duracao);
}

function toggleModal(modalId, forcar) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  const abrindo = typeof forcar === 'boolean' ? forcar : !modal.classList.contains('active');
  modal.classList.toggle('active', abrindo);
  const restante = document.querySelector('.modal.active');
  document.body.style.overflow = restante ? 'hidden' : '';
  if (abrindo) {
    AppState.ui.modalAtual = modalId;
    const foco = modal.querySelector('input:not([type="file"]), textarea, button, [tabindex]');
    if (foco) setTimeout(() => foco.focus(), 120);
  } else if (AppState.ui.modalAtual === modalId) {
    AppState.ui.modalAtual = restante ? restante.id : null;
  }
}

function fecharTodosModais() {
  document.querySelectorAll('.modal.active').forEach(m => m.classList.remove('active'));
  document.body.style.overflow = '';
  AppState.ui.modalAtual = null;
}

function abrirConfirmacao(titulo, msg, onOk) {
  const tituloEl = document.getElementById('confirmTitulo');
  const msgEl = document.getElementById('confirmMsg');
  if (tituloEl) tituloEl.textContent = titulo;
  if (msgEl) msgEl.textContent = msg;
  AppState.ui.acaoConfirmada = onOk;
  const btn = document.getElementById('confirmBtnOk');
  if (btn) {
    btn.onclick = () => {
      const acao = AppState.ui.acaoConfirmada;
      AppState.ui.acaoConfirmada = null;
      toggleModal('confirmModal', false);
      if (typeof acao === 'function') acao();
    };
  }
  toggleModal('confirmModal', true);
}

function switchTab(tabId, el) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  const alvo = document.getElementById(tabId);
  if (alvo) alvo.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => {
    n.classList.toggle('active', el ? n === el : n.dataset.tab === tabId);
  });
  const footer = document.getElementById('siteFooter');
  if (footer) footer.style.display = tabId === 'tab-home' ? 'flex' : 'none';
  if (tabId === 'tab-profile') renderizarAbasPerfil();
  if (tabId === 'tab-vip') renderizarMinhaAssinatura();
  window.scrollTo({ top: 0 });
}

function todasAsObras() {
  const mapa = new Map();
  [AppState.catalogo.listaObras, AppState.catalogo.obrasRemotas].forEach(lista => {
    if (Array.isArray(lista)) lista.forEach(o => mapa.set(String(o.id), o));
  });
  return [...mapa.values()];
}

function encontrarObraPorId(id) {
  return todasAsObras().find(o => String(o.id) === String(id));
}

function ativarProtecaoClickjacking() {
  if (window.top === window.self) return;
  try {
    window.top.location = window.self.location;
  } catch (e) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;font-family:sans-serif;"><h2>Acesso bloqueado</h2><p>Este site não pode ser exibido em frames externos.</p><a href="' + escaparHtml(window.self.location.href) + '">Abrir diretamente</a></div>';
  }
}

function ativarProtecoesLeitor() {
  document.addEventListener('contextmenu', e => {
    if (e.target.closest && e.target.closest('#readerModal')) e.preventDefault();
  });
  document.addEventListener('dragstart', e => {
    if (e.target.tagName === 'IMG' && e.target.closest && e.target.closest('#readerModal')) e.preventDefault();
  });
  document.addEventListener('keydown', e => {
    const reader = document.getElementById('readerModal');
    if (!reader || !reader.classList.contains('active')) return;
    const tecla = (e.key || '').toLowerCase();
    if (e.key === 'F12') e.preventDefault();
    if (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(tecla)) e.preventDefault();
    if (e.ctrlKey && ['s', 'u', 'p'].includes(tecla)) e.preventDefault();
  });
}

function limparPlaceholdersMortos() {
  document.querySelectorAll('img').forEach(img => {
    if ((img.src || '').includes('via.placeholder.com')) img.src = PLACEHOLDERS.AVATAR_SVG;
  });
}

function fazerLogin() {
  toggleModal('registerModal', false);
  toggleModal('loginModal', true);
}

function abrirCadastro() {
  toggleModal('loginModal', false);
  toggleModal('registerModal', true);
}

/* ---------------------------------------------------------------------------
   Confirmação de e-mail: URL de retorno, reenvio com espera e orientação.
   O envio depende do SMTP configurado no Supabase (Auth > SMTP / Rate Limits).
   ------------------------------------------------------------------------- */
function urlRetornoAutenticacao() {
  try {
    const caminho = window.location.pathname.replace(/[^/]*$/, '');
    return window.location.origin + caminho;
  } catch (err) {
    return window.location.origin + '/';
  }
}

const REENVIO_CONFIRMACAO_ESPERA_MS = 60 * 1000;

function chaveReenvioConfirmacao(email) {
  return 'solitude_reenvio_' + String(email || '').toLowerCase();
}

async function reenviarEmailConfirmacao(email, silencioso) {
  const destino = String(email || '').trim();
  if (!validarEmail(destino)) {
    if (!silencioso) mostrarToast('Digite um e-mail válido para reenviar a confirmação.', 'alerta');
    return false;
  }
  if (!AppState.supabase) {
    if (!silencioso) mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return false;
  }

  const chave = chaveReenvioConfirmacao(destino);
  const ultimo = Number(localStorage.getItem(chave) || 0);
  const restante = REENVIO_CONFIRMACAO_ESPERA_MS - (Date.now() - ultimo);
  if (restante > 0) {
    if (!silencioso) {
      mostrarToast('Aguarde ' + Math.ceil(restante / 1000) + 's antes de pedir outro e-mail.', 'alerta', 5000);
    }
    return false;
  }

  try {
    const { error } = await AppState.supabase.auth.resend({
      type: 'signup',
      email: destino,
      options: { emailRedirectTo: urlRetornoAutenticacao() }
    });
    if (error) {
      console.warn('[SolitudeScan] Reenvio de confirmação:', error.message);
      if (!silencioso) {
        mostrarToast('Não foi possível reenviar agora. Tente novamente em alguns minutos.', 'erro', 8000);
      }
      return false;
    }
    localStorage.setItem(chave, String(Date.now()));
    return true;
  } catch (err) {
    console.warn('[SolitudeScan] Reenvio de confirmação:', err && err.message);
    if (!silencioso) mostrarToast('Falha de conexão ao reenviar a confirmação.', 'erro', 7000);
    return false;
  }
}

function pedirReenvioConfirmacao() {
  const campoLogin = document.getElementById('loginEmail');
  const campoCadastro = document.getElementById('regEmail');
  const email = ((campoLogin && campoLogin.value) || (campoCadastro && campoCadastro.value) || '').trim();
  if (!validarEmail(email)) {
    mostrarToast('Informe o e-mail da conta para receber um novo link de confirmação.', 'alerta', 6000);
    fazerLogin();
    return;
  }
  reenviarEmailConfirmacao(email, false).then(function (ok) {
    if (ok) {
      mostrarToast('Se a conta existir e estiver pendente, enviamos um novo link para ' + email + '. Confira também a pasta de spam.', 'sucesso', 9000);
    }
  });
}

function abrirAvisoConfirmacao(email) {
  const campoLogin = document.getElementById('loginEmail');
  if (campoLogin && email) campoLogin.value = email;
  const campoCadastro = document.getElementById('regEmail');
  if (campoCadastro) campoCadastro.value = '';
}

const LIMITE_TENTATIVAS_LOGIN = 5;
const JANELA_TENTATIVAS_LOGIN_MS = 5 * 60 * 1000;

function chaveTentativasLogin(email) {
  return 'solitude_login_' + String(email || '').toLowerCase();
}

function lerTentativasLogin(email) {
  try {
    const bruto = JSON.parse(localStorage.getItem(chaveTentativasLogin(email)) || 'null');
    if (!bruto || !Array.isArray(bruto.tentativas)) return { tentativas: [], bloqueadoAte: 0 };
    return bruto;
  } catch (e) {
    return { tentativas: [], bloqueadoAte: 0 };
  }
}

function loginBloqueado(email) {
  return Number(lerTentativasLogin(email).bloqueadoAte) > Date.now();
}

function minutosRestantesBloqueio(email) {
  const restante = Number(lerTentativasLogin(email).bloqueadoAte) - Date.now();
  return Math.max(1, Math.ceil(restante / 60000));
}

function registrarFalhaLogin(email) {
  const agora = Date.now();
  const estado = lerTentativasLogin(email);
  const tentativas = (estado.tentativas || []).filter(t => agora - Number(t) < JANELA_TENTATIVAS_LOGIN_MS);
  tentativas.push(agora);
  const bloqueadoAte = tentativas.length >= LIMITE_TENTATIVAS_LOGIN
    ? agora + JANELA_TENTATIVAS_LOGIN_MS
    : Number(estado.bloqueadoAte) || 0;
  try {
    localStorage.setItem(chaveTentativasLogin(email), JSON.stringify({ tentativas, bloqueadoAte }));
  } catch (e) {}
  if (bloqueadoAte > agora && AppState.supabase) {
    AppState.supabase.rpc('log_security_event', {
      p_event: 'login_bloqueado',
      p_detail: { tentativas: tentativas.length }
    }).then(() => {}, () => {});
  }
}

function limparFalhasLogin(email) {
  try { localStorage.removeItem(chaveTentativasLogin(email)); } catch (e) {}
}

async function executarLoginCustom(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const senha = document.getElementById('loginSenha').value;

  if (!validarEmail(email)) {
    mostrarToast('Digite um e-mail válido para entrar na sua conta.', 'alerta');
    return;
  }
  if (loginBloqueado(email)) {
    mostrarToast('Muitas tentativas de login. Aguarde ' + minutosRestantesBloqueio(email) + ' minuto(s) e tente novamente.', 'erro', 7000);
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }

  const { data, error } = await AppState.supabase.auth.signInWithPassword({ email, password: senha });
  if (error) {
    const msg = String(error.message || '');
    const naoConfirmado = /email not confirmed|not confirmed|não confirmad|nao confirmad/i.test(msg);
    console.warn('[SolitudeScan] Falha de login:', msg);
    registrarFalhaLogin(email);
    if (naoConfirmado) {
      // A conta existe, mas o e-mail ainda não foi validado: oferece reenvio real.
      const reenviado = await reenviarEmailConfirmacao(email, true);
      mostrarToast(
        reenviado
          ? 'Sua conta ainda não foi confirmada. Enviamos um novo link para ' + email + '. Confira a caixa de entrada e o spam.'
          : 'Sua conta ainda não foi confirmada. Confira o e-mail de confirmação (e o spam) ou peça um novo link em "Reenviar confirmação".',
        'alerta',
        9000
      );
      return;
    }
    // Mensagem única de propósito: não revela se o e-mail existe (evita enumeração).
    mostrarToast('Não foi possível entrar. Confira e-mail e senha. Se você acabou de se cadastrar, confirme o e-mail antes de entrar.', 'erro', 7000);
    return;
  }

  limparFalhasLogin(email);
  AppState.usuario.logado = true;
  AppState.usuario.id = data.user.id;
  AppState.usuario.email = email;
  AppState.usuario.nome = email.split('@')[0];

  await carregarPerfilRemoto(data.user.id);
  verificarVipAtivo();
  atualizarPerfilTela();
  atualizarVisibilidadeAdmin();
  carregarNotificacoes();
  iniciarTempoRealNotificacoes();

  document.getElementById('loginSenha').value = '';
  toggleModal('loginModal', false);
  mostrarToast('Bem-vindo de volta, ' + AppState.usuario.nome + '! Boa leitura.', 'sucesso');
}

async function executarCadastro(e) {  e.preventDefault();
  const email = document.getElementById('regEmail').value.trim();
  const senha = document.getElementById('regSenha').value;
  const conf = document.getElementById('regSenhaConf').value;

  if (!validarEmail(email)) {
    mostrarToast('E-mail inválido. Confira o endereço e tente novamente.', 'alerta');
    return;
  }
  if (!validarSenhaForte(senha)) {
    mostrarToast('Senha fraca! Use no mínimo 8 caracteres com letras, números e um símbolo.', 'alerta');
    return;
  }
  if (senha !== conf) {
    mostrarToast('As senhas digitadas não coincidem.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }

  const { data, error } = await AppState.supabase.auth.signUp({
    email,
    password: senha,
    options: {
      // Garante que o link do e-mail volte para o site publicado (não para localhost)
      // e caia direto na home, onde a sessão é restaurada automaticamente.
      emailRedirectTo: urlRetornoAutenticacao()
    }
  });
  if (error) {
    console.warn('[SolitudeScan] Falha no cadastro:', error.message);
    mostrarToast('Não foi possível criar a conta. Se este e-mail já estiver cadastrado, use "Entrar" ou recupere a senha.', 'erro', 7000);
    return;
  }

  document.getElementById('regSenha').value = '';
  document.getElementById('regSenhaConf').value = '';
  toggleModal('registerModal', false);

  if (data.user && !data.session) {
    mostrarToast('Conta criada! Enviamos uma confirmação para seu e-mail: abra o link e depois volte para entrar.', 'sucesso', 8000);
    abrirAvisoConfirmacao(email);
  } else {
    mostrarToast('Conta criada com sucesso! Agora é só entrar e aproveitar a leitura.', 'sucesso');
  }
}

function abrirRecuperacaoSenha() {
  toggleModal('loginModal', false);
  const destino = document.getElementById('resetEmail');
  const origem = document.getElementById('loginEmail');
  if (destino && origem && origem.value) destino.value = origem.value.trim();
  toggleModal('resetModal', true);
}

async function executarRecuperacaoSenha(e) {
  e.preventDefault();
  const email = document.getElementById('resetEmail').value.trim();
  if (!validarEmail(email)) {
    mostrarToast('Digite um e-mail válido para receber o link.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }
  try {
    const { error } = await AppState.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    if (error) console.warn('[SolitudeScan] Recuperação de senha:', error.message);
  } catch (err) {
    console.warn('[SolitudeScan] Recuperação de senha:', err && err.message);
  }
  // Resposta sempre neutra: não confirma se o e-mail existe (evita enumeração).
  toggleModal('resetModal', false);
  mostrarToast('Se este e-mail estiver cadastrado, enviamos um link para criar uma nova senha. Confira também a caixa de spam.', 'sucesso', 9000);
}

async function executarNovaSenha(e) {
  e.preventDefault();
  const senha = document.getElementById('novaSenha').value;
  const conf = document.getElementById('novaSenhaConf').value;
  if (!validarSenhaForte(senha)) {
    mostrarToast('Senha fraca! Use no mínimo 8 caracteres com letras, números e um símbolo.', 'alerta');
    return;
  }
  if (senha !== conf) {
    mostrarToast('As senhas digitadas não coincidem.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }
  try {
    const { error } = await AppState.supabase.auth.updateUser({ password: senha });
    if (error) {
      console.warn('[SolitudeScan] Falha ao redefinir senha:', error.message);
      mostrarToast('Não foi possível salvar a nova senha. O link pode ter expirado: solicite outro.', 'erro', 7000);
      return;
    }
  } catch (err) {
    console.warn('[SolitudeScan] Falha ao redefinir senha:', err && err.message);
    mostrarToast('Não foi possível salvar a nova senha. Tente novamente.', 'erro', 7000);
    return;
  }
  document.getElementById('novaSenha').value = '';
  document.getElementById('novaSenhaConf').value = '';
  toggleModal('novaSenhaModal', false);
  if (window.history && history.replaceState) history.replaceState(null, '', window.location.pathname);
  mostrarToast('Senha atualizada! Agora entre com a nova senha.', 'sucesso', 8000);
}

/* ==========================================================================
   Segurança da conta (s7)
   - Encerrar sessões em todos os dispositivos
   - Alteração de e-mail com confirmação dupla (Supabase Auth)
   - Solicitação de exclusão registrada no servidor
   - Log de eventos de segurança do próprio titular
   ========================================================================== */

const EVENTOS_SEGURANCA_ROTULOS = {
  login: 'Entrada na conta',
  logout: 'Saída da conta',
  sessoes_encerradas: 'Sessões encerradas em todos os dispositivos',
  email_alteracao_solicitada: 'Alteração de e-mail solicitada',
  exclusao_solicitada: 'Exclusão de conta solicitada',
  senha_redefinida: 'Senha redefinida'
};

async function registrarEventoSeguranca(evento, detalhe) {
  if (!AppState.supabase || !AppState.usuario.logado) return false;
  try {
    const { error } = await AppState.supabase.rpc('log_security_event', {
      p_event: String(evento || 'evento').slice(0, 80),
      p_detail: detalhe && typeof detalhe === 'object' ? detalhe : {}
    });
    return !error;
  } catch (err) {
    console.warn('[SolitudeScan] Log de segurança indisponível:', err && err.message);
    return false;
  }
}

function limparEstadoSessaoLocal() {
  Object.assign(AppState.usuario, {
    logado: false, id: null, email: "", nome: "LeitorSolitude", telefone: "",
    foto: PLACEHOLDERS.AVATAR_SVG, isAdmin: false, isVip: false, planoVip: null, vipExpiraEm: null
  });
  ['solitude_foto', 'solitude_nome', 'solitude_tel', 'solitude_vip_ativo'].forEach(k => localStorage.removeItem(k));
  pararTempoRealNotificacoes();
  AppState.notificacoes.lista = [];
  atualizarPerfilTela();
  atualizarVisibilidadeAdmin();
  const log = document.getElementById('logSegurancaContainer');
  if (log) log.innerHTML = '<li class="empty-hint">Entre na sua conta para ver o histórico de segurança.</li>';
}

async function carregarLogSeguranca(forcar) {
  const box = document.getElementById('logSegurancaContainer');
  if (!box) return;
  if (!AppState.usuario.logado || !AppState.supabase) {
    box.innerHTML = '<li class="empty-hint">Entre na sua conta para ver o histórico de segurança.</li>';
    return;
  }
  if (box.dataset.carregado === '1' && !forcar) return;
  box.innerHTML = '<li class="empty-hint">Carregando eventos...</li>';
  try {
    // A RLS permite ao titular ler os próprios eventos (migration s7).
    const { data, error } = await AppState.supabase
      .from('security_events')
      .select('event, detail, created_at')
      .eq('user_id', AppState.usuario.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (error) throw error;
    const lista = Array.isArray(data) ? data : [];
    if (!lista.length) {
      box.innerHTML = '<li class="empty-hint">Nenhum evento de segurança registrado ainda.</li>';
    } else {
      box.innerHTML = lista.map(item => {
        const rotulo = EVENTOS_SEGURANCA_ROTULOS[item.event] || String(item.event || 'Evento');
        const quando = item.created_at ? new Date(item.created_at).toLocaleString('pt-BR') : '';
        return '<li class="security-log-item"><span class="security-log-event">' + escaparHtml(rotulo) + '</span>' +
          '<time class="security-log-time" datetime="' + escaparHtml(item.created_at || '') + '">' + escaparHtml(quando) + '</time></li>';
      }).join('');
    }
    box.dataset.carregado = '1';
  } catch (err) {
    console.warn('[SolitudeScan] Falha ao carregar log de segurança:', err && err.message);
    box.innerHTML = '<li class="empty-hint">Não foi possível carregar o log agora. Tente novamente.</li>';
  }
}

function encerrarSessoesOutrosDispositivos() {
  if (!AppState.usuario.logado) { fazerLogin(); return; }
  abrirConfirmacao(
    'Encerrar sessões',
    'Você será desconectado de todos os dispositivos, incluindo este. Depois será necessário entrar novamente. Deseja continuar?',
    async () => {
      await registrarEventoSeguranca('sessoes_encerradas', { origem: 'painel_conta' });
      let encerrou = false;
      try {
        const { error } = await AppState.supabase.auth.signOut({ scope: 'global' });
        encerrou = !error;
      } catch (err) {
        encerrou = false;
      }
      if (!encerrou) {
        try { await AppState.supabase.auth.signOut(); encerrou = true; } catch (e) { encerrou = false; }
      }
      limparEstadoSessaoLocal();
      switchTab('tab-home');
      mostrarToast(
        encerrou
          ? 'Todas as sessões foram encerradas. Entre novamente com sua senha.'
          : 'Não foi possível encerrar as sessões agora. Tente novamente em instantes.',
        encerrou ? 'info' : 'erro',
        8000
      );
    }
  );
}

function abrirAlteracaoEmail() {
  if (!AppState.usuario.logado) { fazerLogin(); return; }
  const campo = document.getElementById('novoEmail');
  if (campo) campo.value = '';
  const atual = document.getElementById('emailAtualHint');
  if (atual) atual.textContent = 'E-mail atual: ' + (AppState.usuario.email || '—');
  toggleModal('emailModal', true);
}

async function executarAlteracaoEmail(event) {
  event.preventDefault();
  const campo = document.getElementById('novoEmail');
  const novo = String((campo && campo.value) || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(novo)) {
    mostrarToast('Digite um e-mail válido para continuar.', 'alerta');
    return;
  }
  if (novo === String(AppState.usuario.email || '').toLowerCase()) {
    mostrarToast('Este já é o e-mail atual da sua conta.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }
  try {
    // O Supabase exige confirmação nos dois endereços antes de efetivar a troca.
    const { error } = await AppState.supabase.auth.updateUser(
      { email: novo },
      { emailRedirectTo: window.location.origin + '/' }
    );
    if (error) throw error;
    await registrarEventoSeguranca('email_alteracao_solicitada', { origem: 'painel_conta' });
    toggleModal('emailModal', false);
    mostrarToast('Enviamos um link de confirmação para ' + novo + ' e para o e-mail atual. A troca só vale após confirmar nos dois endereços.', 'sucesso', 10000);
  } catch (err) {
    console.warn('[SolitudeScan] Falha ao alterar e-mail:', err && err.message);
    mostrarToast('Não foi possível iniciar a alteração de e-mail. Confirme o endereço e tente novamente.', 'erro', 8000);
  }
}

async function fazerLogout() {
  await registrarEventoSeguranca('logout', { origem: 'painel_conta' });
  if (AppState.supabase) {
    try { await AppState.supabase.auth.signOut(); } catch (e) {}
  }
  limparEstadoSessaoLocal();
  switchTab('tab-home');
  mostrarToast('Você saiu da sua conta. Até a próxima leitura!', 'info');
}

async function verificarSessaoSupabase() {
  if (!AppState.supabase) return;
  try {
    const { data: { session } } = await AppState.supabase.auth.getSession();
    if (!session || !session.user) return;
    AppState.usuario.logado = true;
    AppState.usuario.id = session.user.id;
    AppState.usuario.email = session.user.email;
    AppState.usuario.nome = session.user.email.split('@')[0];
    await carregarPerfilRemoto(session.user.id);
    verificarVipAtivo();
    atualizarPerfilTela();
    atualizarVisibilidadeAdmin();
    carregarNotificacoes();
    iniciarTempoRealNotificacoes();
  } catch (e) {}
}

/* Papéis do produto: ADM TOTAL (dono), ADM (equipe editorial), COOPERADOR e LEITOR. */
function ehAdmTotal() { return !!AppState.usuario.isAdmin; }
function ehEquipe() {
  return ehAdmTotal() || AppState.usuario.papel === 'adm' || AppState.usuario.papel === 'cooperador';
}
function rotuloPapel() {
  const u = AppState.usuario;
  if (!u.logado) return 'Leitor';
  if (ehAdmTotal()) return 'ADM TOTAL';
  if (u.papel === 'adm') return 'ADM';
  if (u.papel === 'cooperador') return 'Cooperador';
  return 'Leitor';
}

async function definirPapelUsuario(userId) {
  const u = AppState.usuario;
  if (u.isAdmin) { u.papel = 'adm_total'; return; }
  u.papel = 'leitor';
  if (!AppState.supabase || !userId) return;
  try {
    const { data } = await AppState.supabase
      .from('staff_permissions')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();
    if (data && data.role === 'admin') u.papel = 'adm';
    else if (data && data.role === 'cooperador') u.papel = 'cooperador';
  } catch (e) { u.papel = 'leitor'; }
}

async function carregarPerfilRemoto(userId) {
  if (!AppState.supabase) return;
  try {
    const { data } = await AppState.supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url, is_admin, is_vip, vip_plan, vip_expires_at')
      .eq('id', userId)
      .maybeSingle();
    if (!data) return;
    AppState.usuario.isAdmin = !!data.is_admin;
    await definirPapelUsuario(userId);
    if (data.display_name || data.username) AppState.usuario.nome = data.display_name || data.username;
    if (data.avatar_url) AppState.usuario.foto = data.avatar_url;
    AppState.usuario.planoVip = data.vip_plan || null;
    AppState.usuario.vipExpiraEm = data.vip_expires_at ? new Date(data.vip_expires_at) : null;
    AppState.usuario.isVip = !!data.is_vip && (!AppState.usuario.vipExpiraEm || AppState.usuario.vipExpiraEm > new Date());
    await carregarFavoritosRemotos(userId);
    await carregarProgressoRemoto(userId);
  } catch (e) {
    AppState.usuario.isAdmin = false;
  }
}

/* ==========================================================================
   Reformulação: gêneros, estatísticas reais, status da assinatura e foco
   ========================================================================== */

function renderizarGeneros() {
  const grid = document.getElementById('generosGrid');
  if (!grid) return;
  const contagem = new Map();
  (AppState.catalogo.obrasRemotas || []).forEach(obra => {
    if (obra.adulto && !ehEquipe()) return;
    (obra.generos || []).forEach(genero => contagem.set(genero, (contagem.get(genero) || 0) + 1));
  });
  const lista = [...contagem.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .slice(0, 12);
  if (!lista.length) {
    grid.innerHTML = '<div class="empty-state"><i class="fa-solid fa-layer-group" aria-hidden="true"></i><p>Os gêneros aparecem aqui assim que houver obras publicadas.</p></div>';
    return;
  }
  grid.innerHTML = lista.map(([nome, total]) => {
    const rotulo = escaparHtml(nome);
    return '<button type="button" class="genero-tile" role="listitem" data-genero="' + rotulo + '" onclick="filtrarPorGenero(this.dataset.genero)">' +
      '<span>' + rotulo + '</span>' +
      '<small>' + total + (total === 1 ? ' obra' : ' obras') + '</small>' +
      '</button>';
  }).join('');
}



function atualizarEstatisticasPerfil() {
  const u = AppState.usuario;
  const historico = Array.isArray(u.historico) ? u.historico : [];
  const favoritos = Array.isArray(u.favoritos) ? u.favoritos : [];
  const listas = Array.isArray(AppState.listas && AppState.listas.personalizadas) ? AppState.listas.personalizadas : [];
  const registros = historico.reduce((total, item) => total + (Number(item.capitulo) > 0 ? 1 : 0), 0);
  const definir = (id, valor) => { const el = document.getElementById(id); if (el) el.textContent = formatarNumero(valor); };
  definir('statObras', historico.length);
  definir('statFavoritos', favoritos.length);
  definir('statListas', listas.length);
  definir('statCapitulos', registros);

  const email = document.getElementById('profileEmail');
  if (email) email.textContent = u.email || 'E-mail não informado';

  const desde = document.getElementById('profileMemberSince');
  if (desde) {
    const criado = u.criadoEm || localStorage.getItem('solitude_criado_em');
    desde.textContent = criado ? 'Na plataforma desde ' + new Date(criado).toLocaleDateString('pt-BR') : '';
  }
}

function renderizarHistoricoPagamentos() {
  const box = document.getElementById('historicoPagamentosContainer');
  if (!box) return;
  const u = AppState.usuario;
  if (!u.logado || !AppState.supabase) {
    box.innerHTML = '<p class="empty-hint">Entre na sua conta para ver seus pedidos.</p>';
    return;
  }
  if (box.dataset.carregado === '1') return;
  box.innerHTML = '<div class="payment-row"><span class="p-plan">Carregando pedidos…</span></div>';
  AppState.supabase
    .from('payment_requests')
    .select('*')
    .eq('user_id', u.id)
    .order('created_at', { ascending: false })
    .limit(12)
    .then(({ data, error }) => {
      if (error) {
        box.innerHTML = '<p class="empty-hint">Não foi possível carregar seus pedidos agora. Tente novamente mais tarde.</p>';
        return;
      }
      const pedidos = Array.isArray(data) ? data : [];
      box.dataset.carregado = '1';
      if (!pedidos.length) {
        box.innerHTML = estadoVazio('fa-receipt', 'Nenhum pedido registrado',
          'Ao solicitar um plano, o pedido aparece aqui com a situação confirmada pelo servidor.',
          'Ver planos', "document.getElementById('tituloPlanos').scrollIntoView({behavior:'smooth'})");
        return;
      }
      const rotulos = {
        aguardando_confirmacao: 'Aguardando confirmação',
        pendente: 'Pendente',
        aprovado: 'Aprovado',
        confirmado: 'Confirmado',
        rejeitado: 'Rejeitado',
        expirado: 'Expirado',
        cancelado: 'Cancelado'
      };
      box.innerHTML = pedidos.map(p => {
        const status = String(p.status || 'pendente');
        const rotulo = rotulos[status] || status;
        const plano = p.plan || p.plano || p.plan_name || 'Plano VIP';
        const valor = p.amount != null ? p.amount : (p.valor != null ? p.valor : null);
        const data = p.created_at ? new Date(p.created_at).toLocaleDateString('pt-BR') : '—';
        return '<div class="payment-row">' +
          '<span class="p-date">' + escaparHtml(data) + '</span>' +
          '<span class="p-plan">' + escaparHtml(String(plano)) + '</span>' +
          '<span class="p-value">' + (valor != null ? escaparHtml(formatarMoeda(Number(valor))) : '—') + '</span>' +
          '<span class="payment-status payment-status--' + escaparHtml(status) + '">' + escaparHtml(rotulo) + '</span>' +
          '</div>';
      }).join('');
    })
    .catch(() => {
      box.innerHTML = '<p class="empty-hint">Não foi possível carregar seus pedidos agora.</p>';
    });
}

function renderizarMinhaAssinatura() {
  const box = document.getElementById('minhaAssinaturaContainer');
  renderizarHistoricoPagamentos();
  if (!box) return;
  const u = AppState.usuario;
  if (!u.logado) {
    box.innerHTML = '<p class="empty-hint">Entre na sua conta para ver o status da assinatura.</p>' +
      '<button type="button" class="btn-secondary" onclick="fazerLogin()"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> Entrar</button>';
    return;
  }
  const dias = calcularDiasRestantes();
  const ativo = u.isVip && dias > 0;
  const plano = ehEquipe() ? rotuloPapel() : (u.planoVip || (ativo ? 'VIP' : 'Plano Gratuito'));
  const status = ehEquipe() ? 'Acesso administrativo' : (ativo ? 'Ativo' : (u.isVip ? 'Expirado' : 'Gratuito'));
  const validoAte = ativo && u.vipExpiraEm
    ? new Date(u.vipExpiraEm).toLocaleDateString('pt-BR') + ' (' + dias + (dias === 1 ? ' dia' : ' dias') + ')'
    : '—';
  const linha = (rotulo, valor) => '<div class="payment-row"><span class="p-plan">' + rotulo + '</span><span class="p-value">' + escaparHtml(String(valor)) + '</span></div>';
  box.innerHTML = '<div class="sub-info">' +
    linha('Plano atual', plano) +
    linha('Status', status) +
    linha('Válido até', validoAte) +
    '</div>' +
    (ativo
      ? '<p class="empty-hint">Não há cobrança automática: o acesso termina na data acima.</p>'
      : '<button type="button" class="btn-primary" onclick="document.getElementById(\'tituloPlanos\').scrollIntoView({behavior:\'smooth\',block:\'start\'})"><i class="fa-solid fa-crown" aria-hidden="true"></i> Escolher um plano</button>');
}

function atualizarVisibilidadeAdmin() {
  const logadoAdmin = AppState.usuario.logado && ehEquipe();
  ['btnAdminNav', 'btnAdminNavDesktop'].forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.style.display = logadoAdmin ? 'flex' : 'none';
  });
}

function ativarFallbackImagens() {
  const avatares = ['user-avatar-mini', 'profile-avatar-large', 'avatar-preview-large', 'comment-avatar', 'admin-user-avatar'];
  document.addEventListener('error', e => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG' || img.dataset.fallbackAplicado) return;
    img.dataset.fallbackAplicado = '1';
    const c = img.classList;
    if (c.contains('reader-page') || c.contains('admin-page-img')) img.src = PLACEHOLDERS.PAGINA_PLACEHOLDER;
    else if (avatares.some(a => c.contains(a))) img.src = PLACEHOLDERS.AVATAR_SVG;
    else img.src = PLACEHOLDERS.CAPA_PLACEHOLDER;
  }, true);
}

function verificarVipAtivo() {
  localStorage.removeItem('solitude_vip_ativo');
  const u = AppState.usuario;
  if (!u.logado) {
    u.isVip = false;
    u.planoVip = null;
    u.vipExpiraEm = null;
    return;
  }
  if (u.isAdmin) return;
  const expiracao = u.vipExpiraEm ? new Date(u.vipExpiraEm) : null;
  if (!u.isVip || (expiracao && Date.now() >= expiracao.getTime())) {
    u.isVip = false;
    u.planoVip = null;
    u.vipExpiraEm = null;
  }
}

function calcularDiasRestantes() {
  if (!AppState.usuario.isVip || !AppState.usuario.vipExpiraEm) return 0;
  const diff = new Date(AppState.usuario.vipExpiraEm).getTime() - Date.now();
  return diff > 0 ? Math.ceil(diff / 86400000) : 0;
}

function atualizarPerfilTela() {
  const u = AppState.usuario;
  const fora = document.getElementById('loggedOutView');
  const dentro = document.getElementById('loggedInView');
  if (fora) fora.style.display = u.logado ? 'none' : 'flex';
  if (dentro) dentro.style.display = u.logado ? 'flex' : 'none';

  // Deslogado: esconde cartão, botões e abas do perfil, para não exibir
  // nome/plano fictícios nem ações que exigem conta.
  const secaoPerfil = document.querySelector('.profile-section');
  if (secaoPerfil) secaoPerfil.classList.toggle('perfil-deslogado', !u.logado);
  if (!u.logado) return;

  const foto = sanitizarUrlImagem(u.foto, PLACEHOLDERS.AVATAR_SVG, false);
  const nomeEl = document.getElementById('userNameDisplay');
  const avatarEl = document.getElementById('userAvatarImg');
  const avatarGrande = document.getElementById('profileAvatarLarge');
  const nomeGrande = document.getElementById('profileNameLarge');
  if (nomeEl) nomeEl.textContent = u.nome;
  if (avatarEl) avatarEl.src = foto;
  if (avatarGrande) avatarGrande.src = foto;
  if (nomeGrande) nomeGrande.textContent = u.nome;

  atualizarDisplayVip();
  garantirZonaPerigoPerfil();

  const cabecalho = document.querySelector('.profile-header > div:last-child');
  if (cabecalho) {
    let box = document.getElementById('vipInfoBox');
    if (u.isVip && u.vipExpiraEm) {
      const dias = calcularDiasRestantes();
      if (!box) {
        box = document.createElement('div');
        box.id = 'vipInfoBox';
        cabecalho.appendChild(box);
      }
      box.className = 'vip-timer-display' + (dias <= 7 ? ' expirando' : '');
      box.innerHTML = '<i class="fa-solid fa-crown" aria-hidden="true"></i><span>Expira em: <strong>' +
        escaparHtml(new Date(u.vipExpiraEm).toLocaleDateString('pt-BR')) + '</strong> (' + dias + ' dias)</span>';
    } else if (box) {
      box.remove();
    }
  }
  atualizarEstatisticasPerfil();
  renderizarAbasPerfil();
}

function atualizarDisplayVip() {
  const badges = [document.getElementById('userPlanBadge'), document.getElementById('profilePlanLarge')].filter(Boolean);
  const u = AppState.usuario;
  const dias = calcularDiasRestantes();
  const plano = u.planoVip || 'VIP';
  let texto, fundo;

  if (ehAdmTotal()) {
    texto = 'ADM TOTAL';
    fundo = 'var(--admin)';
  } else if (u.papel === 'adm' || u.papel === 'cooperador') {
    texto = u.papel === 'adm' ? 'ADM' : 'Cooperador';
    fundo = 'linear-gradient(135deg, #6366f1, #4338ca)';
  } else if (!u.isVip || dias <= 0) {
    texto = u.isVip ? 'VIP Expirado' : 'Plano Gratuito';
    fundo = u.isVip ? 'var(--erro)' : 'var(--texto-claro)';
  } else if (dias <= 7) {
    texto = plano + ' • ' + dias + ' dias restantes';
    fundo = 'linear-gradient(135deg, var(--alerta), #d97706)';
  } else {
    texto = plano + ' • ' + dias + ' dias restantes';
    fundo = 'linear-gradient(135deg, var(--primaria), var(--rosa-escuro))';
  }
  badges.forEach(b => {
    b.textContent = texto;
    b.style.background = fundo;
  });
}

async function salvarPerfil(e) {
  e.preventDefault();
  const u = AppState.usuario;
  const nome = document.getElementById('editNome').value.trim();
  if (nome.length < 2) {
    mostrarToast('Informe um nome de exibição válido.', 'alerta');
    return;
  }

  const arquivo = document.getElementById('editFotoArquivo').files[0];
  if (arquivo) {
    if (arquivo.size > 5 * 1024 * 1024) {
      mostrarToast('Imagem muito grande. Máximo 5MB.', 'alerta');
      return;
    }
    mostrarToast('Processando sua foto...', 'info', 2000);
    let urlFinal = null;
    if (AppState.supabase && u.logado) {
      try {
        const path = u.id + '/avatar_' + Date.now() + '.jpg';
        const { error } = await AppState.supabase.storage.from('avatars').upload(path, arquivo, { upsert: true });
        if (!error) urlFinal = AppState.supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      } catch (err) {}
    }
    if (!urlFinal) {
      try { urlFinal = await redimensionarImagem(arquivo); } catch (err) {}
    }
    if (urlFinal) u.foto = urlFinal;
  }

  u.nome = nome;
  u.telefone = document.getElementById('editTel').value.trim();
  localStorage.setItem('solitude_foto', u.foto);
  localStorage.setItem('solitude_nome', u.nome);
  localStorage.setItem('solitude_tel', u.telefone);

  if (AppState.supabase && u.logado) {
    const dados = { display_name: u.nome };
    if (/^https?:\/\//i.test(u.foto)) dados.avatar_url = u.foto;
    try {
      await AppState.supabase.from('profiles').update(dados).eq('id', u.id);
    } catch (err) {}
  }

  atualizarPerfilTela();
  toggleModal('configModal', false);
  mostrarToast('Perfil atualizado com sucesso!', 'sucesso');
}

async function abrirConfigPerfil() {
  if (!AppState.usuario.logado) {
    fazerLogin();
    return;
  }
  document.getElementById('editNome').value = AppState.usuario.nome;
  document.getElementById('editEmail').value = AppState.usuario.email;
  document.getElementById('editTel').value = AppState.usuario.telefone;
  document.getElementById('editFotoArquivo').value = '';
  const prev = document.getElementById('editFotoPreview');
  if (prev) prev.src = sanitizarUrlImagem(AppState.usuario.foto, PLACEHOLDERS.AVATAR_SVG, false);
  toggleModal('configModal', true);
}

function previewFotoPerfil(e) {
  const arquivo = e.target.files[0];
  if (!arquivo) return;
  if (!arquivo.type.startsWith('image/')) {
    mostrarToast('Escolha uma imagem válida da sua galeria.', 'alerta');
    return;
  }
  if (arquivo.size > 5 * 1024 * 1024) {
    mostrarToast('Imagem muito grande. Máximo 5MB.', 'alerta');
    return;
  }
  const prev = document.getElementById('editFotoPreview');
  if (prev) prev.src = URL.createObjectURL(arquivo);
}

function redimensionarImagem(file, max = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagem inválida'));
    };
    img.src = url;
  });
}

function garantirZonaPerigoPerfil() {
  if (document.querySelector('.profile-danger-zone') || !AppState.usuario.logado) return;
  const secao = document.querySelector('.profile-section');
  if (!secao) return;
  const zona = document.createElement('div');
  zona.className = 'profile-danger-zone';
  zona.innerHTML = '<h3>Zona de Perigo</h3><button type="button" class="btn-danger" onclick="solicitarExclusaoConta()"><i class="fa-solid fa-trash" aria-hidden="true"></i> Excluir Minha Conta</button>';
  secao.appendChild(zona);
}

function solicitarExclusaoConta() {
  if (!AppState.usuario.logado) { fazerLogin(); return; }
  abrirConfirmacao(
    'Excluir Conta',
    'Esta ação é irreversível. Todos os seus dados serão perdidos. O pedido fica registrado e é atendido em até 30 dias. Deseja continuar?',
    async () => {
      if (!AppState.supabase || !AppState.usuario.logado) return;
      try {
        // RPC usa auth.uid() no servidor: o cliente não escolhe o titular do pedido.
        const { error } = await AppState.supabase.rpc('solicitar_exclusao_conta');
        if (error) throw error;
        mostrarToast('Solicitação registrada. Sua conta será excluída em até 30 dias. Você receberá a confirmação no e-mail cadastrado.', 'info', 9000);
        await fazerLogout();
      } catch (err) {
        console.error('[SolitudeScan] Erro ao solicitar exclusão:', err);
        mostrarToast('Falha ao processar a solicitação de exclusão. Tente novamente ou fale com o suporte.', 'erro', 8000);
      }
    }
  );
}


function aplicarOverridesLocais() {
  const removidas = lerLocal('solitude_obras_removidas', []);
  if (Array.isArray(removidas) && removidas.length) {
    AppState.catalogo.obrasRemotas = AppState.catalogo.obrasRemotas.filter(o => !removidas.includes(String(o.id)));
  }
}



function criarCardObra(obra) {
  const generos = (obra.generos || []).slice(0, 2).map(g => '<span class="genre-tag">' + escaparHtml(g) + '</span>').join('');
  const exclusivo = obra.exclusivo ? '<span class="exclusive-badge"><i class="fa-solid fa-star" aria-hidden="true"></i> Exclusivo</span>' : '';
  const adulto = obra.adulto ? '<span class="adult-badge">+18</span>' : '';
  const statusClass = 'status-' + String(obra.status || '').toLowerCase().replace(/\s+/g, '-');
  const id = escaparHtml(obra.id);
  const capitulos = Number(obra.totalCapitulos || 0);
  const dataAtualizacao = obra._atualizadoEm || obra.atualizadoEm || obra.ultimaAtualizacao;
  const ultimoCapitulo = obra.ultimoCapitulo || obra.ultimoCapituloTitulo;
  const atualizado = dataAtualizacao
    ? '<span class="manga-updated"><i class="fa-solid fa-rotate" aria-hidden="true"></i> ' + escaparHtml(dataRelativa(dataAtualizacao)) + '</span>'
    : '';
  const capituloInfo = ultimoCapitulo
    ? '<span class="chapter-count"><i class="fa-solid fa-book-open" aria-hidden="true"></i> Cap. ' + escaparHtml(String(ultimoCapitulo)) + '</span>'
    : (capitulos ? '<span class="chapter-count"><i class="fa-solid fa-book" aria-hidden="true"></i> ' + capitulos + ' cap.</span>' : '');
  return `
    <article class="manga-card" data-id="${id}" onclick="abrirDetalhesObra('${id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirDetalhesObra('${id}');}" role="listitem" tabindex="0">
      <div class="manga-cover">
        <img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="Capa de ${escaparHtml(obra.titulo)}" loading="lazy" decoding="async">
        ${exclusivo}${adulto}
        <div class="manga-overlay">
          <span class="view-count"><i class="fa-solid fa-eye" aria-hidden="true"></i> ${formatarNumero(obra.visualizacoes)}</span>
          ${capituloInfo}
        </div>
      </div>
      <div class="manga-info">
        <h3 class="manga-title">${escaparHtml(obra.titulo)}</h3>
        <div class="manga-meta">
          <span class="manga-status ${statusClass}">${escaparHtml(obra.status)}</span>
          <span class="manga-rating"><i class="fa-solid fa-star" aria-hidden="true"></i> ${Number(obra.avaliacao || 0).toFixed(1)}</span>
        </div>
        ${generos ? '<div class="manga-genres">' + generos + '</div>' : ''}
        ${atualizado}
      </div>
    </article>`;
}



function renderizarHeroBanner() {
  const track = document.getElementById('heroTrack');
  if (!track) return;

  let destaques = AppState.catalogo.obrasRemotas.filter(o => (o.destaque || o.exclusivo) && !o.adulto).slice(0, 5);
  if (destaques.length < 3) {
    const extras = AppState.catalogo.obrasRemotas
      .filter(o => !destaques.includes(o) && !o.adulto)
      .sort((a, b) => b.visualizacoes - a.visualizacoes)
      .slice(0, 5 - destaques.length);
    destaques = [...destaques, ...extras];
  }

  if (!destaques.length) {
    track.innerHTML = '';
    clearInterval(AppState.hero.interval);
    const slider = document.getElementById('heroSlider');
    if (slider) slider.classList.add('is-empty');
    const indicadoresVazios = document.querySelector('.hero-indicators');
    if (indicadoresVazios) indicadoresVazios.innerHTML = '';
    track.innerHTML = `
      <div class="hero-empty">
        <span class="hero-empty-icon"><i class="fa-solid fa-book-open" aria-hidden="true"></i></span>
        <h2>O catálogo está começando</h2>
        <p>Assim que uma obra for publicada, ela aparece aqui em destaque. Enquanto isso, você já pode explorar o catálogo, criar sua conta e acompanhar as próximas atualizações.</p>
        <ul class="hero-empty-points">
          <li><i class="fa-solid fa-check" aria-hidden="true"></i> Leitura gratuita com progresso salvo</li>
          <li><i class="fa-solid fa-check" aria-hidden="true"></i> Favoritos, listas e histórico</li>
          <li><i class="fa-solid fa-check" aria-hidden="true"></i> Publicação de obras por autores</li>
        </ul>
        <div class="hero-empty-actions">
          <button type="button" class="btn-primary" onclick="focarCatalogo()"><i class="fa-solid fa-compass" aria-hidden="true"></i> Explorar catálogo</button>
          <button type="button" class="btn-secondary" onclick="switchTab('tab-vip')"><i class="fa-solid fa-crown" aria-hidden="true"></i> Conhecer o VIP</button>
        </div>
      </div>`;
    return;
  }

  const sliderAtivo = document.getElementById('heroSlider');
  if (sliderAtivo) sliderAtivo.classList.remove('is-empty');

  AppState.hero.obras = destaques;
  AppState.hero.indice = 0;

  track.innerHTML = destaques.map((obra, i) => {
    const id = escaparHtml(obra.id);
    const sinopse = obra.sinopse || '';
    return `
      <div class="hero-slide ${i === 0 ? 'active' : ''}" data-index="${i}">
        <img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.titulo)}" class="hero-bg" loading="${i === 0 ? 'eager' : 'lazy'}">
        <div class="hero-overlay"></div>
        <div class="hero-content">
          <div class="hero-badges">
            ${obra.exclusivo ? '<span class="hero-badge exclusive"><i class="fa-solid fa-star" aria-hidden="true"></i> Exclusivo</span>' : ''}
            ${obra.destaque ? '<span class="hero-badge featured"><i class="fa-solid fa-fire" aria-hidden="true"></i> Destaque</span>' : ''}
          </div>
          <h2 class="hero-title">${escaparHtml(obra.titulo)}</h2>
          <p class="hero-description">${escaparHtml(sinopse.substring(0, 180))}${sinopse.length > 180 ? '...' : ''}</p>
          <div class="hero-meta">
            <span><i class="fa-solid fa-star" aria-hidden="true"></i> ${Number(obra.avaliacao).toFixed(1)}</span>
            <span><i class="fa-solid fa-book" aria-hidden="true"></i> ${obra.totalCapitulos || 0} capítulos</span>
            <span><i class="fa-solid fa-eye" aria-hidden="true"></i> ${formatarNumero(obra.visualizacoes)}</span>
          </div>
          <div class="hero-actions">
            <button type="button" class="btn-primary" onclick="abrirDetalhesObra('${id}')"><i class="fa-solid fa-book-open" aria-hidden="true"></i> Ler Agora</button>
            <button type="button" class="btn-secondary" onclick="abrirDetalhesObra('${id}')"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Detalhes</button>
          </div>
        </div>
      </div>`;
  }).join('');

  const slider = document.querySelector('.hero-slider');
  let indicadores = document.querySelector('.hero-indicators');
  if (!indicadores && slider) {
    indicadores = document.createElement('div');
    indicadores.className = 'hero-indicators';
    slider.appendChild(indicadores);
  }
  if (indicadores) {
    indicadores.innerHTML = destaques.map((_, i) =>
      `<button type="button" class="hero-indicator ${i === 0 ? 'active' : ''}" data-index="${i}" aria-label="Ir para slide ${i + 1}"></button>`
    ).join('');
    indicadores.querySelectorAll('.hero-indicator').forEach(btn => {
      btn.addEventListener('click', () => {
        AppState.hero.indice = parseInt(btn.dataset.index, 10);
        atualizarHeroSlide();
        iniciarAutoRotateHero();
      });
    });
  }
  iniciarAutoRotateHero();
}

function iniciarAutoRotateHero() {
  clearInterval(AppState.hero.interval);
  AppState.hero.interval = setInterval(() => {
    if (AppState.hero.obras.length <= 1 || document.hidden) return;
    AppState.hero.indice = (AppState.hero.indice + 1) % AppState.hero.obras.length;
    atualizarHeroSlide();
  }, 6000);
}

function atualizarHeroSlide() {
  document.querySelectorAll('.hero-slide').forEach((s, i) => s.classList.toggle('active', i === AppState.hero.indice));
  document.querySelectorAll('.hero-indicator').forEach((b, i) => b.classList.toggle('active', i === AppState.hero.indice));
}

function ativarSwipeHero() {
  const track = document.getElementById('heroTrack');
  if (!track) return;
  let startX = 0, startY = 0;

  track.addEventListener('touchstart', e => {
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });

  track.addEventListener('touchend', e => {
    const toque = e.changedTouches[0];
    if (!toque) return;
    const diffX = startX - toque.clientX;
    const diffY = Math.abs(startY - toque.clientY);
    if (Math.abs(diffX) < 50 || Math.abs(diffX) <= diffY) return;
    const total = AppState.hero.obras.length;
    if (diffX > 0 && AppState.hero.indice < total - 1) AppState.hero.indice++;
    else if (diffX < 0 && AppState.hero.indice > 0) AppState.hero.indice--;
    atualizarHeroSlide();
    iniciarAutoRotateHero();
  }, { passive: true });
}

function estadoVazio(icone, titulo, texto, acaoRotulo, acao) {
  return '<div class="empty-state">' +
    '<span class="empty-icon"><i class="fa-solid ' + icone + '" aria-hidden="true"></i></span>' +
    '<h3>' + escaparHtml(titulo) + '</h3>' +
    '<p>' + escaparHtml(texto) + '</p>' +
    (acaoRotulo && acao ? '<div class="empty-actions"><button type="button" class="btn-secondary" onclick="' + acao + '">' + escaparHtml(acaoRotulo) + '</button></div>' : '') +
    '</div>';
}

function filtrarPorOrdem(ordem) {
  AppState.catalogo.ordemFiltro = ordem;
  const select = document.getElementById('ordenacaoSelect') || document.getElementById('ordemFiltro');
  if (select) {
    select.value = ordem;
    // Dispara o listener de mudança para o catálogo ser re-renderizado e ordenado.
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const secao = document.getElementById('catalogoSection');
  if (secao && secao.scrollIntoView) secao.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function obrasVisiveis() {
  return (AppState.catalogo.obrasRemotas || []).filter(o => !o.adulto || ehEquipe());
}

function renderizarUltimasAtualizacoes() {
  const container = document.getElementById('ultimasContainer');
  if (!container) return;
  const lista = obrasVisiveis()
    .filter(o => o.atualizadoEm || o.ultimaAtualizacao)
    .sort((a, b) => new Date(b.atualizadoEm || b.ultimaAtualizacao) - new Date(a.atualizadoEm || a.ultimaAtualizacao))
    .slice(0, 12);
  if (!lista.length) {
    container.classList.add('rail--empty');
    container.innerHTML = estadoVazio('fa-clock-rotate-left', 'Nenhuma atualização registrada',
      'Quando um capítulo for publicado, ele aparece aqui com a data da atualização.',
      'Explorar catálogo', 'focarCatalogo()');
    return;
  }
  container.classList.remove('rail--empty');
  container.innerHTML = lista.map(o => criarCardObra({ ...o, _atualizadoEm: o.atualizadoEm || o.ultimaAtualizacao })).join('');
}

function renderizarPopulares() {
  const container = document.getElementById('popularesContainer');
  if (!container) return;
  const lista = obrasVisiveis()
    .sort((a, b) => (b.visualizacoes || 0) - (a.visualizacoes || 0))
    .slice(0, 12);
  if (!lista.length) {
    container.classList.add('rail--empty');
    container.innerHTML = estadoVazio('fa-fire', 'Ainda sem obras populares',
      'As obras mais lidas aparecem aqui conforme a comunidade lê e acompanha o catálogo.',
      'Ver lançamentos', 'filtrarPorOrdem(\'recentes\')');
    return;
  }
  container.classList.remove('rail--empty');
  container.innerHTML = lista.map(criarCardObra).join('');
}

function renderizarLancamentos() {
  const container = document.getElementById('lancamentosContainer');
  if (!container) return;
  const lista = obrasVisiveis()
    .sort((a, b) => new Date(b.criadoEm || b.created_at || 0) - new Date(a.criadoEm || a.created_at || 0))
    .slice(0, 12);
  if (!lista.length) {
    container.classList.add('rail--empty');
    container.innerHTML = estadoVazio('fa-layer-group', 'Nenhum lançamento ainda',
      'Obras recém-adicionadas ao catálogo serão listadas nesta seção.',
      'Voltar ao início', "switchTab('tab-home')");
    return;
  }
  container.classList.remove('rail--empty');
  container.innerHTML = lista.map(criarCardObra).join('');
}

function renderizarHome() {
  renderizarHeroBanner();
  renderizarContinueLendo();
  renderizarUltimasAtualizacoes();
  renderizarPopulares();
  renderizarTendencias();
  renderizarRanking();
  renderizarLancamentos();
  renderizarGeneros();
}

function renderizarTendencias() {
  const container = document.getElementById('tendenciasContainer');
  if (!container) return;
  const lista = [...AppState.catalogo.obrasRemotas]
    .filter(o => !o.adulto)
    .sort((a, b) => b.visualizacoes - a.visualizacoes)
    .slice(0, 6);
  container.innerHTML = lista.length
    ? lista.map(criarCardObra).join('')
    : estadoVazio('fa-fire', 'Sem leituras registradas nesta semana',
        'As obras com mais leituras no período aparecem aqui automaticamente.',
        'Ver obras populares', "filtrarPorOrdem('populares')");
}

function renderizarRanking() {
  const container = document.getElementById('rankingContainer');
  if (!container) return;
  const lista = [...AppState.catalogo.obrasRemotas]
    .filter(o => !o.adulto)
    .sort((a, b) => b.avaliacao - a.avaliacao)
    .slice(0, 10);

  if (!lista.length) {
    container.innerHTML = estadoVazio('fa-star', 'Ranking em construção',
      'O ranking usa as avaliações reais dos leitores. Avalie uma obra para começar.',
      'Explorar catálogo', 'focarCatalogo()');
    return;
  }
  container.innerHTML = lista.map((obra, i) => {
    const medalha = '#' + (i + 1);
    const id = escaparHtml(obra.id);
    return `
      <div class="ranking-item" onclick="abrirDetalhesObra('${id}')" tabindex="0" role="listitem">
        <span class="ranking-position">${medalha}</span>
        <img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.titulo)}" class="ranking-cover" loading="lazy">
        <div class="ranking-info">
          <h4 class="ranking-title">${escaparHtml(obra.titulo)}</h4>
          <div class="ranking-meta">
            <span><i class="fa-solid fa-star" aria-hidden="true"></i> ${Number(obra.avaliacao).toFixed(1)}</span>
            <span><i class="fa-solid fa-eye" aria-hidden="true"></i> ${formatarNumero(obra.visualizacoes)}</span>
            <span><i class="fa-solid fa-book" aria-hidden="true"></i> ${obra.totalCapitulos || 0} cap.</span>
          </div>
        </div>
      </div>`;
  }).join('');
}

function renderizarContinueLendo() {
  const secao = document.getElementById('continueLendoSection');
  const container = document.getElementById('continueLendoContainer');
  if (!secao || !container) return;

  const obras = AppState.usuario.historico.slice(0, 6).map(h => {
    const obra = encontrarObraPorId(h.obraId);
    return obra ? { ...obra, ultimoCapitulo: h.capitulo, dataLeitura: h.data } : null;
  }).filter(Boolean);

  if (!obras.length) {
    secao.style.display = 'none';
    return;
  }
  secao.style.display = 'block';
  container.innerHTML = obras.map(obra => {
    const id = escaparHtml(obra.id);
    return `
      <article class="manga-card continue-reading" data-id="${id}" onclick="continuarLeitura('${id}')" tabindex="0" role="listitem">
        <div class="manga-cover">
          <img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.titulo)}" loading="lazy">
          <div class="continue-badge"><i class="fa-solid fa-bookmark" aria-hidden="true"></i> Cap. ${escaparHtml(obra.ultimoCapitulo)}</div>
          <div class="continue-date">${dataRelativa(obra.dataLeitura)}</div>
        </div>
        <div class="manga-info">
          <h3 class="manga-title">${escaparHtml(obra.titulo)}</h3>
          <p class="continue-text"><i class="fa-solid fa-play" aria-hidden="true"></i> Continuar lendo</p>
        </div>
      </article>`;
  }).join('');
}

function continuarLeitura(obraId) {
  abrirDetalhesObra(obraId);
}

function abrirDetalhesObra(obraId) {
  const obra = encontrarObraPorId(obraId);
  if (!obra) {
    mostrarToast('Obra não encontrada.', 'erro');
    return;
  }

  const modal = document.getElementById('detalhesModal');
  const body = document.getElementById('detalhesModalBody');
  const titulo = document.getElementById('detalhesModalTitle');
  if (!modal || !body || !titulo) return;

  AppState.leitor.obraAtualId = String(obra.id);
  AppState.leitor.capitulosObraAtual = [];
  AppState.leitor.indiceCapituloAtual = 0;
  obra.visualizacoes = (obra.visualizacoes || 0) + 1;
  atualizarMetaTagsDinamicas(obra);

  titulo.textContent = obra.titulo;
  const id = escaparHtml(obra.id);
  const generos = (obra.generos || []).map(g => '<span class="genre-tag">' + escaparHtml(g) + '</span>').join('');
  const nota = Math.round(obra.avaliacao || 0);
  const estrelas = [1, 2, 3, 4, 5].map(n =>
    `<i class="fa-star ${n <= nota ? 'fa-solid' : 'fa-regular'}" role="button" tabindex="0" style="cursor:pointer;" aria-label="Avaliar com ${n} estrelas" onclick="avaliarObra('${id}', ${n})"></i>`
  ).join('');

  const formComentario = AppState.usuario.logado
    ? `<div class="comentario-form">
        <textarea id="comentarioInput" placeholder="Escreva seu comentário..." maxlength="${CONFIG.MAX_COMENTARIO_LENGTH}"></textarea>
        <div class="comentario-form-actions">
          <label class="checkbox-spoiler"><input type="checkbox" id="comentarioSpoiler"><span>Contém spoiler</span></label>
          <button type="button" class="btn-primary small" onclick="enviarComentario('${id}')">Publicar</button>
        </div>
      </div>`
    : '<p class="login-prompt"><a href="#" onclick="fazerLogin(); return false;">Faça login</a> para comentar.</p>';

  body.innerHTML = `
    <div class="obra-detalhes">
      <div class="obra-capa-grande"><img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.titulo)}"></div>
      <div class="obra-info">
        <h2>${escaparHtml(obra.titulo)}</h2>
        <div class="obra-meta">
          <p><strong>Autor:</strong> ${escaparHtml(obra.autor)}</p>
          <p><strong>Artista:</strong> ${escaparHtml(obra.artista)}</p>
          <p><strong>Status:</strong> <span class="status-badge status-${escaparHtml(String(obra.status).toLowerCase().replace(/\s+/g, '-'))}">${escaparHtml(obra.status)}</span></p>
          <p><strong>Tipo:</strong> ${escaparHtml(obra.tipo)}</p>
          <p><strong>Capítulos:</strong> ${obra.totalCapitulos || 0}</p>
          <p><strong>Visualizações:</strong> ${formatarNumero(obra.visualizacoes)}</p>
        </div>
        <div class="obra-avaliacao">
          <div class="stars-container">${estrelas}</div>
          <span>${Number(obra.avaliacao || 0).toFixed(1)} (${obra.totalAvaliacoes || 0} avaliações)</span>
        </div>
        <div class="obra-generos">${generos}</div>
        <div class="obra-sinopse"><h3>Sinopse</h3><p>${escaparHtml(obra.sinopse)}</p></div>
        <div class="obra-comentarios-section">
          <h3>Comentários</h3>
          <div id="comentariosContainer" class="comentarios-container"><p>Carregando comentários...</p></div>
          ${formComentario}
        </div>
      </div>
    </div>`;

  atualizarBotaoFavorito();
  garantirCheckboxSpoiler();
  carregarCapitulosObra(obra.id);
  carregarComentarios(obra.id).then(() => renderizarComentarios(obra.id));
  toggleModal('detalhesModal', true);
}

function atualizarBotaoFavorito() {
  const btn = document.getElementById('btnFavoritar');
  if (!btn) return;
  const favorito = AppState.usuario.favoritos.includes(String(AppState.leitor.obraAtualId));
  btn.setAttribute('aria-pressed', favorito ? 'true' : 'false');
  btn.innerHTML = favorito
    ? '<i class="fa-solid fa-heart" aria-hidden="true"></i> Remover dos Favoritos'
    : '<i class="fa-regular fa-heart" aria-hidden="true"></i> Favoritar';
}

async function carregarCapitulosObra(obraId) {
  if (!AppState.supabase) return;
  try {
    const { data, error } = await AppState.supabase
      .from('chapters')
      .select('id, chapter_number, title, created_at, is_vip')
      .eq('work_id', obraId)
      .eq('is_published', true)
      .order('chapter_number', { ascending: true });
    if (error) throw error;
    if (String(obraId) !== String(AppState.leitor.obraAtualId)) return;

    AppState.leitor.capitulosObraAtual = (data || []).map(cap => ({
      id: cap.id,
      numero: cap.chapter_number,
      titulo: cap.title || 'Capítulo ' + cap.chapter_number,
      criadoEm: cap.created_at,
      vipOnly: !!cap.is_vip
    }));
    renderizarListaCapitulos();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar capítulos:', err);
  }
}

function renderizarListaCapitulos() {
  const select = document.getElementById('listaCapitulosContainer');
  if (!select) return;
  let itens = AppState.leitor.capitulosObraAtual.map((cap, indice) => ({ cap, indice }));
  if (AppState.leitor.ordemInvertida) itens.reverse();

  select.innerHTML = '';
  itens.forEach(({ cap, indice }) => {
    const opt = document.createElement('option');
    opt.value = String(indice);
    opt.textContent = (cap.vipOnly ? 'VIP · ' : '') + cap.titulo;
    select.appendChild(opt);
  });
  select.value = String(AppState.leitor.indiceCapituloAtual);
  select.onchange = e => abrirLeitor(parseInt(e.target.value, 10));
}

function enviarComentario(obraId) {
  const input = document.getElementById('comentarioInput');
  const spoiler = document.getElementById('comentarioSpoiler');
  if (!input) return;
  adicionarComentario(obraId, input.value.trim(), AppState.comentarios.responderAComentarioId, spoiler ? spoiler.checked : false)
    .then(ok => {
      if (!ok) return;
      input.value = '';
      input.placeholder = 'Escreva seu comentário...';
      if (spoiler) spoiler.checked = false;
    });
}

function abrirModalVip() {
  fecharTodosModais();
  switchTab('tab-vip');
}

async function abrirLeitor(capituloIndex = 0) {
  if (!AppState.leitor.obraAtualId) {
    mostrarToast('Selecione uma obra primeiro.', 'alerta');
    return;
  }
  const indice = Number.isInteger(capituloIndex) ? capituloIndex : 0;
  const capitulo = AppState.leitor.capitulosObraAtual[indice];
  if (!capitulo) {
    mostrarToast('Capítulo não encontrado.', 'erro');
    return;
  }
  if (capitulo.vipOnly && !AppState.usuario.isVip && !ehEquipe()) {
    mostrarToast('Este capítulo é exclusivo para membros VIP. Assine para acessar.', 'alerta', 6000);
    abrirModalVip();
    return;
  }

  AppState.leitor.indiceCapituloAtual = indice;
  toggleModal('detalhesModal', false);

  const titulo = document.getElementById('readerTitle');
  if (titulo) {
    const obra = encontrarObraPorId(AppState.leitor.obraAtualId);
    titulo.textContent = (obra ? obra.titulo + ' — ' : '') + capitulo.titulo;
  }

  toggleModal('readerModal', true);
  atualizarBotoesNavegacao();
  await carregarPaginasCapitulo(capitulo.id);
  salvarNoHistorico(AppState.leitor.obraAtualId, capitulo.numero);
}

async function carregarPaginasCapitulo(capituloId) {
  const container = document.getElementById('readerCascataContainer');
  if (!container) return;
  const carga = (AppState.leitor.cargaId = (AppState.leitor.cargaId || 0) + 1);

  container.innerHTML = '<div class="reader-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Carregando páginas...</div>';
  if (!AppState.supabase) {
    container.innerHTML = '<div class="reader-error">Sistema offline. Não foi possível carregar as páginas.</div>';
    return;
  }

  try {
    const { data, error } = await AppState.supabase
      .from('pages')
      .select('id, image_url, page_number')
      .eq('chapter_id', capituloId)
      .order('page_number', { ascending: true });
    if (error) throw error;
    if (carga !== AppState.leitor.cargaId) return;

    if (!data || !data.length) {
      container.innerHTML = '<div class="reader-empty"><i class="fa-solid fa-image" aria-hidden="true"></i><p>Nenhuma página disponível neste capítulo.</p></div>';
      return;
    }

    const comUrl = await Promise.all(data.map(async p => ({ ...p, signed_url: await criarUrlAssinadaPagina(p.image_url) })));
    if (carga !== AppState.leitor.cargaId) return;

    let paginas = comUrl.filter(p => p.signed_url);
    if (AppState.leitor.ordemInvertida) paginas.reverse();

    if (!paginas.length) {
      container.innerHTML = '<div class="reader-error"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><p>Não foi possível autorizar as páginas deste capítulo.</p></div>';
      return;
    }

    container.innerHTML = paginas.map((p, i) =>
      `<img src="${p.signed_url}" alt="Página ${p.page_number}" class="reader-page" loading="${i < 3 ? 'eager' : 'lazy'}" decoding="async" data-page="${p.page_number}">`
    ).join('');
    container.scrollTop = 0;
    window.scrollTo({ top: 0 });

    prepararImagensLeitor(container);
    preCarregarPaginas(paginas);
    garantirBarraProgressoLeitor();
    atualizarProgressoLeitor();
    if (container.dataset.progressoVinculado !== '1') {
      container.dataset.progressoVinculado = '1';
      container.addEventListener('scroll', atualizarProgressoLeitor, { passive: true });
      window.addEventListener('scroll', atualizarProgressoLeitor, { passive: true });
      window.addEventListener('resize', atualizarProgressoLeitor, { passive: true });
    }
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar páginas:', err);
    if (carga === AppState.leitor.cargaId) {
      container.innerHTML = '<div class="reader-error"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><p>Falha ao carregar as páginas. Tente novamente.</p></div>';
    }
  }
}

/* ==========================================================================
   Leitor: pré-carga, tratamento de imagens e progresso de leitura
   ========================================================================== */

function prepararImagensLeitor(container) {
  container.querySelectorAll('img.reader-page').forEach(img => {
    img.addEventListener('error', () => {
      const tentativas = Number(img.dataset.tentativas || 0);
      const origem = img.getAttribute('src') || '';
      if (tentativas < 1 && origem) {
        img.dataset.tentativas = String(tentativas + 1);
        const base = origem.split(/[?&]r=/)[0];
        img.src = base + (base.includes('?') ? '&' : '?') + 'r=' + Date.now();
        return;
      }
      const aviso = document.createElement('div');
      aviso.className = 'reader-page-error';
      aviso.innerHTML = '<i class="fa-solid fa-image" aria-hidden="true"></i>' +
        '<p>Não foi possível carregar a página ' + escaparHtml(img.dataset.page || '') + '.</p>' +
        '<button type="button" class="btn-secondary small">Tentar novamente</button>';
      const botao = aviso.querySelector('button');
      if (botao) {
        botao.addEventListener('click', () => {
          img.dataset.tentativas = '0';
          aviso.replaceWith(img);
          img.src = origem;
        });
      }
      img.replaceWith(aviso);
    });
  });
}

function preCarregarPaginas(paginas) {
  if (!Array.isArray(paginas) || paginas.length < 4) return;
  paginas.slice(3, 8).forEach(pagina => {
    if (!pagina || !pagina.signed_url) return;
    const preload = new Image();
    preload.decoding = 'async';
    preload.src = pagina.signed_url;
  });
}

function garantirBarraProgressoLeitor() {
  const modal = document.getElementById('readerModal');
  if (!modal) return;
  if (document.getElementById('readerProgressBar')) return;
  const barra = document.createElement('div');
  barra.id = 'readerProgressBar';
  barra.className = 'reader-progress';
  barra.setAttribute('role', 'progressbar');
  barra.setAttribute('aria-label', 'Progresso de leitura do capítulo');
  barra.setAttribute('aria-valuemin', '0');
  barra.setAttribute('aria-valuemax', '100');
  barra.setAttribute('aria-valuenow', '0');
  barra.innerHTML = '<span id="readerProgressFill" class="reader-progress-fill"></span>';
  modal.appendChild(barra);
}

function atualizarProgressoLeitor() {
  const barra = document.getElementById('readerProgressBar');
  const fill = document.getElementById('readerProgressFill');
  const container = document.getElementById('readerCascataContainer');
  if (!barra || !fill) return;
  const rolavel = container && container.scrollHeight > container.clientHeight + 4 ? container : null;
  const topo = rolavel ? rolavel.scrollTop : (window.scrollY || 0);
  const total = rolavel
    ? rolavel.scrollHeight - rolavel.clientHeight
    : (document.documentElement.scrollHeight - window.innerHeight);
  const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((topo / total) * 100))) : 0;
  fill.style.width = pct + '%';
  agendarProgressoRemoto(pct);
  barra.setAttribute('aria-valuenow', String(pct));
}

function resetarZoomLeitor() {
  AppState.leitor.nivelZoom = 100;
  const container = document.getElementById('readerCascataContainer');
  if (container) container.style.transform = '';
  const zoom = document.getElementById('zoomLevel');
  if (zoom) zoom.textContent = '100%';
}

function fecharLeitor() {
  salvarProgressoRemoto(_progressoUltimoPct);
  toggleModal('readerModal', false);
  AppState.leitor.modoImersivo = false;
  AppState.leitor.cargaId = (AppState.leitor.cargaId || 0) + 1;
  const reader = document.getElementById('readerModal');
  if (reader) reader.classList.remove('immersive');
  resetarZoomLeitor();
}

function navegarCapitulo(direcao) {
  const novo = AppState.leitor.indiceCapituloAtual + direcao;
  if (novo < 0 || novo >= AppState.leitor.capitulosObraAtual.length) {
    mostrarToast(direcao > 0 ? 'Este é o último capítulo disponível.' : 'Este é o primeiro capítulo.', 'info');
    return;
  }
  abrirLeitor(novo);
}

function atualizarBotoesNavegacao() {
  const anterior = document.getElementById('btnCapituloAnterior');
  const proximo = document.getElementById('btnProximoCapitulo');
  const select = document.getElementById('listaCapitulosContainer');
  const ultimo = AppState.leitor.capitulosObraAtual.length - 1;
  if (anterior) anterior.disabled = AppState.leitor.indiceCapituloAtual <= 0;
  if (proximo) proximo.disabled = AppState.leitor.indiceCapituloAtual >= ultimo;
  if (select) select.value = String(AppState.leitor.indiceCapituloAtual);
}

function aplicarZoom(nivel) {
  AppState.leitor.nivelZoom = Math.max(50, Math.min(200, nivel));
  const container = document.getElementById('readerCascataContainer');
  if (container) {
    container.style.transform = `scale(${AppState.leitor.nivelZoom / 100})`;
    container.style.transformOrigin = 'top center';
  }
  const zoom = document.getElementById('zoomLevel');
  if (zoom) zoom.textContent = AppState.leitor.nivelZoom + '%';
}

function ajustarZoom(delta) {
  aplicarZoom(AppState.leitor.nivelZoom + delta);
}

function alternarModoImersivo() {
  AppState.leitor.modoImersivo = !AppState.leitor.modoImersivo;
  const reader = document.getElementById('readerModal');
  if (reader) reader.classList.toggle('immersive', AppState.leitor.modoImersivo);
  mostrarToast(AppState.leitor.modoImersivo ? 'Modo imersivo ativado.' : 'Modo imersivo desativado.', 'info', 2000);
}

function inverterOrdemCapitulos() {
  AppState.leitor.ordemInvertida = !AppState.leitor.ordemInvertida;
  AppState.ui.ordemCapitulosInvertida = AppState.leitor.ordemInvertida;
  renderizarListaCapitulos();
  const capitulo = AppState.leitor.capitulosObraAtual[AppState.leitor.indiceCapituloAtual];
  if (capitulo) carregarPaginasCapitulo(capitulo.id);
  mostrarToast(AppState.leitor.ordemInvertida ? 'Ordem invertida.' : 'Ordem normal.', 'info', 2000);
}

function iniciarGestosLeitor() {
  const reader = document.getElementById('readerModal');
  if (!reader) return;
  let startX = 0, startY = 0, distanciaInicial = 0, zoomInicial = 100, pinca = false, ultimoToque = 0;

  const distancia = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  reader.addEventListener('touchstart', e => {
    if (e.touches.length === 1) {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      pinca = true;
      distanciaInicial = distancia(e.touches);
      zoomInicial = AppState.leitor.nivelZoom;
    }
  }, { passive: true });

  reader.addEventListener('touchmove', e => {
    if (e.touches.length !== 2 || !distanciaInicial) return;
    e.preventDefault();
    aplicarZoom(Math.round(zoomInicial * (distancia(e.touches) / distanciaInicial)));
  }, { passive: false });

  reader.addEventListener('touchend', e => {
    if (e.touches.length > 0) return;
    if (pinca) {
      pinca = false;
      return;
    }
    const toque = e.changedTouches[0];
    const diffX = startX - toque.clientX;
    if (Math.abs(diffX) > 100 && Math.abs(diffX) > Math.abs(startY - toque.clientY)) {
      navegarCapitulo(diffX > 0 ? 1 : -1);
      return;
    }
    const agora = Date.now();
    const intervalo = agora - ultimoToque;
    if (intervalo > 0 && intervalo < 300) {
      aplicarZoom(AppState.leitor.nivelZoom === 100 ? 150 : 100);
    }
    ultimoToque = agora;
  });
}

function iniciarAtalhosTecladoLeitor() {
  document.addEventListener('keydown', e => {
    const reader = document.getElementById('readerModal');
    if (!reader || !reader.classList.contains('active')) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;

    switch (e.key) {
      case 'ArrowRight': e.preventDefault(); navegarCapitulo(1); break;
      case 'ArrowLeft': e.preventDefault(); navegarCapitulo(-1); break;
      case '+':
      case '=': e.preventDefault(); ajustarZoom(10); break;
      case '-': e.preventDefault(); ajustarZoom(-10); break;
      case '0': e.preventDefault(); resetarZoomLeitor(); break;
      case 'Escape': fecharLeitor(); break;
      case 'f':
      case 'F': e.preventDefault(); alternarModoImersivo(); break;
      case 'r':
      case 'R': e.preventDefault(); inverterOrdemCapitulos(); break;
    }
  });
}

function injetarEstiloAutoImersivo() {
  if (document.getElementById('estiloLeitorImersivo')) return;
  const style = document.createElement('style');
  style.id = 'estiloLeitorImersivo';
  style.textContent = `
    .reader-modal.immersive .reader-header,
    .reader-modal.immersive .reader-footer { opacity: 0; pointer-events: none; transition: opacity .3s ease; }
    .reader-modal.immersive:hover .reader-header,
    .reader-modal.immersive:hover .reader-footer { opacity: 1; pointer-events: auto; }
    .reader-modal.immersive .reader-content { padding: 0; }
  `;
  document.head.appendChild(style);
}

async function carregarFavoritosRemotos(userId) {
  if (!AppState.supabase) return;
  try {
    const { data, error } = await AppState.supabase.from('favorites').select('work_id').eq('user_id', userId);
    if (error) throw error;
    const remotos = (data || []).map(f => String(f.work_id));
    AppState.usuario.favoritos = [...new Set([...AppState.usuario.favoritos, ...remotos])];
    localStorage.setItem('solitude_favoritos', JSON.stringify(AppState.usuario.favoritos));
    const locais = AppState.usuario.favoritos.filter(id => !remotos.includes(id) && ehUuid(id));
    if (locais.length) {
      await AppState.supabase.from('favorites').insert(locais.map(work_id => ({ user_id: userId, work_id })));
    }
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar favoritos:', err);
  }
}

async function alternarFavorito() {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para favoritar obras.', 'alerta');
    fazerLogin();
    return;
  }
  if (!AppState.leitor.obraAtualId) return;

  const obraId = String(AppState.leitor.obraAtualId);
  const lista = AppState.usuario.favoritos;
  const indice = lista.indexOf(obraId);
  const removendo = indice > -1;

  if (removendo) {
    lista.splice(indice, 1);
    mostrarToast('Obra removida dos favoritos.', 'info');
  } else {
    lista.push(obraId);
    mostrarToast('Obra adicionada aos favoritos!', 'sucesso');
  }
  localStorage.setItem('solitude_favoritos', JSON.stringify(lista));
  atualizarBotaoFavorito();

  if (AppState.supabase && ehUuid(obraId)) {
    try {
      if (removendo) {
        await AppState.supabase.from('favorites').delete().eq('user_id', AppState.usuario.id).eq('work_id', obraId);
      } else {
        await AppState.supabase.from('favorites').insert({ user_id: AppState.usuario.id, work_id: obraId });
      }
    } catch (err) {
      console.error('[SolitudeScan] Erro ao sincronizar favorito:', err);
    }
  }
}

function carregarFavoritosUsuario() {
  const container = document.getElementById('favoritosContainer');
  if (!container) return;
  const obras = AppState.usuario.favoritos.map(encontrarObraPorId).filter(Boolean);
  container.innerHTML = obras.length
    ? obras.map(criarCardObra).join('')
    : '<div class="empty-state"><i class="fa-regular fa-heart" aria-hidden="true"></i><p>Você ainda não favoritou nenhuma obra.</p><p class="empty-hint">Explore o catálogo e clique no coração para salvar suas obras preferidas.</p></div>';
}

/* ==========================================================================
   Progresso de leitura persistente (tabela public.reading_progress)
   Objetivo: continuar de onde parou em qualquer dispositivo.
   O localStorage continua como cache; a gravação real é no Supabase.
   ========================================================================== */

let _progressoTimer = null;
let _progressoUltimoPct = 0;

function paginasVisiveisLeitor() {
  const container = document.getElementById('readerCascataContainer');
  if (!container) return 0;
  return container.querySelectorAll('img.reader-page').length;
}

function montarProgressoAtual(percentual) {
  const leitor = AppState.leitor || {};
  const capitulos = leitor.capitulosObraAtual || [];
  const cap = capitulos[leitor.indiceCapituloAtual] || {};
  const totalPaginas = paginasVisiveisLeitor();
  const pct = Math.max(0, Math.min(100, Number(percentual) || 0));
  const pagina = totalPaginas
    ? Math.max(1, Math.min(totalPaginas, Math.ceil((pct / 100) * totalPaginas) || 1))
    : 1;
  const chapterId = cap.id && ehUuid(String(cap.id)) ? String(cap.id) : null;
  return {
    user_id: AppState.usuario.id,
    work_id: String(leitor.obraAtualId),
    chapter_id: chapterId,
    chapter_number: cap.numero != null ? String(cap.numero) : null,
    page: pagina,
    total_pages: totalPaginas || null,
    percent: pct,
    updated_at: new Date().toISOString()
  };
}

async function salvarProgressoRemoto(percentual) {
  if (!AppState.supabase || !AppState.usuario.logado || !AppState.usuario.id) return false;
  const obraId = AppState.leitor.obraAtualId;
  if (!obraId || !ehUuid(String(obraId))) return false;
  try {
    const { error } = await AppState.supabase
      .from('reading_progress')
      .upsert(montarProgressoAtual(percentual), { onConflict: 'user_id,work_id' });
    if (error) throw error;
    return true;
  } catch (err) {
    /* Tabela ausente (migração pendente) ou rede: o histórico local continua válido. */
    console.warn('[SolitudeScan] Progresso remoto não gravado:', err.message || err);
    return false;
  }
}

function agendarProgressoRemoto(percentual) {
  _progressoUltimoPct = Math.max(0, Math.min(100, Number(percentual) || 0));
  if (!AppState.usuario.logado || !AppState.usuario.id) return;
  if (_progressoTimer) return;
  _progressoTimer = setTimeout(() => {
    _progressoTimer = null;
    salvarProgressoRemoto(_progressoUltimoPct);
  }, 4000);
}

async function carregarProgressoRemoto(userId) {
  if (!AppState.supabase || !userId) return;
  try {
    const { data, error } = await AppState.supabase
      .from('reading_progress')
      .select('work_id,chapter_id,chapter_number,page,total_pages,percent,updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    if (!data || !data.length) return;

    const remotos = data.map(p => ({
      obraId: String(p.work_id),
      capitulo: p.chapter_number != null ? String(p.chapter_number) : '1',
      data: p.updated_at,
      pagina: p.page,
      percentual: p.percent
    }));
    const porObra = new Map(remotos.map(r => [r.obraId, r]));

    AppState.usuario.historico = AppState.usuario.historico.map(h => {
      const remoto = porObra.get(String(h.obraId));
      if (!remoto) return h;
      const maisRecente = new Date(remoto.data) > new Date(h.data);
      return maisRecente
        ? { ...h, capitulo: remoto.capitulo, data: remoto.data, pagina: remoto.pagina, percentual: remoto.percentual }
        : h;
    });

    const conhecidas = new Set(AppState.usuario.historico.map(h => String(h.obraId)));
    remotos.forEach(r => {
      if (!conhecidas.has(r.obraId)) AppState.usuario.historico.push(r);
    });

    AppState.usuario.historico.sort((a, b) => new Date(b.data) - new Date(a.data));
    AppState.usuario.historico = AppState.usuario.historico.slice(0, CONFIG.MAX_HISTORICO_ITEMS);
    localStorage.setItem('solitude_historico', JSON.stringify(AppState.usuario.historico));
    if (typeof renderizarContinueLendo === 'function') renderizarContinueLendo();
  } catch (err) {
    console.warn('[SolitudeScan] Progresso remoto indisponível:', err.message || err);
  }
}

function salvarNoHistorico(obraId, capituloNumero) {
  const id = String(obraId);
  const entrada = { obraId: id, capitulo: capituloNumero, data: new Date().toISOString() };
  AppState.usuario.historico = [entrada, ...AppState.usuario.historico.filter(h => String(h.obraId) !== id)]
    .slice(0, CONFIG.MAX_HISTORICO_ITEMS);
  localStorage.setItem('solitude_historico', JSON.stringify(AppState.usuario.historico));
  renderizarContinueLendo();
  salvarProgressoRemoto(0);
}

function carregarHistoricoUsuario() {
  const container = document.getElementById('historicoContainer');
  if (!container) return;
  const obras = AppState.usuario.historico.map(h => {
    const obra = encontrarObraPorId(h.obraId);
    return obra ? { ...obra, ultimoCapitulo: h.capitulo, dataLeitura: h.data } : null;
  }).filter(Boolean);

  if (!obras.length) {
    container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><p>Seu histórico de leitura está vazio.</p><p class="empty-hint">Comece a ler e seu histórico aparecerá aqui.</p></div>';
    return;
  }
  container.innerHTML = obras.map(obra => {
    const id = escaparHtml(obra.id);
    return `
      <article class="manga-card" data-id="${id}" onclick="continuarLeitura('${id}')" tabindex="0" role="listitem">
        <div class="manga-cover">
          <img src="${sanitizarUrlImagem(obra.capa, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.titulo)}" loading="lazy">
          <div class="continue-badge"><i class="fa-solid fa-bookmark" aria-hidden="true"></i> Cap. ${escaparHtml(obra.ultimoCapitulo)}</div>
        </div>
        <div class="manga-info">
          <h3 class="manga-title">${escaparHtml(obra.titulo)}</h3>
          <p class="continue-text"><i class="fa-solid fa-play" aria-hidden="true"></i> Continuar lendo</p>
          <p class="continue-date">${dataRelativa(obra.dataLeitura)}</p>
        </div>
      </article>`;
  }).join('');
}

function limparHistorico() {
  abrirConfirmacao(
    'Limpar Histórico',
    'Tem certeza que deseja limpar todo o seu histórico de leitura? Esta ação não pode ser desfeita.',
    () => {
      AppState.usuario.historico = [];
      localStorage.setItem('solitude_historico', '[]');
      renderizarContinueLendo();
      carregarHistoricoUsuario();
      mostrarToast('Histórico limpo com sucesso.', 'sucesso');
    }
  );
}

function atualizarIconeTema() {
  const icone = document.getElementById('iconeTemaBotao');
  if (icone) icone.className = document.documentElement.classList.contains('light') ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
}

function alternarTema() {
  const html = document.documentElement;
  const claro = html.classList.contains('light');
  html.classList.toggle('light', !claro);
  html.classList.toggle('dark', claro);
  try { localStorage.setItem('solitude_theme', claro ? 'dark' : 'light'); } catch (e) {}
  atualizarIconeTema();
  mostrarToast(claro ? 'Tema escuro ativado.' : 'Tema claro ativado.', 'info', 2000);
}

function aplicarTemaAutomatico() {
  const html = document.documentElement;
  let salvo = null;
  try { salvo = localStorage.getItem('solitude_theme'); } catch (e) {}
  let tema = salvo;
  if (!tema) {
    const h = new Date().getHours();
    tema = h >= 18 || h < 6 ? 'dark' : 'light';
  }
  html.classList.toggle('dark', tema === 'dark');
  html.classList.toggle('light', tema === 'light');
}

function inicializarBotaoTema() {
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.addEventListener('click', alternarTema);
  atualizarIconeTema();
}

function aceitarCookies() {
  try { localStorage.setItem('solitude_cookies_ok', '1'); } catch (e) {}
  const banner = document.getElementById('cookieBanner');
  if (banner) banner.style.display = 'none';
}

function mostrarBannerCookies() {
  try {
    if (localStorage.getItem('solitude_cookies_ok')) return;
  } catch (e) {}
  setTimeout(() => {
    const banner = document.getElementById('cookieBanner');
    if (banner) banner.style.display = 'block';
  }, 2000);
}

function ativarSincronizacaoSessao() {
  if (!AppState.supabase) return;
  try {
    AppState.supabase.auth.onAuthStateChange((evento, sessao) => {
      if (evento === 'SIGNED_OUT') {
        if (!AppState.usuario.logado) return;
        Object.assign(AppState.usuario, { logado: false, id: null, isAdmin: false, papel: 'leitor', isVip: false, planoVip: null, vipExpiraEm: null });
        pararTempoRealNotificacoes();
        atualizarPerfilTela();
        atualizarVisibilidadeAdmin();
      } else if ((evento === 'SIGNED_IN' || evento === 'TOKEN_REFRESHED') && sessao && sessao.user && !AppState.usuario.logado) {
        setTimeout(verificarSessaoSupabase, 0);
      } else if (evento === 'PASSWORD_RECOVERY') {
        toggleModal('loginModal', false);
        toggleModal('resetModal', false);
        toggleModal('novaSenhaModal', true);
      }
    });
  } catch (e) {}
}

async function carregarComentarios(obraId) {
  if (!AppState.supabase) return [];
  try {
    const { data, error } = await AppState.supabase
      .from('comments')
      .select('*, profiles:user_id (id, display_name, avatar_url, is_admin)')
      .eq('work_id', obraId)
      .eq('is_hidden', false)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    AppState.comentarios.cache[obraId] = data || [];
    return data || [];
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar comentários:', err);
    AppState.comentarios.cache[obraId] = [];
    return [];
  }
}

async function adicionarComentario(obraId, texto, comentarioPaiId = null, isSpoiler = false) {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para comentar.', 'alerta');
    fazerLogin();
    return false;
  }
  if (!texto) {
    mostrarToast('Digite algo para comentar.', 'alerta');
    return false;
  }
  if (texto.length > CONFIG.MAX_COMENTARIO_LENGTH) {
    mostrarToast('Comentário muito longo. Máximo de ' + CONFIG.MAX_COMENTARIO_LENGTH + ' caracteres.', 'alerta');
    return false;
  }
  const agora = Date.now();
  if (agora - AppState.comentarios.ultimoComentarioEm < CONFIG.RATE_LIMIT_COMENTARIO) {
    mostrarToast('Aguarde alguns segundos antes de comentar novamente.', 'alerta');
    return false;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline.', 'erro');
    return false;
  }

  try {
    // A coluna real da tabela é `is_spoiler`; enviar `spoiler` fazia o insert
    // inteiro falhar e o comentário nunca era publicado.
    const { error } = await AppState.supabase.from('comments').insert({
      work_id: obraId,
      user_id: AppState.usuario.id,
      content: String(texto).trim(),
      parent_id: comentarioPaiId,
      is_spoiler: !!isSpoiler
    });
    if (error) throw error;
    AppState.comentarios.ultimoComentarioEm = agora;
    AppState.comentarios.responderAComentarioId = null;
    mostrarToast('Comentário publicado!', 'sucesso');
    await carregarComentarios(obraId);
    renderizarComentarios(obraId);
    return true;
  } catch (err) {
    console.error('[SolitudeScan] Erro ao publicar comentário:', err);
    mostrarToast('Falha ao publicar comentário.', 'erro');
    return false;
  }
}

async function curtirComentario(comentarioId, obraId) {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para curtir comentários.', 'alerta');
    return;
  }
  if (!AppState.supabase) return;
  try {
    const { data: existente } = await AppState.supabase
      .from('likes')
      .select('id')
      .eq('user_id', AppState.usuario.id)
      .eq('target_type', 'comment')
      .eq('target_id', comentarioId)
      .maybeSingle();

    if (existente) {
      await AppState.supabase.from('likes').delete().eq('id', existente.id);
      mostrarToast('Curtida removida.', 'info', 2000);
    } else {
      await AppState.supabase.from('likes').insert({ user_id: AppState.usuario.id, target_type: 'comment', target_id: comentarioId });
      mostrarToast('Comentário curtido!', 'sucesso', 2000);
    }
    await carregarComentarios(obraId);
    renderizarComentarios(obraId);
  } catch (err) {
    console.error('[SolitudeScan] Erro ao curtir:', err);
  }
}

function denunciarComentario(comentarioId) {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para denunciar.', 'alerta');
    return;
  }
  abrirConfirmacao(
    'Denunciar Comentário',
    'Tem certeza que deseja denunciar este comentário por conteúdo inadequado? Nossa equipe irá analisar.',
    async () => {
      if (!AppState.supabase) return;
      try {
        const { error } = await AppState.supabase.from('reports').insert({
          reporter_id: AppState.usuario.id,
          user_id: AppState.usuario.id,
          target_type: 'comment',
          target_id: comentarioId,
          status: 'pending',
          created_at: new Date().toISOString()
        });
        if (error) throw error;
        mostrarToast('Denúncia enviada. Nossa equipe irá analisar.', 'sucesso');
      } catch (err) {
        console.error('[SolitudeScan] Erro ao denunciar:', err);
        mostrarToast('Falha ao enviar denúncia.', 'erro');
      }
    }
  );
}

async function excluirComentario(comentarioId, obraId) {
  if (!AppState.supabase || !AppState.usuario.logado) return;
  try {
    let consulta = AppState.supabase.from('comments').delete().eq('id', comentarioId);
    if (!AppState.usuario.isAdmin) consulta = consulta.eq('user_id', AppState.usuario.id);
    const { error } = await consulta;
    if (error) throw error;
    mostrarToast('Comentário excluído.', 'sucesso');
    await carregarComentarios(obraId);
    renderizarComentarios(obraId);
  } catch (err) {
    console.error('[SolitudeScan] Erro ao excluir:', err);
    mostrarToast('Falha ao excluir comentário.', 'erro');
  }
}

function renderizarComentarios(obraId) {
  const container = document.getElementById('comentariosContainer');
  if (!container) return;
  const comentarios = AppState.comentarios.cache[obraId] || [];
  if (!comentarios.length) {
    container.innerHTML = '<div class="empty-state"><i class="fa-regular fa-comment" aria-hidden="true"></i><p>Seja o primeiro a comentar esta obra!</p></div>';
    return;
  }
  const raizes = comentarios.filter(c => !c.parent_id);
  container.innerHTML = raizes.map(c => renderizarComentarioThread(c, comentarios, obraId, 0)).join('');
}

function renderizarComentarioThread(comentario, todos, obraId, nivel) {
  const autor = comentario.profiles || {};
  const id = escaparHtml(comentario.id);
  const idJs = escaparJsArg(comentario.id);
  const obraJs = escaparJsArg(obraId);
  const avatar = sanitizarUrlImagem(autor.avatar_url, PLACEHOLDERS.AVATAR_SVG);
  const podeExcluir = AppState.usuario.logado && (AppState.usuario.id === comentario.user_id || AppState.usuario.isAdmin);
  const adminBadge = autor.is_admin ? '<span class="admin-badge"><i class="fa-solid fa-shield" aria-hidden="true"></i> Admin</span>' : '';
  const spoiler = comentario.spoiler ? '<span class="spoiler-warning"><i class="fa-solid fa-eye-slash" aria-hidden="true"></i> Spoiler</span> ' : '';
  const respostas = todos.filter(c => c.parent_id === comentario.id)
    .map(r => renderizarComentarioThread(r, todos, obraId, nivel + 1)).join('');

  return `
    <div class="comment-item ${nivel > 0 ? 'comment-reply' : ''} ${comentario.spoiler ? 'spoiler-content' : ''}" data-id="${id}">
      <img src="${avatar}" alt="Avatar" class="comment-avatar" loading="lazy">
      <div class="comment-body">
        <div class="comment-header">
          <strong>${escaparHtml(autor.display_name || 'Usuário')}</strong>
          ${adminBadge}
          <span class="comment-time">${dataRelativa(comentario.created_at)}</span>
        </div>
        <p class="comment-text">${spoiler}${escaparHtml(comentario.content)}</p>
        <div class="comment-actions">
          <button type="button" class="btn-text" onclick="curtirComentario(${idJs}, ${obraJs})"><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i> Curtir</button>
          ${nivel < 3 ? `<button type="button" class="btn-text" onclick="responderComentario(${idJs})"><i class="fa-solid fa-reply" aria-hidden="true"></i> Responder</button>` : ''}
          <button type="button" class="btn-text" onclick="denunciarComentario(${idJs})"><i class="fa-solid fa-flag" aria-hidden="true"></i> Denunciar</button>
          ${podeExcluir ? `<button type="button" class="btn-text danger" onclick="confirmarExclusaoComentario(${idJs}, ${obraJs})"><i class="fa-solid fa-trash" aria-hidden="true"></i> Excluir</button>` : ''}
        </div>
      </div>
    </div>${respostas}`;
}

function confirmarExclusaoComentario(comentarioId, obraId) {
  abrirConfirmacao(
    'Excluir Comentário',
    'Tem certeza que deseja excluir este comentário? Esta ação não pode ser desfeita.',
    () => excluirComentario(comentarioId, obraId)
  );
}

function responderComentario(comentarioId) {
  AppState.comentarios.responderAComentarioId = comentarioId;
  const input = document.getElementById('comentarioInput');
  if (input) {
    input.placeholder = 'Respondendo ao comentário...';
    input.focus();
  }
}

function garantirCheckboxSpoiler() {
  const checkbox = document.getElementById('comentarioSpoiler');
  const input = document.getElementById('comentarioInput');
  if (!checkbox || !input) return;
  checkbox.addEventListener('change', e => {
    input.classList.toggle('spoiler-mode', e.target.checked);
    input.placeholder = e.target.checked ? 'Este comentário contém spoiler...' : 'Escreva seu comentário...';
  });
}

async function carregarNotificacoes() {
  if (!AppState.supabase || !AppState.usuario.logado) return;
  try {
    const { data, error } = await AppState.supabase
      .from('notifications')
      .select('*')
      .eq('user_id', AppState.usuario.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;
    AppState.notificacoes.lista = data || [];
    atualizarBadgeNotificacoes();
    if (AppState.notificacoes.dropdownAberto) renderizarListaNotificacoes();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar notificações:', err);
  }
}

/* ---------------------------------------------------------------------------
   TEMPO REAL DAS NOTIFICAÇÕES
   Assina o canal do próprio usuário no Supabase Realtime. Se o Realtime não
   estiver habilitado no projeto, nada quebra: a lista continua sendo
   atualizada ao abrir o painel e ao voltar para a aba.
--------------------------------------------------------------------------- */
function iniciarTempoRealNotificacoes() {
  if (!AppState.supabase || !AppState.usuario.logado || !AppState.usuario.id) return;
  if (AppState.notificacoes.canal) return;
  try {
    AppState.notificacoes.canal = AppState.supabase
      .channel('notificacoes:' + AppState.usuario.id)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: 'user_id=eq.' + AppState.usuario.id
      }, () => { carregarNotificacoes(); })
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[SolitudeScan] Tempo real de notificações indisponível; usando atualização ao abrir o painel.');
        }
      });
  } catch (err) {
    console.warn('[SolitudeScan] Não foi possível assinar notificações em tempo real:', err);
  }
}

function pararTempoRealNotificacoes() {
  const canal = AppState.notificacoes.canal;
  AppState.notificacoes.canal = null;
  if (!canal || !AppState.supabase) return;
  try { AppState.supabase.removeChannel(canal); } catch (e) {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && AppState.usuario.logado) carregarNotificacoes();
});

function atualizarBadgeNotificacoes() {
  const badge = document.getElementById('notifBadge');
  if (!badge) return;
  const naoLidas = AppState.notificacoes.lista.filter(n => !n.is_read).length;
  badge.textContent = naoLidas > 9 ? '9+' : naoLidas > 0 ? String(naoLidas) : '';
  badge.style.display = naoLidas > 0 ? 'flex' : 'none';
}

function toggleDropdownNotificacoes() {
  const dropdown = document.getElementById('notifDropdown');
  const botao = document.getElementById('btnNotificacoes');
  if (!dropdown) return;
  AppState.notificacoes.dropdownAberto = !AppState.notificacoes.dropdownAberto;
  dropdown.classList.toggle('active', AppState.notificacoes.dropdownAberto);
  if (botao) botao.setAttribute('aria-expanded', String(AppState.notificacoes.dropdownAberto));
  if (AppState.notificacoes.dropdownAberto) {
    renderizarListaNotificacoes();
    if (AppState.usuario.logado) carregarNotificacoes().then(renderizarListaNotificacoes);
  }
}

function renderizarListaNotificacoes() {
  const container = document.getElementById('notifList');
  if (!container) return;
  if (!AppState.usuario.logado) {
    container.innerHTML = '<div class="notif-empty"><i class="fa-regular fa-bell" aria-hidden="true"></i><p>Entre na sua conta para ver suas notificações.</p><button type="button" class="btn-primary small" onclick="fazerLogin()">Entrar</button></div>';
    return;
  }
  if (!AppState.notificacoes.lista.length) {
    container.innerHTML = '<div class="notif-empty"><i class="fa-regular fa-bell" aria-hidden="true"></i><p>Nenhuma notificação.</p></div>';
    return;
  }
  const icones = {
    novo_capitulo: 'fa-book', new_chapter: 'fa-book', resposta_comentario: 'fa-reply', reply: 'fa-reply',
    curtida: 'fa-heart', system: 'fa-circle-info', payment: 'fa-money-bill-wave', vip_expiring: 'fa-crown', mention: 'fa-at'
  };
  container.innerHTML = AppState.notificacoes.lista.map(n => `
    <div class="notif-item ${n.is_read ? 'read' : ''}" data-id="${escaparHtml(n.id)}" onclick="abrirNotificacao('${escaparHtml(n.id)}')">
      <div class="notif-icon"><i class="fa-solid ${icones[n.type] || 'fa-bell'}" aria-hidden="true"></i></div>
      <div class="notif-content">
        <p class="notif-text">${escaparHtml(n.message)}</p>
        <span class="notif-time">${dataRelativa(n.created_at)}</span>
      </div>
    </div>`).join('');
}

async function abrirNotificacao(notifId) {
  const notif = AppState.notificacoes.lista.find(n => String(n.id) === String(notifId));
  if (!notif) return;
  if (!notif.is_read) await marcarNotificacaoComoLida(notifId);
  toggleDropdownNotificacoes();

  if (notif.link) {
    try {
      const url = new URL(notif.link, window.location.origin);
      if (url.origin === window.location.origin) {
        window.location.href = url.href;
        return;
      }
    } catch (e) {}
  }
  if (notif.work_id) abrirDetalhesObra(notif.work_id);
}

async function marcarNotificacaoComoLida(notifId) {
  if (!AppState.supabase) return;
  try {
    await AppState.supabase.from('notifications').update({ is_read: true }).eq('id', notifId);
    const notif = AppState.notificacoes.lista.find(n => String(n.id) === String(notifId));
    if (notif) notif.is_read = true;
    atualizarBadgeNotificacoes();
    renderizarListaNotificacoes();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao marcar notificação:', err);
  }
}

async function marcarTodasNotificacoesComoLidas() {
  if (!AppState.supabase || !AppState.usuario.logado) return;
  try {
    await AppState.supabase.from('notifications').update({ is_read: true }).eq('user_id', AppState.usuario.id).eq('is_read', false);
    AppState.notificacoes.lista.forEach(n => { n.is_read = true; });
    atualizarBadgeNotificacoes();
    renderizarListaNotificacoes();
    mostrarToast('Todas as notificações marcadas como lidas.', 'sucesso');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao marcar todas:', err);
  }
}

async function avaliarObra(obraId, nota) {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para avaliar obras.', 'alerta');
    fazerLogin();
    return;
  }
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
    mostrarToast('Nota inválida.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline.', 'erro');
    return;
  }
  try {
    const { error } = await AppState.supabase.from('ratings').upsert(
      { user_id: AppState.usuario.id, work_id: obraId, stars: nota },
      { onConflict: 'user_id,work_id' }
    );
    if (error) throw error;
    mostrarToast('Avaliação registrada! Obrigado pelo feedback.', 'sucesso');
    await carregarObras();
    abrirDetalhesObra(obraId);
  } catch (err) {
    console.error('[SolitudeScan] Erro ao avaliar:', err);
    mostrarToast('Falha ao registrar avaliação.', 'erro');
  }
}

function urlDaObra(obra) {
  return window.location.origin + '/?obra=' + encodeURIComponent(obra.id);
}

function compartilharObraAtual() {
  const obra = encontrarObraPorId(AppState.leitor.obraAtualId);
  if (!obra) {
    mostrarToast('Nenhuma obra selecionada.', 'alerta');
    return;
  }
  const url = urlDaObra(obra);
  if (navigator.share) {
    navigator.share({ title: obra.titulo, text: 'Confira "' + obra.titulo + '" no SolitudeScan!', url })
      .catch(err => { if (err && err.name !== 'AbortError') copiarLinkObra(obra, url); });
  } else {
    copiarLinkObra(obra, url);
  }
}

function copiarLinkObra(obra, url) {
  url = url || urlDaObra(obra);
  const fallback = () => {
    const input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    input.remove();
    mostrarToast('Link copiado!', 'sucesso');
  };
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => mostrarToast('Link copiado! Compartilhe com seus amigos.', 'sucesso')).catch(fallback);
  } else {
    fallback();
  }
}

function exportarDadosUsuario() {
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para exportar seus dados.', 'alerta');
    return;
  }
  const dados = {
    perfil: { nome: AppState.usuario.nome, email: AppState.usuario.email, telefone: AppState.usuario.telefone },
    favoritos: AppState.usuario.favoritos,
    historico: AppState.usuario.historico,
    listas: AppState.listas.personalizadas,
    exportadoEm: new Date().toISOString()
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'solitudescan_meus_dados_' + Date.now() + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  mostrarToast('Seus dados foram exportados com sucesso.', 'sucesso');
}

async function carregarListasDoUsuario() {
  if (!AppState.supabase || !AppState.usuario.logado) {
    const locais = lerLocal('solitude_listas', []);
    AppState.listas.personalizadas = Array.isArray(locais) ? locais : [];
    return;
  }
  try {
    const { data, error } = await AppState.supabase
      .from('user_lists')
      .select('*, user_list_items(work_id, position, status, added_at)')
      .eq('user_id', AppState.usuario.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    AppState.listas.personalizadas = (data || []).map(lista => ({
      ...lista,
      work_ids: (lista.user_list_items || [])
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map(item => String(item.work_id))
    }));
    localStorage.setItem('solitude_listas', JSON.stringify(AppState.listas.personalizadas));
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar listas:', err);
  }
}

function renderizarListas() {
  const container = document.getElementById('listasContainer');
  if (!container) return;
  if (!AppState.listas.personalizadas.length) {
    container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-list" aria-hidden="true"></i><p>Você não criou nenhuma lista personalizada.</p><button type="button" class="btn-primary" onclick="criarNovaLista()">Criar Lista</button></div>';
    return;
  }
  const cards = AppState.listas.personalizadas.map(lista => {
    const total = (lista.work_ids || []).length;
    const id = escaparHtml(lista.id);
    return `
      <div class="lista-card">
        <div class="lista-header">
          <h3>${escaparHtml(lista.name)}</h3>
          <span class="lista-count">${total} ${total === 1 ? 'obra' : 'obras'}</span>
        </div>
        <div class="lista-actions">
          <button type="button" class="btn-icon" onclick="verLista('${id}')" aria-label="Ver lista" title="Ver"><i class="fa-solid fa-eye" aria-hidden="true"></i></button>
          <button type="button" class="btn-icon" onclick="editarLista('${id}')" aria-label="Editar lista" title="Editar"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
          <button type="button" class="btn-icon" onclick="excluirLista('${id}')" aria-label="Excluir lista" title="Excluir"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
        </div>
      </div>`;
  }).join('');
  container.innerHTML = cards + '<button type="button" class="btn-secondary" onclick="criarNovaLista()"><i class="fa-solid fa-plus" aria-hidden="true"></i> Nova Lista</button>';
}

async function criarNovaLista() {
  const nome = (prompt('Nome da nova lista:') || '').trim();
  if (!nome) return;
  if (nome.length > 50) {
    mostrarToast('Nome muito longo. Máximo 50 caracteres.', 'alerta');
    return;
  }
  AppState.listas.personalizadas.push({
    id: 'local_' + Date.now(),
    name: nome,
    work_ids: [],
    created_at: new Date().toISOString(),
    user_id: AppState.usuario.id
  });
  await salvarListas();
  renderizarListas();
  mostrarToast('Lista criada com sucesso!', 'sucesso');
}

async function salvarListas() {
  localStorage.setItem('solitude_listas', JSON.stringify(AppState.listas.personalizadas));
  if (!AppState.supabase || !AppState.usuario.logado) return;

  try {
    for (const lista of AppState.listas.personalizadas) {
      const payload = {
        ...(ehUuid(lista.id) ? { id: lista.id } : {}),
        user_id: AppState.usuario.id,
        name: lista.name,
        description: lista.description || null,
        is_default: !!lista.is_default
      };
      const { data, error } = await AppState.supabase.from('user_lists').upsert(payload).select('id').single();
      if (error) throw error;
      if (data?.id && !ehUuid(lista.id)) lista.id = data.id;
    }
    for (const lista of AppState.listas.personalizadas) {
      if (!ehUuid(lista.id)) continue;
      await AppState.supabase.from('user_list_items').delete().eq('list_id', lista.id);
      const ids = [...new Set((lista.work_ids || []).filter(ehUuid))];
      if (ids.length) {
        await AppState.supabase.from('user_list_items').insert(ids.map((work_id, position) => ({ list_id: lista.id, work_id, position })));
      }
    }
    localStorage.setItem('solitude_listas', JSON.stringify(AppState.listas.personalizadas));
  } catch (err) {
    console.error('[SolitudeScan] Erro ao salvar listas:', err);
  }
}

async function editarLista(listaId) {
  const lista = AppState.listas.personalizadas.find(l => String(l.id) === String(listaId));
  if (!lista) return;
  const nome = (prompt('Novo nome da lista:', lista.name) || '').trim();
  if (!nome) return;
  if (nome.length > 50) {
    mostrarToast('Nome muito longo. Máximo 50 caracteres.', 'alerta');
    return;
  }
  lista.name = nome;
  await salvarListas();
  renderizarListas();
  mostrarToast('Lista atualizada.', 'sucesso');
}

function excluirLista(listaId) {
  abrirConfirmacao(
    'Excluir Lista',
    'Tem certeza que deseja excluir esta lista? As obras não serão excluídas do catálogo.',
    async () => {
      AppState.listas.personalizadas = AppState.listas.personalizadas.filter(l => String(l.id) !== String(listaId));
      localStorage.setItem('solitude_listas', JSON.stringify(AppState.listas.personalizadas));
      if (AppState.supabase && AppState.usuario.logado && ehUuid(listaId)) {
        await AppState.supabase.from('user_lists').delete().eq('id', listaId);
      }
      renderizarListas();
      mostrarToast('Lista excluída.', 'info');
    }
  );
}

function garantirModalListaObras() {
  let modal = document.getElementById('listaObrasModal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'listaObrasModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Obras da lista');
  modal.innerHTML = '<div class="modal-content modal-large"><div class="modal-header"><h3>Lista</h3><button type="button" class="close-btn" onclick="toggleModal(\'listaObrasModal\')" aria-label="Fechar modal"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="modal-body"></div></div>';
  document.body.appendChild(modal);
  return modal;
}

function verLista(listaId) {
  const lista = AppState.listas.personalizadas.find(l => String(l.id) === String(listaId));
  if (!lista) return;
  const obras = (lista.work_ids || []).map(encontrarObraPorId).filter(Boolean);
  if (!obras.length) {
    mostrarToast('Esta lista está vazia.', 'info');
    return;
  }
  const modal = garantirModalListaObras();
  modal.querySelector('.modal-header h3').textContent = lista.name;
  modal.querySelector('.modal-body').innerHTML = '<div class="manga-grid">' + obras.map(obra => `
      <div class="lista-obra-wrap">
        ${criarCardObra(obra)}
        <button type="button" class="btn-icon lista-obra-remover" onclick="removerObraDaLista('${escaparHtml(obra.id)}','${escaparHtml(lista.id)}')" aria-label="Remover ${escaparHtml(obra.titulo)} da lista" title="Remover da lista"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </div>`).join('') + '</div>';
  toggleModal('listaObrasModal', true);
}

async function adicionarObraALista(obraId, listaId) {
  const lista = AppState.listas.personalizadas.find(l => String(l.id) === String(listaId));
  if (!lista) return;
  lista.work_ids = lista.work_ids || [];
  if (lista.work_ids.includes(String(obraId))) {
    mostrarToast('Esta obra já está na lista.', 'info');
    return;
  }
  lista.work_ids.push(String(obraId));
  await salvarListas();
  mostrarToast('Obra adicionada à lista "' + lista.name + '".', 'sucesso');
}

async function removerObraDaLista(obraId, listaId) {
  const lista = AppState.listas.personalizadas.find(l => String(l.id) === String(listaId));
  if (!lista) return;
  lista.work_ids = (lista.work_ids || []).filter(id => id !== String(obraId));
  await salvarListas();
  mostrarToast('Obra removida da lista.', 'info');
  renderizarListas();
  const modal = document.getElementById('listaObrasModal');
  if (modal && modal.classList.contains('active')) verLista(listaId);
}

function abrirAdicionarLista() {
  const obraId = AppState.leitor.obraAtualId;
  if (!obraId) {
    mostrarToast('Nenhuma obra selecionada.', 'alerta');
    return;
  }
  if (!AppState.usuario.logado) {
    mostrarToast('Faça login para salvar obras em listas.', 'alerta');
    fazerLogin();
    return;
  }
  const modal = garantirModalListaObras();
  modal.querySelector('.modal-header h3').textContent = 'Adicionar à lista';
  const listas = AppState.listas.personalizadas;
  const opcoes = listas.length
    ? listas.map(l => `
      <button type="button" class="btn-secondary lista-escolha" onclick="escolherListaParaObra('${escaparHtml(String(l.id))}')">
        <i class="fa-solid fa-list" aria-hidden="true"></i>
        <span class="lista-escolha-nome">${escaparHtml(l.name)}</span>
        <span class="lista-contagem">${(l.work_ids || []).length}</span>
      </button>`).join('')
    : '<p class="login-prompt">Você ainda não tem listas. Crie a primeira abaixo.</p>';
  modal.querySelector('.modal-body').innerHTML =
    '<div class="listas-escolha">' + opcoes + '</div>' +
    '<button type="button" class="btn-primary full-width" style="margin-top:14px;" onclick="criarListaParaObra()"><i class="fa-solid fa-plus" aria-hidden="true"></i> Nova lista</button>';
  toggleModal('listaObrasModal', true);
}

async function escolherListaParaObra(listaId) {
  await adicionarObraALista(AppState.leitor.obraAtualId, listaId);
  toggleModal('listaObrasModal');
  renderizarListas();
}

async function criarListaParaObra() {
  const nome = (prompt('Nome da nova lista:') || '').trim();
  if (!nome) return;
  if (nome.length > 50) {
    mostrarToast('Nome muito longo. Máximo 50 caracteres.', 'alerta');
    return;
  }
  const nova = {
    id: 'local_' + Date.now(),
    name: nome,
    work_ids: [String(AppState.leitor.obraAtualId)],
    created_at: new Date().toISOString(),
    user_id: AppState.usuario.id
  };
  AppState.listas.personalizadas.push(nova);
  await salvarListas();
  renderizarListas();
  toggleModal('listaObrasModal');
  mostrarToast('Obra adicionada à lista "' + nome + '".', 'sucesso');
}

const PRECOS_PLANOS = Object.freeze({ 'VIP Mensal': 14.9, 'VIP Trimestral': 39.9, 'VIP Anual': 149.9 });

function renderizarAbasPerfil() {
  document.querySelectorAll('.profile-tab-content').forEach(t => t.classList.remove('active'));
  const aba = AppState.perfil.abaAtiva;
  const alvo = document.getElementById('profile' + aba.charAt(0).toUpperCase() + aba.slice(1));
  if (alvo) alvo.classList.add('active');

  if (aba === 'historico') carregarHistoricoUsuario();
  else if (aba === 'favoritos') carregarFavoritosUsuario();
  else if (aba === 'listas') carregarListasDoUsuario().then(renderizarListas);
}

function switchTabProfile(aba, element) {
  AppState.perfil.abaAtiva = aba;
  document.querySelectorAll('.profile-tabs .tab-btn').forEach(btn => {
    const ativo = btn === element;
    btn.classList.toggle('active', ativo);
    btn.setAttribute('aria-selected', ativo ? 'true' : 'false');
  });
  renderizarAbasPerfil();
  if (aba === 'conta') carregarLogSeguranca();
}

function abrirModalPix(plano) {
  if (!plano || !CONFIG.PLANOS_DURACAO[plano]) {
    mostrarToast('Plano inválido. Selecione um plano válido.', 'erro');
    return;
  }
  const valor = formatarMoeda(PRECOS_PLANOS[plano]);
  AppState.pix = { planoAtual: { plano, valor }, solicitacaoAtual: null, timerInterval: null, expirado: false };
  pararTimerPix();

  const detalhe = document.getElementById('pixDetalhePlano');
  if (detalhe) detalhe.textContent = plano + ' — ' + valor;
  document.getElementById('pixPassoDados').style.display = 'block';
  document.getElementById('pixPassoPagamento').style.display = 'none';
  document.getElementById('pixMsgExpirado').style.display = 'none';
  document.getElementById('btnConfirmarPix').disabled = false;

  const timer = document.getElementById('pixTimer');
  timer.textContent = '04:30';
  timer.classList.remove('timer-perigo', 'timer-expirado');

  const email = document.getElementById('pixEmail');
  const nome = document.getElementById('pixNome');
  email.value = AppState.usuario.email || '';
  nome.value = AppState.usuario.logado && !AppState.usuario.nome.includes('@') ? AppState.usuario.nome : '';

  toggleModal('pixModal', true);
}

function fecharPixModal() {
  pararTimerPix();
  toggleModal('pixModal', false);
}

async function gerarCobrancaPix(e) {
  e.preventDefault();
  const nome = document.getElementById('pixNome').value.trim();
  const email = document.getElementById('pixEmail').value.trim();
  const { plano, valor } = AppState.pix.planoAtual;

  if (nome.length < 2 || nome.length > 100) {
    mostrarToast('Informe seu nome completo (até 100 caracteres).', 'alerta');
    return;
  }
  if (!validarEmail(email)) {
    mostrarToast('Informe um e-mail válido: o VIP será ativado neste endereço.', 'alerta');
    return;
  }
  if (!AppState.supabase) {
    mostrarToast('Sistema offline. Tente novamente em instantes.', 'erro');
    return;
  }

  const expiraEm = new Date(Date.now() + CONFIG.TEMPO_PIX_SEGUNDOS * 1000).toISOString();
  // O valor, o dono e o status da cobrança são definidos pelo banco
  // (trigger enforce_payment_request_insert). O navegador nunca decide o preço.
  const { data, error } = await AppState.supabase.from('payment_requests').insert([{
    nome, email, plano, metodo: 'pix', status: 'pendente', expires_at: expiraEm
  }]).select().single();

  if (error || !data) {
    console.warn('[SolitudeScan] Erro ao registrar solicitação:', error);
    const detalhe = String((error && error.message) || '');
    let msg = 'Não foi possível gerar a cobrança. Tente novamente.';
    if (/muitas solicitacoes/i.test(detalhe)) {
      msg = 'Você já gerou várias cobranças em pouco tempo. Aguarde alguns minutos e tente de novo.';
    } else if (/plano invalido/i.test(detalhe)) {
      msg = 'Este plano não está disponível no momento. Recarregue a página e escolha novamente.';
    } else if (/e-mail invalido/i.test(detalhe)) {
      msg = 'Informe um e-mail válido para receber a ativação do VIP.';
    }
    mostrarToast(msg, 'erro', 7000);
    return;
  }

  const valorCobrado = Number(data.valor);
  const planoFinal = data.plano || plano;
  const expiraFinal = data.expires_at || expiraEm;
  const emailFinal = data.email || email;
  if (Number.isFinite(valorCobrado) && Math.abs(valorCobrado - valor) > 0.001) {
    console.info('[SolitudeScan] Preço confirmado pelo servidor:', valorCobrado);
  }
  AppState.pix.solicitacaoAtual = {
    id: data.id, nome, email: emailFinal, expiraEm: expiraFinal, plano: planoFinal, valor: valorCobrado
  };
  const detalhePlano = document.getElementById('pixDetalhePlano');
  if (detalhePlano) detalhePlano.textContent = planoFinal + ' — ' + formatarMoeda(valorCobrado);
  document.getElementById('pixPassoDados').style.display = 'none';
  document.getElementById('pixPassoPagamento').style.display = 'block';
  iniciarTimerPix();
  mostrarToast('Cobrança gerada! Você tem 4 minutos e 30 segundos para concluir o Pix.', 'info', 5000);
}

function iniciarTimerPix() {
  const el = document.getElementById('pixTimer');
  pararTimerPix();
  AppState.pix.timerInterval = setInterval(() => {
    const sol = AppState.pix.solicitacaoAtual;
    if (!sol) return pararTimerPix();
    const restante = Math.floor((new Date(sol.expiraEm) - Date.now()) / 1000);

    if (restante <= 0) {
      pararTimerPix();
      AppState.pix.expirado = true;
      el.textContent = '00:00';
      el.classList.add('timer-expirado');
      document.getElementById('btnConfirmarPix').disabled = true;
      document.getElementById('pixMsgExpirado').style.display = 'block';
      mostrarToast('Tempo esgotado! A solicitação foi cancelada.', 'erro', 6000);
      if (AppState.supabase && sol.id) {
        AppState.supabase.from('payment_requests').update({ status: 'expirado' }).eq('id', sol.id).then(() => {});
      }
      return;
    }
    el.textContent = String(Math.floor(restante / 60)).padStart(2, '0') + ':' + String(restante % 60).padStart(2, '0');
    if (restante <= 60) el.classList.add('timer-perigo');
  }, 1000);
}

function pararTimerPix() {
  if (AppState.pix.timerInterval) {
    clearInterval(AppState.pix.timerInterval);
    AppState.pix.timerInterval = null;
  }
}

function copiarChavePix() {
  const fallback = () => {
    const input = document.createElement('input');
    input.value = CONFIG.CHAVE_PIX;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    input.remove();
    mostrarToast('Chave Pix: ' + CONFIG.CHAVE_PIX, 'info', 6000);
  };
  if (navigator.clipboard) {
    navigator.clipboard.writeText(CONFIG.CHAVE_PIX)
      .then(() => mostrarToast('Chave Pix copiada! Cole no aplicativo do seu banco.', 'sucesso'))
      .catch(fallback);
  } else {
    fallback();
  }
}

async function concluirPagamentoPix() {
  const sol = AppState.pix.solicitacaoAtual;
  if (AppState.pix.expirado) {
    mostrarToast('Esta cobrança expirou. Feche e gere uma nova solicitação.', 'erro');
    return;
  }
  if (!sol || !AppState.supabase) {
    mostrarToast('Nenhuma cobrança ativa.', 'erro');
    return;
  }
  pararTimerPix();
  const { error } = await AppState.supabase.from('payment_requests')
    .update({ status: 'aguardando_confirmacao', confirmed_at: new Date().toISOString() })
    .eq('id', sol.id);
  if (error) {
    mostrarToast('Falha ao informar o pagamento. Tente novamente.', 'erro');
    return;
  }
  toggleModal('pixModal', false);
  mostrarToast('Pagamento informado! A administração vai conferir o Pix e ativar o VIP no seu e-mail.', 'sucesso', 8000);
}

function abrirPainelAdmin() {
  if (!ehEquipe()) {
    mostrarToast('Acesso negado. Apenas administradores e equipe editorial.', 'erro');
    return;
  }
  toggleModal('adminModal', true);
  carregarDadosAdmin();
}

async function carregarDadosAdmin() {
  if (!AppState.supabase || !AppState.usuario.isAdmin) return;
  try {
    const contar = (tabela, filtro) => {
      let q = AppState.supabase.from(tabela).select('id', { count: 'exact', head: true });
      return filtro ? q.eq(filtro[0], filtro[1]) : q;
    };
    const [obras, usuarios, pagamentos, denuncias] = await Promise.all([
      contar('works'), contar('profiles'), contar('payment_requests', ['status', 'aguardando_confirmacao']), contar('reports', ['status', 'pending'])
    ]);
    const stats = { adminStatObras: obras.count, adminStatUsuarios: usuarios.count, adminStatPagamentos: pagamentos.count, adminStatDenuncias: denuncias.count };
    Object.entries(stats).forEach(([id, valor]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = valor || 0;
    });
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar dados admin:', err);
  }
}

function trocarAbaAdmin(aba) {
  document.querySelectorAll('.admin-tab-content, .admin-tab-btn').forEach(el => el.classList.remove('active'));
  const alvo = document.getElementById('adminTab' + aba.charAt(0).toUpperCase() + aba.slice(1));
  if (alvo) alvo.classList.add('active');
  const btn = document.querySelector('.admin-tab-btn[data-tab="' + aba + '"]');
  if (btn) btn.classList.add('active');
  const cargas = { obras: carregarObrasAdmin, usuarios: carregarUsuariosAdmin, pagamentos: carregarPagamentosAdmin, denuncias: carregarDenunciasAdmin, equipes: carregarEquipesAdmin, referencias: carregarReferenciasAdmin };
  if (cargas[aba]) cargas[aba]();
}

async function carregarEquipesAdmin() {
  const container = document.getElementById('adminEquipesLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  estadoAdmin(container, 'loading', 'Carregando equipes...');
  try {
    const { data: equipes, error } = await AppState.supabase
      .from('teams')
      .select('id, nome, descricao, owner_id, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!equipes || !equipes.length) return estadoAdmin(container, 'empty', 'Nenhuma equipe criada ainda.');
    const ids = equipes.map(equipe => equipe.id);
    const { data: membros } = await AppState.supabase
      .from('team_members')
      .select('team_id, user_id, cargo')
      .in('team_id', ids);
    const contagem = {};
    (membros || []).forEach(membro => {
      contagem[membro.team_id] = (contagem[membro.team_id] || 0) + 1;
    });
    container.innerHTML = equipes.map(equipe => {
      const id = escaparHtml(equipe.id);
      return itemAdmin({
        id: equipe.id,
        titulo: escaparHtml(equipe.nome),
        linha: escaparHtml(equipe.descricao || 'Sem descrição'),
        meta: (contagem[equipe.id] || 0) + ' membro(s)',
        acoes: botaoAdmin('', `vincularEquipeObra('${id}')`, 'fa-link', 'Vincular a obra')
      });
    }).join('');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar equipes:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar equipes.');
  }
}

async function criarEquipeAdmin(event) {
  event.preventDefault();
  if (!AppState.supabase || !AppState.usuario.isAdmin) return;
  const nome = String((document.getElementById('equipeNome') || {}).value || '').trim();
  const descricao = String((document.getElementById('equipeDescricao') || {}).value || '').trim();
  if (nome.length < 2) {
    mostrarToast('Informe um nome de equipe com pelo menos 2 caracteres.', 'alerta');
    return;
  }
  try {
    const { error } = await AppState.supabase.from('teams').insert({
      nome: nome,
      descricao: descricao || null,
      owner_id: AppState.usuario.id
    });
    if (error) throw error;
    const form = document.getElementById('equipeForm');
    if (form) form.reset();
    mostrarToast('Equipe criada com sucesso.', 'sucesso');
    carregarEquipesAdmin();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao criar equipe:', err);
    mostrarToast('Não foi possível criar a equipe. Verifique sua permissão.', 'erro');
  }
}

async function vincularEquipeObra(teamId) {
  if (!AppState.usuario.isAdmin || !AppState.supabase) return;
  const obras = Array.isArray(AppState.modais.listaObras) ? AppState.modais.listaObras : [];
  if (!obras.length) {
    mostrarToast('Cadastre uma obra antes de vincular a equipe.', 'alerta');
    return;
  }
  const opcoes = obras.map((obra, indice) => (indice + 1) + '. ' + obra.title).join('\n');
  const escolha = window.prompt('Número da obra para vincular a esta equipe:\n' + opcoes);
  const indice = Number(escolha) - 1;
  if (!Number.isInteger(indice) || !obras[indice]) return;
  try {
    const { error } = await AppState.supabase.from('work_team').upsert({
      work_id: obras[indice].id,
      team_id: teamId,
      definido_por: AppState.usuario.id
    }, { onConflict: 'work_id' });
    if (error) throw error;
    mostrarToast('Equipe vinculada à obra "' + obras[indice].title + '".', 'sucesso');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao vincular equipe:', err);
    mostrarToast('Não foi possível vincular a equipe à obra.', 'erro');
  }
}

/* --------------------------------------------------------------------------
   SITES DE REFERÊNCIA — memória do produto no painel
   Aceita apenas http(s); o painel lembra nome, link, categoria e observações.
   -------------------------------------------------------------------------- */
function normalizarUrlReferencia(valor) {
  const bruto = String(valor ?? '').trim();
  if (!bruto) return '';
  try {
    const url = new URL(bruto);
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
  } catch (e) {
    return '';
  }
}

async function carregarReferenciasAdmin() {
  const container = document.getElementById('adminReferenciasLista');
  if (!container || !AppState.supabase || !ehEquipe()) return;
  estadoAdmin(container, 'loading', 'Carregando referências...');
  try {
    const { data, error } = await AppState.supabase
      .from('reference_sites')
      .select('id, nome, url, categoria, notas, ordem, created_at')
      .order('ordem', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!data || !data.length) {
      return estadoAdmin(container, 'empty', 'Nenhum site de referência salvo ainda.');
    }
    container.innerHTML = data.map(ref => {
      const id = escaparHtml(ref.id);
      const url = normalizarUrlReferencia(ref.url);
      const link = url
        ? '<a href="' + escaparHtml(url) + '" target="_blank" rel="noopener noreferrer nofollow">' + escaparHtml(url) + '</a>'
        : escaparHtml(String(ref.url || ''));
      const notas = ref.notas ? ' — ' + escaparHtml(ref.notas) : '';
      const acoes = ehAdmTotal()
        ? botaoAdmin('danger', "removerReferenciaAdmin('" + id + "')", 'fa-trash', 'Remover referência')
        : '';
      return itemAdmin({
        id: ref.id,
        titulo: escaparHtml(ref.nome),
        linha: link + notas,
        meta: escaparHtml(ref.categoria || 'layout'),
        acoes: acoes
      });
    }).join('');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar referências:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar as referências.');
  }
}

async function salvarReferenciaAdmin(event) {
  event.preventDefault();
  if (!AppState.supabase || !ehEquipe()) {
    mostrarToast('Apenas administradores e equipe editorial podem salvar referências.', 'erro');
    return;
  }
  const nome = String((document.getElementById('referenciaNome') || {}).value || '').trim();
  const url = normalizarUrlReferencia((document.getElementById('referenciaUrl') || {}).value);
  const categoria = String((document.getElementById('referenciaCategoria') || {}).value || 'layout');
  const notas = String((document.getElementById('referenciaNotas') || {}).value || '').trim();
  if (nome.length < 2) {
    mostrarToast('Informe o nome do site com pelo menos 2 caracteres.', 'alerta');
    return;
  }
  if (!url) {
    mostrarToast('Informe um endereço válido começando com https://', 'alerta');
    return;
  }
  try {
    const { error } = await AppState.supabase.from('reference_sites').insert({
      nome: nome,
      url: url,
      categoria: categoria,
      notas: notas || null,
      criado_por: AppState.usuario.id
    });
    if (error) throw error;
    const form = document.getElementById('referenciaForm');
    if (form) form.reset();
    mostrarToast('Referência "' + nome + '" salva.', 'sucesso');
    carregarReferenciasAdmin();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao salvar referência:', err);
    mostrarToast('Não foi possível salvar. Verifique sua permissão ou se o link já existe.', 'erro');
  }
}

async function removerReferenciaAdmin(id) {
  if (!AppState.supabase || !ehAdmTotal()) {
    mostrarToast('Apenas o ADM TOTAL pode remover referências.', 'erro');
    return;
  }
  if (!window.confirm('Remover esta referência da memória do painel?')) return;
  try {
    const { error } = await AppState.supabase.from('reference_sites').delete().eq('id', id);
    if (error) throw error;
    mostrarToast('Referência removida.', 'sucesso');
    carregarReferenciasAdmin();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao remover referência:', err);
    mostrarToast('Não foi possível remover a referência.', 'erro');
  }
}

function itemAdmin({ id, imagem, titulo, linha, meta, acoes }) {
  return `
    <div class="admin-item" data-id="${escaparHtml(id)}">
      ${imagem || ''}
      <div class="admin-item-info">
        <h4>${titulo}</h4>
        <p>${linha}</p>
        <span class="admin-item-meta">${meta}</span>
      </div>
      <div class="admin-item-actions">${acoes}</div>
    </div>`;
}

function botaoAdmin(classe, acao, icone, rotulo) {
  return `<button type="button" class="btn-icon ${classe}" onclick="${acao}" aria-label="${rotulo}" title="${rotulo}"><i class="fa-solid ${icone}" aria-hidden="true"></i></button>`;
}

function estadoAdmin(container, tipo, texto) {
  container.innerHTML = tipo === 'loading'
    ? '<div class="loading-state"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ' + texto + '</div>'
    : '<div class="' + tipo + '-state"><p>' + texto + '</p></div>';
}

async function carregarObrasAdmin() {
  const container = document.getElementById('adminObrasLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  estadoAdmin(container, 'loading', 'Carregando obras...');
  try {
    const { data, error } = await AppState.supabase.from('works').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    AppState.modais.listaObras = data || [];
    if (!data || !data.length) return estadoAdmin(container, 'empty', 'Nenhuma obra cadastrada.');

    container.innerHTML = data.map(obra => {
      const id = escaparHtml(obra.id);
      return itemAdmin({
        id: obra.id,
        imagem: `<img src="${sanitizarUrlImagem(obra.cover_url, PLACEHOLDERS.CAPA_PLACEHOLDER)}" alt="${escaparHtml(obra.title)}" class="admin-item-cover">`,
        titulo: escaparHtml(obra.title),
        linha: escaparHtml(obra.author || 'Autor desconhecido') + ' • ' + escaparHtml(obra.status || 'Em Lançamento'),
        meta: (obra.views || 0) + ' visualizações • ' + (obra.rating_avg || 0) + ' estrelas',
        acoes: botaoAdmin('', `carregarCapitulosAdmin('${id}')`, 'fa-list', 'Capítulos') +
               botaoAdmin('', `abrirFormularioObra('${id}')`, 'fa-pen', 'Editar') +
               botaoAdmin('danger', `confirmarExclusaoObra('${id}')`, 'fa-trash', 'Excluir')
      });
    }).join('');
    AppState.admin.obrasCarregadas = true;
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar obras admin:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar obras.');
  }
}

function abrirFormularioObra(obraId = null) {
  if (!AppState.usuario.isAdmin) return;
  AppState.admin.editandoObraId = obraId;
  const form = document.getElementById('adminObraForm');
  if (form) form.reset();
  const titulo = document.getElementById('adminObraFormTitulo');
  if (titulo) titulo.textContent = obraId ? 'Editar Obra' : 'Nova Obra';

  const obra = obraId ? AppState.modais.listaObras.find(o => String(o.id) === String(obraId)) : null;
  if (obra) {
    const campos = {
      admObraTitulo: obra.title, admObraAutor: obra.author, admObraArtista: obra.artist,
      admObraSinopse: obra.synopsis, admObraStatus: obra.status || 'Em Lançamento', admObraTipo: obra.type || 'Manhwa'
    };
    Object.entries(campos).forEach(([id, valor]) => {
      const el = document.getElementById(id);
      if (el) el.value = valor || '';
    });
    const marcas = { admObraExclusivo: obra.is_vip, admObraAdulto: obra.is_adult, admObraDestaque: obra.is_featured };
    Object.entries(marcas).forEach(([id, valor]) => {
      const el = document.getElementById(id);
      if (el) el.checked = !!valor;
    });
  }
  toggleModal('adminObraFormModal', true);
}

async function salvarObraAdmin(e) {
  e.preventDefault();
  if (!AppState.usuario.isAdmin || !AppState.supabase) return;
  const valor = id => (document.getElementById(id) || {}).value || '';
  const marcado = id => !!(document.getElementById(id) || {}).checked;

  const dados = {
    title: valor('admObraTitulo').trim(),
    author: valor('admObraAutor').trim(),
    artist: valor('admObraArtista').trim(),
    synopsis: valor('admObraSinopse').trim(),
    status: valor('admObraStatus'),
    type: valor('admObraTipo'),
    is_vip: marcado('admObraExclusivo'),
    is_adult: marcado('admObraAdulto'),
    is_featured: marcado('admObraDestaque')
  };

  if (dados.title.length < 2 || dados.title.length > 200) {
    mostrarToast('Título obrigatório (de 2 a 200 caracteres).', 'alerta');
    return;
  }

  const editando = AppState.admin.editandoObraId;
  if (!editando) {
    dados.slug = dados.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now();
    dados.cover_url = PLACEHOLDERS.CAPA_PLACEHOLDER;
  }

  const capa = document.getElementById('admObraCapa');
  if (capa && capa.files.length) {
    const arquivo = capa.files[0];
    if (arquivo.size > 5 * 1024 * 1024) {
      mostrarToast('Capa muito grande. Máximo 5MB.', 'alerta');
      return;
    }
    const path = 'covers/' + Date.now() + '_' + arquivo.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const { error } = await AppState.supabase.storage.from('covers').upload(path, arquivo, { upsert: true });
    if (error) {
      mostrarToast('Falha ao enviar a capa.', 'erro');
      return;
    }
    dados.cover_url = AppState.supabase.storage.from('covers').getPublicUrl(path).data.publicUrl;
  }

  try {
    const consulta = editando
      ? AppState.supabase.from('works').update(dados).eq('id', editando)
      : AppState.supabase.from('works').insert([dados]);
    const { error } = await consulta;
    if (error) throw error;
    mostrarToast(editando ? 'Obra atualizada com sucesso!' : 'Obra criada com sucesso!', 'sucesso');
    toggleModal('adminObraFormModal', false);
    carregarObrasAdmin();
    carregarObras();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao salvar obra:', err);
    mostrarToast('Falha ao salvar obra: ' + (err.message || 'erro desconhecido'), 'erro');
  }
}

function confirmarExclusaoObra(obraId) {
  abrirConfirmacao(
    'Excluir Obra',
    'Tem certeza? Todos os capítulos e páginas desta obra também serão excluídos. Esta ação é irreversível.',
    () => excluirObraAdmin(obraId)
  );
}

async function excluirObraAdmin(obraId) {
  if (!AppState.usuario.isAdmin || !AppState.supabase) return;
  try {
    const { data: caps } = await AppState.supabase.from('chapters').select('id').eq('work_id', obraId);
    const ids = (caps || []).map(c => c.id);
    if (ids.length) await AppState.supabase.from('pages').delete().in('chapter_id', ids);
    await AppState.supabase.from('chapters').delete().eq('work_id', obraId);
    const { error } = await AppState.supabase.from('works').delete().eq('id', obraId);
    if (error) throw error;
    mostrarToast('Obra excluída com sucesso.', 'sucesso');
    carregarObrasAdmin();
    carregarObras();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao excluir obra:', err);
    mostrarToast('Falha ao excluir obra.', 'erro');
  }
}

async function carregarCapitulosAdmin(obraId) {
  const container = document.getElementById('adminCapitulosLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  AppState.admin.obraAtualAdmin = obraId;
  estadoAdmin(container, 'loading', 'Carregando capítulos...');
  try {
    const { data, error } = await AppState.supabase.from('chapters').select('*').eq('work_id', obraId).order('chapter_number', { ascending: true });
    if (error) throw error;
    const obra = escaparHtml(obraId);
    const novo = `<button type="button" class="btn-primary" onclick="abrirFormularioCapitulo('${obra}')">Adicionar Capítulo</button>`;
    if (!data || !data.length) {
      container.innerHTML = '<div class="empty-state"><p>Nenhum capítulo cadastrado.</p>' + novo + '</div>';
      return;
    }
    container.innerHTML = novo + data.map(cap => {
      const id = escaparHtml(cap.id);
      return itemAdmin({
        id: cap.id,
        titulo: escaparHtml(cap.title || 'Capítulo ' + cap.chapter_number),
        linha: 'Número: ' + escaparHtml(cap.chapter_number) + ' • ' + dataRelativa(cap.created_at),
        meta: (cap.is_vip ? 'VIP' : 'Gratuito') + ' • ' + (cap.is_published ? 'Publicado' : 'Rascunho'),
        acoes: botaoAdmin('', `gerenciarPaginasCapitulo('${id}', '${obra}')`, 'fa-images', 'Páginas') +
               botaoAdmin('', `abrirFormularioCapitulo('${obra}', '${id}')`, 'fa-pen', 'Editar') +
               botaoAdmin('danger', `confirmarExclusaoCapitulo('${id}', '${obra}')`, 'fa-trash', 'Excluir')
      });
    }).join('');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar capítulos admin:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar capítulos.');
  }
}

async function abrirFormularioCapitulo(obraId, capituloId = null) {
  if (!AppState.usuario.isAdmin) return;
  AppState.admin.editandoCapituloId = capituloId;
  AppState.admin.obraAtualAdmin = obraId;
  const form = document.getElementById('adminCapituloForm');
  if (form) form.reset();
  const titulo = document.getElementById('adminCapituloFormTitulo');
  if (titulo) titulo.textContent = capituloId ? 'Editar Capítulo' : 'Novo Capítulo';

  if (capituloId) {
    const { data } = await AppState.supabase.from('chapters').select('*').eq('id', capituloId).single();
    if (data) {
      document.getElementById('admCapTitulo').value = data.title || '';
      document.getElementById('admCapNumero').value = data.chapter_number || '';
      const vip = document.getElementById('admCapVip');
      if (vip) vip.checked = !!data.is_vip;
    }
  }
  toggleModal('adminCapituloFormModal', true);
}

async function salvarCapituloAdmin(e) {
  e.preventDefault();
  if (!AppState.usuario.isAdmin || !AppState.supabase) return;
  const vip = document.getElementById('admCapVip');
  const dados = {
    work_id: AppState.admin.obraAtualAdmin,
    title: document.getElementById('admCapTitulo').value.trim(),
    chapter_number: parseFloat(document.getElementById('admCapNumero').value) || 1,
    is_vip: !!(vip && vip.checked),
    is_published: true
  };
  if (dados.title.length < 2) {
    mostrarToast('Título obrigatório.', 'alerta');
    return;
  }
  const editando = AppState.admin.editandoCapituloId;
  try {
    const consulta = editando
      ? AppState.supabase.from('chapters').update(dados).eq('id', editando)
      : AppState.supabase.from('chapters').insert([dados]);
    const { error } = await consulta;
    if (error) throw error;
    mostrarToast(editando ? 'Capítulo atualizado!' : 'Capítulo criado!', 'sucesso');
    toggleModal('adminCapituloFormModal', false);
    carregarCapitulosAdmin(AppState.admin.obraAtualAdmin);
  } catch (err) {
    console.error('[SolitudeScan] Erro ao salvar capítulo:', err);
    mostrarToast('Falha ao salvar capítulo.', 'erro');
  }
}

function confirmarExclusaoCapitulo(capituloId, obraId) {
  abrirConfirmacao('Excluir Capítulo', 'Tem certeza? Todas as páginas deste capítulo serão excluídas.', async () => {
    if (!AppState.usuario.isAdmin) return;
    try {
      await AppState.supabase.from('pages').delete().eq('chapter_id', capituloId);
      const { error } = await AppState.supabase.from('chapters').delete().eq('id', capituloId);
      if (error) throw error;
      mostrarToast('Capítulo excluído.', 'sucesso');
      carregarCapitulosAdmin(obraId);
    } catch (err) {
      console.error('[SolitudeScan] Erro ao excluir capítulo:', err);
      mostrarToast('Falha ao excluir capítulo.', 'erro');
    }
  });
}

function gerenciarPaginasCapitulo(capituloId, obraId) {
  AppState.admin.capituloAtualAdmin = capituloId;
  AppState.admin.obraAtualAdmin = obraId;
  toggleModal('adminPaginasModal', true);
  carregarPaginasAdmin(capituloId);
}

async function carregarPaginasAdmin(capituloId) {
  const container = document.getElementById('adminPaginasLista');
  if (!container || !AppState.supabase) return;
  estadoAdmin(container, 'loading', 'Carregando páginas...');
  try {
    const { data, error } = await AppState.supabase.from('pages').select('*').eq('chapter_id', capituloId).order('page_number', { ascending: true });
    if (error) throw error;
    if (!data || !data.length) {
      container.innerHTML = '<div class="empty-state"><p>Nenhuma página neste capítulo.</p><p class="empty-hint">Use o upload para adicionar imagens ou PDFs.</p></div>';
      return;
    }
    const comUrl = await Promise.all(data.map(async p => ({ ...p, url: await criarUrlAssinadaPagina(p.image_url) })));
    container.innerHTML = comUrl.map(p => `
      <div class="admin-page-item" data-id="${escaparHtml(p.id)}">
        <img src="${p.url || PLACEHOLDERS.PAGINA_PLACEHOLDER}" alt="Página ${p.page_number}" class="admin-page-img" loading="lazy">
        <span class="page-number">#${p.page_number}</span>
        ${botaoAdmin('danger', `excluirPaginaAdmin('${escaparHtml(p.id)}', '${escaparHtml(capituloId)}')`, 'fa-trash', 'Excluir página')}
      </div>`).join('');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar páginas:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar páginas.');
  }
}

function ehArquivoPDF(file) {
  return !!file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
}

async function processarUploadAdmin() {
  if (!AppState.usuario.isAdmin) return mostrarToast('Acesso negado.', 'erro');
  const input = document.getElementById('admPaginasArquivo');
  if (!input || !input.files.length) return mostrarToast('Selecione arquivos para upload.', 'alerta');
  if (!AppState.admin.capituloAtualAdmin) return mostrarToast('Selecione um capítulo primeiro.', 'alerta');

  const arquivos = Array.from(input.files);
  const grandes = arquivos.filter(f => f.size > CONFIG.MAX_UPLOAD_SIZE);
  if (grandes.length) return mostrarToast('Arquivos acima de 50MB: ' + grandes.map(f => f.name).join(', '), 'erro', 6000);

  const tipos = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
  const invalidos = arquivos.filter(f => !tipos.includes(f.type) && !/\.(jpe?g|png|webp|gif|pdf)$/i.test(f.name));
  if (invalidos.length) return mostrarToast('Formatos inválidos: ' + invalidos.map(f => f.name).join(', '), 'erro', 6000);

  let todas = arquivos.filter(f => !ehArquivoPDF(f));
  for (const pdf of arquivos.filter(ehArquivoPDF)) {
    try {
      mostrarToast('Processando ' + pdf.name + '...', 'info', 2000);
      todas = todas.concat(await processarPDFParaImagens(pdf));
    } catch (err) {
      console.error('[SolitudeScan] Erro no PDF:', err);
      mostrarToast('Falha ao processar ' + pdf.name + ': ' + err.message, 'erro', 6000);
    }
  }
  if (!todas.length) return mostrarToast('Nenhum arquivo válido para upload.', 'alerta');

  await uploadPaginasSupabase(todas, AppState.admin.capituloAtualAdmin);
  input.value = '';
}

async function carregarPDFjs() {
  if (window.pdfjsLib) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload = () => {
      if (!window.pdfjsLib) return reject(new Error('Falha ao carregar PDF.js'));
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      resolve();
    };
    s.onerror = () => reject(new Error('Falha ao carregar PDF.js'));
    document.head.appendChild(s);
  });
}

async function processarPDFParaImagens(file, qualidade = 0.82, escala = 2) {
  await carregarPDFjs();
  if (file.size > 100 * 1024 * 1024) throw new Error('PDF muito grande (máx. 100MB)');
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  if (pdf.numPages > 200) throw new Error('PDF com muitas páginas (máx. 200)');

  const imagens = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    mostrarToast('Convertendo página ' + i + ' de ' + pdf.numPages + '...', 'info', 1000);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: escala });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    let blob = await new Promise(res => canvas.toBlob(res, 'image/webp', qualidade));
    if (!blob) blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    const ext = blob.type.includes('webp') ? '.webp' : '.png';
    imagens.push(new File([blob], 'pagina_' + String(i).padStart(3, '0') + ext, { type: blob.type }));
  }
  return imagens;
}

async function uploadPaginasSupabase(arquivos, capituloId) {
  if (!AppState.supabase || !AppState.usuario.isAdmin) {
    mostrarToast('Acesso negado ou offline.', 'erro');
    return [];
  }
  let numero = 1;
  try {
    const { data } = await AppState.supabase.from('pages').select('page_number').eq('chapter_id', capituloId).order('page_number', { ascending: false }).limit(1);
    if (data && data.length) numero = data[0].page_number + 1;
  } catch (err) {}

  const enviados = [];
  for (const file of arquivos) {
    try {
      const nome = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
      const path = capituloId + '/' + String(numero).padStart(3, '0') + '_' + Date.now() + '_' + nome;
      const { error } = await AppState.supabase.storage.from('chapters').upload(path, file, { upsert: true });
      if (error) throw error;
      const { error: erroPagina } = await AppState.supabase.from('pages').insert({ chapter_id: capituloId, image_url: path, page_number: numero });
      if (erroPagina) throw erroPagina;
      enviados.push(path);
      numero++;
    } catch (err) {
      console.error('[SolitudeScan] Erro no upload:', err);
    }
  }
  if (enviados.length) {
    mostrarToast(enviados.length + ' de ' + arquivos.length + ' páginas enviadas.', enviados.length === arquivos.length ? 'sucesso' : 'alerta');
    carregarPaginasAdmin(capituloId);
  } else {
    mostrarToast('Nenhuma página foi enviada.', 'erro');
  }
  return enviados;
}

function excluirPaginaAdmin(paginaId, capituloId) {
  if (!AppState.usuario.isAdmin) return;
  abrirConfirmacao('Excluir Página', 'Tem certeza que deseja excluir esta página?', async () => {
    try {
      const { error } = await AppState.supabase.from('pages').delete().eq('id', paginaId);
      if (error) throw error;
      mostrarToast('Página excluída.', 'sucesso');
      carregarPaginasAdmin(capituloId);
    } catch (err) {
      console.error('[SolitudeScan] Erro ao excluir página:', err);
      mostrarToast('Falha ao excluir página.', 'erro');
    }
  });
}

async function carregarUsuariosAdmin() {
  const container = document.getElementById('adminUsuariosLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  estadoAdmin(container, 'loading', 'Carregando usuários...');
  try {
    const { data, error } = await AppState.supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    AppState.modais.listaUsuarios = data || [];
    if (!data || !data.length) return estadoAdmin(container, 'empty', 'Nenhum usuário cadastrado.');

    container.innerHTML = data.map(user => {
      const id = escaparHtml(user.id);
      const nome = escaparHtml(user.display_name || user.username || 'Sem nome');
      const selos = (user.is_admin ? '<span class="badge-admin">Admin</span>' : '') +
        (user.is_vip ? '<span class="badge-vip">VIP</span>' : '') +
        (!user.is_admin && !user.is_vip ? '<span class="badge-free">Gratuito</span>' : '');
      return itemAdmin({
        id: user.id,
        imagem: `<img src="${sanitizarUrlImagem(user.avatar_url, PLACEHOLDERS.AVATAR_SVG)}" alt="${nome}" class="admin-user-avatar">`,
        titulo: nome,
        linha: escaparHtml(user.email || ''),
        meta: selos,
        acoes: botaoAdmin('', `toggleAdminUsuario('${id}', ${!user.is_admin})`, 'fa-shield-halved', user.is_admin ? 'Remover admin' : 'Tornar admin') +
               botaoAdmin('', `toggleVipUsuario('${id}', ${!user.is_vip})`, 'fa-crown', user.is_vip ? 'Remover VIP' : 'Tornar VIP')
      });
    }).join('');
    AppState.admin.usuariosCarregados = true;
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar usuários:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar usuários.');
  }
}

function toggleAdminUsuario(userId, novoEstado) {
  if (!AppState.usuario.isAdmin) return;
  if (userId === AppState.usuario.id && !novoEstado) {
    mostrarToast('Você não pode remover seus próprios privilégios de admin.', 'alerta');
    return;
  }
  abrirConfirmacao(
    novoEstado ? 'Conceder Admin' : 'Remover Admin',
    novoEstado ? 'Este usuário terá acesso total ao painel administrativo. Confirmar?' : 'Este usuário perderá o acesso ao painel administrativo. Confirmar?',
    async () => {
      try {
        const { error } = await AppState.supabase.from('profiles').update({ is_admin: novoEstado }).eq('id', userId);
        if (error) throw error;
        mostrarToast(novoEstado ? 'Usuário tornado admin.' : 'Privilégios de admin removidos.', 'sucesso');
        carregarUsuariosAdmin();
      } catch (err) {
        console.error('[SolitudeScan] Erro ao alterar admin:', err);
        mostrarToast('Falha ao atualizar usuário.', 'erro');
      }
    }
  );
}

async function toggleVipUsuario(userId, novoEstado) {
  if (!AppState.usuario.isAdmin) return;
  const dados = novoEstado
    ? { is_vip: true, vip_plan: 'VIP Admin Grant', vip_expires_at: new Date(Date.now() + 365 * 86400000).toISOString() }
    : { is_vip: false, vip_plan: null, vip_expires_at: null };
  try {
    const { error } = await AppState.supabase.from('profiles').update(dados).eq('id', userId);
    if (error) throw error;
    mostrarToast(novoEstado ? 'Usuário tornado VIP (1 ano).' : 'VIP removido.', 'sucesso');
    carregarUsuariosAdmin();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao alterar VIP:', err);
    mostrarToast('Falha ao atualizar usuário.', 'erro');
  }
}

async function carregarPagamentosAdmin() {
  const container = document.getElementById('adminPagamentosLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  estadoAdmin(container, 'loading', 'Carregando pagamentos...');
  try {
    const { data, error } = await AppState.supabase.from('payment_requests').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    AppState.modais.listaPagamentos = data || [];
    if (!data || !data.length) return estadoAdmin(container, 'empty', 'Nenhum pagamento registrado.');

    const rotulos = { pendente: 'Pendente', aguardando_confirmacao: 'Aguardando Confirmação', aprovado: 'Aprovado', rejeitado: 'Rejeitado', expirado: 'Expirado' };
    container.innerHTML = data.map(pag => {
      const id = escaparHtml(pag.id);
      const aberto = pag.status === 'pendente' || pag.status === 'aguardando_confirmacao';
      return itemAdmin({
        id: pag.id,
        titulo: escaparHtml(pag.nome || 'Sem nome') + ' — ' + escaparHtml(pag.plano),
        linha: escaparHtml(pag.email) + ' • ' + formatarMoeda(pag.valor || 0),
        meta: `<span class="status-badge status-${escaparHtml(pag.status)}">${escaparHtml(rotulos[pag.status] || pag.status)}</span> • ${dataRelativa(pag.created_at)}`,
        acoes: aberto
          ? botaoAdmin('success', `aprovarPagamento('${id}')`, 'fa-check', 'Aprovar') + botaoAdmin('danger', `rejeitarPagamento('${id}')`, 'fa-xmark', 'Rejeitar')
          : ''
      });
    }).join('');
    AppState.admin.pagamentosCarregados = true;
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar pagamentos:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar pagamentos.');
  }
}

function aprovarPagamento(pagamentoId) {
  if (!AppState.usuario.isAdmin) return;
  abrirConfirmacao(
    'Aprovar Pagamento',
    'Confirme que o Pix foi recebido no banco. O VIP será ativado para o e-mail informado.',
    async () => {
      const pag = AppState.modais.listaPagamentos.find(p => String(p.id) === String(pagamentoId));
      if (!pag) return mostrarToast('Pagamento não encontrado.', 'erro');
      try {
        const dias = CONFIG.PLANOS_DURACAO[pag.plano] || 30;
        const expiraEm = new Date(Date.now() + dias * 86400000).toISOString();
        let consulta = AppState.supabase
          .from('profiles')
          .update({ is_vip: true, vip_plan: pag.plano, vip_expires_at: expiraEm })
          .select('id');
        consulta = pag.user_id ? consulta.eq('id', pag.user_id) : consulta.eq('email', pag.email);
        const { data: perfis, error: erroPerfil } = await consulta;
        if (erroPerfil) throw erroPerfil;
        // Sem isso, a aprovação "passava" mesmo sem nenhum perfil atualizado.
        if (!perfis || !perfis.length) {
          throw new Error('Nenhum perfil encontrado para ' + pag.email + '. Peça para o leitor criar a conta antes de aprovar o Pix.');
        }

        const { error } = await AppState.supabase.from('payment_requests')
          .update({ status: 'aprovado', approved_at: new Date().toISOString() }).eq('id', pagamentoId);
        if (error) throw error;

        if (pag.user_id) {
          await AppState.supabase.from('notifications').insert({
            user_id: pag.user_id, type: 'payment', title: 'Pagamento aprovado',
            message: 'Seu pagamento foi aprovado! ' + pag.plano + ' ativado até ' + new Date(expiraEm).toLocaleDateString('pt-BR') + '.',
            is_read: false
          });
        }
        mostrarToast('Pagamento aprovado! VIP ativado para ' + pag.email, 'sucesso');
        carregarPagamentosAdmin();
        carregarDadosAdmin();
      } catch (err) {
        console.error('[SolitudeScan] Erro ao aprovar pagamento:', err);
        mostrarToast('Falha ao aprovar pagamento.', 'erro');
      }
    }
  );
}

function rejeitarPagamento(pagamentoId) {
  if (!AppState.usuario.isAdmin) return;
  abrirConfirmacao('Rejeitar Pagamento', 'Tem certeza que deseja rejeitar este pagamento? O usuário será notificado.', async () => {
    const pag = AppState.modais.listaPagamentos.find(p => String(p.id) === String(pagamentoId));
    try {
      const { error } = await AppState.supabase.from('payment_requests')
        .update({ status: 'rejeitado', rejected_at: new Date().toISOString() }).eq('id', pagamentoId);
      if (error) throw error;
      if (pag && pag.user_id) {
        await AppState.supabase.from('notifications').insert({
          user_id: pag.user_id, type: 'payment', title: 'Pagamento rejeitado',
          message: 'Seu pagamento foi rejeitado. Entre em contato com o suporte para mais informações.', is_read: false
        });
      }
      mostrarToast('Pagamento rejeitado.', 'info');
      carregarPagamentosAdmin();
      carregarDadosAdmin();
    } catch (err) {
      console.error('[SolitudeScan] Erro ao rejeitar pagamento:', err);
      mostrarToast('Falha ao rejeitar pagamento.', 'erro');
    }
  });
}

async function carregarDenunciasAdmin() {
  const container = document.getElementById('adminDenunciasLista');
  if (!container || !AppState.supabase || !AppState.usuario.isAdmin) return;
  estadoAdmin(container, 'loading', 'Carregando denúncias...');
  try {
    const { data, error } = await AppState.supabase.from('reports').select('*, reporter:reporter_id (display_name, email)').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    if (!data || !data.length) return estadoAdmin(container, 'empty', 'Nenhuma denúncia registrada.');

    container.innerHTML = data.map(rep => {
      const id = escaparHtml(rep.id);
      const autor = rep.reporter || {};
      const pendente = rep.status === 'pending';
      return itemAdmin({
        id: rep.id,
        titulo: 'Denúncia: ' + escaparHtml(rep.target_type || 'desconhecido'),
        linha: 'Reportado por: ' + escaparHtml(autor.display_name || autor.email || 'Anônimo'),
        meta: `<span class="status-badge status-${escaparHtml(rep.status)}">${escaparHtml(rep.status)}</span> • ${dataRelativa(rep.created_at)}`,
        acoes: botaoAdmin('', `verDenuncia('${id}')`, 'fa-eye', 'Ver') +
          (pendente ? botaoAdmin('success', `resolverDenuncia('${id}', 'resolved')`, 'fa-check', 'Resolver') + botaoAdmin('danger', `resolverDenuncia('${id}', 'dismissed')`, 'fa-xmark', 'Descartar') : '')
      });
    }).join('');
  } catch (err) {
    console.error('[SolitudeScan] Erro ao carregar denúncias:', err);
    estadoAdmin(container, 'error', 'Falha ao carregar denúncias.');
  }
}

async function verDenuncia(denunciaId) {
  if (!AppState.usuario.isAdmin) return;
  try {
    const { data: rep, error } = await AppState.supabase.from('reports').select('*').eq('id', denunciaId).single();
    if (error) throw error;
    let conteudo = '';
    if (rep.target_type === 'comment') {
      const { data: com } = await AppState.supabase.from('comments').select('content').eq('id', rep.target_id).maybeSingle();
      conteudo = com ? com.content : 'Comentário não encontrado (pode ter sido removido).';
    }
    const texto = 'Tipo: ' + rep.target_type + ' | Status: ' + rep.status + ' | Data: ' + formatarDataCompleta(rep.created_at) +
      (conteudo ? ' | Conteúdo: ' + conteudo : '');
    const titulo = document.getElementById('infoModalTitle');
    const corpo = document.getElementById('infoModalTexto');
    if (titulo) titulo.textContent = 'Detalhes da Denúncia';
    if (corpo) corpo.textContent = texto;
    toggleModal('infoModal', true);
  } catch (err) {
    console.error('[SolitudeScan] Erro ao ver denúncia:', err);
    mostrarToast('Falha ao carregar a denúncia.', 'erro');
  }
}

async function resolverDenuncia(denunciaId, status) {
  if (!AppState.usuario.isAdmin) return;
  try {
    const { error } = await AppState.supabase.from('reports')
      .update({ status, resolved_at: new Date().toISOString(), resolved_by: AppState.usuario.id }).eq('id', denunciaId);
    if (error) throw error;
    mostrarToast('Denúncia ' + (status === 'resolved' ? 'resolvida' : 'descartada') + '.', 'sucesso');
    carregarDenunciasAdmin();
    carregarDadosAdmin();
  } catch (err) {
    console.error('[SolitudeScan] Erro ao resolver denúncia:', err);
    mostrarToast('Falha ao atualizar denúncia.', 'erro');
  }
}

function registrarServiceWorker() {
  if (!('serviceWorker' in navigator) || window.location.protocol !== 'https:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(reg => setInterval(() => reg.update(), 3600000))
      .catch(e => console.warn('[SolitudeScan] SW não registrado:', e));
  });
}

function inicializarPWAInstall() {
  const btn = () => document.getElementById('btnInstalarApp');
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    AppState.pwa.deferredInstallPrompt = e;
    if (btn()) btn().style.display = 'block';
  });
  window.addEventListener('appinstalled', () => {
    AppState.pwa.deferredInstallPrompt = null;
    if (btn()) btn().style.display = 'none';
    mostrarToast('App instalado com sucesso!', 'sucesso');
  });
}

async function instalarApp() {
  const prompt = AppState.pwa.deferredInstallPrompt;
  if (!prompt) {
    mostrarToast('Use o menu do navegador e escolha "Adicionar à tela inicial".', 'info', 6000);
    return;
  }
  prompt.prompt();
  const escolha = await prompt.userChoice;
  AppState.pwa.deferredInstallPrompt = null;
  const btn = document.getElementById('btnInstalarApp');
  if (btn) btn.style.display = 'none';
  if (escolha.outcome === 'accepted') mostrarToast('App instalado! Acesse pela tela inicial.', 'sucesso');
}

function aplicarAcessibilidade() {
  if (!document.getElementById('estiloMovimentoReduzido')) {
    const style = document.createElement('style');
    style.id = 'estiloMovimentoReduzido';
    style.textContent = '@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation-duration:.01ms !important;animation-iteration-count:1 !important;transition-duration:.01ms !important;scroll-behavior:auto !important;}}';
    document.head.appendChild(style);
  }

  document.addEventListener('keydown', e => {
    const alvo = document.activeElement;
    if ((e.key === 'Enter' || e.key === ' ') && alvo && alvo.matches && alvo.matches('.manga-card, .ranking-item, [role="button"]')) {
      e.preventDefault();
      alvo.click();
      return;
    }
    if (e.key === 'Tab') {
      const modal = document.querySelector('.modal.active:not(#readerModal)');
      if (!modal) return;
      const itens = [...modal.querySelectorAll('button:not([disabled]), [href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.offsetParent !== null);
      if (!itens.length) return;
      const primeiro = itens[0];
      const ultimo = itens[itens.length - 1];
      if (!modal.contains(alvo)) {
        e.preventDefault();
        primeiro.focus();
      } else if (e.shiftKey && alvo === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && alvo === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
      return;
    }
    if (e.key === 'Escape' && AppState.ui.modalAtual && AppState.ui.modalAtual !== 'readerModal') {
      if (AppState.ui.modalAtual === 'pixModal') fecharPixModal();
      else toggleModal(AppState.ui.modalAtual, false);
    }
  });
}

function definirMeta(nome, conteudo, propriedade = false) {
  const seletor = propriedade ? `meta[property="${nome}"]` : `meta[name="${nome}"]`;
  let meta = document.querySelector(seletor);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(propriedade ? 'property' : 'name', nome);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', conteudo);
}

function atualizarMetaTagsDinamicas(obra) {
  if (!obra) return;
  const url = urlDaObra(obra);
  const descricao = (obra.sinopse || '').substring(0, 160);
  const capa = sanitizarUrlImagem(obra.capa, '', false);
  document.title = obra.titulo + ' | SolitudeScan';
  definirMeta('description', descricao);
  definirMeta('og:title', obra.titulo, true);
  definirMeta('og:description', descricao, true);
  definirMeta('og:url', url, true);
  definirMeta('og:type', 'book', true);
  definirMeta('twitter:title', obra.titulo);
  definirMeta('twitter:description', descricao);
  if (/^https?:/.test(capa)) {
    definirMeta('og:image', capa, true);
    definirMeta('twitter:image', capa);
  }
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', url);
}

function restaurarMetaTagsPadrao() {
  const titulo = 'SolitudeScan | Leia Manhwas, Mangás e Manhuás Online';
  const descricao = 'Leia manhwas, mangás e manhuás online com experiência de leitura profissional, rápida e segura. Atualizações diárias e catálogo exclusivo.';
  document.title = titulo;
  definirMeta('description', descricao);
  definirMeta('og:title', titulo, true);
  definirMeta('og:description', descricao, true);
  definirMeta('og:url', 'https://solitudescan.com/', true);
  definirMeta('og:image', 'https://solitudescan.com/icon.png', true);
  definirMeta('twitter:image', 'https://solitudescan.com/icon.png');
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', 'https://solitudescan.com/');
}

function observarFechamentoDetalhes() {
  const modal = document.getElementById('detalhesModal');
  if (!modal) return;
  new MutationObserver(() => {
    if (!modal.classList.contains('active') && !document.getElementById('readerModal').classList.contains('active')) {
      restaurarMetaTagsPadrao();
    }
  }).observe(modal, { attributes: true, attributeFilter: ['class'] });
}

function processarLinksProfundos() {
  const obraId = new URLSearchParams(window.location.search).get('obra');
  if (obraId && encontrarObraPorId(obraId)) abrirDetalhesObra(obraId);
}

async function rodarTestesSolitude() {
  const resultados = [];
  const teste = (nome, ok, detalhe = '') => resultados.push({ nome, ok: !!ok, detalhe });

  ['mangaContainer', 'toastContainer', 'heroTrack', 'tendenciasContainer', 'rankingContainer', 'continueLendoContainer',
    'readerCascataContainer', 'detalhesModal', 'readerModal', 'loginModal', 'registerModal', 'pixModal', 'adminModal',
    'searchInput', 'listaCapitulosContainer', 'btnFavoritar', 'admPaginasArquivo', 'cookieBanner', 'skipLink',
    'tipoChips', 'demografiaChips', 'statusFiltro', 'ordemFiltro', 'adultoFiltro', 'themeToggleBtn', 'loggedOutView', 'loggedInView',
    'adminObraFormModal', 'adminCapituloFormModal', 'adminPaginasModal'
  ].forEach(id => teste('Elemento #' + id, document.getElementById(id)));

  ['carregarObras', 'abrirDetalhesObra', 'abrirLeitor', 'fecharLeitor', 'alternarFavorito', 'executarLoginCustom',
    'executarCadastro', 'abrirPainelAdmin', 'avaliarObra', 'adicionarComentario', 'abrirModalPix', 'gerarCobrancaPix',
    'processarUploadAdmin', 'aprovarPagamento', 'salvarObraAdmin', 'salvarCapituloAdmin', 'switchTab'
  ].forEach(fn => teste('Função ' + fn + '()', typeof window[fn] === 'function'));

  try {
    localStorage.setItem('solitude_teste', '1');
    teste('localStorage', localStorage.getItem('solitude_teste') === '1');
    localStorage.removeItem('solitude_teste');
  } catch (e) {
    teste('localStorage', false, e.message);
  }

  if (AppState.supabase) {
    for (const tabela of ['works', 'profiles']) {
      const { error } = await AppState.supabase.from(tabela).select('id', { head: true, count: 'exact' });
      teste('Tabela ' + tabela, !error, error ? error.message : '');
    }
  } else {
    teste('Conexão Supabase', false, 'Cliente não inicializado');
  }

  teste('CSP presente', document.querySelector('meta[http-equiv="Content-Security-Policy"]'));
  teste('Skip link presente', document.getElementById('skipLink'));

  const falhas = resultados.filter(r => !r.ok);
  console.group('SolitudeScan — Testes (' + (resultados.length - falhas.length) + '/' + resultados.length + ')');
  resultados.forEach(r => (r.ok ? console.log('[PASSA] ' + r.nome) : console.warn('[FALHA] ' + r.nome + (r.detalhe ? ' — ' + r.detalhe : ''))));
  console.groupEnd();

  mostrarToast(falhas.length ? falhas.length + ' teste(s) falharam. Veja o console.' : 'Todos os testes passaram.', falhas.length ? 'alerta' : 'sucesso', 6000);
  return resultados;
}

function fecharDropdowns(e) {
  // Cliques no proprio sino e no painel de notificacoes nao podem fechar o
  // dropdown: antes o handler global rodava depois do onclick do botao e
  // fechava o painel no mesmo clique (o sino nunca abria).
  if (e.target.closest('.dropdown') || e.target.closest('#btnNotificacoes') || e.target.closest('#notifBadge')) return;
  document.querySelectorAll('.dropdown.active').forEach(d => d.classList.remove('active'));
  AppState.notificacoes.dropdownAberto = false;
}

document.addEventListener('DOMContentLoaded', () => {
  ativarFallbackImagens();
  ativarProtecaoClickjacking();
  ativarProtecoesLeitor();
  ativarSincronizacaoSessao();

  aplicarTemaAutomatico();
  inicializarBotaoTema();
  mostrarBannerCookies();

  AppState.usuario.foto = localStorage.getItem('solitude_foto') || AppState.usuario.foto;
  AppState.usuario.nome = localStorage.getItem('solitude_nome') || AppState.usuario.nome;
  AppState.usuario.telefone = localStorage.getItem('solitude_tel') || AppState.usuario.telefone;

  inicializarBusca();
  iniciarGestosLeitor();
  iniciarAtalhosTecladoLeitor();
  injetarEstiloAutoImersivo();
  inicializarPWAInstall();
  registrarServiceWorker();
  aplicarAcessibilidade();
  ativarSwipeHero();
  observarFechamentoDetalhes();

  atualizarPerfilTela();
  atualizarVisibilidadeAdmin();
  renderizarHome();

  window.addEventListener('popstate', processarLinksProfundos);
  document.addEventListener('click', fecharDropdowns);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarVipAtivo(); });

  const btnAdmin = document.getElementById('btnAdminNav');
  if (btnAdmin) btnAdmin.addEventListener('click', abrirPainelAdmin);
  // O sino usa onclick no proprio botao; nao adicionar listener no badge
  // interno, senao o clique alternava o dropdown duas vezes (abria e fechava).

  setInterval(verificarVipAtivo, 3600000);
  setInterval(limparPlaceholdersMortos, 10000);

  const sessao = AppState.supabase ? verificarSessaoSupabase() : Promise.resolve();
  Promise.all([sessao, carregarObras()]).then(() => {
    carregarListasDoUsuario();
    renderizarHome();
    processarLinksProfundos();
    if (new URLSearchParams(window.location.search).get('testes') === '1' && AppState.usuario.isAdmin) rodarTestesSolitude();
  });
});
