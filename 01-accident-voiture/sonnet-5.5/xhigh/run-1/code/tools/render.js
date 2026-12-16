// Rend les images [a,b) en 1920x1080 et les encode directement dans un segment mp4 (x264).
// usage: node tools/render.js a b out.mp4 [Nmul]
const puppeteer = require('puppeteer-core'); const path = require('path'); const { spawn } = require('child_process'); const fs = require('fs');
const a = +process.argv[2], b = +process.argv[3], out = process.argv[4], nmul = +(process.argv[5] || 1);
const W = 1920, H = 1080;
function Nfor(i) { const T = i / 30; const n = (T < 5.4 || T > 26) ? 4 : 6; return Math.max(2, Math.round(n * nmul)); }
(async () => {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', '30', '-i', '-',
    '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '13', '-g', '30', '-bf', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-x264-params', 'aq-mode=3:aq-strength=0.9', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise(r => ff.on('close', r));
  const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const p = await br.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto('file://' + path.resolve(__dirname, '..', 'index.html') + `?aw=${W}&ah=872&ow=${W}&oh=${H}`);
  await p.waitForFunction('window.__ready||window.__error', { timeout: 300000 });
  const err = await p.evaluate('window.__error'); if (err) { console.log('INIT ERROR', err); process.exit(1); }
  const t00 = Date.now();
  for (let i = a; i < b; i++) {
    const T = i / 30; const N = Nfor(i);
    const dataUrl = await p.evaluate(async (T, N, i, W, H) => {
      window.renderFilmFrame(T, N, { frameNo: i });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(new Blob([px])); });
    }, T, N, i, W, H);
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    if (buf.length !== W * H * 4) { console.log('bad size', buf.length); process.exit(2); }
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((i - a) % 10 === 0) console.log(`[${a}-${b}] frame ${i} N=${N}  ${((Date.now() - t00) / 1000 / (i - a + 1)).toFixed(2)} s/frame`);
  }
  ff.stdin.end(); await done; await br.close(); console.log(`[${a}-${b}] OK ${out}`);
})();
