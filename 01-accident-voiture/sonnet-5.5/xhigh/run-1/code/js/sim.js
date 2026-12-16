'use strict';
/* ===== Simulation : conduite, glissade sur le verglas, choc contre la glissière, chute (corps rigide) ===== */
const Sim = {
  DT: 1 / 240, REC: 25,
  P: { tIce: 13.2, v0: 16.6, lane: -1.75, railU: 4.45, mass: 900, com: [0, 0.58, 0], slideYaw: -1.32, slideT: 1.5 },
  rec: null, n: 0, events: [], dents: [], tHit: 0, tEnd: 0, built: false,
};
Sim.pose = function (x, z, psi, roll = 0, pitch = 0) {
  // hauteur et attitude d'après les 4 points de contact des roues
  const f = [Math.cos(psi), Math.sin(psi)], r = [-Math.sin(psi), Math.cos(psi)];
  const pt = (a, b) => [x + f[0] * a + r[0] * b, z + f[1] * a + r[1] * b];
  const hFR = H(...pt(CAR.axleF, CAR.trackHalf)), hFL = H(...pt(CAR.axleF, -CAR.trackHalf)), hRR = H(...pt(CAR.axleR, CAR.trackHalf)), hRL = H(...pt(CAR.axleR, -CAR.trackHalf));
  const y = (hFR + hFL + hRR + hRL) / 4;
  const pitchG = Math.atan(((hFR + hFL) / 2 - (hRR + hRL) / 2) / (CAR.axleF - CAR.axleR));
  const rollG = -Math.atan(((hFR + hRR) / 2 - (hFL + hRL) / 2) / (2 * CAR.trackHalf));
  let q = Q.axis([0, 1, 0], -psi);
  q = Q.mul(q, Q.axis([0, 0, 1], pitchG + pitch));
  q = Q.mul(q, Q.axis([1, 0, 0], rollG + roll));
  return { pos: [x, y, z], q };
};
const SIM_PTS = (() => {
  const pts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { pts.push([sx * 1.74, 0.34, sz * 0.74, 0.07, 0]); pts.push([sx * 1.66, 0.84, sz * 0.76, 0.07, 0]); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push([sx * 1.25, 1.50, sz * 0.54, 0.09, 0]);
  pts.push([0, 1.55, 0.5, 0.09, 0], [0, 1.55, -0.5, 0.09, 0]);
  // roues (sphères)
  pts.push([CAR.axleF, 0.285, CAR.trackHalf, 0.285, 1], [CAR.axleF, 0.285, -CAR.trackHalf, 0.285, 1], [CAR.axleR, 0.285, CAR.trackHalf, 0.285, 1], [CAR.axleR, 0.285, -CAR.trackHalf, 0.285, 1]);
  return pts;
})();
Sim.mu = function (x, z) {
  const th = Math.atan2(z, x), s = roadR(th) - Math.hypot(x, z);
  if (s > -5.4 && s < 4.2) { const dth = (th - W.thIce) * roadR(th); return Math.abs(dth) < W.iceHalf ? 0.11 : 0.65; }
  return 0.42;
};
Sim.terrainN = function (x, z) {
  const e = 0.4, h = H(x, z), dx = (H(x + e, z) - H(x - e, z)) / (2 * e), dz = (H(x, z + e) - H(x, z - e)) / (2 * e);
  const l = Math.hypot(dx, 1, dz); return { h, n: [-dx / l, 1 / l, -dz / l] };
};
Sim.build = function () {
  if (Sim.built) return; Sim.built = true;
  const P = Sim.P, dt = Sim.DT, REC = Sim.REC;
  const maxN = Math.ceil(30 / dt) + 10; const rec = new Float32Array(maxN * REC); let n = 0;
  const wR = CAR.wheelR;
  const vAt = t => P.v0 - 1.4 * sstep(7, 13.5, t);
  // --- trajectoire avant le verglas : intégration à rebours depuis l'entrée sur la plaque ---
  const thA = W.thIce + 0.118; const nPre = Math.round(P.tIce / dt);
  const thArr = new Float32Array(nPre + 1); thArr[nPre] = thA;
  for (let i = nPre; i > 0; i--) { const t = i * dt, th = thArr[i], rho = roadR(th) - P.lane; thArr[i - 1] = th + vAt(t) / rho * dt; }
  const carXZ = th => { const rho = roadR(th) - P.lane; return [rho * Math.cos(th), rho * Math.sin(th)]; };
  const headingAt = th => { const a = carXZ(th), b = carXZ(th - 1e-3); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  const spin = [0, 0, 0, 0];
  const push = (t, pose, steer, head, tail, gb, free) => {
    const o = n * REC; rec[o] = t; rec.set(pose.pos, o + 1); rec.set(pose.q, o + 4); rec[o + 8] = steer; rec.set(spin, o + 9); rec[o + 13] = head; rec[o + 14] = tail; rec[o + 15] = gb;
    if (free) { rec.set(free.pos, o + 16); rec.set(free.q, o + 19); rec[o + 23] = 1; } else rec[o + 23] = 0; n++;
  };
  let spinRate = 0;
  for (let i = 0; i <= nPre; i++) {
    const t = i * dt, th = thArr[i], xz = carXZ(th), psi = headingAt(th), v = vAt(t);
    const curv = Math.min(1, v * v / (roadR(th) * 9.8));
    const bob = 0.004 * Math.sin(t * 7.3) + 0.003 * Math.sin(t * 11.9 + 1);
    const po = Sim.pose(xz[0], xz[1], psi, 0.035 * curv + 0.004 * Math.sin(t * 3.1), 0.002 * Math.sin(t * 5.3));
    po.pos[1] += bob;
    spinRate = v / wR; for (let k = 0; k < 4; k++) spin[k] += spinRate * dt;
    const steer = clamp(-0.045 * curv * 6 + 0.01 * Math.sin(t * 1.3), -0.2, 0.2) * -1 * 0 - 0.035 * curv * 3;
    push(t, po, -Math.abs(steer) * 0 - 0.04 * curv * 3, 1, 1, 0, null);
  }
  const tI = P.tIce; Sim.events.push({ t: tI, kind: 'ice' });
  // --- glissade (cinématique) jusqu'au contact avec la glissière ---
  const thI = thA, xzI = carXZ(thI), psiI = headingAt(thI), vI = vAt(tI);
  const T0 = [Math.cos(psiI), Math.sin(psiI)];
  let tau = 0, hit = false, prevState = null;
  const yawOf = tt => psiI + (0.055 * Math.sin(Math.PI * Math.min(1, tt / 0.45)) * Math.exp(-tt * 0.0)) + P.slideYaw * sstep5(0.12, P.slideT, tt) + 0.04 * Math.sin(tt * 5) * sstep(0, 0.6, tt);
  const posArr = [[xzI[0], xzI[1]]]; const velArr = [[0, 0]];
  { let px = xzI[0], pz = xzI[1]; for (let k = 1; k < 900; k++) { const tt = k * dt; const sp = vI - 0.9 * tt; const eps = 0.23 * sstep(0.0, 1.2, tt); const a = psiI + eps; const vx = Math.cos(a) * sp, vz = Math.sin(a) * sp; px += vx * dt; pz += vz * dt; posArr.push([px, pz]); velArr.push([vx, vz]); } }
  const posOf = tt => posArr[Math.min(899, Math.round(tt / dt))];
  const spinSlide = [spin[0], spin[1], spin[2], spin[3]];
  for (let k = 1; k < 900; k++) {
    tau = k * dt; const t = tI + tau;
    const xz = posOf(tau), psi = yawOf(tau);
    const rollA = 0.02 + 0.10 * sstep(0.2, 1.4, tau), pitchA = -0.015 * sstep(0, 0.5, tau);
    const po = Sim.pose(xz[0], xz[1], psi, rollA, pitchA);
    const sr = vI / wR * (0.12 + 0.88 * Math.exp(-tau / 0.18)); for (let q2 = 0; q2 < 4; q2++) spin[q2] += sr * dt * (q2 < 2 ? 0.5 : 1);
    const steerV = clamp(0.42 * sstep(0.1, 0.5, tau) - 0.0, 0, 0.5);
    push(t, po, steerV, 1, 1, 0, null);
    // contact ?
    let minS = 1e9;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cpt = Q.rot(po.q, [sx * 1.7, 0.45, sz * 0.78]); const wx = po.pos[0] + cpt[0], wz = po.pos[2] + cpt[2];
      const th = Math.atan2(wz, wx), s = roadR(th) - Math.hypot(wx, wz); minS = Math.min(minS, s);
    }
    prevState = { t, po, xz, psi, vel: velArr[Math.min(899, Math.round(tau / dt))], yawRate: (yawOf(tau) - yawOf(tau - dt)) / dt };
    if (minS <= -P.railU - 0.02) { hit = true; break; }
  }
  Sim.tHit = prevState.t; Sim.events.push({ t: Sim.tHit, kind: 'rail', pos: prevState.po.pos.slice() });
  // --- corps rigide ---
  const m = P.mass, I = [339, 1164, 1119]; // x,y,z (corps)
  const COM = P.com;
  let q = prevState.po.q.slice();
  let comW = V3.add(prevState.po.pos, Q.rot(q, COM));
  let vel = [prevState.vel[0], 0.0, prevState.vel[1]];
  let w = [0, prevState.yawRate, 0];
  const Iinv = (q, v) => { const qc = Q.conj(q); const b = Q.rot(qc, v); return Q.rot(q, [b[0] / I[0], b[1] / I[1], b[2] / I[2]]); };
  const tEndMax = 26; const wall = { until: Sim.tHit + 0.38 };
  let freeWheel = null; let lastImpact = -9; const evCool = {};
  let glass = 0, glassT = -1, head = 1, tail = 1;
  const g = 9.81; let t = Sim.tHit; const sub = 3, h = dt / sub;
  const spinW = spin.slice(); let spinRate2 = 0.5 * vI / wR;
  let detached = false, detachT = -1; let wallJ = 0;
  let tImpactBig = -1;
  while (t < tEndMax) {
    for (let s = 0; s < sub; s++) {
      vel[1] -= g * h; // gravité
      // traînée
      const sp = V3.len(vel); const drag = 0.0008 * sp; vel = V3.madd(vel, vel, -drag * h);
      w = V3.scale(w, 1 - 0.035 * h);
      for (let pi = 0; pi < SIM_PTS.length; pi++) {
        const pt = SIM_PTS[pi]; if (pi >= 12 && detached && false) continue;
        const rl = V3.sub([pt[0], pt[1], pt[2]], COM); const rw = Q.rot(q, rl); const pw = V3.add(comW, rw);
        const rp = pt[3];
        const hn = Sim.terrainN(pw[0], pw[2]); const dist = (pw[1] - hn.h) * hn.n[1] - rp;
        const contacts = [];
        if (dist < 0) contacts.push({ n: hn.n, pen: -dist, e: 0.3, mu: Sim.mu(pw[0], pw[2]) });
        if (t < wall.until) {
          const th = Math.atan2(pw[2], pw[0]), rho = Math.hypot(pw[0], pw[2]); const sW = roadR(th) - rho; const ry = roadY(th);
          const lat = -P.railU - sW; // >0 : au delà de la glissière
          if (lat + rp > 0 && lat < 1.6 && pw[1] - ry < 1.0) contacts.push({ n: [-Math.cos(th), 0, -Math.sin(th)], pen: lat + rp, e: 0.0, mu: 0.25, wall: true, jmax: m * 1.1 });
        }
        for (const c of contacts) {
          const vp = V3.add(vel, V3.cross(w, rw)); const vn = V3.dot(vp, c.n);
          if (vn < 0) {
            const rn = V3.cross(rw, c.n); const iw = Iinv(q, rn); const den = 1 / m + V3.dot(V3.cross(iw, rw), c.n);
            const e = Math.abs(vn) < 1.2 ? 0 : c.e; let j = -(1 + e) * vn / den; if (c.jmax) { wallJ += j; if (wallJ > c.jmax * 1.0) j = Math.max(0, j - (wallJ - c.jmax)); }
            vel = V3.madd(vel, c.n, j / m); w = V3.add(w, Iinv(q, V3.cross(rw, V3.scale(c.n, j))));
            // frottement
            const vp2 = V3.add(vel, V3.cross(w, rw)); const vt = V3.sub(vp2, V3.scale(c.n, V3.dot(vp2, c.n))); const vtl = V3.len(vt);
            if (vtl > 1e-4) { const tdir = V3.scale(vt, 1 / vtl); const rt = V3.cross(rw, tdir); const it = Iinv(q, rt); const dent = 1 / m + V3.dot(V3.cross(it, rw), tdir);
              let jt = -vtl / dent; jt = clamp(jt, -c.mu * j, c.mu * j); vel = V3.madd(vel, tdir, jt / m); w = V3.add(w, Iinv(q, V3.cross(rw, V3.scale(tdir, jt)))); }
            const dv = j / m;
            if (dv > 2.2 && t - (evCool[pi] || -9) > 0.15 && t - lastImpact > 0.04) {
              evCool[pi] = t; lastImpact = t;
              Sim.events.push({ t, kind: c.wall ? 'wall' : 'ground', pos: pw.slice(), local: [pt[0], pt[1], pt[2]], speed: dv, n: c.n.slice() });
              if (dv > 3.2 && Sim.dents.length < 6) Sim.dents.push({ t, local: [pt[0], pt[1], pt[2]], r: 0.5 + 0.12 * Math.min(dv, 8), depth: clamp(0.05 + 0.028 * dv, 0.07, 0.34) });
              if (dv > 5.0 && glassT < 0) glassT = t;
              if (dv > 7.5 && !detached && t > Sim.tHit + 0.5) { detached = true; detachT = t; const wi = 12; const rl2 = V3.sub([CAR.axleF, 0.285, CAR.trackHalf], COM); const rw2 = Q.rot(q, rl2); const pwx = V3.add(comW, rw2);
                freeWheel = { pos: pwx, q: Q.mul(q, Q.axis([0, 0, 1], 0)), vel: V3.add(V3.add(vel, V3.cross(w, rw2)), V3.add(V3.scale(Q.rot(q, [0, 0, 1]), 4.2), [0, 3.2, 0])), w: V3.add(V3.scale(Q.rot(q, [0, 0, 1]), -spinRate2), V3.scale(w, 0.4)), spinAxis: null }; Sim.events.push({ t, kind: 'wheel', pos: pwx.slice() }); }
              if (dv > 7 && tImpactBig < 0 && t > Sim.tHit + 0.5) tImpactBig = t;
            }
          }
          // correction de position
          comW = V3.madd(comW, c.n, Math.min(c.pen, 0.25) * 0.35);
        }
      }
      comW = V3.madd(comW, vel, h);
      // intégration de l'orientation
      const wq = [w[0], w[1], w[2], 0]; const dq = Q.mul(wq, q); q = Q.norm([q[0] + 0.5 * dq[0] * h, q[1] + 0.5 * dq[1] * h, q[2] + 0.5 * dq[2] * h, q[3] + 0.5 * dq[3] * h]);
      // roue libre
      if (freeWheel) { const fw = freeWheel; fw.vel[1] -= g * h; fw.vel = V3.madd(fw.vel, fw.vel, -0.0006 * V3.len(fw.vel) * h);
        const hn = Sim.terrainN(fw.pos[0], fw.pos[2]); const dist = (fw.pos[1] - hn.h) * hn.n[1] - 0.285;
        if (dist < 0) { const vn = V3.dot(fw.vel, hn.n); if (vn < 0) { const e = Math.abs(vn) < 1 ? 0 : 0.5; fw.vel = V3.madd(fw.vel, hn.n, -(1 + e) * vn);
            const vt = V3.sub(fw.vel, V3.scale(hn.n, V3.dot(fw.vel, hn.n))); fw.vel = V3.madd(fw.vel, vt, -0.02); // roule
            const rc = V3.scale(hn.n, -0.285); const vc = V3.add(vt, V3.cross(fw.w, rc)); fw.w = V3.add(fw.w, V3.scale(V3.cross(hn.n, vt), 0.35 / 0.285)); fw.w = V3.scale(fw.w, 0.995);
            if (-vn > 3.5 && t - (fw.lastEv || -9) > 0.2) { fw.lastEv = t; Sim.events.push({ t, kind: 'wheelHit', pos: fw.pos.slice(), speed: -vn, n: hn.n.slice() }); } }
          fw.pos = V3.madd(fw.pos, hn.n, -dist * 0.6); }
        fw.pos = V3.madd(fw.pos, fw.vel, h); const wq2 = [fw.w[0], fw.w[1], fw.w[2], 0]; const dq2 = Q.mul(wq2, fw.q); fw.q = Q.norm([fw.q[0] + 0.5 * dq2[0] * h, fw.q[1] + 0.5 * dq2[1] * h, fw.q[2] + 0.5 * dq2[2] * h, fw.q[3] + 0.5 * dq2[3] * h]); }
    }
    t += dt;
    spinRate2 *= 1 - 0.25 * dt; for (let k = 0; k < 4; k++) spin[k] += spinRate2 * dt * (k === 0 && detached ? 0 : 1);
    // feux : s'éteignent par à-coups après le gros choc
    if (tImpactBig > 0) { const u = t - tImpactBig; head = u < 0.1 ? 1 : (Math.sin(u * 53) > -0.2 && u < 1.4 ? 0.8 : (u < 3 ? 0.35 + 0.3 * Math.sin(u * 9) : 0.0)); tail = head; }
    const gb = glassT > 0 ? clamp((t - glassT) / 0.08, 0, 1) : 0;
    const origin = V3.sub(comW, Q.rot(q, COM));
    push(t, { pos: origin, q }, 0.2, head, tail, gb, freeWheel && detached ? { pos: freeWheel.pos, q: freeWheel.q } : null);
    // fin : sous la mer de nuages, profondément
    if (comW[1] < -90) { Sim.tEnd = t; break; }
  }
  Sim.tEnd = Sim.tEnd || t; Sim.tImpactBig = tImpactBig; Sim.glassT = glassT;
  Sim.rec = rec; Sim.n = n;
};
// état interpolé à l'instant de simulation ts
Sim.at = function (ts) {
  const REC = Sim.REC; const f = clamp(ts / Sim.DT, 0, Sim.n - 1.001), i = Math.floor(f), u = f - i; const A = i * REC, B = (i + 1) * REC, r = Sim.rec;
  const L = (k) => r[A + k] + (r[B + k] - r[A + k]) * u;
  const q = Q.slerp([r[A + 4], r[A + 5], r[A + 6], r[A + 7]], [r[B + 4], r[B + 5], r[B + 6], r[B + 7]], u);
  const pos = [L(1), L(2), L(3)];
  const st = { pos, q, M: Q.mat(q, pos), steer: L(8), spin: [L(9), L(10), L(11), L(12)], head: L(13), tail: L(14), glassBreak: L(15), free: null, t: ts };
  if (r[A + 23] > 0.5) { const fq = Q.slerp([r[A + 19], r[A + 20], r[A + 21], r[A + 22]], [r[B + 19], r[B + 20], r[B + 21], r[B + 22]], u); st.free = { pos: [L(16), L(17), L(18)], q: fq }; }
  st.dents = Sim.dents.filter(d => ts >= d.t).map(d => [d.local[0], d.local[1], d.local[2], d.r, d.depth * sstep(0, 0.09, ts - d.t)]);
  return st;
};
