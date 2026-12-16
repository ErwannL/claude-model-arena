/* Cinématique 1 — « La route de l'aube » (30 s, 1920x1080, 30 images/s)
 *
 * Rendu WebGL2 entièrement généré par ce code : terrain, route, arbres, rochers,
 * glissière, voiture, cerf, oiseaux, débris, fumée, étincelles. Aucun modèle,
 * texture, image ou vidéo n'est chargé. Éclairage : soleil avec ombres (shadow map),
 * ciel procédural, brouillard, bloom HDR, étalonnage ACES et grain.
 */
(function () {
  'use strict';

  const W = 1920, H = 1080, FPS = 30, DURATION = 30, FRAMES = FPS * DURATION;
  const SHADOW_RES = 2048, SHADOW_HALF = 100, BW = W / 4, BH = H / 4;
  const DEG = Math.PI / 180;

  /* ============================================================
   * 1. Outils mathématiques
   * ============================================================ */
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const mix = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const mul3 = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

  // Matrices colonne-major (format WebGL)
  const M4 = {
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    I() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    T(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); },
    RX(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
    RY(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
    RZ(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    frame(P, R, U, F) { return new Float32Array([R[0], R[1], R[2], 0, U[0], U[1], U[2], 0, F[0], F[1], F[2], 0, P[0], P[1], P[2], 1]); },
    persp(fovy, asp, n, f) {
      const t = 1 / Math.tan(fovy / 2);
      return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
    },
    ortho(l, r, b, tp, n, f) {
      return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (tp - b), 0, 0, 0, 0, -2 / (f - n), 0,
        -(r + l) / (r - l), -(tp + b) / (tp - b), -(f + n) / (f - n), 1]);
    },
    look(e, c, u) {
      const z = nrm(sub(e, c)), x = nrm(crs(u, z)), y = crs(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -dot(x, e), -dot(y, e), -dot(z, e), 1]);
    },
  };

  /* ============================================================
   * 2. Bruit et aléatoire déterministe
   * ============================================================ */
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function h2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
  function vn(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = h2(ix, iy), b = h2(ix + 1, iy), c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y, o) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < o; i++) { s += a * vn(x * f, y * f); n += a; f *= 2.03; a *= 0.5; }
    return s / n;
  }

  /* ============================================================
   * 3. Géographie : route, relief
   *    La route suit l'axe z. Le relief est aplati autour de la chaussée.
   * ============================================================ */
  const rx = (z) => 9 * Math.sin(z * 0.013) + 4 * Math.sin(z * 0.041 + 1.3);
  const rxp = (z) => 9 * 0.013 * Math.cos(z * 0.013) + 4 * 0.041 * Math.cos(z * 0.041 + 1.3);
  const ry = (z) => 2.0 + 2.5 * Math.sin(z * 0.011 + 0.3) + 1.2 * Math.sin(z * 0.037);
  const ryp = (z) => 2.5 * 0.011 * Math.cos(z * 0.011 + 0.3) + 1.2 * 0.037 * Math.cos(z * 0.037);

  // Repère de la route au point z : centre C, direction F, droite R, haut U
  function roadAt(z) {
    const F = nrm([rxp(z), ryp(z), 1]);
    const R = nrm(crs(F, [0, 1, 0]));
    const U = crs(R, F);
    return { C: [rx(z), ry(z), z], F, R, U };
  }

  function terrainRaw(x, z) {
    const ax = Math.abs(x);
    const mount = ss(40, 200, ax) * (50 + 130 * fbm(x * 0.0045 + 11.3, z * 0.0035 + 3.1, 5));
    const hills = ss(12, 60, ax) * 15 * fbm(x * 0.02 + 5.1, z * 0.02 - 2.7, 5);
    const bump = 2.0 * fbm(x * 0.12 + 1.7, z * 0.12 - 0.4, 3);
    return mount + hills + bump;
  }
  function terrainH(x, z) {
    const w = ss(5.5, 17, Math.abs(x - rx(z)));
    return mix(ry(z), terrainRaw(x, z), w);
  }
  function terrainN(x, z) {
    const e = 0.8;
    const dx = (terrainH(x + e, z) - terrainH(x - e, z)) / (2 * e);
    const dz = (terrainH(x, z + e) - terrainH(x, z - e)) / (2 * e);
    return nrm([-dx, 1, -dz]);
  }

  /* ============================================================
   * 4. Maillage : générateurs de primitives
   * ============================================================ */
  class MB {
    constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
    get count() { return this.p.length / 3; }
    v(p, n, c, m) {
      let x = p[0], y = p[1], z = p[2], nx = n[0], ny = n[1], nz = n[2];
      if (m) {
        const X = m[0] * x + m[4] * y + m[8] * z + m[12];
        const Y = m[1] * x + m[5] * y + m[9] * z + m[13];
        const Z = m[2] * x + m[6] * y + m[10] * z + m[14];
        x = X; y = Y; z = Z;
        const NX = m[0] * nx + m[4] * ny + m[8] * nz;
        const NY = m[1] * nx + m[5] * ny + m[9] * nz;
        const NZ = m[2] * nx + m[6] * ny + m[10] * nz;
        nx = NX; ny = NY; nz = NZ;
      }
      this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2]);
      return this.count - 1;
    }
  }

  // Boîte aux arêtes arrondies (Minkowski d'une boîte réduite et d'une sphère de rayon r)
  function genBox(mb, hx, hy, hz, r, seg, m, c) {
    const h = [hx, hy, hz];
    const lim = [Math.max(0, hx - r), Math.max(0, hy - r), Math.max(0, hz - r)];
    const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
    for (const [ax, sg] of faces) {
      const base = mb.count;
      const ua = (ax + 1) % 3, va = (ax + 2) % 3;
      for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
        const b = [0, 0, 0];
        b[ax] = sg * h[ax];
        b[ua] = (-1 + 2 * i / seg) * h[ua];
        b[va] = (-1 + 2 * j / seg) * h[va];
        const q = [clamp(b[0], -lim[0], lim[0]), clamp(b[1], -lim[1], lim[1]), clamp(b[2], -lim[2], lim[2])];
        const d = [b[0] - q[0], b[1] - q[1], b[2] - q[2]];
        const L = Math.hypot(d[0], d[1], d[2]);
        let n;
        if (L < 1e-9) { n = [0, 0, 0]; n[ax] = sg; } else n = [d[0] / L, d[1] / L, d[2] / L];
        mb.v([q[0] + n[0] * r, q[1] + n[1] * r, q[2] + n[2] * r], n, c, m);
      }
      const S = seg + 1;
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
        const a = base + j * S + i, b = a + 1, cc = a + S, d = cc + 1;
        mb.i.push(a, cc, b, b, cc, d);
      }
    }
  }

  // Cylindre d'axe y, de y=-hh à y=+hh
  function genCyl(mb, r, hh, seg, m, c) {
    const base = mb.count;
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      mb.v([r * cs, j ? hh : -hh, r * sn], [cs, 0, sn], c, m);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i, b = a + 1, cc = a + seg + 1, d = cc + 1;
      mb.i.push(a, cc, b, b, cc, d);
    }
    for (const sg of [1, -1]) {
      const cb = mb.count;
      mb.v([0, sg * hh, 0], [0, sg, 0], c, m);
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * Math.PI * 2;
        mb.v([r * Math.cos(a), sg * hh, r * Math.sin(a)], [0, sg, 0], c, m);
      }
      for (let i = 0; i < seg; i++) mb.i.push(cb, cb + 1 + i, cb + 2 + i);
    }
  }

  // Cône d'axe y, de la base (y=0, rayon r) à la pointe (y=h)
  function genCone(mb, r, h, seg, m, c) {
    const ring = [];
    const slope = r / h;
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      ring.push(mb.v([r * cs, 0, r * sn], nrm([cs, slope, sn]), c, m));
    }
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      const n0 = [Math.cos(a0), slope, Math.sin(a0)], n1 = [Math.cos(a1), slope, Math.sin(a1)];
      const apex = mb.v([0, h, 0], nrm(add(n0, n1)), c, m);
      mb.i.push(ring[i], ring[i + 1], apex);
    }
  }

  // Bande entre deux suites de points (bords gauche Ls et droit Rs), normales et couleurs par rangée
  function strip(mb, Ls, Rs, Ns, Cs) {
    const idx = [];
    for (let i = 0; i < Ls.length; i++) {
      idx.push([mb.v(Ls[i], Ns[i], Cs[i], null), mb.v(Rs[i], Ns[i], Cs[i], null)]);
    }
    for (let i = 0; i + 1 < idx.length; i++) {
      const [a0, b0] = idx[i], [a1, b1] = idx[i + 1];
      mb.i.push(a0, b0, b1, a0, b1, a1);
    }
  }

  /* ============================================================
   * 5. Monde statique : terrain, route, glissière, arbres, rochers
   * ============================================================ */
  function buildTerrain(mb) {
    const x0 = -520, x1 = 520, z0 = -130, z1 = 830, st = 3;
    const nx = Math.round((x1 - x0) / st) + 1, nz = Math.round((z1 - z0) / st) + 1;
    const Hh = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) Hh[j * nx + i] = terrainH(x0 + i * st, z0 + j * st);
    const base = mb.count;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * st, z = z0 + j * st, y = Hh[j * nx + i];
      const il = Math.max(i - 1, 0), ir = Math.min(i + 1, nx - 1), jd = Math.max(j - 1, 0), ju = Math.min(j + 1, nz - 1);
      const dhx = (Hh[j * nx + ir] - Hh[j * nx + il]) / ((ir - il) * st);
      const dhz = (Hh[ju * nx + i] - Hh[jd * nx + i]) / ((ju - jd) * st);
      const n = nrm([-dhx, 1, -dhz]);
      mb.v([x, y, z], n, terrainColor(x, y, z, n), null);
    }
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = base + j * nx + i, b = a + 1, cc = a + nx, d = cc + 1;
      mb.i.push(a, cc, b, b, cc, d);
    }
  }

  function terrainColor(x, y, z, n) {
    const g = fbm(x * 0.05 + 2, z * 0.05 + 7, 3);
    let c = [mix(0.06, 0.13, g), mix(0.10, 0.17, g), mix(0.04, 0.07, g)];
    const dry = ss(0.42, 0.72, fbm(x * 0.012 + 9, z * 0.012, 3));
    c = mix3(c, [0.22, 0.18, 0.09], dry * 0.7);
    const roadD = Math.abs(x - rx(z));
    c = mix3(c, [0.20, 0.17, 0.11], ss(10, 5.5, roadD) * 0.85);
    const rockC = mix3([0.20, 0.18, 0.16], [0.36, 0.33, 0.29], fbm(x * 0.08, z * 0.08, 2));
    c = mix3(c, rockC, ss(0.16, 0.34, 1 - n[1]));
    c = mix3(c, rockC, ss(80, 100, y) * 0.5);
    c = mix3(c, [0.84, 0.87, 0.92], ss(95, 115, y) * ss(0.55, 0.8, n[1]));
    return c;
  }

  function buildRoad(mb) {
    const z0 = -130, z1 = 830, st = 2;
    const zs = [];
    for (let z = z0; z <= z1 + 1e-6; z += st) zs.push(z);
    const frames = zs.map(roadAt);
    const band = (latA, latB, lift, colOf) => {
      const L = [], Rr = [], N = [], C = [];
      frames.forEach((f, k) => {
        const p = (lat) => add(add(f.C, scl(f.R, lat)), scl(f.U, lift));
        L.push(p(latA)); Rr.push(p(latB)); N.push(f.U); C.push(colOf(zs[k]));
      });
      strip(mb, L, Rr, N, C);
    };
    // Chaussée (asphalte)
    band(-3.6, 3.6, 0.06, (z) => { const g = 0.07 + 0.02 * vn(z * 0.3, 3.3); return [g, g, g * 1.06]; });
    // Accotements (gravier)
    band(3.6, 5.2, 0.04, (z) => { const g = 0.30 + 0.06 * vn(z * 0.5, 9.1); return [g, g * 0.94, g * 0.82]; });
    band(-5.2, -3.6, 0.04, (z) => { const g = 0.30 + 0.06 * vn(z * 0.5, 4.7); return [g, g * 0.94, g * 0.82]; });
    // Bande axiale pointillée
    for (let z = -120; z < 800; z += 9) {
      const A = roadAt(z), B = roadAt(z + 3.4);
      const L = [add(add(A.C, scl(A.R, -0.13)), scl(A.U, 0.085)), add(add(B.C, scl(B.R, -0.13)), scl(B.U, 0.085))];
      const R2 = [add(add(A.C, scl(A.R, 0.13)), scl(A.U, 0.085)), add(add(B.C, scl(B.R, 0.13)), scl(B.U, 0.085))];
      strip(mb, L, R2, [A.U, B.U], [[0.82, 0.8, 0.68], [0.82, 0.8, 0.68]]);
    }
  }

  // Glissière de sécurité, côté droit (latéral +5.15 m)
  function buildRail(mb) {
    for (let z = 110; z <= 490; z += 4) {
      const f = roadAt(z);
      const base = add(f.C, scl(f.R, 5.15));
      genBox(mb, 0.07, 0.42, 0.07, 0.02, 2, M4.frame(add(base, scl(f.U, 0.42)), f.R, f.U, f.F), [0.58, 0.60, 0.64]);
    }
    for (let z = 110; z < 490; z += 4) {
      const f = roadAt(z + 2);
      const base = add(f.C, scl(f.R, 5.15));
      for (const hh of [0.52, 0.80]) {
        genBox(mb, 0.05, 0.08, 2.0, 0.03, 2, M4.frame(add(base, scl(f.U, hh)), f.R, f.U, f.F), [0.74, 0.76, 0.80]);
      }
    }
  }

  function genTree(mb, x, y, z, s, rand) {
    const base = M4.mul(M4.T(x, y, z), M4.RY(rand() * 6.283));
    const bark = [0.20, 0.12, 0.07];
    genCyl(mb, 0.22 * s, 1.6 * s, 6, M4.mul(base, M4.T(0, 1.6 * s, 0)), bark);
    const g = rand();
    const green = mix3([0.025, 0.06, 0.035], [0.055, 0.105, 0.05], g);
    let yy = 2.0 * s;
    for (let k = 0; k < 3; k++) {
      const r = (2.1 - k * 0.55) * s, hh = (3.6 - k * 0.45) * s;
      genCone(mb, r, hh, 8, M4.mul(base, M4.T(0, yy, 0)), green);
      yy += hh * 0.5;
    }
  }

  function buildTrees(mb, rand) {
    let count = 0, tries = 0;
    while (count < 1150 && tries < 80000) {
      tries++;
      const x = (rand() * 2 - 1) * 345, z = -110 + rand() * 900;
      const d = Math.abs(x - rx(z));
      if (d < 13) continue;
      if (d < 30 && rand() < 0.6) continue;
      if (Math.abs(z - 385) < 60 && d < 34) continue;   // zone de l'accident : pas d'arbres près de la caméra
      if (d > 70 && rand() < 0.5) continue;
      if (fbm(x * 0.012 + 3.3, z * 0.012 - 1.1, 3) < 0.43) continue; // trouées entre les bosquets
      const y = terrainH(x, z);
      if (y > 78) continue;
      if (terrainN(x, z)[1] < 0.72) continue;
      genTree(mb, x, y, z, 0.8 + rand() * 0.9, rand);
      count++;
    }
  }

  function buildRocks(mb, rand) {
    for (let k = 0; k < 220; k++) {
      const x = (rand() * 2 - 1) * 300, z = -100 + rand() * 850;
      if (Math.abs(x - rx(z)) < 6.5) continue;
      const y = terrainH(x, z);
      const s = 0.5 + rand() * 2.2;
      const M = M4.mul(M4.T(x, y - 0.3 * s, z), M4.mul(M4.RY(rand() * 6.28), M4.RX((rand() - 0.5) * 0.6)));
      const g = mix3([0.15, 0.14, 0.13], [0.26, 0.24, 0.22], rand());
      genBox(mb, s, s * 0.7, s * 0.9, s * 0.42, 3, M, g);
    }
  }

  function buildWorld(rand) {
    const mb = new MB();
    buildTerrain(mb);
    buildRoad(mb);
    buildRail(mb);
    buildTrees(mb, rand);
    buildRocks(mb, rand);
    return mb;
  }

  /* ============================================================
   * 6. Géométrie des acteurs : voiture, cerf, oiseaux, débris
   * ============================================================ */
  function buildCarMeshes() {
    const paint = [0.56, 0.035, 0.03], glass = [0.03, 0.035, 0.045], black = [0.025, 0.025, 0.03];
    const mk = (fn) => { const mb = new MB(); fn(mb); return mb; };
    return {
      body: mk((mb) => genBox(mb, 0.93, 0.36, 2.12, 0.22, 10, M4.T(0, 0.72, 0), paint)),
      cabin: mk((mb) => genBox(mb, 0.78, 0.34, 1.02, 0.2, 8, M4.T(0, 1.4, -0.22), glass)),
      roof: mk((mb) => genBox(mb, 0.8, 0.04, 1.0, 0.03, 3, M4.T(0, 1.78, -0.22), paint)),
      tyre: mk((mb) => genCyl(mb, 0.36, 0.14, 16, M4.RZ(Math.PI / 2), black)),
      rim: mk((mb) => genCyl(mb, 0.2, 0.16, 10, M4.RZ(Math.PI / 2), [0.72, 0.72, 0.75])),
      head: mk((mb) => { for (const sx of [-1, 1]) genBox(mb, 0.2, 0.07, 0.03, 0.025, 2, M4.T(sx * 0.62, 0.86, 2.13), [1, 0.96, 0.86]); }),
      tail: mk((mb) => { for (const sx of [-1, 1]) genBox(mb, 0.2, 0.06, 0.03, 0.02, 2, M4.T(sx * 0.66, 0.9, -2.13), [1, 0.1, 0.05]); }),
      trim: mk((mb) => {
        genBox(mb, 0.82, 0.14, 0.06, 0.05, 3, M4.T(0, 0.5, 2.2), black);
        genBox(mb, 0.82, 0.14, 0.06, 0.05, 3, M4.T(0, 0.5, -2.2), black);
      }),
    };
  }

  function buildDeerMeshes() {
    const brown = [0.36, 0.22, 0.12], white = [0.82, 0.78, 0.7], dark = [0.20, 0.13, 0.08], head = [0.30, 0.19, 0.11];
    const mk = (fn) => { const mb = new MB(); fn(mb); return mb; };
    return {
      body: mk((mb) => genBox(mb, 0.27, 0.25, 0.6, 0.17, 6, M4.T(0, 1.05, 0), brown)),
      rump: mk((mb) => genBox(mb, 0.25, 0.17, 0.22, 0.08, 4, M4.T(0, 1.03, -0.5), white)),
      neck: mk((mb) => genBox(mb, 0.11, 0.3, 0.12, 0.05, 3, M4.mul(M4.T(0, 1.3, 0.52), M4.RX(-0.5)), brown)),
      head: mk((mb) => genBox(mb, 0.1, 0.11, 0.2, 0.05, 3, M4.mul(M4.T(0, 1.5, 0.8), M4.RX(0.25)), head)),
      ears: mk((mb) => { for (const sx of [-1, 1]) genBox(mb, 0.04, 0.02, 0.1, 0.012, 2, M4.mul(M4.T(sx * 0.12, 1.6, 0.7), M4.RZ(sx * 0.4)), head); }),
      tail: mk((mb) => genCone(mb, 0.07, 0.2, 6, M4.mul(M4.T(0, 1.12, -0.66), M4.RX(-0.6)), white)),
      leg: mk((mb) => genCyl(mb, 0.075, 0.42, 7, M4.T(0, -0.42, 0), dark)),
    };
  }

  function buildBirdMeshes() {
    const hs = [0.55, 0.1, -0.35, 0.1];
    return hs.map((h) => {
      const mb = new MB(), c = [0.05, 0.05, 0.06], n = [0, 1, 0];
      const a = mb.v([0, 0, 0.45], n, c, null), b = mb.v([-1.05, h, 0.05], n, c, null), cc = mb.v([0, 0, -0.35], n, c, null);
      mb.i.push(a, b, cc);
      const a2 = mb.v([0, 0, 0.45], n, c, null), b2 = mb.v([1.05, h, 0.05], n, c, null), c2 = mb.v([0, 0, -0.35], n, c, null);
      mb.i.push(a2, c2, b2);
      return mb;
    });
  }

  function buildDebrisMeshes(rand) {
    const out = [];
    for (let i = 0; i < 34; i++) {
      const s = 0.05 + rand() * 0.18;
      const k = rand();
      const col = k < 0.4 ? [0.55, 0.03, 0.025] : k < 0.6 ? [0.03, 0.03, 0.035] : k < 0.8 ? [0.45, 0.55, 0.6] : [0.7, 0.7, 0.72];
      const mb = new MB();
      genBox(mb, s, s * (0.5 + rand() * 0.5), s * (0.8 + rand() * 0.9), s * 0.25, 1, null, col);
      out.push(mb);
    }
    return out;
  }

  /* ============================================================
   * 7. Cinématique : état de la voiture, du cerf, des oiseaux, de la caméra
   * ============================================================ */
  // Temps de la vitesse : la voiture roule à 20,5 m/s, freine à partir de 16,4 s, s'arrête à 21,2 s.
  const T_IMP = 19.4;
  const SDT = 1 / 600;
  const NS = Math.round((DURATION + 2) * 600);
  const sTab = new Float64Array(NS);
  function speedAt(t) { return Math.max(0, 20.5 - 8 * ss(16.4, 19.4, t) - 12.5 * ss(19.4, 21.2, t)); }
  for (let i = 1; i < NS; i++) sTab[i] = sTab[i - 1] + speedAt((i - 1) * SDT) * SDT;
  function sOf(t) { const x = clamp(t / SDT, 0, NS - 2); const i = Math.floor(x); return mix(sTab[i], sTab[i + 1], x - i); }

  function carPoint(c, lx, ly, lz) {
    return add(c.P, add(add(scl(c.Rt, lx), scl(c.U, ly)), scl(c.F, lz)));
  }

  function carState(t) {
    const s = sOf(t);
    const rf = roadAt(s);
    const L = 3.4 * ss(16.8, 19.4, t);                             // latéral (vers la glissière)
    const Y = 0.10 * ss(16.8, 18.4, t) - 0.48 * ss(19.1, 20.6, t); // lacet
    const roll = -0.04 * ss(16.8, 18.6, t) * (1 - ss(19.2, 19.8, t));
    const steer = 0.3 * ss(16.5, 17.4, t) * (1 - ss(18.8, 19.6, t));
    const cy = Math.cos(Y), sy = Math.sin(Y);
    const F0 = add(scl(rf.F, cy), scl(rf.R, sy));
    let R = add(scl(rf.R, cy), scl(rf.F, -sy));
    let U = crs(R, F0);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const R2 = add(scl(R, cr), scl(U, sr));
    const U2 = add(scl(U, cr), scl(R, -sr));
    R = R2; U = U2;
    const P = add(rf.C, scl(rf.R, L));
    const braking = ss(16.3, 16.7, t) * (1 - ss(26.0, 26.6, t));
    return { t, s, P, F: F0, Rt: R, U, steer, spin: s / 0.36, speed: speedAt(t), braking };
  }

  // Cerf : traverse la route de gauche à droite, devant la voiture
  function deerState(t) {
    const visible = t >= 15.6 && t <= 19.9;
    const tt = clamp(t, 15.6, 19.9);
    const L = -12 + 6.9 * (tt - 15.6);
    const rf = roadAt(sOf(17.3) + 22);
    const jump = 1.9 * Math.sin(Math.PI * clamp((L - 3.0) / 5.0, 0, 1));
    const x = rf.C[0] + rf.R[0] * L, z = rf.C[2] + rf.R[2] * L;
    const P = [x, terrainH(x, z) + jump, z];
    const F = nrm([rf.R[0], 0, rf.R[2]]);
    const Rt = nrm(crs(F, [0, 1, 0]));
    const w = 2 * Math.PI * 2.6 * tt;
    return {
      visible, P, F, Rt,
      legs: [0.5 * Math.sin(w), 0.5 * Math.sin(w + 0.5), 0.5 * Math.sin(w + Math.PI + 0.4), 0.5 * Math.sin(w + Math.PI)],
      bob: 0.05 * Math.abs(Math.sin(w)),
    };
  }

  // Oiseaux : décollent près de la voiture, puis tournent au-dessus de la vallée
  const BIRDS = (() => {
    const rand = rng(4242);
    const arr = [];
    for (let i = 0; i < 16; i++) {
      arr.push({
        a0: rand() * Math.PI * 2, w: 0.12 + rand() * 0.08, r0: 6 + rand() * 8, r1: 70 + rand() * 40,
        alt: 55 + rand() * 30, h0: rand() * 2, delay: rand() * 1.2,
      });
    }
    return arr;
  })();
  function birdState(i, t) {
    const b = BIRDS[i];
    const tt = t - 21.9 - b.delay;
    if (tt < 0) return null;
    const Pc = carState(21.5).P;
    const th = b.a0 + b.w * tt;
    const u = ss(0, 6, tt);
    const rad = mix(b.r0, b.r1, u);
    const y = mix(1.2 + b.h0, b.alt, u);
    const P = [Pc[0] + Math.cos(th) * rad, y, Pc[2] + Math.sin(th) * rad];
    const F = nrm([-Math.sin(th), 0.12 * (1 - u), Math.cos(th)]);
    const Rt = nrm(crs(F, [0, 1, 0]));
    const U = crs(Rt, F);
    const flap = [0, 1, 2, 1][Math.floor(tt * 7 + i * 1.3) % 4];
    return { P, F, Rt, U, flap };
  }

  // Débris projetés à l'impact : trajectoires balistiques précalculées (rebonds et frottements)
  const DEBRIS_DT = 1 / 240, DEBRIS_STEP = 1 / 30, DEBRIS_TMAX = 3.0;
  function makeDebris(rand, n) {
    const out = [];
    const c0 = carState(T_IMP);
    const N = Math.round(DEBRIS_TMAX / DEBRIS_STEP) + 1;
    const sub = Math.round(DEBRIS_STEP / DEBRIS_DT);
    for (let i = 0; i < n; i++) {
      let p = carPoint(c0, (rand() - 0.5) * 1.6, 0.4 + rand() * 0.9, (rand() - 0.5) * 3.6);
      let v = add(add(scl(c0.Rt, -(1.5 + rand() * 4)), scl(c0.F, (rand() - 0.5) * 6)), scl(c0.U, 2 + rand() * 4));
      const hh = 0.05 + rand() * 0.1;
      const track = new Float32Array(N * 3);
      for (let k = 0; k < N; k++) {
        track[k * 3] = p[0]; track[k * 3 + 1] = p[1]; track[k * 3 + 2] = p[2];
        for (let q = 0; q < sub; q++) {
          v = [v[0], v[1] - 6.86 * DEBRIS_DT, v[2]];
          p = add(p, scl(v, DEBRIS_DT));
          const gy = terrainH(p[0], p[2]) + hh;
          if (p[1] < gy) {
            p = [p[0], gy, p[2]];
            v = v[1] < -0.6 ? [v[0], -v[1] * 0.3, v[2]] : [v[0], 0, v[2]];
            const f = Math.exp(-5 * DEBRIS_DT);
            v = [v[0] * f, v[1], v[2] * f];
          }
        }
      }
      out.push({ track, w: [rand() * 14 - 7, rand() * 14 - 7, rand() * 14 - 7] });
    }
    return out;
  }
  function debrisState(d, t) {
    const tau = t - T_IMP;
    if (tau < 0) return null;
    const x = Math.min(tau / DEBRIS_STEP, DEBRIS_TMAX / DEBRIS_STEP - 0.001);
    const i = Math.floor(x), f = x - i, tr = d.track;
    const P = [0, 1, 2].map((a) => mix(tr[i * 3 + a], tr[(i + 1) * 3 + a], f));
    return { P, ang: scl(d.w, Math.min(tau, 1.5)) };
  }

  // Lumière et ciel selon l'heure : aube bleue -> lever de soleil -> matin
  function envAt(t) {
    const el = -0.07 + 0.5 * ss(4, 30, t);
    const az = 0.4, ce = Math.cos(el);
    const sunDir = [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
    const I = clamp((el + 0.015) * 7, 0, 1);
    const warm = clamp(el * 5 + 0.25, 0, 1);
    const sunCol = mix3([1.0, 0.50, 0.26], [1.0, 0.93, 0.82], warm).map((v) => v * 2.5 * I);
    const dayK = clamp((el + 0.05) / 0.25, 0, 1);
    const skyAmb = mix3([0.09, 0.11, 0.21], [0.40, 0.50, 0.64], dayK);
    const gndAmb = mix3([0.03, 0.03, 0.05], [0.10, 0.085, 0.065], dayK);
    const sunrise = clamp(1 - Math.abs(el - 0.03) / 0.14, 0, 1);
    let zen = mix3([0.02, 0.03, 0.08], [0.16, 0.36, 0.72], dayK);
    let hor = mix3([0.12, 0.12, 0.22], [0.70, 0.80, 0.92], dayK);
    hor = mix3(hor, [1.0, 0.52, 0.28], sunrise * 0.85);
    zen = mix3(zen, [0.10, 0.14, 0.30], sunrise * 0.5);
    const cloud = mix3(hor, [1.0, 0.86, 0.72], 0.35);
    return { sunDir, sunCol, I, skyAmb, gndAmb, zen, hor, cloud, fog: hor.map((v) => v * 0.92), el };
  }

  // Caméra : six plans, coupés francs entre eux
  function shakeAmt(t) {
    return 0.03 + 0.05 * ss(17.4, 19.4, t) + (t > T_IMP ? 0.55 * Math.exp(-(t - T_IMP) * 2.4) : 0);
  }
  function cameraAt(t, car) {
    let eye, tgt, fovDeg;
    if (t < 6) {
      const u = t / 6;
      eye = [rx(200) + 15, ry(200) + 28 - 3 * u, 205 - 3 * t];
      tgt = add(car.P, [0, 1.2, 0]);
      fovDeg = 34;
    } else if (t < 13) {
      eye = add(add(car.P, scl(car.F, -12)), add(scl(car.Rt, -3.2 + 0.4 * Math.sin(t * 0.9)), scl(car.U, 3.2)));
      tgt = add(add(car.P, scl(car.F, 8)), scl(car.U, 1.0));
      fovDeg = 40;
    } else if (t < 17.4) {
      const rf = roadAt(sOf(17.3) + 40);
      eye = add(add(rf.C, scl(rf.R, -10)), scl(rf.U, 2.6));
      eye[1] = Math.max(eye[1], terrainH(eye[0], eye[2]) + 1.8);
      const dp = deerState(clamp(t, 15.6, 19.9)).P;
      tgt = mix3(add(car.P, [0, 1.0, 0]), add(dp, [0, 0.8, 0]), 0.45);
      fovDeg = 40;
    } else if (t < 21.8) {
      const c19 = carState(T_IMP);
      eye = add(add(c19.P, scl(c19.F, -14)), add(scl(c19.Rt, -5.0), [0, 1.4, 0]));
      tgt = add(car.P, [0, 0.6, 0]);
      fovDeg = 36;
    } else if (t < 26) {
      const u = ss(21.8, 26, t), a = mix(-0.9, 1.25, u);
      eye = add(car.P, add(scl(car.Rt, 10.5 * Math.cos(a)), add(scl(car.F, 10.5 * Math.sin(a)), scl(car.U, 3.4))));
      tgt = add(car.P, scl(car.U, 0.9));
      fovDeg = 38;
    } else {
      const u = ss(26, 30, t);
      eye = add(car.P, mix3([-9, 4, -14], [-95, 135, -185], u));
      tgt = add(car.P, mix3([0, 0.9, 0], [45, 6, 130], u));
      fovDeg = 40;
    }
    if (t >= 13 && t < 26) {
      const sh = shakeAmt(t);
      const k = [sh * Math.sin(t * 41.3), sh * Math.sin(t * 37.1 + 1.7), sh * Math.sin(t * 29.7 + 0.3)];
      eye = add(eye, [k[0], k[1] * 0.7, k[2] * 0.5]);
      tgt = add(tgt, k);
    }
    const fwd = nrm(sub(tgt, eye));
    const right = nrm(crs(fwd, [0, 1, 0]));
    const up = crs(right, fwd);
    return { eye, tgt, fwd, right, up, fovDeg };
  }

  /* ============================================================
   * 8. Particules : fumée, poussière, étincelles, feu (définies à l'avance => déterministes)
   * ============================================================ */
  function buildParticles(rand) {
    const P = [];
    // Poussière sous les roues pendant le freinage
    for (let te = 16.5; te < 19.7; te += 1 / 14) {
      const c = carState(te);
      for (const sx of [-1, 1]) {
        P.push({
          k: 1, t0: te, life: 2.6 + rand() * 1.6, p0: carPoint(c, sx * 0.95, 0.3, -1.4),
          v: [(rand() - 0.5) * 0.6, 0.6 + rand() * 0.8, (rand() - 0.5) * 0.6], s0: 0.5, s1: 2.6,
          a: 0.42, c: [0.52, 0.46, 0.36], g: [0, 0, 0], drag: 0.9,
        });
      }
    }
    // Nuage de poussière à l'impact
    const ci = carState(T_IMP);
    for (let k = 0; k < 12; k++) {
      const te = T_IMP + rand() * 0.3;
      P.push({
        k: 1, t0: te, life: 3.5 + rand() * 2.5, p0: carPoint(ci, 0.9 + rand() * 0.8, 0.5, -1.2 + (rand() - 0.5) * 3),
        v: [(rand() - 0.2) * 2.5, 0.8 + rand() * 1.6, (rand() - 0.5) * 2.0], s0: 0.8, s1: 2.4,
        a: 0.16, c: [0.50, 0.44, 0.34], g: [0, 0, 0], drag: 0.7,
      });
    }
    // Fumée du moteur, qui monte après l'arrêt
    for (let te = 19.6; te < 29.5; te += 1 / 12) {
      const c = carState(21.3);
      P.push({
        k: 0, t0: te, life: 5 + rand() * 4, p0: carPoint(c, (rand() - 0.5) * 1.0, 1.25, 1.2),
        v: [0.5 + rand() * 0.3, 2.6 + rand() * 0.8, 0.3], s0: 0.6, s1: 4.0,
        a: 0.36, c: [0.20, 0.20, 0.21], g: [0, 0, 0], drag: 0.12,
      });
    }
    // Petit feu sous le capot (additif)
    for (let te = 19.5; te < 23.0; te += 1 / 25) {
      const c = carState(21.2);
      P.push({
        k: 3, t0: te, life: 0.35 + rand() * 0.6, p0: carPoint(c, (rand() - 0.5) * 0.8, 1.0 + rand() * 0.3, 1.5 + rand() * 0.6),
        v: [(rand() - 0.5) * 0.8, 1.2 + rand() * 1.2, (rand() - 0.5) * 0.8], s0: 0.55, s1: 0.15,
        a: 0.8, c: [2.6, 1.1, 0.32], g: [0, 0, 0], drag: 0.6,
      });
    }
    // Étincelles de la glissière (additives)
    for (let k = 0; k < 130; k++) {
      const te = T_IMP + rand() * 0.25;
      const c = carState(te);
      const p0 = carPoint(c, 0.95, 0.5, -1.9);
      const v = add(add(scl(c.Rt, -(1 + rand() * 4)), scl(c.U, 1 + rand() * 4)), scl(c.F, (rand() - 0.5) * 4));
      P.push({
        k: 2, t0: te, life: 0.25 + rand() * 0.55, p0, v, s0: 0.07, s1: 0.03,
        a: 1.0, c: [5.0, 2.6, 0.9], g: [0, -9.8, 0], drag: 0,
      });
    }
    return P;
  }

  function particlePos(p, tau) {
    const f = p.drag > 0 ? (1 - Math.exp(-p.drag * tau)) / p.drag : tau;
    return [
      p.p0[0] + p.v[0] * f + 0.5 * p.g[0] * tau * tau,
      p.p0[1] + p.v[1] * f + 0.5 * p.g[1] * tau * tau,
      p.p0[2] + p.v[2] * f + 0.5 * p.g[2] * tau * tau,
    ];
  }

  /* ============================================================
   * 9. Précalcul des objets (une fois)
   * ============================================================ */
  const RAND_WORLD = rng(20261216);
  const WORLD_MB = buildWorld(RAND_WORLD);
  const CAR_MB = buildCarMeshes();
  const DEER_MB = buildDeerMeshes();
  const BIRD_MB = buildBirdMeshes();
  const DEBRIS_MB = buildDebrisMeshes(rng(909));
  const DEBRIS = makeDebris(rng(31337), DEBRIS_MB.length);
  const PARTICLES = buildParticles(rng(777));

  /* ============================================================
   * 10. WebGL2 : shaders, tampons, géométrie envoyée au GPU
   * ============================================================ */
  let gl = null, canvas = null;
  let progLit, progDepth, progSky, progPart, progDown, progBlur, progComp;
  let vaoEmpty, vaoPart, vboPart;
  let sceneT, bloomT0, bloomT1, shadowFB, shadowTex;
  const parts = {};

  const GLSL_OBJ_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec3 aCol;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vW; out vec3 vN; out vec3 vC;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vN = mat3(uModel) * aNrm; vC = aCol;
  gl_Position = uViewProj * w;
}`;

  const GLSL_OBJ_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec3 vC;
uniform vec3 uColor; uniform float uEmis; uniform float uSpec; uniform float uShin;
uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform vec3 uAmbSky; uniform vec3 uAmbGnd; uniform vec3 uFogCol; uniform float uFogDen;
uniform mat4 uLightVP; uniform sampler2DShadow uShadow; uniform float uTexel;
out vec4 fragColor;
float shadowTerm(vec3 wp, vec3 n, float ndl) {
  vec3 p = wp + n * (0.10 + 0.30 * (1.0 - ndl));
  vec4 lp = uLightVP * vec4(p, 1.0);
  vec3 sc = lp.xyz * 0.5 + 0.5;
  if (sc.x <= 0.0 || sc.x >= 1.0 || sc.y <= 0.0 || sc.y >= 1.0 || sc.z >= 1.0) return 1.0;
  float bias = 0.0008 + 0.0022 * (1.0 - ndl);
  float s = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++)
      s += texture(uShadow, vec3(sc.xy + vec2(float(i), float(j)) * uTexel, sc.z - bias));
  return s / 9.0;
}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(uCam - vW);
  float ndl = dot(N, uSunDir);
  float ndlc = max(ndl, 0.0);
  float lit = (uSunCol.r + uSunCol.g + uSunCol.b > 0.0 && ndlc > 0.0) ? shadowTerm(vW, N, ndlc) : 0.0;
  vec3 amb = mix(uAmbGnd, uAmbSky, 0.5 + 0.5 * N.y);
  vec3 base = vC * uColor;
  vec3 Hh = normalize(uSunDir + V);
  float sp = pow(max(dot(N, Hh), 0.0), uShin) * uSpec * ndlc * lit;
  vec3 col = base * (amb + uSunCol * ndlc * lit) + uSunCol * sp * 0.5;
  col += base * uEmis;
  float d = length(uCam - vW);
  float f = 1.0 - exp(-pow(d * uFogDen, 2.0));
  col = mix(col, uFogCol, clamp(f, 0.0, 1.0));
  fragColor = vec4(col, 1.0);
}`;

  const GLSL_DEPTH_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uModel;
