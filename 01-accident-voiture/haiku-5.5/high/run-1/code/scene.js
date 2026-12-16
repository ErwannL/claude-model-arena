'use strict';
// =====================================================================
//  DERNIER VIRAGE : cinématique 3D de 30 s, WebGL2, sans aucun actif externe.
//  Terrain, route, arbres, voiture, débris, fumée, étincelles, caméra et
//  lumière sont tous calculés ici. Chaque image est une fonction pure du
//  temps t = i / FPS : renderFrame(i) peut être appelée dans n'importe quel ordre.
// =====================================================================

const W = 1920, H = 1080, FPS = 30, DURATION = 30;

// ---- Récit ----------------------------------------------------------
const X0 = -60;                 // position de départ de la voiture (m)
const V = 24;                   // vitesse de croisière (m/s, ~86 km/h)
const T_SKID = 11.0;            // la voiture perd son adhérence
const T_HIT = 12.4;             // contact avec la glissière
const X_HIT = X0 + V * T_HIT;   // x du point d'impact
const W_HIT = 4.48;             // décalage latéral de la voiture au contact
const RAIL_W = 5.4;             // position de la glissière (décalage latéral)
const SKID_YAW = 0.22;          // lacet pris pendant le dérapage (rad)
const LAT_V = 2 * W_HIT / (T_HIT - T_SKID); // vitesse latérale au contact
const LAT_OUT = 8.0;                         // vitesse latérale après le choc (vers le ravin)
const G = 9.81;
const SIM_DT = 1 / 240, SIM_N = Math.round(22 / SIM_DT);
const CAR_M = 1200, CAR_I = 1500, CAR_E = 0.22;
const IDENT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// ---- Vecteurs ---------------------------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = (u) => smooth(0, 1, u);
const lerpN = (a, b, t) => a + (b - a) * t;

// ---- Quaternions [x,y,z,w] -------------------------------------------
function qmul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
function qaa(ax, ang) { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; }
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
function qint(q, w, dt) {
  const wl = len(w); if (wl < 1e-9) return q;
  return qnorm(qmul(qaa(mul(w, 1 / wl), wl * dt), q));
}
// Colonnes de la matrice de rotation : axes locaux x, y, z exprimés dans le monde.
function qcols(q) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    [1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy)],
    [2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx)],
    [2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy)],
  ];
}
function qnlerp(a, b, t) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  return qnorm([0, 1, 2, 3].map((i) => a[i] + (s * b[i] - a[i]) * t));
}

// ---- Aléatoire et bruit déterministes ----------------------------------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y, s) { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s) {
  let f = 0, a = 0.5;
  for (let i = 0; i < 5; i++) { f += a * vnoise(x, y, s + i * 1.7); x *= 2.03; y *= 2.03; a *= 0.5; }
  return f;
}

// ---- Géographie : route en corniche au-dessus d'un ravin ----------------
const roadZ  = (x) => 10 * Math.sin(x * 0.009) + 4 * Math.sin(x * 0.023 + 0.7);
const roadZd = (x) => 0.09 * Math.cos(x * 0.009) + 0.092 * Math.cos(x * 0.023 + 0.7);
const roadY  = (x) => 42 + 4 * Math.sin(x * 0.005 + 1.0);

