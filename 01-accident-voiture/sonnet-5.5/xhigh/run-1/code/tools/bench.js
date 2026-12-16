// usage: node tools/bench.js T1,T2,.. N
const puppeteer = require('puppeteer-core'); const path = require('path');
(async () => {
  const Ts = process.argv[2].split(',').map(Number), N = +process.argv[3] || 1;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto('file://' + path.resolve(__dirname, '..', 'index.html') + '?aw=1920&ah=872&ow=1920&oh=1080');
  await p.waitForFunction('window.__ready||window.__error', { timeout: 300000 });
  for (const T of Ts) {
    const t0 = Date.now();
    await p.evaluate((T, N) => { window.renderFilmFrame(T, N, {}); }, T, N);
    console.log('T=' + T, 'N=' + N, ((Date.now() - t0) / 1000).toFixed(2) + 's');
  }
  await b.close();
})();
