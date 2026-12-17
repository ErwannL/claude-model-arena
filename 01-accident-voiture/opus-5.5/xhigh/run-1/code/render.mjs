// Rendu final : node render.mjs  →  out/video.mp4 (1920x1080, 30 images/s, H.264 + AAC)
// Chaque image est calculée par le navigateur (WebGL), lue pixel par pixel puis envoyée à ffmpeg.
// Le rendu se fait par segments de 30 images et reprend là où il s'est arrêté.
// Variables : W, H (taille), WORKERS (navigateurs en parallèle), OUT (dossier de sortie).
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const W = +(process.env.W || 1920), H = +(process.env.H || 1080);
const FPS = 30, N = 900, SEG = 30;
const WORKERS = +(process.env.WORKERS || 2);
const OUT = path.resolve(process.env.OUT || 'out'), SEGD = path.join(OUT, 'seg');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
fs.mkdirSync(SEGD, { recursive: true });

// changements de plan (les sous-images du flou ne les traversent jamais)
const CUTS = [5.0, 9.0, 13.0, 17.36, 24.2];
// nombre de sous-images par image : flou de mouvement là où ça bouge vite
function subframes(t) {
  if (t >= 5.0 && t < 9.0) return 3;      // travelling le long de la voiture
  if (t >= 9.0 && t < 13.0) return 2;     // poursuite qui s'élève
  if (t >= 16.8 && t < 17.6) return 2;    // secousse, coup de volant
  if (t >= 21.3 && t < 24.2) return 3;    // choc et tonneaux en temps réel
  return 1;
}

const segName = (s) => path.join(SEGD, `s${String(s).padStart(3, '0')}.mkv`);
const todo = [];
for (let s = 0; s < N / SEG; s++) if (!fs.existsSync(segName(s))) todo.push(s);
console.log(`${todo.length} segments à rendre, ${WORKERS} navigateur(s)`);

const srv = await serve(path.resolve('web'));
const url = `http://127.0.0.1:${srv.address().port}/index.html?capture=1&w=${W}&h=${H}`;
const T0 = Date.now();
let done = N / SEG - todo.length;

async function openPage() {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  await p.goto(url);
  await p.waitForFunction('window.CINE && window.CINE.ready', null, { timeout: 300000 });
  return { b, p };
}

async function worker(id) {
  if (!todo.length) return;
  const { b, p } = await openPage();
  while (todo.length) {
    const s = todo.shift();
    const tmp = segName(s).replace('.mkv', '.tmp.mkv');
    // segment intermédiaire sans perte ; l'encodage final se fait à la fin
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
      '-vf', 'vflip', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv444p', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
    const closed = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg a échoué : ' + c)))));
    for (let f = s * SEG; f < (s + 1) * SEG; f++) {
      const t = f / FPS;
      const b64 = await p.evaluate(([t, n, cuts]) => window.CINE.capture(t, n, cuts), [t, subframes(t), CUTS]);
      if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await closed;
    fs.renameSync(tmp, segName(s));
    done++;
    const el = (Date.now() - T0) / 1000;
    console.log(`[${id}] segment ${s} prêt — ${done}/${N / SEG} — ${el.toFixed(0)} s écoulées`);
  }
  await b.close();
}

await Promise.all(Array.from({ length: WORKERS }, (_, i) => worker(i)));

// bande-son (Web Audio hors ligne, dans le navigateur)
const wav = path.join(OUT, 'son.wav');
if (!fs.existsSync(wav)) {
  const { b, p } = await openPage();
  const b64 = await p.evaluate(() => window.CINE.audioWav());
  fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
  await b.close();
}
srv.close();

// assemblage + encodage final
const list = path.join(OUT, 'segments.txt');
fs.writeFileSync(list, Array.from({ length: N / SEG }, (_, s) => `file '${segName(s)}'`).join('\n') + '\n');
const video = path.join(OUT, 'video.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-i', wav,
  '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'film', '-pix_fmt', 'yuv420p',
  '-r', String(FPS), '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-t', String(N / FPS), video], { stdio: 'inherit' });
console.log('terminé :', video, `${((Date.now() - T0) / 60000).toFixed(1)} min`);
