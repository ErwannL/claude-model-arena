// Découpage : dix plans, trente secondes.
import * as THREE from 'three';
import { clamp, lerp, smooth, ease, wobble } from './util.js';
import { roadX, roadY, surfaceH } from './path.js';
import { TB, TI, LANE, carPose, carLocal, worldTime, zAt, firPose, stagPose, STAG0, STAG1, TREE, FIR, C_IMP, HF, PSI_F } from './timeline.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const CUTS = [0, 4.0, 7.6, 10.6, 12.0, 13.3, 15.9, 18.6, 22.6, 25.4, 30.0];

// pose finale de la voiture (après le choc)
const CF = carPose(TI + 3);
const CFv = V(CF.x, CF.y, CF.z);
const hF = V(Math.sin(CF.yaw), 0, Math.cos(CF.yaw));
const lF = V(Math.cos(CF.yaw), 0, -Math.sin(CF.yaw));

// caméras fixes (servent aussi à dégager les arbres dans leur axe)
const CAM6 = V(roadX(-1) - 11.5, 0, 0.6); CAM6.y = surfaceH(CAM6.x, CAM6.z) + 1.45;
const CAM7 = V(FIR.x - 2.4, FIR.y + 0.95, FIR.z + 3.6);
const AIM7 = V(TREE.x - 0.75, FIR.y + 1.3, TREE.z);
const CAM8 = CFv.clone().addScaledVector(lF, 7.2).addScaledVector(hF, 1.5); CAM8.y = surfaceH(CAM8.x, CAM8.z) + 1.25;
const CAM9 = CFv.clone().addScaledVector(lF, 2.3).addScaledVector(hF, -0.6); CAM9.y = CF.y + 1.62;
const CAM10B = V(FIR.x - 2.6, FIR.y + 8.5, FIR.z + 12.0);

function shake(t, amp, f = 1) {
  return V(wobble(t * 2.3 * f, 1), wobble(t * 2.9 * f, 2), wobble(t * 2.1 * f, 3)).multiplyScalar(amp);
}

export function shotIndex(t) { for (let i = 0; i < CUTS.length - 1; i++) if (t < CUTS[i + 1]) return i; return CUTS.length - 2; }

