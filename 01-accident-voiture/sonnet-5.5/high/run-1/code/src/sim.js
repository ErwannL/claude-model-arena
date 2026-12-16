// sim.js — deterministic simulation of the accident (node + browser). Output is plain data.
import { road, roadAt, roadQuery, roadPoint, terrainH, terrainNormal, clamp, lerp, smoothstep, rng, RAIL_D, ROAD_HALF } from './world.js';

// ---- tiny quaternion / vector helpers (q = [x,y,z,w]) ----
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qrot = (q, v) => {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qfromAxisAngle = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
const qfromEuler = (yaw, pitch, roll) => { // yaw about Y (heading), pitch about Z (nose up), roll about X (right side down)
  let q = qfromAxisAngle([0, 1, 0], yaw);
  q = qmul(q, qfromAxisAngle([0, 0, 1], pitch));
  q = qmul(q, qfromAxisAngle([1, 0, 0], roll));
  return q;
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const rq = {};
const impactCand = [];
let P_RAILLIM = 0.2;
let SOIL_LONG = 0.3, SOIL_LAT = 1.9, SOIL_BODY = 1.5;
// ---- rigid body with penalty contacts against the terrain ----
class Body {
  constructor({ mass, I, pts, p, q, v, w, kind = 'box', name = '' }) {
    this.mass = mass; this.I = I; this.pts = pts; this.p = p; this.q = q; this.v = v; this.w = w; this.kind = kind; this.name = name;
    this.alive = true; this.rest = 0;
  }
  worldPt(l) { return add(this.p, qrot(this.q, l)); }
  velAt(r) { return add(this.v, cross(this.w, r)); }
}

export function runSim(opts = {}) {
  const P = Object.assign({
    tSw: 12.9,         // world time of the swerve (deer seen, driver reacts)
    sAtSw: -34,        // station of the car at that time
    v0: 17.5,          // cruising speed (m/s)
    swerveK: 0.13,    // peak extra curvature of the swerve
    swerveDur: 0.6,
    tFreeAfter: 1.6,  // seconds after tSw when the pre-crash kinematic model hands over to the rigid sim
    seed: 7, tEnd: 25, railLim: 0.16, soilLong: 0.3, soilLat: 1.9, soilBody: 1.5,
  }, opts);
  const rand = rng(P.seed);
  impactCand.length = 0;
  P_RAILLIM = P.railLim; SOIL_LONG = P.soilLong; SOIL_LAT = P.soilLat; SOIL_BODY = P.soilBody;
  const L = 2.45;
  // ---------- phase 1: bicycle model, lane keeping, then swerve ----------
  const dt1 = 1 / 240;
  let tFree = P.tSw + P.tFreeAfter;
  // integrate backward-agnostic: start at s0 such that car is at sAtSw at tSw; refine by iteration
  let s0 = P.sAtSw - P.v0 * P.tSw;
  let pre;
  for (let iter = 0; iter < 6; iter++) {
    pre = [];
    const r0 = roadPoint(s0, 1.75);
    let x = r0.x, z = r0.z, psi = r0.th, v = P.v0, delta = 0, t = 0;
    const q = {};
    tFree = P.tSw + P.tFreeAfter;
    while (t <= tFree + 1e-9) {
      roadQuery(x, z, q);
      if (t > P.tSw) {
        // hand over to the rigid body as soon as a corner of the footprint reaches the guard rail
        let dmax = -9; const qq = {};
        for (const [cx, cz] of [[1.95, 0.8], [1.95, -0.8], [-1.95, 0.8], [-1.95, -0.8]]) {
          const wx = x + Math.cos(psi) * cx - Math.sin(psi) * cz, wz = z + Math.sin(psi) * cx + Math.cos(psi) * cz;
          roadQuery(wx, wz, qq); dmax = Math.max(dmax, qq.d);
        }
        if (dmax > RAIL_D - 0.12) { tFree = t; break; }
      }
      const rd = roadAt(q.s);
      // road curvature at s
      const k0 = (roadAt(q.s + 2).th - roadAt(q.s - 2).th) / 4;
      let kappa = t > P.tSw ? k0 : k0 - 0.0045 * (q.d - 1.75) - 0.16 * Math.sin(psi - rd.th);
      let a = 0;
      if (t > P.tSw) {
        const u = (t - P.tSw) / P.swerveDur;
        const pulse = u < 1 ? Math.sin(Math.PI * u) : 0;
        const hold = u >= 1 ? 0.012 : 0;
        kappa += P.swerveK * pulse + hold;
        a = -5.5;
      } else if (t > P.tSw - 0.25) {
        a = 0;
      }
      const dTarget = Math.atan(L * kappa);
      const maxRate = 1.6; // rad/s steering rate
      delta += clamp(dTarget - delta, -maxRate * dt1, maxRate * dt1);
      pre.push({ t, x, z, psi, v, delta, s: q.s, d: q.d, a, yc: q.y });
      x += v * Math.cos(psi) * dt1; z += v * Math.sin(psi) * dt1;
      psi += v / L * Math.tan(delta) * dt1;
      v = Math.max(0, v + a * dt1);
      t += dt1;
    }
    const err = pre.find((p) => p.t >= P.tSw).s - P.sAtSw;
    s0 += -err;
    if (Math.abs(err) < 0.05) break;
  }
  const last = pre[pre.length - 1];

  // ---------- phase 2: rigid car ----------
  const m = 1050, Lc = 3.9, Hc = 1.45, Wc = 1.62;
  const I = [m / 12 * (Hc * Hc + Wc * Wc), m / 12 * (Lc * Lc + Wc * Wc), m / 12 * (Lc * Lc + Hc * Hc)]; // x(fwd axis), y(vertical), z(lateral)
  const pts = [];
  const bodyPt = (x, y, z, kind = 'body') => pts.push({ l: [x, y, z], kind });
  for (const x of [-1.95, 1.95]) for (const z of [-0.8, 0.8]) { bodyPt(x, -0.38, z); bodyPt(x, 0.37, z); }
  for (const z of [-0.8, 0.8]) { bodyPt(0, -0.38, z); bodyPt(0, 0.37, z); bodyPt(-1.0, 0.37, z); bodyPt(1.0, 0.37, z); }
  for (const x of [-1.3, 0.55]) for (const z of [-0.68, 0.68]) bodyPt(x, 0.90, z);
  bodyPt(-0.4, 0.9, 0); bodyPt(1.97, 0.0, 0); bodyPt(-1.97, 0.0, 0); bodyPt(1.0, 0.5, 0);
  for (const x of [-1.22, 1.22]) for (const z of [-0.78, 0.78]) pts.push({ l: [x, -0.55, z], kind: 'wheel', id: (x > 0 ? 'f' : 'r') + (z > 0 ? 'R' : 'L') });
  const pitch0 = Math.atan2(roadAt(last.s + 1).y - roadAt(last.s - 1).y, 2);
  const q0 = qfromEuler(-last.psi, pitch0, 0); // note: heading psi in (x,z) plane -> rotation about Y is -psi
  const yaw = last.v / L * Math.tan(last.delta);
  const car = new Body({ mass: m, I, pts, p: [last.x, last.yc + 0.58, last.z], q: q0, v: [last.v * Math.cos(last.psi), 0, last.v * Math.sin(last.psi)], w: [0, -yaw, 0], name: 'car' });

  // guard rail segments
  const rails = [];
  const rs0 = -60, rs1 = 60;
  for (let s = rs0; s < rs1; s += 4) {
    const a = roadPoint(s, RAIL_D), b = roadPoint(s + 4, RAIL_D);
    rails.push({ s, a, b, broken: false, loose: false, body: null, tBreak: -1 });
  }
  const bodies = [car];
  let wheel = null;

  const g = -9.81, dt = 1 / 2400;
  const outEvery = 10; // 240 Hz samples
  const samples = { car: [], rails: rails.map(() => []), wheel: [] };
  const events = { rail: [], impacts: [], dust: [], sparks: [], wheelOff: null, glass: [], rest: null };
  const nrm = [0, 1, 0];
  let step = 0, tw = tFree, restTimer = 0;
  let lastSpark = -1, lastDust = -1, lastImpactT = -1;
  const impactHist = [];

  function contactForces(b, addForce, record) {
    for (const pt of b.pts) {
      const r = qrot(b.q, pt.l);
      const wp = add(b.p, r);
      const h = terrainH(wp[0], wp[2]);
      const rad = pt.rad || 0;
      const pen = h + rad - wp[1];
      if (pen <= 0) continue;
      terrainNormal(wp[0], wp[2], nrm);
      const n = nrm.slice();
      const depth = pen * n[1];
      const vel = b.velAt(r);
      const vn = dot(vel, n);
      const k = b.kc || 2.6e5, c = b.cc || 5200;
      let fn = k * depth - c * vn;
      if (fn <= 0) continue;
      fn = Math.min(fn, 7e5);
      let F = mul(n, fn);
      const vt = sub(vel, mul(n, vn));
      const sp = Math.hypot(vt[0], vt[1], vt[2]);
      roadQuery(wp[0], wp[2], rq);
      const soil = Math.abs(rq.d) > ROAD_HALF + 2.3;
      if (pt.kind === 'wheel' && b.kind === 'box' && b.name === 'car') {
        // rolling wheel: strong lateral grip, nearly free longitudinal motion
        const fwd = qrot(b.q, [1, 0, 0]);
        const lat = qrot(b.q, [0, 0, 1]);
        const vl = dot(vt, fwd), vc = dot(vt, lat);
        const fl = -(soil ? SOIL_LONG : 0.035) * fn * clamp(vl / 0.3, -1, 1);
        const fc = -(soil ? SOIL_LAT : 1.05) * fn * clamp(vc / 0.25, -1, 1);
        F = add(F, add(mul(fwd, fl), mul(lat, fc)));
      } else {
        const mu = (b.mu || 0.55) * (soil ? SOIL_BODY : 1);
        if (sp > 1e-4) F = add(F, mul(vt, -mu * fn * clamp(sp / 0.25, 0, 1) / sp));
      }
      addForce(F, r);
      if (record) record(wp, fn, vt, sp, pt, n);
    }
  }

  function stepBody(b, tNow, record) {
    let Fs = [0, b.mass * g, 0], Ts = [0, 0, 0];
    const addForce = (F, r) => { Fs = add(Fs, F); Ts = add(Ts, cross(r, F)); };
    if (b.kind === 'ball') {
      // simple rolling ball (detached wheel)
      const h = terrainH(b.p[0], b.p[2]);
      const pen = h + b.rad - b.p[1];
      if (pen > 0) {
        terrainNormal(b.p[0], b.p[2], nrm);
        const vn = dot(b.v, nrm);
        let fn = 2.2e4 * pen * nrm[1] - 120 * vn;
        if (fn > 0) {
          Fs = add(Fs, mul(nrm, fn));
          const vt = sub(b.v, mul(nrm, vn)); const sp = Math.hypot(...vt);
          if (sp > 1e-3) Fs = add(Fs, mul(vt, -0.025 * fn / sp * clamp(sp / 0.3, 0, 1)));
        }
      }
    } else {
      contactForces(b, addForce, record);
      // car-rail contacts
      if (b.name === 'car') railContacts(b, addForce, tNow);
    }
    b.v = add(b.v, mul(Fs, dt / b.mass));
    if (b.kind === 'box') {
      // Euler rigid rotation in body frame
      const wb = qrot(qconj(b.q), b.w), tb = qrot(qconj(b.q), Ts);
      const Iw = [b.I[0] * wb[0], b.I[1] * wb[1], b.I[2] * wb[2]];
      const gyro = cross(wb, Iw);
      const dwb = [(tb[0] - gyro[0]) / b.I[0], (tb[1] - gyro[1]) / b.I[1], (tb[2] - gyro[2]) / b.I[2]];
      const wb2 = add(wb, mul(dwb, dt));
      b.w = qrot(b.q, wb2);
      const wl = Math.hypot(...b.w);
      if (wl > 40) b.w = mul(b.w, 40 / wl);
      const dq = qmul([b.w[0] * 0.5 * dt, b.w[1] * 0.5 * dt, b.w[2] * 0.5 * dt, 0], b.q);
      b.q = qnorm([b.q[0] + dq[0], b.q[1] + dq[1], b.q[2] + dq[2], b.q[3] + dq[3]]);
    }
    b.p = add(b.p, mul(b.v, dt));
  }

  // car vs guard rail
  const rpt = {};

  function railContacts(b, addForce, tNow) {
    for (const pt of b.pts) {
      const r = qrot(b.q, pt.l);
      const wp = add(b.p, r);
      roadQuery(wp[0], wp[2], rpt);
      const dd = rpt.d - RAIL_D;
      if (dd <= 0 || dd > 1.4) continue;
      const hy = wp[1] - rpt.y;
      if (hy < 0.1 || hy > 1.0) continue;
      const si = Math.floor((rpt.s - rs0) / 4);
      if (si < 0 || si >= rails.length) continue;
      const seg = rails[si];
      if (seg.broken) {
        // already open; neighbours still pull
        continue;
      }
      const rr = roadAt(rpt.s);
      const nrmR = [-rr.rx, 0, -rr.rz]; // toward road
      const vel = b.velAt(r);
      const vn = dot(vel, nrmR);
      const k = seg.loose ? 5.5e4 : 1.7e5;
      let fn = k * dd - 3200 * vn;
      if (fn < 0) fn = 0;
      let F = mul(nrmR, fn);
      const tan = [rr.tx, 0, rr.tz];
      const vt = dot(vel, tan);
      F = add(F, mul(tan, -0.35 * fn * clamp(vt / 0.3, -1, 1)));
      addForce(F, r);
      if (fn > 15000) impactCand.push({ t: tNow, l: pt.l.slice(), fn: fn * 0.9, p: wp.slice() });
      // sparks along the rail
      if (tNow - lastSpark > 0.012 && Math.abs(vt) > 2) {
        lastSpark = tNow;
        events.sparks.push({ t: tNow, p: wp.slice(), v: mul(tan, vt * 0.4), n: 8 });
      }
      const limit = seg.loose ? 0.1 : P_RAILLIM;
      if (dd > limit && !seg.broken) breakRail(si, wp, vel, tNow);
    }
  }
  function breakRail(si, wp, vel, tNow) {
    const seg = rails[si];
    seg.broken = true; seg.tBreak = tNow;
    for (const j of [si - 1, si + 1]) if (rails[j] && !rails[j].broken) rails[j].loose = true;
    const rr = roadAt(seg.s + 2);
    const mid = roadPoint(seg.s + 2, RAIL_D);
    const th = Math.atan2(seg.b.z - seg.a.z, seg.b.x - seg.a.x);
    const body = new Body({
      mass: 70, I: [2, 90, 90], kind: 'box', name: 'rail' + si, p: [mid.x, mid.y + 0.7, mid.z], q: qfromEuler(-th, 0, 0),
      v: add(mul(vel, 0.55), [(rand() - 0.5) * 1.5, 1.8 + rand() * 1.4, (rand() - 0.5) * 1.5]), w: [(rand() - 0.5) * 6, (rand() - 0.5) * 4, (rand() - 0.5) * 7],
      pts: [[-2, -0.15, 0], [2, -0.15, 0], [-2, 0.15, 0], [2, 0.15, 0], [0, -0.15, 0], [0, 0.15, 0], [-2, 0, 0.3], [2, 0, 0.3]].map((l) => ({ l, kind: 'body' })),
    });
    body.mu = 0.5; body.kc = 6e4; body.cc = 1200;
    seg.body = body; bodies.push(body);
    events.rail.push({ t: tNow, i: si, p: wp.slice(), v: vel.slice() });
    events.sparks.push({ t: tNow, p: wp.slice(), v: mul(vel, 0.3), n: 40 });
    if (!wheel && si >= 1 && events.rail.length >= 2) {
      // front right wheel pops off at the second failure
      const lp = [1.22, -0.25, 0.8];
      const wp2 = car.worldPt(lp);
      wheel = new Body({ mass: 14, I: [1, 1, 1], kind: 'ball', name: 'wheel', p: wp2, q: [0, 0, 0, 1], v: add(car.velAt(qrot(car.q, lp)), [0.5, 2.5, 3.2]), w: [0, 0, 0], pts: [] });
      wheel.rad = 0.3;
      bodies.push(wheel); events.wheelOff = { t: tNow, p: wp2.slice() };
    }
  }

  // main loop
  const dustSpacing = 1 / 45;
  let maxSpeedAfterRest = 0;
  const T_MAX = P.tEnd;
  while (tw < T_MAX) {
    const rec = (wp, fn, vt, sp, pt, n) => {
      // dust & dents candidate recording (car only)
      if (fn > 18000) impactCand.push({ t: tw, l: pt.l.slice(), fn, p: wp.slice() });
    };
    stepBody(car, tw, rec);
    // dust emission from car body contacts on ground (sampled)
    if (tw - lastDust > dustSpacing) {
      lastDust = tw;
      let em = null;
      contactForces(car, () => { }, (wp, fn, vt, sp, pt, n) => {
        if (sp > 2.0 && fn > 3000 && (!em || fn > em.fn)) em = { fn, wp, vt, sp };
      });
      // (cheap) – use the strongest contact only
      if (em && tw > tFree + 0.3) {
        const k = clamp(em.sp / 12, 0.15, 1.2);
        events.dust.push({ t: tw, p: em.wp.slice(), v: mul(em.vt, 0.25), s: k });
        if (em.sp > 4.5 && em.fn > 12000 && pre.length) events.sparks.push({ t: tw, p: em.wp.slice(), v: mul(em.vt, 0.2), n: 3, ground: true });
      }
    }
    for (const b of bodies) if (b !== car) stepBody(b, tw);
    step++; tw += dt;
    if (step % outEvery === 0) {
      samples.car.push([...car.p, ...car.q]);
      rails.forEach((r, i) => samples.rails[i].push(r.body ? [...r.body.p, ...r.body.q] : null));
      samples.wheel.push(wheel ? [...wheel.p, ...wheel.q] : null);
    }
    // rest detection
    if (Math.hypot(...car.v) < 0.35 && Math.hypot(...car.w) < 0.3 && tw > tFree + 1) {
      restTimer += dt;
      if (restTimer > 0.6 && !events.rest) { events.rest = tw - 0.6; }
    } else restTimer = 0;
    if (events.rest && tw > events.rest + 1.2) break;
  }

  // select dents: biggest impacts, spatially & temporally separated
  impactCand.sort((a, b) => b.fn - a.fn);
  const dents = [];
  for (const c of impactCand) {
    if (dents.length >= 14) break;
    if (dents.some((d) => Math.abs(d.t - c.t) < 0.12 && Math.hypot(d.l[0] - c.l[0], d.l[1] - c.l[1], d.l[2] - c.l[2]) < 0.9)) continue;
    if (dents.some((d) => Math.hypot(d.l[0] - c.l[0], d.l[1] - c.l[1], d.l[2] - c.l[2]) < 0.45 && Math.abs(d.t - c.t) < 0.6)) continue;
    dents.push({ t: c.t, l: c.l, fn: c.fn });
  }
  dents.sort((a, b) => a.t - b.t);
  events.dents = dents;
  // loud impacts for audio / camera shake
  const loud = [];
  for (const c of impactCand) {
    if (c.fn < 60000) break;
    if (loud.some((d) => Math.abs(d.t - c.t) < 0.18)) continue;
    loud.push({ t: c.t, fn: c.fn, p: c.p });
  }
  loud.sort((a, b) => a.t - b.t);
  events.impacts = loud;
  return { P, s0, tFree, pre, post: { dt: dt * outEvery, t0: tFree, ...samples }, events, rails: rails.map((r) => ({ s: r.s, broken: r.broken, tBreak: r.tBreak })), L };
}
