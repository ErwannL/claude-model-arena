
'use strict';
/* ===== Mise en scène : chronologie, caméras, état du monde à chaque instant ===== */
const Film = {
  FPS: 30, DUR: 30,
  sunCol: [3.2, 1.85, 0.95],
  defaults() {
    return {
      exposure: 0.55, bloom: 0.10, god: 0.05, grain: 0.022, vig: 0.28, flare: 0.9, sat: 1.0, contrast: 1.0,
      tintLo: [0.93, 0.98, 1.08], tintHi: [1.06, 1.0, 0.93], fade: 1, dof: true, maxCoc: 14,
    };
  },
};
// ---- temps : film -> simulation (ralentis) ----
Film.rate = function (ts) {
  const h = Sim.tHit;
  const R = [[0, 1], [Sim.P.tIce - 0.35, 1], [Sim.P.tIce + 0.05, 0.7], [h - 0.45, 0.6], [h - 0.12, 0.2], [h + 0.30, 0.22], [h + 0.75, 0.85], [h + 1.1, 1.05], [Sim.tFirstGround - 0.5, 1.05], [Sim.tFirstGround - 0.05, 0.36],
    [Sim.tFirstGround + 0.5, 0.40], [Sim.tFirstGround + 0.9, 0.95], [Sim.tBig - 0.5, 0.95], [Sim.tBig - 0.1, 0.34], [Sim.tBig + 0.7, 0.36], [Sim.tBig + 1.3, 1.0], [99, 1]];
  return kf(ts, R, ease.io);
};
Film.buildTimeMap = function () {
  const dt = 1 / 480; const sim = [0], film = [0]; let ts = 0, T = 0;
  while (ts < 40) { const r = Film.rate(ts); T += dt / r; ts += dt; film.push(T); sim.push(ts); }
  Film._tm = { sim, film };
};
Film.simTime = function (T) { // T film (s) -> ts
  const m = Film._tm; const f = m.film; let lo = 0, hi = f.length - 1; if (T <= 0) return 0; if (T >= f[hi]) return m.sim[hi] + (T - f[hi]);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid] <= T) lo = mid; else hi = mid; }
  const u = (T - f[lo]) / (f[hi] - f[lo]); return m.sim[lo] + (m.sim[hi] - m.sim[lo]) * u;
};
Film.filmTime = function (ts) { const m = Film._tm; let lo = 0, hi = m.sim.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m.sim[mid] <= ts) lo = mid; else hi = mid; } return m.film[lo] + (ts - m.sim[lo]) * (m.film[lo + 1] - m.film[lo]) / (m.sim[lo + 1] - m.sim[lo]); };

Film.init = function () { Sim.build(); Particles.build(); const g = Sim.events.filter(e => e.kind === 'ground'); Sim.tFirstGround = g.length ? g[0].t : Sim.tHit + 3.5; const big = Sim.events.find(e => e.kind === 'wheel'); Sim.tBig = big ? big.t : Sim.tFirstGround + 1.4; Film.buildTimeMap(); const st = Sim.at(Sim.tCloud); Film.glowPos = [st.pos[0] + 6, -16, st.pos[2] + 2]; Film.tGlow = Film.filmTime(Sim.tCloud); };

// ---- caméras ----
function roadPt(th, s, h = 0) { const xz = roadXZ(th, s); return [xz[0], roadY(th) + h, xz[1]]; }
function lookRot(eye, target, fov, extra) { return Object.assign({ eye, target, fov, near: 0.15, far: 80000, roll: 0 }, extra || {}); }
function dofFor(cam, focusDist, fstop) { cam.focus = focusDist; cam.fstop = fstop; cam.focalMm = 18 / Math.tan(cam.fov * 0.5 * (RN.AW / RN.AH)); return cam; }

