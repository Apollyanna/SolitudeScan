// Varredura de botões do site em duas fases:
//  1) todo <button> visível na página inicial;
//  2) todo botão dentro de modais/painéis abertos por um gatilho.
// Falha se algum clique quebrar o JavaScript (uncaught / ReferenceError / TypeError).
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

  const abrir = async () => {
    await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pagina.waitForTimeout(220);
  };

  // Fase 1 — botões visíveis na página inicial.
  await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await pagina.waitForTimeout(600);
  const total = await pagina.locator('button').count();
  const alvos = [];
  for (let i = 0; i < total; i++) {
    const botao = pagina.locator('button').nth(i);
    if (!(await botao.isVisible().catch(() => false))) continue;
    alvos.push({ indice: i, rotulo: await rotuloDe(botao, i) });
  }

  const falhas = [];
  for (const alvo of alvos) {
    erros.length = 0;
    await abrir();
    try {
      await pagina.locator('button').nth(alvo.indice).click({ timeout: 2500 });
      await pagina.waitForTimeout(160);
    } catch (e) {
      falhas.push({ ...alvo, motivo: 'clique falhou: ' + String(e.message).split('\n')[0].slice(0, 120) });
      continue;
    }
    if (erros.length) falhas.push({ ...alvo, motivo: erros[0].slice(0, 160) });
  }

  // Fase 2 — botões dentro de modais/painéis abertos por gatilhos.
  const gatilhos = [];
  for (let i = 0; i < total; i++) {
    const botao = pagina.locator('button').nth(i);
    const onclick = (await botao.getAttribute('onclick').catch(() => null)) || '';
    if (!/abrir/i.test(onclick)) continue;
    if (!(await botao.isVisible().catch(() => false))) continue;
    gatilhos.push({ indice: i, rotulo: await rotuloDe(botao, i), onclick: onclick.slice(0, 40) });
  }

  const internos = [];
  for (const gatilho of gatilhos) {
    await abrir();
    await pagina.locator('button').nth(gatilho.indice).click({ timeout: 2500 }).catch(() => {});
    await pagina.waitForTimeout(260);
    const dentro = await pagina.locator('button').count();
    for (let j = 0; j < dentro; j++) {
      const botao = pagina.locator('button').nth(j);
      if (!(await botao.isVisible().catch(() => false))) continue;
      const caixa = await botao.boundingBox().catch(() => null);
      // Só o que aparece depois do gatilho (camada superior) interessa aqui.
      if (!caixa) continue;
      const sobreposto = await botao.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!topo && (el === topo || el.contains(topo));
      }).catch(() => false);
      if (!sobreposto) continue;
      internos.push({ gatilho: gatilho.rotulo, indice: j, rotulo: await rotuloDe(botao, j) });
    }
  }

  const vistos = new Set();
  for (const alvo of internos) {
    const chave = `${alvo.gatilho}|${alvo.rotulo}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    erros.length = 0;
    await abrir();
    try {
      await pagina.locator('button').nth(gatilhos.find(g => g.rotulo === alvo.gatilho).indice).click({ timeout: 2500 });
      await pagina.waitForTimeout(240);
      await pagina.locator('button').nth(alvo.indice).click({ timeout: 2500 });
      await pagina.waitForTimeout(180);
    } catch (e) {
      falhas.push({ ...alvo, motivo: 'clique falhou: ' + String(e.message).split('\n')[0].slice(0, 120) });
      continue;
    }
    if (erros.length) falhas.push({ ...alvo, motivo: erros[0].slice(0, 160) });
  }

  await navegador.close();
  navegador = null;
  console.log(JSON.stringify({ fase1: alvos.length, fase2: vistos.size, falhas }, null, 2));
  if (falhas.length) process.exitCode = 1;
} finally {
  if (navegador) await navegador.close().catch(() => {});
  servidor.kill('SIGTERM');
}