function groundH(x, z) {
  const w = z - roadZ(x), ry = roadY(x);
  const rough = (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 4.0;
  if (w < -6) {                       // flanc de montagne, côté route
    const k = smooth(0, 30, -w - 6);
    return ry + 0.33 * Math.pow(-w - 6, 1.22) + (fbm(x * 0.008, z * 0.008, 9) - 0.5) * 30 * k + rough * k;
  }
  if (w <= 6) return ry;              // chaussée et bas-côtés, plats
  const cliff = ry - 0.95 * (w - 6);  // falaise côté ravin
  const floor = 2.5 + 4 * fbm(x * 0.006, z * 0.006, 11) + 0.3 * Math.pow(Math.max(0, w - 170), 1.2);
  return Math.max(cliff, floor) + rough * smooth(6, 20, w) * 0.7;
}
function groundN(x, z) {
  const e = 0.5;
  const dx = (groundH(x + e, z) - groundH(x - e, z)) / (2 * e);
  const dz = (groundH(x, z + e) - groundH(x, z - e)) / (2 * e);
  return nrm([-dx, 1, -dz]);
}
function roadLat(x) { const k = roadZd(x); return nrm([-k, 0, 1]); }

// ---- Constructeur de maillages (vertices : pos3, normal3, couleur rgb + spéculaire) ----
class Mesh {
  constructor() { this.d = []; }
  v(p, n, c) { const d = this.d; d.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3] || 0); }
  tri(a, b, c, n, col) { this.v(a, n, col); this.v(b, n, col); this.v(c, n, col); }
  quad(a, b, c, d, ctr, col) {
    let n = nrm(cross(sub(b, a), sub(d, a)));
    const m = mul(add(add(a, b), add(c, d)), 0.25);
    if (dot(n, sub(m, ctr)) < 0) n = mul(n, -1);
    this.tri(a, b, c, n, col); this.tri(a, c, d, n, col);
  }
  box(c, cols, he, col) {
    const [ax, ay, az] = cols;
    const P = (sx, sy, sz) => add(c, add(add(mul(ax, sx * he[0]), mul(ay, sy * he[1])), mul(az, sz * he[2])));
    const F = [
      [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]],
      [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
      [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]],
      [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
      [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
      [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]],
    ];
    for (const f of F) { const q = f.map((s) => P(s[0], s[1], s[2])); this.quad(q[0], q[1], q[2], q[3], c, col); }
  }
  cyl(c, cols, r, hw, seg, col) {
    const [ax, ay, az] = cols;
    const ring = (i, s) => {
      const a = 2 * Math.PI * i / seg;
      const d = add(mul(ax, Math.cos(a)), mul(ay, Math.sin(a)));
      return { d, p: add(add(c, mul(d, r)), mul(az, s * hw)) };
    };
    const top = add(c, mul(az, hw)), bot = add(c, mul(az, -hw));
    const nb = mul(az, -1);
    for (let i = 0; i < seg; i++) {
      const a0 = ring(i, -1), a1 = ring(i + 1, -1), b0 = ring(i, 1), b1 = ring(i + 1, 1);
      this.v(a0.p, a0.d, col); this.v(a1.p, a1.d, col); this.v(b1.p, a1.d, col);
      this.v(a0.p, a0.d, col); this.v(b1.p, a1.d, col); this.v(b0.p, a0.d, col);
      this.v(top, az, col); this.v(b0.p, az, col); this.v(b1.p, az, col);
      this.v(bot, nb, col); this.v(a1.p, nb, col); this.v(a0.p, nb, col);
    }
  }
  cone(base, r, h, seg, col) {
    const apex = [base[0], base[1] + h, base[2]];
    const ring = (i) => {
      const a = 2 * Math.PI * i / seg, ca = Math.cos(a), sa = Math.sin(a);
      return { p: [base[0] + r * ca, base[1], base[2] + r * sa], n: nrm([ca * h, r, sa * h]) };
    };
    for (let i = 0; i < seg; i++) {
      const A = ring(i), B = ring(i + 1);
      this.v(A.p, A.n, col); this.v(B.p, B.n, col); this.v(apex, nrm(add(A.n, B.n)), col);
      this.v(base, [0, -1, 0], col); this.v(B.p, [0, -1, 0], col); this.v(A.p, [0, -1, 0], col);
    }
  }
  array() { return new Float32Array(this.d); }
}
function stripQuads(m, A, B, col) {
  const up = [0, 1, 0];
  for (let i = 0; i < A.length - 1; i++) {
    m.tri(A[i], B[i], B[i + 1], up, col);
    m.tri(A[i], B[i + 1], A[i + 1], up, col);
  }
}

// ---- Couleurs -----------------------------------------------------------
const m3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function terrainColor(p, n) {
  const x = p[0], h = p[1], z = p[2];
  const w = z - roadZ(x), slope = 1 - n[1];
  const v = fbm(x * 0.02, z * 0.02, 31);
  let c = m3([0.19, 0.34, 0.13], [0.43, 0.39, 0.2], smooth(0.42, 0.7, v));
  c = m3(c, [0.34, 0.32, 0.3], smooth(0.3, 0.5, slope));
  c = m3(c, [0.40, 0.34, 0.25], 1 - smooth(7, 16, Math.abs(w)));
  if (w < -6) c = m3(c, [0.3, 0.34, 0.36], smooth(70, 130, h));
  if (h > 170) c = m3(c, [0.88, 0.9, 0.93], smooth(170, 210, h));
  return [c[0], c[1], c[2], 0];
}

// ---- Maillages statiques -------------------------------------------------
function buildTerrain() {
  const m = new Mesh();
  const x0 = -240, x1 = 1120, z0 = -340, z1 = 340, s = 4;
  const nx = Math.round((x1 - x0) / s) + 1, nz = Math.round((z1 - z0) / s) + 1;
  const Hh = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) Hh[j * nx + i] = groundH(x0 + i * s, z0 + j * s);
  const P = (i, j) => [x0 + i * s, Hh[j * nx + i], z0 + j * s];
  const N = (i, j) => {
    const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, nx - 1), j0 = Math.max(j - 1, 0), j1 = Math.min(j + 1, nz - 1);
    const dx = (Hh[j * nx + i1] - Hh[j * nx + i0]) / ((i1 - i0) * s);
    const dz = (Hh[j1 * nx + i] - Hh[j0 * nx + i]) / ((j1 - j0) * s);
    return nrm([-dx, 1, -dz]);
  };
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const pa = P(i, j), pb = P(i + 1, j), pc = P(i + 1, j + 1), pd = P(i, j + 1);
      const na = N(i, j), nb = N(i + 1, j), nc = N(i + 1, j + 1), nd = N(i, j + 1);
      const ca = terrainColor(pa, na), cb = terrainColor(pb, nb), cc = terrainColor(pc, nc), cd = terrainColor(pd, nd);
      m.v(pa, na, ca); m.v(pb, nb, cb); m.v(pc, nc, cc);
      m.v(pa, na, ca); m.v(pc, nc, cc); m.v(pd, nd, cd);
    }
  }
  return m;
}

function roadStrip(m, xa, xb, step, l0, l1, col, yOff) {
  const A = [], B = [];
  for (let x = xa; x <= xb + 1e-6; x += step) {
    const c = [x, roadY(x) + yOff, roadZ(x)];
    const lat = roadLat(x);
    A.push(add(c, mul(lat, l0))); B.push(add(c, mul(lat, l1)));
  }
  stripQuads(m, A, B, col);
}

