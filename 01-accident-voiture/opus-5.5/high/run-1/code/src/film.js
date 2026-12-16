// LE PASSAGE — 30 secondes, une route de col, une nuit de neige.
// Tout est généré ici : relief, route, forêt, voiture, cerf, neige, lumière.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const QS = new URLSearchParams(location.search);
const SCALE = parseFloat(QS.get('scale') || '1');
const W = Math.round(1920 * SCALE), H = Math.round(1080 * SCALE), FPS = parseFloat(QS.get('fps') || '30'), DURATION = 30;

/* ------------------------------------------------------------------ outils */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const bump = (x, a, b) => (x <= a || x >= b) ? 0 : Math.sin(Math.PI * (x - a) / (b - a));
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(ix, iy) { let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= 0.5; } return s; }
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ------------------------------------------------------------- le relief */
// Un versant : la montagne monte vers -x, la vallée est vers +x, le col vers -z.
function natural(x, z) {
  let h = 0.00045 * (x - 260) ** 2;
  h += -0.035 * z;
  h += 0.0024 * Math.max(0, x - 520) ** 2;
  h += 0.0016 * Math.max(0, -x - 350) ** 2;
  h += 55 * (fbm(x / 380 + 3.1, z / 380 - 1.7, 4) - 0.5);
  return h;
}
function naturalDetail(x, z) { return natural(x, z) + 5 * (fbm(x / 45, z / 45, 3) - 0.5); }

/* ---------------------------------------------------------------- la route */
const ctrl = [
  [150, 900], [135, 760], [95, 640], [70, 520], [78, 400], [100, 280], [104, 170],
  [72, 60], [10, -20], [-50, -110], [-62, -230], [-30, -350], [20, -460], [30, -580], [-10, -720], [-50, -860],
];
const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => V3(x, 0, z)), false, 'centripetal');
const ROAD_LEN = curve.getLength();
const RN = Math.round(ROAD_LEN / 0.5);
const RSTEP = ROAD_LEN / RN;
const rp = curve.getSpacedPoints(RN);
const RX = new Float32Array(RN + 1), RZ = new Float32Array(RN + 1), RY = new Float32Array(RN + 1);
const TX = new Float32Array(RN + 1), TZ = new Float32Array(RN + 1);
for (let i = 0; i <= RN; i++) { RX[i] = rp[i].x; RZ[i] = rp[i].z; }
for (let i = 0; i <= RN; i++) {
  const a = Math.max(0, i - 1), b = Math.min(RN, i + 1);
  const dx = RX[b] - RX[a], dz = RZ[b] - RZ[a], l = Math.hypot(dx, dz);
  TX[i] = dx / l; TZ[i] = dz / l;
}
{ // hauteur de la route : le relief lissé (pente douce)
  const raw = new Float32Array(RN + 1);
  for (let i = 0; i <= RN; i++) raw[i] = natural(RX[i], RZ[i]);
  let cur = raw;
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float32Array(RN + 1), R = 110;
    for (let i = 0; i <= RN; i++) {
      let s = 0, n = 0;
      for (let k = -R; k <= R; k += 2) { const j = clamp(i + k, 0, RN); s += cur[j]; n++; }
      out[i] = s / n;
    }
    cur = out;
  }
  for (let i = 0; i <= RN; i++) RY[i] = cur[i] - 1.5;
}
function roadAt(d) {
  const f = clamp(d / RSTEP, 0, RN - 1e-4), i = Math.floor(f), u = f - i;
  const x = lerp(RX[i], RX[i + 1], u), z = lerp(RZ[i], RZ[i + 1], u), y = lerp(RY[i], RY[i + 1], u);
  let tx = lerp(TX[i], TX[i + 1], u), tz = lerp(TZ[i], TZ[i + 1], u); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  return { x, y, z, tx, tz, rx: -tz, rz: tx };
}
const roadY = d => roadAt(d).y;
function roadPoint(d, sd, h = 0) { const r = roadAt(d); return V3(r.x + r.rx * sd, r.y + h, r.z + r.rz * sd); }
// grille d'accélération
const GCELL = 25, grid = new Map();
const gkey = (cx, cz) => cx * 100003 + cz;
for (let i = 0; i <= RN; i++) {
  const k = gkey(Math.floor(RX[i] / GCELL), Math.floor(RZ[i] / GCELL));
  let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
}
function roadQuery(x, z) {
  const cx = Math.floor(x / GCELL), cz = Math.floor(z / GCELL);
  let best = -1, bd = 1e18;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = grid.get(gkey(cx + i, cz + j)); if (!a) continue;
    for (const k of a) { const dx = x - RX[k], dz = z - RZ[k], dd = dx * dx + dz * dz; if (dd < bd) { bd = dd; best = k; } }
  }
  if (best < 0) return null;
  const dx = x - RX[best], dz = z - RZ[best];
  return { d: best * RSTEP + dx * TX[best] + dz * TZ[best], sd: dx * (-TZ[best]) + dz * TX[best], i: best };
}
let DIP = null;
function terrainH(x, z) {
  let nat = naturalDetail(x, z) + 0.12 * (vnoise(x * 0.6, z * 0.6) - 0.5);
  const q = roadQuery(x, z);
  let shelfW = 0, shelfH = 0;
  if (DIP) {
    const dist = Math.hypot(x - DIP.x, z - DIP.z) + 3 * (vnoise(x / 8, z / 8) - 0.5);
    const mask = q ? smooth(6.0, 12.5, Math.abs(q.sd)) : 1;
    shelfW = smooth(DIP.rOut, DIP.rIn, dist) * mask;
    shelfH = DIP.h + (x - DIP.x) * DIP.gx + (z - DIP.z) * DIP.gz + 0.25 * (fbm(x / 12, z / 12, 2) - 0.5);
    nat = lerp(nat, shelfH, smooth(DIP.rOut, DIP.rIn, dist));
  }
  if (!q) return nat;
  const a = Math.abs(q.sd);
  if (a >= 22) return nat;
  const ry = roadY(clamp(q.d, 0, ROAD_LEN));
  const bank = 0.72 * Math.exp(-(((a - 5.7) / 0.85) ** 2)) + 0.22 * smooth(4.1, 5.3, a) + 0.05 * (vnoise(x * 1.3, z * 1.3) - 0.5) * smooth(4.5, 6, a);
  const w = smooth(6.6, 21, a);
  return lerp(lerp(ry - 0.03 + bank, nat, w), shelfH, shelfW);
}
function terrainNormal(x, z) {
  const e = 0.6;
  const hx = terrainH(x + e, z) - terrainH(x - e, z), hz = terrainH(x, z + e) - terrainH(x, z - e);
  return V3(-hx, 2 * e, -hz).normalize();
}

/* ------------------------------------------------- le virage de l'accident */
let dCurve = 0;
{ // le virage à gauche le plus serré entre 650 m et 1300 m
  let best = 0;
  for (let i = Math.floor(650 / RSTEP); i < Math.floor(1300 / RSTEP); i++) {
    const a = Math.max(0, i - 20), b = Math.min(RN, i + 20);
    const cross = TX[a] * TZ[b] - TZ[a] * TX[b]; // >0 : virage à droite (repère x droite, z vers le bas)
    const left = -cross;
    if (left > best) { best = left; dCurve = i * RSTEP; }
  }
}
const D_SW = dCurve - 26;           // début de l'embardée
const HALF_W = 0.86, H_LOW = 0.62, H_TOP = 0.8, ROLL_YAW = -0.3;
const V0 = 21, S_BRAKE = 12.15, DEC = 3.4, S_SW = 13.0, S_EXIT = 14.2, S_REST = 16.4;
const dBrake0 = V0 * S_BRAKE, dSw0 = dBrake0 + V0 * (S_SW - S_BRAKE) - 0.5 * DEC * (S_SW - S_BRAKE) ** 2;
const D_START = D_SW - dSw0;
const vSw = V0 - DEC * (S_SW - S_BRAKE);
const D_DEER = D_SW + 27, SD_DEER = 1.2;

function preState(s) { // (d, sd, yawRel, speed)
  if (s < S_BRAKE) return { d: D_START + V0 * s, sd: 1.75, yaw: 0, v: V0 };
  if (s < S_SW) { const t = s - S_BRAKE; return { d: D_START + dBrake0 + V0 * t - 0.5 * DEC * t * t, sd: 1.75, yaw: 0.015 * Math.sin(t * 9), v: V0 - DEC * t }; }
  const t = Math.min(s, S_EXIT) - S_SW;
  const d = D_SW + vSw * t - 0.5 * 2.2 * t * t;
  const late = Math.max(0, t - 0.32) / (S_EXIT - S_SW - 0.32);
  const sd = 1.75 - 1.9 * bump(t, 0, 0.85) + (5.0 - 1.75) * late * late;
  return { d, sd, yaw: null, v: vSw - 2.2 * t, t };
}
// Vecteur de sortie
const EXIT = (() => {
  const e = 0.01, a = preState(S_EXIT - e), b = preState(S_EXIT - 2 * e);
  const pa = roadPoint(a.d, a.sd), pb = roadPoint(b.d, b.sd);
  const vel = pa.clone().sub(pb).divideScalar(e); vel.y = 0;
  const speed = vel.length(); const D = vel.normalize();
  const r = roadAt(a.d);
  const psiT = Math.atan2(-r.tz, r.tx), psiD = Math.atan2(-D.z, D.x);
  let yawRel = psiD - Math.PI / 2 - psiT; while (yawRel > Math.PI) yawRel -= 2 * Math.PI; while (yawRel < -Math.PI) yawRel += 2 * Math.PI;
  return { P: pa, D, speed, psiF: psiD - Math.PI / 2, yawRel };
})();
{ // une clairière en contrebas du virage, où la voiture finit sa course
  const psi = EXIT.psiF + ROLL_YAW, F = V3(Math.cos(psi), 0, -Math.sin(psi));
  const L = EXIT.speed * (S_REST - S_EXIT) / 2.0 * 0.92;
  const c = EXIT.P.clone().addScaledVector(EXIT.D, L + 3).addScaledVector(F, 7);
  DIP = { x: c.x, z: c.z, rIn: 15, rOut: 30, h: EXIT.P.y - H_LOW - 3.6, gx: EXIT.D.x * -0.04, gz: EXIT.D.z * -0.04 };
}
const L_ROLL = EXIT.speed * (S_REST - S_EXIT) / 2.0 * 0.92;
function rollPhase(s) {
  const p = clamp((s - S_EXIT) / (S_REST - S_EXIT), 0, 1);
  const g = 1 - (1 - p) ** 2;
  return { p, g };
}
const REST_P = EXIT.P.clone().addScaledVector(EXIT.D, L_ROLL);
const HERO_F = V3(Math.cos(EXIT.psiF + ROLL_YAW), 0, -Math.sin(EXIT.psiF + ROLL_YAW));
const HERO_TREE = REST_P.clone().addScaledVector(EXIT.D, HALF_W + 0.5).addScaledVector(HERO_F, 0.4);
const REST_N = terrainNormal(REST_P.x, REST_P.z);

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const AX_Y = V3(0, 1, 0), AX_X = V3(1, 0, 0);
const CAR_ROLL_END = -3 * Math.PI;

