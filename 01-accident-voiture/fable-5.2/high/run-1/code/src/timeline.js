// Chorégraphie : tout est fonction pure du temps (rendu image par image, déterministe).
import * as THREE from 'three';
import { clamp, lerp, smooth, ease, hash2 } from './util.js';
import { roadX, roadDX, roadY, roadYaw, surfaceH } from './path.js';

export const FPS = 30, DURATION = 30;
export const TB = 12.0;          // coup de frein
export const TI = 15.6;          // impact
export const SPEED = 13;         // m/s
export const LANE = -1.25;       // voie de droite
const ZB = -24;                  // position z au moment du freinage

// --- temps « physique » : ralenti pendant le vol du sapin ---------------------------------
export const SLO = 1 / 3, T_SLO0 = 15.9, T_SLO1 = 18.3;
export function worldTime(t) {
  if (t <= T_SLO0) return t;
  if (t <= T_SLO1) return T_SLO0 + (t - T_SLO0) * SLO;
  return T_SLO0 + (T_SLO1 - T_SLO0) * SLO + (t - T_SLO1);
}
export const FLIGHT = 1.0;                         // durée physique du vol
export const TW_LAND = TI + FLIGHT;                // atterrissage (temps physique)

// --- trajet sur la route ------------------------------------------------------------------
const DT = 1 / 120, NT = Math.ceil((TB + 3) / DT);
const zTab = new Float32Array(NT + 2);
{
  let z = ZB; zTab[0] = z;
  for (let i = 1; i < NT + 2; i++) { z -= SPEED * DT / Math.sqrt(1 + roadDX(z) ** 2); zTab[i] = z; }
}
export function zAt(t) {
  const f = clamp((TB - t) / DT, 0, NT), i = Math.floor(f);
  return lerp(zTab[i], zTab[i + 1], f - i);
}
function roadPose(t) { const z = zAt(t); return { x: roadX(z) + LANE, z, yaw: roadYaw(z) }; }

// --- lieu de l'accident ---------------------------------------------------------------------
export const TREE = { x: roadX(13) + 7.2, z: 13 };
const YR = roadYaw(12);
export const PSI_F = YR + 0.92;                    // cap de la voiture à l'impact
const PSI_M = YR + 0.42;                           // direction du mouvement à l'impact
const HF = { x: Math.sin(PSI_F), z: Math.cos(PSI_F) };
const C_IMP = { x: TREE.x - HF.x * 2.2, z: TREE.z - HF.z * 2.2 };
export const STAG0 = { x: roadX(0) - 1.5, z: 0 };

// glissade : spline passant derrière le cerf jusqu'au grand pin
const slide = (() => {
  const Pa = roadPose(TB - 0.7), P0 = roadPose(TB);
  const pts = [
    new THREE.Vector3(Pa.x, 0, Pa.z), new THREE.Vector3(P0.x, 0, P0.z),
    new THREE.Vector3(roadX(0) + 2.3, 0, 0),
    new THREE.Vector3(C_IMP.x, 0, C_IMP.z),
    new THREE.Vector3(C_IMP.x + Math.sin(PSI_M) * 6, 0, C_IMP.z + Math.cos(PSI_M) * 6),
  ];
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const N = 400, P = [], L = [0];
  for (let i = 0; i <= N; i++) {
    P.push(curve.getPoint(0.25 + 0.5 * i / N));
    if (i) L.push(L[i - 1] + P[i].distanceTo(P[i - 1]));
  }
  const total = L[N];
  function at(q) {
    const s = clamp(q) * total; let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= s) lo = m; else hi = m; }
    const f = (s - L[lo]) / Math.max(1e-6, L[hi] - L[lo]);
    const a = P[lo], b = P[hi];
    return { x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  return { at, total };
})();
const KQ = 0.22;
const SLIPMAX = PSI_F - slide.at(1).yaw;
export const SLIDE_LEN = slide.total;