function buildRoad() {
  const m = new Mesh();
  const xa = -240, xb = 1120;
  roadStrip(m, xa, xb, 2, -3.6, 3.6, [0.085, 0.085, 0.09, 0], 0.05);
  roadStrip(m, xa, xb, 2, 3.22, 3.42, [0.86, 0.86, 0.8, 0], 0.07);
  roadStrip(m, xa, xb, 2, -3.42, -3.22, [0.86, 0.86, 0.8, 0], 0.07);
  for (let x = xa; x < xb; x += 9) roadStrip(m, x, x + 4.5, 0.5, -0.12, 0.12, [0.82, 0.82, 0.78, 0], 0.07);
  return m;
}

// Traces de pneus : construites image par image, jusqu'au point atteint par la voiture.
function buildSkid(t) {
  const m = new Mesh();
  const tEnd = Math.min(t, T_HIT);
  if (tEnd <= T_SKID) return m.array();
  const pts = [];
  for (let s = T_SKID; s <= tEnd + 1e-6; s += 0.02) pts.push(carAt(s));
  for (const side of [-0.9, 0.9]) {
    const A = [], B = [];
    for (const q of pts) {
      const base = add(q.p, add(mul(q.cols[0], -1.35), mul(q.cols[2], side)));
      A.push(add(add(base, mul(q.cols[2], -0.11)), [0, 0.07, 0]));
      B.push(add(add(base, mul(q.cols[2], 0.11)), [0, 0.07, 0]));
    }
    stripQuads(m, A, B, [0.03, 0.03, 0.03, 0]);
  }
  return m.array();
}

// Glissières : découpées en tronçons de 24 m, retirées une fois percées.
function buildRails() {
  const chunks = [];
  for (let xs = -240; xs < 1120; xs += 24) {
    const m = new Mesh();
    const pts = [];
    for (let x = xs; x <= xs + 24 + 1e-6; x += 4) pts.push([x, roadY(x), roadZ(x) + RAIL_W]);
    for (const p of pts) m.box([p[0], p[1] + 0.42, p[2]], IDENT, [0.07, 0.42, 0.07], [0.3, 0.31, 0.34, 0.2]);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const mid = mul(add(a, b), 0.5);
      const T = nrm(sub(b, a));
      const Lt = nrm(cross(T, [0, 1, 0]));
      const half = len(sub(b, a)) / 2;
      m.box([mid[0], mid[1] + 0.6, mid[2]], [T, [0, 1, 0], Lt], [half, 0.09, 0.025], [0.72, 0.74, 0.77, 0.6]);
    }
    chunks.push({ x0: xs, x1: xs + 24, m });
  }
  return chunks;
}

function addTree(m, b, s, R) {
  const H = (10 + R() * 6) * s, r = (2.4 + R() * 1.1) * s;
  const g1 = [0.09 + R() * 0.05, 0.22 + R() * 0.09, 0.11 + R() * 0.04, 0];
  const g2 = [g1[0] * 1.15, g1[1] * 1.12, g1[2] * 1.1, 0];
  m.box(add(b, [0, 0.9 * s, 0]), IDENT, [0.22 * s, 0.9 * s, 0.22 * s], [0.26, 0.17, 0.1, 0]);
  m.cone(add(b, [0, 1.4 * s, 0]), r, H * 0.62, 7, g1);
  m.cone(add(b, [0, H * 0.42, 0]), r * 0.66, H * 0.62, 7, g2);
}
function buildTrees() {
  const m = new Mesh(), R = rng(7);
  let n = 0;
  for (let k = 0; k < 14000 && n < 2600; k++) {
    const x = -230 + R() * 1340;
    const up = R() < 0.6;
    const w = up ? -9 - Math.pow(R(), 0.8) * 150 : 50 + R() * 150;
    const z = roadZ(x) + w;
    const h = groundH(x, z);
    if (up && h > 115) continue;
    if (!up && h > 14) continue;
    if (groundN(x, z)[1] < 0.8) continue;
    addTree(m, [x, h, z], 0.65 + R() * 0.8, R);
    n++;
  }
  return m;
}

// ---- Voiture (géométrie reconstruite chaque image à partir de sa pose) ----
function carParts(m, P, C, spin) {
  const dirW = (d) => add(add(mul(C[0], d[0]), mul(C[1], d[1])), mul(C[2], d[2]));
  const pos = (l) => add(P, dirW(l));
  const colsOf = (Rl) => [dirW(Rl[0]), dirW(Rl[1]), dirW(Rl[2])];
  const RED = [0.72, 0.05, 0.04, 0.9], GLASS = [0.03, 0.04, 0.06, 1.0];
  const BLK = [0.03, 0.03, 0.035, 0.25], DARK = [0.1, 0.1, 0.11, 0.2];
  // caisse
  m.box(pos([0, 0.72, 0]), colsOf(IDENT), [2.15, 0.27, 0.93], RED);
  // habitacle
  const B = [[-1.25, 0.99, -0.82], [0.85, 0.99, -0.82], [0.85, 0.99, 0.82], [-1.25, 0.99, 0.82]].map(pos);
  const T = [[-0.6, 1.46, -0.7], [0.35, 1.46, -0.7], [0.35, 1.46, 0.7], [-0.6, 1.46, 0.7]].map(pos);
  const ctr = mul(B.concat(T).reduce((s, p) => add(s, p), [0, 0, 0]), 1 / 8);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(B[i], B[j], T[j], T[i], ctr, GLASS); }
  m.quad(T[0], T[1], T[2], T[3], ctr, RED);
  // pare-chocs et feux
  m.box(pos([2.2, 0.42, 0]), colsOf(IDENT), [0.07, 0.1, 0.9], DARK);
  m.box(pos([-2.2, 0.42, 0]), colsOf(IDENT), [0.07, 0.1, 0.9], DARK);
  for (const z of [-0.62, 0.62]) {
    m.box(pos([2.17, 0.8, z]), colsOf(IDENT), [0.05, 0.08, 0.2], [2.4, 2.2, 1.8, 0.6]);
    m.box(pos([-2.18, 0.85, z]), colsOf(IDENT), [0.05, 0.07, 0.18], [1.4, 0.08, 0.04, 0.2]);
  }
  // roues
  const c = Math.cos(spin), s = Math.sin(spin);
  const Rw = [[c, s, 0], [-s, c, 0], [0, 0, 1]];
  for (const [wx, wz] of [[1.35, 0.93], [1.35, -0.93], [-1.35, 0.93], [-1.35, -0.93]]) {
    m.cyl(pos([wx, 0.36, wz]), colsOf(Rw), 0.36, 0.19, 14, BLK);
    m.cyl(pos([wx, 0.36, wz]), colsOf(Rw), 0.2, 0.2, 10, [0.55, 0.55, 0.58, 0.6]);
  }
}