function carState(s) {
  const st = { pos: V3(), quat: new THREE.Quaternion(), wheelAngle: 0, steer: 0, brake: 0, pitch: 0,
    hlL: 1, hlR: 1, hazard: 0, crush: 0, v: 0, onRoad: true };
  if (s < S_EXIT) {
    const p = preState(s);
    const r = roadAt(p.d);
    let yaw = p.yaw;
    if (yaw === null) {
      const t = p.t;
      yaw = 0.3 * smooth(0, 0.4, t) + (EXIT.yawRel - 0.3) * Math.pow(smooth(0.3, S_EXIT - S_SW, t), 0.85);
      st.steer = 0.45 * bump(t, 0, 0.45) - 0.5 * bump(t, 0.35, 1.2);
    }
    const psi = Math.atan2(-r.tz, r.tx) + yaw;
    st.pos.set(r.x + r.rx * p.sd, r.y + H_LOW, r.z + r.rz * p.sd);
    // roulis/tangage de suspension
    let pitchS = 0, rollS = 0;
    if (s > S_BRAKE) pitchS = -0.035 * smooth(S_BRAKE, S_BRAKE + 0.25, s) * (1 - smooth(S_SW + 0.6, S_EXIT, s));
    if (s > S_SW) rollS = 0.07 * bump(s, S_SW, S_SW + 0.6) + 0.09 * smooth(S_SW + 0.5, S_EXIT, s);
    st.pos.y += 0.01 * Math.sin(s * 13.1) * 0.5;
    const grade = Math.atan((roadY(p.d + 1.3) - roadY(p.d - 1.3)) / 2.6);
    _q1.setFromAxisAngle(AX_Y, psi);
    _q2.setFromAxisAngle(V3(0, 0, 1), pitchS + grade * Math.cos(yaw));
    _q3.setFromAxisAngle(AX_X, rollS);
    st.quat.copy(_q1).multiply(_q2).multiply(_q3);
    // distance parcourue par les roues
    st.wheelAngle = (p.d - D_START) / 0.33;
    st.brake = s > S_BRAKE ? 1 : 0;
    st.v = p.v;
  } else {
    st.onRoad = false;
    const { p, g } = rollPhase(s);
    const ss = Math.min(s, S_REST);
    const pos = EXIT.P.clone().addScaledVector(EXIT.D, L_ROLL * g);
    const roll = CAR_ROLL_END * (1 - Math.pow(1 - p, 1.55));
    const psi = EXIT.psiF + ROLL_YAW * smooth(0, 1, p);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const hh = cr > 0 ? H_LOW : H_TOP;
    const support = Math.sqrt((HALF_W * sr) ** 2 + (hh * cr) ** 2);
    const hop = 1.25 * bump(ss, S_EXIT, 14.62) + 0.45 * bump(ss, 14.62, 15.15) + 0.16 * bump(ss, 15.15, 15.62);
    const ground = terrainH(pos.x, pos.z) - 0.3 * smooth(15.5, 16.4, ss);
    pos.y = ground + support + hop;
    // petite oscillation une fois posée
    let settle = 0;
    if (s > S_REST - 0.1) settle = 0.05 * Math.exp(-(s - S_REST) * 3.2) * Math.sin((s - S_REST) * 15);
    _q1.setFromAxisAngle(AX_Y, psi);
    _q2.setFromAxisAngle(AX_X, roll + settle);
    st.quat.copy(_q1).multiply(_q2);
    // alignement sur la pente à la fin
    const al = smooth(0.7, 1.0, p);
    if (al > 0) {
      _q3.setFromUnitVectors(AX_Y, REST_N);
      const qa = new THREE.Quaternion().slerp(_q3, al);
      st.quat.premultiply(qa);
    }
    st.pos.copy(pos);
    const wheel0 = (EXIT_D_TRAVEL) / 0.33;
    // les roues continuent de tourner, de moins en moins vite
    const w0 = 14;
    st.wheelAngle = wheel0 + w0 * (1 - Math.exp(-(s - S_EXIT) / 3.6)) * 3.6;
    st.crush = smooth(14.55, 14.66, s);
    st.hlL = s < 14.6 ? 1 : (s < 14.75 ? (Math.sin(s * 180) > 0 ? 0.6 : 0.05) : 0);
    st.hlR = (s > 14.62 && s < 14.7) ? 0.25 : lerp(1, 0.5, smooth(16.0, 16.6, s)) * (s > 20.9 && s < 21.05 ? 0.4 : 1);
    // feux de détresse : quelqu'un, à l'intérieur, appuie sur le bouton
    if (s > HAZARD_S) st.hazard = ((s - HAZARD_S) % 0.72) < 0.36 ? 1 : 0;
    st.v = 0;
  }
  return st;
}
const EXIT_D_TRAVEL = preState(S_EXIT).d - D_START;
const HAZARD_S = 22.15;

/* --------------------------------------------------------------- le cerf */
// Le cerf : debout sur la route, puis bond vers l'amont ; il revient après.
const DEER_ROAD = roadPoint(D_DEER, SD_DEER);
const DEER_ESC = roadPoint(D_DEER + 4, -12);
// Après : le faisceau du phare survivant
let HL_DIR = V3(1, 0, 0), HL_POS = V3();
{
  const st = carState(30);
  HL_POS = V3(2.25, -0.05, 0.6).applyQuaternion(st.quat).add(st.pos);
  HL_DIR = V3(1, 0.03, 0).applyQuaternion(st.quat); HL_DIR.y = 0; HL_DIR.normalize();
}
const HL_SIDE = V3(-HL_DIR.z, 0, HL_DIR.x); // perpendiculaire
// chemin du cerf après l'accident : il traverse le faisceau, s'arrête, regarde, repart
const DEER_PATH2 = [];
{
  const B = HL_POS.clone().addScaledVector(HL_DIR, 10.5);
  const sideToRoad = HL_SIDE.clone().multiplyScalar(Math.sign(HL_SIDE.dot(EXIT.D.clone().negate())) || 1);
  const A0 = B.clone().addScaledVector(sideToRoad, 12).addScaledVector(HL_DIR, 3);
  const A = B.clone().addScaledVector(sideToRoad, 5.2).addScaledVector(HL_DIR, 1.2);
  const C = B.clone().addScaledVector(sideToRoad, -9).addScaledVector(HL_DIR, 7);
  const Dp = B.clone().addScaledVector(sideToRoad, -26).addScaledVector(HL_DIR, 22);
  DEER_PATH2.push(A0, A, B, C, Dp);
}
const deerCurve2 = new THREE.CatmullRomCurve3(DEER_PATH2.map(p => p.clone()), false, 'centripetal');
const DEER_B_U = (() => { // paramètre de B sur la courbe
  let best = 0, bd = 1e9; for (let i = 0; i <= 400; i++) { const u = i / 400; const d = deerCurve2.getPointAt(u).distanceTo(DEER_PATH2[2]); if (d < bd) { bd = d; best = u; } } return best;
})();
const DEER_LEN2 = deerCurve2.getLength();

function deerState(s) {
  const st = { pos: V3(), yaw: 0, walk: 0, gait: 0, headYaw: 0, headPitch: 0, neck: 0, leap: 0, earT: 0, visible: true, glowDir: null };
  const roadR = roadAt(D_DEER);
  const psiRoad = Math.atan2(-roadR.tz, roadR.tx);
  if (s < 16) {
    if (s < 13.15) {
      st.pos.copy(DEER_ROAD); st.pos.y = terrainH(st.pos.x, st.pos.z);
      st.yaw = psiRoad + Math.PI / 2 + 0.25; // de profil, tourné vers l'amont
      // il broute… puis lève la tête et regarde la voiture
      const look = smooth(11.0, 11.6, s);
      st.neck = lerp(-0.9, 0.15, look);
      st.headYaw = lerp(0, 1.05, smooth(11.4, 12.2, s));
      st.headPitch = lerp(0.3, 0.05, look);
      st.earT = bump(s, 12.3, 12.5);
      st.walk = 0;
    } else {
      // le bond
      const u = clamp((s - 13.15) / 0.95, 0, 1);
      const P = DEER_ROAD.clone().lerp(DEER_ESC, u);
      P.y = terrainH(P.x, P.z) + 1.4 * Math.sin(Math.PI * Math.min(1, u * 1.6)) * (u < 0.625 ? 1 : 0);
      if (u >= 0.625) P.y = terrainH(P.x, P.z) + 0.6 * bump(u, 0.625, 1);
      st.pos.copy(P);
      const dir = DEER_ESC.clone().sub(DEER_ROAD);
      st.yaw = Math.atan2(-dir.z, dir.x);
      st.leap = bump(u, 0, 0.62) + 0.6 * bump(u, 0.625, 1);
      st.walk = u * 3; st.gait = 1;
      st.neck = 0.3; st.headYaw = lerp(0.8, 0, smooth(0, 0.3, u));
      st.visible = s < 15.2;
    }
  } else {
    // après l'accident
    const s0 = 19.0, sStop = 22.0, sStart = 23.9;
    let dist;
    const uB = DEER_B_U * DEER_LEN2;
    const v1 = uB / (sStop - s0); // marche prudente jusqu'à B
    if (s < s0) dist = 0;
    else if (s < sStop) { const t = (s - s0) / (sStop - s0); dist = uB * (t * (2 - t * 0.85)) / (2 - 0.85); }
    else if (s < sStart) dist = uB;
    else { const t = s - sStart; dist = uB + 0.9 * t * t + 1.2 * Math.max(0, t - 1) ** 2; }
    dist = clamp(dist, 0, DEER_LEN2);
    const u = dist / DEER_LEN2;
    const P = deerCurve2.getPointAt(u);
    P.y = terrainH(P.x, P.z);
    const tan = deerCurve2.getTangentAt(Math.min(0.999, u + 0.002));
    st.pos.copy(P);
    let yaw = Math.atan2(-tan.z, tan.x);
    // pendant l'arrêt il se tourne vers la voiture
    const toCar = carState(30).pos.clone().sub(P);
    const yawCar = Math.atan2(-toCar.z, toCar.x);
    st.yaw = yaw;
    st.walk = dist / 1.45;
    st.gait = s > sStart + 0.6 ? 1 : 0;
    let rel = yawCar - yaw; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
    const att = smooth(20.6, 21.8, s) * (1 - smooth(sStart - 0.1, sStart + 0.5, s));
    st.headYaw = clamp(rel, -1.2, 1.2) * att;
    st.neck = 0.25 + 0.15 * att - 0.25 * bump(s, 19.6, 20.8);
    st.headPitch = 0.05;
    // les feux de détresse s'allument : sursaut
    const startle = bump(s, HAZARD_S + 0.12, HAZARD_S + 0.9);
    st.neck += 0.25 * startle; st.earT = startle;
    st.visible = s >= s0 - 0.2;
  }
  return st;
}

/* --------------------------------------------------------------- moteur */
const canvas = document.createElement('canvas');
document.getElementById('wrap').prepend(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
canvas.style.width = '1920px'; canvas.style.height = '1080px';
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const FOG_COL = new THREE.Color(0.030, 0.042, 0.068);
scene.fog = new THREE.FogExp2(FOG_COL, 0.0016);
scene.background = FOG_COL;

const camera = new THREE.PerspectiveCamera(40, W / H, 0.05, 4000);

/* ----------------------------------------------------------------- ciel */
const MOON_DIR = V3(-0.55, 0.52, 0.62).normalize();
const GLSL_NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float fbm2(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(17.3,-9.1); a*=.5;} return s; }
`;
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uMoon: { value: MOON_DIR }, uFog: { value: FOG_COL }, uTime: { value: 0 } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
  fragmentShader: GLSL_NOISE + `
  varying vec3 vDir; uniform vec3 uMoon; uniform vec3 uFog; uniform float uTime;
  void main(){
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 zen = vec3(0.004,0.007,0.018);
    vec3 col = mix(uFog, zen, pow(clamp(h,0.,1.), 0.45));
    float md = max(dot(d, uMoon), 0.);
    vec2 cp = d.xz/(abs(d.y)+0.12)*1.3 + vec2(uTime*0.004, 0.);
    float cl = smoothstep(0.38, 0.8, fbm2(cp*1.7));
    float halo = pow(md, 9.)*0.10 + pow(md, 60.)*0.25;
    col += vec3(0.55,0.65,0.85)*halo*(1.-0.5*cl);
    float disc = smoothstep(0.99955, 0.99975, md);
    col += vec3(2.2,2.3,2.5)*disc*(1.-0.75*cl);
    // nuages éclairés par la lune
    col = mix(col, vec3(0.05,0.06,0.085) + vec3(0.25,0.28,0.35)*pow(md,6.)*0.5, cl*0.85*smoothstep(-0.05,0.2,h));
    // étoiles rares entre les nuages
    vec3 sp = d*420.; vec3 ip = floor(sp);
    float st = h21(ip.xy+ip.z*7.1);
    float star = step(0.9965, st)*smoothstep(0.08,0.35,h)*(1.-cl);
    col += vec3(0.7,0.8,1.)*star*0.6*smoothstep(0.5,0.0,length(fract(sp)-0.5));
    if (h < 0.) col = uFog;
    gl_FragColor = vec4(col, 1.);
  }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

