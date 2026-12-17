// Interroge la page (repères de la simulation, chronologie pour la bande-son).
//   node tools/info.mjs                          → window.info()
//   node tools/info.mjs "expression"             → résultat d'une expression évaluée dans la page
//   node tools/info.mjs --timeline out/timeline.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { startServer } from './serve.mjs';
const { srv, port } = await startServer(0);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 0, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/index.html?offline=1&w=320&h=180`);
await page.waitForFunction('window.READY===true', { timeout: 0 });
if (process.argv[2] === '--timeline') {
  const file = process.argv[3] || 'out/timeline.json';
  fs.mkdirSync(file.replace(/[^/]*$/, '') || '.', { recursive: true });
  fs.writeFileSync(file, JSON.stringify(await page.evaluate('window.timeline()')));
  console.log('chronologie écrite :', file);
} else console.log(JSON.stringify(await page.evaluate(process.argv[2] || 'window.info()'), null, 1));
await browser.close(); srv.close();
