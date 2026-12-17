// Serveur de développement : sert le film (index.html + src/*.js), pilote un Chrome headless
// (WebGL2 via SwiftShader) et expose une petite API HTTP pour obtenir des images fixes / des images vidéo.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/node22/lib/node_modules/playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.PORT || 8765);
const FRAMES = process.env.FRAMES_DIR || '/tmp/film_frames';
fs.mkdirSync(FRAMES, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav', '.mp4': 'video/mp4' };

let browser, page, logs = [], pageReady = null;

async function boot() {
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required'] });
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('console', m => { const s = m.text(); logs.push(s); if (logs.length > 800) logs.shift(); if (process.env.VERBOSE) console.log('[page]', s); });
  page.on('pageerror', e => { logs.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')); console.log('[pageerror]', e.message); });
  await load();
}
async function load(extra = '') {
  logs.length = 0;
  await page.goto(`http://127.0.0.1:${PORT}/index.html?dev=1${extra}`, { waitUntil: 'load' });
  pageReady = page.waitForFunction('window.__ready === true || window.__error', null, { timeout: 600000 });
  await pageReady;
  const err = await page.evaluate('window.__error || null');
  if (err) throw new Error('page error: ' + err);
}

function send(res, code, body, type = 'text/plain') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}
function readBody(req) { return new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); }); }

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) {
      const q = Object.fromEntries(u.searchParams);
      if (u.pathname === '/api/log') return send(res, 200, logs.join('\n'));
      if (u.pathname === '/api/reload') {
        try { await load(q.lite ? '&lite=1' : ''); return send(res, 200, 'ok\n' + logs.join('\n')); }
        catch (e) { return send(res, 500, 'LOAD FAILED: ' + e.message + '\n' + logs.join('\n')); }
      }
      if (u.pathname === '/api/eval') {
        const code = (await readBody(req)).toString();
        const r = await page.evaluate(`(async()=>{ ${code} })()`);
        return send(res, 200, JSON.stringify(r, null, 1), 'application/json');
      }
      if (u.pathname === '/api/still') {
        const opts = { ...q, t: +(q.t ?? 0), w: +(q.w || 960), h: +(q.h || 540), sub: +(q.sub || 1), exposure: q.exp ? +q.exp : undefined };
        const t0 = Date.now();
        const dataUrl = await page.evaluate(o => window.film.still(o), opts);
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png')) return send(res, 500, 'bad still: ' + dataUrl + '\n' + logs.slice(-20).join('\n'));
        const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
        console.log(`still t=${opts.t} ${opts.w}x${opts.h} sub=${opts.sub} ${Date.now() - t0} ms`);
        return send(res, 200, buf, 'image/png');
      }
      if (u.pathname === '/api/frame') {
        const opts = { ...q, t: +(q.t ?? 0), w: +(q.w || 960), h: +(q.h || 540) };
        const t0 = Date.now();
        const dataUrl = await page.evaluate(o => window.film.frame(o), opts);
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png')) return send(res, 500, 'bad frame: ' + dataUrl + '\n' + logs.slice(-20).join('\n'));
        console.log(`frame t=${opts.t} ${opts.w}x${opts.h} ${Date.now() - t0} ms`);
        return send(res, 200, Buffer.from(dataUrl.split(',')[1], 'base64'), 'image/png');
      }
      if (u.pathname === '/api/capture') { // rend n images [a,b[ et les envoie dans /tmp/film_frames
        const a = +q.a, b = +q.b, w = +(q.w || 1920), h = +(q.h || 1080);
        const t0 = Date.now(); let done = 0;
        for (let n = a; n < b; n++) {
          const fp = path.join(FRAMES, `f${String(n).padStart(5, '0')}.rgba`);
          if (!q.force && fs.existsSync(fp) && fs.statSync(fp).size === w * h * 4) { done++; continue; }
          const ok = await page.evaluate(([n, o]) => window.film.capture(n, o), [n, { w, h, t: n / 30 }]);
          if (!ok) return send(res, 500, 'capture failed at ' + n);
          done++; if (done % 10 === 0) console.log(`capture ${n} (${((Date.now() - t0) / done / 1000).toFixed(2)} s/img)`);
        }
        return send(res, 200, `ok ${done} images ${(Date.now() - t0) / 1000} s`);
      }
      return send(res, 404, 'unknown api');
    }
    if (u.pathname.startsWith('/sink/frame/') && req.method === 'POST') {
      const n = u.pathname.split('/').pop();
      const body = await readBody(req);
      fs.writeFileSync(path.join(FRAMES, `f${String(n).padStart(5, '0')}.rgba`), body);
      return send(res, 200, 'ok');
    }
    if (u.pathname === '/sink/audio' && req.method === 'POST') {
      const body = await readBody(req);
      fs.writeFileSync(process.env.AUDIO_OUT || path.join(ROOT, 'out', 'audio.wav'), body);
      return send(res, 200, 'ok');
    }
    // static
    let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found ' + p);
    return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
  } catch (e) {
    console.log('server error', e);
    send(res, 500, 'ERR ' + e.message + '\n' + (e.stack || '') + '\n' + logs.slice(-20).join('\n'));
  }
});
server.listen(PORT, '127.0.0.1', async () => {
  console.log('listening', PORT);
  try { await boot(); console.log('READY'); } catch (e) { console.log('BOOT FAILED', e.message, '\n' + logs.join('\n')); }
});
