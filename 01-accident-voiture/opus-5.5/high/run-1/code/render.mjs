// Usage: node render.mjs preview t1,t2,...  |  node render.mjs frames start end outdir
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('src');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('console', m => console.log('[page]', m.text()));
page.on('pageerror', e => { console.log('[err]', e.message); process.exit(1); });
const t0 = Date.now();
await page.goto(`http://localhost:${port}/index.html?scale=${process.env.SCALE||1}&fps=${process.env.FPS||30}`);
await page.waitForFunction(() => window.READY === true, null, { timeout: 600000 });
console.log('init', (Date.now() - t0) / 1000, 's', JSON.stringify(await page.evaluate(() => window.debugInfo())));
if (process.env.EVAL) console.log('EVAL', JSON.stringify(await page.evaluate(process.env.EVAL)));
const mode = process.argv[2];
if (mode === 'preview') {
  fs.mkdirSync('preview', { recursive: true });
  for (const t of process.argv[3].split(',').map(Number)) {
    const a = Date.now();
    await page.evaluate(t => window.renderTime(t), t);
    await page.screenshot({ path: `preview/t${t.toFixed(2)}.jpg`, type: 'jpeg', quality: 85 });
    console.log('t', t, (Date.now() - a) / 1000, 's');
  }
} else {
  const [start, end, out] = [Number(process.argv[3]), Number(process.argv[4]), process.argv[5]];
  fs.mkdirSync(out, { recursive: true });
  for (let i = start; i < end; i++) {
    const f = path.join(out, `f${String(i).padStart(4, '0')}.${process.env.JPG ? 'jpg' : 'png'}`);
    if (fs.existsSync(f)) continue;
    const a = Date.now();
    await page.evaluate(i => window.renderFrame(i), i);
    // (FPS comes from the page)
    await page.screenshot({ path: f + '.tmp' + path.extname(f), type: process.env.JPG ? 'jpeg' : 'png', ...(process.env.JPG ? { quality: 90 } : {}) });
    fs.renameSync(f + '.tmp' + path.extname(f), f);
    if (i % 10 === 0) console.log('frame', i, (Date.now() - a) / 1000, 's');
  }
}
await browser.close(); server.close();