function wheelHeights(p) {
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const h = (lx, lz) => surfaceH(p.x + lx * c + lz * s, p.z - lx * s + lz * c);
  return [h(0.7, 1.12), h(-0.7, 1.12), h(0.7, -1.12), h(-0.7, -1.12)];
}

// pose de la voiture au temps physique tw
export function carPose(tw) {
  const p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, spin: 0, crush: 0, speed: SPEED };
  if (tw <= TB) {
    const r = roadPose(tw); p.x = r.x; p.z = r.z; p.yaw = r.yaw;
    const curv = (roadYaw(r.z + 2) - roadYaw(r.z - 2)) / 4;
    p.steer = curv * 3.2; p.roll = -curv * 4.0;
    p.spin = SPEED * tw / 0.31;
    p.pitch = 0.03 * smooth(TB - 0.12, TB, tw);
  } else if (tw < TI) {
    const u = (tw - TB) / (TI - TB), q = u * (1 + KQ) - KQ * u * u;
    const s = slide.at(q);
    p.x = s.x; p.z = s.z;
    p.yaw = s.yaw + SLIPMAX * smooth(0.18, 1, u) + 0.05 * Math.sin(u * 9) * (1 - u);
    p.pitch = 0.04 - 0.012 * u;
    p.roll = 0.055 * Math.sin(Math.PI * u);
    p.steer = 0.5 * smooth(0, 0.1, u) - 0.95 * smooth(0.3, 0.65, u);
    p.spin = SPEED * TB / 0.31;                       // roues bloquées
    p.speed = slide.total / (TI - TB) * (1 + KQ - 2 * KQ * u);
  } else {
    const dt = tw - TI;
    p.yaw = PSI_F + 0.17 * (1 - Math.exp(-5 * dt));
    const L = 1.82 - 0.24 * (1 - Math.exp(-dt / 0.04)) + 0.05 * smooth(0.1, 0.7, dt);
    const nx = TREE.x - HF.x * 0.38, nz = TREE.z - HF.z * 0.38;
    p.x = nx - Math.sin(p.yaw) * L; p.z = nz - Math.cos(p.yaw) * L;
    p.pitch = 0.10 * Math.exp(-5 * dt) * Math.cos(13 * dt);
    p.roll = -0.05 * Math.exp(-4 * dt) * Math.sin(11 * dt);
    p.steer = -0.95; p.spin = SPEED * TB / 0.31; p.crush = 1; p.speed = 0;
  }
  const h = wheelHeights(p);
  p.y = (h[0] + h[1] + h[2] + h[3]) / 4;
  p.pitch += ((h[2] + h[3]) - (h[0] + h[1])) / 2 / 2.24;
  p.roll += ((h[0] + h[2]) - (h[1] + h[3])) / 2 / 1.4;
  return p;
}

// point local voiture -> monde (sans tangage/roulis)
export function carLocal(p, lx, ly, lz) {
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  return new THREE.Vector3(p.x + lx * c + lz * s, p.y + ly, p.z - lx * s + lz * c);
}

// --- lumières de la voiture -----------------------------------------------------------------
const flick = (tw, k) => hash2(Math.floor(tw * 34), k);
export const T_HAZARD = 19.6, T_DOOR = 20.5, T_EXIT = 21.0;
export function carLights(t, tw) {
  const dt = tw - TI;
  let headL = 1, headR = 1;
  if (dt > 0) {
    headR = dt < 0.28 ? (flick(tw, 3) > 0.5 ? 0.9 : 0.05) : 0;
    headL = dt < 1.5 ? (flick(tw, 7) > 0.35 ? 0.95 : 0.15) : 0.85;
    if (dt > 1.5 && flick(tw * 0.5, 11) > 0.94) headL = 0.3;
  }
  const brake = smooth(TB - 0.14, TB - 0.06, tw) * (1 - smooth(TI + 0.6, TI + 0.9, tw));
  const tail = 0.22 + 0.78 * brake;
  let haz = 0;
  if (t > T_HAZARD) {
    const ph = ((t - T_HAZARD) % 0.8) / 0.8;
    haz = ph < 0.5 ? smooth(0, 0.07, ph) : 1 - smooth(0.5, 0.62, ph);
  }
  const interior = smooth(T_DOOR, T_DOOR + 0.25, t);
  const door = -1.15 * ease((t - T_DOOR) / 0.9);
  return { headL, headR, tail, brake, haz, interior, door };
}