// ---- Simulation de l'accident (physique simple, pas fixe, déterministe) ----
function simulateWreck() {
  const up = [0, 1, 0];
  const phi = Math.atan(roadZd(X_HIT)) + SKID_YAW;
  const fwd = [Math.cos(phi), 0, Math.sin(phi)];
  const lat = [-Math.sin(phi), 0, Math.cos(phi)];
  let p = [X_HIT, roadY(X_HIT), roadZ(X_HIT) + W_HIT];
  let v = add(add(mul(fwd, V * 0.85), mul(lat, LAT_OUT)), mul(up, 3.2));
  let q = qaa(up, -phi);
  let w = add(add(mul(fwd, -3.2), mul(lat, 1.6)), mul(up, -1.5));
  const LB = [];
  for (const sx of [-2.2, 2.2]) for (const sy of [0, 1.46]) for (const sz of [-0.93, 0.93]) LB.push([sx, sy, sz]);
  const P = new Float32Array(SIM_N * 3), Q = new Float32Array(SIM_N * 4);
  let landT = Infinity;
  for (let k = 0; k < SIM_N; k++) {
    P.set(p, k * 3); Q.set(q, k * 4);
    v = add(v, [0, -G * SIM_DT, 0]);
    p = add(p, mul(v, SIM_DT));
    q = qint(q, w, SIM_DT);
    const C = qcols(q);
    let touching = 0;
    for (const lb of LB) {
      const r = add(add(mul(C[0], lb[0]), mul(C[1], lb[1])), mul(C[2], lb[2]));
      const cw = add(p, r);
      const gh = groundH(cw[0], cw[2]);
      const depth = gh - cw[1];
      if (depth <= 0) continue;
      const n = groundN(cw[0], cw[2]);
      p = add(p, mul(n, depth));
      touching++;
      if (gh < roadY(cw[0]) - 2 && k * SIM_DT < landT) landT = k * SIM_DT;
      const vc = add(v, cross(w, r));
      const vn = dot(vc, n);
      if (vn < 0) {
        const rn = cross(r, n);
        const kk = 1 / CAR_M + dot(rn, rn) / CAR_I;
        const j = -(1 + CAR_E) * vn / kk;
        v = add(v, mul(n, j / CAR_M));
        w = add(w, mul(cross(r, mul(n, j)), 1 / CAR_I));
        const vc2 = add(v, cross(w, r));
        const vt = sub(vc2, mul(n, dot(vc2, n)));
        v = add(v, mul(vt, -0.03));
      }
    }
    if (touching) w = mul(w, 0.97);
    w = mul(w, 0.999);
  }
  return { P, Q, landT };
}

function simulateDebris(P0, V0) {
  const R = rng(4242);
  const out = [];
  for (let i = 0; i < 26; i++) {
    const he = [0.07 + R() * 0.22, 0.05 + R() * 0.18, 0.07 + R() * 0.22];
    const kind = i % 3;
    const col = kind === 0 ? [0.7, 0.06, 0.04, 0.7] : kind === 1 ? [0.04, 0.045, 0.05, 0.5] : [0.55, 0.56, 0.6, 0.5];
    let p = add(P0, [(R() - 0.5) * 3.0, 0.6 + R() * 1.2, (R() - 0.5) * 3.0]);
    let v = add(mul(V0, 0.6), [(R() - 0.5) * 8, 2 + R() * 6, (R() - 0.5) * 8]);
    let q = qnorm([R() - 0.5, R() - 0.5, R() - 0.5, 1]);
    let w = [(R() - 0.5) * 14, (R() - 0.5) * 14, (R() - 0.5) * 14];
    const rad = Math.max(he[0], he[1], he[2]) * 0.7;
    const Pa = new Float32Array(SIM_N * 3), Qa = new Float32Array(SIM_N * 4);
    for (let k = 0; k < SIM_N; k++) {
      Pa.set(p, k * 3); Qa.set(q, k * 4);
      v = add(v, [0, -G * SIM_DT, 0]);
      p = add(p, mul(v, SIM_DT));
      q = qint(q, w, SIM_DT);
      const gh = groundH(p[0], p[2]);
      const depth = gh + rad - p[1];
      if (depth > 0) {
        const n = groundN(p[0], p[2]);
        p = add(p, mul(n, depth));
        const vn = dot(v, n);
        if (vn < 0) {
          v = sub(v, mul(n, 1.3 * vn));
          const vt = sub(v, mul(n, dot(v, n)));
          v = add(v, mul(vt, -0.3));
        }
        w = mul(w, 0.85);
      }
    }
    out.push({ he, col, P: Pa, Q: Qa });
  }
  return out;
}

