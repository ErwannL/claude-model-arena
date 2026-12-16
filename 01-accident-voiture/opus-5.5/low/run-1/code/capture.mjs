import { chromium } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
const [,, mode, out] = process.argv; // mode: "stills" or "video"
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', m => console.log('page:', m.text()));
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://127.0.0.1:8099/index.html?capture');
await page.waitForFunction('window.ready === true');
const grab = async t => { const d = await page.evaluate(t => { window.renderAt(t); return document.querySelector('canvas').toDataURL('image/jpeg', 0.93); }, t); return Buffer.from(d.split(',')[1], 'base64'); };
if (mode === 'stills') {
  for (const t of process.argv.slice(4).map(Number)) fs.writeFileSync(`${out}/s_${t}.jpg`, await grab(t));
} else {
  const ff = spawn('ffmpeg', ['-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','18','-preset','slow','-r','30','-movflags','+faststart', out], { stdio: ['pipe','inherit','inherit'] });
  for (let f = 0; f < 900; f++) { const b = await grab(f / 30); if (!ff.stdin.write(b)) await new Promise(r => ff.stdin.once('drain', r)); if (f % 100 == 0) console.log('frame', f); }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
await browser.close();
