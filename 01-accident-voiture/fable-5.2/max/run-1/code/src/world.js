// world.js — le paysage : route, relief, forêt. Tout est fonction déterministe de (x, z).
// Repère : X = est, Y = haut, Z = sud. La voiture roule vers le nord (−Z).
import { catmull, fbm2, ridged2, noise2, sstep, lerp, sat, rng, hash2, clamp } from './math.js';

// ------------------------------------------------------------------ route
const CP = [
  [44, 760], [36, 660], [38, 560], [30, 480], [40, 400], [52, 320], [46, 240], [34, 170], [30, 110], [30, 62],
  [28.5, 30], [21, 6], [4, -9], [-22, -15], [-56, -17], [-100, -30], [-150, -70], [-190, -130], [-210, -210], [-222, -300], [-230, -400],
];
const STEP = 1.0;
export const road = (() => {
  // échantillonnage fin de la spline puis re-paramétrage par longueur d'arc
  const raw = [];
  for (let i = 1; i < CP.length - 2; i++) {
    for (let k = 0; k < 64; k++) {
      const t = k / 64;
      raw.push([catmull(CP[i - 1][0], CP[i][0], CP[i + 1][0], CP[i + 2][0], t), catmull(CP[i - 1][1], CP[i][1], CP[i + 1][1], CP[i + 2][1], t)]);
    }
  }
  raw.push(CP[CP.length - 2]);
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const L = cum[cum.length - 1], n = Math.floor(L / STEP) + 1;
  const px = new Float64Array(n), pz = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = i * STEP;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const u = (s - cum[j]) / (cum[j + 1] - cum[j]);
    px[i] = lerp(raw[j][0], raw[j + 1][0], u); pz[i] = lerp(raw[j][1], raw[j + 1][1], u);
  }
  return { px, pz, n, L: (n - 1) * STEP };
})();

// position / tangente / normale droite à l'abscisse s (prolongement rectiligne hors bornes)
export function roadAt(s) {
  const { px, pz, n } = road;
  let i = Math.floor(s / STEP);
  if (i < 0) i = 0; if (i > n - 2) i = n - 2;
  const u = s / STEP - i;
  // tangente lissée (différence centrée interpolée)
  const tg = k => { const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1); const dx = px[b] - px[a], dz = pz[b] - pz[a], l = Math.hypot(dx, dz); return [dx / l, dz / l]; };
  const t0 = tg(i), t1 = tg(i + 1);
  let tx = lerp(t0[0], t1[0], sat(u)), tz = lerp(t0[1], t1[1], sat(u)); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  const x = px[i] + (px[i + 1] - px[i]) * u, z = pz[i] + (pz[i + 1] - pz[i]) * u;
  return { x, z, tx, tz, rx: -tz, rz: tx };
}
// abscisse du point de la route le plus proche d'un point de contrôle donné (repères de mise en scène)
function sNear(x, z) { let b = 0, bd = 1e9; for (let i = 0; i < road.n; i++) { const d = (road.px[i] - x) ** 2 + (road.pz[i] - z) ** 2; if (d < bd) { bd = d; b = i; } } return b * STEP; }
export const S_BEND = sNear(28.5, 30);      // entrée du virage
export const S_APEX = sNear(4, -9);
export const RW = 3.3;                       // demi-largeur de chaussée
export const BANK_D = 3.95;                  // axe du bourrelet de neige

