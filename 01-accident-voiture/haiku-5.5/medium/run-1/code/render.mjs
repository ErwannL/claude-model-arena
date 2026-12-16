// Rend la scène frame par frame dans Chrome et encode video.mp4 via ffmpeg (pipe PNG).
// Usage: node render.mjs [--qa]   (--qa : n'écrit que quelques images de contrôle)
import { createRequire } from 'module';
import { mkdirSync, writeFileSync } from 'fs';
import { spawn } from 'child_process';
import { pathToFileURL } from 'url';

const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');

const dir = '/home/claude/cinematic';
const qa = process.argv.includes('--qa');
const QA_FRAMES = [30, 120, 240, 330, 480, 495, 510, 540, 600, 690, 780, 840];
mkdirSync(dir + '/qa', { recursive: true });

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
await page.goto(pathToFileURL(dir + '/index.html').href);
await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
const N = await page.evaluate(() => window.FRAMES);

const outFile = dir + '/video.mp4';
const ff = qa ? null : spawn('ffmpeg', [
  '-y', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(30), '-c:v', 'png', '-i', '-',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
  '-r', '30', '-movflags', '+faststart', outFile,
], { stdio: ['pipe', 'inherit', 'inherit'] });

const frames = qa ? QA_FRAMES : [...Array(N).keys()];
const t0 = Date.now();
for (const f of frames) {
  const url = await page.evaluate((i) => window.frame(i), f);
  const buf = Buffer.from(url.split(',')[1], 'base64');
  if (qa) {
    writeFileSync(`${dir}/qa/f${String(f).padStart(4, '0')}.png`, buf);
  } else {
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 60 === 0) console.log(`frame ${f}/${N} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
}
if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); console.log('done', outFile); }
await browser.close();
