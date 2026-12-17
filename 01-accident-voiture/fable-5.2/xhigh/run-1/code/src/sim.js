// Le trajet de la voiture. Deux régimes :
//  1. cinématique : elle suit sa voie, dérive pendant que le conducteur regarde ailleurs,
//     puis file tout droit là où la route tourne ;
//  2. dynamique : à la sortie de l'accotement, un solide rigide (20 points de contact contre
//     le relief analytique) prend le relais — vol, réception, tonneau, arrêt contre le pin.
// Tout est calculé une fois au chargement, à pas fixe, puis relu par interpolation.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, rng, noise1 } from './util.js';
import { road, roadPoint, nearestRoad, groundAt, heightAt, sAtZ, SHOULDER } from './terrain.js';

export const TIMING = { exit: 17.0, v0: 21.0, brake: 0.56, decel: 7.8, zFree: 44 };

const COM = new THREE.Vector3(0, 0.43, 0);
const PTS = [
  [1.16, 0, 0.70], [1.16, 0, -0.70], [-1.16, 0, 0.70], [-1.16, 0, -0.70],
  [1.87, 0.30, 0.70], [1.87, 0.30, -0.70], [-1.86, 0.30, 0.72], [-1.86, 0.30, -0.72],
  [1.88, 0.45, 0], [1.88, 0.45, 0.36], [1.88, 0.45, -0.36], [-1.87, 0.5, 0],
  [1.72, 0.80, 0.66], [1.72, 0.80, -0.66], [-1.80, 0.90, 0.70], [-1.80, 0.90, -0.70],
  [0.22, 1.40, 0.58], [0.22, 1.40, -0.58], [-1.36, 1.40, 0.58], [-1.36, 1.40, -0.58],
  [0, 0.30, 0.78], [0, 0.30, -0.78], [0, 0.92, 0.75], [0, 0.92, -0.75], [-0.6, 1.42, 0], [0.7, 0.92, 0],
].map((p) => new THREE.Vector3(p[0], p[1], p[2]).sub(COM));
const MASS = 1050;
// inerties (roulis, lacet, tangage) ; le roulis est volontairement « lourd » pour que la voiture reste lisible en vol
const inertia = (P) => new THREE.Vector3(1 / (P.ixx ?? 1300), 1 / 1650, 1 / (P.izz ?? 1560));

// ---------------------------------------------------------------- 1. cinématique
function kinematic(P) {
  const { exit, v0, brake, decel, zFree } = { ...TIMING, ...P };
  const sFree = sAtZ(zFree);
  // on intègre d'abord la phase libre à partir de T=0 local pour connaître sa durée
  const dt = 1 / 240;
  const start = roadPoint(sFree, P.offFree ?? 0.75);
  let x = start.x, z = start.z, hv = Math.atan2(-start.tz, start.tx) + (P.yawFree ?? 0.0), v = v0;   // cap de la vitesse
  const free = [];  // { x, z, hv, slip, v }
  // durée libre avant freinage : on la cherche pour que la sortie tombe juste après `brake` s de freinage
  const run = (tBrake) => {
    let xx = x, zz = z, h = hv, vv = v0, t = 0, slip = 0; const out = [];
    const rd = { d: 0, side: 0 };
    for (let i = 0; i < 2400; i++) {
      const b = t > tBrake ? 1 : 0, tb = t - tBrake;
      if (b) { vv = Math.max(4, vv - decel * dt * smoothstep(0, 0.12, tb)); h += (P.turn ?? 0.16) * dt * smoothstep(0.05, 0.4, tb); slip = (P.slip ?? 0.36) * smoothstep(0.06, 0.62, tb); }
      xx += Math.cos(h) * vv * dt; zz -= Math.sin(h) * vv * dt; t += dt;
      out.push({ t, x: xx, z: zz, hv: h, slip, v: vv, braking: b ? smoothstep(0, 0.1, tb) : 0 });
      nearestRoad(xx, zz, rd);
      if (rd.d > SHOULDER + 0.15 && rd.side > 0 && t > 0.5) return { out, t };
    }
    return { out, t: 2400 * dt };
  };
  // point fixe : tBrake tel que (durée totale − tBrake) = brake
  let tBrake = 1.0, res = run(tBrake);
  for (let it = 0; it < 30; it++) { tBrake += (res.t - tBrake - brake) * 0.7; res = run(tBrake); }
  const tFree = exit - res.t;     // instant monde où la voiture quitte sa voie
  const tReact = tFree + tBrake;
  const pose = (T, o) => {
    if (T < tFree) {
      const s = sFree - v0 * (tFree - T);
      // dérive : le conducteur regarde à gauche, la voiture glisse doucement vers l'axe
      const off = lerp(1.62, P.offFree ?? 0.75, smoothstep(tFree - 4.6, tFree - 0.2, T)) + 0.10 * noise1(T * 0.5, 3);
      const p = roadPoint(s, off), p2 = roadPoint(s + 0.5, off);
      o.x = p.x; o.z = p.z; o.hv = Math.atan2(-(p2.z - p.z), p2.x - p.x); o.slip = 0; o.v = v0; o.braking = 0; o.s = s;
      // roulis : courbure de la route
      const pa = roadPoint(s - 4, 0), pb = roadPoint(s + 4, 0);
      const curv = Math.atan2(pb.tz * pa.tx - pb.tx * pa.tz, pb.tx * pa.tx + pb.tz * pa.tz) / 8;   // rad/m, >0 = virage à droite
      o.roll = -curv * v0 * v0 * 0.012;
    } else {
      const f = (T - tFree) / dt, i = clamp(Math.floor(f) - 1, 0, res.out.length - 2), a = res.out[i], b = res.out[i + 1], u = clamp(f - 1 - i, 0, 1);
      if (f < 1) { o.x = lerp(start.x, a.x, f); o.z = lerp(start.z, a.z, f); o.hv = hv; o.slip = 0; o.v = v0; o.braking = 0; }
      else { o.x = lerp(a.x, b.x, u); o.z = lerp(a.z, b.z, u); o.hv = lerp(a.hv, b.hv, u); o.slip = lerp(a.slip, b.slip, u); o.v = lerp(a.v, b.v, u); o.braking = lerp(a.braking, b.braking, u); }
      o.roll = -o.slip * 0.16; o.s = sFree + v0 * (T - tFree);
    }
    return o;
  };
  return { pose, tFree, tReact, tExit: exit, sFree, last: res.out[res.out.length - 1], free: res.out };
}