// distance signée à l'axe de la route (+ = côté droit du sens de marche = aval) et abscisse du pied
const SEG = 4;   // un segment tous les 4 m
const segs = (() => {
  const a = [];
  const { px, pz, n } = road;
  // demi-droites lointaines
  const far = 30000;
  const d0x = px[0] - px[4], d0z = pz[0] - pz[4], l0 = Math.hypot(d0x, d0z);
  a.push([px[0] + d0x / l0 * far, pz[0] + d0z / l0 * far, px[0], pz[0], -far, 0]);
  for (let i = 0; i + SEG < n; i += SEG) a.push([px[i], pz[i], px[i + SEG], pz[i + SEG], i * STEP, (i + SEG) * STEP]);
  const last = Math.floor((n - 1 - SEG) / SEG) * SEG + SEG;
  const d1x = px[n - 1] - px[n - 5], d1z = pz[n - 1] - pz[n - 5], l1 = Math.hypot(d1x, d1z);
  a.push([px[last], pz[last], px[last] + d1x / l1 * far, pz[last] + d1z / l1 * far, last * STEP, last * STEP + far]);
  const f = new Float64Array(a.length * 6); a.forEach((s, i) => f.set(s, i * 6)); return f;
})();
const sdOut = { d: 0, s: 0 };
export function roadSD(x, z) {
  let best = 1e30, bs = 0, bsign = 1;
  for (let i = 0; i < segs.length; i += 6) {
    const ax = segs[i], az = segs[i + 1], bx = segs[i + 2], bz = segs[i + 3];
    const ex = bx - ax, ez = bz - az, wx = x - ax, wz = z - az;
    let t = (wx * ex + wz * ez) / (ex * ex + ez * ez); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = wx - ex * t, qz = wz - ez * t, d2 = qx * qx + qz * qz;
    if (d2 < best) { best = d2; bs = segs[i + 4] + (segs[i + 5] - segs[i + 4]) * t; bsign = (wx * -ez + wz * ex) >= 0 ? 1 : -1; }
  }
  sdOut.d = Math.sqrt(best) * bsign; sdOut.s = bs; return sdOut;
}

// ------------------------------------------------------------------ relief
export const roadY = s => -0.012 * (clamp(s, -200, road.L + 200) - S_BEND);
const softramp = (x, k) => 0.5 * (x + Math.sqrt(x * x + k * k));
const smax = (a, b, k) => 0.5 * (a + b + Math.sqrt((a - b) * (a - b) + k * k));
// la clairière en balcon, à l'extérieur du virage
export const meadowMask = s => sstep(S_BEND - 62, S_BEND - 30, s) * (1 - sstep(S_BEND + 70, S_BEND + 110, s));
// portion dégagée côté vallée (plan de la voiture lancée)
export const openMask = s => sstep(S_BEND - 330, S_BEND - 300, s) * (1 - sstep(S_BEND - 120, S_BEND - 85, s));

