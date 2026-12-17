// Time a frame with parts of the scene hidden: node tools/profile.js 345 [sub]
import puppeteer from 'puppeteer-core';
import { start } from './server.js';
const fi = +(process.argv[2] || 345);
const sub = +(process.argv[3] || 1);
const srv = await start(0); const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 0,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
let err = false; const logs = [];
page.on('pageerror', (e) => { logs.push('PAGEERROR ' + e.message); err = true; });
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(`http://127.0.0.1:${port}/src/index.html`, { waitUntil: 'load', timeout: 0 });
while (!err) { const ok = await page.evaluate(() => !!(window.BOLIDE && window.BOLIDE.ready)); if (ok) break; await new Promise((r) => setTimeout(r, 300)); }
if (err) { console.log(logs.join('\n')); process.exit(1); }
const res = await page.evaluate(async (fi, sub) => {
  const B = window.BOLIDE, D = B.dbg;
  const gl = D.renderer.getContext();
  const px = new Uint8Array(4);
  const time = async () => { const t0 = performance.now(); await B.renderFrame(fi, { sub }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t0; };
  const out = {};
  await time();
  out.full = await time();
  out.full2 = await time();
  const parts = {
    terrainNear: D.terrain.near, terrainFar: D.terrain.far, road: D.road.mesh, veg: D.veg.group, roadside: D.roadside.group,
    car: D.car.root, dust: D.dust.mesh, shards: D.shards.mesh, skid: D.skid.mesh, hubcap: D.hubcap.group,
  };
  for (const [k, o] of Object.entries(parts)) { const v = o.visible; o.visible = false; out['-' + k] = await time(); o.visible = v; }
  // veg sub-parts
  D.veg.group.children.forEach((c, i) => { const v = c.visible; c.visible = false; out['-veg' + i + ':' + (c.name || c.type)] = 0; c.visible = v; });
  for (let i = 0; i < D.veg.group.children.length; i++) { const c = D.veg.group.children[i]; const v = c.visible; c.visible = false; out['-veg' + i + ':' + (c.name || c.type)] = await time(); c.visible = v; }
  // shadows off
  D.renderer.shadowMap.enabled = false; D.scene.traverse((o) => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); } });
  await time(); out.noShadow = await time();
  D.renderer.shadowMap.enabled = true; D.scene.traverse((o) => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); } });
  // everything hidden: sky + post only
  const vis = D.scene.children.map((c) => c.visible); D.scene.children.forEach((c) => (c.visible = false));
  out.skyPostOnly = await time();
  D.scene.children.forEach((c, i) => (c.visible = vis[i]));
  const info = D.renderer.info; out.calls = info.render.calls; out.tris = info.render.triangles;
  return out;
}, fi, sub);
for (const [k, v] of Object.entries(res)) console.log(k.padEnd(28), typeof v === 'number' ? v.toFixed(0) : v);
await browser.close(); srv.close();
