// Render one frame with some parts hidden: node tools/dbgframe.js 610 out.png dust,beams
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { start } from './server.js';
const fi = +process.argv[2]; const out = process.argv[3]; const hide = (process.argv[4] || '').split(',').filter(Boolean);
const code = process.argv[5] || ''; // optional JS run before the frame, with D = window.BOLIDE.dbg
const srv = await start(0); const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 0,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
let err = false; page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); err = true; });
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(`http://127.0.0.1:${port}/src/index.html`, { waitUntil: 'load', timeout: 0 });
while (!err) { const ok = await page.evaluate(() => !!(window.BOLIDE && window.BOLIDE.ready)); if (ok) break; await new Promise((r) => setTimeout(r, 300)); }
const png = await page.evaluate(async (fi, hide, code) => {
  const D = window.BOLIDE.dbg;
  const map = { dust: [D.dust.mesh], beams: D.beams.map((b) => b.mesh), shards: [D.shards.mesh], veg: [D.veg.group] };
  for (const h of hide) for (const o of map[h] || []) o.visible = false;
  if (code) new Function('D', code)(D);
  await window.BOLIDE.renderFrame(fi, { sub: 1 });
  return document.querySelector('canvas').toDataURL('image/png');
}, fi, hide, code);
fs.writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
await browser.close(); srv.close();