const prof = { y: 0, bank: 0 };
export function profile(d, s, x, z) {
  const nS = fbm2(x * 0.11, z * 0.11, 3);
  const nM = fbm2(x * 0.0165 + 3.3, z * 0.0165 - 7.1, 4);
  let y;
  if (d < 0) {
    const a = Math.max(0, -d - 4.5);
    const up = 640 * (1 - Math.exp(-a / 1450));
    y = 1.3 * sstep(0, 2.6, a) + up;
    y += 0.30 * nS * sstep(0, 8, a) + 7.0 * nM * sstep(8, 140, a);
    const far = sstep(120, 1100, a);
    if (far > 0) {
      const big = ridged2(x / 2100 + 5.2, z / 2100 + 1.7, 5);
      y += (big - 0.38) * (0.80 * up + 60) * far;
    }
  } else {
    const b = Math.max(0, d - 4.5);
    const m = meadowMask(s);
    const dn = -335 * (1 - Math.exp(-b / 830));
    const lip = -1.5 * sstep(0, 5, b) - 0.105 * b - 0.56 * softramp(b - 78, 12) + 0.56 * softramp(-78, 12);
    const dm = lerp(lip, dn, sstep(100, 150, b));
    y = lerp(dn - 1.0 * sstep(0, 3.5, b), dm, m);
    // chaîne de l'est : elle s'abaisse vers le nord, où la vallée s'ouvre sur l'horizon
    const E = 1500 * Math.pow(sstep(1900, 8600, b), 1.2) * (1 - 0.66 * sstep(-2600, -8200, z));
    y += E;
    if (b > 900) {
      const big = ridged2(x / 2300 - 2.1, z / 2300 + 8.4, 5);
      y += (big - 0.36) * (0.95 * E + 25 * sstep(1500, 2600, b)) * sstep(900, 1900, b);
    }
    const calm = m * (1 - sstep(70, 130, b));
    y += 0.30 * nS * sstep(0, 8, b) * (1 - 0.4 * calm) + 7.0 * nM * sstep(10, 160, b) * (1 - 0.85 * calm);
    y += 0.42 * fbm2(x / 19 + 1.7, z / 19 + 4.1, 2) * calm * sstep(3, 14, b);
  }
  // massif qui ferme la vallée au nord
  // (plein à l'ouest ; dans l'axe de la vallée, seulement des crêtes basses et lointaines : c'est là que le jour se lève)
  const nm = sstep(-2600, -7600, z);
  if (nm > 0) y += nm * lerp(1, 0.45, sstep(-900, 500, d)) * (620 + 1000 * ridged2(x / 2600 + 3.3, z / 2600 - 1.2, 5));
  // bourrelets de neige de part et d'autre de la chaussée
  const ad = Math.abs(d), u = (ad - BANK_D) / 0.72;
  prof.bank = u > -1 && u < 1 ? (0.5 + 0.5 * Math.cos(u * Math.PI)) * (0.50 + 0.22 * noise2(s * 0.13, d > 0 ? 3.7 : 9.1)) : 0;
  prof.y = y; return prof;
}
// hauteur du terrain (sans le bourrelet par défaut)
export function height(x, z, withBank = false) {
  const q = roadSD(x, z), d = q.d, s = q.s;
  const p = profile(d, s, x, z);
  return roadY(s) + p.y + (withBank ? p.bank : 0);
}
export function normalAt(x, z, e = 0.5) {
  const hx = height(x + e, z) - height(x - e, z), hz = height(x, z + e) - height(x, z - e);
  const n = [-hx, 2 * e, -hz], l = Math.hypot(n[0], n[1], n[2]); return [n[0] / l, n[1] / l, n[2] / l];
}

// ------------------------------------------------------------------ maillages du terrain
// 1) ruban aligné sur la route : coordonnées (s, d)
export const RIB = {
  s0: -60, s1: road.L - 70, ds: 1.6,
  d: [-26, -21, -17, -14, -11, -8.5, -6.8, -5.6, -4.9, -4.5, -4.2, -3.95, -3.7, -3.45, -3.25, -2.6, -1.8, -0.9, 0, 0.9, 1.8, 2.6, 3.25, 3.45, 3.7, 3.95, 4.2, 4.5, 4.9, 5.6, 6.6, 7.8, 9.2, 11, 13, 15.5, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 88, 93, 99, 106, 114, 124, 136, 150, 166],
};

function gridNormals(P, nx, nz) {
  const N = new Float32Array(P.length);
  const at = (i, j) => { i = clamp(i, 0, nx - 1); j = clamp(j, 0, nz - 1); const k = (j * nx + i) * 3; return [P[k], P[k + 1], P[k + 2]]; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = at(i - 1, j), b = at(i + 1, j), c = at(i, j - 1), d = at(i, j + 1);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; if (y < 0) { x = -x; y = -y; z = -z; }
    const l = Math.hypot(x, y, z) || 1, k = (j * nx + i) * 3; N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l;
  }
  return N;
}
function gridIndices(nx, nz) {
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let k = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  return idx;
}
// grille tensorielle : lignes x[], z[] ; interpolation exacte sur ses triangles
function tensorGrid(xs, zs) {
  const nx = xs.length, nz = zs.length, P = new Float32Array(nx * nz * 3), A = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = xs[i], z = zs[j];
    const q = roadSD(x, z), d = q.d, s = q.s, p = profile(d, s, x, z);
    P[k * 3] = x; P[k * 3 + 1] = roadY(s) + p.y; P[k * 3 + 2] = z; A[k * 2] = d; A[k * 2 + 1] = 0;
  }
  const find = (arr, v) => { let lo = 0, hi = arr.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= v) lo = m; else hi = m - 1; } return lo; };
  const sample = (x, z) => {
    const i = find(xs, x), j = find(zs, z), u = sat((x - xs[i]) / (xs[i + 1] - xs[i])), v = sat((z - zs[j]) / (zs[j + 1] - zs[j]));
    const h = (ii, jj) => P[(jj * nx + ii) * 3 + 1];
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
    // triangles (a,c,b) et (b,c,d) : diagonale b–c
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  return { xs, zs, nx, nz, P, A, sample };
}
function lines(lo, hi, c0, c1, fine, coarse, grow = 1.16) {
  // pas `fine` entre c0 et c1, croissant géométriquement jusqu'à `coarse` vers lo et hi
  const out = []; for (let x = c0; x <= c1 + 1e-6; x += fine) out.push(x);
  let st = fine, x = c1; while (x < hi) { st = Math.min(coarse, st * grow); x += st; out.push(Math.min(x, hi)); }
  st = fine; x = c0; while (x > lo) { st = Math.min(coarse, st * grow); x -= st; out.unshift(Math.max(x, lo)); }
  return Float64Array.from(out);
}

