// La partition : instants clés du film (en secondes) et trajectoire de la voiture.
import * as THREE from 'three';
import { simulateCrash, SIM_CG } from './sim.js';
import { groundY, H, ROAD } from './world.js';
import { smoothstep, clamp, lerp } from './util.js';

export const T = {
  shot2: 5.0, shot3: 9.0, shot4: 13.0, jolt: 16.88, jerk: 17.10, shot5: 17.36, simStart: 17.60,
  hazard: 25.9, titleIn: 27.5, fadeOut: 29.15, end: 30.0,
};
export const V_DRIVE = 21;
export const J = { x: 1.8, z: -11 };             // là où la conductrice donne le coup de volant
export const A_D = 0.22;                          // direction de la glissade (rad, vers la droite)
export const D = { x: Math.sin(A_D), z: -Math.cos(A_D) };
export const P0 = { x: 2.77, z: -20.70 };         // début de la simulation
export const V0 = 18;

export const crash = simulateCrash({ P0, D, v0: V0, w0: -0.3, trip: 0.04, mu: { wSnow: 1.0 }, dur: 9 });

// ---- temps du film -> temps de la simulation (ralenti pendant l'envol)
const speedAt = (tau) => {
  if (tau < 0.06) return 1;
  if (tau < 0.16) return lerp(1, 0.2, smoothstep(0.06, 0.16, tau));
  if (tau < 0.84) return 0.2;
  if (tau < 0.90) return lerp(0.2, 1, smoothstep(0.84, 0.90, tau));
  return 1;
};
const WARP = [];
{
  let tau = 0, t = T.simStart; const dt = 1 / 2000;
  WARP.push([t, 0]);
  while (tau < 9) { tau += speedAt(tau) * dt; t += dt; if (WARP.length < 1e6 && Math.round((t - T.simStart) * 2000) % 4 === 0) WARP.push([t, tau]); }
}
export function simTime(t) {
  if (t <= T.simStart) return t - T.simStart;
  let lo = 0, hi = WARP.length - 1;
  if (t >= WARP[hi][0]) return WARP[hi][1] + (t - WARP[hi][0]);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (WARP[m][0] <= t) lo = m; else hi = m; }
  const a = WARP[lo], b = WARP[hi];
  return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
}
export function filmTime(tau) {
  for (let i = 1; i < WARP.length; i++) if (WARP[i][1] >= tau) { const a = WARP[i - 1], b = WARP[i]; return a[0] + (b[0] - a[0]) * (tau - a[1]) / (b[1] - a[1]); }
  return WARP[WARP.length - 1][0];
}
export const SPEED = speedAt;

// ---- pose de la voiture à l'instant t
const yawQ = new THREE.Quaternion(), pitchQ = new THREE.Quaternion(), rollQ = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const PSI_S = Math.PI / 2 - A_D - 0.22;

export function carPose(t) {
  const out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), speed: 0, phase: 'drive', tau: simTime(t), bodyRoll: 0, bodyPitch: 0, steer: 0, heading: 0 };
  if (t < T.jerk) {
    // conduite : file de droite, légère dérive quand le regard se lève vers le ciel
    const z = J.z + V_DRIVE * (T.jerk - t);
    const drift = 0.22 * smoothstep(14.2, 16.9, t);
    const weave = 0.06 * Math.sin(t * 0.9) + 0.03 * Math.sin(t * 2.3);
    const x = J.x + drift + weave - 0.22;
    const dx = (0.22 * (smoothstep(14.2, 16.9, t + 0.05) - smoothstep(14.2, 16.9, t - 0.05)) / 0.1 + 0.054 * Math.cos(t * 0.9) + 0.069 * Math.cos(t * 2.3));
    const heading = Math.atan2(dx, V_DRIVE); // positif = vers la droite
    out.pos.set(x, groundY(x, z) - 0.02, z);
    out.quat.setFromAxisAngle(Y, -heading);
    out.speed = V_DRIVE; out.heading = heading;
    // secousse quand les roues droites mordent la neige
    const j = t - T.jolt;
    out.bodyRoll = j > 0 ? -0.025 * Math.sin(j * 40) * Math.exp(-j * 6) : 0;
    out.bodyPitch = 0.004 * Math.sin(t * 7.3) + 0.003 * Math.sin(t * 11.1);
    return out;
  }
  if (t < T.simStart) {
    // coup de volant : la voiture part en tête-à-queue (Hermite entre J et P0)
    out.phase = 'spin';
    const Tt = T.simStart - T.jerk, u = (t - T.jerk) / Tt;
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
    const v0x = 0, v0z = -V_DRIVE, v1x = D.x * V0, v1z = D.z * V0;
    const x = h00 * J.x + h10 * Tt * v0x + h01 * P0.x + h11 * Tt * v1x;
    const z = h00 * J.z + h10 * Tt * v0z + h01 * P0.z + h11 * Tt * v1z;
    const yaw = PSI_S * (u * u * (3 - 2 * u)) * (0.7 + 0.3 * u);
    out.pos.set(x, groundY(x, z) - 0.02, z);
    out.quat.setFromAxisAngle(Y, yaw);
    out.speed = lerp(V_DRIVE, V0, u);
    out.bodyRoll = -0.07 * Math.sin(u * Math.PI * 0.8);
    out.steer = 1;
    return out;
  }
  // simulation
  out.phase = 'sim';
  const tau = out.tau;
  const s = crash.sample(tau);
  const yaw = PSI_S + 0.33 * (1 - Math.exp(-tau / 0.7));
  yawQ.setFromAxisAngle(Y, yaw);
  const cx = P0.x + D.x * s.xi, cz = P0.z + D.z * s.xi;
  // inclinaison de l'axe long selon la pente du terrain sous la voiture
  const lz = new THREE.Vector3(0, 0, 1).applyQuaternion(yawQ);
  const gF = H(cx - lz.x * 1.8, cz - lz.z * 1.8), gB = H(cx + lz.x * 1.8, cz + lz.z * 1.8);
  const g0 = crash.G(s.xi);
  const hAbove = s.y - g0;
  let beta = Math.atan2(gF - gB, 3.6) * smoothstep(2.6, 0.9, hAbove);
  // une fois sur le toit, l'axe long suit le sol
  pitchQ.setFromAxisAngle(X, beta);
  rollQ.setFromAxisAngle(Z, s.th);
  out.quat.copy(yawQ).multiply(pitchQ).multiply(rollQ);
  const cg = new THREE.Vector3(0, SIM_CG, 0).applyQuaternion(out.quat);
  out.pos.set(cx, s.y, cz).sub(cg);
  out.speed = Math.hypot(s.vx, s.vy);
  out.th = s.th; out.hAbove = hAbove; out.yaw = yaw;
  out.steer = 1;
  return out;
}
