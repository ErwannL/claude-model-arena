'use strict';
const Q_ = new URLSearchParams(location.search);
window.__ready = false;
window.boot = function () {
  const canvas = document.getElementById('c');
  const o = {};
  for (const k of ['aw', 'ah', 'ow', 'oh', 'shadowRes', 'bakeSize']) if (Q_.has(k)) o[k] = +Q_.get(k);
  try {
    RN.init(canvas, o);
    CarObj.init(); RailObj.init(); Film.init(); ParticleObj.init(); RN.objects.push(CarObj, RailObj, ParticleObj);
    window.__ready = true;
    console.log('prêt', JSON.stringify(RN.timing));
  } catch (e) { console.error('ERREUR init: ' + e.message + '\n' + e.stack); window.__error = e.message; }
};
// rendu d'une image fixe (aperçu / débogage)
window.renderStill = function (spec) {
  const cam = Object.assign({ eye: [0, 140, -300], target: [0, 60, 0], fov: rad(40), near: 0.2, far: 80000, roll: 0 }, spec.cam || {});
  if (spec.carAt) { const ca = spec.carAt; const th = ca.th, s = ca.s; const xz = roadXZ(th, s); const hd = roadHeading(th); ca.yaw = hd; ca.xz = xz;
    if (spec.rel) { const f = [Math.cos(hd), 0, Math.sin(hd)], r = [-Math.sin(hd), 0, Math.cos(hd)], y = roadY(th); const c0 = [xz[0], y, xz[1]];
      cam.eye = V3.add(V3.add(V3.madd(c0, f, spec.rel[0]), [0, spec.rel[1], 0]), V3.scale(r, spec.rel[2])); cam.target = V3.add(V3.madd(c0, f, spec.relT ? spec.relT[0] : 0), [0, spec.relT ? spec.relT[1] : 0.7, 0]); cam.target = V3.add(cam.target, V3.scale(r, spec.relT ? spec.relT[2] : 0)); } }
  const P = Object.assign(Film.defaults(), spec.post || {});
  const S = Object.assign(Film.sceneState(spec.T || 0, cam), spec.scene || {});
  if (spec.carAt) { const ca = spec.carAt; const th = ca.th, s = ca.s; const xz = roadXZ(th, s); const y = roadY(th); const q = Q.axis([0, 1, 0], -(ca.yaw)); S.car = TestCar(xz, y, ca.yaw); S.carBox = [xz[0], xz[1], y, 1]; S.carFwd = [Math.cos(ca.yaw), Math.sin(ca.yaw), 0, 0]; S.shadowFocus = [xz[0], y, xz[1]]; S.shadowE = 30; }
  const N = spec.N || 1; RN.prof = !!spec.profile; RN.profLog = []; RN.profT = performance.now();
  for (let k = 0; k < N; k++) {
    const jx = N > 1 ? (((k * 0.7548776662) % 1) - 0.5) : 0, jy = N > 1 ? (((k * 0.5698402909) % 1) - 0.5) : 0;
    RN.scenePass(cam, S, jx, jy);
    RN.accumulate(1 / N, k === 0);
  }
  RN.post(cam, S, P); RN.mark('post', null);
  RN.frameNo++; if (RN.prof) console.log(RN.profLog.join(' | '));
  const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
};

function TestCar(xz, y, yaw) {
  const q = Q.axis([0, 1, 0], -yaw); const M = Q.mat(q, [xz[0], y, xz[1]]);
  return { M, steer: 0, head: 1, tail: 1, groundY: y, wheels: [0, 1, 2, 3].map(i => ({ spin: i * 0.7 })), dents: [], glassBreak: 0 };
}

function roadHeading(th) { // sens de marche : theta décroissant
  const e = 1e-3, a = roadXZ(th, -1.75), b = roadXZ(th - e, -1.75); return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

// rendu d'une image du film : N sous-images avec obturateur (flou de mouvement) et jitter sous-pixel
window.renderFilmFrame = function (T, N, opts) {
  opts = opts || {}; const shutter = opts.shutter === undefined ? 0.5 : opts.shutter;
  let last;
  for (let k = 0; k < N; k++) {
    const u = N > 1 ? (k + 0.5) / N - 0.5 : 0; const sh0 = Film.shotAt(T); const Tk = Math.min(Math.max(T + u * shutter / Film.FPS, sh0.t0), sh0.t1 - 1e-4); // les sous-images ne franchissent jamais un raccord
    const st = Film.state(Tk, opts); last = st;
    const jx = N > 1 ? (((k * 0.7548776662 + 0.2) % 1) - 0.5) : 0, jy = N > 1 ? (((k * 0.5698402909 + 0.7) % 1) - 0.5) : 0;
    RN.scenePass(st.cam, st.S, jx, jy);
    RN.accumulate(1 / N, k === 0);
  }
  RN.post(last.cam, last.S, last.P); RN.frameNo = opts.frameNo !== undefined ? opts.frameNo : RN.frameNo + 1;
  const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
};

// lecture en temps réel (sur GPU) : index.html?play=1&aw=1280&ah=582&ow=1280&oh=720
// espace = pause · ←/→ = ∓2 s · R = recommencer · &n=3 pour un flou de mouvement par sous-images
if (Q_.has('play')) {
  window.addEventListener('load', () => {
    const wait = setInterval(() => { if (!window.__ready) return; clearInterval(wait); startPlayback(); }, 50);
  });
}
function startPlayback() {
  let T = 0, last = performance.now(), paused = false; const N = +(Q_.get('n') || 1);
  window.addEventListener('keydown', e => {
    if (e.code === 'Space') paused = !paused; if (e.code === 'ArrowRight') T = Math.min(29.9, T + 2);
    if (e.code === 'ArrowLeft') T = Math.max(0, T - 2); if (e.key === 'r' || e.key === 'R') T = 0;
  });
  (function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!paused) { T += dt; if (T >= 30) T = 0; }
    window.renderFilmFrame(T, N, { frameNo: Math.floor(T * 30) }); requestAnimationFrame(loop);
  })(performance.now());
}
