import * as THREE from '../vendor/three.module.min.js';
import { buildWorld, roadAt, roadPoint, H, Nrm, L, clamp, mix, sstep, mulberry32 } from './world.js';
import { buildCar, buildStag, glowSprite } from './actors.js';

const W = 1920, HH = 804;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, HH, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x78688c, 0.0021);
scene.add(new THREE.HemisphereLight(0x8fa2e0, 0x2c2a44, 1.15));
const sun = new THREE.DirectionalLight(0xff9a62, 1.7); scene.add(sun);
const camera = new THREE.PerspectiveCamera(35, W / HH, 0.1, 4000);

// ------------------------------------------------------------------ chronologie
const V0 = 16, S0 = 30, TSW = 14.5, THIT = 15.7, TEND = 25.6, D = THIT - TSW;
const WARP = [[0, 0], [14, 14], [15, 14.5], [17.4, 15.7], [20.4, 17.2], [23.6, 19.7], [26.6, 22.6], [30, 25.6]];
function warp(t) {
  for (let i = 1; i < WARP.length; i++) if (t <= WARP[i][0]) { const [a, b] = [WARP[i - 1], WARP[i]]; return mix(a[1], b[1], (t - a[0]) / (b[0] - a[0])); }
  return WARP[WARP.length - 1][1];
}

// ------------------------------------------------------------------ voiture : trajectoire avant l'impact
const UP = new THREE.Vector3(0, 1, 0);
function pathPose(tau) {
  let s, lat, yawR, steer = 0, pitchB = 0;
  if (tau <= TSW) { s = S0 + V0 * tau; lat = 1.7 + 0.07 * Math.sin(tau * 0.9); yawR = 0.01 * Math.sin(tau * 0.9 + 1); }
  else {
    const dt = tau - TSW, u = dt / D;
    s = S0 + V0 * TSW + V0 * dt - 3 * dt * dt / (2 * D); lat = 1.7 + 2.8 * u * u;
    const dlat = 2 * 2.8 * u / D, spd = V0 - 3 * u;
    yawR = Math.atan2(dlat, spd) + 0.34 * u * u; steer = Math.min(1, u * 1.6); pitchB = 0.04 * Math.min(1, u * 2);
  }
  const r = roadAt(s), psiT = Math.atan2(r.T.x, r.T.z);
  const p = r.p.clone().addScaledVector(r.R, lat); p.y += 0.06;
  const pitch = -Math.atan2(r.T.y, Math.hypot(r.T.x, r.T.z)) + pitchB;
  const e = new THREE.Euler(pitch, psiT - yawR, 0, 'YXZ'), q = new THREE.Quaternion().setFromEuler(e);
  return { p, q, s, lat, steer, psi: psiT - yawR, T: r.T, R: r.R };
}

