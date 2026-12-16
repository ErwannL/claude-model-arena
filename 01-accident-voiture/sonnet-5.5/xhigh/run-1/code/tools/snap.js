// usage: node tools/snap.js '<json spec>' out.png [aw ah]
const puppeteer = require('puppeteer-core'); const fs = require('fs'); const path = require('path');
(async () => {
  const spec = JSON.parse(process.argv[2] || '{}'); const out = process.argv[3] || '/tmp/snap.png';
  const aw = +process.argv[4] || 960, ah = Math.round(aw * 872 / 1920), ow = aw, oh = Math.round(aw * 1080 / 1920);
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('console', m => { const t = m.text(); if (!t.startsWith('Failed to load resource')) console.log('[page]', t); });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html') + `?aw=${aw}&ah=${ah}&ow=${ow}&oh=${oh}&shadowRes=${spec.shadowRes || 2048}`;
  await p.goto(url); await p.waitForFunction('window.__ready||window.__error', { timeout: 120000 });
  const err = await p.evaluate('window.__error'); if (err) { console.log('INIT ERROR', err); await b.close(); process.exit(1); }
  const t0 = Date.now();
  const r = await p.evaluate((s) => { try { const t = performance.now(); window.renderStill(s); return 'ok ' + (performance.now() - t).toFixed(0) + 'ms'; } catch (e) { return 'ERR ' + e.message + '\n' + e.stack; } }, spec);
  console.log(r, 'wall', Date.now() - t0);
  const err2 = await p.evaluate('window.__error'); if (err2) console.log(err2);
  const data = await p.evaluate(() => document.getElementById('c').toDataURL('image/png'));
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  await b.close();
})();
