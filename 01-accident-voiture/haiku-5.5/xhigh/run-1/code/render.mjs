// Usage: node render.mjs <startFrame> <endFrameExclusive>
// Écrit frames/f_0000.png ... à partir du rendu WebGL de index.html (1920x1080, 30 images/s).
import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const start = parseInt(process.argv[2] ?? '0', 10);
const end = parseInt(process.argv[3] ?? '900', 10);
const outDir = path.resolve('frames');
fs.mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.resolve('index.html')).href + '?capture', { waitUntil: 'load' });
await page.waitForFunction('window.READY !== undefined', { timeout: 300000 });
if (!(await page.evaluate(() => window.READY))) {
  console.log('INIT FAILED', await page.evaluate(() => window.INIT_ERROR));
  process.exit(1);
}
const t0 = Date.now();
for (let n = start; n < end; n++) {
  const file = path.join(outDir, `f_${String(n).padStart(4, '0')}.png`);
  if (fs.existsSync(file)) continue; // reprise possible
  await page.evaluate((k) => window.renderFrame(k), n);
  await page.screenshot({ path: file, type: 'png' });
  if ((n - start) % 25 === 0) console.log(`frame ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
console.log(`done ${start}-${end - 1} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
await browser.close();