Film.debugChase = function (T, cfg) {
  const ts = Film.simTime(T); const c = Sim.at(ts);
  const cp = c.pos; const ang = cfg.az || 0.5;
  const eye = [cp[0] + Math.cos(ang) * cfg.d, cp[1] + cfg.h, cp[2] + Math.sin(ang) * cfg.d];
  return lookRot(eye, V3.add(cp, [0, 0.7, 0]), cfg.fov || 0.5);
};

// ---- aides de cadrage ----
function slopePt(th, s, h) { const xz = roadXZ(th, s); return [xz[0], H(xz[0], xz[1]) + h, xz[1]]; }
function carFrame(ts) { const c = Sim.at(ts); const f3 = Q.rot(c.q, [1, 0, 0]); let f = [f3[0], 0, f3[2]]; f = V3.norm(f); const r = [-f[1 - 1 + 2] * 0 - f[2], 0, f[0]]; return { c, pos: c.pos, f, r }; }
// direction de marche du véhicule (tangente de route), indépendante de l'orientation (le véhicule tourne en glissade)
function roadFrame(ts) { const c = Sim.at(ts); const th = Math.atan2(c.pos[2], c.pos[0]); const hd = roadHeading(th); const f = [Math.cos(hd), 0, Math.sin(hd)]; const r = [-f[2], 0, f[0]]; return { c, pos: c.pos, f, r, th }; }
function rel(F, a, b, c) { return [F.pos[0] + F.f[0] * a + F.r[0] * c, F.pos[1] + b, F.pos[2] + F.f[2] * a + F.r[2] * c]; }
function sm(u) { return u * u * (3 - 2 * u); }
function pathLerp(keys, T) { return spline(T, keys); }
function roadHeading(th) { const e = 1e-3, a = roadXZ(th, -1.75), b = roadXZ(th - e, -1.75); return Math.atan2(b[1] - a[1], b[0] - a[0]); }
function handheld(T, amp, seedOff) { // petit tremblé d'épaule
  const a = amp || 1; return [a * (0.5 * Math.sin(T * 2.3 + seedOff) + 0.3 * Math.sin(T * 5.9 + 2 * seedOff) + 0.2 * Math.sin(T * 11.3)), a * (0.5 * Math.sin(T * 2.9 + 1.3 + seedOff) + 0.3 * Math.sin(T * 6.7 + seedOff) + 0.2 * Math.sin(T * 13.1)), a * 0.5 * Math.sin(T * 1.7 + seedOff * 2)];
}
const SHOTS = [
  { t0: 0, t1: 5.4, name: 'aerial' }, { t0: 5.4, t1: 9.0, name: 'roadside' }, { t0: 9.0, t1: 11.8, name: 'tracking' }, { t0: 11.8, t1: 13.5, name: 'ice' },
  { t0: 13.5, t1: 16.6, name: 'slide' }, { t0: 16.6, t1: 21.0, name: 'flight' }, { t0: 21.0, t1: 23.5, name: 'fall' }, { t0: 23.5, t1: 30.01, name: 'after' },
];
Film.shotAt = function (T) { for (const s of SHOTS) if (T >= s.t0 && T < s.t1) return s; return SHOTS[SHOTS.length - 1]; };
Film.camera = function (T, opts) {
  if (opts && opts.chase) return Film.debugChase(T, opts.chase);
  if (opts && opts.fixed) return lookRot(opts.fixed.eye, opts.fixed.target, opts.fixed.fov || 0.9, { near: 0.5 });
  const sh = Film.shotAt(T); const u = (T - sh.t0) / (sh.t1 - sh.t0); const ts = Film.simTime(T); const F = roadFrame(ts); const hh = handheld(T, 1, 1.7);
  const car = F.c.pos; let cam;
  switch (sh.name) {
    case 'aerial': {
      const a = rad(24 + 30 * sm(u)), rho = 640 - 190 * sm(u), y = 70 + 40 * sm(u);
      const eye = [rho * Math.cos(a), y, rho * Math.sin(a)];
      const tg = V3.lerp([0, 175, 0], V3.add(car, [0, 3, 0]), sm(clamp((T - 1.2) / 4.2, 0, 1)));
      cam = lookRot(eye, tg, 0.60 - 0.22 * sm(u)); cam.focus = 300; break;
    }
    case 'roadside': {
      const th0 = 0.78; const eye = V3.add(slopePt(th0, 6.2, 0.9), V3.scale(hh, 0.02));
      const tg = V3.add(car, [0, 0.8, 0]); cam = lookRot(eye, tg, 0.16 + 0.05 * sm(u)); cam.fstop = 2.4; cam.focus = V3.len(V3.sub(tg, eye)); cam.shadowE = 40; break;
    }
    case 'tracking': {
      const k = sm(u); const eye = V3.add(rel(F, 3.4 - 2.2 * k, 0.85 + 0.1 * k, -4.4 + 0.9 * k), V3.scale(hh, 0.03));
      const tg = rel(F, 0.9, 0.62, 0); cam = lookRot(eye, tg, 0.50); cam.fstop = 2.0; cam.focus = V3.len(V3.sub(tg, eye)); cam.shadowE = 30; break;
    }
    case 'ice': {
      const th = W.thIce + 0.07; const eye = V3.add(roadPt(th, 0.2, 0.22 + 0.04 * u), V3.scale(hh, 0.01)); const tg = V3.add(car, [0, 0.5, 0]);
      cam = lookRot(eye, tg, 0.22 + 0.06 * u); cam.fstop = 2.2; cam.focus = V3.len(V3.sub(tg, eye)); cam.shadowE = 30; break;
    }
    case 'slide': {
      const k = sm(u); const ref = Sim.at(Sim.tHit - 0.1).pos; const sh = [SUN[0], SUN[2]]; const hl = Math.hypot(sh[0], sh[1]);
      const d = 36 - 6 * k; const ex = ref[0] - sh[0] / hl * d, ez = ref[2] - sh[1] / hl * d; const eye = [ex, H(ex, ez) + 6.5 + 1.0 * k, ez];
      const lag = Sim.at(Film.simTime(Math.max(0, T - 0.12))).pos; const tg = V3.add(V3.lerp(lag, ref, 0.15), [0, 1.0, 0]);
      cam = lookRot(V3.add(eye, V3.scale(hh, 0.03)), tg, 0.42 - 0.08 * k); cam.fstop = 3.0; cam.focus = V3.len(V3.sub(tg, eye)); cam.shadowE = 45; break;
    }
    case 'flight': case 'fall': {
      const cv = Object.assign({ dth: -0.40, rho: 245, y: 44, y1: 34, fov: 0.22, fov1: 0.27, lag: 0.10 }, (opts && opts.cv) || {});
      const k = sm(clamp((T - 16.6) / 8.0, 0, 1)); const hp = Sim.events.find(e => e.kind === 'rail'); const thH = Math.atan2(hp.pos[2], hp.pos[0]);
      const a = thH + cv.dth, rho = cv.rho + 12 * k, y = lerp(cv.y, cv.y1, k);
      const eye = V3.add([rho * Math.cos(a), y, rho * Math.sin(a)], V3.scale(hh, 0.04));
      const lag = Sim.at(Film.simTime(Math.max(0, T - cv.lag))).pos; const tg = V3.add(lag, [0, 0.6, 0]);
      cam = lookRot(eye, tg, lerp(cv.fov, cv.fov1, k)); cam.fstop = 3.4; cam.focus = V3.len(V3.sub(tg, eye)); cam.shadowE = 60; break;
    }
    default: {
      const k = sm(clamp((T - 26.0) / 3.2, 0, 1)); const az = 0.15, rho = 342, y = 58;
      const eye = [rho * Math.cos(az), y, rho * Math.sin(az)];
      const G = Film.glowPos; const d0 = V3.norm(V3.sub(G, eye)); const d1 = V3.norm([SUN[0], SUN[1] + 0.045, SUN[2]]);
      // slerp de direction
      const dot = clamp(V3.dot(d0, d1), -1, 1), om = Math.acos(dot); const kk = k;
      const dir = V3.norm(V3.add(V3.scale(d0, Math.sin((1 - kk) * om) / Math.sin(om)), V3.scale(d1, Math.sin(kk * om) / Math.sin(om))));
      cam = lookRot(V3.add(eye, V3.scale(hh, 0.03)), V3.madd(eye, dir, 100), 0.56 - 0.10 * kk); cam.shadowE = 40; cam.shadowFocusOverride = V3.madd(eye, dir, 60); break;
    }
  }
  if (cam.fstop) cam.focalMm = (36 / (2 * (RN.AW / RN.AH))) / Math.tan(cam.fov * 0.5);
  return cam;
};
Film.carState = function (T) {
  const ts = Film.simTime(T); const c = Sim.at(ts);
  const spin = c.spin;
  const wheels = [0, 1, 2, 3].map(i => ({ spin: spin[i], susp: 0 }));
  const st = { M: c.M, steer: c.steer, head: c.head, tail: c.tail, glassBreak: c.glassBreak, dents: c.dents, wheels, groundY: 0, paint: [0.50, 0.018, 0.016] };
  if (c.free) { wheels[0] = { free: Q.mat(c.free.q, c.free.pos) }; }
  return st;
};
Film.state = function (T, opts) {
  opts = opts || {};
  const cam = Film.camera(T, opts);
  const P = Object.assign(Film.defaults(), {});
  const car = Film.carState(T);
  const ts = Film.simTime(T); const cs = Sim.at(ts);
  const S = {
    time: T, sunCol: Film.sunCol, haze: 0.45,
    shadowFocus: V3.lerp(cs.pos, cam.target, 0.15), shadowE: opts.shadowE || 40,
    carBox: [cs.pos[0], cs.pos[2], cs.pos[1], 1], carFwd: [Math.cos(0), 0, 0, 0], glow: [0, 0, 0, 0], glow2: [0, 0, 0, 0],
    car, rail: [0, 0, 8, 0], ts,
  };
  if (cam.shadowFocusOverride) S.shadowFocus = cam.shadowFocusOverride;
  { const hp = Sim.events.find(e => e.kind === 'rail'); const th = Math.atan2(hp.pos[2], hp.pos[0]) - 0.075; S.rail = [th, sstep(Sim.tHit, Sim.tHit + 0.6, ts), 15, 0]; }
  { // lueur des phares sous la mer de nuages
    const g = sstep(0.0, 0.5, T - Film.tGlow) * (1 - sstep(1.2, 5.2, T - Film.tGlow)); const fl = 1 - 0.18 * Math.sin(T * 17.0) * Math.sin(T * 5.3);
    S.glow2 = [Film.glowPos[0], Film.glowPos[1], Film.glowPos[2], (opts.glowK || 1) * 5.5 * g * fl]; S.glow = S.glow2; }
  S.gsh = [Film.glowPos[0], Film.glowPos[2], 1100, 0.82 * sstep(18.5, 24.2, T) * (1 - sstep(27.8, 29.6, T))];
  P.fade = clamp(T / 1.1, 0, 1) * clamp((30 - T) / 1.4, 0, 1); P.fade = P.fade * P.fade * (3 - 2 * P.fade);
  { const f = Q.rot(cs.q, [1, 0, 0]); const l = Math.hypot(f[0], f[2]) || 1; S.carFwd = [f[0] / l, f[2] / l, 0, 0]; S.carBox[3] = clamp((cs.pos[1] - H(cs.pos[0], cs.pos[2]) + 0.4) < 1.5 ? 1 : 0, 0, 1); }
  return { cam, S, P };
};
