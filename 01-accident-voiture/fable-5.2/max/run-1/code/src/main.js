// main.js — lecture en direct dans le navigateur, ou rendu image par image (?render) piloté par tools/render.mjs
import { Renderer } from './renderer.js';
import * as story from './story.js';

const q = new URLSearchParams(location.search);
const offline = q.has('render');
const scale = parseFloat(q.get('scale') || (offline ? '1' : '0.5'));
const W = Math.round(1920 * scale / 2) * 2, H = Math.round(1080 * scale / 2) * 2;
const canvas = document.getElementById('c'), hud = document.getElementById('hud'), bar = document.getElementById('bar');
const send = (path, body) => fetch(path, { method: 'POST', body }).catch(() => {});
const log = (...a) => { console.log(...a); if (offline) send('/log', a.join(' ')); };
window.addEventListener('error', e => { if (offline) send('/log', 'ERREUR ' + e.message + ' @ ' + e.filename + ':' + e.lineno); });
window.addEventListener('unhandledrejection', e => { if (offline) send('/log', 'REJET ' + (e.reason && e.reason.stack || e.reason)); });

function parseFrames(spec) {
  const out = [];
  for (const part of (spec || `0-${story.FRAMES - 1}`).split(',')) {
    const m = part.match(/^(\d+)-(\d+)(?::(\d+))?$/);
    if (m) { for (let f = +m[1]; f <= +m[2]; f += +(m[3] || 1)) out.push(f); } else out.push(+part);
  }
  return out;
}

async function main() {
  const cams = q.get('debug') ? q.get('debug').split(';').map(c => c.split(',').map(Number)) : null;
  const tws = q.get('tw') ? q.get('tw').split(';').map(Number) : [null];
  story.setDebug(cams ? cams[0] : null, tws[0], q.get('opts') || '');
  const R = new Renderer(canvas, story, { width: W, height: H, log });
  if (offline) {
    hud.style.display = 'none';
    const frames = parseFrames(q.get('frames')), samples = q.get('samples') ? +q.get('samples') : 0;
    if (cams && (cams.length > 1 || tws.length > 1)) {   // repérages : plusieurs caméras libres, une image chacune
      const n = Math.max(cams.length, tws.length);
      for (let j = 0; j < n; j++) {
        story.setDebug(cams[j % cams.length], tws[j % tws.length], q.get('opts') || '');
        R.renderFrame(frames[j % frames.length], { samples: samples || undefined });
        await send('/frame?i=' + j, await new Promise(r => canvas.toBlob(r, 'image/png')));
      }
      await send('/done', 'ok'); return;
    }
    for (const f of frames) {
      const t0 = performance.now();
      R.renderFrame(f, { samples: samples || undefined });
      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      await send('/frame?i=' + f, blob);
      log(`image ${f} : ${(performance.now() - t0).toFixed(0)} ms, ${R.lastN} sous-images`);
    }
    await send('/done', 'ok');
    return;
  }
  // lecture en direct : 1 à 4 sous-images selon ?samples, boucle sur 30 s ; clic = pause, flèches = navigation
  const samples = +(q.get('samples') || 1);
  let playing = true, t = +(q.get('t') || 0), last = performance.now();
  canvas.addEventListener('click', () => { playing = !playing; });
  addEventListener('keydown', e => { if (e.key === ' ') playing = !playing; if (e.key === 'ArrowRight') t += e.shiftKey ? 1 : 1 / 30; if (e.key === 'ArrowLeft') t -= e.shiftKey ? 1 : 1 / 30; });
  const loop = now => {
    const dt = (now - last) / 1000; last = now;
    if (playing) t += Math.min(dt, 0.1);
    t = ((t % story.DURATION) + story.DURATION) % story.DURATION;
    const f = Math.min(story.FRAMES - 1, Math.floor(t * story.FPS));
    const st = R.renderFrame(f, { samples });
    hud.textContent = `${t.toFixed(2)} s — image ${f} — plan ${st.shotName} — espace : pause, ← → : image par image`;
    bar.style.transform = `scaleX(${t / story.DURATION})`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
main().catch(e => { console.error(e); hud.textContent = String(e); if (offline) send('/log', 'EXCEPTION ' + (e.stack || e)).then(() => send('/done', 'err')); });
