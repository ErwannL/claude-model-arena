// Aperçu vidéo basse définition : node tools/lowres.mjs out.mp4 [fps] [t0] [t1]
import { chromium } from 'playwright-core';
import { serve } from '../serve.mjs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const [out, fps = 15, t0 = 0, t1 = 30] = [process.argv[2], +(process.argv[3] || 15), +(process.argv[4] || 0), +(process.argv[5] || 30)];
const W = +(process.env.W || 480), Hh = +(process.env.H || 270);
const srv = await serve(path.resolve('web'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: W, height: Hh } });
p.on('pageerror', e => console.log('pageerror:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?capture=1&w=${W}&h=${Hh}`);
await p.waitForFunction('window.CINE && window.CINE.ready', null, { timeout: 120000 });
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${Hh}`, '-r', String(fps), '-i', '-', '-vf', 'vflip', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const n0 = Math.round(t0 * fps), n1 = Math.round(t1 * fps);
const start = Date.now();
for (let n = n0; n < n1; n++) {
  await p.evaluate(t => window.CINE.frame(t), n / fps);
  const b64 = await p.evaluate(() => window.CINE.pixels());
  if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  if (n % 30 === 0) console.log(n, ((Date.now() - start) / 1000).toFixed(0) + 's');
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await b.close(); srv.close();
console.log('done', ((Date.now() - start) / 1000).toFixed(0) + 's');
