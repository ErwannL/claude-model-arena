// Rend les images de la cinématique avec Chrome headless (WebGL2 logiciel) → frames/*.jpg
// usage: node render.js [debut] [fin] [sub]   (images 0..899)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs'), path = require('path');
const [a = 0, b = 899, sub = 1] = process.argv.slice(2).map(Number);
const LIST = process.env.LIST ? process.env.LIST.split(',').map(Number) : null;
const out = process.env.FRAMES || path.join(__dirname, 'frames');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-vsync'] });
  const pg = await br.newPage({ viewport: { width: 1920, height: 1080 } });
  pg.on('console', m => { const t = m.text(); if (!t.startsWith('Failed to load resource')) console.log('[page]', t); });
  pg.on('pageerror', e => console.log('[err]', e.message));
  await pg.goto('file://' + path.join(__dirname, 'index.html') + '?render=1&sub=' + sub);
  await pg.waitForFunction('window.__ready===true', null, { timeout: 60000 });
  console.log('info', JSON.stringify(await pg.evaluate('window.__info')));
  for (let f of (LIST || Array.from({length: b - a + 1}, (_, i) => a + i))) {
    const t0 = Date.now();
    const d = await pg.evaluate(f => { window.renderFrame(f); return document.getElementById('c').toDataURL('image/jpeg', 0.95); }, f);
    fs.writeFileSync(path.join(out, 'f' + String(f).padStart(4, '0') + '.jpg'), Buffer.from(d.split(',')[1], 'base64'));
    if (f % 10 === 0 || b - a < 20) console.log('frame', f, Date.now() - t0, 'ms');
  }
  await br.close();
})();
