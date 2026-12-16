// usage: node tools/multi.js specs.json outPrefix [aw]   (specs = liste de specs pour renderStill ou {film:T})
const puppeteer = require('puppeteer-core'); const fs = require('fs'); const path = require('path');
(async () => {
  const specs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const prefix = process.argv[3] || '/tmp/m';
  const aw = +process.argv[4] || 960, ah = Math.round(aw * 872 / 1920), ow = aw, oh = Math.round(aw * 1080 / 1920);
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('console', m => { const t = m.text(); if (!t.startsWith('Failed to load resource') && !t.includes('GPU stall')) console.log('[page]', t); });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html') + `?aw=${aw}&ah=${ah}&ow=${ow}&oh=${oh}`;
  await p.goto(url); await p.waitForFunction('window.__ready||window.__error', { timeout: 180000 });
  const err = await p.evaluate('window.__error'); if (err) { console.log('INIT ERROR', err); await b.close(); process.exit(1); }
  for (let i = 0; i < specs.length; i++) {
    const t0 = Date.now();
    const r = await p.evaluate((s) => { try { const t = performance.now(); if (s.film !== undefined) window.renderFilmFrame(s.film, s.N || 1, s.opts || {}); else window.renderStill(s); return 'ok ' + (performance.now() - t).toFixed(0) + 'ms'; } catch (e) { return 'ERR ' + e.message + '\n' + e.stack; } }, specs[i]);
    console.log(i, specs[i].film !== undefined ? 'T=' + specs[i].film : '', r);
    const data = await p.evaluate(() => document.getElementById('c').toDataURL('image/png'));
    fs.writeFileSync(`${prefix}_${String(i).padStart(2, '0')}.png`, Buffer.from(data.split(',')[1], 'base64'));
  }
  await b.close();
})();