// ------------------------------------------------------------------ simulation de l'accident (pénalités + intégration fixe)
const CORN = []; for (const x of [-0.88, 0.88]) for (const y of [-0.72, 0.72]) for (const z of [-2.05, 2.05]) CORN.push(new THREE.Vector3(x, y, z));
const COMY = 0.75; const ROLL = +(new URLSearchParams(location.search).get("roll") || 5.5);
const sim = { hz: 250, pos: [], quat: [], events: [] };
(function simulate() {
  const h0 = pathPose(THIT), h1 = pathPose(THIT - 0.01);
  const pos = h0.p.clone().add(new THREE.Vector3(0, COMY, 0).applyQuaternion(h0.q));
  const vel = h0.p.clone().sub(h1.p).multiplyScalar(100); vel.y += 2.6;
  const q = h0.q.clone();
  const dpsi = (h0.psi - h1.psi) * 100;
  const w = new THREE.Vector3(0, dpsi, 0).add(new THREE.Vector3(-1.3, 0, ROLL).applyQuaternion(q));
  const Ix = 1.56, Iy = 1.66, Iz = 0.42, K = 3000, C = 20, MU = 0.7;
  const dt = 1 / 1000, steps = Math.round((TEND - THIT) / dt);
  const r = new THREE.Vector3(), P = new THREE.Vector3(), vp = new THREE.Vector3(), n = new THREE.Vector3(), F = new THREE.Vector3(), tq = new THREE.Vector3(), a = new THREE.Vector3(), cr = new THREE.Vector3(), vt = new THREE.Vector3();
  const qi = new THREE.Quaternion(), dq = new THREE.Quaternion(), tb = new THREE.Vector3();
  let lastEv = -1;
  for (let k = 0; k <= steps; k++) {
    if (k % 4 === 0) { sim.pos.push(pos.clone()); sim.quat.push(q.clone()); }
    a.set(0, -9.8, 0); tq.set(0, 0, 0); let worst = 0, wp = null;
    for (const c of CORN) {
      r.copy(c).applyQuaternion(q); P.copy(pos).add(r);
      const dep = H(P.x, P.z) - P.y; if (dep <= 0) continue;
      Nrm(P.x, P.z, n);
      cr.crossVectors(w, r); vp.copy(vel).add(cr); const vn = vp.dot(n);
      const Fn = Math.max(0, K * dep - C * vn);
      F.copy(n).multiplyScalar(Fn);
      vt.copy(vp).addScaledVector(n, -vn); const sp = vt.length();
      if (sp > 1e-4) F.addScaledVector(vt, -Math.min(MU * Fn / sp, 40));
      a.add(F); tq.add(cr.crossVectors(r, F));
      if (vn < worst) { worst = vn; wp = P.clone(); }
    }
    const tau = THIT + k * dt;
    if (worst < -2.2 && tau - lastEv > 0.1) { sim.events.push({ tau, pos: wp, str: Math.min(1, -worst / 14) }); lastEv = tau; }
    qi.copy(q).invert(); tb.copy(tq).applyQuaternion(qi); tb.set(tb.x / Ix, tb.y / Iy, tb.z / Iz).applyQuaternion(q);
    vel.addScaledVector(a, dt); w.addScaledVector(tb, dt);
    vel.multiplyScalar(1 - 0.04 * dt); w.multiplyScalar(1 - 0.35 * dt);
    pos.addScaledVector(vel, dt);
    const wl = w.length(); if (wl > 1e-6) { dq.setFromAxisAngle(tb.copy(w).divideScalar(wl), wl * dt); q.premultiply(dq).normalize(); }
  }
})();
function simState(tau) {
  const f = clamp((tau - THIT) * sim.hz, 0, sim.pos.length - 1.001), i = Math.floor(f), u = f - i;
  const p = sim.pos[i].clone().lerp(sim.pos[i + 1], u), q = sim.quat[i].clone().slerp(sim.quat[i + 1], u);
  return { com: p, q };
}
export function carState(tau) {
  if (tau < THIT) { const ps = pathPose(tau); return { origin: ps.p, q: ps.q, com: ps.p.clone().add(new THREE.Vector3(0, COMY, 0).applyQuaternion(ps.q)), steer: ps.steer, ps }; }
  const st = simState(tau), origin = st.com.clone().sub(new THREE.Vector3(0, COMY, 0).applyQuaternion(st.q));
  return { origin, q: st.q, com: st.com, steer: 0 };
}
const HIT = pathPose(THIT), S_HIT = HIT.s;
const REST = carState(TEND); const REST_P = REST.com.clone();

const world = buildWorld(scene, { ax: HIT.p.x, az: HIT.p.z, bx: REST_P.x, bz: REST_P.z, r: 26 });
sun.position.copy(world.sunDir).multiplyScalar(100);
// ------------------------------------------------------------------ acteurs
const C = buildCar(); scene.add(C.car, C.shadow);
const stag = buildStag(); scene.add(stag.g);
const S_STAG = S_HIT + 8.5;
function stagState(tau) {
  let lat = -10, walking = false, dir = 1;
  if (tau < 7) lat = -10; else if (tau < 13.1) { lat = mix(-10, 0.9, (tau - 7) / 6.1); walking = true; }
  else if (tau < 24.4) lat = 0.9; else { lat = mix(0.9, -13, clamp((tau - 24.4) / 4.4, 0, 1)); walking = tau > 24.4; dir = -1; }
  const r = roadAt(S_STAG), p = r.p.clone().addScaledVector(r.R, lat);
  p.y = H(p.x, p.z) + 0.35 * (1 - sstep(4.4, 6.2, Math.abs(lat)));
  const psiR = Math.atan2(r.R.x * dir, r.R.z * dir), psiCar = Math.atan2(-r.T.x, -r.T.z);
  let psi = psiR; if (tau > 12.4 && tau < 24.2) psi = mix(psiR, psiCar, sstep(12.4, 13.5, tau));
  if (tau >= 24.2) psi = mix(psiCar, psiR, sstep(24.2, 25.0, tau));
  return { p, psi, walking, dist: tau * 1.8 };
}

