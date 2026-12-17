// L'heure dorée — point d'entrée.
// Chaque image est une fonction pure de son numéro : renderFrame(i) produit exactement la
// même image quel que soit l'ordre d'appel (c'est ce qui permet le rendu hors ligne,
// reprenable et parallélisable).
//   index.html              → lecture en temps réel (espace : pause, ←/→ : avance/recule)
//   index.html?offline=1    → mode piloté par tools/render.mjs
import * as THREE from 'three';
import { buildDrive } from './sim.js';
import { buildStage } from './stage.js';
import { buildShots, FPS, DURATION } from './shots.js';
import { Post, makeTitleTexture } from './post.js';
import { G } from './sky.js';
import { clamp } from './util.js';

const qs = new URLSearchParams(location.search);
const OFFLINE = qs.has('offline');
const W = +(qs.get('w') || (OFFLINE ? 1920 : 1280)), H = +(qs.get('h') || (OFFLINE ? 1080 : 720));
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.localClippingEnabled = true;
renderer.toneMapping = THREE.NoToneMapping;

const t0 = performance.now();
// Paramètres de la sortie de route, retenus après exploration (tools/simsearch.mjs).
export const DRIVE = { yawRate: 0.75, slip: 0.19, mu: 0.51, rest: 0.12, rollRate: -0.13, pitchRate: 0.36, drag: 0.7, muRoll: 0.27, muSide: 0.84, adrag: 0.7, susp: 2.5, ixx: 778, turn: 0.06, tree: false, simTime: 8 };
const drive = buildDrive({ ...DRIVE, ...(qs.get('drive') ? JSON.parse(qs.get('drive')) : {}) });
const stage = buildStage(renderer, drive);
const film = buildShots(stage);
const post = new Post(renderer, W, H);
post.u.tTitle.value = makeTitleTexture(W, H);
const camera = new THREE.PerspectiveCamera(40, W / H, 0.5, 40000);
console.log(`monde construit en ${((performance.now() - t0) / 1000).toFixed(1)} s`, JSON.stringify(stage.stats), JSON.stringify(drive.T));

const SUN_GOLD = new THREE.Vector3(-0.9954, 0.096, 0).normalize(), SUN_DUSK = new THREE.Vector3(-0.9984, 0.056, 0).normalize();
function setHFov(cam, hfov) { cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(hfov) / 2) / cam.aspect)); }
const _s = new THREE.Vector3(), _d = new THREE.Vector3();
function sunScreen(cam) {
  const fwd = cam.getWorldDirection(_d).dot(G.uSunDir.value);
  if (fwd <= 0.05) return null;
  _s.copy(cam.position).addScaledVector(G.uSunDir.value, 1000).project(cam);
  return new THREE.Vector3(_s.x * 0.5 + 0.5, _s.y * 0.5 + 0.5, THREE.MathUtils.smoothstep(fwd, 0.05, 0.5));
}
function applyCam(c, shot, jx = 0, jy = 0) {
  camera.position.copy(c.pos);
  if (c.quat) camera.quaternion.copy(c.quat); else { camera.up.set(0, 1, 0); camera.lookAt(c.look); }
  setHFov(camera, c.hfov); camera.near = c.near ?? 0.5; camera.far = 40000;
  camera.setViewOffset(W, H, jx, jy, W, H);      // décalage sous-pixel : anticrénelage temporel
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  stage.lights.update(c.focus || c.pos, c.radius || shot.radius || 120, shot.dusk || 0);
}
function setFilm(t, shot, jx, jy) {
  const dusk = shot.dusk || 0;
  G.uDusk.value = dusk; G.uSunDir.value.copy(dusk > 0 ? SUN_DUSK : SUN_GOLD);
  const Tw = shot.world(t), c = shot.cam(t, Tw);
  stage.setWorld(Tw, { pov: shot.pov, dusk, driver: shot.driver, wheel: c.wheel });
  stage.scene.environmentIntensity = shot.env ?? 1;       // contre-jour : moins de lumière d'ambiance sur la voiture
  applyCam(c, shot, jx, jy);
  return c;
}
const HALTON = [[0, 0], [0.25, -0.17], [-0.25, 0.17], [0.125, 0.39], [-0.375, -0.28], [0.375, 0.06], [-0.125, -0.39], [0.31, 0.28]];