uniform mat4 uLightVP;
void main(){ gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
  const GLSL_DEPTH_FS = `#version 300 es
precision highp float;
void main(){}`;

  const GLSL_FS_VS = `#version 300 es
out vec2 vUV;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const GLSL_SKY_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 fragColor;
uniform vec3 uFwd; uniform vec3 uRt; uniform vec3 uUp; uniform float uTanHalf; uniform float uAsp;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uCloud;
uniform float uTime;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vn2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
void main(){
  vec3 d = normalize(uFwd + vUV.x * uTanHalf * uAsp * uRt + vUV.y * uTanHalf * uUp);
  float y = d.y;
  vec3 col = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.5));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (0.05 * pow(sd, 4.0) + 0.2 * pow(sd, 48.0) + 0.35 * pow(sd, 400.0));
  col += uSunCol * 60.0 * pow(sd, 4000.0);
  if (y > 0.015) {
    vec2 p = d.xz / (y + 0.10) * 1.4 + vec2(uTime * 0.012, 0.0);
    float c = smoothstep(0.52, 0.86, fbm2(p));
    col = mix(col, uCloud, c * 0.8 * smoothstep(0.015, 0.22, y));
  }
  if (y < 0.0) col = uHor * 0.9;
  fragColor = vec4(col, 1.0);
}`;

  const GLSL_PART_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aCol;
uniform mat4 uViewProj;
out vec2 vUV; out vec4 vCol;
void main(){ vUV = aUV; vCol = aCol; gl_Position = uViewProj * vec4(aPos, 1.0); }`;
  const GLSL_PART_FS = `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vCol; out vec4 fragColor;
uniform float uAdd;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main(){
  float r = length(vUV);
  if (r > 1.0) discard;
  float soft = 1.0 - r * r; soft *= soft;
  float n = vn2(vUV * 2.2 + vec2(3.1, 7.7));
  float a = soft * vCol.a * (uAdd > 0.5 ? 1.0 : (0.6 + 0.8 * n));
  if (uAdd > 0.5) fragColor = vec4(vCol.rgb * a, 1.0);
  else fragColor = vec4(vCol.rgb * a, a);
}`;

  const GLSL_DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uThr;
void main(){
  vec3 c = texture(uSrc, vUV + uTexel * vec2(-1.0, -1.0)).rgb + texture(uSrc, vUV + uTexel * vec2(1.0, -1.0)).rgb
         + texture(uSrc, vUV + uTexel * vec2(-1.0, 1.0)).rgb + texture(uSrc, vUV + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  o = vec4(max(c - vec3(uThr), vec3(0.0)), 1.0);
}`;
  const GLSL_BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uSrc; uniform vec2 uDir;
void main(){
  vec3 c = texture(uSrc, vUV).rgb * 0.2270270;
  c += texture(uSrc, vUV + uDir * 1.3846).rgb * 0.3162162;
  c += texture(uSrc, vUV - uDir * 1.3846).rgb * 0.3162162;
  c += texture(uSrc, vUV + uDir * 3.2308).rgb * 0.0702703;
  c += texture(uSrc, vUV - uDir * 3.2308).rgb * 0.0702703;
  o = vec4(c, 1.0);
}`;
  const GLSL_COMP_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uScene; uniform sampler2D uBloom;
uniform float uExp; uniform float uBloomK; uniform float uFade; uniform float uFadeIn; uniform float uFrame;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture(uScene, vUV).rgb + texture(uBloom, vUV).rgb * uBloomK;
  c *= uExp;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);   // ACES (approx.)
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  // Léger étalonnage : ombres un peu bleues, hautes lumières chaudes
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3(0.96, 1.0, 1.06), c * vec3(1.06, 1.0, 0.92), smoothstep(0.25, 0.9, lum));
  vec2 q = vUV - 0.5;
  c *= 1.0 - 0.9 * dot(q, q);
  float g = hash(gl_FragCoord.xy + uFrame * 13.7) - 0.5;
  c += g * 0.028;
  c = mix(c, vec3(1.0), uFade);
  c *= uFadeIn;
  o = vec4(c, 1.0);
}`;

  function program(vs, fs) {
    const p = gl.createProgram();
    const comp = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    gl.attachShader(p, comp(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, comp(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const cache = {};
    return { p, u: (n) => (cache[n] !== undefined ? cache[n] : (cache[n] = gl.getUniformLocation(p, n))) };
  }

  class GPUPart {
    constructor(mb) {
      this.vao = gl.createVertexArray();
      this.vbo = gl.createBuffer();
      this.ibo = gl.createBuffer();
      const n = mb.count;
      const data = new Float32Array(n * 9);
      for (let k = 0; k < n; k++) {
        data.set([mb.p[3 * k], mb.p[3 * k + 1], mb.p[3 * k + 2], mb.n[3 * k], mb.n[3 * k + 1], mb.n[3 * k + 2],
          mb.c[3 * k], mb.c[3 * k + 1], mb.c[3 * k + 2]], k * 9);
      }
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mb.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.count = mb.i.length;
    }
  }

  function colorTarget(w, h, withDepth) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (withDepth) {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { tex, fb };
  }

  function initGL() {
    canvas = document.getElementById('c');
    canvas.width = W; canvas.height = H;
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 indisponible');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float indisponible');

    progLit = program(GLSL_OBJ_VS, GLSL_OBJ_FS);
    progDepth = program(GLSL_DEPTH_VS, GLSL_DEPTH_FS);
    progSky = program(GLSL_FS_VS, GLSL_SKY_FS);
    progPart = program(GLSL_PART_VS, GLSL_PART_FS);
    progDown = program(GLSL_FS_VS, GLSL_DOWN_FS);
    progBlur = program(GLSL_FS_VS, GLSL_BLUR_FS);
    progComp = program(GLSL_FS_VS, GLSL_COMP_FS);

    vaoEmpty = gl.createVertexArray();
    vaoPart = gl.createVertexArray();
    vboPart = gl.createBuffer();
    gl.bindVertexArray(vaoPart);
    gl.bindBuffer(gl.ARRAY_BUFFER, vboPart);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
    gl.bindVertexArray(null);

    // Tampon d'ombre (profondeur seule)
    shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_RES, SHADOW_RES, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    shadowFB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO ombre incomplet');

    // Cible HDR de la scène et cibles du bloom (1/4 de résolution)
    const scene = colorTarget(W, H, true);
    sceneT = scene;
    bloomT0 = colorTarget(BW, BH, false);
    bloomT1 = colorTarget(BW, BH, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Géométrie GPU
    parts.world = new GPUPart(WORLD_MB);
    parts.body = new GPUPart(CAR_MB.body);
    parts.cabin = new GPUPart(CAR_MB.cabin);
    parts.roof = new GPUPart(CAR_MB.roof);
    parts.tyre = new GPUPart(CAR_MB.tyre);
    parts.rim = new GPUPart(CAR_MB.rim);
    parts.head = new GPUPart(CAR_MB.head);
    parts.tail = new GPUPart(CAR_MB.tail);
    parts.trim = new GPUPart(CAR_MB.trim);
    parts.dBody = new GPUPart(DEER_MB.body);
    parts.dRump = new GPUPart(DEER_MB.rump);
    parts.dNeck = new GPUPart(DEER_MB.neck);
    parts.dHead = new GPUPart(DEER_MB.head);
    parts.dEars = new GPUPart(DEER_MB.ears);
    parts.dTail = new GPUPart(DEER_MB.tail);
    parts.dLeg = new GPUPart(DEER_MB.leg);
    parts.birds = BIRD_MB.map((m) => new GPUPart(m));
    parts.debris = DEBRIS_MB.map((m) => new GPUPart(m));
    gl.clearColor(0, 0, 0, 1);
  }

  /* ============================================================
   * 11. Rendu d'une image
   * ============================================================ */
  const IDENT = M4.I();
  const ITEMS = [];
  function item(part, m, c, e, s, sh, cast) {
    ITEMS.push({ part, m, c, e, s, sh, cast });
  }

  function drawFullscreen() {
    gl.bindVertexArray(vaoEmpty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function submitItems(pass, lightVP, litState) {
    if (pass === 'shadow') {
      gl.useProgram(progDepth.p);
      gl.uniformMatrix4fv(progDepth.u('uLightVP'), false, lightVP);
      for (const it of ITEMS) {
        if (!it.cast) continue;
        gl.uniformMatrix4fv(progDepth.u('uModel'), false, it.m);
        gl.bindVertexArray(it.part.vao);
        gl.drawElements(gl.TRIANGLES, it.part.count, gl.UNSIGNED_INT, 0);
      }
      return;
    }
    gl.useProgram(progLit.p);
    const L = progLit.u;
    gl.uniformMatrix4fv(L('uViewProj'), false, litState.viewProj);
    gl.uniform3fv(L('uCam'), litState.cam);
    gl.uniform3fv(L('uSunDir'), litState.sunDir);
    gl.uniform3fv(L('uSunCol'), litState.sunCol);
    gl.uniform3fv(L('uAmbSky'), litState.skyAmb);
    gl.uniform3fv(L('uAmbGnd'), litState.gndAmb);
    gl.uniform3fv(L('uFogCol'), litState.fog);
    gl.uniform1f(L('uFogDen'), litState.fogDen);
    gl.uniformMatrix4fv(L('uLightVP'), false, lightVP);
    gl.uniform1f(L('uTexel'), 1 / SHADOW_RES);
    gl.uniform1i(L('uShadow'), 1);
    for (const it of ITEMS) {
      gl.uniformMatrix4fv(L('uModel'), false, it.m);
      gl.uniform3fv(L('uColor'), it.c);
      gl.uniform1f(L('uEmis'), it.e);
      gl.uniform1f(L('uSpec'), it.s);
      gl.uniform1f(L('uShin'), it.sh);
      gl.bindVertexArray(it.part.vao);
      gl.drawElements(gl.TRIANGLES, it.part.count, gl.UNSIGNED_INT, 0);
    }
  }

  // Quads orientés vers la caméra : kind 'alpha' (fumée, poussière) ou 'add' (étincelles, feu, halos)
  function buildSprites(t, cam, env) {
    const alphaV = [], addV = [];
    const quad = (out, c, rgb, a, size) => {
      const r = scl(cam.right, size), u = scl(cam.up, size);
      const corners = [
        [sub(sub(c, r), u), -1, -1], [sub(add(c, r), u), 1, -1],
        [add(add(c, r), u), 1, 1], [add(sub(c, r), u), -1, 1],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [p, uu, vv] = corners[k];
        out.push(p[0], p[1], p[2], uu, vv, rgb[0], rgb[1], rgb[2], a);
      }
    };
    const lum = clamp(env.I * 0.9 + 0.35, 0.3, 1.25);
    for (const p of PARTICLES) {
      const tau = t - p.t0;
      if (tau < 0 || tau > p.life) continue;
      const u = tau / p.life;
      const pos = particlePos(p, tau);
      const size = mix(p.s0, p.s1, Math.sqrt(u));
      if (p.k === 0 || p.k === 1) {
        const a = p.a * ss(0, 0.12, u) * (1 - ss(0.45, 1, u));
        quad(alphaV, pos, scl(p.c, lum), a, size);
      } else {
        const a = (p.k === 2 ? 1 : (1 - u)) * (p.k === 3 ? 0.9 : 1);
        quad(addV, pos, p.c, a, size);
      }
    }
    // Halos des phares et des feux arrière
    const head = carState(t);
    const headOn = (1 - ss(26.4, 27.2, t)) * (t > 21.5 && t < 26.2 ? 0.75 + 0.25 * Math.sin(t * 37) * Math.sin(t * 11.3) : 1);
    const toCam = nrm(sub(cam.eye, head.P));
    const front = ss(-0.2, 0.5, dot(toCam, head.F));   // halos des phares visibles de face seulement
    if (headOn > 0.01 && front > 0.001) {
      for (const sx of [-1, 1]) quad(addV, carPoint(head, sx * 0.62, 0.86, 2.4), [1.0, 0.9, 0.7], 0.4 * headOn * front, 0.8);
    }
    const rear = 1 - front;
    const brakeK = Math.max(head.braking, t > 21 && t < 26.5 ? 0.6 : 0);
    if (brakeK > 0.01 && rear > 0.001) {
      for (const sx of [-1, 1]) quad(addV, carPoint(head, sx * 0.66, 0.9, -2.3), [1.0, 0.08, 0.03], 0.7 * brakeK * rear, 1.0);
    }
    // Oiseaux : aucun halo
    return { alpha: alphaV, add: addV };
  }

  function uploadSprites(arr) {
    const f = new Float32Array(arr);
    gl.bindBuffer(gl.ARRAY_BUFFER, vboPart);
    gl.bufferData(gl.ARRAY_BUFFER, f, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(vaoPart);
    return f.length / 9;
  }

  function drawFrame(t) {
    const car = carState(t);
    const deer = deerState(t);
    const env = envAt(t);
    const cam = cameraAt(t, car);
    const focus = add(car.P, scl(car.F, 6));
    const eyeL = add(focus, scl(env.sunDir, 220));
    const lightVP = M4.mul(M4.ortho(-SHADOW_HALF, SHADOW_HALF, -SHADOW_HALF, SHADOW_HALF, 20, 480), M4.look(eyeL, focus, [0, 1, 0]));
    const viewProj = M4.mul(M4.persp(cam.fovDeg * DEG, W / H, 0.3, 2500), M4.look(cam.eye, cam.tgt, [0, 1, 0]));

    // Liste des objets de la scène
    ITEMS.length = 0;
    item(parts.world, IDENT, [1, 1, 1], 0, 0, 1, true);
    const M = M4.frame(car.P, car.Rt, car.U, car.F);
    const cm = (x) => M4.mul(M, x);
    const wheelM = (wx, wz, steer, spin) => cm(M4.mul(M4.T(wx, 0.36, wz), M4.mul(M4.RY(steer), M4.RX(spin))));
    item(parts.body, M, [1, 1, 1], 0, 0.9, 60, true);
    item(parts.cabin, M, [1, 1, 1], 0, 1.4, 90, true);
    item(parts.roof, M, [1, 1, 1], 0, 0.9, 60, true);
    item(parts.trim, M, [1, 1, 1], 0, 0.3, 20, true);
    const headOn = (1 - ss(26.4, 27.2, t)) * (t > 21.5 && t < 26.2 ? 0.75 + 0.25 * Math.sin(t * 37) * Math.sin(t * 11.3) : 1);
    item(parts.head, M, [1, 1, 1], 3.0 * headOn, 0.2, 10, false);
    item(parts.tail, M, [1, 1, 1], 0.25 + 1.2 * car.braking, 0.2, 10, false);
    for (const [wx, wz, steer] of [[-0.9, 1.36, car.steer], [0.9, 1.36, car.steer], [-0.9, -1.36, 0], [0.9, -1.36, 0]]) {
      const wm = wheelM(wx, wz, steer, car.spin * (wx > 0 ? 1 : -1));
      item(parts.tyre, wm, [1, 1, 1], 0, 0.1, 8, true);
      item(parts.rim, wm, [1, 1, 1], 0, 0.9, 80, true);
    }

    // Cerf
    if (deer.visible) {
      const D = M4.frame(deer.P, deer.Rt, [0, 1, 0], deer.F);
      const dm = (x) => M4.mul(M4.mul(M4.T(0, deer.bob, 0), D), x);
      item(parts.dBody, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      item(parts.dRump, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      item(parts.dNeck, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      item(parts.dHead, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      item(parts.dEars, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      item(parts.dTail, dm(IDENT), [1, 1, 1], 0, 0.15, 8, true);
      const legs = [[-0.17, 0.82, 0.45], [0.17, 0.82, 0.45], [-0.16, 0.82, -0.42], [0.16, 0.82, -0.42]];
      legs.forEach(([lx, ly, lz], i) => {
        item(parts.dLeg, dm(M4.mul(M4.T(lx, ly, lz), M4.RX(deer.legs[i]))), [1, 1, 1], 0, 0.1, 8, true);
      });
    }

    // Débris
    DEBRIS.forEach((d, i) => {
      const ds = debrisState(d, t);
      if (!ds) return;
      const mm = M4.mul(M4.T(ds.P[0], ds.P[1], ds.P[2]), M4.mul(M4.RX(ds.ang[0]), M4.mul(M4.RY(ds.ang[1]), M4.RZ(ds.ang[2]))));
      item(parts.debris[i], mm, [1, 1, 1], 0, 0.7, 40, true);
    });

    // Oiseaux (ne projettent pas d'ombre) ; le maillage d'aile dépend de l'état de battement
    for (let i = 0; i < BIRDS.length; i++) {
      const b = birdState(i, t);
      if (!b) continue;
      item(parts.birds[b.flap], M4.frame(b.P, b.Rt, b.U, b.F), [1, 1, 1], 0, 0, 1, false);
    }

    // ---- Passe d'ombre ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
    gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2.0, 3.0);
    submitItems('shadow', lightVP, null);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // ---- Passe principale (HDR) ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Ciel
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(progSky.p);
    const Sk = progSky.u;
    gl.uniform3fv(Sk('uFwd'), cam.fwd);
    gl.uniform3fv(Sk('uRt'), cam.right);
    gl.uniform3fv(Sk('uUp'), cam.up);
    gl.uniform1f(Sk('uTanHalf'), Math.tan(cam.fovDeg * DEG / 2));
    gl.uniform1f(Sk('uAsp'), W / H);
    gl.uniform3fv(Sk('uSunDir'), env.sunDir);
    gl.uniform3fv(Sk('uSunCol'), env.sunCol);
    gl.uniform3fv(Sk('uZen'), env.zen);
    gl.uniform3fv(Sk('uHor'), env.hor);
    gl.uniform3fv(Sk('uCloud'), env.cloud);
    gl.uniform1f(Sk('uTime'), t);
    drawFullscreen();

    // Monde et acteurs
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.activeTexture(gl.TEXTURE0);
    submitItems('main', lightVP, {
      viewProj, cam: cam.eye, sunDir: env.sunDir, sunCol: env.sunCol,
      skyAmb: env.skyAmb, gndAmb: env.gndAmb, fog: env.fog, fogDen: 0.0017,
    });

    // Particules : fumée (alpha), puis étincelles et feu (additif)
    const sp = buildSprites(t, cam, env);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.useProgram(progPart.p);
    gl.uniformMatrix4fv(progPart.u('uViewProj'), false, viewProj);
    gl.uniform1f(progPart.u('uAdd'), 0.0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const na = uploadSprites(sp.alpha);
    if (na) gl.drawArrays(gl.TRIANGLES, 0, na);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(progPart.u('uAdd'), 1.0);
    const nb = uploadSprites(sp.add);
    if (nb) gl.drawArrays(gl.TRIANGLES, 0, nb);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // ---- Bloom ----
    gl.bindVertexArray(vaoEmpty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomT0.fb);
    gl.viewport(0, 0, BW, BH);
    gl.useProgram(progDown.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneT.tex);
    gl.uniform1i(progDown.u('uSrc'), 0);
    gl.uniform2f(progDown.u('uTexel'), 1 / W, 1 / H);
    gl.uniform1f(progDown.u('uThr'), 0.95);
    drawFullscreen();
    gl.useProgram(progBlur.p);
    gl.uniform1i(progBlur.u('uSrc'), 0);
    const passes = [[bloomT0, bloomT1, 1.5 / BW, 0], [bloomT1, bloomT0, 0, 1.5 / BH], [bloomT0, bloomT1, 3.6 / BW, 0], [bloomT1, bloomT0, 0, 3.6 / BH]];
    for (const [src, dst, dx, dy] of passes) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(progBlur.u('uDir'), dx, dy);
      drawFullscreen();
    }

    // ---- Composition finale vers le canvas ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(progComp.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneT.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomT0.tex);
    gl.uniform1i(progComp.u('uScene'), 0);
    gl.uniform1i(progComp.u('uBloom'), 1);
    gl.uniform1f(progComp.u('uExp'), 1.0);
    gl.uniform1f(progComp.u('uBloomK'), 0.55);
    gl.uniform1f(progComp.u('uFade'), ss(28.4, 30.0, t));
    gl.uniform1f(progComp.u('uFadeIn'), ss(0, 0.9, t));
    gl.uniform1f(progComp.u('uFrame'), Math.round(t * FPS));
    drawFullscreen();
    gl.activeTexture(gl.TEXTURE0);
  }

  /* ============================================================
   * 12. Points d'entrée
   * ============================================================ */
  window.debugAt = function (t) {
    const c = carState(t), d = deerState(t), k = cameraAt(t, c);
    return { car: c.P, deer: d.P, deerVisible: d.visible, eye: k.eye, tgt: k.tgt, items: null };
  };
  window.renderFrame = function (n) {
    drawFrame(n / FPS);
    return n;
  };
  window.FRAMES = FRAMES;
  window.DURATION = DURATION;

  try {
    initGL();
    window.READY = true;
  } catch (e) {
    window.READY = false;
    window.INIT_ERROR = String(e && e.stack || e);
    console.error(window.INIT_ERROR);
    return;
  }

  const params = new URLSearchParams(location.search);
  if (params.has('t')) {
    drawFrame(parseFloat(params.get('t')));
  } else if (!params.has('capture')) {
    const t0 = performance.now();
    const loop = () => {
      const t = ((performance.now() - t0) / 1000) % DURATION;
      drawFrame(t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
})();
