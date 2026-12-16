// Capture image par image dans Chrome headless (WebGL logiciel), puis ffmpeg assemble la vidéo.
// usage : node render.mjs --out frames [--from 0 --to 899] [--frames 10,200,400] [--w 1920] [--sub N] [--jpg]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes('--' + k);
const W = +arg('w', 1920), out = arg('out', 'frames'), sub = +arg('sub', 0), jpg = has('jpg');
fs.mkdirSync(out, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 0,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync', `--window-size=${W},${Math.round(W * 9 / 16)}`],
});
const page = await browser.newPage();
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|Automatic fallback/.test(t)) console.log('[page]', t); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/index.html?capture=1&w=${W}`, { waitUntil: 'load', timeout: 0 });
await page.waitForFunction('window.cineReady === true', { timeout: 0 });
const info = await page.evaluate(() => window.cine);
console.log('scène prête', JSON.stringify(info));

let list;
if (arg('frames')) list = arg('frames').split(',').map(Number);
else { const a = +arg('from', 0), b = +arg('to', info.frames - 1); list = []; for (let f = a; f <= b; f++) list.push(f); }
const t0 = Date.now();
for (let i = 0; i < list.length; i++) {
  const f = list[i], file = path.join(out, `f${String(f).padStart(4, '0')}.${jpg ? 'jpg' : 'png'}`);
  if (has('resume') && fs.existsSync(file)) continue;
  const data = await page.evaluate((f, sub, jpg) => { window.renderFrame(f, sub || undefined); return document.getElementById('c').toDataURL(jpg ? 'image/jpeg' : 'image/png', 0.92); }, f, sub, jpg);
  fs.writeFileSync(file, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
  if (i % 10 === 0 || list.length < 40) console.log(`image ${f} (${i + 1}/${list.length}) ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
await browser.close(); server.close();
