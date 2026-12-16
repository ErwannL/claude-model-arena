// Ordonnanceur : rend les 900 images par segments, W processus en parallèle. Reprend là où il s'est arrêté.
// usage: node tools/run_all.js [workers=3] [chunk=60] [total=900]
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path');
const W = +(process.argv[2] || 3), C = +(process.argv[3] || 60), TOT = +(process.argv[4] || 900);
const dir = path.resolve(__dirname, '..', 'chunks'); fs.mkdirSync(dir, { recursive: true });
const jobs = []; for (let a = 0; a < TOT; a += C) jobs.push([a, Math.min(TOT, a + C)]);
let next = 0, running = 0;
function name(a) { return path.join(dir, 'seg_' + String(a).padStart(3, '0') + '.mp4'); }
function launch() {
  while (running < W && next < jobs.length) {
    const [a, b] = jobs[next++]; const out = name(a);
    if (fs.existsSync(out + '.ok')) { console.log('skip', a, b); continue; }
    running++; const tmp = out + '.part.mp4';
    const ch = spawn('node', [path.join(__dirname, 'render.js'), a, b, tmp], { stdio: ['ignore', 'pipe', 'pipe'] });
    ch.stdout.on('data', d => process.stdout.write(d)); ch.stderr.on('data', d => process.stdout.write('[err] ' + d));
    ch.on('close', code => { running--; if (code === 0 && fs.existsSync(tmp)) { fs.renameSync(tmp, out); fs.writeFileSync(out + '.ok', ''); console.log('DONE', a, b); } else console.log('FAILED', a, b, code); launch(); if (!running && next >= jobs.length) console.log('ALL FINISHED'); });
  }
  if (!running && next >= jobs.length) console.log('ALL FINISHED');
}
launch();
