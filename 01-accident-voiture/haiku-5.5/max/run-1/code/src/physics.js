// A small rigid-body simulation: a car and falling rocks against the terrain.
// It runs once, up front, at a fixed step, so any frame can be looked up later
// at any time without drift (seeking and reverse playback both work).
import { heightAt, normalAt, zRoad } from './world.js';
import { ROCKS, carPoseKinematic, SIM_END, COM_HEIGHT } from './story.js';

export const DT = 1 / 240;
const GRAVITY = [0, -9.81, 0];

// ---- vector and quaternion helpers (quaternions are [x, y, z, w]) ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));

function qrot(q, v) {
  const [ux, uy, uz, qw] = q;
  const tx = 2 * (uy * v[2] - uz * v[1]);
  const ty = 2 * (uz * v[0] - ux * v[2]);
  const tz = 2 * (ux * v[1] - uy * v[0]);
  return [v[0] + qw * tx + (uy * tz - uz * ty), v[1] + qw * ty + (uz * tx - ux * tz), v[2] + qw * tz + (ux * ty - uy * tx)];
}
const qrotInv = (q, v) => qrot([-q[0], -q[1], -q[2], q[3]], v);
function qmul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
function qnorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
const qyaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

// World-space inverse inertia applied to a vector.
function invIw(b, x) {
  if (b.invM === 0) return [0, 0, 0];
  const local = qrotInv(b.q, x);
  return qrot(b.q, [local[0] * b.invIl[0], local[1] * b.invIl[1], local[2] * b.invIl[2]]);
}

function applyImpulse(b, r, J) {
  if (b.invM === 0) return;
  b.v = add(b.v, scl(J, b.invM));
  b.w = add(b.w, invIw(b, crs(r, J)));
}

// ---- bodies ----------------------------------------------------------------
const CAR_HALF = [2.05, 0.8, 0.85]; // collision box, centred on the centre of mass
const CAR_MASS = 1400;
// Contact points of the car, relative to its centre of mass (car frame).
const CAR_CONTACTS = [
  [1.35, -COM_HEIGHT, 0.8], [1.35, -COM_HEIGHT, -0.8], [-1.35, -COM_HEIGHT, 0.8], [-1.35, -COM_HEIGHT, -0.8], // wheels
  [2.0, -0.53, 0.8], [2.0, -0.53, -0.8], [-2.0, -0.53, 0.8], [-2.0, -0.53, -0.8], // sills and bumpers
  [-1.2, 0.64, 0.8], [-1.2, 0.64, -0.8], [0.5, 0.64, 0.8], [0.5, 0.64, -0.8], // roof corners
];
const CONTACT_WHEEL_MAX = 4; // indices below this are wheels (dust from sliding)
const CONTACT_ROOF_MIN = 8; // indices from this are roof corners (sparks)

function boxInertiaInv(m, lx, ly, lz) {
  return [
    1 / ((m / 12) * (ly * ly + lz * lz)),
    1 / ((m / 12) * (lx * lx + lz * lz)),
    1 / ((m / 12) * (lx * lx + ly * ly)),
  ];
}

function makeCar(nSteps) {
  const kp = carPoseKinematic(0);
  return {
    id: 'car',
    kind: 'box',
    mass: CAR_MASS,
    dynamic: false,
    invM: 0,
    invIl: [0, 0, 0],
    pos: kp.pos,
    q: qyaw(kp.yaw),
    v: [0, 0, 0],
    w: [0, 0, 0],
    mu: 0.7,
    e: 0.12,
    pose: new Float32Array((nSteps + 1) * 7),
  };
}

function makeRock(def, nSteps) {
  const r = def.r;
  const mass = def.density * (4 / 3) * Math.PI * r * r * r;
  const x = def.x;
  const z = zRoad(x) + def.dOff; // resting spot on the plateau
  const y = heightAt(x, z) + r + 0.02;
  const inertia = 0.4 * mass * r * r;
  return {
    id: def.id,
    kind: 'sphere',
    radius: r,
    mass,
    inertia,
    dynamic: false,
    invM: 0,
    invIl: [0, 0, 0],
    pos: [x, y, z],
    q: [0.1, 0.2, 0.05, 0.97],
    v: [0, 0, 0],
    w: [0, 0, 0],
    release: def.release,
    v0: def.v,
    spin0: def.spin,
    mu: 0.7,
    e: def.small ? 0.25 : 0.08, // big rocks dig in rather than bouncing back up
    small: !!def.small,
    pose: new Float32Array((nSteps + 1) * 7),
  };
}

// ---- contacts --------------------------------------------------------------
// The ground is static: zero inverse mass and inertia.
const GROUND = { invM: 0, invIl: [0, 0, 0], v: [0, 0, 0], w: [0, 0, 0], pos: [0, 0, 0] };

