// Rend une liste d'images précises en PNG sans perte (retouches de raccords).
// usage: node tools/render_png.js outDir f1,f2,...
const puppeteer = require('puppeteer-core'); const path = require('path'); const { spawnSync } = require('child_process'); const fs = require('fs');
const outDir = process.argv[2], frames = process.argv[3].split(',').map(Number); fs.mkdirSync(outDir, { recursive: true });
const W = 1920, H = 1080;
function Nfor(i) { const T = i / 30; return (T < 5.4 || T > 26) ? 4 : 6; }
(async () => {
  const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const p = await br.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto('file://' + path.resolve(__dirname, '..', 'index.html') + `?aw=${W}&ah=872&ow=${W}&oh=${H}`);
  await p.waitForFunction('window.__ready||window.__error', { timeout: 300000 });
  for (const i of frames) {
    const dataUrl = await p.evaluate(async (T, N, i, W, H) => {
      window.renderFilmFrame(T, N, { frameNo: i }); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(new Blob([px])); });
    }, i / 30, Nfor(i), i, W, H);
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    const raw = path.join(outDir, `f${String(i).padStart(5, '0')}.rgba`); fs.writeFileSync(raw, buf);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', raw, '-vf', 'vflip', path.join(outDir, `f${String(i).padStart(5, '0')}.png`)]);
    fs.unlinkSync(raw); console.log('frame', i, 'ok');
  }
  await br.close();
})();