function sampleSim(arrP, arrQ, tau) {
  const f = clamp(tau / SIM_DT, 0, SIM_N - 1.001);
  const i = Math.floor(f), a = f - i;
  const p = lerp3([arrP[i * 3], arrP[i * 3 + 1], arrP[i * 3 + 2]], [arrP[i * 3 + 3], arrP[i * 3 + 4], arrP[i * 3 + 5]], a);
  const q = qnlerp([arrQ[i * 4], arrQ[i * 4 + 1], arrQ[i * 4 + 2], arrQ[i * 4 + 3]],
                   [arrQ[i * 4 + 4], arrQ[i * 4 + 5], arrQ[i * 4 + 6], arrQ[i * 4 + 7]], a);
  return { p, q };
}

// Temps vidéo -> temps de simulation : ralenti (x0.4) pendant 2,5 s après le contact.
function simTime(t) {
  const d = t - T_HIT;
  if (d <= 0) return 0;
  return d < 2.5 ? d * 0.4 : d - 1.5;
}
function videoTimeOfSim(tau) { return T_HIT + (tau < 1.0 ? tau / 0.4 : tau + 1.5); }

let WRECK = null, DEBRIS = null;

// Pose de la voiture à l'instant t : {p, cols, spin}
function carAt(t) {
  if (t < T_HIT) {
    const x = X0 + V * t;
    const uw = t <= T_SKID ? 0 : clamp((t - T_SKID) / (T_HIT - T_SKID), 0, 1);
    const w = W_HIT * uw * uw;
    const phi = Math.atan(roadZd(x)) + SKID_YAW * Math.pow(uw, 1.5);
    return {
      p: [x, roadY(x), roadZ(x) + w],
      cols: [[Math.cos(phi), 0, Math.sin(phi)], [0, 1, 0], [-Math.sin(phi), 0, Math.cos(phi)]],
      spin: V * t / 0.36,
    };
  }
  const s = sampleSim(WRECK.P, WRECK.Q, simTime(t));
  return { p: s.p, cols: qcols(s.q), spin: V * T_HIT / 0.36 + 10 * simTime(t) };
}

// ---- Caméra -----------------------------------------------------------
function cameraAt(t) {
  if (t < 5) {
    const c = carAt(t).p;
    const eye = lerp3([-170, 125, 170], [-40, 92, 120], ease(t / 5));
    const tg = [c[0] + 60, roadY(c[0] + 60), roadZ(c[0] + 60)];
    return { eye, target: tg, fov: 40 };
  }
  if (t < T_SKID) {
    const c = carAt(t);
    const f = c.cols[0], l = c.cols[2];
    const sway = Math.sin(t * 0.9) * 0.5;
    const eye = add(add(c.p, mul(f, -11)), add([0, 3.4, 0], mul(l, -1.2 + sway)));
    const tg = add(c.p, add(mul(f, 14), [0, 1.4, 0]));
    return { eye, target: tg, fov: 42 };
  }
  if (t < 17) {
    const XH = X_HIT, c = carAt(t).p;
    const shake = Math.max(0, 1 - Math.abs(t - 12.6) / 1.2) * 0.25;
    const base = [XH - 30, roadY(XH) + 6, roadZ(XH) + 22];
    const eye = add(base, [Math.sin(t * 47) * shake, Math.sin(t * 53) * shake * 0.7, Math.cos(t * 41) * shake]);
    return { eye, target: add(c, [0, 0.9, 0]), fov: 36 };
  }
  if (t < 24) {
    const u = (t - 17) / 7;
    const c = carAt(t).p;
    const th = lerpN(2.5, 3.5, u), R = 11 - u * 3;
    let eye = add(c, [Math.cos(th) * R, 2.8 + u * 2.0, Math.sin(th) * R]);
    eye[1] = Math.max(eye[1], groundH(eye[0], eye[2]) + 1.8);
    return { eye, target: add(c, [0, 0.8, 0]), fov: 38 };
  }
  // Plan final : la voiture immobile au fond du ravin, la caméra recule et s'élève.
  const u = ease((t - 24) / 6);
  const rest = sampleSim(WRECK.P, WRECK.Q, SIM_N * SIM_DT - 8).p;
  const eyeA = add(rest, [-14, 9, -12]);
  const eyeB = [rest[0] - 150, 120, rest[2] + 150];
  const eye = lerp3(eyeA, eyeB, u);
  eye[1] = Math.max(eye[1], groundH(eye[0], eye[2]) + 4);
  const tg = add(rest, [0, 1.5, 0]);
  return { eye, target: tg, fov: 40 - 8 * u };
}