// Resolve one contact between A and B. n points from A to B; pen > 0 means overlap.
// Returns the approach speed when the bodies were closing (an impact), else 0.
function solvePair(A, B, n, pA, pB, pen, e, mu, onSlide) {
  const rA = sub(pA, A.pos);
  const rB = sub(pB, B.pos);
  const vA = add(A.v, crs(A.w, rA));
  const vB = add(B.v, crs(B.w, rB));
  const vn = dot(sub(vB, vA), n);
  const wA = A.invM;
  const wB = B.invM;
  let jn = 0;
  let impact = 0;
  if (vn < 0 && wA + wB > 0) {
    const iA = invIw(A, crs(rA, n));
    const iB = invIw(B, crs(rB, n));
    const K = wA + wB + dot(n, crs(iA, rA)) + dot(n, crs(iB, rB));
    if (K > 1e-12) {
      const ee = Math.abs(vn) < 0.6 ? 0 : e; // no bounce for slow contacts (avoids jitter)
      jn = (-(1 + ee) * vn) / K;
      impact = -vn;
      applyImpulse(A, rA, scl(n, -jn));
      applyImpulse(B, rB, scl(n, jn));
    }
  }
  // Friction, limited by Coulomb's law against the normal impulse.
  const vr = sub(add(B.v, crs(B.w, rB)), add(A.v, crs(A.w, rA)));
  const vt = sub(vr, scl(n, dot(vr, n)));
  const mag = len(vt);
  if (mag > 1e-5 && wA + wB > 0) {
    const t = scl(vt, 1 / mag);
    const iA = invIw(A, crs(rA, t));
    const iB = invIw(B, crs(rB, t));
    const Kt = wA + wB + dot(t, crs(iA, rA)) + dot(t, crs(iB, rB));
    if (Kt > 1e-12) {
      const lim = mu * jn;
      let jt = -mag / Kt;
      if (jt < -lim) jt = -lim;
      applyImpulse(A, rA, scl(t, -jt));
      applyImpulse(B, rB, scl(t, jt));
      if (onSlide) onSlide(mag);
    }
  }
  // Push the bodies apart so the overlap does not grow from one step to the next.
  const W = wA + wB;
  if (pen > 0 && W > 0) {
    B.pos = add(B.pos, scl(n, (pen * 0.8 * wB) / W));
    A.pos = sub(A.pos, scl(n, (pen * 0.8 * wA) / W));
  }
  return impact;
}

function integrate(b) {
  b.v = add(b.v, scl(GRAVITY, DT));
  b.v = scl(b.v, 1 - 0.01 * DT);
  b.pos = add(b.pos, scl(b.v, DT));
  b.w = scl(b.w, 1 - 0.05 * DT);
  const d = qmul([b.w[0], b.w[1], b.w[2], 0], b.q);
  b.q = qnorm([
    b.q[0] + 0.5 * DT * d[0],
    b.q[1] + 0.5 * DT * d[1],
    b.q[2] + 0.5 * DT * d[2],
    b.q[3] + 0.5 * DT * d[3],
  ]);
}

// Kinematic pose of the car, with its velocities taken from the rail path.
function setCarKinematic(car, S) {
  const kp = carPoseKinematic(S);
  const a = carPoseKinematic(S + 0.004);
  const b = carPoseKinematic(S - 0.004);
  car.pos = kp.pos;
  car.q = qyaw(kp.yaw);
  car.v = scl(sub(a.pos, b.pos), 1 / 0.008);
  car.w = [0, (a.yaw - b.yaw) / 0.008, 0];
}

// The car leaves its rails and becomes a free body, keeping its rail speed.
function activateCar(car, S) {
  setCarKinematic(car, S);
  car.dynamic = true;
  car.invM = 1 / car.mass;
  car.invIl = boxInertiaInv(car.mass, 2 * CAR_HALF[0], 2 * CAR_HALF[1], 2 * CAR_HALF[2]);
  car.activatedAt = S;
}

function activateRock(r) {
  r.dynamic = true;
  r.invM = 1 / r.mass;
  r.invIl = [1 / r.inertia, 1 / r.inertia, 1 / r.inertia];
  r.v = r.v0.slice();
  r.w = r.spin0.slice();
}

// Sphere against the car's box. Returns the contact (n points from car to rock) or null.
function sphereBox(car, rock) {
  const local = qrotInv(car.q, sub(rock.pos, car.pos));
  const h = CAR_HALF;
  const clamped = [0, 1, 2].map((i) => Math.max(-h[i], Math.min(h[i], local[i])));
  const diff = sub(local, clamped);
  const d2 = dot(diff, diff);
  const r = rock.radius;
  let nl;
  let pen;
  let cpl;
  if (d2 > 1e-10) {
    if (d2 >= r * r) return null;
    const d = Math.sqrt(d2);
    nl = scl(diff, 1 / d);
    pen = r - d;
    cpl = clamped;
  } else {
    // Centre inside the box: push out through the nearest face.
    let best = Infinity;
    let ax = 0;
    let sg = 1;
    for (let i = 0; i < 3; i++) {
      const dist = h[i] - Math.abs(local[i]);
      if (dist < best) {
        best = dist;
        ax = i;
        sg = local[i] >= 0 ? 1 : -1;
      }
    }
    nl = [0, 0, 0];
    nl[ax] = sg;
    pen = r + best;
    cpl = local.slice();
    cpl[ax] = sg * h[ax];
  }
  const n = qrot(car.q, nl);
  return { n, pA: add(car.pos, qrot(car.q, cpl)), pB: sub(rock.pos, scl(n, r)), pen };
}

