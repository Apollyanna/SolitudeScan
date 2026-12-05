// Varredura de botões do site: todo <button> visível precisa reagir ao clique
// sem quebrar o JavaScript (uncaught / ReferenceError / TypeError).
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

const pareceErroDeHandler = (msg) =>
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
    if (m.type() === 'error' && pareceErroDeHandler(m.text())) erros.push(m.text());
  });

  await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await pagina.waitForTimeout(600);

  const total = await pagina.locator('button').count();
  const alvos = [];
  for (let i = 0; i < total; i++) {
    const botao = pagina.locator('button').nth(i);
    const visivel = await botao.isVisible().catch(() => false);
    if (!visivel) continue;
    const rotulo = (
      (await botao.getAttribute('aria-label').catch(() => null)) ||
      (await botao.innerText().catch(() => '')) ||
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    alvos.push({ indice: i, rotulo: rotulo || `button#${i}` });
  }

  const falhas = [];
  for (const alvo of alvos) {
    erros.length = 0;
    await pagina.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pagina.waitForTimeout(220);
    const botao = pagina.locator('button').nth(alvo.indice);
    try {
      await botao.click({ timeout: 2500 });
      await pagina.waitForTimeout(160);
    } catch (e) {
      falhas.push({ ...alvo, motivo: 'clique falhou: ' + String(e.message).split('\n')[0].slice(0, 120) });
      continue;
    }
    if (erros.length) falhas.push({ ...alvo, motivo: erros[0].slice(0, 160) });
  }

  console.log(JSON.stringify({ botoes_testados: alvos.length, falhas }, null, 2));
  if (falhas.length) process.exitCode = 1;
} finally {
  if (navegador) await navegador.close().catch(() => {});
  servidor.kill('SIGTERM');
}
