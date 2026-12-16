// usage: node still.mjs out.png '{"debug":{...}}' [w h]  — or shots: node still.mjs outdir frameIdx...
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { serve } from './server.mjs';
import fs from 'fs';
const args = process.argv.slice(2);
const w = +(process.env.W || 960), h = +(process.env.H || 540);
const port = 8100 + Math.floor(Math.random() * 500);
const srv = await serve(port);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('console', (m) => { const t = m.text(); if (!t.includes('GPU stall') && !t.includes('GL Driver Message')) console.log('[page]', t.slice(0, 400)); });
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 600)));
const t0 = Date.now();
await p.goto(`http://localhost:${port}/index.html?w=${w}&h=${h}`);
await p.waitForFunction(() => window.film && (window.film.ready || window.film.error), null, { timeout: 240000 });
const err = await p.evaluate(() => window.film.error); if (err) { console.log('INIT ERROR', err); process.exit(1); }
console.log('init ms', Date.now() - t0);
fs.mkdirSync('shots', { recursive: true });
const jobs = JSON.parse(args[0]);
for (const j of jobs) {
  const t1 = Date.now();
  await p.evaluate((j) => {
    const T = window.film.THREE;
    if (j.debug) { const d = j.debug; window.film.debug = { pos: new T.Vector3(...d.pos), target: new T.Vector3(...d.target), fov: d.fov || 40, look: d.look || 'night', focus: d.focus ? new T.Vector3(...d.focus) : undefined, shadowR: d.shadowR }; } else window.film.debug = null;
    if (j.look) { const L = window.film.LOOKS[j.look.name || (j.debug && j.debug.look) || 'night']; for (const k in j.look) if (k!=='name') L[k] = (typeof L[k] === 'number' && typeof j.look[k]==='string') ? parseInt(j.look[k]) : j.look[k]; window.film.setLook(j.look.name || (j.debug && j.debug.look) || 'night', true); }
    window.film.frame(j.frame || 0);
  }, j);
  const data = await p.evaluate(() => document.getElementById('c').toDataURL('image/jpeg', 0.9));
  fs.writeFileSync(`shots/${j.name}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
  console.log(j.name, 'ms', Date.now() - t1);
}
await b.close(); srv.close();