// environnement pour les reflets (carrosserie, vitres)
{
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat.clone());
  envSky.material.uniforms.uMoon.value = MOON_DIR;
  envScene.add(envSky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.22, 0.26, 0.34) }));
  ground.position.y = -2; envScene.add(ground);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;
}

/* --------------------------------------------------------------- lumières */
const moon = new THREE.DirectionalLight(new THREE.Color(0.5, 0.64, 1.0), 0.62);
moon.position.copy(MOON_DIR).multiplyScalar(300);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.6;
moon.shadow.camera.near = 1; moon.shadow.camera.far = 900;
scene.add(moon); scene.add(moon.target);
const hemi = new THREE.HemisphereLight(new THREE.Color(0.10, 0.15, 0.30), new THREE.Color(0.10, 0.11, 0.15), 0.5);
scene.add(hemi);

/* --------------------------------------------------------------- terrain */
const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, metalness: 0 });
snowMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix*vec4(transformed,1.)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + GLSL_NOISE)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float gl = h21(floor(vWPos.xz*38.)+floor(vWPos.y*38.)*3.7);
      float glit = step(0.985, gl);
      roughnessFactor = mix(roughnessFactor, 0.18, glit);`);
};
function terrainColor(x, z, y, nY, a) {
  // neige bleutée, rocher sombre sur les pentes raides, forêts lointaines en taches sombres
  let r = 0.74, g = 0.83, b = 1.0;
  const steep = smooth(0.78, 0.6, nY);
  const rock = steep * (0.6 + 0.4 * vnoise(x / 9, z / 9));
  r = lerp(r, 0.16, rock); g = lerp(g, 0.17, rock); b = lerp(b, 0.2, rock);
  const v = 0.93 + 0.07 * vnoise(x / 3, z / 3);
  return [r * v, g * v, b * v];
}
function buildCoarseTerrain() {
  const S = 2600, N = 420;
  const geo = new THREE.PlaneGeometry(S, S, N, N).rotateX(-Math.PI / 2);
  geo.translate(150, 0, -50);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const q = roadQuery(x, z);
    let y = terrainH(x, z);
    if (q && Math.abs(q.sd) < 62) y -= 0.45 * (1 - smooth(52, 61, Math.abs(q.sd)));
    if (inPatch(x, z)) y -= 0.6;
    pos.setY(i, y);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let [r, g, b] = terrainColor(x, z, pos.getY(i), nrm.getY(i));
    // forêt vue de loin
    const q = roadQuery(x, z);
    const farForest = smooth(0.48, 0.62, fbm(x / 160, z / 160, 3)) * (q && Math.abs(q.sd) < 280 ? 0.0 : 1) * smooth(0.6, 0.85, nrm.getY(i));
    const speck = 0.55 + 0.45 * vnoise(x / 4, z / 4);
    r = lerp(r, 0.07 * speck, farForest * 0.85); g = lerp(g, 0.085 * speck, farForest * 0.85); b = lerp(b, 0.1 * speck, farForest * 0.85);
    col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, snowMat);
  m.receiveShadow = true;
  return m;
}
function buildNearTerrain() {
  // bande fine qui suit la route, de part et d'autre
  const sds = [];
  for (let s = 3.9; s <= 12; s += 0.35) sds.push(s);
  for (let s = 12.6; s <= 64; s += 1.3) sds.push(s);
  const cols = [...sds.slice().reverse().map(v => -v), ...sds];
  const step = 0.9, rows = Math.floor(ROAD_LEN / step);
  const nc = cols.length;
  const posArr = new Float32Array((rows + 1) * nc * 3);
  const bad = new Uint8Array((rows + 1) * nc);
  for (let j = 0; j <= rows; j++) {
    const d = j * step, r = roadAt(d);
    for (let k = 0; k < nc; k++) {
      const sd = cols[k];
      const x = r.x + r.rx * sd, z = r.z + r.rz * sd;
      let y = terrainH(x, z);
      const q = roadQuery(x, z);
      if ((q && Math.abs(q.d - d) > 4) || inPatch(x, z)) bad[j * nc + k] = 1; // repli à l'intérieur des virages, ou zone détaillée
      const o = (j * nc + k) * 3; posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
    }
  }
  const idx = [];
  for (let j = 0; j < rows; j++) for (let k = 0; k < nc - 1; k++) {
    if (cols[k] < 0 && cols[k + 1] > 0) continue; // trou sous la chaussée
    const a = j * nc + k, b = a + 1, c = a + nc, d2 = c + 1;
    if (bad[a] || bad[b] || bad[c] || bad[d2]) continue;
    idx.push(a, c, b, b, c, d2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // orientation : vérifier que les normales pointent vers le haut
  if (geo.attributes.normal.getY(nc * 5 + 2) < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } geo.computeVertexNormals(); }
  const nrm = geo.attributes.normal, col = new Float32Array(posArr.length);
  for (let i = 0; i < posArr.length / 3; i++) {
    const x = posArr[i * 3], z = posArr[i * 3 + 2];
    const [r, g, b] = terrainColor(x, z, posArr[i * 3 + 1], nrm.getY(i));
    col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, snowMat);
  m.receiveShadow = true;
  return m;
}
const PATCH = { x0: 0, z0: 0, size: 130 };
{ const c = EXIT.P.clone().addScaledVector(EXIT.D, 14); PATCH.x0 = c.x - PATCH.size / 2; PATCH.z0 = c.z - PATCH.size / 2; }
const inPatch = (x, z) => x > PATCH.x0 + 1 && x < PATCH.x0 + PATCH.size - 1 && z > PATCH.z0 + 1 && z < PATCH.z0 + PATCH.size - 1;
scene.add(buildCoarseTerrain());
scene.add(buildNearTerrain());
{
  const N = 170;
  const geo = new THREE.PlaneGeometry(PATCH.size, PATCH.size, N, N).rotateX(-Math.PI / 2);
  geo.translate(PATCH.x0 + PATCH.size / 2, 0, PATCH.z0 + PATCH.size / 2);
  const pos = geo.attributes.position;
  const keep = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i); pos.setY(i, terrainH(x, z));
    const q = roadQuery(x, z); keep.push(!q || Math.abs(q.sd) > 3.8);
  }
  const ix = geo.index.array, nidx = [];
  for (let i = 0; i < ix.length; i += 3) if (keep[ix[i]] && keep[ix[i + 1]] && keep[ix[i + 2]]) nidx.push(ix[i], ix[i + 1], ix[i + 2]);
  geo.setIndex(nidx);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const [r, g, b] = terrainColor(pos.getX(i), pos.getZ(i), pos.getY(i), nrm.getY(i)); col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, snowMat); m.receiveShadow = true; scene.add(m);
}

/* ------------------------------------------------------- texture de route */
function roadTexture() {
  const cw = 512, ch = 2048; // 8 m de large, 32 m de long
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const img = g.createImageData(cw, ch);
  const rough = document.createElement('canvas'); rough.width = cw; rough.height = ch;
  const gr = rough.getContext('2d'); const rimg = gr.createImageData(cw, ch);
  const tracks = [-2.55, -0.95, 0.95, 2.55];
  for (let y = 0; y < ch; y++) {
    const along = y / ch * 32;
    for (let x = 0; x < cw; x++) {
      const sd = (x / cw - 0.5) * 8;
      const n1 = fbm(sd * 2.2, along * 0.6, 4), n2 = vnoise(sd * 14, along * 9);
      // neige tassée
      let v = 0.62 + 0.16 * n1 + 0.06 * n2;
      let wet = 0;
      for (const t of tracks) {
        const w = 0.2 + 0.07 * (vnoise(along * 0.9, t * 3) - 0.5);
        const off = 0.09 * Math.sin(along * 0.21 + t) + 0.05 * (vnoise(along * 0.5, t) - 0.5);
        const dd = Math.abs(sd - t - off);
        wet = Math.max(wet, smooth(w + 0.1, w - 0.05, dd) * (0.75 + 0.25 * n1));
      }
      // ligne médiane à moitié enfouie
      const dash = (along % 8) < 3.2 ? 1 : 0;
      const line = smooth(0.08, 0.05, Math.abs(sd)) * dash * smooth(0.55, 0.35, n1 + 0.1 * n2);
      // bords non déneigés
      const edge = smooth(3.0, 3.9, Math.abs(sd));
      v = lerp(v, 0.06 + 0.03 * n2, wet);
      v = lerp(v, 0.9, edge * 0.85);
      let r = v * 0.95, gg = v * 0.97, b = v * 1.02;
      r = lerp(r, 0.75, line); gg = lerp(gg, 0.62, line); b = lerp(b, 0.25, line);
      const o = (y * cw + x) * 4;
      img.data[o] = clamp(r, 0, 1) * 255; img.data[o + 1] = clamp(gg, 0, 1) * 255; img.data[o + 2] = clamp(b, 0, 1) * 255; img.data[o + 3] = 255;
      const ro = lerp(0.75, 0.22, wet) * (1 - edge * 0.0) ;
      rimg.data[o] = rimg.data[o + 1] = rimg.data[o + 2] = ro * 255; rimg.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0); gr.putImageData(rimg, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  const rt = new THREE.CanvasTexture(rough); rt.wrapT = THREE.RepeatWrapping; rt.anisotropy = 8;
  return [t, rt];
}
const [roadTex, roadRough] = roadTexture();
{
  const cols = [-4.05, -3.6, -2.6, -1.6, -0.8, 0, 0.8, 1.6, 2.6, 3.6, 4.05];
  const step = 1.0, rows = Math.floor(ROAD_LEN / step);
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rows; j++) {
    const d = j * step, r = roadAt(d);
    for (const sd of cols) {
      const y = r.y + 0.02 + (Math.abs(sd) > 3.9 ? 0.04 : 0);
      pos.push(r.x + r.rx * sd, y, r.z + r.rz * sd);
      uv.push(sd / 8 + 0.5, d / 32);
    }
  }
  const nc = cols.length;
  for (let j = 0; j < rows; j++) for (let k = 0; k < nc - 1; k++) { const a = j * nc + k, b = a + 1, c = a + nc, d = c + 1; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  if (geo.attributes.normal.getY(0) < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } geo.computeVertexNormals(); }
  const mat = new THREE.MeshStandardMaterial({ map: roadTex, roughnessMap: roadRough, roughness: 1, metalness: 0, envMapIntensity: 1.4 });
  const road = new THREE.Mesh(geo, mat); road.receiveShadow = true;
  scene.add(road);
}

/* -------------------------------------------------------- jalons à neige */
{
  const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.9, 6).translate(0, 0.95, 0);
  const bandGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.16, 6).translate(0, 1.62, 0);
  const n = Math.floor(ROAD_LEN / 28) * 2;
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xc8401a, roughness: 0.6 }), n);
  const bands = new THREE.InstancedMesh(bandGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, emissive: 0x332a20 }), n);
  const m = new THREE.Matrix4(); let k = 0; const rnd = mulberry32(5);
  for (let d = 10; d < ROAD_LEN - 5 && k < n - 1; d += 28) for (const side of [-1, 1]) {
    const dd = d + (side > 0 ? 14 : 0);
    const r = roadAt(dd); const sd = side * 6.2;
    const x = r.x + r.rx * sd, z = r.z + r.rz * sd, y = terrainH(x, z) - 0.15;
    m.makeRotationZ((rnd() - 0.5) * 0.06).setPosition(x, y, z);
    poles.setMatrixAt(k, m); bands.setMatrixAt(k, m); k++;
  }
  poles.count = bands.count = k;
  poles.castShadow = true;
  poles.computeBoundingSphere(); bands.computeBoundingSphere();
  scene.add(poles, bands);
}

/* ----------------------------------------------------------------- forêt */
function pineGeometry(layers, seg, rnd) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.24, 3.0, 6).translate(0, 1.5, 0);
  paint(trunk, [0.08, 0.065, 0.055]);
  parts.push(trunk);
  const top = 11.5 + rnd() * 2;
  for (let i = 0; i < layers; i++) {
    const f = i / (layers - 1);
    const y0 = lerp(1.3, top - 1.8, f);
    const r = lerp(2.7, 0.45, Math.pow(f, 0.85)) * (0.85 + 0.3 * rnd());
    const h = lerp(2.6, 1.5, f);
    // aiguilles sombres, bord tombant
    const cone = new THREE.ConeGeometry(r, h, seg, 2, true).translate(0, y0 + h / 2, 0);
    cone.rotateY(rnd() * 6.28);
    droop(cone, y0, 0.35 * r);
    jitter(cone, 0.3 * r, rnd);
    paint(cone, [0.03, 0.05, 0.04]);
    parts.push(cone);
    // neige posée sur le dessus des branches
    const cap = new THREE.ConeGeometry(r * 0.78, h * 0.5, seg, 1, true).translate(0, y0 + h * 0.72, 0);
    cap.rotateY(rnd() * 6.28);
    jitter(cap, 0.26 * r, rnd);
    paint(cap, [0.62, 0.68, 0.8]);
    parts.push(cap);
  }
  const tip = new THREE.ConeGeometry(0.25, 1.6, 5, 1, true).translate(0, top - 0.6, 0); paint(tip, [0.03, 0.05, 0.04]); parts.push(tip);
  const g = mergeGeometries(parts.map(p => p.toNonIndexed()));
  g.computeVertexNormals();
  return g;
  function droop(geo, yb, amt) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - yb) < 1e-3) p.setY(i, p.getY(i) - amt * (0.5 + rnd()));
  }
  function paint(geo, c) {
    const n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = 0.85 + 0.3 * rnd(); a[i * 3] = c[0] * v; a[i * 3 + 1] = c[1] * v; a[i * 3 + 2] = c[2] * v; }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  function jitter(geo, amt, rnd) {
    const p = geo.attributes.position;
    const map = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      let o = map.get(key); if (!o) { o = [(rnd() - 0.5) * amt, (rnd() - 0.5) * amt * 0.8, (rnd() - 0.5) * amt]; map.set(key, o); }
      if (Math.abs(p.getX(i)) < 1e-3 && Math.abs(p.getZ(i)) < 1e-3) continue;
      p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
    }
  }
}
const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
const rndT = mulberry32(1234);
const pineHi = [pineGeometry(10, 9, rndT), pineGeometry(9, 8, rndT), pineGeometry(11, 9, rndT)];
const pineLo = [pineGeometry(5, 6, rndT), pineGeometry(4, 6, rndT), pineGeometry(5, 6, rndT)];
// trajectoire de l'accident et chemin du cerf : on garde ces zones dégagées
const treeChunks = [];
// l'arbre contre lequel la voiture s'arrête
const heroTree = new THREE.Group();
{
  const t = new THREE.Mesh(pineHi[0], treeMat); t.castShadow = t.receiveShadow = true;
  t.scale.setScalar(0.95);
  heroTree.add(t);
  heroTree.position.set(HERO_TREE.x, terrainH(HERO_TREE.x, HERO_TREE.z) - 0.2, HERO_TREE.z);
  // (pas d'arbre : la voiture finit sa course dans la neige profonde)
}
function updateTreeLOD(camPos) {
  for (const c of treeChunks) {
    const dd = c.center.distanceTo(camPos);
    const hi = dd < 240;
    for (const m of c.hi) m.visible = hi;
    for (const m of c.lo) m.visible = !hi;
  }
}

/* --------------------------------------------------------------- voiture */
const car = new THREE.Group();
const carParts = {};
const paintMat = new THREE.MeshPhysicalMaterial({ color: 0x8a0d10, roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.07, envMapIntensity: 1.2 });
{
  const body = new THREE.Group(); body.position.y = -H_LOW; car.add(body);
  carParts.body = body;
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.7 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.25, metalness: 0.9 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x05070a, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.6, clearcoat: 1 });
  // profil latéral
  const sh = new THREE.Shape();
  const bottom = 0.27;
  sh.moveTo(-2.18, bottom);
  const arch = (cx, from) => { const r = 0.43, cy = 0.33; sh.lineTo(cx - r, bottom); for (let i = 0; i <= 14; i++) { const a = Math.PI - Math.PI * i / 14; sh.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); } sh.lineTo(cx + r, bottom); };
  arch(-1.35); arch(1.35);
  sh.lineTo(2.18, bottom); sh.lineTo(2.26, 0.42); sh.lineTo(2.24, 0.70); sh.lineTo(2.06, 0.80);
  sh.lineTo(0.95, 0.9); sh.lineTo(-1.3, 0.95); sh.lineTo(-2.08, 0.96); sh.lineTo(-2.22, 0.84); sh.lineTo(-2.24, 0.45); sh.lineTo(-2.18, bottom);
  const lower = new THREE.ExtrudeGeometry(sh, { depth: 1.62, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 3, curveSegments: 4 });
  lower.translate(0, 0, -0.81);
  const lowerM = new THREE.Mesh(lower, paintMat); lowerM.castShadow = true; body.add(lowerM);
  // habitacle
  const cab = new THREE.Group(); body.add(cab); carParts.cabin = cab;
  cab.position.set(0, 0.93, 0);
  const cs = new THREE.Shape();
  cs.moveTo(-1.26, 0); cs.lineTo(-0.98, 0.44); cs.lineTo(0.18, 0.46); cs.lineTo(0.92, 0); cs.lineTo(-1.26, 0);
  const cabG = new THREE.ExtrudeGeometry(cs, { depth: 1.36, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
  cabG.translate(0, 0, -0.68);
  const cabM = new THREE.Mesh(cabG, glass); cabM.castShadow = true; cab.add(cabM);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.06, 1.42), paintMat); roof.position.set(-0.4, 0.47, 0); roof.castShadow = true; cab.add(roof);
  const pillar = (x0, y0, x1, y1, w) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    for (const z of [-0.7, 0.7]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(len, w, 0.06), paintMat);
      p.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); p.rotation.z = Math.atan2(y1 - y0, x1 - x0); cab.add(p);
    }
  };
  pillar(0.92, 0.0, 0.18, 0.46, 0.07);
  pillar(-1.26, 0.0, -0.98, 0.44, 0.2);
  pillar(-0.42, 0.0, -0.40, 0.45, 0.09);
  // pare-chocs, calandre, plaques, rétros
  const box = (sx, sy, sz, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.castShadow = true; body.add(m); return m; };
  box(0.14, 0.16, 1.8, 2.27, 0.36, 0, dark);
  box(0.14, 0.16, 1.8, -2.27, 0.38, 0, dark);
  box(0.05, 0.2, 0.74, 2.3, 0.6, 0, dark);
  box(0.02, 0.11, 0.5, 2.35, 0.37, 0, new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.4 }));
  box(0.02, 0.11, 0.5, -2.35, 0.39, 0, new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.4 }));
  box(0.16, 0.1, 0.12, 0.85, 1.03, 0.92, paintMat); box(0.16, 0.1, 0.12, 0.85, 1.03, -0.92, paintMat);
  box(3.9, 0.1, 1.5, 0, 0.24, 0, dark); // soubassement
  for (const z of [-0.868, 0.868]) {
    box(0.012, 0.56, 0.006, 0.93, 0.62, z, dark); box(0.012, 0.6, 0.006, -0.42, 0.63, z, dark); box(0.012, 0.5, 0.006, -1.28, 0.66, z, dark);
    box(0.13, 0.025, 0.01, 0.62, 0.8, z * 1.004, trim); box(0.13, 0.025, 0.01, -0.62, 0.81, z * 1.004, trim);
    box(4.2, 0.02, 0.006, 0, 0.5, z * 1.002, trim);
  }
  box(0.04, 0.04, 1.5, 2.3, 0.53, 0, trim);
  const exh = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8).rotateZ(Math.PI / 2), dark); exh.position.set(-0.9, 0.2, 0.45); body.add(exh);
  const muff = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.7, 10).rotateZ(Math.PI / 2), dark); muff.position.set(-1.7, 0.2, 0.45); body.add(muff);
  // feux
  const hlMat = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85) }));
  carParts.hlMat = hlMat;
  [[-1, 0], [1, 1]].forEach(([side, i]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.36), hlMat[i]); m.position.set(2.315, 0.6, side * 0.58); body.add(m);
  });
  const tlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.02, 0.01) });
  carParts.tlMat = tlMat;
  for (const side of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.42), tlMat); m.position.set(-2.3, 0.72, side * 0.6); body.add(m); }
  const blinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.02, 0.0) });
  carParts.blinkMat = blinkMat;
  for (const side of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.16), blinkMat); f.position.set(2.3, 0.6, side * 0.84); body.add(f);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.14), blinkMat); r.position.set(-2.3, 0.72, side * 0.86); body.add(r);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.03), blinkMat); s.position.set(1.7, 0.75, side * 0.9); body.add(s);
  }
  // roues
  const tireG = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 26).rotateX(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.2, 0.2, 0.235, 20).rotateX(Math.PI / 2);
  const spokeG = new THREE.BoxGeometry(0.34, 0.05, 0.02);
  const tireM = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.85 });
  carParts.wheels = [];
  for (const [x, z] of [[1.35, 0.78], [1.35, -0.78], [-1.35, 0.78], [-1.35, -0.78]]) {
    const steer = new THREE.Group(); steer.position.set(x, 0.33, z); body.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const t = new THREE.Mesh(tireG, tireM); t.castShadow = true; spin.add(t);
    spin.add(new THREE.Mesh(rimG, trim));
    for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(spokeG, dark); sp.rotation.z = k * Math.PI / 5; sp.position.z = Math.sign(z) * 0.12; spin.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 10).rotateX(Math.PI / 2), trim); spin.add(hub);
    carParts.wheels.push({ steer, spin, front: x > 0 });
  }
}
scene.add(car);
// phares (dans le repère de la voiture, centre à 0.62 m du sol)
const lowBeam = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = x / 127.5 - 1, v = 1 - y / 127.5; // v>0 : haut
    let k = smooth(1.0, 0.55, Math.abs(u)) * smooth(1, 0.5, Math.hypot(u * 0.7, v));
    k *= lerp(0.06, 1, smooth(0.32, 0.12, v - 0.08 * u)); // coupure du code
    k *= lerp(0.025, 1, smooth(-0.42, -0.06, v));         // la route proche reste sombre
    k *= 0.9 + 0.1 * Math.sin(u * 30);
    const o = (y * 256 + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = clamp(k, 0, 1) * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function makeHeadlight(z, shadow) {
  const sp = new THREE.SpotLight(new THREE.Color(1.0, 0.93, 0.8), 0, 0, 0.36, 0.55, 1);
  sp.position.set(2.3, -0.02, z);
  sp.target.position.set(30, -0.5, z * 2.5);
  car.add(sp, sp.target);
  sp.map = lowBeam;
  if (shadow) { sp.castShadow = true; sp.shadow.mapSize.set(1024, 1024); sp.shadow.bias = -0.0006; sp.shadow.camera.near = 0.4; sp.shadow.camera.far = 140; sp.shadow.normalBias = 0.02; }
  return sp;
}
const spotL = makeHeadlight(-0.58, true), spotR = makeHeadlight(0.58, true);
spotL.shadow.mapSize.set(512, 512);
const HL_INT = 330;
const tailLight = new THREE.PointLight(new THREE.Color(1, 0.05, 0.02), 0, 12, 2); tailLight.position.set(-2.6, 0.15, 0); car.add(tailLight);
const hazF = new THREE.PointLight(new THREE.Color(1, 0.45, 0.06), 0, 22, 2); hazF.position.set(2.5, 0.0, 0); car.add(hazF);
const hazR = new THREE.PointLight(new THREE.Color(1, 0.45, 0.06), 0, 22, 2); hazR.position.set(-2.5, 0.15, 0); car.add(hazR);

// faisceaux volumétriques
const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uInt: { value: 1 }, uFogD: { value: 0.0016 } },
  vertexShader: `varying vec3 vN; varying vec3 vV; varying float vA; varying float vDist;
    void main(){ vA = position.y; vec4 wp = modelMatrix*vec4(position,1.); vec4 mv = viewMatrix*wp;
      vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz); vDist = -mv.z; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vV; varying float vA; varying float vDist; uniform float uInt; uniform float uFogD;
    void main(){ float f = abs(dot(normalize(vN), normalize(vV))); f = pow(f, 2.2);
      float along = clamp(vA, 0., 1.);
      float a = f * pow(1.-along, 2.4) * smoothstep(0.0, 0.04, along) * uInt * smoothstep(1.5, 7.0, vDist);
      float fog = exp(-pow(uFogD*vDist, 2.));
      gl_FragColor = vec4(vec3(1.0,0.93,0.82)*a*0.22*fog, 1.); }`,
});
function makeBeam(z) {
  // cône le long de +x, apex au phare ; position.y du cône (0..1) = progression
  const g = new THREE.ConeGeometry(1, 1, 28, 10, true);
  g.translate(0, -0.5, 0); // apex en 0, base en -1
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, -pos.getY(i)); // y: 0 apex → 1 base
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, beamMat.clone());
  m.frustumCulled = false;
  const holder = new THREE.Group(); holder.position.set(2.3, -0.02, z);
  // axe y du cône -> axe x de la voiture, légèrement vers le bas
  holder.rotation.z = -Math.PI / 2 + 0.05;
  m.scale.set(9.5, 34, 9.5);
  holder.add(m); car.add(holder);
  return m;
}
const beamL = makeBeam(-0.58), beamR = makeBeam(0.58);

/* ------------------------------------------------------------------ cerf */
const deer = new THREE.Group();
const deerParts = {};
{
  const fur = new THREE.MeshStandardMaterial({ color: 0x5e4836, roughness: 0.92 });
  const furLight = new THREE.MeshStandardMaterial({ color: 0x8f7f6c, roughness: 0.92 });
  const hoof = new THREE.MeshStandardMaterial({ color: 0x151210, roughness: 0.6 });
  const antlerM = new THREE.MeshStandardMaterial({ color: 0x8c7a62, roughness: 0.7 });
  const sph = (rx, ry, rz, x, y, z, m, p = deer) => { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), m); s.scale.set(rx, ry, rz); s.position.set(x, y, z); s.castShadow = true; p.add(s); return s; };
  const bodyG = new THREE.CapsuleGeometry(0.29, 0.78, 8, 18).rotateZ(Math.PI / 2);
  { // poitrail plus profond, ventre rentré, croupe arrondie
    const p = bodyG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      let yy = y;
      if (y < 0) yy = y * (1.1 + 0.25 * smooth(-0.1, 0.5, x) - 0.15 * smooth(0.2, -0.5, x));
      if (y > 0) yy = y * (0.92 + 0.1 * smooth(0.0, 0.5, x));
      p.setXYZ(i, x, yy, p.getZ(i) * (0.86 + 0.08 * smooth(-0.6, 0.6, x)));
    }
    bodyG.computeVertexNormals();
  }
  const bodyM = new THREE.Mesh(bodyG, fur); bodyM.position.set(0, 1.12, 0); bodyM.castShadow = true; deer.add(bodyM);
  sph(0.3, 0.1, 0.18, 0.05, 0.86, 0, furLight);
  sph(0.06, 0.1, 0.08, -0.66, 1.22, 0, furLight); // queue
  sph(0.1, 0.16, 0.15, -0.6, 1.1, 0, furLight); // miroir blanc
  // cou
  const neck = new THREE.Group(); neck.position.set(0.56, 1.24, 0); deer.add(neck); deerParts.neck = neck;
  const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.62, 12).translate(0, 0.31, 0), fur); neckM.castShadow = true;
  neckM.rotation.z = -0.62; neck.add(neckM);
  sph(0.13, 0.14, 0.12, 0.16, 0.1, 0, furLight, neck);
  const head = new THREE.Group(); head.position.set(0.36, 0.5, 0); neck.add(head); deerParts.head = head;
  sph(0.18, 0.12, 0.105, 0.04, 0, 0, fur, head);
  const snout = sph(0.15, 0.075, 0.07, 0.2, -0.04, 0, fur, head); snout.rotation.z = -0.25;
  sph(0.035, 0.03, 0.045, 0.33, -0.07, 0, hoof, head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 }); deerParts.eyeMat = eyeMat;
  for (const z of [-0.085, 0.085]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), eyeMat); e.position.set(0.12, 0.025, z); head.add(e); }
  deerParts.ears = [];
  for (const z of [-1, 1]) {
    const eg = new THREE.Group(); eg.position.set(-0.04, 0.08, z * 0.08); head.add(eg);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 8).translate(0, 0.1, 0), fur); ear.scale.z = 0.45; eg.add(ear);
    eg.rotation.x = z * 0.9; eg.rotation.z = -0.3; deerParts.ears.push(eg);
  }
  // bois
  const rndA = mulberry32(9);
  for (const z of [-1, 1]) {
    const pts = [V3(-0.02, 0.09, z * 0.05), V3(-0.1, 0.3, z * 0.16), V3(-0.12, 0.55, z * 0.25), V3(0.0, 0.78, z * 0.24), V3(0.12, 0.9, z * 0.17)];
    const main = new THREE.CatmullRomCurve3(pts);
    head.add(new THREE.Mesh(new THREE.TubeGeometry(main, 16, 0.022, 6), antlerM));
    for (const [u, len, up] of [[0.22, 0.2, 0.2], [0.45, 0.24, 0.25], [0.68, 0.2, 0.2], [0.85, 0.15, 0.1]]) {
      const p0 = main.getPointAt(u);
      const p1 = p0.clone().add(V3(0.14 + rndA() * 0.05, up + 0.05, z * 0.03));
      const tine = new THREE.CatmullRomCurve3([p0, p0.clone().lerp(p1, 0.5).add(V3(0, 0.03, 0)), p1]);
      head.add(new THREE.Mesh(new THREE.TubeGeometry(tine, 6, 0.014, 5), antlerM));
    }
  }
  // pattes
  deerParts.legs = [];
  for (const [x, z, front] of [[0.42, 0.14, 1], [0.42, -0.14, 1], [-0.44, 0.15, 0], [-0.44, -0.15, 0]]) {
    const hip = new THREE.Group(); hip.position.set(x, 1.0, z); deer.add(hip);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.48, 8).translate(0, -0.24, 0), fur); up.castShadow = true; hip.add(up);
    const knee = new THREE.Group(); knee.position.y = -0.47; hip.add(knee);
    const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.5, 6).translate(0, -0.25, 0), front ? furLight : fur); lo.castShadow = true; knee.add(lo);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.05), hoof); h.position.y = -0.51; knee.add(h);
    deerParts.legs.push({ hip, knee, front, z });
  }
}
scene.add(deer);
function poseDeer(st) {
  deer.visible = st.visible;
  deer.position.copy(st.pos);
  deer.rotation.set(0, st.yaw, 0);
  const ph = st.walk * Math.PI * 2 / 1.0;
  const offs = st.gait ? [0, 0.1, 0.5, 0.6] : [0, 0.5, 0.25, 0.75];
  const amp = st.gait ? 0.55 : 0.32;
  const moving = Math.min(1, Math.abs(st.walk) > 0 ? 1 : 0);
  deerParts.legs.forEach((L, i) => {
    const a = ph + offs[i] * Math.PI * 2;
    let hipA = Math.sin(a) * amp * moving;
    let kneeA = (L.front ? 1 : -1) * Math.max(0, Math.cos(a)) * 0.6 * moving;
    if (st.leap > 0) {
      hipA = lerp(hipA, L.front ? 1.0 : -0.9, st.leap);
      kneeA = lerp(kneeA, L.front ? -1.6 : 0.4, st.leap);
    }
    L.hip.rotation.z = hipA; L.knee.rotation.z = kneeA;
  });
  deer.position.y += 0.03 * Math.abs(Math.sin(ph)) * moving;
  deerParts.neck.rotation.z = st.neck;
  deerParts.neck.rotation.y = st.headYaw * 0.5;
  deerParts.head.rotation.y = st.headYaw * 0.5;
  deerParts.head.rotation.z = st.headPitch - st.neck * 0.6;
  deerParts.ears.forEach((e, i) => { e.rotation.z = -0.3 + 0.5 * st.earT; });
}

/* ------------------------------------------------------- neige qui tombe */
const flakeVS = /* glsl */`
  uniform float uTime; uniform vec3 uCam; uniform float uBox; uniform float uSize; uniform float uScale;
  uniform vec3 uHLp[2]; uniform vec3 uHLd[2]; uniform float uHLi[2]; uniform vec3 uHaz; uniform float uHazI; uniform float uFogD;
  attribute vec4 seed;
  varying vec3 vCol; varying float vA;
  void main(){
    vec3 p = seed.xyz*uBox;
    float r = seed.w;
    p += vec3(0.6, -1.15*(0.7+0.6*r), 0.25)*uTime;
    p += vec3(sin(uTime*(0.6+r)+r*40.)*0.35, 0., cos(uTime*(0.5+r*0.7)+r*31.)*0.35);
    vec3 rel = mod(p - uCam + 0.5*uBox, uBox) - 0.5*uBox;
    vec3 wp = uCam + rel;
    vec4 mv = viewMatrix*vec4(wp,1.);
    gl_Position = projectionMatrix*mv;
    float dist = max(-mv.z, 0.05);
    gl_PointSize = clamp(uSize*(0.55+0.9*r)*uScale/dist, 1.0, 26.);
    vec3 L = vec3(0.10,0.12,0.17);
    for(int i=0;i<2;i++){
      vec3 v = wp - uHLp[i]; float dl = length(v);
      float c = dot(v/dl, uHLd[i]);
      L += vec3(1.,0.93,0.8)*uHLi[i]*smoothstep(0.90,0.975,c)*28./(dl*dl+5.);
    }
    vec3 hv = wp - uHaz; L += vec3(1.,0.45,0.06)*uHazI*6./(dot(hv,hv)+1.);
    vCol = min(L, vec3(2.5));
    float fog = exp(-pow(uFogD*dist,2.));
    vA = smoothstep(0.5*uBox, 0.32*uBox, length(rel)) * smoothstep(0.15, 0.7, dist) * fog;
  }`;
const flakeFS = /* glsl */`
  varying vec3 vCol; varying float vA;
  void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c); float a = smoothstep(0.5, 0.1, d)*vA; if(a<0.01) discard;
    gl_FragColor = vec4(vCol*a, a); }`;
function makeFlakes(n, box, size, seedN) {
  const rnd = mulberry32(seedN);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) a[i] = rnd();
  const g = new THREE.BufferGeometry();
  g.setAttribute('seed', new THREE.BufferAttribute(a, 4));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 }, uCam: { value: V3() }, uBox: { value: box }, uSize: { value: size }, uScale: { value: H / (2 * Math.tan(THREE.MathUtils.degToRad(20))) },
      uHLp: { value: [V3(), V3()] }, uHLd: { value: [V3(1, 0, 0), V3(1, 0, 0)] }, uHLi: { value: [0, 0] }, uHaz: { value: V3() }, uHazI: { value: 0 }, uFogD: { value: 0.0016 },
    },
    vertexShader: flakeVS, fragmentShader: flakeFS,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5;
  scene.add(p);
  return p;
}
const flakesNear = makeFlakes(26000, 34, 0.045, 3);
const flakesFar = makeFlakes(50000, 150, 0.09, 4);

/* -------------------------------------------- gerbes : neige, verre, vapeur */
// Chaque particule a une naissance, une position, une vitesse : sa trajectoire est analytique.
const burst = { born: [], p0: [], v0: [], misc: [], misc2: [] };
function addParticle(s0, p, v, size, life, drag, grow, alpha, kind = 0, ground = -1e9) {
  burst.born.push(s0); burst.p0.push(p.x, p.y, p.z); burst.v0.push(v.x, v.y, v.z);
  burst.misc.push(size, life, drag, grow); burst.misc2.push(alpha, kind, ground, Math.random());
}
const rndB = mulberry32(42);
const rs = () => rndB() * 2 - 1;
function snowBurst(s0, at, dir, n, speed, spread, puffs) {
  for (let i = 0; i < n; i++) {
    const v = dir.clone().multiplyScalar(speed * (0.3 + 0.8 * rndB())).add(V3(rs() * spread, rndB() * spread * 1.2, rs() * spread));
    const p = at.clone().add(V3(rs() * 0.6, rndB() * 0.3, rs() * 0.6));
    addParticle(s0 + rndB() * 0.08, p, v, 0.05 + 0.08 * rndB(), 1.6 + rndB(), 1.2, 0, 0.9, 0, terrainH(p.x + v.x * 0.6, p.z + v.z * 0.6));
  }
  for (let i = 0; i < puffs; i++) {
    const v = dir.clone().multiplyScalar(speed * 0.25 * rndB()).add(V3(rs() * 1.2, 0.4 + rndB() * 1.0, rs() * 1.2));
    const p = at.clone().add(V3(rs() * 0.8, rndB() * 0.4, rs() * 0.8));
    addParticle(s0 + rndB() * 0.15, p, v, 0.9 + rndB() * 0.8, 2.8 + rndB() * 1.8, 2.4, 1.6, 0.085, 1, -1e9);
  }
}
// contact avec le talus
{
  const c = carState(S_EXIT);
  snowBurst(S_EXIT - 0.02, c.pos.clone().addScaledVector(EXIT.D, 0.8).setY(c.pos.y - 0.4), EXIT.D.clone().add(V3(0, 0.6, 0)).normalize(), 700, 7, 2.2, 36);
}
for (const [sI, k] of [[14.61, 1], [15.14, 0.6], [15.6, 0.35], [16.25, 0.5]]) {
  const c = carState(sI);
  snowBurst(sI, c.pos.clone().setY(c.pos.y - 0.6), EXIT.D.clone().add(V3(0, 0.9, 0)).normalize(), Math.floor(450 * k), 5 * k, 1.8, Math.floor(26 * k));
}
// neige soulevée par les pneus pendant la glissade
for (let s = S_SW + 0.25; s < S_EXIT; s += 0.004) {
  const c = carState(s);
  const back = V3(-1.4, -0.55, (rndB() > 0.5 ? 1 : -1) * 0.8).applyQuaternion(c.quat).add(c.pos);
  const fwd = V3(1, 0, 0).applyQuaternion(c.quat);
  const v = fwd.multiplyScalar(-2 - 3 * rndB()).add(V3(rs() * 1.5, 1 + 2.5 * rndB(), rs() * 1.5));
  addParticle(s, back, v, 0.05 + 0.06 * rndB(), 1.2, 1.5, 0, 0.8, 0, terrainH(back.x, back.z));
  if (rndB() < 0.08) addParticle(s, back, v.clone().multiplyScalar(0.3), 0.6 + 0.5 * rndB(), 2.2, 2.6, 1.4, 0.12, 1);
}
// verre du pare-brise
{
  const c = carState(14.61);
  const at = V3(0.9, 0.55, 0).applyQuaternion(c.quat).add(c.pos);
  for (let i = 0; i < 260; i++) {
    const v = V3(rs() * 3, 1 + 3 * rndB(), rs() * 3).addScaledVector(EXIT.D, 3 * rndB());
    addParticle(14.6 + rndB() * 0.05, at.clone().add(V3(rs() * 0.5, rs() * 0.2, rs() * 0.5)), v, 0.018 + 0.02 * rndB(), 6 + rndB() * 30, 0.5, 0, 1, 2, terrainH(at.x + v.x * 0.45, at.z + v.z * 0.45) + 0.02);
  }
}
// l'arbre secoué lâche sa neige
{
  const top = heroTree.position.clone();
  for (let i = 0; i < 0; i++) {
    const h = 2 + rndB() * 11, r = (1 - h / 14) * 3.4 * rndB();
    const a = rndB() * 6.28;
    const p = top.clone().add(V3(Math.cos(a) * r, h, Math.sin(a) * r));
    addParticle(16.3 + rndB() * 0.9 + (h / 13) * 0.2, p, V3(rs() * 0.5, -rndB() * 0.5, rs() * 0.5), 0.05 + 0.07 * rndB(), 4, 0.9, 0, 0.85, 0, terrainH(p.x, p.z));
    if (rndB() < 0.05) addParticle(16.4 + rndB() * 0.9, p, V3(rs() * 0.3, -0.6, rs() * 0.3), 0.8 + rndB(), 3.5, 2, 1.2, 0.1, 1);
  }
}
// vapeur du radiateur
{
  const st = carState(30);
  const eng = V3(1.6, -0.05, 0).applyQuaternion(st.quat).add(st.pos);
  for (let s = 16.5; s < 30; s += 0.06) {
    addParticle(s, eng.clone().add(V3(rs() * 0.3, 0, rs() * 0.3)), V3(0.25 + rs() * 0.15, 0.5 + 0.3 * rndB(), 0.1 + rs() * 0.15), 0.25 + 0.2 * rndB(), 3 + rndB(), 0.4, 0.9, 0.09, 3);
  }
}
const burstGeo = new THREE.BufferGeometry();
burstGeo.setAttribute('position', new THREE.Float32BufferAttribute(burst.p0, 3));
burstGeo.setAttribute('vel', new THREE.Float32BufferAttribute(burst.v0, 3));
burstGeo.setAttribute('born', new THREE.Float32BufferAttribute(burst.born, 1));
burstGeo.setAttribute('misc', new THREE.Float32BufferAttribute(burst.misc, 4));
burstGeo.setAttribute('misc2', new THREE.Float32BufferAttribute(burst.misc2.map((v, i) => (i % 4 === 3 ? mulberry32(i)() : v)), 4));
const burstMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uS: { value: 0 }, uScale: { value: 1000 }, uHLp: { value: [V3(), V3()] }, uHLd: { value: [V3(1, 0, 0), V3(1, 0, 0)] }, uHLi: { value: [0, 0] }, uHaz: { value: V3() }, uHazI: { value: 0 }, uFogD: { value: 0.0016 }, uMoon: { value: MOON_DIR } },
  vertexShader: /* glsl */`
    uniform float uS; uniform float uScale; uniform vec3 uHLp[2]; uniform vec3 uHLd[2]; uniform float uHLi[2]; uniform vec3 uHaz; uniform float uHazI; uniform float uFogD;
    attribute vec3 vel; attribute float born; attribute vec4 misc; attribute vec4 misc2;
    varying vec3 vCol; varying float vA; varying float vKind; varying float vRnd;
    void main(){
      float t = uS - born; float life = misc.y;
      if (t < 0. || t > life) { gl_Position = vec4(2.,2.,2.,1.); gl_PointSize = 0.; vA = 0.; return; }
      float k = misc.z; float e = (1.-exp(-k*t))/k;
      float g = misc2.y == 3. ? -0.15 : (misc2.y == 1. ? 0.35 : 9.0);
      vec3 p = position + vel*e; p.y -= g/k*(t - e);
      if (misc2.y == 3.) p += vec3(0.4,0.,0.15)*t*t*0.3;
      p.y = max(p.y, misc2.z);
      vec4 mv = viewMatrix*vec4(p,1.);
      gl_Position = projectionMatrix*mv;
      float dist = max(-mv.z, 0.1);
      float size = misc.x*(1.+misc.w*t);
      gl_PointSize = clamp(size*uScale/dist, 1., 380.);
      vec3 L = vec3(0.16,0.19,0.27);
      for(int i=0;i<2;i++){ vec3 v = p - uHLp[i]; float dl = length(v); float c = dot(v/dl, uHLd[i]);
        L += vec3(1.,0.93,0.8)*uHLi[i]*smoothstep(0.88,0.97,c)*30./(dl*dl+1.5); }
      vec3 hv = p - uHaz; L += vec3(1.,0.45,0.06)*uHazI*7./(dot(hv,hv)+1.);
      vCol = L; vKind = misc2.y; vRnd = misc2.w;
      float fade = smoothstep(life, life*0.55, t) * smoothstep(0., 0.06, t);
      vA = misc2.x * fade * exp(-pow(uFogD*dist,2.));
      if (misc2.y == 2.) { vCol = L*2.2 + vec3(0.6,0.7,0.9)*step(0.5, fract(vRnd*37.+uS*9.))*1.5; }
    }`,
  fragmentShader: GLSL_NOISE + /* glsl */`
    varying vec3 vCol; varying float vA; varying float vKind; varying float vRnd;
    void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c);
      float a;
      if (vKind == 1. || vKind == 3.) { float n = fbm2(gl_PointCoord*4.+vRnd*20.); a = pow(smoothstep(0.5, 0.0, d), 1.6)*smoothstep(0.3, 0.75, n)*1.6; }
      else a = smoothstep(0.5, 0.15, d);
      a *= vA; if (a < 0.004) discard;
      vec3 col = vKind == 3. ? vCol*1.3 : vCol;
      gl_FragColor = vec4(col*a, a); }`,
});
const bursts = new THREE.Points(burstGeo, burstMat); bursts.frustumCulled = false; bursts.renderOrder = 6;
scene.add(bursts);

/* ---------------------------------------------- traces dans la neige */
// le sillon creusé par la voiture et les empreintes du cerf, révélés avec le temps
const trailMat = new THREE.MeshStandardMaterial({ color: 0x8a97ad, roughness: 0.95, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const trail = (() => {
  const pts = [];
  for (let s = S_SW + 0.3; s <= S_REST; s += 0.02) pts.push([s, carState(s).pos]);
  const pos = [], idx = [], sv = [];
  for (let i = 0; i < pts.length; i++) {
    const [s, p] = pts[i]; const q = pts[Math.min(i + 1, pts.length - 1)][1], o = pts[Math.max(i - 1, 0)][1];
    const dir = q.clone().sub(o); dir.y = 0; dir.normalize();
    const side = V3(-dir.z, 0, dir.x);
    const w = s < S_EXIT ? 1.6 : 1.1;
    for (const k of [-1, 1]) { const x = p.x + side.x * w * k, z = p.z + side.z * w * k; pos.push(x, terrainH(x, z) + 0.05, z); sv.push(s); }
  }
  for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
  const m = new THREE.Mesh(g, trailMat); m.receiveShadow = true; scene.add(m);
  return { mesh: m, svals: pts.map(p => p[0]) };
})();
function updateTrail(s) {
  let n = 0; while (n < trail.svals.length && trail.svals[n] <= s) n++;
  trail.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
}
const prints = (() => {
  const geo = new THREE.CircleGeometry(0.06, 6).rotateX(-Math.PI / 2);
  const n = 160;
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a5468, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }), n);
  const list = [];
  for (let s = 19.0; s < 30 && list.length < n; s += 0.12) {
    const st = deerState(s); const side = list.length % 2 ? 1 : -1;
    const f = V3(Math.cos(st.yaw), 0, -Math.sin(st.yaw)); const sd = V3(-f.z, 0, f.x);
    const p = st.pos.clone().addScaledVector(sd, side * 0.13);
    if (list.length && list[list.length - 1][1].distanceTo(p) < 0.55) continue;
    list.push([s, p]);
  }
  const mat = new THREE.Matrix4();
  list.forEach(([s, p], i) => { mat.makeTranslation(p.x, terrainH(p.x, p.z) + 0.03, p.z); m.setMatrixAt(i, mat); });
  m.count = 0; scene.add(m);
  return { m, list };
})();
function updatePrints(s) { let n = 0; while (n < prints.list.length && prints.list[n][0] <= s) n++; prints.m.count = n; }

/* ------------------------------------------------------- post-traitement */
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(1); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.55, 0.65, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 1 }, uBar: { value: 0.128 }, uVig: { value: 0.32 }, uFlash: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uFade; uniform float uBar; uniform float uVig; uniform float uFlash;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 c = uv-0.5;
      float ca = 0.0018*dot(c,c)*4.;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c*ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c*ca).b;
      // étalonnage : ombres froides, hautes lumières un peu chaudes
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(col, col*vec3(0.92,0.98,1.08), smoothstep(0.5,0.0,l));
      col += vec3(0.004,0.007,0.012);
      col = mix(vec3(l), col, 0.92);
      // vignette
      float v = smoothstep(0.95, 0.25, length(c*vec2(1.25,1.0)));
      col *= mix(1.-uVig, 1., v);
      // grain
      float g = h(floor(uv*vec2(1920.,1080.)) + fract(uTime*7.31)*vec2(213.,97.)) - 0.5;
      col += g*0.035*(0.35+0.65*(1.-l));
      col = col*uFade + vec3(uFlash);
      // bandes cinéma 2.39:1
      if (uv.y < uBar || uv.y > 1.-uBar) col = vec3(0.);
      gl_FragColor = vec4(col, 1.);
    }`,
});
composer.addPass(grade);

