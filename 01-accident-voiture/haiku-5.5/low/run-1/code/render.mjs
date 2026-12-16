// Usage: node render.mjs <index.html> <outDir> [comma-separated frame list]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , htmlArg, outArg, framesArg] = process.argv;
const html = resolve(htmlArg), out = resolve(outArg);
mkdirSync(out, { recursive: true });
const frames = framesArg ? framesArg.split(',').map(Number) : Array.from({ length: 900 }, (_, i) => i);
const PORT = 9333;
const profile = `/tmp/cprof-${process.pid}`;
const chrome = spawn('/usr/bin/google-chrome', [
  '--headless=new', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1920,1080', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url, tries = 150) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await sleep(200);
  }
  throw new Error('chrome not reachable');
}

try {
  const list = await getJSON(`http://127.0.0.1:${PORT}/json/list`);
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let nextId = 1;
  const pend = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const p = pend.get(m.id);
    if (!p) return;
    pend.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = nextId++;
    pend.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file://' + html });
  for (let i = 0; ; i++) {
    const r = await send('Runtime.evaluate', { expression: 'window.READY===true', returnByValue: true });
    if (r.result.value === true) break;
    if (i > 600) throw new Error('scene not ready');
    await sleep(250);
  }
  const t0 = Date.now();
  for (const f of frames) {
    const r = await send('Runtime.evaluate', { expression: `renderFrame(${f})`, returnByValue: true });
    if (r.exceptionDetails) throw new Error('render error: ' + JSON.stringify(r.exceptionDetails).slice(0, 800));
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(`${out}/frame_${String(f).padStart(4, '0')}.png`, Buffer.from(shot.data, 'base64'));
    if (f % 50 === 0) console.log('frame', f, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  console.log('done', frames.length, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  ws.close();
} finally {
  chrome.kill('SIGTERM');
}
