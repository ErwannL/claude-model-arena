// Rendu image par image : node render.mjs <début> <fin> [pas] [dossier]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const root = path.dirname(new URL(import.meta.url).pathname);
const [a = 0, b = 900, step = 1, out = 'frames'] = process.argv.slice(2);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1920, height: 1080 } });
pg.on('console', m => console.log('[page]', m.text())); pg.on('pageerror', e => console.log('[err]', e.message));
await pg.goto(`http://localhost:${port}/index.html?f=${a}`); await pg.waitForFunction('window.READY', null, { timeout: 120000 });
fs.mkdirSync(path.join(root, out), { recursive: true });
const t0 = Date.now();
for (let i = +a; i < +b; i += +step) {
  await pg.evaluate(i => window.renderFrame(i), i);
  await pg.screenshot({ path: path.join(root, out, String(i).padStart(4, '0') + '.png') });
  if (i % 20 === 0) console.log(i, ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
await br.close(); srv.close();