// ---- Lumière, ciel et brouillard ----------------------------------------
function sunDir(t) {
  const e = (6 + 16 * t / DURATION) * Math.PI / 180;
  const h = nrm([0.35, 0, 0.94]);
  return [h[0] * Math.cos(e), Math.sin(e), h[2] * Math.cos(e)];
}
function envAt(t) {
  const k = smooth(0, 20, t);
  const sunC = m3([1.0, 0.6, 0.36], [1.0, 0.95, 0.86], k).map((x) => x * 1.2);
  const skyH = m3([0.97, 0.55, 0.38], [0.7, 0.83, 0.96], k);
  const skyZ = m3([0.1, 0.14, 0.32], [0.18, 0.4, 0.78], k);
  const skyA = m3(skyH, skyZ, 0.45).map((x) => x * 0.5);
  return { sunC, skyH, skyZ, skyA, gndA: [0.09, 0.08, 0.07], fog: skyH.map((x) => x * 0.95) };
}
function fadeAt(t) {
  if (t < 1) return { f: 1 - ease(t), col: [0, 0, 0] };
  if (t > 27.6) return { f: ease((t - 27.6) / 2.4), col: [1, 1, 1] };
  return { f: 0, col: [0, 0, 0] };
}

// ---- Particules : fumée, poussière, étincelles -------------------------
let SMOKE = [], DUST = [], SPARKS = [];
function buildEffects() {
  const R = rng(777);
  for (let k = 0; k < 120; k++) {
    const tv = T_HIT + 0.05 + k * 0.07;
    const o = add(carAt(tv).p, [(R() - 0.5) * 1.6, 0.8 + R() * 0.8, (R() - 0.5) * 1.6]);
    SMOKE.push({ t0: tv, o, vel: [1.2 + R() * 1.2, 1.4 + R() * 1.2, (R() - 0.5)], life: 6.5 + R() * 1.5, s0: 1.8 + R() * 0.8 });
  }
  if (WRECK.landT < Infinity) {
    const tl = videoTimeOfSim(WRECK.landT);
    for (let k = 0; k < 90; k++) {
      const tv = tl + R() * 1.2;
      const o = add(carAt(tv).p, [(R() - 0.5) * 5, 0.3, (R() - 0.5) * 5]);
      DUST.push({ t0: tv, o, life: 3.2 + R(), s0: 1.2 });
    }
  }
  for (let k = 0; k < 90; k++) {
    const tv = T_HIT + R() * 0.35;
    const c = carAt(T_HIT);
    const o = add(add(c.p, mul(c.cols[2], 0.9)), [0, 0.3, 0]);
    const f = c.cols[0], l = c.cols[2];
    const vel = add(add(mul(f, -4 + R() * 6), mul(l, 3 + R() * 6)), [0, R() * 6, 0]);
    SPARKS.push({ t0: tv, o, vel, life: 0.45 + R() * 0.5 });
  }
}

// ---- Shaders ------------------------------------------------------------
const LIT_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aCol;
uniform mat4 uVP;
out vec3 vW; out vec3 vN; out vec4 vC;
void main(){ vW = aPos; vN = aNrm; vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;

const LIT_FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in vec4 vC;
out vec4 o;
uniform vec3 uCam, uSun, uSunC, uSkyA, uGndA, uFog;
uniform float uFogK;
void main(){
  vec3 N = normalize(vN);
  vec3 L = uSun;
  vec3 V = normalize(uCam - vW);
  float ndl = max(dot(N, L), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  vec3 amb = mix(uGndA, uSkyA, hemi);
  vec3 Hh = normalize(L + V);
  float sp = pow(max(dot(N, Hh), 0.0), 60.0) * vC.a * ndl;
  vec3 col = vC.rgb * (amb + uSunC * ndl) + uSunC * sp * 1.2;
  float d = length(uCam - vW);
  float f = 1.0 - exp(-pow(d * uFogK, 2.0));
  col = mix(col, uFog, clamp(f, 0.0, 1.0));
  o = vec4(col, 1.0);
}`;

const FULL_VS = `#version 300 es
out vec2 vNdc;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc; out vec4 o;
uniform vec3 uF, uR, uU, uSun, uSunC, uSkyH, uSkyZ;
uniform float uTanH, uAsp;
void main(){
  vec3 d = normalize(uF + vNdc.x * uTanH * uAsp * uR + vNdc.y * uTanH * uU);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uSkyH, uSkyZ, pow(up, 0.5));
  if (d.y < 0.0) col = uSkyH * 0.85;
  float s = max(dot(d, uSun), 0.0);
  col += uSunC * (pow(s, 800.0) * 10.0 + pow(s, 12.0) * 0.5 + pow(s, 4.0) * 0.10);
  o = vec4(col, 1.0);
}`;

const PART_VS = `#version 300 es
layout(location=0) in vec2 aK;
layout(location=1) in vec3 aC;
layout(location=2) in float aS;
layout(location=3) in vec4 aCol;
uniform mat4 uVP; uniform vec3 uR, uU;
out vec2 vK; out vec4 vCol;
void main(){
  vec3 p = aC + (uR * aK.x + uU * aK.y) * aS;
  vK = aK; vCol = aCol;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const PART_FS = `#version 300 es
precision highp float;
in vec2 vK; in vec4 vCol; out vec4 o;
uniform int uAdd;
void main(){
  float r = length(vK);
  float a = (1.0 - smoothstep(0.0, 1.0, r));
  a = a * a * vCol.a;
  if (a < 0.002) discard;
  if (uAdd == 1) o = vec4(vCol.rgb * a, 0.0);
  else o = vec4(vCol.rgb, a);
}`;

const POST_FS = `#version 300 es
precision highp float;
in vec2 vNdc; out vec4 o;
uniform sampler2D uTex;
uniform float uFade, uSeed;
uniform vec3 uFadeCol;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 uv = vNdc * 0.5 + 0.5;
  vec3 c = texture(uTex, uv).rgb;
  c = aces(c * 1.15);
  float vig = 1.0 - smoothstep(0.35, 1.15, length((uv - 0.5) * vec2(1.0, 1.1)));
  c *= mix(0.72, 1.0, vig);
  float g = h21(gl_FragCoord.xy + vec2(uSeed * 17.0, uSeed * 31.0)) - 0.5;
  c += g * 0.018;
  c = mix(c, uFadeCol, uFade);
  o = vec4(c, 1.0);
}`;

// ---- Rendu -----------------------------------------------------------
let gl, litProg, skyProg, partProg, postProg;
let terrainMesh, roadMesh, skidMesh, treeMesh, rails, dynMesh, smokeMesh, dustMesh, sparkMesh, emptyVao;
let msFbo, resFbo, resTex;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
function litVAO(buf) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
  gl.bindVertexArray(null);
  return vao;
}
function partVAO(buf) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 40, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 8);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 40, 20);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 40, 24);
  gl.bindVertexArray(null);
  return vao;
}
function makeMesh(data, vaoMaker) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return { buf, vao: vaoMaker(buf), count: data.length / 10 };
}
function updateMesh(mesh, data) {
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  mesh.count = data.length / 10;
}
function drawMesh(mesh) {
  if (!mesh || mesh.count === 0) return;
  gl.bindVertexArray(mesh.vao);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}

