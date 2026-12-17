// Aperçus : node preview.mjs out.png "t" ou "t|cx,cy,cz|ax,ay,az|fov" ...  (rendu 960x540 par défaut)
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';
const W = +(process.env.W || 960), Hh = +(process.env.H || 540);
const srv = await serve(path.resolve('web'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: Hh } });
p.on('console', m => { const s = m.text(); if (!/GPU stall|GL Driver/.test(s)) console.log('console:', s); });
p.on('pageerror', e => console.log('pageerror:', e.message));
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?capture=1&w=${W}&h=${Hh}${process.env.HIDE ? '&hide=' + process.env.HIDE : ''}`);
await p.waitForFunction('window.CINE && window.CINE.ready', null, { timeout: 120000 });
console.log('init', Date.now() - t0, 'ms');
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 2) {
  const out = args[i], spec = args[i + 1];
  const parts = spec.split('|');
  const t = +parts[0];
  const t1 = Date.now();
  if (parts.length > 1) await p.evaluate(([a, b, c, d]) => window.CINE.debug(a, b, c, d), [parts[1].split(',').map(Number), parts[2].split(',').map(Number), t, +(parts[3] || 35)]);
  else await p.evaluate(t => window.CINE.frame(t), t);
  const b64 = await p.evaluate(() => window.CINE.pixels());
  const raw = Buffer.from(b64, 'base64');
  fs.writeFileSync('/tmp/frame.rgba', raw);
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${Hh}`, '-i', '/tmp/frame.rgba', '-vf', 'vflip', out]);
  console.log(out, spec, Date.now() - t1, 'ms');
}
await b.close(); srv.close();