// ---- the run ---------------------------------------------------------------
export function runSimulation({ end = SIM_END, forceCarAt = 14.2 } = {}) {
  const N = Math.round(end / DT);
  const car = makeCar(N);
  const rocks = ROCKS.map((d) => makeRock(d, N));
  const bodies = [car, ...rocks];
  const events = [];
  const lastSlide = new Map();

  const record = (b, k) => {
    const o = k * 7;
    b.pose.set([b.pos[0], b.pos[1], b.pos[2], b.q[0], b.q[1], b.q[2], b.q[3]], o);
  };

  function collideTerrain(b, S) {
    if (b.kind === 'sphere') {
      const g = { h: heightAt(b.pos[0], b.pos[2]), n: normalAt(b.pos[0], b.pos[2]) };
      const P0 = [b.pos[0], g.h, b.pos[2]];
      const pen = b.radius - dot(sub(b.pos, P0), g.n);
      if (pen <= 0) return;
      const pB = sub(b.pos, scl(g.n, b.radius));
      const imp = solvePair(GROUND, b, g.n, pB, pB, pen, b.e, b.mu, null);
      if (imp > 2.2) events.push({ S, kind: 'impact', src: b.small ? 'small' : 'rock', p: pB, speed: imp, r: b.radius });
      return;
    }
    for (let i = 0; i < CAR_CONTACTS.length; i++) {
      const pW = add(b.pos, qrot(b.q, CAR_CONTACTS[i]));
      const h = heightAt(pW[0], pW[2]);
      const n = normalAt(pW[0], pW[2]);
      const pen = -dot(sub(pW, [pW[0], h, pW[2]]), n);
      if (pen <= 0) continue;
      const onSlide =
        i < CONTACT_WHEEL_MAX
          ? (mag) => {
              if (mag < 3.5) return;
              const last = lastSlide.get(i) ?? -1;
              if (S - last < 0.05) return;
              lastSlide.set(i, S);
              events.push({ S, kind: 'slide', src: 'car', p: pW, speed: mag });
            }
          : null;
      const imp = solvePair(GROUND, b, n, pW, pW, pen, b.e, b.mu, onSlide);
      if (imp > 2.2) {
        events.push({ S, kind: 'impact', src: 'car', p: pW, speed: imp });
        if (i >= CONTACT_ROOF_MIN && imp > 3.2) events.push({ S, kind: 'spark', src: 'car', p: pW, speed: imp });
      }
    }
  }

  for (let k = 0; k <= N; k++) {
    const S = k * DT;

    if (!car.dynamic) setCarKinematic(car, S);
    for (const r of rocks) if (!r.dynamic && S >= r.release) activateRock(r);
    if (!car.dynamic) {
      let hit = S >= forceCarAt;
      for (const r of rocks) if (!hit && r.dynamic && sphereBox(car, r)) hit = true;
      if (hit) activateCar(car, S);
    }

    for (const b of bodies) record(b, k);
    if (k === N) break;

    for (const b of bodies) if (b.dynamic) integrate(b);

    for (const r of rocks) {
      if (!r.dynamic) continue;
      const c = sphereBox(car, r);
      if (!c) continue;
      const imp = solvePair(car, r, c.n, c.pA, c.pB, c.pen, 0.2, 0.4, null);
      if (imp > 2.2) events.push({ S: S + DT, kind: 'hit', src: 'car', p: c.pA, speed: imp, rock: r.id });
    }
    for (const b of bodies) if (b.dynamic) collideTerrain(b, S + DT);
  }

  return {
    N,
    dt: DT,
    events,
    bodies: bodies.map((b) => ({
      id: b.id,
      kind: b.kind,
      radius: b.radius,
      half: b.kind === 'box' ? CAR_HALF : null,
      small: b.small,
      pose: b.pose,
      activatedAt: b.activatedAt ?? null,
    })),
  };
}

// Interpolated pose of body `i` at story time S: { pos, q }.
export function poseAt(sim, i, S) {
  const b = sim.bodies[i];
  const f = Math.min(Math.max(S / sim.dt, 0), sim.N - 1e-6);
  const k = Math.floor(f);
  const a = f - k;
  const o = k * 7;
  const p = b.pose;
  const pos = [0, 1, 2].map((j) => p[o + j] * (1 - a) + p[o + 7 + j] * a);
  const q = qnorm([0, 1, 2, 3].map((j) => p[o + 3 + j] * (1 - a) + p[o + 10 + j] * a));
  return { pos, q };
}
