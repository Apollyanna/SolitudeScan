// Varredura de botões do site em duas fases:
//  1) todo <button> visível na página inicial (com rolagem até o elemento);
//  2) todo botão dentro de modais/painéis abertos por um gatilho.
// Falha apenas se o clique quebrar o JavaScript (uncaught / ReferenceError / TypeError).
// Cliques bloqueados por camada fixa são reportados como "avisos" (cobertura), não falhas.
// Uso: node tests/botoes_sweep.mjs
import pw from '/opt/appjet/browser/node_modules/playwright/index.js';
const { chromium } = pw;
import { spawn } from 'node:child_process';

const PORTA = process.env.PORTA_TESTE || '3123';
const BASE = `http://127.0.0.1:${PORTA}`;
const servidor = spawn('python3', ['serve.py'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: PORTA },
  stdio: 'ignore',
});

async function esperarServidor() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE + '/');
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('servidor local não respondeu');
}

const erroDeHandler = (msg) =>
  /Uncaught|is not defined|is not a function|Cannot read|SyntaxError|not a constructor/i.test(msg);

let navegador;
try {
  await esperarServidor();
  navegador = await chromium.launch();
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
  const pagina = await contexto.newPage();
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(String((e && e.message) || e)));
  pagina.on('console', (m) => {
    if (m.type() === 'error' && erroDeHandler(m.text())) erros.push(m.text());
  });

  const rotuloDe = async (botao, indice) => {
    const texto = (
      (await botao.getAttribute('aria-label').catch(() => null)) ||
      (await botao.innerText().catch(() => '')) ||
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    return texto || `button#${indice}`;
  };

  const abrir = async () => {
    await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pagina.waitForTimeout(240);
  };

  // Clica com rolagem; devolve um aviso quando algo cobre o botão.
  const clicar = async (botao) => {
    await botao.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    await pagina.waitForTimeout(140);
    try {
      await botao.click({ timeout: 2000 });
      return null;
    } catch {
      const cobertura = await botao
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!topo || el === topo || el.contains(topo) || topo.contains(el)) return null;
          const nome = typeof topo.className === 'string' ? topo.className : topo.tagName;
          return (nome || topo.tagName).split(' ')[0].slice(0, 32);
        })
        .catch(() => null);
      if (cobertura) return `coberto por .${cobertura}`;
      await botao.click({ force: true, timeout: 1500 }).catch(() => {});
      return 'clique forçado';
    }
  };

  await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await pagina.waitForTimeout(700);
  const total = await pagina.locator('button').count();
  const alvos = [];
  for (let i = 0; i < total; i++) {
    const botao = pagina.locator('button').nth(i);
    if (!(await botao.isVisible().catch(() => false))) continue;
    alvos.push({ indice: i, rotulo: await rotuloDe(botao, i) });
  }

  const falhas = [];
  const avisos = [];

  // Fase 1 — página inicial.
  for (const alvo of alvos) {
    erros.length = 0;
    await abrir();
    const aviso = await clicar(pagina.locator('button').nth(alvo.indice));
    await pagina.waitForTimeout(170);
    if (aviso) avisos.push({ fase: 1, ...alvo, aviso });
    if (erros.length) falhas.push({ fase: 1, ...alvo, motivo: erros[0].slice(0, 160) });
  }

  // Fase 2 — botões dentro de camadas (modais, painéis, gavetas).
  const gatilhos = [];
  for (let i = 0; i < total; i++) {
    const botao = pagina.locator('button').nth(i);
    const onclick = (await botao.getAttribute('onclick').catch(() => null)) || '';
    if (!/abrir|fazerLogin|Painel|Notificac|Carrinho|Config/i.test(onclick)) continue;
    if (!(await botao.isVisible().catch(() => false))) continue;
    gatilhos.push({ indice: i, rotulo: await rotuloDe(botao, i) });
  }

  const dentroDeCamada = async (botao) =>
    botao
      .evaluate((el) => {
        const camada = el.closest(
          '[id*="Modal"],[class*="modal"],[id*="modal"],[class*="drawer"],[id*="Panel"],[class*="panel"]'
        );
        if (!camada) return false;
        const estilo = getComputedStyle(camada);
        if (estilo.display === 'none' || estilo.visibility === 'hidden') return false;
        const r = camada.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .catch(() => false);

  const internos = [];
  for (const gatilho of gatilhos) {
    await abrir();
    await clicar(pagina.locator('button').nth(gatilho.indice));
    await pagina.waitForTimeout(280);
    const dentro = await pagina.locator('button').count();
    for (let j = 0; j < dentro; j++) {
      const botao = pagina.locator('button').nth(j);
      if (j === gatilho.indice) continue;
      if (!(await botao.isVisible().catch(() => false))) continue;
      if (!(await dentroDeCamada(botao))) continue;
      internos.push({ gatilhoIndice: gatilho.indice, gatilho: gatilho.rotulo, indice: j, rotulo: await rotuloDe(botao, j) });
    }
  }

  const vistos = new Set();
  for (const alvo of internos) {
    const chave = `${alvo.gatilho}|${alvo.rotulo}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    erros.length = 0;
    await abrir();
    await clicar(pagina.locator('button').nth(alvo.gatilhoIndice));
    await pagina.waitForTimeout(260);
    const aviso = await clicar(pagina.locator('button').nth(alvo.indice));
    await pagina.waitForTimeout(190);
    if (aviso) avisos.push({ fase: 2, gatilho: alvo.gatilho, rotulo: alvo.rotulo, aviso });
    if (erros.length) falhas.push({ fase: 2, gatilho: alvo.gatilho, rotulo: alvo.rotulo, motivo: erros[0].slice(0, 160) });
  }

  // Fase 3 — painel administrativo: a aba "Referências" (memória de sites).
  // O painel exige login, então abrimos a camada e a aba diretamente pelas
  // funções do próprio app para validar a ligação da UI.
  const painel = { aberto: false, abaVisivel: false, formulario: false, falhas: [] };
  erros.length = 0;
  await abrir();
  await pagina.evaluate(() => {
    if (typeof abrirPainelAdmin === 'function') abrirPainelAdmin();
    const modal = document.getElementById('adminModal');
    if (modal) {
      modal.classList.add('active');
      modal.style.display = 'flex';
      modal.removeAttribute('hidden');
      modal.setAttribute('aria-hidden', 'false');
    }
  });
  await pagina.waitForTimeout(260);
  painel.aberto = await pagina.locator('#adminModal').isVisible().catch(() => false);
  await pagina.evaluate(() => {
    if (typeof trocarAbaAdmin === 'function') trocarAbaAdmin('referencias');
  });
  await pagina.waitForTimeout(260);
  painel.abaVisivel = await pagina.locator('#adminTabReferencias').isVisible().catch(() => false);
  painel.formulario = await pagina.locator('#referenciaForm').isVisible().catch(() => false);

  // Enviar o formulário vazio deve apenas validar, nunca quebrar o JS.
  const botaoSalvar = pagina.locator('#referenciaForm button[type="submit"]').first();
  if (await botaoSalvar.count()) {
    await botaoSalvar.click({ timeout: 2000 }).catch(() => {});
    await pagina.waitForTimeout(260);
  }
  if (erros.length) painel.falhas.push(erros[0].slice(0, 160));
  if (!painel.abaVisivel) painel.falhas.push('aba Referências não ficou visível');
  if (!painel.formulario) painel.falhas.push('formulário de referência não ficou visível');

  await navegador.close();
  navegador = null;
  console.log(JSON.stringify({ fase1: alvos.length, fase2: vistos.size, fase3: painel, falhas, avisos }, null, 2));
  if (falhas.length || painel.falhas.length) process.exitCode = 1;
} finally {
  if (navegador) await navegador.close().catch(() => {});
  servidor.kill('SIGTERM');
}
