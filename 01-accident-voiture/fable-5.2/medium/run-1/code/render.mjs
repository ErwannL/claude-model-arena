// Rendu hors-ligne : Chrome headless calcule chaque image, ffmpeg assemble video.mp4.
//   node render.mjs                -> 900 images + video.mp4 (avec audio.wav s'il existe)
//   node render.mjs --stills 3,12  -> images fixes still_XX.png aux instants donnés
//   node render.mjs --serve        -> simple serveur local pour regarder en direct
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const FPS = 30, FRAMES = 900;
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1] ?? true; };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };

const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(Number(arg('--port')) || 0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;
if (arg('--serve')) { console.log(url); await new Promise(() => {}); }

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
page.on('pageerror', (e) => console.error('[page]', e.message));
await page.goto(url + '?offline=1');
await page.waitForFunction('window.ready === true', null, { timeout: 120000 });
const shot = async (n, file) => {
  const data = await page.evaluate((i) => window.capture(i), n);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
};

if (arg('--stills')) {
  for (const t of String(arg('--stills')).split(',')) {
    const t0 = Date.now();
    await shot(Math.round(parseFloat(t) * FPS), path.join(ROOT, `still_${t}.png`));
    console.log('still', t, Date.now() - t0, 'ms');
  }
} else {
  const from = Number(arg('--from')) || 0, to = Number(arg('--to')) || FRAMES;
  fs.mkdirSync(path.join(ROOT, 'frames'), { recursive: true });
  const t0 = Date.now();
  for (let n = from; n < to; n++) {
    await shot(n, path.join(ROOT, 'frames', `f${String(n).padStart(4, '0')}.png`));
    if (n % 30 === 0) console.log(`image ${n}/${to}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  if (!arg('--no-encode')) {
    const audio = path.join(ROOT, 'audio.wav');
    const ff = ['-y', '-framerate', String(FPS), '-i', path.join(ROOT, 'frames', 'f%04d.png')];
    if (fs.existsSync(audio)) ff.push('-i', audio, '-c:a', 'aac', '-b:a', '192k');
    ff.push('-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-t', '30', '-movflags', '+faststart', path.join(ROOT, 'video.mp4'));
    spawnSync('ffmpeg', ff, { stdio: 'inherit' });
  }
}
await browser.close();
server.close();
