// Usage: node render.mjs <port> <outDir> <startFrame> <endFrame> [step]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'fs';
const [port, out, a, b, step = 1] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const pg = await br.newPage({ viewport: { width: 1920, height: 1080 } });
pg.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log('[page]', m.text().slice(0, 200)); });
pg.on('pageerror', e => console.log('[pageerror]', e.message));
await pg.goto(`http://localhost:${port}/index.html?capture`);
await pg.waitForFunction('window.ready===true', null, { timeout: 120000 });
for (let i = +a; i <= +b; i += +step) {
  const t0 = Date.now();
  const data = await pg.evaluate(async (i) => { window.renderFrame(i); const c = document.querySelector('canvas'); return c.toDataURL('image/jpeg', 0.95).split(',')[1]; }, i);
  fs.writeFileSync(`${out}/f${String(i).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64'));
  console.log(i, Date.now() - t0, 'ms');
}
await br.close();
