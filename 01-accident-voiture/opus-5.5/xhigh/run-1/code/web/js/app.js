// Lecture en temps réel (avec le son) ou rendu image par image (?capture=1).
import { init, FPS, DURATION } from './main.js';
import { Director } from './director.js';

const params = new URLSearchParams(location.search);
const capture = params.has('capture');
const W = +(params.get('w') || 1920), Hh = +(params.get('h') || 1080);
const canvas = document.getElementById('c');

const ctx = await init({ width: W, height: Hh, canvas });
const director = new Director(ctx);
if (params.get('hide')) director.hide = params.get('hide').split(',');
const gl = ctx.renderer.getContext();
let pixels = null, acc = null;
const b64 = (u8) => { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); };

window.CINE = {
  ready: true, FPS, DURATION,
  // rend l'image n (t = n / FPS) ; motion blur par sous-images si demandé
  async frame(t) { director.render(t); return true; },
  debug(cam, at, t, fov) { director.render(t, { cam, at, fov }); return true; },
  // pixels bruts RGBA en base64 (lus dans le framebuffer)
  pixels() {
    if (!pixels) pixels = new Uint8Array(W * Hh * 4);
    gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < pixels.length; i += CH) s += String.fromCharCode.apply(null, pixels.subarray(i, i + CH));
    return btoa(s);
  },
  // image finale : moyenne de n sous-images sur un obturateur à 180° (flou de mouvement),
  // sans jamais traverser un changement de plan ; renvoie les pixels RGBA en base64
  capture(t, n = 1, cuts = []) {
    if (!pixels) pixels = new Uint8Array(W * Hh * 4);
    if (n <= 1) { director.render(t); gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return b64(pixels); }
    if (!acc) acc = new Uint16Array(W * Hh * 4);
    acc.fill(0);
    const next = cuts.find(c => c > t) ?? Infinity;
    director.grainT = t;
    for (let k = 0; k < n; k++) {
      const ts = Math.min(t + (k / n) * 0.5 / FPS, next - 1e-4);
      director.render(ts);
      gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      for (let i = 0; i < acc.length; i++) acc[i] += pixels[i];
    }
    director.grainT = null;
    for (let i = 0; i < acc.length; i++) pixels[i] = Math.round(acc[i] / n);
    return b64(pixels);
  },
  director,
  async audioWav() {
    const { renderSoundtrack, wavBytes } = await import('./audio.js');
    const bytes = wavBytes(await renderSoundtrack());
    let s = ''; const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  },
};

const ui = document.getElementById('ui');
if (capture) ui.classList.add('hidden');
else {
  document.getElementById('msg').textContent = 'cliquer pour lancer (son)';
  director.render(0);
  ui.addEventListener('click', async () => {
    ui.classList.add('hidden');
    const { playAudio } = await import('./audio.js');
    const start = await playAudio();
    const loop = () => {
      const t = Math.min(start(), DURATION - 1e-3);
      director.render(t);
      if (t < DURATION - 1e-3) requestAnimationFrame(loop); else { ui.classList.remove('hidden'); document.getElementById('msg').textContent = 'cliquer pour revoir'; }
    };
    loop();
  }, { once: false });
}