/* ------------------------------------------------------------ découpage */
// Le temps du film (t) et le temps du récit (s) ne coïncident pas toujours : ralentis, ellipses.
function noise1(t, seed) { return vnoise(t, seed * 13.7) * 2 - 1; }
function shake(t, amp, freq, seed = 1) { return V3(noise1(t * freq, seed), noise1(t * freq, seed + 1), noise1(t * freq, seed + 2)).multiplyScalar(amp); }
function carPosAt(s) { return carState(s).pos; }
// rampe de vitesse du plan de l'accident
const CRASH_T0 = 14.0, CRASH_T1 = 19.55, CRASH_S0 = 12.92;
const crashRate = t => {
  let r = 1;
  r = lerp(r, 0.38, smooth(14.85, 15.1, t));
  r = lerp(r, 1.0, smooth(17.35, 17.7, t));
  return r;
};
const crashTable = (() => { const a = []; let s = CRASH_S0; const dt = 1 / 600; for (let t = CRASH_T0; t <= CRASH_T1 + 0.01; t += dt) { a.push(s); s += crashRate(t) * dt; } return a; })();
const crashS = t => crashTable[clamp(Math.round((t - CRASH_T0) * 600), 0, crashTable.length - 1)];

const REST_STATE = carState(30);
const CUTS = [0, 5.0, 9.0, 12.6, 14.0, 19.55, 20.35, 25.9, 30];
function shotAt(t) {
  const sh = { s: t, pos: V3(), look: V3(), fov: 40, roll: 0, focus: V3(), shadowR: 60, fade: 1, exposure: 1.0, bloom: 0.55, beam: 1 };
  if (t < 5.0) { // 1. Le col, vu de haut : deux phares dans l'immensité
    sh.s = t;
    const u = t / 5;
    const c = carPosAt(sh.s);
    const r0 = roadAt(D_START + 50);
    const base = V3(r0.x, r0.y, r0.z);
    sh.pos.copy(base).add(V3(r0.rx * 150 - r0.tx * 70, 95 - 10 * u, r0.rz * 150 - r0.tz * 70)).add(V3(r0.tx, 0, r0.tz).multiplyScalar(35 * u));
    sh.look.copy(c).add(V3(r0.tx * 30, 0, r0.tz * 30)).lerp(base.clone().add(V3(r0.tx * 120, 0, r0.tz * 120)), 0.35);
    sh.fov = 38; sh.focus.copy(c); sh.shadowR = 160;
    sh.fade = smooth(0, 1.6, t);
    sh.pos.add(shake(t, 0.4, 0.3));
    sh.exposure = 1.0; sh.bloom = 0.5; sh.beam = 1.6;
  } else if (t < 9.0) { // 2. Au ras de la route : elle passe
    sh.s = t;
    const st = carState(sh.s); const r = roadAt(preState(sh.s).d);
    const u = (t - 5) / 4;
    const fwd = lerp(7.5, -3.5, u);
    sh.pos.set(st.pos.x + r.tx * fwd - r.rx * 4.7, 0, st.pos.z + r.tz * fwd - r.rz * 4.7);
    sh.pos.y = roadY(preState(sh.s).d + fwd) + 0.85;
    sh.look.copy(st.pos).add(V3(r.tx * lerp(1.0, -0.5, u), 0.1, r.tz * lerp(1.0, -0.5, u)));
    sh.pos.add(shake(t, 0.05, 4, 3));
    sh.fov = 38; sh.focus.copy(st.pos); sh.shadowR = 40;
    sh.exposure = 1.15; sh.beam = 0.55;
  } else if (t < 12.6) { // 3. Sur le capot : la neige vient à nous, puis deux yeux
    sh.s = t;
    const st = carState(sh.s);
    const brake = smooth(12.15, 12.35, sh.s);
    const local = V3(0.95, 0.52, -0.3);
    sh.pos.copy(local.applyQuaternion(st.quat).add(st.pos));
    const ahead = V3(30, -0.9 - 1.2 * brake, -0.3).applyQuaternion(st.quat).add(st.pos);
    sh.look.copy(ahead);
    sh.pos.add(shake(t, 0.012 + 0.02 * brake, 9, 5));
    sh.fov = 52; sh.focus.copy(st.pos).add(V3(0, 0, 0)); sh.shadowR = 50; sh.roll = 0.004 * Math.sin(t * 3);
    sh.exposure = 1.0; sh.beam = 0.0;
  } else if (t < 14.0) { // 4. Le cerf, figé dans la lumière
    sh.s = 12.6 + (t - 12.6) * 0.55;
    const r = roadAt(D_DEER);
    const dp = DEER_ROAD.clone();
    const u = (t - 12.6) / 1.4;
    sh.pos.copy(dp).add(V3(-r.tx * lerp(4.6, 3.9, u) + r.rx * 1.1, 0, -r.tz * lerp(4.6, 3.9, u) + r.rz * 1.1)); sh.pos.y = roadY(D_DEER - 4.3) + 0.95;
    sh.look.copy(dp).add(V3(r.tx * 0.2, 1.42, r.tz * 0.2));
    sh.pos.add(shake(t, 0.025, 1.5, 7));
    sh.fov = 30; sh.focus.copy(dp); sh.shadowR = 30;
    sh.bloom = 0.6; sh.exposure = 0.9; sh.beam = 0.5;
  } else if (t < CRASH_T1) { // 5. L'embardée, au ralenti
    sh.s = crashS(t);
    const F = HL_DIR;
    const anchor = EXIT.P.clone().addScaledVector(EXIT.D, L_ROLL * 0.5);
    sh.pos.copy(REST_STATE.pos).addScaledVector(EXIT.D, 7.5).addScaledVector(F, 13.5);
    sh.pos.y = Math.max(terrainH(sh.pos.x, sh.pos.z) + 1.6, EXIT.P.y + 1.5);
    const cp = carPosAt(sh.s);
    const lag = carPosAt(Math.max(CRASH_S0, sh.s - 0.2));
    sh.look.copy(lag.lerp(cp, 0.5)).lerp(anchor, 0.12); sh.look.y += 0.2;
    sh.pos.add(shake(t, 0.03 + 0.1 * bump(sh.s, 14.58, 14.85) + 0.05 * bump(sh.s, 15.1, 15.3), 7, 9));
    sh.fov = 38; sh.focus.copy(anchor); sh.shadowR = 45;
    sh.exposure = 1.1; sh.bloom = 0.6; sh.beam = 0.45;
    if (t > CRASH_T1 - 0.05) sh.fade = 0;
  } else if (t < 20.35) { // silence
    sh.s = 18.5; sh.fade = 0; sh.pos.copy(REST_STATE.pos).add(V3(0, 5, 0)); sh.look.copy(REST_STATE.pos);
  } else if (t < 25.9) { // 7. Après. Le phare qui reste, la neige, le cerf qui revient
    sh.s = 19.0 + (t - 20.35);
    const u = (t - 20.35) / 5.55;
    const B = DEER_PATH2[2];
    let perp = V3(-HL_DIR.z, 0, HL_DIR.x); if (perp.dot(EXIT.D) > 0) perp.negate();
    sh.pos.copy(HL_POS).addScaledVector(HL_DIR, -lerp(8.6, 7.6, u)).addScaledVector(perp, lerp(4.2, 3.8, u));
    sh.pos.y = terrainH(sh.pos.x, sh.pos.z) + 0.95;
    sh.look.copy(B).lerp(HL_POS, 0.62).addScaledVector(perp, -0.2); sh.look.y = terrainH(sh.look.x, sh.look.z) + 0.15;
    sh.pos.add(shake(t, 0.02, 0.5, 11));
    sh.fov = 38; sh.focus.copy(HL_POS.clone().lerp(B, 0.5)); sh.shadowR = 30;
    sh.fade = smooth(20.35, 21.2, t);
    sh.exposure = 1.25;
  } else { // 8. Là-haut. Un point orange qui bat dans la forêt
    sh.s = 24.45 + (t - 25.9);
    const u = (t - 25.9) / 4.1;
    const c = REST_STATE.pos;
    const r = roadAt(D_SW + 10);
    sh.pos.copy(c).add(V3(-r.tx * 40 + r.rx * 55, 0, -r.tz * 40 + r.rz * 55)).multiplyScalar(1);
    sh.pos.addScaledVector(V3(-r.tx + r.rx, 0, -r.tz + r.rz).normalize(), 25 * u);
    sh.pos.y = c.y + 48 + 22 * u;
    sh.look.copy(c).lerp(roadAt(D_SW + 5), 0.0); sh.look.y = c.y - 2;
    sh.pos.add(shake(t, 0.25, 0.25, 13));
    sh.fov = 34; sh.focus.copy(c); sh.shadowR = 90;
    sh.fade = 1 - smooth(28.35, 29.25, t);
    sh.exposure = 1.05; sh.bloom = 0.45; sh.beam = 0.8;
  }
  return sh;
}