export function buildTerrain() {
  const t0 = performance.now();
  // 3) lointain
  const far = tensorGrid(lines(-5200, 11500, -1200, 3000, 110, 150, 1.05), lines(-9000, 9000, -3600, 3600, 110, 150, 1.05));
  // 2) intermédiaire
  const MID = { x0: -1300, x1: 2100, z0: -1700, z1: 1900 };
  const mid = tensorGrid(lines(MID.x0, MID.x1, -300, 300, 7, 42, 1.13), lines(MID.z0, MID.z1, -380, 800, 7, 42, 1.13));
  // anneau extérieur du niveau intermédiaire → recollé sur le lointain
  for (let j = 0; j < mid.nz; j++) for (let i = 0; i < mid.nx; i++) {
    if (i === 0 || j === 0 || i === mid.nx - 1 || j === mid.nz - 1) { const k = (j * mid.nx + i) * 3; mid.P[k + 1] = far.sample(mid.P[k], mid.P[k + 2]); }
  }
  // 1) ruban
  const D = RIB.d, nd = D.length, ns = Math.floor((RIB.s1 - RIB.s0) / RIB.ds) + 1;
  const P = new Float32Array(ns * nd * 3), A = new Float32Array(ns * nd * 2), C = new Float32Array(ns * nd * 3);
  for (let i = 0; i < ns; i++) {
    const s = RIB.s0 + i * RIB.ds, r = roadAt(s);
    for (let j = 0; j < nd; j++) {
      const d = D[j], x = r.x + r.rx * d, z = r.z + r.rz * d, k = i * nd + j;
      const p = profile(d, s, x, z);
      let y = roadY(s) + p.y + p.bank;
      const edge = (i === 0 || j === 0 || i === ns - 1 || j === nd - 1);
      if (edge) y = mid.sample(x, z);
      P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; A[k * 2] = d; A[k * 2 + 1] = edge ? 0 : p.bank;
      C[k * 3] = edge ? 0 : 1;   // « intériorité » pour le masque de découpe
    }
  }
  const ribbon = { pos: P, nrm: gridNormals(P, nd, ns), col: C, mat: A, idx: gridIndices(nd, ns), nd, ns };
  const mk = g => ({ pos: g.P, nrm: gridNormals(g.P, g.nx, g.nz), col: new Float32Array(g.nx * g.nz * 3), mat: g.A, idx: gridIndices(g.nx, g.nz) });
  const out = { ribbon, mid: mk(mid), far: mk(far), MID, midSample: mid.sample, ms: performance.now() - t0 };
  return out;
}

// ------------------------------------------------------------------ forêt
export const HERO_FIR = { x: 0, z: 0, y: 0, h: 13.5, r: 3.0 };   // renseigné par story.js (point d'arrêt)
export function setHeroFir(x, z) { HERO_FIR.x = x; HERO_FIR.z = z; HERO_FIR.y = height(x, z); }

