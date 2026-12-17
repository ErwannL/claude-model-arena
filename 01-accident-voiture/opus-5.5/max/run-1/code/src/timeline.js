// Edit decision list: film time -> story time (slow motion), shots, cameras, grading.
import * as THREE from 'three';
import { smoothstep, smootherstep, clamp, lerp, noise2 } from './lib/rng.js';
import { CAR } from './car/model.js';

export const FPS = 30;
export const DURATION = 30;

// ---------------------------------------------------------- slow motion ----
const SLOW = { a0: 16.45, a1: 16.9, b0: 19.0, b1: 19.6, rate: 0.22 };
export function timeRate(f) { return 1 - (1 - SLOW.rate) * smoothstep(SLOW.a0, SLOW.a1, f) * (1 - smoothstep(SLOW.b0, SLOW.b1, f)); }
const STEP = 1 / 2000;
const TABLE = (() => {
  const n = Math.ceil((DURATION + 1) / STEP) + 1; const t = new Float64Array(n);
  let s = 0; for (let i = 0; i < n; i++) { t[i] = s; const f = i * STEP; s += 0.5 * (timeRate(f) + timeRate(f + STEP)) * STEP; }
  return t;
})();
export function storyTime(f) {
  if (f <= 0) return f;
  const x = f / STEP; const i = Math.floor(x); const u = x - i;
  if (i >= TABLE.length - 1) return TABLE[TABLE.length - 1] + (f - (TABLE.length - 1) * STEP);
  return TABLE[i] * (1 - u) + TABLE[i + 1] * u;
}
export function filmTime(s) { // inverse (for scheduling)
  let lo = 0, hi = DURATION + 1;
  for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (storyTime(m) < s) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ------------------------------------------------------------ helpers ------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
export function aim(cam, pos, target, roll = 0) {
  cam.position.copy(pos);
  _m.lookAt(pos, target, _up);
  cam.quaternion.setFromRotationMatrix(_m);
  if (roll) cam.quaternion.multiply(_q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
}
// smooth pseudo-random hand-held motion (radians)
export function handheld(f, amp, seed = 0, speed = 1) {
  const n = (k) => noise2(f * 0.9 * speed + k * 13.1, seed * 7.7 + k, 3) * 0.7 + noise2(f * 2.7 * speed + k * 5.3, seed + k * 3.1, 5) * 0.3;
  return { yaw: n(1) * amp, pitch: n(2) * amp, roll: n(3) * amp * 0.5 };
}
function applyHandheld(cam, h) {
  const e = new THREE.Euler(h.pitch, h.yaw, h.roll, 'YXZ');
  cam.quaternion.multiply(_q.setFromEuler(e));
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function carWorld(state, local, out = new THREE.Vector3()) {
  // local point in model space -> world (state from Track.sample)
  out.set(local.x - CAR.com.x, local.y - CAR.com.y, local.z - CAR.com.z);
  out.applyQuaternion(_q.set(state.q[0], state.q[1], state.q[2], state.q[3]));
  return out.add(_tmp.set(state.p[0], state.p[1], state.p[2]));
}
const _tmp = new THREE.Vector3();
const vfov = (mm) => THREE.MathUtils.radToDeg(2 * Math.atan(12.0 / mm)); // 35mm-style, 24mm tall gate
const ease = (a, b, x) => smootherstep(a, b, x);

// ------------------------------------------------------------- shots -------
// each shot: camera(cam, f, ctx) where ctx = { s (story), track, car(sample at s) }
export const SHOTS = [
  {
    name: 'ciel', f0: 0.0, f1: 4.0,
    grade: { exposure: 1.25, bloom: 0.05, streak: 0.0, sat: 1.0 },
    camera(cam, f, ctx) {
      const pos = V(352, 24, 210);
      const u = ease(0.2, 3.5, f);
      const pitch = THREE.MathUtils.degToRad(lerp(50, 5.5, u));
      const yaw = THREE.MathUtils.degToRad(lerp(-14, -4, u)); // 0 = looking -Z, negative = left
      const dir = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      aim(cam, pos, pos.clone().add(dir));
      applyHandheld(cam, handheld(f, 0.0015, 1, 0.5));
      cam.fov = vfov(30);
      return { near: 0.5, far: 22000, focus: 220, aperture: 0 };
    },
  },
  {
    name: 'passage', f0: 4.0, f1: 7.0,
    grade: { exposure: 1.35, bloom: 0.07, streak: 0.55, sat: 1.0 },
    camera(cam, f, ctx) {
      const pos = V(262, 0.85, -7.4);
      // follow the car with a little lag, like an operator panning
      const st = ctx.track.sample(ctx.s - 0.055);
      const target = V(st.p[0] - 1.0, 0.95, st.p[2] * 0.6 - 0.5);
      aim(cam, pos, target);
      applyHandheld(cam, handheld(f, 0.004, 2));
      cam.fov = vfov(28);
      return { near: 0.1, far: 22000, focus: Math.max(4, target.distanceTo(pos)), aperture: 0.012 };
    },
  },
  {
    name: 'habitacle', f0: 7.0, f1: 10.2,
    grade: { exposure: 1.6, bloom: 0.07, streak: 0.1, sat: 0.95 },
    interior: true,
    camera(cam, f, ctx) {
      const c = ctx.car;
      const look = ctx.lookUp;
      // from the empty passenger seat, through the windshield: the road, the sky, his hands
      const pos = carWorld(c, V(-0.60, 1.08 + 0.004 * Math.sin(f * 31), 0.40));
      const tgt = carWorld(c, V(2.0, 1.10 + 0.25 * look, -0.50 - 0.1 * look));
      aim(cam, pos, tgt, 0);
      applyHandheld(cam, handheld(f, 0.0025, 3, 1.6));
      cam.fov = vfov(24);
      return { near: 0.03, far: 22000, focus: 1.6, aperture: 0.004 };
    },
  },
  {
    name: 'bolide', f0: 10.2, f1: 13.6,
    grade: { exposure: 1.3, bloom: 0.07, streak: 0.3, sat: 1.0 },
    shadow: { size: 140, ahead: 40 },
    camera(cam, f, ctx) {
      const c = ctx.car;
      const p = V(c.p[0], c.p[1], c.p[2]);
      const u = (f - 10.2) / 3.4;
      const pos = p.clone().add(V(34 - 6 * u, 7.5 + 1.5 * u, 15 + 2 * u));
      const tgt = p.clone().add(V(-70, 22, -14));
      aim(cam, pos, tgt);
      applyHandheld(cam, handheld(f, 0.0025, 4, 0.7));
      cam.fov = vfov(21);
      return { near: 0.5, far: 22000, focus: 40, aperture: 0 };
    },
  },
  {
    name: 'ecart', f0: 13.6, f1: 16.0,
    grade: { exposure: 1.3, bloom: 0.08, streak: 0.4, sat: 1.0 },
    shadow: { size: 50, ahead: 5 },
    camera(cam, f, ctx) {
      // a camera car running alongside on the left, low, looking back at the front wheel
      const sRef = Math.min(ctx.s, 15.2);
      const st = ctx.track.sample(sRef);
      const v = ctx.track.velocity(sRef);
      const dirv = V(v[0], 0, v[2]).normalize();
      const left = V(dirv.z, 0, -dirv.x).multiplyScalar(-1);
      // after 15.2 the camera car keeps going (braking more gently) while the car slides away
      const extra = Math.max(0, ctx.s - 15.2);
      const base = V(st.p[0], 0, st.p[2]).addScaledVector(dirv, 23.0 * extra - 3.5 * extra * extra);
      const pos = base.clone().addScaledVector(dirv, 3.2).addScaledVector(left, 2.9);
      pos.y = st.p[1] - 0.05;
      const carP = V(ctx.car.p[0], ctx.car.p[1], ctx.car.p[2]);
      const tgt = carP.clone().addScaledVector(dirv, -0.4).add(V(0, 0.15, 0));
      aim(cam, pos, tgt, -0.02);
      applyHandheld(cam, handheld(f, 0.006, 5, 1.8));
      cam.fov = vfov(22);
      return { near: 0.1, far: 22000, focus: pos.distanceTo(tgt), aperture: 0.02 };
    },
  },
  {
    name: 'accident', f0: 16.0, f1: 21.6,
    grade: { exposure: 1.2, bloom: 0.08, streak: 0.35, sat: 1.0 },
    shadow: { size: 70, ahead: 0, center: [-14, 0, -3] },
    camera(cam, f, ctx) {
      // on the inside of the bend: the car slides past, then tumbles away toward the dying fireball
      const u = clamp((f - 16.0) / 5.6, 0, 1);
      const pos = V(-0.6 - 1.2 * u, 1.75, 13.2 - 1.0 * u);
      // operator follows the car, smoothly
      const sm = (k) => ctx.track.sample(Math.min(ctx.s + k, 19.6)).p;
      const a = sm(-0.12), b = sm(0), c = sm(0.12);
      const tgt = V((a[0] + b[0] + c[0]) / 3, 0.9 + 0.4 * u, (a[2] + b[2] + c[2]) / 3);
      aim(cam, pos, tgt);
      applyHandheld(cam, handheld(f, 0.004, 6, 0.8));
      // the impact shakes the camera
      const k = Math.exp(-Math.max(0, f - 19.40) / 0.25) * smoothstep(19.38, 19.42, f);
      cam.rotateX(k * 0.004 * Math.sin(f * 90));
      // the operator zooms in as the car tumbles away
      cam.fov = vfov(lerp(35, 50, ease(16.6, 18.6, f)));
      return { near: 0.2, far: 22000, focus: pos.distanceTo(tgt), aperture: 0.012 };
    },
  },
  {
    name: 'silence', f0: 21.6, f1: 25.4,
    grade: { exposure: 1.55, bloom: 0.09, streak: 0.25, sat: 0.95 },
    shadow: { size: 30, ahead: 0, center: [-22, 0, -7] },
    camera(cam, f, ctx) {
      const u = (f - 21.6) / 3.8;
      const pos = V(-13.6 - 1.2 * u, 0.42, 1.4 - 0.9 * u);
      const tgt = V(-22.4, 0.55, -6.6);
      aim(cam, pos, tgt, 0.01);
      applyHandheld(cam, handheld(f, 0.002, 7, 0.4));
      cam.fov = vfov(32);
      return { near: 0.05, far: 22000, focus: pos.distanceTo(tgt), aperture: 0.018 };
    },
  },
  {
    name: 'signe', f0: 25.4, f1: 30.0,
    grade: { exposure: 1.4, bloom: 0.085, streak: 0.2, sat: 1.0 },
    camera(cam, f, ctx) {
      const u = (f - 25.4) / 4.6;
      const pos = V(42 + 4 * u, 7 + 1.5 * u, 86 + 6 * u);
      const tgt = V(-24, 9 + 2 * u, -14);
      aim(cam, pos, tgt);
      applyHandheld(cam, handheld(f, 0.0012, 8, 0.4));
      cam.fov = vfov(26);
      return { near: 0.5, far: 22000, focus: 120, aperture: 0 };
    },
  },
];

export function shotAt(f) {
  for (const s of SHOTS) if (f >= s.f0 && f < s.f1) return s;
  return SHOTS[SHOTS.length - 1];
}

// ------------------------------------------------------------ events -------
export const EVENTS = {
  lookUp: [9.25, 9.85],      // story: the driver lifts his eyes to the light
  headlightBreak: 17.37,     // story: first roof impact
  hazards: filmTime(0) * 0 + 23.95, // story: hazard lights start (film ~26.0)
  titleIn: 26.7, defIn: 27.5, fadeOut: [29.0, 30.0], fadeIn: [0, 0.9],
};

// hazard flasher (story time): 1.35 Hz, lamp on for about half of each period
export const HAZARD_HZ = 1.35;
export function hazardLevel(s) {
  if (s < EVENTS.hazards) return 0;
  const ph = ((s - EVENTS.hazards) * HAZARD_HZ) % 1;
  return smoothstep(0.0, 0.06, ph) * (1 - smoothstep(0.48, 0.56, ph));
}