function buildForest() {
const keepClear = [];
for (let s = S_SW; s <= S_REST; s += 0.05) keepClear.push([carState(s).pos, 3.4]);
for (let u = 0; u <= 1; u += 0.02) keepClear.push([deerCurve2.getPointAt(u), 2.2]);
keepClear.push([DEER_ESC, 3]);
for (let t = 9.0; t < 25.9; t += 0.2) {
  if (t > CRASH_T1 && t < 20.35) continue;
  const sh = shotAt(t);
  const dir = sh.look.clone().sub(sh.pos); const len = Math.min(dir.length(), 30); dir.normalize();
  for (let k = 0; k <= len; k += 1.5) keepClear.push([sh.pos.clone().addScaledVector(dir, k), k < 6 ? 7.0 : 2.6]);
}
  const kcMin = V3(1e9, 0, 1e9), kcMax = V3(-1e9, 0, -1e9);
  for (const [p, r] of keepClear) { kcMin.x = Math.min(kcMin.x, p.x - r); kcMin.z = Math.min(kcMin.z, p.z - r); kcMax.x = Math.max(kcMax.x, p.x + r); kcMax.z = Math.max(kcMax.z, p.z + r); }
  {
  const CH = 90;
  const chunks = new Map();
  const rnd = mulberry32(77);
  let count = 0;
  for (let d = -60; d < ROAD_LEN + 60; d += 2.6) {
    const r = roadAt(clamp(d, 0, ROAD_LEN));
    for (let sd = -330; sd <= 330; sd += 2.6) {
      const jx = (rnd() - 0.5) * 2.6, jz = (rnd() - 0.5) * 2.6;
      const x = r.x + r.rx * sd + r.tx * (d - clamp(d, 0, ROAD_LEN)) + jx, z = r.z + r.rz * sd + r.tz * (d - clamp(d, 0, ROAD_LEN)) + jz;
      const q = roadQuery(x, z);
      if (q && Math.abs(q.d - d) > 3 && Math.abs(sd) > 20) continue; // évite les doublons dans les virages
      const a = q ? Math.abs(q.sd) : 999;
      if (a < 9.5) continue;
      const dens = smooth(0.36, 0.58, fbm(x / 70 + 11, z / 70 - 4, 3)) * smooth(9.5, 16, a);
      if (rnd() > dens * 0.32) continue;
      const nrm = terrainNormal(x, z); if (nrm.y < 0.72) continue;
      let blocked = false;
      if (x > kcMin.x && x < kcMax.x && z > kcMin.z && z < kcMax.z) for (const [p, rad] of keepClear) { const dx = p.x - x, dz = p.z - z; if (dx * dx + dz * dz < rad * rad) { blocked = true; break; } }
      if (blocked) continue;
      
      const key = Math.floor(x / CH) + ',' + Math.floor(z / CH);
      let c = chunks.get(key); if (!c) chunks.set(key, c = [[], [], []]);
      const sc = 0.65 + 0.75 * rnd() * rnd() + 0.25 * rnd();
      c[Math.floor(rnd() * 3)].push([x, terrainH(x, z) - 0.2, z, sc, rnd() * 6.28, (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.06]);
      count++;
    }
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = V3();
  for (const [key, lists] of chunks) {
    const entry = { hi: [], lo: [], center: V3() };
    let n = 0;
    for (let v = 0; v < 3; v++) {
      const list = lists[v]; if (!list.length) continue;
      const hi = new THREE.InstancedMesh(pineHi[v], treeMat, list.length);
      const lo = new THREE.InstancedMesh(pineLo[v], treeMat, list.length);
      list.forEach((t, i) => {
        e.set(t[5], t[4], t[6]); q.setFromEuler(e); sv.set(t[3], t[3] * (0.9 + 0.2 * hash2(i, v)), t[3]);
        m.compose(V3(t[0], t[1], t[2]), q, sv); hi.setMatrixAt(i, m); lo.setMatrixAt(i, m);
        entry.center.x += t[0]; entry.center.y += t[1]; entry.center.z += t[2]; n++;
      });
      hi.castShadow = lo.castShadow = true; hi.receiveShadow = lo.receiveShadow = true;
      hi.computeBoundingSphere(); lo.computeBoundingSphere();
      scene.add(hi, lo); entry.hi.push(hi); entry.lo.push(lo);
    }
    entry.center.divideScalar(Math.max(1, n));
    treeChunks.push(entry);
  }
  console.log('arbres', count, 'chunks', treeChunks.length);
}
}
/* ---------------------------------------------------------------- rendu */
buildForest();

const capWhere = document.getElementById('where'), capTitle = document.getElementById('title');
const tmpV = V3();
function renderAt(t) {
  const sh = shotAt(t);
  if (window.CAM_OVERRIDE) { const o = window.CAM_OVERRIDE; sh.pos.set(...o.pos); sh.look.set(...o.look); sh.fov = o.fov || 40; sh.fade = 1; if (o.s !== undefined) sh.s = o.s; }
  const s = sh.s;
  // voiture
  const cs = carState(s);
  car.position.copy(cs.pos); car.quaternion.copy(cs.quat);
  carParts.wheels.forEach(w => { w.spin.rotation.z = -cs.wheelAngle; if (w.front) w.steer.rotation.y = cs.steer; });
  carParts.cabin.scale.y = 1 - 0.22 * cs.crush; carParts.cabin.position.x = 0.06 * cs.crush;
  carParts.cabin.rotation.x = 0.04 * cs.crush;
  carParts.hlMat[0].color.setRGB(6 * cs.hlL + 0.02, 5.6 * cs.hlL + 0.02, 4.8 * cs.hlL + 0.02);
  carParts.hlMat[1].color.setRGB(6 * cs.hlR, 5.6 * cs.hlR, 4.8 * cs.hlR);
  spotL.intensity = HL_INT * cs.hlL; spotR.intensity = HL_INT * cs.hlR;
  beamL.material.uniforms.uInt.value = cs.hlL * sh.beam; beamR.material.uniforms.uInt.value = cs.hlR * sh.beam;
  const brake = cs.brake ? 1 : 0;
  const tailOn = cs.onRoad || s < 14.6 ? 1 : 0;
  carParts.tlMat.color.setRGB((1.2 + 3.5 * brake) * tailOn + 0.05, 0.02, 0.01);
  tailLight.intensity = (2 + 6 * brake) * tailOn;
  carParts.blinkMat.color.setRGB(0.05 + 7 * cs.hazard, 0.02 + 2.6 * cs.hazard, 0.0);
  hazF.intensity = hazR.intensity = 9 * cs.hazard;
  // cerf
  poseDeer(deerState(s));
  // les yeux du cerf renvoient les phares
  {
    deer.updateMatrixWorld(true);
    const eye = deerParts.head.getWorldPosition(tmpV);
    let glow = 0;
    for (const sp of [spotL, spotR]) {
      if (sp.intensity <= 0) continue;
      const lp = sp.getWorldPosition(V3()), ld = sp.target.getWorldPosition(V3()).sub(lp).normalize();
      const v = eye.clone().sub(lp); const dist = v.length(); v.divideScalar(dist);
      glow += smooth(0.9, 0.98, v.dot(ld)) * (sp.intensity / HL_INT) * Math.min(1, 900 / (dist * dist));
    }
    const look = deerState(s).headYaw;
    deerParts.eyeMat.color.setRGB(2.2 * glow, 3.2 * glow, 1.4 * glow);
  }
  heroTree.rotation.set(0, 0, 0);
  if (s > 16.2) { const k = s - 16.2; heroTree.rotation.z = 0.035 * Math.exp(-k * 2.2) * Math.sin(k * 11); heroTree.rotation.x = 0.02 * Math.exp(-k * 2.2) * Math.sin(k * 9 + 1); }
  updateTrail(s); updatePrints(s);
  // caméra
  camera.position.copy(sh.pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(sh.look);
  camera.rotateZ(sh.roll);
  camera.fov = sh.fov; camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  updateTreeLOD(camera.position);
  // ombre de la lune autour du sujet
  moon.target.position.copy(sh.focus);
  moon.position.copy(sh.focus).addScaledVector(MOON_DIR, 400);
  const sc = moon.shadow.camera; sc.left = sc.bottom = -sh.shadowR; sc.right = sc.top = sh.shadowR; sc.updateProjectionMatrix();
  // particules : uniformes partagés
  car.updateMatrixWorld(true);
  const hlP = [spotL, spotR].map(sp => sp.getWorldPosition(V3()));
  const hlD = [spotL, spotR].map((sp, i) => sp.target.getWorldPosition(V3()).sub(hlP[i]).normalize());
  const hlI = [spotL.intensity / HL_INT, spotR.intensity / HL_INT];
  const haz = hazF.getWorldPosition(V3()).lerp(hazR.getWorldPosition(V3()), 0.5);
  const scale = H / (2 * Math.tan(THREE.MathUtils.degToRad(sh.fov / 2)));
  for (const f of [flakesNear, flakesFar]) {
    const u = f.material.uniforms;
    u.uTime.value = t; u.uCam.value.copy(camera.position); u.uScale.value = scale;
    u.uHLp.value = hlP; u.uHLd.value = hlD; u.uHLi.value = hlI; u.uHaz.value.copy(haz); u.uHazI.value = cs.hazard;
  }
  {
    const u = burstMat.uniforms;
    u.uS.value = s; u.uScale.value = scale; u.uHLp.value = hlP; u.uHLd.value = hlD; u.uHLi.value = hlI; u.uHaz.value.copy(haz); u.uHazI.value = cs.hazard;
  }
  skyMat.uniforms.uTime.value = t;
  renderer.toneMappingExposure = sh.exposure;
  bloom.strength = sh.bloom;
  grade.uniforms.uTime.value = t;
  grade.uniforms.uFade.value = sh.fade;
  // textes
  capWhere.style.opacity = (smooth(0.9, 1.9, t) * (1 - smooth(3.6, 4.5, t))).toFixed(3);
  capTitle.style.opacity = smooth(28.9, 29.5, t).toFixed(3);
  if (window.PRE_RENDER) window.PRE_RENDER();
  composer.render();
}

window.FILM = { W, H, FPS, DURATION, frames: FPS * DURATION, CUTS };
window.renderFrame = (i) => { renderAt(i / FPS); return true; };
window.renderTime = (t) => { renderAt(t); return true; };
window.DBG = { car, spotL, spotR, carState, deerState, shotAt, terrainH, roadAt, roadQuery, HL_POS, HL_DIR, DEER_PATH2, EXIT, REST_STATE, scene, beamL, beamR, flakesNear, flakesFar, bursts, D_SW, D_DEER };
window.debugInfo = () => ({ ROAD_LEN, dCurve, D_SW, D_START, EXIT: { P: EXIT.P.toArray(), D: EXIT.D.toArray(), speed: EXIT.speed, yawRel: EXIT.yawRel }, REST: REST_STATE.pos.toArray(), L_ROLL, HL_DIR: HL_DIR.toArray() });
const qT = new URLSearchParams(location.search).get('t');
renderAt(qT ? parseFloat(qT) : 0);
window.READY = true;
