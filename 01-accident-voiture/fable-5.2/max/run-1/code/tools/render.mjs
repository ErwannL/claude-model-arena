#!/usr/bin/env node
// render.mjs — rendu hors-ligne : sert le projet, lance Chrome sans interface, reçoit les images PNG.
// usage : node tools/render.mjs --frames 0-899[:pas] --out out/frames [--scale 1] [--samples N] [--resume 1] [--debug x,y,z,tx,ty,tz,fov] [--tw t]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(root, arg('out', 'out/frames')), prefix = arg('prefix', 'f');
const chrome = arg('chrome', process.env.CHROME || '/usr/bin/google-chrome');
fs.mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
let done, finished = new Promise(r => done = r), count = 0;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (u.pathname === '/frame') { fs.writeFileSync(path.join(out, `${prefix}_${String(u.searchParams.get('i')).padStart(5, '0')}.png`), body); count++; }
      else if (u.pathname === '/log') { if (!arg('quiet')) console.log('[page]', body.toString()); else if (/ERREUR|EXCEPTION|REJET|Shader|Link/.test(body.toString())) console.log('[page]', body.toString()); }
      else if (u.pathname === '/done') done(body.toString());
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  const file = path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
let frames = arg('frames', '0-899');
if (arg('resume')) {      // ne refait pas les images déjà sur le disque
  const all = [];
  for (const part of frames.split(',')) { const m = part.match(/^(\d+)-(\d+)(?::(\d+))?$/); if (m) { for (let f = +m[1]; f <= +m[2]; f += +(m[3] || 1)) all.push(f); } else all.push(+part); }
  const todo = all.filter(f => !fs.existsSync(path.join(out, `${prefix}_${String(f).padStart(5, '0')}.png`)));
  if (!todo.length) { console.log('rien à faire'); process.exit(0); }
  frames = todo.join(',');
}
const qs = new URLSearchParams({ render: '1', frames, scale: arg('scale', '1') });
for (const k of ['samples', 'debug', 'tw', 'opts']) if (arg(k)) qs.set(k, arg(k));
const url = `http://127.0.0.1:${port}/index.html?${qs}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cine-chrome-'));
const t0 = Date.now();
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-sync', '--no-first-run', '--disable-extensions', '--disable-domain-reliability', '--no-pings', '--disable-client-side-phishing-detection', '--disable-features=OptimizationHints,MediaRouter,Translate',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
  `--user-data-dir=${profile}`, '--window-size=1280,720', url], { stdio: ['ignore', 'ignore', arg('verbose') ? 'inherit' : 'ignore'] });
proc.on('exit', c => done('chrome a quitté (' + c + ')'));
const timeout = setTimeout(() => done('délai dépassé'), +(arg('timeout', '7200')) * 1000);
const result = await finished;
clearTimeout(timeout);
proc.kill('SIGKILL'); server.close();
await new Promise(r => setTimeout(r, 300));
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* profil temporaire : sans gravité */ }
console.log(`${result} — ${count} image(s) en ${((Date.now() - t0) / 1000).toFixed(1)} s → ${out}`);
process.exit(result === 'ok' ? 0 : 1);