// Particules : quads billboard, une liste par type.
function pushQuad(arr, c, size, col) {
  const K = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const k of K) arr.push(k[0], k[1], c[0], c[1], c[2], size, col[0], col[1], col[2], col[3]);
}
function smokeVerts(t) {
  const out = [];
  for (const s of SMOKE) {
    const age = t - s.t0;
    if (age < 0 || age > s.life) continue;
    const drift = (1 - Math.exp(-age * 0.6)) / 0.6;
    const c = [s.o[0] + s.vel[0] * drift + 0.6 * age, s.o[1] + s.vel[1] * drift, s.o[2] + s.vel[2] * drift];
    const a = 0.42 * smooth(0, 0.9, age) * (1 - smooth(s.life * 0.4, s.life, age));
    if (a < 0.01) continue;
    pushQuad(out, c, s.s0 + age * 1.2, [0.3, 0.29, 0.28, a]);
  }
  return new Float32Array(out);
}
function dustVerts(t) {
  const out = [];
  for (const d of DUST) {
    const age = t - d.t0;
    if (age < 0 || age > d.life) continue;
    const a = 0.34 * smooth(0, 0.6, age) * (1 - smooth(d.life * 0.3, d.life, age));
    pushQuad(out, [d.o[0] + age * 1.5, d.o[1] + 0.4 * age, d.o[2]], d.s0 + age * 1.6, [0.52, 0.46, 0.36, a]);
  }
  return new Float32Array(out);
}
function sparkVerts(t) {
  const out = [];
  for (const s of SPARKS) {
    const age = t - s.t0;
    if (age < 0 || age > s.life) continue;
    const c = [s.o[0] + s.vel[0] * age, s.o[1] + s.vel[1] * age - 4.9 * age * age, s.o[2] + s.vel[2] * age];
    pushQuad(out, c, 0.13, [1.0, 0.68, 0.28, 1 - age / s.life]);
  }
  return new Float32Array(out);
}

function railHidden(c, t) { return t > T_HIT + 0.05 && c.x1 > X_HIT - 8 && c.x0 < X_HIT + 26; }

function buildDynamic(t) {
  const m = new Mesh();
  const c = carAt(t);
  carParts(m, c.p, c.cols, c.spin);
  if (t >= T_HIT) {
    const tau = simTime(t);
    for (const d of DEBRIS) {
      const s = sampleSim(d.P, d.Q, tau);
      m.box(s.p, qcols(s.q), d.he, d.col);
    }
  }
  return m.array();
}

function init(canvas) {
  gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, depth: true });
  if (!gl) throw new Error('WebGL2 indisponible');
  gl.disable(gl.CULL_FACE);
  litProg = program(LIT_VS, LIT_FS);
  skyProg = program(FULL_VS, SKY_FS);
  partProg = program(PART_VS, PART_FS);
  postProg = program(FULL_VS, POST_FS);
  emptyVao = gl.createVertexArray();

  // Simulation et géométrie
  WRECK = simulateWreck();
  const p0 = [WRECK.P[0], WRECK.P[1], WRECK.P[2]];
  const phi = Math.atan(roadZd(X_HIT)) + SKID_YAW;
  const v0 = add(add(mul([Math.cos(phi), 0, Math.sin(phi)], V * 0.85), mul([-Math.sin(phi), 0, Math.cos(phi)], LAT_OUT)), [0, 3.2, 0]);
  DEBRIS = simulateDebris(p0, v0);

  terrainMesh = makeMesh(buildTerrain().array(), litVAO);
  roadMesh = makeMesh(buildRoad().array(), litVAO);
  skidMesh = makeMesh(new Float32Array(0), litVAO);
  treeMesh = makeMesh(buildTrees().array(), litVAO);
  rails = buildRails().map((c) => ({ x0: c.x0, x1: c.x1, mesh: makeMesh(c.m.array(), litVAO) }));
  dynMesh = makeMesh(new Float32Array(0), litVAO);
  buildEffects();
  smokeMesh = { buf: gl.createBuffer(), count: 0 }; smokeMesh.vao = partVAO(smokeMesh.buf);
  dustMesh = { buf: gl.createBuffer(), count: 0 }; dustMesh.vao = partVAO(dustMesh.buf);
  sparkMesh = { buf: gl.createBuffer(), count: 0 }; sparkMesh.vao = partVAO(sparkMesh.buf);

  // Cibles de rendu : MSAA 4x puis résolution vers une texture
  const S = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  const cRB = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, cRB);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, S, gl.RGBA8, W, H);
  const dRB = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, dRB);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, S, gl.DEPTH_COMPONENT24, W, H);
  msFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, cRB);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dRB);
  resTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, resTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  resFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, resFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, resTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

