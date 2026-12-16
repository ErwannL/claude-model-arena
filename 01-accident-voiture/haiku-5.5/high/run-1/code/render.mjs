// Pilote de rendu : ouvre index.html dans Chrome headless, rend les images
// [start, end[ et les enregistre en PNG 1920x1080.
// Usage : node render.mjs <start> <end> <dossier_sortie>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , startArg = '0', endArg = '900', outDir = './frames'] = process.argv;
const start = Number(startArg), end = Number(endArg);
fs.mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
  ],
});

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve('index.html')).href, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 300000 });
  for (let i = start; i < end; i++) {
    const t0 = Date.now();
    const b64 = await page.evaluate((k) => {
      window.renderFrame(k);
      return document.getElementById('c').toDataURL('image/png');
    }, i);
    fs.writeFileSync(path.join(outDir, `f${String(i).padStart(5, '0')}.png`), Buffer.from(b64.split(',')[1], 'base64'));
    console.log(`frame ${i} ${Date.now() - t0} ms`);
  }
} finally {
  await browser.close();
}
