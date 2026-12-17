// ───────────────────────────────────────────────────────────────────────────
//  sim.js — simulation de l'accident : corps rigide à 6 degrés de liberté, contacts ponctuels sur le relief,
//  glissière de sécurité qui cède, roue qui se détache. Calculé hors ligne (Node) puis « cuit » dans out/sim.json.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, V = F.V, Q = F.Q;
  const { sqrt, abs, min, max, floor, sin, cos, atan2, hypot, PI, exp } = Math;
  const Sim = F.Sim = {};

  // ── grille de hauteur locale (interpolation bilinéaire, normales par différences centrées) ──
  Sim.Grid = class Grid {
    constructor(x0, z0, nx, nz, h, data) { this.x0 = x0; this.z0 = z0; this.nx = nx; this.nz = nz; this.h = h; this.d = data || new Float32Array((nx + 1) * (nz + 1)); }
    static build(W, x0, z0, x1, z1, h) {
      const nx = Math.ceil((x1 - x0) / h), nz = Math.ceil((z1 - z0) / h); const g = new Grid(x0, z0, nx, nz, h);
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) g.d[j * (nx + 1) + i] = W.height(x0 + i * h, z0 + j * h);
      return g;
    }
    at(x, z) {
      let fx = (x - this.x0) / this.h, fz = (z - this.z0) / this.h;
      if (fx < 0) fx = 0; else if (fx > this.nx - 1.001) fx = this.nx - 1.001; if (fz < 0) fz = 0; else if (fz > this.nz - 1.001) fz = this.nz - 1.001;
      const i = fx | 0, j = fz | 0, ax = fx - i, az = fz - j, s = this.nx + 1, d = this.d, k = j * s + i;
      return (d[k] * (1 - ax) + d[k + 1] * ax) * (1 - az) + (d[k + s] * (1 - ax) + d[k + s + 1] * ax) * az;
    }
    normal(x, z, out) {
      const e = this.h; const hx = this.at(x + e, z) - this.at(x - e, z), hz = this.at(x, z + e) - this.at(x, z - e);
      const l = sqrt(hx * hx + 4 * e * e + hz * hz); out[0] = -hx / l; out[1] = 2 * e / l; out[2] = -hz / l; return out;
    }
  };

  // ── paramètres de la voiture ────────────────────────────────────────────────
  const MASS = 1150, G0 = 9.81;
  const COM = [0.12, 0.56, 0.0];
  const INERTIA = [430, 1500, 1450];     // x (roulis), y (lacet), z (tangage), repère local
  const PTS = [
    // roues (frottement fort)
    [1.25, 0.0, -0.735, 'w'], [1.25, 0.0, 0.735, 'w'], [-1.25, 0.0, -0.735, 'w'], [-1.25, 0.0, 0.735, 'w'],
    // coque
    [2.02, 0.36, -0.70, 'h'], [2.02, 0.36, 0.70, 'h'], [2.02, 0.72, -0.62, 'h'], [2.02, 0.72, 0.62, 'h'],
    [1.5, 0.92, -0.76, 'h'], [1.5, 0.92, 0.76, 'h'], [0.85, 0.99, -0.82, 'h'], [0.85, 0.99, 0.82, 'h'],
    [0.15, 1.44, -0.52, 'r'], [0.15, 1.44, 0.52, 'r'], [-0.9, 1.45, -0.52, 'r'], [-0.9, 1.45, 0.52, 'r'], [-0.4, 1.46, 0.0, 'r'],
    [-1.55, 1.28, -0.5, 'r'], [-1.55, 1.28, 0.5, 'r'],
    [-2.0, 0.95, -0.76, 'h'], [-2.0, 0.95, 0.76, 'h'], [-2.02, 0.4, -0.72, 'h'], [-2.02, 0.4, 0.72, 'h'],
    [0.5, 1.0, -0.86, 'h'], [0.5, 1.0, 0.86, 'h'], [-0.5, 1.0, -0.86, 'h'], [-0.5, 1.0, 0.86, 'h'], [-1.4, 1.0, -0.84, 'h'], [-1.4, 1.0, 0.84, 'h'],
    [0.9, 0.24, -0.86, 'h'], [0.9, 0.24, 0.86, 'h'], [-0.9, 0.24, -0.86, 'h'], [-0.9, 0.24, 0.86, 'h'], [1.5, 0.2, 0, 'h'], [-1.5, 0.2, 0, 'h'],
  ];
  Sim.PTS = PTS; Sim.COM = COM;

  function mat3FromQ(q) { return Q.toMat3(q); } // colonnes
  function mulM3V(m, v) { return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]; }
  function mulM3TV(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }

  // pose d'une voiture posée sur le sol (plan moyen des quatre roues)
  Sim.placeOnGround = function (hf, x, z, yaw) {
    const f = [Math.cos(yaw), 0, -Math.sin(yaw)]; const r0 = V.norm(V.cross(f, [0, 1, 0]));
    const AXF = 1.25, AXR = -1.25, TR = 0.735;
    const P = (a, b) => { const px = x + f[0] * a + r0[0] * b, pz = z + f[2] * a + r0[2] * b; return [px, hf(px, pz), pz]; };
    const fl = P(AXF, -TR), fr = P(AXF, TR), rl = P(AXR, -TR), rr = P(AXR, TR);
    const yAvg = (fl[1] + fr[1] + rl[1] + rr[1]) / 4;
    const fwd = V.norm(V.sub(V.mul(V.add(fl, fr), 0.5), V.mul(V.add(rl, rr), 0.5)));
    const rgt = V.norm(V.sub(V.mul(V.add(fr, rr), 0.5), V.mul(V.add(fl, rl), 0.5)));
    const up = V.norm(V.cross(rgt, fwd)); const fwd2 = V.norm(V.cross(up, rgt));
    return { q: Q.fromAxes(fwd2, up, rgt), p: [x, yAvg, z] };
  };
  // glissière : cylindre de rayon RR autour de C = (0, −R_BEND) pour l'arc, droite z = RR − R_BEND avant l'arc
  const RB = F.World.R_BEND;
  const RAIL_R = RB + F.World.HALF_W + F.World.SHOULDER - 0.10;
  Sim.RAIL_R = RAIL_R;
  // renvoie {pen, nx, nz, u} : pénétration (>0 = en dehors de la glissière), normale sortante, abscisse le long de la glissière
  function railQuery(px, pz, out) {
    const rx = px, rz = pz + RB; // vecteur depuis le centre
    if (px > 0) { out.pen = pz - (RAIL_R - RB); out.nx = 0; out.nz = 1; out.u = -px; out.fx = px; out.fz = RAIL_R - RB; return out; } // avant l'arc : u < 0
    const rho = hypot(rx, rz); const phi = atan2(-rx, rz);
    out.pen = rho - RAIL_R; out.nx = rx / rho; out.nz = rz / rho; out.u = RAIL_R * phi; out.fx = rx / rho * RAIL_R; out.fz = rz / rho * RAIL_R - RB; return out;
  }
  Sim.railQuery = railQuery;

  // ── simulation ──────────────────────────────────────────────────────────────
  // p : { grid, seed, v0, x0, lane, yawRate, ... }
  Sim.simulate = function (grid, p = {}) {
    const rnd = F.rng(p.seed || 1);
    const dt = 1 / 480, T = p.T || 14;
    const W = F.World;
    // état initial : voiture alignée sur la route à x0, vitesse v0 vers l'ouest
    const x0 = p.x0 !== undefined ? p.x0 : 12, lane = p.lane !== undefined ? p.lane : -1.6, v0 = p.v0 || 25;
    const yaw0 = Math.PI + (p.yaw0 || 0);
    const f0 = [cos(yaw0), 0, -sin(yaw0)];
    const C = F.Car || { AX_F: 1.25, AX_R: -1.25, TRACK: 0.735 };
    const place = Sim.placeOnGround((x, z) => grid.at(x, z), x0, lane, yaw0);
    let q = place.q; const gy = place.p[1];
    // le centre de masse est à COM dans le repère local ; l'origine locale est au contact des roues
    const R0 = mat3FromQ(q); const comW = mulM3V(R0, COM);
    let pos = [place.p[0] + comW[0], gy + comW[1], place.p[2] + comW[2]]; // position du CDM
    let vel = [-v0 * Math.cos(p.vyaw || 0), 0, -v0 * Math.sin(p.vyaw || 0)];
    let w = [0, p.yawRate || 0, 0];
    const Ib = INERTIA; const nP = PTS.length;
    const out = { dt: 1 / 240, t: [], pos: [], quat: [], vel: [], wv: [], events: [], rail: [], wheel: null, params: p };
    const railPen = new Float32Array(160); // déplacement plastique de la glissière par case de 0.5 m (u de -40 à +40 m)
    const railHit = new Float32Array(160);
    let wheelOff = false;
    const nrm = [0, 1, 0]; const rq = { pen: 0, nx: 0, nz: 0, u: 0 };
    const acc = new Float64Array(nP * 2); // impulsions normales cumulées / tangentielles
    let railEnergy = 0, railBroken = false;
    const steps = Math.round(T / dt); const rec = Math.round((1 / 240) / dt);
    let lastEvent = -1;
    let rolls = 0, prevUpY = 1;
    const wheelBody = { alive: false };
    for (let s = 0; s <= steps; s++) {
      const t = s * dt;
      const R = mat3FromQ(q);
      if (s % rec === 0) { out.t.push(t); out.pos.push(pos.slice()); out.quat.push(q.slice()); out.vel.push(vel.slice()); out.wv.push(w.slice()); const k = out.rail.length; out.rail.push(Array.from(railPen)); }
      // gravité
      vel[1] -= G0 * dt;
      // contacts
      const cons = [];
      for (let i = 0; i < nP; i++) {
        const lp = PTS[i]; if (wheelOff && i === (p.wheelIdx || 1)) continue;
        const rl = [lp[0] - COM[0], lp[1] - COM[1], lp[2] - COM[2]];
        const r = mulM3V(R, rl);
        const px = pos[0] + r[0], py = pos[1] + r[1], pz = pos[2] + r[2];
        const gh = grid.at(px, pz); const depth = gh - py;
        if (depth > -0.02) {
          grid.normal(px, pz, nrm);
          const kind = lp[3];
          cons.push({ i, r, depth, n: [nrm[0], nrm[1], nrm[2]], mu: kind === 'w' ? 0.85 : kind === 'r' ? (p.muHull || 0.55) * 1.1 : (p.muHull || 0.5), e: kind === 'w' ? (p.eWheel || 0.05) : (p.eHull || 0.18), rail: false, px, py, pz });
        }
        // glissière
        railQuery(px, pz, rq);
        if (rq.pen > -0.15 && rq.pen < 2.6 && rq.u > -40 && rq.u < 40) {
          const hRel = py - grid.at(rq.fx, rq.fz);
          if (hRel > 0.28 && hRel < 0.95) {
            if (rq.pen > 0) cons.push({ i, r, depth: rq.pen, n: [-rq.nx, 0, -rq.nz], mu: 0.25, e: 0.0, rail: true, u: rq.u, px, py, pz });
            const bin = floor((rq.u + 40) / 0.5);
            if (bin >= 0 && bin < 160 && rq.pen > railPen[bin]) railPen[bin] = min(rq.pen, 3.0);
          }
        }
      }
      // résolution séquentielle d'impulsions
      const iters = 8;
      const invM = 1 / MASS;
      // inertie inverse monde : R diag(1/I) R^T
      const applyInvI = (v) => { const l = mulM3TV(R, v); l[0] /= Ib[0]; l[1] /= Ib[1]; l[2] /= Ib[2]; return mulM3V(R, l); };
      for (const c of cons) { c.jn = 0; c.jtx = 0; c.jty = 0; c.jtz = 0; c.vn0 = null; }
      for (let it = 0; it < iters; it++) {
        for (const c of cons) {
          const r = c.r, n = c.n;
          const vp = [vel[0] + w[1] * r[2] - w[2] * r[1], vel[1] + w[2] * r[0] - w[0] * r[2], vel[2] + w[0] * r[1] - w[1] * r[0]];
          const vn = vp[0] * n[0] + vp[1] * n[1] + vp[2] * n[2];
          if (c.vn0 === null) c.vn0 = vn;
          const rxn = [r[1] * n[2] - r[2] * n[1], r[2] * n[0] - r[0] * n[2], r[0] * n[1] - r[1] * n[0]];
          const ir = applyInvI(rxn); const rot = [ir[1] * r[2] - ir[2] * r[1], ir[2] * r[0] - ir[0] * r[2], ir[0] * r[1] - ir[1] * r[0]];
          const kn = invM + rot[0] * n[0] + rot[1] * n[1] + rot[2] * n[2];
          let bias = 0;
          if (c.rail) {
            // la glissière cède : réaction ≈ raideur plastique, plafonnée ; elle se rompt après une énergie donnée
            const pen = c.depth; const Fmax = railBroken ? 2500 : (p.railF || 16000) + 9000 * min(pen, 1.2);
            let jmax = Fmax * dt; const desired = max(0, -(vn) / kn + 6000 * pen * dt * 0.0);
            const jn = min(desired, jmax * (1 + 0.0) - c.jn); const j = max(-c.jn, jn);
            c.jn += j; const J = [n[0] * j, n[1] * j, n[2] * j];
            vel[0] += J[0] * invM; vel[1] += J[1] * invM; vel[2] += J[2] * invM;
            const dw = applyInvI([r[1] * J[2] - r[2] * J[1], r[2] * J[0] - r[0] * J[2], r[0] * J[1] - r[1] * J[0]]); w[0] += dw[0]; w[1] += dw[1]; w[2] += dw[2];
            railEnergy += max(0, -vn) * j;
            continue;
          }
          if (c.depth > 0) bias = 0.10 / dt * max(0, c.depth - 0.012);
          let target = -(vn + (it === 0 && c.vn0 < -1.5 ? c.e * c.vn0 : 0)) + bias; // pas de rebond sous 1,5 m/s
          let j = target / kn; const jn = max(0, c.jn + j) - c.jn; c.jn += jn;
          const J = [n[0] * jn, n[1] * jn, n[2] * jn];
          vel[0] += J[0] * invM; vel[1] += J[1] * invM; vel[2] += J[2] * invM;
          let dw = applyInvI([r[1] * J[2] - r[2] * J[1], r[2] * J[0] - r[0] * J[2], r[0] * J[1] - r[1] * J[0]]); w[0] += dw[0]; w[1] += dw[1]; w[2] += dw[2];
          // frottement de Coulomb : impulsion tangentielle cumulée, bornée par μ · impulsion normale cumulée
          if (c.jn > 0) {
            const vp2 = [vel[0] + w[1] * r[2] - w[2] * r[1], vel[1] + w[2] * r[0] - w[0] * r[2], vel[2] + w[0] * r[1] - w[1] * r[0]];
            const vnn = vp2[0] * n[0] + vp2[1] * n[1] + vp2[2] * n[2];
            const vt = [vp2[0] - n[0] * vnn, vp2[1] - n[1] * vnn, vp2[2] - n[2] * vnn]; const vtl = hypot(vt[0], vt[1], vt[2]);
            if (vtl > 1e-6) {
              const tdir = [vt[0] / vtl, vt[1] / vtl, vt[2] / vtl];
              const rxt = [r[1] * tdir[2] - r[2] * tdir[1], r[2] * tdir[0] - r[0] * tdir[2], r[0] * tdir[1] - r[1] * tdir[0]];
              const irt = applyInvI(rxt); const rott = [irt[1] * r[2] - irt[2] * r[1], irt[2] * r[0] - irt[0] * r[2], irt[0] * r[1] - irt[1] * r[0]];
              const kt = invM + rott[0] * tdir[0] + rott[1] * tdir[1] + rott[2] * tdir[2];
              let nx_ = c.jtx - tdir[0] * vtl / kt, ny_ = c.jty - tdir[1] * vtl / kt, nz_ = c.jtz - tdir[2] * vtl / kt;
              const l = hypot(nx_, ny_, nz_), maxF = c.mu * c.jn;
              if (l > maxF) { const k = maxF / l; nx_ *= k; ny_ *= k; nz_ *= k; }
              const Jt = [nx_ - c.jtx, ny_ - c.jty, nz_ - c.jtz]; c.jtx = nx_; c.jty = ny_; c.jtz = nz_;
              vel[0] += Jt[0] * invM; vel[1] += Jt[1] * invM; vel[2] += Jt[2] * invM;
              const dw2 = applyInvI([r[1] * Jt[2] - r[2] * Jt[1], r[2] * Jt[0] - r[0] * Jt[2], r[0] * Jt[1] - r[1] * Jt[0]]); w[0] += dw2[0]; w[1] += dw2[1]; w[2] += dw2[2];
            }
          }
        }
      }
      // événements d'impact (pour particules, sons, déformations)
      for (const c of cons) {
        if (c.rail) continue;
        if (c.jn > 0 && c.vn0 < -2.0) {
          out.events.push({ t, i: c.i, kind: PTS[c.i][3], p: [c.px, c.py, c.pz], n: c.n, speed: -c.vn0, j: c.jn, rail: false });
        }
      }
      // énergie de rupture de la glissière
      if (!railBroken && railEnergy > (p.railE || 52000)) {
        railBroken = true; out.events.push({ t, kind: 'railbreak', p: [pos[0], pos[1], pos[2]] }); out.railBreakT = t;
        // la glissière « catapulte » l'avant de la voiture : impulsion de roulis / tangage / lacet et un peu de portance
        const ax = Q.rot(q, [1, 0, 0]);
        const dw = [ax[0] * (p.tripRoll || 0), ax[1] * (p.tripRoll || 0) + (p.tripYaw || 0), ax[2] * (p.tripRoll || 0)];
        const zl = Q.rot(q, [0, 0, 1]);
        w[0] += dw[0] + zl[0] * (p.tripPitch || 0); w[1] += dw[1] + zl[1] * (p.tripPitch || 0); w[2] += dw[2] + zl[2] * (p.tripPitch || 0);
        vel[1] += p.tripUp || 0;
      }
      for (const c of cons) if (c.rail && c.jn > 0 && lastEvent < 0) { lastEvent = t; out.events.push({ t, i: c.i, kind: 'rail', p: [c.px, c.py, c.pz], n: c.n, speed: -c.vn0, j: c.jn, rail: true }); }
      // amortissement sol (herbe, terre meuble) quand la voiture roule/glisse
      let nc = 0; for (const c of cons) if (!c.rail && c.depth > 0) nc++;
      if (nc > 0) { const sd = p.soilDamp === undefined ? 1 : p.soilDamp; const k = exp(-(0.18 + 0.05 * nc) * sd * dt); w[0] *= k; w[1] *= k; w[2] *= k; vel[0] *= exp(-0.05 * dt * nc * sd); vel[2] *= exp(-0.05 * dt * nc * sd); }
      // intégration
      pos[0] += vel[0] * dt; pos[1] += vel[1] * dt; pos[2] += vel[2] * dt;
      q = Q.integrate(q, w, dt);
      // roue détachée : événement et corps séparé
      if (!wheelOff && p.wheelAt !== undefined && t > p.wheelAt) {
        const impulse = Math.max(...cons.filter(c => !c.rail).map(c => c.jn).concat([0]));
        if (impulse > (p.wheelJ || 2200)) {
          wheelOff = true; const wi = p.wheelIdx || 1; const lp = PTS[wi];
          const rl = [lp[0] - COM[0], 0.31 - COM[1], lp[2] - COM[2]]; const r = mulM3V(R, rl);
          const wp = [pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]];
          const wvv = [vel[0] + w[1] * r[2] - w[2] * r[1], vel[1] + w[2] * r[0] - w[0] * r[2], vel[2] + w[0] * r[1] - w[1] * r[0]];
          const side = mulM3V(R, [0, 0, 1]);
          wheelBody.alive = true; wheelBody.p = wp; wheelBody.v = [wvv[0] + side[0] * 3.0, wvv[1] + 4.0, wvv[2] + side[2] * 3.0]; wheelBody.t0 = t;
          wheelBody.q = q.slice(); wheelBody.w = [w[0] * 0.5 + 6 * side[0], w[1] * 0.5 + 6 * side[1], w[2] * 0.5 + 6 * side[2]];
          out.events.push({ t, kind: 'wheeloff', p: wp, i: wi });
          out.wheelStartT = t;
          out.wheel = { dt: 1 / 240, t0: t, pos: [], quat: [], spin: [] };
        }
      }
      if (wheelBody.alive) {
        // roue : disque rigide simplifié (sphère de rayon 0.31 + roulement ; bascule à l'arrêt)
        const wb = wheelBody; wb.v[1] -= G0 * dt;
        const gh = grid.at(wb.p[0], wb.p[2]); const dpt = gh - (wb.p[1] - 0.31);
        if (dpt > 0) {
          grid.normal(wb.p[0], wb.p[2], nrm);
          const vn = wb.v[0] * nrm[0] + wb.v[1] * nrm[1] + wb.v[2] * nrm[2];
          if (vn < 0) { const rest = vn < -2 ? 0.35 : 0; wb.v[0] -= (1 + rest) * vn * nrm[0]; wb.v[1] -= (1 + rest) * vn * nrm[1]; wb.v[2] -= (1 + rest) * vn * nrm[2];
            if (vn < -3) out.events.push({ t, kind: 'wheelhit', p: wb.p.slice(), speed: -vn, n: [nrm[0], nrm[1], nrm[2]] }); }
          wb.p[1] += dpt * 0.5 + 0; wb.v[0] *= exp(-0.12 * dt); wb.v[2] *= exp(-0.12 * dt);
          wb.onGround = true;
        } else wb.onGround = false;
        wb.p[0] += wb.v[0] * dt; wb.p[1] += wb.v[1] * dt; wb.p[2] += wb.v[2] * dt;
        // orientation : on fait rouler la roue (axe = normale du sol × vitesse)
        const sp = hypot(wb.v[0], wb.v[2]);
        if (wb.onGround && sp > 0.05) {
          const ax = V.norm(V.cross([nrm[0], nrm[1], nrm[2]], [wb.v[0], wb.v[1], wb.v[2]]));
          // l'axe de l'essieu est aligné sur ax (roulement sans glissement) ; on aligne progressivement
          const roll = sp / 0.31 * dt; wb.q = Q.norm(Q.mul(Q.axisAngle(ax, roll * 1.0), wb.q));
          const cur = Q.rot(wb.q, [0, 0, 1]); const al = V.norm(V.cross(cur, ax)); const ang = Math.asin(Math.min(1, V.len(V.cross(cur, ax))));
          if (ang > 1e-4) wb.q = Q.norm(Q.mul(Q.axisAngle(V.cross(cur, ax), ang * min(1, 3 * dt)), wb.q));
        } else wb.q = Q.integrate(wb.q, wb.w, dt);
        if (s % rec === 0) { out.wheel.pos.push(wb.p.slice()); out.wheel.quat.push(wb.q.slice()); }
        if (wb.onGround && sp < 0.15 && t - wb.t0 > 2) { wb.alive = false; out.wheelRest = { t, p: wb.p.slice() }; }
      }
      // fin anticipée : repos
      if (t > 3 && hypot(vel[0], vel[1], vel[2]) < 0.05 && hypot(w[0], w[1], w[2]) < 0.05 && nc > 2) { out.restT = t; break; }
    }
    out.rail = out.rail; out.railPen = Array.from(railPen);
    out.N = out.t.length;
    return out;
  };
  // altitude de la route la plus proche (pour calculer la hauteur relative de la glissière)
  
})(typeof globalThis !== 'undefined' ? globalThis : window);