export function getShot(t) {
  const i = shotIndex(t), t0 = CUTS[i], t1 = CUTS[i + 1], u = (t - t0) / (t1 - t0);
  const tw = worldTime(t), car = carPose(tw), carV = V(car.x, car.y, car.z);
  const s = { idx: i, pos: V(0, 5, 0), target: V(0, 0, 0), fov: 35, roll: 0, fog: 0.010, sub: 4, exposure: 1,
    snowBox: V(40, 20, 40), snowCenter: null, shadowFocus: carV.clone(), shadowSize: 70, fade: 1 };
  switch (i) {
    case 0: { // plan large : la forêt, la nuit, deux phares
      const k = ease(u);
      s.pos.set(roadX(-95) + lerp(30, 24, k), lerp(44, 33, k), lerp(-62, -74, k));
      s.target.copy(carV).add(V(0, 1, 0)).lerp(V(roadX(-120), 0, -120), 0.35);
      s.fov = lerp(30, 27, k); s.fog = 0.0048; s.sub = 4;
      s.snowBox.set(120, 60, 120); s.shadowSize = 170;
      s.fade = smooth(0.1, 1.5, t);
      break;
    }
    case 1: { // travelling : la voiture, le sapin sur le toit
      const k = ease(u), cs = carPose(tw - 0.25);
      const f = V(Math.sin(cs.yaw), 0, Math.cos(cs.yaw)), l = V(Math.cos(cs.yaw), 0, -Math.sin(cs.yaw));
      s.pos.copy(carV).addScaledVector(f, lerp(7.5, 2.6, k)).addScaledVector(l, lerp(1.9, 4.1, k));
      s.pos.y = surfaceH(s.pos.x, s.pos.z) + lerp(0.5, 1.15, k);
      s.pos.add(shake(t, 0.03));
      s.target.copy(carV).add(V(0, lerp(0.8, 1.15, k), 0)).addScaledVector(f, 0.2);
      s.fov = lerp(36, 40, k); s.sub = 8; s.snowBox.set(34, 16, 34);
      break;
    }
    case 2: { // derrière la voiture : la route, la lune, deux yeux
      const k = ease(u);
      const f = V(Math.sin(car.yaw), 0, Math.cos(car.yaw)), l = V(Math.cos(car.yaw), 0, -Math.sin(car.yaw));
      s.pos.copy(carV).addScaledVector(f, -lerp(9.5, 8.0, k)).addScaledVector(l, 2.4).add(V(0, 2.0, 0));
      s.pos.add(shake(t, 0.025));
      const ahead = carV.clone().addScaledVector(f, 16).add(V(0, 0.7, 0));
      s.target.copy(ahead).lerp(V(STAG0.x, roadY(0) + 1.6, STAG0.z), 0.4 * ease(u * 1.2));
      s.focus = 30;
      s.fov = lerp(38, 31, k); s.sub = 6; s.snowBox.set(40, 18, 50);
      s.snowCenter = carV.clone().addScaledVector(f, 10);
      s.shadowSize = 90; s.shadowFocus.addScaledVector(f, 30);
      break;
    }
    case 3: { // le cerf, la lune dans les bois
      const gy = roadY(-6);
      s.pos.set(STAG0.x - 0.75, gy + 0.42, STAG0.z - lerp(9.6, 8.6, u));
      s.pos.add(shake(t, 0.004 + 0.012 * u, 3));
      s.target.set(STAG0.x - 0.35, gy + lerp(1.78, 1.86, u), STAG0.z);
      s.fov = 25; s.sub = 4; s.snowBox.set(24, 14, 30);
      s.shadowFocus.set(STAG0.x, 0, STAG0.z); s.shadowSize = 60;
      break;
    }
    case 4: { // les feux stop
      const dt = t - TB;
      const zc = -24 + 13 * dt - 1.3 * dt * dt - 5.6;
      s.pos.set(roadX(zc) + LANE - 1.0, roadY(zc) + 0.52, zc);
      s.pos.add(shake(t, 0.05, 2));
      s.target.copy(carV).add(V(0, 0.65, 0)).lerp(V(STAG0.x, roadY(0) + 1.2, STAG0.z), 0.22);
      s.fov = 36; s.roll = -0.07 * u; s.sub = 8; s.snowBox.set(34, 16, 40);
      break;
    }
    case 5: { // la glissade, le choc
      s.pos.copy(CAM6);
      const dt = Math.max(0, t - TI);
      const lead = carPose(tw + 0.12);
      s.target.set(lead.x, car.y + 0.9, lead.z);
      if (t > TI) s.target.lerp(V(TREE.x + 0.5, car.y + 2.2, TREE.z + 1), ease(dt / 0.3));
      s.pos.add(shake(t, 0.012, 2)).add(shake(t * 3, 0.22 * Math.exp(-7 * dt) * (t > TI ? 1 : 0), 6));
      s.fov = lerp(38, 30, smooth(14.5, 15.65, t)); s.sub = 12; s.snowBox.set(40, 18, 40);
      s.shadowFocus.set(roadX(4) + 3, 0, 5); s.shadowSize = 70;
      break;
    }
    case 6: { // ralenti : le sapin s'envole
      const fp = firPose(tw);
      s.pos.copy(CAM7).add(shake(t, 0.01));
      s.target.copy(fp.pos).lerp(AIM7, 0.5);
      s.target.y = Math.min(s.target.y, FIR.y + 1.9);
      s.fov = lerp(40, 35, u); s.sub = 6; s.snowBox.set(30, 16, 30);
      s.shadowFocus.set(FIR.x, 0, FIR.z - 4); s.shadowSize = 60;
      break;
    }
    case 7: { // après : la vapeur, les warnings, la portière
      const k = ease(u);
      s.pos.copy(CAM8).lerp(CFv.clone().add(V(0, 1.2, 0)), 0.10 * k).add(shake(t, 0.008));
      s.target.copy(CFv).add(V(0, 1.0, 0)).addScaledVector(hF, 0.5 - 0.3 * k);
      s.fov = 32; s.sub = 4; s.snowBox.set(26, 16, 26);
      s.shadowFocus.copy(CFv); s.shadowSize = 55;
      break;
    }
    case 8: { // le cerf regarde, puis s'en va
      const sp = stagPose(t, tw);
      s.pos.copy(CAM9).add(shake(t, 0.012, 1.5));
      s.target.set(lerp(STAG1.x, sp.x, 0.7) - 0.2, roadY(0) + 1.3, lerp(STAG1.z, sp.z, 0.7));
      s.fov = lerp(12.5, 11.5, u); s.sub = 4; s.snowBox.set(24, 14, 34);
      s.snowCenter = s.pos.clone().lerp(s.target, 0.5);
      s.shadowFocus.set(STAG1.x, 0, STAG1.z); s.shadowSize = 60;
      break;
    }
    default: { // le sapin est rentré chez lui
      const k = ease(smooth(0.05, 1.0, u));
      s.pos.copy(CAM7).lerp(CAM10B, k).add(shake(t, 0.006));
      s.target.copy(AIM7).lerp(V(lerp(CF.x, FIR.x, 0.32) - 1.2, CF.y + 0.3, lerp(CF.z, FIR.z, 0.32)), k);
      s.fov = lerp(40, 36, k); s.sub = 4; s.snowBox.set(34, 22, 34); s.fog = lerp(0.010, 0.008, k);
      s.shadowFocus.set(FIR.x - 3, 0, FIR.z - 8); s.shadowSize = 75;
      s.fade = 1 - smooth(28.5, 29.7, t);
      break;
    }
  }
  if (!s.snowCenter) s.snowCenter = s.pos.clone().lerp(s.target, clamp(10 / s.pos.distanceTo(s.target), 0, 0.5));
  return s;
}

// couloirs sans arbres : [ax, az, bx, bz, rayon]
export const CLEAR = [];
{
  const seg = (a, b, r) => CLEAR.push([a.x, a.z, b.x, b.z, r]);
  for (let k = 0; k <= 10; k++) { const p = carPose(TB + (TI - TB) * k / 10); seg(CAM6, p, 1.8); seg(p, p, 4.5); }
  seg(CAM6, V(TREE.x, 0, TREE.z), 2.2);
  seg(V(TREE.x, 0, TREE.z), V(TREE.x, 0, TREE.z), 6.5);
  seg(V(C_IMP.x, 0, C_IMP.z), V(FIR.x, 0, FIR.z), 3.2);
  seg(V(FIR.x, 0, FIR.z), V(FIR.x, 0, FIR.z), 4.5);
  seg(CAM7, CFv, 2.4); seg(CAM7, V(STAG1.x - 6, 0, STAG1.z - 2), 2.0); seg(CAM7, V(FIR.x, 0, FIR.z), 2.5);
  seg(CAM7, V(CAM10B.x, 0, CAM10B.z), 3.0);
  seg(CAM8, CFv, 3.0);
  seg(CAM9, V(STAG1.x - 9, 0, STAG1.z - 5), 2.2);
  seg(V(STAG0.x, 0, STAG0.z), V(STAG1.x - 9, 0, STAG1.z - 5), 2.8);
}