// ------------------------------------------------------------------ particules (neige, étincelles, poussière de neige, vapeur)
const rnd = mulberry32(99);
const ptMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { uScale: { value: 1 } },
  vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aCol; varying float vA; varying vec3 vC; uniform float uScale;
    void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float z=-mv.z;
      gl_PointSize=clamp(aSize*uScale/max(z,.1),0.,90.); vA=aAlpha*(1.-smoothstep(70.,150.,z))*step(0.,z); vC=aCol; }`,
  fragmentShader: `varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.15,d); gl_FragColor=vec4(vC,vA*a); }`
});
function makeCloud(n) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const m = new THREE.Points(g, ptMat); m.frustumCulled = false; scene.add(m); return m;
}
const NFL = 5000, flakes = makeCloud(NFL), FB = [];
for (let i = 0; i < NFL; i++) FB.push([rnd() * 80, rnd() * 45, rnd() * 80, 0.6 + rnd() * 0.8, rnd() * 6.28]);
const fSize = flakes.geometry.attributes.aSize, fAl = flakes.geometry.attributes.aAlpha, fCol = flakes.geometry.attributes.aCol;
for (let i = 0; i < NFL; i++) { fSize.setX(i, 0.05 + rnd() * 0.07); fAl.setX(i, 0.5 + rnd() * 0.45); fCol.setXYZ(i, 0.92, 0.95, 1); }

const NFX = 1800, fx = makeCloud(NFX); const FX = []; // particules d'effet précalculées
{
  const rr = mulberry32(5);
  for (let i = 0; i < 160; i++) { // étincelles à l'impact
    const sp = 4 + rr() * 9, ang = (rr() - 0.5) * 2.2;
    const v = HIT.T.clone().multiplyScalar(sp * Math.cos(ang)).addScaledVector(HIT.R, sp * Math.sin(ang) * 0.6); v.y = 1 + rr() * 5;
    const p0 = roadPoint(S_HIT + 1.0, 4.4, 0.6);
    FX.push({ t0: THIT - 0.05 + rr() * 0.12, life: 0.5 + rr() * 0.7, p: p0, v, g: 9.8, s0: 0.1, s1: 0.05, col: [1, 0.55 + rr() * 0.3, 0.2], a: 1 });
  }
  for (const ev of sim.events) for (let i = 0; i < 45; i++) { // poussière de neige aux rebonds
    const v = new THREE.Vector3((rr() - 0.5) * 7, 1.5 + rr() * 5 * ev.str, (rr() - 0.5) * 7);
    FX.push({ t0: ev.tau + rr() * 0.05, life: 1.2 + rr() * 1.4, p: ev.pos.clone(), v, g: 2.5, s0: 0.5, s1: 2.0 + 2 * ev.str, col: [0.9, 0.93, 1], a: 0.38 * (0.4 + ev.str) });
  }
}
while (FX.length > NFX) FX.pop();
const fxS = fx.geometry.attributes.aSize, fxA = fx.geometry.attributes.aAlpha, fxC = fx.geometry.attributes.aCol, fxP = fx.geometry.attributes.position;
FX.forEach((f, i) => fxC.setXYZ(i, ...f.col));

const NST = 70, steam = makeCloud(NST); const sAl = steam.geometry.attributes.aAlpha, sSz = steam.geometry.attributes.aSize, sPos = steam.geometry.attributes.position, sCol = steam.geometry.attributes.aCol;
for (let i = 0; i < NST; i++) sCol.setXYZ(i, 0.82, 0.84, 0.9);

// ------------------------------------------------------------------ caméras
const shake = (t, a) => new THREE.Vector3(Math.sin(t * 2.3) + 0.5 * Math.sin(t * 5.1 + 1), Math.sin(t * 1.9 + 2) + 0.5 * Math.sin(t * 4.3), Math.sin(t * 2.1 + 4)).multiplyScalar(a);
const ease = u => u * u * (3 - 2 * u);
const SHOTS = [];
const shot = (t0, t1, fn) => SHOTS.push({ t0, t1, fn });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function onRoad(s, lat, h) { return roadPoint(s, lat, h); }
function groundAt(p, h) { return Math.max(p.y, H(p.x, p.z) + h); }

// A : plongée de drone vers la voiture, qui roule vers la lueur
shot(0, 5.5, (t, tau) => {
  const u = t / 5.5, e = ease(u), c = carState(tau), r = c.ps ? c.ps : pathPose(tau);
  const back = mix(150, 24, e), side = mix(80, 11, e), up = mix(90, 3.2, Math.pow(e, 1.4));
  const pos = c.origin.clone().addScaledVector(r.T, -back).addScaledVector(r.R, side); pos.y = c.origin.y + up; pos.y = Math.max(pos.y, H(pos.x, pos.z) + 2);
  const tg = c.origin.clone().addScaledVector(r.T, mix(35, 7, e)); tg.y += mix(2, 0.9, e);
  return { pos, tg, fov: mix(42, 34, e), sh: 0.02 };
});
// B1 : travelling latéral fixe, la voiture passe devant nous
shot(5.5, 8.7, (t, tau) => {
  const c = carState(tau), pos = onRoad(S0 + V0 * 8.05, -9.5, 1.1); pos.y = groundAt(pos, 1.0);
  const tg = c.origin.clone(); tg.y += 0.8;
  return { pos, tg, fov: mix(30, 24, (t - 5.5) / 3.2), sh: 0.01 };
});
// B2 : poursuite basse derrière la voiture
shot(8.7, 11.6, (t, tau) => {
  const c = carState(tau), r = c.ps, u = (t - 8.7) / 2.9;
  const pos = c.origin.clone().addScaledVector(r.T, -mix(6.5, 8.5, u)).addScaledVector(r.R, mix(0.9, -1.2, u)); pos.y += mix(0.95, 1.9, u);
  const tg = c.origin.clone().addScaledVector(r.T, 9); tg.y += 1.1;
  return { pos, tg, fov: 36, sh: 0.03 };
});
// C : vue du pare-brise, le cerf entre dans la lumière
shot(11.6, 13.4, (t, tau) => {
  const c = carState(tau), r = c.ps;
  const pos = c.origin.clone().addScaledVector(r.T, 0.9).addScaledVector(r.R, -0.4); pos.y += 1.2;
  const st = stagState(tau); const tg = st.p.clone(); tg.y += 1.3; tg.lerp(c.origin.clone().addScaledVector(r.T, 30).add(V(0, 1, 0)), 0.45);
  return { pos, tg, fov: 52, sh: 0.05 };
});
// D : gros plan du cerf, les yeux dans les phares
shot(13.4, 15.0, (t, tau) => {
  const u = (t - 13.4) / 1.6, r = roadAt(S_STAG), st = stagState(tau);
  const pos = st.p.clone().addScaledVector(r.T, -mix(6.2, 3.4, u)).addScaledVector(r.R, 0.9); pos.y += 1.35;
  const tg = st.p.clone().addScaledVector(r.T, -0.6); tg.y += 2.0;
  return { pos, tg, fov: mix(34, 26, u), sh: 0.012 };
});
// E : caméra fixe devant le point d'impact, ralenti
shot(15.0, 17.4, (t, tau) => {
  const pos = onRoad(S_HIT + 26, 5.5, 0.8); pos.y = groundAt(pos, 0.8);
  const c = carState(tau), tg = c.origin.clone(); tg.y += 0.8;
  return { pos, tg, fov: 30, sh: 0.012 };
});
// F : la voiture quitte la route et dégringole la pente (caméra au bord du vide)
shot(17.4, 20.4, (t, tau) => {
  const pos = onRoad(S_HIT - 10, 5.6, 2.2); pos.y = groundAt(pos, 2.0);
  const c = carState(tau), tg = c.com.clone();
  const u = (t - 17.4) / 3;
  return { pos, tg, fov: mix(46, 30, u), sh: 0.01 };
});
// G : caméra basse en contrebas, la carcasse glisse vers nous
const dirDown = REST_P.clone().sub(HIT.p).setY(0).normalize(), perp = new THREE.Vector3(-dirDown.z, 0, dirDown.x);
shot(20.4, 23.6, (t, tau) => {
  const pos = carState(19.2).com.clone().addScaledVector(dirDown, 7).addScaledVector(perp, 8); pos.y = H(pos.x, pos.z) + 1.3;
  const c = carState(tau), tg = c.com.clone();
  return { pos, tg, fov: 36, sh: 0.01 };
});
// H : orbite lente autour de l'épave retournée, roue qui tourne encore
shot(23.6, 26.2, (t, tau) => {
  const u = (t - 23.6) / 2.6, ang = mix(0.5, 1.7, ease(u)), rad = mix(9, 6.5, u);
  const pos = REST_P.clone().add(V(Math.sin(ang) * rad, 0, Math.cos(ang) * rad)); pos.y = H(pos.x, pos.z) + mix(1.0, 1.9, u);
  const tg = carState(tau).com.clone(); tg.y += 0.1;
  return { pos, tg, fov: 40, sh: 0.012 };
});
// I : grue qui s'élève, l'épave rapetisse dans la neige
shot(26.2, 28.2, (t, tau) => {
  const u = ease((t - 26.2) / 2.0);
  const p0 = REST_P.clone().addScaledVector(dirDown, 9).addScaledVector(perp, 4); p0.y = H(p0.x, p0.z) + 1.8;
  const p1 = REST_P.clone().addScaledVector(dirDown, 30).addScaledVector(perp, 6); p1.y = REST_P.y + 24;
  const pos = p0.lerp(p1, u); pos.y = Math.max(pos.y, H(pos.x, pos.z) + 2.5);
  const tg = REST_P.clone(); tg.y += 1.0;
  return { pos, tg, fov: mix(36, 30, u), sh: 0.006 };
});
// J : sur la route, le cerf à contre-jour dans la dernière lueur, puis il s'en va
shot(28.2, 30.1, (t, tau) => {
  const u = (t - 28.2) / 1.9;
  const pos = roadPoint(S_STAG - mix(15, 12.5, u), 1.4, 1.35); pos.y = groundAt(pos, 1.3);
  const st = stagState(tau), tg = st.p.clone(); tg.y += 1.55; tg.addScaledVector(roadAt(S_STAG).R, st.p.distanceTo(roadPoint(S_STAG, 0.9, 0)) * 0.0);
  return { pos, tg, fov: mix(30, 26, u), sh: 0.006 };
});

// ------------------------------------------------------------------ mise à jour d'une image
const grainC = document.getElementById('grain'), gctx = grainC.getContext('2d'), gimg = gctx.createImageData(480, 201);
const fadeEl = document.getElementById('fade'), titleEl = document.getElementById('title'), subEl = document.getElementById('sub');
const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();

function setTime(t) {
  const tau = warp(t);
  // caméra
  const sh = SHOTS.find(s => t >= s.t0 && t < s.t1) || SHOTS[SHOTS.length - 1];
  const o = sh.fn(t, tau); const sk = shake(t, o.sh);
  camera.position.copy(o.pos).add(sk.clone().multiplyScalar(5)); camera.fov = o.fov; camera.updateProjectionMatrix();
  camera.lookAt(o.tg.clone().add(sk)); camera.updateMatrixWorld();
  ptMat.uniforms.uScale.value = HH / (2 * Math.tan(THREE.MathUtils.degToRad(o.fov) / 2));
  world.sky.position.copy(camera.position);

  // voiture
  const cs = carState(tau);
  C.car.position.copy(cs.origin); C.car.quaternion.copy(cs.q);
  const rolled = tau < THIT ? (S0 + V0 * Math.min(tau, TSW) + (tau > TSW ? (tau - TSW) * 14 : 0)) / 0.34 : null;
  let spin;
  if (rolled !== null) spin = rolled; else { const dt = tau - THIT, w0 = 14, k = 0.55; spin = (S0 + V0 * TSW + 18) / 0.34 + w0 * (1 - Math.exp(-k * dt)) / k; }
  for (const w of C.wheels) { w.w.rotation.z = -spin; w.steer.rotation.y = w.front ? -cs.steer * 0.4 : 0; }
  // phares : s'éteignent par à-coups quand l'épave est immobile
  let lit = 1;
  if (tau > 22.6) { const f = Math.sin(tau * 31) * Math.sin(tau * 13.7 + 1); lit = f > -0.2 ? 1 : 0.15; }
  if (tau > 24.0) lit *= 1 - sstep(24.0, 24.6, tau) * 0.6 * (Math.sin(tau * 7) > 0.2 ? 1 : 0.2);
  if (tau > 24.6) lit *= 1 - sstep(24.6, 25.0, tau);
  const inC = t >= 11.6 && t < 13.4; C.lamps.forEach(l => l.h.visible = !inC); C.glows.slice(0, 2).forEach(g => g.visible = !inC);
  C.spots.forEach(s => s.intensity = 380 * lit); C.beams.forEach(b => b.material.opacity = 0.022 * lit);
  C.glows.slice(0, 2).forEach(g => g.material.opacity = lit); C.hlMat.color.setRGB(1, 0.95, 0.8).multiplyScalar(0.15 + 0.85 * lit);
  C.tail.intensity = 1.2 * (tau > 24.6 ? 1 - sstep(24.6, 25.2, tau) : 1);
  // ombre
  const sx = cs.origin.x, sz = cs.origin.z, sy = H(sx, sz) + 0.12; if (Math.abs(sy - cs.origin.y) < 6 || true) {
    C.shadow.position.set(sx, Math.max(sy, tau < THIT ? cs.origin.y + 0.03 : sy), sz);
    C.shadow.rotation.set(-Math.PI / 2, 0, 0); const eul = new THREE.Euler().setFromQuaternion(cs.q, 'YXZ'); C.shadow.rotation.z = eul.y + Math.PI;
    C.shadow.material.opacity = clamp(1 - (cs.origin.y - sy) / 12, 0, 1) * 0.9;
  }
  // glissière : écartée par le choc
  const dtH = tau - THIT, w = clamp(dtH / 0.35, 0, 1), we = w * w * (3 - 2 * w);
  for (const r of world.rails) {
    const dsn = Math.abs(r.s - (S_HIT + 1)), f = Math.max(0, 1 - dsn / 9) * we;
    r.grp.position.copy(r.base).addScaledVector(r.R, 2.4 * f); r.grp.position.y = r.base.y - 0.45 * f;
    r.grp.rotation.set(0, r.rotY, 0); if (f > 0) { r.grp.rotateZ(0.9 * f * (r.s > S_HIT ? 1 : -1) * 0.5); r.grp.rotateX(-0.5 * f); }
  }
  // cerf
  const ss = stagState(tau); stag.g.position.copy(ss.p); stag.g.rotation.y = ss.psi;
  const sw = ss.walking ? 1 : 0, ph = ss.dist * 2.2;
  stag.legs.forEach(l => { l.p.rotation.x = sw * Math.sin(ph + l.f * Math.PI) * 0.55; });
  const lowered = tau < 7 ? 0.55 : (tau < 12 ? 0.25 + 0.2 * Math.sin(tau * 2) : 0); // il broute, puis lève la tête
  stag.neckPivot.rotation.x = lowered * (tau > 12.4 && tau < 24.2 ? 0 : 1) + (tau >= 12.4 && tau < 24.2 ? -0.1 : 0);
  stag.headPivot.rotation.x = tau > 13.2 && tau < 24 ? -0.15 + 0.05 * Math.sin(tau * 3) : 0;
  // neige qui tombe
  const fp = fl => fl;
  for (let i = 0; i < NFL; i++) {
    const b = FB[i];
    const x = ((b[0] + 1.6 * tau + Math.sin(tau * 0.7 + b[4]) * 0.8 - camera.position.x) % 80 + 80) % 80 - 40 + camera.position.x;
    const y = ((b[1] - 1.7 * b[3] * tau - camera.position.y) % 45 + 45) % 45 - 22 + camera.position.y;
    const z = ((b[2] + 0.5 * tau - camera.position.z) % 80 + 80) % 80 - 40 + camera.position.z;
    flakes.geometry.attributes.position.setXYZ(i, x, y, z);
  }
  flakes.geometry.attributes.position.needsUpdate = true;
  // effets
  for (let i = 0; i < NFX; i++) {
    const f = FX[i]; if (!f) { fxA.setX(i, 0); continue; }
    const a = tau - f.t0; if (a < 0 || a > f.life) { fxA.setX(i, 0); continue; }
    const u = a / f.life;
    fxP.setXYZ(i, f.p.x + f.v.x * a * (1 - 0.3 * u), f.p.y + f.v.y * a - 0.5 * f.g * a * a, f.p.z + f.v.z * a * (1 - 0.3 * u));
    fxS.setX(i, mix(f.s0, f.s1, u)); fxA.setX(i, f.a * (1 - u) * Math.min(1, a * 12));
  }
  fxP.needsUpdate = fxS.needsUpdate = fxA.needsUpdate = true;
  // vapeur du capot
  const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(REST.q).setY(0).normalize(); const hood = REST.com.clone().addScaledVector(fw, 1.7).add(new THREE.Vector3(0, 0.2, 0));
  for (let i = 0; i < NST; i++) {
    const age = ((tau * 0.45 + i / NST) % 1), on = sstep(21.5, 23.0, tau) * (1 - sstep(25.0, 25.6, tau));
    const jx = Math.sin(i * 12.9) * 0.4, jz = Math.cos(i * 7.7) * 0.4;
    sPos.setXYZ(i, hood.x + jx + age * 1.2 * Math.sin(i), hood.y + age * 4.5, hood.z + jz + age * 0.8 * Math.cos(i));
    sSz.setX(i, mix(0.6, 3.2, age)); sAl.setX(i, on * 0.22 * Math.sin(Math.PI * age));
  }
  sPos.needsUpdate = sSz.needsUpdate = sAl.needsUpdate = true;
  renderer.render(scene, camera);
  // post : grain, titre, fondus
  const rg = mulberry32(Math.floor(t * 30) + 1), d = gimg.data;
  for (let i = 0; i < d.length; i += 4) { const v = 128 + (rg() - 0.5) * 70; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  gctx.putImageData(gimg, 0, 0);
  const fin = 1 - sstep(0, 1.1, t), fout = sstep(28.7, 30, t);
  fadeEl.style.opacity = Math.max(fin, fout).toFixed(3);
  titleEl.style.opacity = (sstep(1.0, 2.2, t) * (1 - sstep(4.0, 5.2, t))).toFixed(3);
  subEl.style.opacity = (sstep(1.6, 2.8, t) * (1 - sstep(4.0, 5.2, t))).toFixed(3);
}
window.setTime = setTime;
window.__info = { S_HIT, rest: REST_P.toArray(), events: sim.events.length, L, hitP: HIT.p.toArray() };
window.__car = t => { const c = carState(t); const u = new THREE.Vector3(0,1,0).applyQuaternion(c.q); return { com: c.com.toArray(), up: u.toArray() }; };
window.__cam = t => { setTime(t); return [camera.position.toArray(), camera.getWorldDirection(new THREE.Vector3()).toArray()]; };
window.__ready = true;
if (!location.search.includes('render')) { let t0 = performance.now(); (function loop() { setTime(((performance.now() - t0) / 1000) % 30); requestAnimationFrame(loop); })(); }
