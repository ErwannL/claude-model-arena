// Renders the film frame by frame in headless Chrome (WebGL via SwiftShader) and
// pipes the PNG frames into ffmpeg to produce an H.264 MP4.
//
// Usage:
//   node render.cjs                       -> video.mp4 at 1920x1080, 30 fps, 900 frames
//   node render.cjs --stills 2,8,14 --w 960 --h 540 -> PNG stills in ./out/
//   node render.cjs --from 0 --to 120 --out preview.mp4 --w 960 --h 540
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '1']);
  return acc;
}, []));
const W = Number(args.w || 1920);
const H = Number(args.h || 1080);
const FPS = 30;
const FRAMES = 900;
const root = __dirname;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': mime[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle', '--hide-scrollbars', '--force-color-profile=srgb'],
  });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.type(), m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${port}/index.html?w=${W}&h=${H}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 600000, polling: 250 });
  console.log('scene ready in', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(await page.evaluate(() => window.__info)));

  if (args.stills) {
    fs.mkdirSync(path.join(root, 'out'), { recursive: true });
    for (const t of args.stills.split(',').map(Number)) {
      const s0 = Date.now();
      const url = await page.evaluate((tt) => window.renderTime(tt), t);
      fs.writeFileSync(path.join(root, 'out', `still_${W}x${H}_${t.toFixed(2)}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log('still', t, ((Date.now() - s0) / 1000).toFixed(2), 's');
    }
  } else {
    const from = Number(args.from || 0);
    const to = Number(args.to || FRAMES);
    const out = path.resolve(root, args.out || 'video.mp4');
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', args.preset || 'slow', '-crf', String(args.crf || 17), '-pix_fmt', 'yuv420p', '-profile:v', 'high',
      '-r', String(FPS), '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const ffDone = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg ' + c)))));
    let done = 0;
    const tStart = Date.now();
    for (let f = from; f < to; f++) {
      const url = await page.evaluate((fr) => window.renderFrame(fr), f);
      const buf = Buffer.from(url.split(',')[1], 'base64');
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
      done++;
      if (done % 30 === 0) {
        const el = (Date.now() - tStart) / 1000;
        console.log(`frame ${f} (${done}/${to - from}) ${(el / done).toFixed(2)} s/frame`);
      }
    }
    ff.stdin.end();
    await ffDone;
    console.log('wrote', out, 'frames', done, 'time', ((Date.now() - tStart) / 1000).toFixed(0), 's');
  }
  await browser.close();
  server.close();
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