const LOOK0 = { exposure: 1, bloom: 0.09, rays: 0.5, white: 0, bloomThreshold: 1.1 };
window.renderFrame = (i, opt = {}) => {
  const tc = clamp(i / FPS, 0, DURATION - 1e-3), sh = (opt.shutter ?? 0.5) / FPS;
  const mix = film.mixAt(tc);
  if (mix) {
    // fondu enchaîné : les sous-images sont réparties entre les deux plans, dans la proportion voulue
    const K = opt.k ?? 16, { a, b, u } = mix;
    const ca = setFilm(tc, a, 0, 0), sa = sunScreen(camera), cb = setFilm(tc, b, 0, 0), sb = sunScreen(camera);
    const la = { ...LOOK0, ...(ca.look2 || {}) }, lb = { ...LOOK0, ...(cb.look2 || {}) }, look = {};
    for (const key in LOOK0) look[key] = la[key] + (lb[key] - la[key]) * u;
    look.rays *= 0.35 + 0.65 * Math.abs(1 - 2 * u);
    Object.assign(look, { sunScreen: u < 0.5 ? sa : sb, seed: i, fade: film.fadeAt(tc), title: film.titleAt(tc) });
    post.render(K, (k) => {
      const useB = (((k * 7) % K) + 0.5) / K < u, j = HALTON[k % HALTON.length];
      setFilm(tc + (K > 1 ? ((k + 0.5) / K - 0.5) * sh : 0), useB ? b : a, K > 1 ? j[0] : 0, K > 1 ? j[1] : 0);
      return { scene: stage.scene, camera };
    }, look);
    return a.name + '→' + b.name;
  }
  const shot = film.shotAt(tc);
  const K = opt.k ?? (typeof shot.K === 'function' ? shot.K(tc) : shot.K);
  // paramètres d'image (exposition, halo, position du soleil à l'écran) pris à l'instant central
  const c0 = setFilm(tc, shot, 0, 0);
  const look = { ...(c0.look2 || {}), sunScreen: sunScreen(camera), seed: i, fade: film.fadeAt(tc), title: film.titleAt(tc) };
  post.render(K, (k) => {
    const t = clamp(tc + (K > 1 ? ((k + 0.5) / K - 0.5) * sh : 0), Math.max(0, shot.t0), shot.t1 - 1e-4);
    const j = HALTON[k % HALTON.length];
    setFilm(t, shot, K > 1 ? j[0] : 0, K > 1 ? j[1] : 0);
    return { scene: stage.scene, camera };
  }, look);
  return shot.name;
};

// Image fixe, caméra libre (mise au point des plans) : cam = [x,y,z, lx,ly,lz, hfov, rayon d'ombre, relatif]
window.renderStill = ({ cam, T = 0, k = 1, rel = false, pov = false, dusk = 0, driver = false }) => {
  G.uDusk.value = dusk; G.uSunDir.value.copy(dusk > 0 ? SUN_DUSK : SUN_GOLD);
  const s = stage.setWorld(T, { pov, dusk, driver });
  let p = new THREE.Vector3(cam[0], cam[1], cam[2]), l = new THREE.Vector3(cam[3], cam[4], cam[5]);
  if (cam[8] || rel) { p.applyQuaternion(s.quat).add(s.pos); l.applyQuaternion(s.quat).add(s.pos); }
  const c = { pos: p, look: l, hfov: cam[6] || 50, near: 0.3, focus: l, radius: cam[7] || 150 };
  post.render(k, () => { applyCam(c, { dusk }); return { scene: stage.scene, camera }; }, { sunScreen: null, seed: 1, exposure: 1 });
};
window.stage = stage; window.film = film; window.drive = drive;
// Chronologie pour la bande-son (tools/sound.mjs) : pour chaque image, l'instant monde, la vitesse
// de la voiture, sa distance à la caméra, sa position gauche-droite, le freinage.
window.timeline = () => {
  const out = { fps: FPS, duration: DURATION, cuts: film.cuts, T: drive.T, hitT: stage.hit.T, E1: stage.E1, Tdusk: stage.Tdusk, events: drive.events.map((e) => ({ T: e.T, s: e.s })), frames: [] };
  const st = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, d = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < FPS * DURATION; i++) {
    const t = i / FPS, shot = film.shotAt(t), Tw = shot.world(t), c = shot.cam(t, Tw), s = drive.state(Tw, st);
    camera.position.copy(c.pos); if (c.quat) camera.quaternion.copy(c.quat); else { camera.up.set(0, 1, 0); camera.lookAt(c.look); }
    d.copy(s.pos).sub(c.pos); const dist = d.length(); r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    out.frames.push([+Tw.toFixed(4), +(s.v || 0).toFixed(2), +dist.toFixed(2), +d.normalize().dot(r).toFixed(3), +(s.braking || 0).toFixed(2)]);
  }
  return out;
};
window.info = () => ({ T: drive.T, rest: stage.rest.pos.toArray(), hit: stage.hit, E1: stage.E1, cams: Object.fromEntries(Object.entries(film.cams).map(([k, v]) => [k, v.toArray()])), events: drive.events.map((e) => [+(e.T).toFixed(2), +e.s.toFixed(1)]), tree: stage.tree });
window.bench = (i, n = 2, opt = {}) => { const gl = renderer.getContext(), px = new Uint8Array(4); window.renderFrame(i, opt); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = performance.now(); for (let j = 0; j < n; j++) { window.renderFrame(i, opt); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; };
window.READY = true;

// ---------------------------------------------------------------- lecture en temps réel
if (!OFFLINE) {
  const hud = document.getElementById('hud');
  let playing = true, t = +(qs.get('t') || 0), last = performance.now();
  addEventListener('keydown', (e) => { if (e.code === 'Space') playing = !playing; if (e.code === 'ArrowRight') t += e.shiftKey ? 1 : 1 / FPS; if (e.code === 'ArrowLeft') t -= e.shiftKey ? 1 : 1 / FPS; });
  const loop = (now) => {
    if (playing) t += (now - last) / 1000; last = now;
    t = ((t % DURATION) + DURATION) % DURATION;
    const name = window.renderFrame(Math.floor(t * FPS), { k: 1 });
    hud.textContent = `${t.toFixed(2)} s — plan « ${name} » — espace : pause, ←/→ : image par image`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
