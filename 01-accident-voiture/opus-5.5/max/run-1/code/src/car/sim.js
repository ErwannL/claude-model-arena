// Rigid-body simulation of the drive and the crash: suspension, tyre slip, sand dig-in,
// penalty contacts on the hull. Deterministic; runs in the page at load (and in node for tuning).
import { ROAD, ROAD_HALF, groundHeight, CRASH_S } from '../world/layout.js';
import { CAR } from './model.js';

// ---------- tiny vector helpers (arrays, allocation-light) ----------
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// quaternion [x,y,z,w]
function qrot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
function qmulq(a, b) {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
function qconj(q) { return [-q[0], -q[1], -q[2], q[3]]; }
function qFromYaw(a) { return [0, Math.sin(a / 2), 0, Math.cos(a / 2)]; }

// ---------- cached ground ----------
const G = { x0: -320, z0: -220, res: 0.2, nx: 5400, nz: 2000 };
let gcache = null;
function ground(x, z) {
  if (!gcache) gcache = new Float32Array(G.nx * G.nz).fill(NaN);
  const fx = (x - G.x0) / G.res, fz = (z - G.z0) / G.res;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  if (ix < 0 || iz < 0 || ix >= G.nx - 1 || iz >= G.nz - 1) return groundHeight(x, z);
  const tx = fx - ix, tz = fz - iz;
  const at = (i, k) => { const idx = k * G.nx + i; let h = gcache[idx]; if (h !== h) { h = groundHeight(G.x0 + i * G.res, G.z0 + k * G.res); gcache[idx] = h; } return h; };
  return (at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx) * (1 - tz) + (at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx) * tz;
}
function groundNormal(x, z) {
  const e = 0.3;
  const hx = ground(x + e, z) - ground(x - e, z), hz = ground(x, z + e) - ground(x, z - e);
  return norm([-hx / (2 * e), 1, -hz / (2 * e)]);
}
function onRoad(x, z) { const c = ROAD.closest(x, z, 12); return c && Math.abs(c.d) < ROAD_HALF + 0.35; }

// ---------- the scenario (story time, seconds) ----------
export const SCENARIO = {
  speed: 26.5,            // m/s cruise
  lane: -1.85,            // lateral offset of the right lane (d<0 = right of travel)
  dazzle: 13.85,          // the fireball's first flare: the driver flinches
  startS: CRASH_S - 392,  // arc length at t = 0
  duration: 31,
};

// steering & brake script after the dazzle (replaces the lane keeping)
// dazzled, the driver lets the car run straight while the road bends left; at the edge he yanks
// the wheel, the tail steps out, he fights it, and the car slides off sideways into the sand.
export const SCRIPT = {
  hold: -0.0066,                          // steering while dazzled (drifts toward the outside of the bend)
  yank: [0.738, 1.146, 0.273],            // [start, end, amplitude]: back toward the road, to the left
  fight: [1.129, 1.909, -0.365],          // the tail steps out, he counter-steers right
  fight2: [1.926, 2.594, 0.112],
  brakeAt: 0.693, brake: 0.398,
  lock: [9, 9],                           // rear brakes locked during [start, end]
};
function driverScript(t, S) {
  const T = t - S.dazzle;
  if (T < 0) return null;
  const P = S.script || SCRIPT;
  const pulse = ([t0, t1, a]) => { if (T < t0 || T > t1) return 0; const u = (T - t0) / (t1 - t0); return a * Math.sin(Math.PI * u) ** 0.6; };
  const steer = P.hold * Math.min(1, T / 0.3) + pulse(P.yank) + pulse(P.fight) + pulse(P.fight2);
  const brake = T > P.brakeAt ? P.brake * Math.min(1, (T - P.brakeAt) / 0.25) : 0;
  const lockRear = T > P.lock[0] && T < P.lock[1];
  return { steer, brake: lockRear ? 1 : brake, lockRear };
}

// ---------- simulation ----------
export function simulate(opts = {}) {
  const S = { ...SCENARIO, ...opts };
  const dt = 1 / 1000, rate = 240;
  const m = CAR.mass;
  const Ib = [470, 2350, 2200];            // roll (x), yaw (y), pitch (z) in body axes
  const com = [CAR.com.x, CAR.com.y, CAR.com.z];
  const wheelsB = [[CAR.wheelX, -1], [CAR.wheelX, 1], [-CAR.wheelX, -1], [-CAR.wheelX, 1]].map(([x, s]) => [x - com[0], CAR.rideY - com[1], s * CAR.wheelZ - com[2]]);
  const R = CAR.wheelR;
  const L0 = 0.30;                         // suspension: mount is L0 above the hub at rest
  const kS = 42000, cS = 4200, travel = 0.16;
  // hull contact points (body frame, relative to the CoM)
  const hull = [];
  const H = (x, y, z) => hull.push([x - com[0], y - com[1], z - com[2]]);
  for (const x of [-2.22, -1.6, -0.8, 0.0, 0.8, 1.6, 2.18]) for (const z of [-0.86, 0.86]) { H(x, 0.26, z); H(x, 0.84, z); }
  for (const x of [-2.25, 2.22]) for (const z of [-0.5, 0, 0.5]) H(x, 0.55, z);
  for (const x of [-0.84, -0.40, 0.0]) for (const z of [-0.58, 0.58]) H(x, 1.28, z);
  for (const z of [-0.55, 0.55]) { H(-1.45, 1.08, z); H(0.45, 1.05, z); }
  H(-0.4, 1.30, 0);
  const kH = 230000, cH = 9000;

  // initial state on the road, right lane, heading along the road
  const p0 = ROAD.point(S.startS), t0 = ROAD.tangent(S.startS);
  const lx = t0.z, lz = -t0.x;
  let yaw = Math.atan2(-t0.z, t0.x);
  let q = qFromYaw(yaw);
  let p = [p0.x + lx * S.lane, ground(p0.x + lx * S.lane, p0.z + lz * S.lane) + CAR.com.y - 0.012, p0.z + lz * S.lane];
  let v = [t0.x * S.speed, 0, t0.z * S.speed];
  let w = [0, 0, 0];
  const comp = [0, 0, 0, 0], compPrev = [0, 0, 0, 0];
  const spin = [0, 0, 0, 0], spinRate = [S.speed / R, S.speed / R, S.speed / R, S.speed / R];
  let steer = 0, steerCmd = 0;
  const out = { rate, t: [], p: [], q: [], spin: [], comp: [], steer: [], brake: [], events: [], skid: [[], [], [], []], hubcapOff: null };
  let lastSample = -1;
  let brakeLvl = 0;
  const nSteps = Math.round(S.duration / dt);
  const impactAcc = new Map();

  for (let step = 0; step <= nSteps; step++) {
    const t = step * dt;
    // body axes in world
    const ex = qrot(q, [1, 0, 0]), ey = qrot(q, [0, 1, 0]), ez = qrot(q, [0, 0, 1]);
    let F = [0, -9.81 * m, 0];
    let T = [0, 0, 0];
    const applyAt = (f, pt) => { F = add(F, f); T = add(T, cross(sub(pt, p), f)); };

    // ---- driver
    const fwdSpeed = dot(v, ex);
    const scr = driverScript(t, S);
    if (!scr || t < S.dazzle + 0.05) {
      // lane keeping by pure pursuit
      const c = ROAD.closest(p[0], p[2], 30);
      const Ld = 14 + 0.7 * Math.abs(fwdSpeed);
      const sp = ROAD.point(c.s + Ld), st = ROAD.tangent(c.s + Ld);
      const tx = sp.x + st.z * S.lane, tz = sp.z - st.x * S.lane;
      const dx = tx - p[0], dz = tz - p[2];
      const hx = ex[0], hz = ex[2];
      const alpha = Math.atan2(hx * dz - hz * dx, hx * dx + hz * dz); // >0: target to the left?
      steerCmd = -Math.atan(2 * CAR.wheelbase * Math.sin(alpha) / Ld);
      brakeLvl = 0;
    } else {
      steerCmd = scr.steer;
      brakeLvl = scr.brake;
    }
    steer += Math.max(-dt * 3.0, Math.min(dt * 3.0, steerCmd - steer));

    // ---- wheels
    const upW = ey;
    let anyWheel = false;
    for (let i = 0; i < 4; i++) {
      const hubRest = qrot(q, wheelsB[i]);
      const mount = add(add(p, hubRest), mul(upW, L0));
      const gy = ground(mount[0], mount[2]);
      const upY = upW[1];
      let cmp = 0, inContact = false, contact = null;
      if (upY > 0.35) {
        const d = (mount[1] - gy) / upY;           // distance along -up to the ground
        cmp = L0 + R - d;
        if (cmp > 0 && cmp < L0 + R) { inContact = true; contact = sub(mount, mul(upW, d)); }
      }
      const c = Math.max(0, Math.min(cmp, travel));
      const vComp = (c - compPrev[i]) / dt;
      compPrev[i] = c; comp[i] = c;
      if (!inContact) { spinRate[i] *= 1 - 0.25 * dt; spin[i] += spinRate[i] * dt; continue; }
      anyWheel = true;
      let Fs = kS * c + cS * vComp;
      if (cmp > travel) Fs += 260000 * (cmp - travel); // bump stop
      Fs = Math.max(0, Fs);
      const n = groundNormal(contact[0], contact[2]);
      const N = Fs * Math.max(0.2, dot(n, upW));
      // tyre frame
      const front = i < 2;
      const sa = front ? steer : 0;
      const fwd = norm(sub(mul(ex, Math.cos(sa)), mul(ez, Math.sin(sa)))); // positive steer = left
      let fg = norm(sub(fwd, mul(n, dot(fwd, n))));
      let lg = cross(n, fg); // left
      const vC = add(v, cross(w, sub(contact, p)));
      const vl = dot(vC, fg), vt = dot(vC, lg);
      const road = onRoad(contact[0], contact[2]);
      const mu = road ? 1.0 : 0.62;
      // lateral
      const alpha = Math.atan2(vt, Math.abs(vl) + 0.6);
      let muLat = mu;
      if (!road) muLat = 1.05 + (S.dig ?? 1.15) * Math.min(1, Math.abs(vt) / 4.0); // sidewall digs into the sand
      let Fy = -muLat * N * Math.sin(1.45 * Math.atan(9 * alpha));
      // longitudinal
      let Fx = 0;
      const locked = scr && scr.lockRear && !front;
      if (!scr) {
        if (i >= 2) Fx = Math.max(-3000, Math.min(3200, 900 * (S.speed - fwdSpeed))) / 2;
      } else if (brakeLvl > 0) {
        const want = -Math.sign(vl) * brakeLvl * mu * N * (locked ? 0.85 : 0.75);
        Fx = Math.abs(vl) < 0.4 ? -vl * N * 0.6 : want;
        if (locked) Fy *= 0.45; // a sliding tyre has little side grip
      }
      if (!road) Fx += -Math.sign(vl) * Math.min(Math.abs(vl) * 400, 0.12 * N);
      // friction circle
      const lim = Math.max(mu, muLat) * N;
      const mag = Math.hypot(Fx, Fy);
      if (mag > lim) { Fx *= lim / mag; Fy *= lim / mag; }
      applyAt(mul(n, N), contact);
      applyAt(add(mul(fg, Fx), mul(lg, Fy)), contact);
      // wheel spin
      const target = locked ? 0 : vl / R;
      spinRate[i] += (target - spinRate[i]) * Math.min(1, dt * 60);
      spin[i] += spinRate[i] * dt;
      // skid marks: sliding tyre
      const slide = Math.hypot(vt, locked ? vl : 0);
      if (slide > 2.2 && step % 8 === 0) out.skid[i].push({ t, x: contact[0], y: gy, z: contact[2], a: Math.min(1, (slide - 2.2) / 4), road });
      if (!road && slide > 1.5 && step % 20 === 0) out.events.push({ type: 'dust', t, x: contact[0], y: gy, z: contact[2], k: Math.min(1, slide / 8), vx: vC[0], vz: vC[2] });
    }

    // ---- hull contacts
    for (let h = 0; h < hull.length; h++) {
      const pt = add(p, qrot(q, hull[h]));
      const gy = ground(pt[0], pt[2]);
      const pen = gy - pt[1];
      if (pen <= 0) continue;
      const n = groundNormal(pt[0], pt[2]);
      const vP = add(v, cross(w, sub(pt, p)));
      const vn = dot(vP, n);
      let Fn = kH * pen - cH * vn;
      if (Fn <= 0) continue;
      const vT = sub(vP, mul(n, vn));
      const vtl = len(vT);
      const road = onRoad(pt[0], pt[2]);
      const muH = road ? 0.42 : 0.78;
      const fr = vtl > 1e-4 ? mul(vT, -muH * Fn * Math.min(1, vtl / 0.35) / vtl) : [0, 0, 0];
      applyAt(add(mul(n, Fn), fr), pt);
      // events: impacts (sound, debris) & dust
      if (-vn > 2.0 && step % 4 === 0) {
        const key = Math.floor(t * 12);
        const prev = impactAcc.get(key);
        const e = -vn * Fn;
        if (!prev || prev.e < e) impactAcc.set(key, { type: 'impact', t, x: pt[0], y: gy, z: pt[2], e, vn: -vn, road, hull: h });
      }
      if (vtl > 1.0 && step % 12 === 0) out.events.push({ type: road ? 'scrape' : 'dust', t, x: pt[0], y: gy, z: pt[2], k: Math.min(1, vtl / 7), vx: vP[0], vz: vP[2] });
    }

    // ---- aero drag
    const sp = len(v);
    F = add(F, mul(v, -0.42 * sp));
    // angular damping (air, internal)
    T = add(T, mul(w, -60));

    // ---- integrate (semi-implicit Euler)
    v = add(v, mul(F, dt / m));
    p = add(p, mul(v, dt));
    // angular: I_world^-1 via body frame
    const wb = qrot(qconj(q), w), Tb = qrot(qconj(q), T);
    const Iw = [Ib[0] * wb[0], Ib[1] * wb[1], Ib[2] * wb[2]];
    const gyro = cross(wb, Iw);
    const ab = [(Tb[0] - gyro[0]) / Ib[0], (Tb[1] - gyro[1]) / Ib[1], (Tb[2] - gyro[2]) / Ib[2]];
    const wbn = add(wb, mul(ab, dt));
    w = qrot(q, wbn);
    const wl = len(w);
    if (wl > 1e-9) {
      const ha = wl * dt * 0.5, s = Math.sin(ha) / wl;
      q = qnorm(qmulq([w[0] * s, w[1] * s, w[2] * s, Math.cos(ha)], q));
    }

    // hubcap pops off at the first hard roof impact
    // ---- record
    if (Math.floor(t * rate) > lastSample) {
      lastSample = Math.floor(t * rate);
      out.t.push(t); out.p.push(p[0], p[1], p[2]); out.q.push(q[0], q[1], q[2], q[3]);
      out.spin.push(spin[0], spin[1], spin[2], spin[3]); out.comp.push(comp[0], comp[1], comp[2], comp[3]);
      out.steer.push(steer); out.brake.push(brakeLvl);
    }
  }
  out.events.push(...impactAcc.values());
  out.events.sort((a, b) => a.t - b.t);
  return out;
}

// ---------- sampling the baked track ----------
export class Track {
  constructor(sim) { this.s = sim; this.n = sim.t.length; }
  sample(t, o = {}) {
    const s = this.s;
    const f = Math.max(0, Math.min(this.n - 1.0001, t * s.rate));
    const i = Math.floor(f), u = f - i, j = i + 1;
    const L = (arr, k, stride) => arr[i * stride + k] * (1 - u) + arr[j * stride + k] * u;
    o.p = [L(s.p, 0, 3), L(s.p, 1, 3), L(s.p, 2, 3)];
    // nlerp quaternions (dense samples)
    let qa = [s.q[i * 4], s.q[i * 4 + 1], s.q[i * 4 + 2], s.q[i * 4 + 3]], qb = [s.q[j * 4], s.q[j * 4 + 1], s.q[j * 4 + 2], s.q[j * 4 + 3]];
    if (qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3] < 0) qb = qb.map((x) => -x);
    o.q = qnorm([qa[0] * (1 - u) + qb[0] * u, qa[1] * (1 - u) + qb[1] * u, qa[2] * (1 - u) + qb[2] * u, qa[3] * (1 - u) + qb[3] * u]);
    o.spin = [0, 1, 2, 3].map((k) => L(s.spin, k, 4));
    o.comp = [0, 1, 2, 3].map((k) => L(s.comp, k, 4));
    o.steer = L(s.steer, 0, 1);
    o.brake = L(s.brake, 0, 1);
    return o;
  }
  velocity(t) {
    const a = this.sample(t - 0.01), b = this.sample(t + 0.01);
    return [(b.p[0] - a.p[0]) / 0.02, (b.p[1] - a.p[1]) / 0.02, (b.p[2] - a.p[2]) / 0.02];
  }
}
