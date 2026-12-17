// Render the film to numbered PNG frames (resumable), then encode video.mp4 with the soundtrack.
//   node tools/render.js frames [from] [to] [sub]   -> build/frames/f0000.png ...
//   node tools/render.js queue [from] [to] [start]  -> same, several workers sharing one range
//   node tools/render.js encode                     -> video.mp4 (1920x1080, 30 fps, H.264 + AAC)
// Frames that already exist are skipped, so a long render can be stopped and resumed.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { start } from './server.js';

const ROOT = new URL('..', import.meta.url).pathname;
const FRAMES = process.env.FRAMES_DIR || (ROOT + 'build/frames');
const mode = process.argv[2] || 'frames';

// sub-frames per shot: motion blur, anti-aliasing and depth of field are accumulated
const SUB = { ciel: 6, passage: 12, habitacle: 8, bolide: 8, ecart: 10, accident: 10, silence: 8, signe: 6 };

const pngPath = (i) => `${FRAMES}/f${String(i).padStart(4, '0')}.png`;
// claim a frame for this worker (several workers can share one range: node tools/render.js queue a b start)
function claim(i) {
  if (fs.existsSync(pngPath(i))) return false;
  try { fs.writeFileSync(pngPath(i) + '.lock', String(process.pid), { flag: 'wx' }); return true; } catch { return false; }
}

async function renderFrames(from, to, subOverride, queue = false, startAt = from) {
  fs.mkdirSync(FRAMES, { recursive: true });
  const todo = [];
  if (queue) { for (let i = startAt; i <= to; i++) todo.push(i); for (let i = from; i < startAt; i++) todo.push(i); }
  else for (let i = from; i <= to; i++) if (!fs.existsSync(pngPath(i))) todo.push(i);
  if (!todo.length) { console.log('nothing to render'); return; }
  const srv = await start(0); const port = srv.address().port;
  let browser = null, page = null, done = 0;
  const open = async () => {
    if (browser) await browser.close().catch(() => {});
    browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 0,
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    page = await browser.newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await page.setViewport({ width: 1920, height: 1080 });
    await page.goto(`http://127.0.0.1:${port}/src/index.html`, { waitUntil: 'load', timeout: 0 });
    await page.waitForFunction(() => window.BOLIDE && window.BOLIDE.ready, { timeout: 0, polling: 300 });
  };
  await open();
  const t0 = Date.now();
  for (const fi of todo) {
    if (queue && !claim(fi)) continue;
    const r = await page.evaluate(async (fi, sub, SUB) => {
      const B = window.BOLIDE;
      const f = fi / B.FPS; const shot = B.SHOTS.find((s) => f >= s.f0 && f < s.f1) || B.SHOTS[B.SHOTS.length - 1];
      const n = sub || SUB[shot.name] || 8;
      const info = await B.renderFrame(fi, { sub: n });
      return { info, n, png: document.querySelector('canvas').toDataURL('image/png') };
    }, fi, subOverride, SUB);
    const out = `${FRAMES}/f${String(fi).padStart(4, '0')}.png`;
    fs.writeFileSync(out + '.tmp', Buffer.from(r.png.split(',')[1], 'base64'));
    fs.renameSync(out + '.tmp', out);
    if (queue) fs.rmSync(out + '.lock', { force: true });
    done++;
    const el = (Date.now() - t0) / 1000;
    console.log(`f${fi} ${r.info.shot} sub ${r.n}  ${(el / done).toFixed(2)} s/frame  eta ${((todo.length - done) * el / done / 60).toFixed(1)} min`);
    if (done % 150 === 0) await open(); // keep the page fresh over long runs
  }
  await browser.close(); srv.close();
}

function encode() {
  const audio = ROOT + 'build/audio.wav';
  if (!fs.existsSync(audio)) execFileSync('node', [ROOT + 'tools/audio.js', audio], { stdio: 'inherit' });
  const n = fs.readdirSync(FRAMES).filter((f) => /^f\d{4}\.png$/.test(f)).length;
  if (n !== 900) throw new Error(`expected 900 frames, found ${n}`);
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'warning',
    '-framerate', '30', '-i', `${FRAMES}/f%04d.png`, '-i', audio,
    '-map', '0:v', '-map', '1:a',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p',
    // grain is expensive: cap the bitrate so the file stays shareable (~60 MB)
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '16M', '-bufsize', '32M', '-tune', 'film', '-profile:v', 'high',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-r', '30', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-t', '30', '-movflags', '+faststart',
    ROOT + 'video.mp4'], { stdio: 'inherit' });
  console.log('wrote video.mp4');
}

if (mode === 'frames') {
  const from = +(process.argv[3] ?? 0), to = +(process.argv[4] ?? 899), sub = process.argv[5] ? +process.argv[5] : 0;
  await renderFrames(from, to, sub);
} else if (mode === 'queue') {
  const from = +(process.argv[3] ?? 0), to = +(process.argv[4] ?? 899), startAt = +(process.argv[5] ?? from);
  await renderFrames(from, to, 0, true, startAt);
} else if (mode === 'encode') encode();
else console.log('usage: node tools/render.js frames [from] [to] [sub] | queue [from] [to] [start] | encode');
