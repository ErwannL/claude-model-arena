// Rendu hors ligne : pilote Chrome sans écran, demande chaque image à la page et l'écrit en PNG.
//   node tools/render.mjs --frames 0-899 --out out/frames --workers 3
//   node tools/render.mjs --times 3.5,12 --w 960 --h 540 --out out/stills        (images fixes)
//   node tools/render.mjs --cam "x,y,z,lx,ly,lz,fov" --T 4 --out out/stills      (caméra libre)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((a) => { const [k, ...v] = a.trim().split(' '); return [k, v.join(' ') || true]; }));
const W = +(args.w || 1920), H = +(args.h || 1080);
const out = args.out || 'out/frames';
const workers = +(args.workers || 1);
const chrome = process.env.CHROME || '/usr/bin/google-chrome';
fs.mkdirSync(out, { recursive: true });

let jobs = [];
if (args.cam) {
  const cams = String(args.cam).split(';'), Ts = String(args.T || 0).split(',').map(Number);
  cams.forEach((c, i) => Ts.forEach((T, j) => jobs.push({ name: `${args.name || 'cam'}${cams.length > 1 ? i : ''}${Ts.length > 1 ? '_' + String(j).padStart(3, '0') : ''}.png`, call: `renderStill(${JSON.stringify({ cam: c.split(',').map(Number), T, k: +(args.k || 1), rel: !!args.rel, pov: !!args.pov, dusk: +(args.dusk || 0), driver: !!args.driver })})` })));
} else if (args.times) {
  for (const t of String(args.times).split(',')) jobs.push({ name: `t${(+t).toFixed(2).padStart(5, '0')}.png`, call: `renderFrame(${Math.round(+t * 30)}, ${args.k ? `{k:${+args.k}}` : '{}'})` });
} else {
  const [a, b] = String(args.frames || '0-899').split('-').map(Number);
  const step = +(args.step || 1);
  for (let i = a; i <= (b ?? a); i += step) jobs.push({ name: `f${String(i).padStart(4, '0')}.png`, call: `renderFrame(${i}, ${args.k ? `{k:${+args.k}}` : '{}'})` });
}
if (args.skip) jobs = jobs.filter((j) => !fs.existsSync(path.join(out, j.name)));

const { srv, port } = await startServer(0);
const t0 = Date.now();
let done = 0; const total = jobs.length;
async function worker(id) {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 0,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--disable-background-timer-throttling', `--window-size=${W},${H}`] });
  const page = await browser.newPage();
  page.on('console', (m) => { const t = m.text(); if (!/GL Driver Message|GPU stall/.test(t)) console.log(`[w${id}]`, t); });
  page.on('pageerror', (e) => console.log(`[w${id} ERREUR]`, e.message));
  await page.goto(`http://127.0.0.1:${port}/index.html?offline=1&w=${W}&h=${H}${args.q ? '&q=' + args.q : ''}${args.drive ? '&drive=' + encodeURIComponent(args.drive) : ''}`);
  await page.waitForFunction('window.READY === true', { timeout: 0 });
  for (;;) {
    const job = jobs.shift();
    if (!job) break;
    const url = await page.evaluate(`(() => { ${job.call}; return document.getElementById('c').toDataURL('image/png'); })()`);
    fs.writeFileSync(path.join(out, job.name), Buffer.from(url.slice(22), 'base64'));
    done++;
    if (done % 10 === 0 || done === total) {
      const el = (Date.now() - t0) / 1000;
      console.log(`${done}/${total}  ${(el / done).toFixed(2)} s/image  reste ≈ ${Math.round((el / done) * (total - done) / 60)} min`);
    }
  }
  await browser.close();
}
await Promise.all(Array.from({ length: Math.min(workers, jobs.length) || 1 }, (_, i) => worker(i)));
srv.close();
console.log(`terminé : ${total} image(s) en ${((Date.now() - t0) / 1000).toFixed(1)} s → ${out}`);