// --- le petit sapin -------------------------------------------------------------------------
export const ROOF = { x: 0, y: 1.80, z: -0.75 };
const poseI = carPose(TI);
const firP0 = carLocal(poseI, ROOF.x, ROOF.y, ROOF.z);
const PSI_FL = YR + 0.30;
export const FIR = (() => {
  const x = firP0.x + Math.sin(PSI_FL) * 8.6, z = firP0.z + Math.cos(PSI_FL) * 8.6;
  return { x, z, y: surfaceH(x, z) };
})();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _ax = new THREE.Vector3();
export function firPose(tw) {
  const out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), flying: false, landed: false };
  if (tw < TI) {
    const p = carPose(tw);
    const e = new THREE.Euler(p.pitch, p.yaw, p.roll, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(e);
    out.pos.set(ROOF.x, ROOF.y, ROOF.z).applyQuaternion(q).add(new THREE.Vector3(p.x, p.y, p.z));
    out.quat.copy(q).multiply(_qb.setFromAxisAngle(_ax.set(1, 0, 0), -Math.PI / 2));
    return out;
  }
  const u = clamp((tw - TI) / FLIGHT);
  const yEnd = FIR.y + 1.0;
  out.pos.set(lerp(firP0.x, FIR.x, u), lerp(firP0.y, yEnd, u) + 1.25 * 4 * u * (1 - u), lerp(firP0.z, FIR.z, u));
  let phi = 2.5 * Math.PI * u;
  if (u >= 1) {
    const s = tw - TW_LAND;
    phi += 0.13 * Math.exp(-2.6 * s) * Math.sin(8.5 * s);
    out.pos.y -= 0.04 * (1 - Math.exp(-6 * s));
    out.landed = true;
  } else out.flying = true;
  const qCar = _qa.setFromAxisAngle(_ax.set(0, 1, 0), poseI.yaw).clone();
  const qRoof = qCar.multiply(_qb.setFromAxisAngle(_ax.set(1, 0, 0), -Math.PI / 2));
  const bx = -Math.sin(poseI.yaw), bz = -Math.cos(poseI.yaw);
  out.quat.setFromAxisAngle(_ax.set(-bz, 0, bx).normalize(), phi).multiply(qRoof);
  return out;
}

