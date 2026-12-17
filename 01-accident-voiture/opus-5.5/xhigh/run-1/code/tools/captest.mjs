// test : node tools/captest.mjs out.png t n   (capture avec flou de mouvement)
import { chromium } from 'playwright-core';
import { serve } from '../serve.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
const W = +(process.env.W || 1920), H = +(process.env.H || 1080);
const srv = await serve(path.resolve('web'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('pageerror', e => console.log('pageerror:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?capture=1&w=${W}&h=${H}`);
await p.waitForFunction('window.CINE && window.CINE.ready', null, { timeout: 120000 });
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i += 3) {
  const t1 = Date.now();
  const b64 = await p.evaluate(([t, n]) => window.CINE.capture(t, n, [5.0, 9.0, 13.0, 17.36, 24.2]), [+a[i + 1], +a[i + 2]]);
  fs.writeFileSync('/tmp/frame.rgba', Buffer.from(b64, 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '/tmp/frame.rgba', '-vf', 'vflip', a[i]]);
  console.log(a[i], Date.now() - t1, 'ms');
}
await b.close(); srv.close();