// ---------------------------------------------------------------- 2. solide rigide
function simulate(kin, P, tree) {
  const dt = 1 / 480, STEPS = Math.round((P.simTime ?? 9) / dt), REC = 2;     // enregistrement à 240 Hz
  const L = kin.last;
  const yaw = L.hv + L.slip;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -(P.pitch0 ?? 0.045), 'YXZ'));
  const p = new THREE.Vector3(L.x, groundAt(L.x, L.z), L.z).add(COM.clone().applyQuaternion(q));
  const v = new THREE.Vector3(Math.cos(L.hv) * L.v, 0, -Math.sin(L.hv) * L.v).multiplyScalar(P.keep ?? 0.94);
  const w = new THREE.Vector3(0, (P.yawRate ?? 0.9), 0);
  w.add(new THREE.Vector3(0, 0, -(P.pitchRate ?? 0.0)).applyQuaternion(q));
  w.add(new THREE.Vector3(P.rollRate ?? 0.0, 0, 0).applyQuaternion(q));
  const N = Math.floor(STEPS / REC) + 1;
  const rp = new Float32Array(N * 3), rq = new Float32Array(N * 4), rv = new Float32Array(N);
  const events = [];
  const r = new THREE.Vector3(), pos = new THREE.Vector3(), u = new THREE.Vector3(), n = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tv = new THREE.Vector3();
  const R = new THREE.Matrix3(), m4 = new THREE.Matrix4();
  const applyInvI = (vec, out) => { // I⁻¹ monde · vec
    tmp2.copy(vec).applyMatrix3(R.clone().transpose());
    tmp2.set(tmp2.x * INV_I.x, tmp2.y * INV_I.y, tmp2.z * INV_I.z);
    return out.copy(tmp2).applyMatrix3(R);
  };
  const mu = P.mu ?? 0.62, rest0 = P.rest ?? 0.22, INV_I = inertia(P);
  let still = 0, frozen = false, tRest = null, minUp = 1, minUpAir = 1, rollTurns = 0, airborne = 0, firstTouch = null, lastEv = -1;
  const dq = new THREE.Quaternion();
  const e = 0.35;
  for (let i = 0; i <= STEPS; i++) {
    const t = i * dt;
    if (i % REC === 0) { const k = i / REC; rp[k * 3] = p.x; rp[k * 3 + 1] = p.y; rp[k * 3 + 2] = p.z; rq[k * 4] = q.x; rq[k * 4 + 1] = q.y; rq[k * 4 + 2] = q.z; rq[k * 4 + 3] = q.w; rv[k] = v.length(); }
    if (frozen) continue;
    v.y -= 9.81 * dt;
    p.addScaledVector(v, dt);
    dq.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    m4.makeRotationFromQuaternion(q); R.setFromMatrix4(m4);
    let contacts = 0, maxPen = 0, impulse = 0, ex = 0, ey = 0, ez = 0, wheelsDown = 0, ne = 0;
    for (let it = 0; it < 2; it++) for (let k = 0; k < PTS.length; k++) {
      r.copy(PTS[k]).applyMatrix3(R); pos.copy(p).add(r);
      let pen = groundAt(pos.x, pos.z) - pos.y, isTree = false;
      if (pen > 0) {
        const eps = 0.5; n.set(-(groundAt(pos.x + eps, pos.z) - groundAt(pos.x - eps, pos.z)), 2 * eps, -(groundAt(pos.x, pos.z + eps) - groundAt(pos.x, pos.z - eps))).normalize();
      } else if (tree) {
        const dx = pos.x - tree.x, dz = pos.z - tree.z, d = Math.hypot(dx, dz);
        if (d < tree.r && pos.y < tree.y + 5) { pen = tree.r - d; n.set(dx / d, 0, dz / d); isTree = true; }
      }
      if (pen <= 0) continue;
      contacts++; if (!isTree) maxPen = Math.max(maxPen, pen);
      if (it === 0 && k < 4 && !isTree) wheelsDown++;
      u.copy(v).add(tmp.crossVectors(w, r));
      const vn = u.dot(n);
      if (vn < 0) {
        const kn = 1 / MASS + tmp.crossVectors(applyInvI(tv.crossVectors(r, n), tmp), r).dot(n);
        const rest = isTree ? 0.05 : (vn < -1.2 ? rest0 : 0);
        const jn = (-(1 + rest) * vn) / kn;
        v.addScaledVector(n, jn / MASS); w.add(applyInvI(tv.crossVectors(r, tmp.copy(n).multiplyScalar(jn)), tmp2.set(0, 0, 0)).clone());
        // frottement
        u.copy(v).add(tmp.crossVectors(w, r));
        tv.copy(u).addScaledVector(n, -u.dot(n));
        const ut = tv.length();
        if (ut > 1e-4) {
          tv.multiplyScalar(1 / ut);
          const tdir = tv.clone();
          const kt = 1 / MASS + tmp.crossVectors(applyInvI(new THREE.Vector3().crossVectors(r, tdir), tmp), r).dot(tdir);
          // les roues (4 premiers points) roulent : peu de frottement dans l'axe, beaucoup en travers
          let muE = isTree ? 0.35 : mu;
          if (!isTree && k < 4) { const c = Math.abs(tdir.dot(tmp2.set(1, 0, 0).applyMatrix3(R))); muE = lerp(P.muSide ?? 0.85, P.muRoll ?? 0.22, c * c); }
          const jt = Math.min(muE * jn, ut / kt);
          v.addScaledVector(tdir, -jt / MASS); w.add(applyInvI(new THREE.Vector3().crossVectors(r, tdir.clone().multiplyScalar(-jt)), new THREE.Vector3()));
        }
        if (it === 0 && jn / MASS > 0.5) { impulse += jn / MASS; ex += pos.x; ey += pos.y; ez += pos.z; ne++; }
        if (isTree && jn / MASS > 0.4 && !events.some((ev) => ev.tree)) events.push({ t, x: pos.x, y: pos.y, z: pos.z, s: jn / MASS, tree: true });
      }
    }
    if (maxPen > 0) p.y += maxPen * 0.35;
    if (contacts) {
      if (firstTouch === null && t > 0.6 && impulse > 1.5) firstTouch = t;
      // la lavande et la terre freinent
      const drag = P.drag ?? 0.55; v.multiplyScalar(1 - drag * dt); w.multiplyScalar(1 - (P.adrag ?? 0.9) * dt);
      // sur ses roues, la suspension amortit le roulis et le tangage
      if (wheelsDown >= 3) w.multiplyScalar(1 - (P.susp ?? 5) * dt);
    } else airborne += dt;
    if (impulse > 1.6 && t - lastEv > 0.06) { events.push({ t, x: ex / ne, y: ey / ne, z: ez / ne, s: impulse, n: ne }); lastEv = t; }
    tmp.set(0, 1, 0).applyMatrix3(R); minUp = Math.min(minUp, tmp.y); if (firstTouch === null) minUpAir = Math.min(minUpAir, tmp.y);
    rollTurns += Math.abs(tmp.set(1, 0, 0).applyMatrix3(R).dot(w)) * dt / (2 * Math.PI);
    if (v.length() < 0.3 && w.length() < 0.35 && contacts >= 2 && t > 1.5) { still += dt; if (still > 0.3) { frozen = true; tRest = t; } } else still = 0;
  }
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  return { dt: dt * REC, N, rp, rq, rv, events, tRest: tRest ?? STEPS * dt, upEnd: up.y, minUp, minUpAir, rollTurns, airborne, firstTouch, end: p.clone(), endQ: q.clone() };
}