export function forestDensity(x, z, d, s, y) {
  const ad = Math.abs(d);
  if (ad < 5.4) return 0;
  let dens = sstep(5.4, 9, ad);
  const n = fbm2(x * 0.012 + 9.1, z * 0.012 + 2.2, 3);
  dens *= 0.50 + 0.9 * sstep(-0.35, 0.25, n);
  if (d > 0) {
    const b = d - 4.5, m = meadowMask(s);
    dens *= 1 - m * (1 - sstep(112, 128, b + 7 * noise2(x * 0.05, z * 0.05)));
    dens *= 1 - 0.93 * openMask(s) * (1 - sstep(55, 100, b));
    dens *= 1 - sstep(1500, 2300, b);          // fond de vallée dans la brume
  } else {
    dens *= 1 - 0.6 * sstep(0, 1, sat(1 - (ad - 5.4) / 4)) ;
  }
  dens *= 1 - sstep(300, 420, y + 40 * n);     // limite des arbres
  return sat(dens);
}

// instances d'arbres : [x, y, z, hauteur, lacet, teinte, penchant, graine] par arbre
export function buildTrees() {
  const R = rng(20261218), out = [];
  const add = (x, z, h, y) => out.push(x, y === undefined ? height(x, z) : y, z, h, R() * 6.283, 0.75 + R() * 0.5, R(), R());
  // zone proche : grille perturbée de 4,6 m autour de la route
  const cell = 4.6;
  for (let gz = -520; gz < 820; gz += cell) for (let gx = -420; gx < 520; gx += cell) {
    const x = gx + R() * cell, z = gz + R() * cell;
    const q = roadSD(x, z), d = q.d, s = q.s;
    if (d < -260 || d > 430) continue;
    const y = roadY(s) + profile(d, s, x, z).y;
    let dens = forestDensity(x, z, d, s, y);
    // éclaircie avec la distance (moins d'instances loin de l'action)
    const farK = 1 - 0.55 * sstep(140, 420, Math.abs(d));
    if (R() > dens * farK * 0.80) continue;
    if (Math.hypot(x - HERO_FIR.x, z - HERO_FIR.z) < 15) continue;
    const big = hash2(Math.floor(x / 37), Math.floor(z / 37));
    const h = (7 + 9 * R() * R() + 4 * big) * (0.8 + 0.4 * sstep(5, 30, Math.abs(d)));
    if (Math.abs(d) - 0.27 * h < 4.7) continue;      // la ramure ne déborde pas sur la chaussée
    add(x, z, h, y);
  }
  const near = new Float32Array(out);
  // zone lointaine : arbres clairsemés jusqu'à ~1,6 km (silhouettes de forêt)
  out.length = 0;
  const cell2 = 15;
  for (let gz = -1700; gz < 1900; gz += cell2) for (let gx = -1300; gx < 2100; gx += cell2) {
    const x = gx + R() * cell2, z = gz + R() * cell2;
    const q = roadSD(x, z), d = q.d, s = q.s;
    if (d > -260 && d < 430 && z > -520 && z < 820 && x > -420 && x < 520) continue;
    const y = roadY(s) + profile(d, s, x, z).y;
    const dens = forestDensity(x, z, d, s, y);
    if (R() > dens * 0.9) continue;
    add(x, z, 12 + 10 * R(), y);
  }
  return { near, far: new Float32Array(out) };
}

// jalons à neige au bord de la chaussée : [x, y, z, lacet]
export function buildPoles() {
  const out = [];
  for (let s = -40; s < road.L - 80; s += 18) {
    const side = (Math.round(s / 18) & 1) ? 1 : -1;
    for (const sd of [side]) {
      const r = roadAt(s), d = sd * (RW + 0.25), x = r.x + r.rx * d, z = r.z + r.rz * d;
      out.push({ x, z, y: roadY(s) + 0.02, s, side: sd, yaw: Math.atan2(-r.tx, -r.tz) });
    }
  }
  return out;
}
