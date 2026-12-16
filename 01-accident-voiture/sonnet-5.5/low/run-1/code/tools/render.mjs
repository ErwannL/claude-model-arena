// Usage: node tools/render.mjs <outDir> <first> <last> [step]   (images numérotées à 30 i/s)
import http from 'http'; import fs from 'fs'; import path from 'path';
import { createRequire } from 'module';
const require = createRequire('/opt/node-tools/node_modules/'); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [out, a, b, st = '1'] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-webgl'] });
const pg = await br.newPage({ viewport: { width: 1920, height: 1080 } });
pg.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); }); pg.on('pageerror', e => console.log('[pageerror]', e.message));
await pg.goto(`http://localhost:${port}/index.html?render`); await pg.waitForFunction('window.__ready', null, { timeout: 180000 });
console.log('info', JSON.stringify(await pg.evaluate('window.__info')));
for (let f = +a; f <= +b; f += +st) {
  const t0 = Date.now(); await pg.evaluate(`window.setTime(${f / 30})`);
  await pg.screenshot({ path: path.join(out, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 94 });
  console.log('frame', f, Date.now() - t0, 'ms');
}
await br.close(); srv.close();