// --- le cerf : petite simulation précalculée -------------------------------------------------
const SDT = 1 / 120, SN = Math.ceil(DURATION / SDT) + 2;
const stagTab = { x: new Float32Array(SN), z: new Float32Array(SN), yaw: new Float32Array(SN), ph: new Float32Array(SN), amp: new Float32Array(SN) };
const SY0 = -Math.PI / 2 - 0.15, SYH = -1.25, SY1 = -0.45, SY2 = -2.0;
export const STAG1 = { x: STAG0.x - 2.0, z: STAG0.z + 0.7 };
{
  let x = STAG0.x, z = STAG0.z, ph = 0;
  for (let i = 0; i < SN; i++) {
    const t = i * SDT;
    const yaw = SY0 + (SYH - SY0) * ease((t - 13.1) / 0.8) + (SY1 - SYH) * ease((t - 13.9) / 1.1) + (SY2 - SY1) * ease((t - 24.0) / 1.4);
    let amp = 0, rate = 0;
    if (t < 24) {
      const k = ease((t - 13.1) / 0.8);
      x = lerp(STAG0.x, STAG1.x, k); z = lerp(STAG0.z, STAG1.z, k);
      const turning = smooth(13.85, 14.0, t) * (1 - smooth(14.8, 15.1, t));
      amp = 0.55 * turning; rate = 2 * Math.PI * 2.0 * turning;
    } else {
      const v = 1.3 * smooth(24.15, 25.1, t);
      x += Math.sin(yaw) * v * SDT; z += Math.cos(yaw) * v * SDT;
      const turning = smooth(24.0, 24.2, t) * (1 - smooth(25.0, 25.4, t));
      amp = Math.max(v / 1.3, 0.5 * turning); rate = 2 * Math.PI * Math.max(v / 1.45, 1.1 * turning);
    }
    ph += rate * SDT;
    stagTab.x[i] = x; stagTab.z[i] = z; stagTab.yaw[i] = yaw; stagTab.ph[i] = ph; stagTab.amp[i] = amp;
  }
}
function tab(a, t) { const f = clamp(t / SDT, 0, SN - 2), i = Math.floor(f); return lerp(a[i], a[i + 1], f - i); }
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export function stagPose(t, tw) {
  const p = { x: tab(stagTab.x, t), z: tab(stagTab.z, t), yaw: tab(stagTab.yaw, t), phase: tab(stagTab.ph, t), amp: tab(stagTab.amp, t) };
  const hu = clamp((t - 13.1) / 0.8);
  p.leap = (t > 13.1 && t < 13.9) ? hu : -1;
  p.y = surfaceH(p.x, p.z) + (p.leap >= 0 ? 0.42 * Math.sin(Math.PI * hu) : 0);
  // regard : vers la voiture
  const c = carPose(tw);
  const look = smooth(9.5, 10.1, t) * (1 - smooth(24.0, 24.7, t));
  const rel = clamp(wrapPi(Math.atan2(c.x - p.x, c.z - p.z) - p.yaw), -1.35, 1.35);
  p.neckYaw = lerp(0.12 * Math.sin(t * 0.7), rel, look);
  const alert = smooth(9.5, 10.0, t);
  p.neckPitch = lerp(1.05, 0.52, alert) - 0.1 * smooth(11.5, 11.8, t) * (1 - smooth(13.9, 14.5, t)) + 0.18 * smooth(24.2, 25.2, t);
  p.crouch = 0.05 * smooth(11.5, 11.8, t) * (1 - smooth(13.1, 13.2, t));
  p.earTwitch = Math.max(0, Math.sin(t * 5.1)) ** 12 * 0.7;
  return p;
}

// --- le conducteur ----------------------------------------------------------------------------
export function humanPose(t) {
  const c = carPose(worldTime(Math.max(t, TI + 2)));
  if (t < T_EXIT) return { visible: false };
  let lx, ly, lz, sc = 1, yaw;
  if (t < 25.0) {
    const k = ease((t - T_EXIT) / 1.3);
    lx = lerp(0.35, 1.5, k); lz = lerp(-0.05, -0.45, k); ly = lerp(-0.45, 0, smooth(0.15, 1, k)); sc = lerp(0.8, 1, k);
    yaw = c.yaw + Math.PI / 2 - 0.9 * smooth(0.5, 1, k);
    const w = carLocal(c, lx, 0, lz);
    return { visible: true, x: w.x, z: w.z, y: surfaceH(w.x, w.z) + ly, yaw, scaleY: sc, head: -0.5 * smooth(0.7, 1, k) };
  }
  const w = carLocal(c, 1.35, 0, -3.0);
  return { visible: true, x: w.x, z: w.z, y: surfaceH(w.x, w.z), yaw: Math.atan2(FIR.x - w.x, FIR.z - w.z), scaleY: 1, head: 0 };
}

export { roadPose, C_IMP, HF };
