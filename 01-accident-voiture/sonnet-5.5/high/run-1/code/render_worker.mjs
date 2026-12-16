import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { serve } from './server.mjs';
import fs from 'fs';
const [a, b, outdir] = [+process.argv[2], +process.argv[3], process.argv[4]];
const port = 9000 + Math.floor(Math.random() * 900);
const srv = await serve(port);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage'] });
const p = await br.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(`http://localhost:${port}/index.html?w=1920&h=1080`);
await p.waitForFunction(() => window.film && (window.film.ready || window.film.error), null, { timeout: 300000 });
const err = await p.evaluate(() => window.film.error); if (err) { console.log('INIT ERROR', err); process.exit(1); }
fs.mkdirSync(outdir, { recursive: true });
for (let i = a; i < b; i++) {
  const f = `${outdir}/f${String(i).padStart(4, '0')}.png`;
  if (fs.existsSync(f) && fs.statSync(f).size > 10000) continue;
  const data = await p.evaluate((i) => { window.film.frame(i); return document.getElementById('c').toDataURL('image/png'); }, i);
  fs.writeFileSync(f + '.tmp', Buffer.from(data.split(',')[1], 'base64')); fs.renameSync(f + '.tmp', f);
  if (i % 10 === 0) console.log('frame', i, new Date().toISOString());
}
await br.close(); srv.close();
console.log('done', a, b);
