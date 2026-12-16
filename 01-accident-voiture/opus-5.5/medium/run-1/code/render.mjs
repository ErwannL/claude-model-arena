// Rend la cinématique image par image dans Chrome sans écran, puis (option) assemble la vidéo.
// Usage : node render.mjs [--from 0] [--to 900] [--times 3,14,17] [--out frames]
//         node render.mjs --encode   (assemble frames/*.png en video.mp4)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const FPS = 30, DURATION = 30;
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return acc;
}, []));
const outDir = path.resolve(ROOT, args.out || 'frames');

if (args.encode) {
  const wav = path.join(outDir, 'sound.wav');
  spawnSync(path.join(ROOT, 'sound.sh'), [wav], { stdio: 'inherit' });
  const r = spawnSync('ffmpeg', ['-y', '-framerate', String(FPS), '-i', path.join(outDir, '%04d.png'), '-i', wav,
    '-c:a', 'aac', '-b:a', '192k', '-shortest',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-movflags', '+faststart', path.resolve(ROOT, '..', 'video.mp4')], { stdio: 'inherit' });
  process.exit(r.status);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--window-size=1920,1080'],
});
const page = await browser.newPage();
page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.error('[page error]', e.message));
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await page.goto(`http://localhost:${port}/index.html?capture${process.env.QS || ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.sceneReady === true', { timeout: 120000 });
fs.mkdirSync(outDir, { recursive: true });

const grab = async (t, file) => {
  const b64 = await page.evaluate((t) => { window.renderAt(t); return document.querySelector('canvas').toDataURL('image/png').split(',')[1]; }, t);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
};

if (args.times) {
  for (const t of String(args.times).split(',').map(Number)) {
    const f = path.join(outDir, `t${String(Math.round(t*100)).padStart(5,'0')}.png`);
    const t0 = Date.now(); await grab(t, f); console.log(f, Date.now() - t0, 'ms');
  }
} else {
  const from = Number(args.from || 0), to = Number(args.to || FPS * DURATION);
  const step = Number(args.step || 1);
  for (let i = from; i < to; i += step) {
    const f = path.join(outDir, String(i).padStart(4, '0') + '.png');
    if (fs.existsSync(f) && !args.force) continue;
    const t0 = Date.now(); await grab(i / FPS, f);
    if (i % 30 === 0) console.log(`frame ${i} ${Date.now() - t0} ms`);
  }
}
await browser.close();
server.close();