function renderFrame(i) {
  const t = i / FPS;
  const cam = cameraAt(t);
  const f = nrm(sub(cam.target, cam.eye));
  const r = nrm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const fovy = cam.fov * Math.PI / 180;
  const VP = mat4mul(perspective(fovy, W / H, 0.4, 6000), lookAt(cam.eye, cam.target, [0, 1, 0]));
  const sun = sunDir(t), env = envAt(t), fade = fadeAt(t);

  updateMesh(dynMesh, buildDynamic(t));
  const sm = smokeVerts(t), du = dustVerts(t), sp = sparkVerts(t);
  updateMesh(smokeMesh, sm); updateMesh(dustMesh, du); updateMesh(sparkMesh, sp);

  gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // Ciel
  gl.disable(gl.DEPTH_TEST);
  gl.useProgram(skyProg);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uF'), f);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uR'), r);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uU'), u);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uSun'), sun);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uSunC'), env.sunC);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uSkyH'), env.skyH);
  gl.uniform3fv(gl.getUniformLocation(skyProg, 'uSkyZ'), env.skyZ);
  gl.uniform1f(gl.getUniformLocation(skyProg, 'uTanH'), Math.tan(fovy / 2));
  gl.uniform1f(gl.getUniformLocation(skyProg, 'uAsp'), W / H);
  gl.bindVertexArray(emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST);

  // Géométrie éclairée
  gl.useProgram(litProg);
  gl.uniformMatrix4fv(gl.getUniformLocation(litProg, 'uVP'), false, VP);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uCam'), cam.eye);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uSun'), sun);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uSunC'), env.sunC);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uSkyA'), env.skyA);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uGndA'), env.gndA);
  gl.uniform3fv(gl.getUniformLocation(litProg, 'uFog'), env.fog);
  gl.uniform1f(gl.getUniformLocation(litProg, 'uFogK'), 0.0011);
  drawMesh(terrainMesh);
  drawMesh(roadMesh);
  updateMesh(skidMesh, buildSkid(t));
  drawMesh(skidMesh);
  drawMesh(treeMesh);
  for (const c of rails) if (!railHidden(c, t)) drawMesh(c.mesh);
  drawMesh(dynMesh);

  // Particules
  gl.useProgram(partProg);
  gl.uniformMatrix4fv(gl.getUniformLocation(partProg, 'uVP'), false, VP);
  gl.uniform3fv(gl.getUniformLocation(partProg, 'uR'), r);
  gl.uniform3fv(gl.getUniformLocation(partProg, 'uU'), u);
  gl.depthMask(false);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1i(gl.getUniformLocation(partProg, 'uAdd'), 0);
  if (du.length) { gl.bindVertexArray(dustMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, du.length / 10); }
  if (sm.length) { gl.bindVertexArray(smokeMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, sm.length / 10); }
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.uniform1i(gl.getUniformLocation(partProg, 'uAdd'), 1);
  if (sp.length) { gl.bindVertexArray(sparkMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, sp.length / 10); }
  gl.disable(gl.BLEND);
  gl.depthMask(true);

  // Résolution MSAA -> texture
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFbo);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resFbo);
  gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);

  // Post-traitement : tonemap, vignettage, grain, fondu
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.DEPTH_TEST);
  gl.useProgram(postProg);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, resTex);
  gl.uniform1i(gl.getUniformLocation(postProg, 'uTex'), 0);
  gl.uniform1f(gl.getUniformLocation(postProg, 'uFade'), fade.f);
  gl.uniform3fv(gl.getUniformLocation(postProg, 'uFadeCol'), fade.col);
  gl.uniform1f(gl.getUniformLocation(postProg, 'uSeed'), i);
  gl.bindVertexArray(emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
}

function mat4mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
function perspective(fovy, asp, n, f) {
  const t = 1 / Math.tan(fovy / 2);
  const o = new Float32Array(16);
  o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
  return o;
}
function lookAt(e, c, up) {
  const f = nrm(sub(c, e)), s = nrm(cross(f, up)), u = cross(s, f);
  const o = new Float32Array(16);
  o[0] = s[0]; o[4] = s[1]; o[8] = s[2];
  o[1] = u[0]; o[5] = u[1]; o[9] = u[2];
  o[2] = -f[0]; o[6] = -f[1]; o[10] = -f[2];
  o[12] = -dot(s, e); o[13] = -dot(u, e); o[14] = dot(f, e); o[15] = 1;
  return o;
}

// Point d'entrée : appelé par index.html. Expose renderFrame(i) au pilote de rendu.
function main(canvas) {
  init(canvas);
  window.renderFrame = renderFrame;
  window.__frames = FPS * DURATION;
  window.__ready = true;
}