// ---------------------------------------------------------------- assemblage
export const DEFAULTS = { yawRate: 0.9, slip: 0.36, turn: 0.16, mu: 0.62, rest: 0.22, pitch0: 0.045, drag: 0.55, adrag: 0.9, keep: 0.94 };

export function buildDrive(P = {}) {
  P = { ...DEFAULTS, ...P };
  const kin = kinematic(P);
  let sim = simulate(kin, P, null);
  let tree = null;
  if (P.tree !== false) {
    // le pin : planté là où la voiture, déjà lente, viendra buter
    const vStop = P.treeSpeed ?? 4.2;
    let k = sim.N - 1;
    for (let i = Math.round(1.0 / sim.dt); i < sim.N - 2; i++) if (sim.rv[i] < vStop) { k = i; break; }
    const k2 = Math.min(sim.N - 1, k + Math.round(0.25 / sim.dt));
    const dx = sim.rp[k2 * 3] - sim.rp[k * 3], dz = sim.rp[k2 * 3 + 2] - sim.rp[k * 3 + 2], l = Math.hypot(dx, dz) || 1;
    const ahead = P.treeAhead ?? 2.7;
    tree = { x: sim.rp[k * 3] + (dx / l) * ahead + (-dz / l) * (P.treeSide ?? 0.25), z: sim.rp[k * 3 + 2] + (dz / l) * ahead + (dx / l) * (P.treeSide ?? 0.25), r: 0.5 };
    tree.y = heightAt(tree.x, tree.z);
    sim = simulate(kin, P, tree);
  }
  const T0 = kin.tExit;
  const _o = {}, _q = new THREE.Quaternion(), _e = new THREE.Euler();
  // État de la voiture à l'instant monde T → { pos (origine au sol), quat, v, braking, wheelSpin, steer, phase }
  function state(T, out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }) {
    if (T < T0) {
      const o = kin.pose(T, _o);
      const yaw = o.hv + o.slip;
      const pitch = -0.045 * o.braking + 0.004 * noise1(T * 2.3, 1);
      const roll = (o.roll || 0) + 0.006 * noise1(T * 1.9, 2);
      out.quat.setFromEuler(_e.set(roll, yaw, pitch, 'YXZ'));
      out.pos.set(o.x, groundAt(o.x, o.z) + 0.012 * noise1(T * 3.1, 5), o.z);
      out.v = o.v; out.braking = o.braking; out.slip = o.slip; out.hv = o.hv; out.phase = T < kin.tFree ? 0 : 1; out.yaw = yaw;
      out.steer = T < kin.tReact ? 0 : 0.5 * smoothstep(0, 0.18, T - kin.tReact);
      return out;
    }
    const f = clamp((T - T0) / sim.dt, 0, sim.N - 1.001), i = Math.floor(f), u = f - i;
    out.quat.set(sim.rq[i * 4], sim.rq[i * 4 + 1], sim.rq[i * 4 + 2], sim.rq[i * 4 + 3]);
    _q.set(sim.rq[i * 4 + 4], sim.rq[i * 4 + 5], sim.rq[i * 4 + 6], sim.rq[i * 4 + 7]);
    out.quat.slerp(_q, u);
    out.pos.set(lerp(sim.rp[i * 3], sim.rp[i * 3 + 3], u), lerp(sim.rp[i * 3 + 1], sim.rp[i * 3 + 4], u), lerp(sim.rp[i * 3 + 2], sim.rp[i * 3 + 5], u));
    out.pos.sub(_v.copy(COM).applyQuaternion(out.quat));      // retour à l'origine « sol »
    out.v = lerp(sim.rv[i], sim.rv[i + 1], u); out.braking = 1; out.slip = 0; out.phase = 2; out.steer = 0.5;
    return out;
  }
  const _v = new THREE.Vector3();
  const events = sim.events.map((e) => ({ ...e, T: T0 + e.t }));
  return { state, kin, sim, tree, events, T: { free: kin.tFree, react: kin.tReact, exit: T0, touch: T0 + (sim.firstTouch ?? 1.2), rest: T0 + sim.tRest }, P };
}
