// Render selected frames to PNG for checking: node tools/preview.js "120,300,450" [sub] [outdir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { start } from './server.js';
const frames = (process.argv[2] || '0').split(',').map(Number);
const sub = +(process.argv[3] || 1);
const outdir = process.argv[4] || '/tmp/prev';
fs.mkdirSync(outdir, { recursive: true });
const srv = await start(0); const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 0,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
const logs = [];
let err = false;
page.on('console', (m) => { const t = m.text(); if (!t.includes('GL Driver') && !t.includes('GPU stall') && !t.includes('404')) logs.push(t); });
page.on('pageerror', (e) => { logs.push('PAGEERROR ' + e.message); err = true; });
await page.setViewport({ width: 1920, height: 1080 });
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}/src/index.html`, { waitUntil: 'load', timeout: 0 });
while (!err) { const ok = await page.evaluate(() => !!(window.BOLIDE && window.BOLIDE.ready)); if (ok) break; await new Promise((r) => setTimeout(r, 300)); }
if (err) { console.log(logs.join('\n')); process.exit(1); }
console.log(`ready in ${Date.now() - t0} ms`);
for (const fi of frames) {
  const r = await page.evaluate(async (fi, sub) => {
    const t0 = performance.now();
    const info = await window.BOLIDE.renderFrame(fi, { sub });
    const gl = document.querySelector('canvas').getContext('webgl2'); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const ms = performance.now() - t0;
    return { ms, info, png: document.querySelector('canvas').toDataURL('image/png') };
  }, fi, sub);
  const out = `${outdir}/f${String(fi).padStart(4, '0')}.png`;
  fs.writeFileSync(out, Buffer.from(r.png.split(',')[1], 'base64'));
  console.log(`frame ${fi} (${r.info.shot}, story ${r.info.s.toFixed(2)}) ${r.ms.toFixed(0)} ms -> ${out}`);
}
if (logs.length) console.log(logs.slice(0, 20).join('\n'));
await browser.close(); srv.close();
