// Le monde : un haut plateau enneigé, une route, un lac gelé, des montagnes.
import * as THREE from 'three';
import { makeNoise2D, fbmFactory, smoothstep, lerp, rng, clamp } from './util.js';

// ---------------------------------------------------------------- la route
// Une longue ligne droite vers le nord (-Z), puis une courbe à gauche.
export const ROAD = { L0: 700, R: 70, PHI: 1.35, L2: 600, half: 3.6, y: 0.45 };
ROAD.LEN = ROAD.L0 + ROAD.R * ROAD.PHI + ROAD.L2;
const ARC_END = { x: -ROAD.R + ROAD.R * Math.cos(ROAD.PHI), z: -ROAD.R * Math.sin(ROAD.PHI) };
const ARC_T = { x: -Math.sin(ROAD.PHI), z: -Math.cos(ROAD.PHI) };

// Point, tangente et normale (côté droit) à l'abscisse s.
export function roadAt(s) {
  const { L0, R, PHI } = ROAD;
  let x, z, tx, tz;
  if (s <= L0) { x = 0; z = L0 - s; tx = 0; tz = -1; }
  else if (s <= L0 + R * PHI) {
    const p = (s - L0) / R;
    x = -R + R * Math.cos(p); z = -R * Math.sin(p); tx = -Math.sin(p); tz = -Math.cos(p);
  } else {
    const u = s - L0 - R * PHI;
    x = ARC_END.x + ARC_T.x * u; z = ARC_END.z + ARC_T.z * u; tx = ARC_T.x; tz = ARC_T.z;
  }
  return { x, z, tx, tz, rx: -tz, rz: tx };
}

// Distance (horizontale) à l'axe de la route.
export function roadDist(x, z) {
  const { L0, R, PHI } = ROAD;
  // ligne droite d'approche
  let d = Math.hypot(x, z - clamp(z, 0, L0));
  // courbe
  const vx = x + R, vz = z;
  const p = Math.atan2(-vz, vx);
  if (p >= 0 && p <= PHI) d = Math.min(d, Math.abs(Math.hypot(vx, vz) - R));
  // ligne droite de sortie
  const wx = x - ARC_END.x, wz = z - ARC_END.z;
  const u = clamp(wx * ARC_T.x + wz * ARC_T.z, 0, ROAD.L2);
  d = Math.min(d, Math.hypot(wx - ARC_T.x * u, wz - ARC_T.z * u));
  return d;
}

// --------------------------------------------------------------- le relief
const n1 = makeNoise2D(11), f1 = fbmFactory(n1);
const n2 = makeNoise2D(23), f2 = fbmFactory(n2);
export const LAKE = { x: 175, z: -215, rx: 150, rz: 95, rot: 0.5, y: -3.6 };

function lakeE(x, z) {
  const dx = x - LAKE.x, dz = z - LAKE.z;
  const c = Math.cos(LAKE.rot), s = Math.sin(LAKE.rot);
  const a = (dx * c - dz * s) / LAKE.rx, b = (dx * s + dz * c) / LAKE.rz;
  // contour irrégulier
  return Math.hypot(a, b) * (1 + 0.12 * n2(x / 60, z / 60));
}

export function groundBase(x, z, dRoad) {
  let h = -1.5 + 1.2 * f1(x / 140, z / 140, 4) + 3.0 * f1(x / 520 + 3.1, z / 520 - 7.7, 3);
  // ondulations de neige soufflée (sastrugi), anisotropes
  h += 0.10 * n2(x / 7, z / 19) + 0.05 * n2(x / 2.3, z / 5.1);
  // collines au loin
  const r = Math.hypot(x - 60, z + 80);
  const hill = smoothstep(90, 700, dRoad) * smoothstep(220, 1300, r);
  h += hill * (22 + 70 * (0.5 + 0.5 * f2(x / 700 + 5, z / 700, 4)));
  // cuvette à l'extérieur du virage, où la voiture finira
  h -= 1.4 * Math.exp(-((x - 16) ** 2 + (z + 62) ** 2) / (2 * 30 * 30));
  // lac
  const e = lakeE(x, z);
  h = lerp(LAKE.y - 1.4, h, smoothstep(0.82, 1.25, e));
  return h;
}

// Hauteur du sol (neige), route incluse.
export function H(x, z) {
  const d = roadDist(x, z);
  const base = groundBase(x, z, d) - 1.3 * Math.exp(-((x - 10) ** 2 + (z + 38) ** 2) / (2 * 24 * 24));
  const half = ROAD.half;
  // zone de l'accident : remblai plus haut et plus raide
  const cz = Math.exp(-((x - 8) ** 2 + (z + 34) ** 2) / (2 * 22 * 22));
  // talus : plat jusqu'à l'accotement, puis pente vers le terrain naturel
  const t = smoothstep(half + 1.9, half + 8.5 - 3.8 * cz, d);
  let top = ROAD.y - 0.06;
  // bourrelet de neige laissé par le chasse-neige
  top += 0.32 * Math.exp(-((d - (half + 1.35)) ** 2) / (2 * 0.45 * 0.45)) * (0.75 + 0.25 * n2(x / 9, z / 9));
  // pente du talus : mottes et ravines de neige
  const slope = t * (1 - t) * 4;
  const lumps = slope * (0.22 * n1(x / 1.3, z / 1.3) + 0.12 * n2(x / 0.6, z / 0.6));
  return lerp(top, base, t) + lumps;
}

// ------------------------------------------------------------ les maillages
function buildAxis(lo, hi, regions, growth = 0.065) {
  const step = x => {
    let s = 1e9;
    for (const [a, b, st] of regions) {
      const dist = x < a ? a - x : x > b ? x - b : 0;
      s = Math.min(s, st + growth * dist);
    }
    return s;
  };
  const out = [lo];
  let x = lo;
  while (x < hi) { x += step(x); out.push(Math.min(x, hi)); }
  return out;
}

const SNOW = new THREE.Color(0.80, 0.86, 0.98);

export function buildTerrain() {
  const xs = buildAxis(-2600, 2600, [[-28, 45, 0.45], [-140, 60, 2.2]]);
  const zs = buildAxis(-2600, 2600, [[-115, 25, 0.45], [25, 430, 1.5], [-260, -115, 2.5]]);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  const col = new Float32Array(nx * nz * 3);
  const c = new THREE.Color();
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j];
    const k = (j * nx + i) * 3;
    const h = H(x, z);
    pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
    // neige légèrement variée ; plus grise près de la route (neige repoussée)
    const d = roadDist(x, z);
    const v = 0.93 + 0.07 * n1(x / 30, z / 30);
    c.copy(SNOW).multiplyScalar(v);
    const dirt = Math.exp(-((d - ROAD.half - 1.0) ** 2) / 1.2) * 0.18;
    c.r -= dirt; c.g -= dirt * 0.9; c.b -= dirt * 0.8;
    col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let q = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c2 = a + nx, d2 = c2 + 1;
    idx[q++] = a; idx[q++] = c2; idx[q++] = b;
    idx[q++] = b; idx[q++] = c2; idx[q++] = d2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// Chaîne de montagnes en anneau, au-delà du plateau.
export function buildMountains() {
  const nA = 1024, nR = 110;
  const cx = 0, cz = -100;
  const pos = new Float32Array(nA * nR * 3), col = new Float32Array(nA * nR * 3);
  const rr = k => 2200 * Math.pow(10000 / 2200, k / (nR - 1));
  const ridged = (x, z) => {
    let a = 1, f = 1, s = 0, w = 1;
    for (let o = 0; o < 5; o++) {
      let n = 1 - Math.abs(n2(x * f + o * 7.1, z * f - o * 3.3));
      n *= n; n *= w; w = clamp(n * 1.6, 0, 1);
      s += n * a; a *= 0.5; f *= 2.1;
    }
    return s;
  };
  const tmp = [];
  for (let j = 0; j < nR; j++) {
    const r = rr(j);
    for (let i = 0; i < nA; i++) {
      const th = (i / nA) * Math.PI * 2;
      const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r;
      const mask = smoothstep(2200, 4200, r);
      // plus hautes au nord et à l'ouest (derrière le lac)
      const big = 0.55 + 0.35 * Math.sin(th + 2.3) + 0.25 * n1(th * 3, 1.7);
      const h = -40 + mask * (60 + 520 * big * ridged(x / 4200, z / 4200)) * (0.6 + 0.4 * smoothstep(4000, 9000, r));
      const k = (j * nA + i) * 3;
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      tmp.push(h);
    }
  }
  const idx = [];
  for (let j = 0; j < nR - 1; j++) for (let i = 0; i < nA; i++) {
    const i1 = (i + 1) % nA;
    const a = j * nA + i, b = j * nA + i1, c2 = (j + 1) * nA + i, d2 = (j + 1) * nA + i1;
    idx.push(a, b, c2, b, d2, c2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // couleur : neige sur les pentes douces, roche sombre sur les pentes raides
  const nrm = g.attributes.normal.array;
  for (let v = 0; v < nA * nR; v++) {
    const ny = nrm[v * 3 + 1];
    const rock = smoothstep(0.78, 0.6, ny);
    const s = lerp(0.85, 0.16, rock);
    col[v * 3] = s * 0.95; col[v * 3 + 1] = s * 0.98; col[v * 3 + 2] = s * 1.05;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Ruban de la route, avec coordonnées (latéral, longitudinal) en mètres.
export function buildRoad() {
  const pts = [];
  for (let s = 0; s <= ROAD.LEN; s += (s > ROAD.L0 - 40 && s < ROAD.L0 + ROAD.R * ROAD.PHI + 40) ? 0.5 : 2) pts.push(s);
  const W = 10;
  const pos = [], uv = [], idx = [];
  for (const s of pts) {
    const r = roadAt(s);
    for (let k = 0; k <= W; k++) {
      const u = -ROAD.half + (2 * ROAD.half * k) / W;
      // léger bombé
      const y = ROAD.y + 0.04 * (1 - (u / ROAD.half) ** 2);
      pos.push(r.x + r.rx * u, y, r.z + r.rz * u);
      uv.push(u, s);
    }
  }
  for (let j = 0; j < pts.length - 1; j++) for (let k = 0; k < W; k++) {
    const a = j * (W + 1) + k, b = a + 1, c2 = a + W + 1, d2 = c2 + 1;
    idx.push(a, b, c2, b, d2, c2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Jalons à neige : tous les 45 m, des deux côtés.
export function polePositions() {
  const out = [];
  const R = rng(7);
  for (let s = 10; s < ROAD.LEN; s += 45) {
    for (const side of [-1, 1]) {
      const r = roadAt(s + (R() - 0.5) * 2);
      const off = side * (ROAD.half + 0.75 + R() * 0.2);
      const x = r.x + r.rx * off, z = r.z + r.rz * off;
      out.push({ x, z, y: H(x, z) - 0.15, s, side, lean: (R() - 0.5) * 0.06, lean2: (R() - 0.5) * 0.06 });
    }
  }
  return out;
}

// Bosquets d'épicéas, loin de la route et du lac.
export function treePositions() {
  const R = rng(99);
  const out = [];
  let tries = 0;
  while (out.length < 1100 && tries < 200000) {
    tries++;
    const a = R() * Math.PI * 2, rad = 60 + Math.pow(R(), 0.7) * 1400;
    const x = 20 + Math.cos(a) * rad, z = -40 + Math.sin(a) * rad;
    const d = roadDist(x, z);
    if (d < 28) continue;
    if (lakeE(x, z) < 1.25) continue;
    // à l'écart de la zone de l'accident (vue dégagée)
    if (Math.hypot(x - 15, z + 50) < 70) continue;
    const m = f2(x / 160 + 40, z / 160 - 20, 3);
    if (m < 0.30 + R() * 0.25) continue;
    const h = 3.5 + R() * 7 * (0.6 + m);
    out.push({ x, z, y: H(x, z) - 0.2, h, r: h * (0.26 + R() * 0.06), rot: R() * 6.28 });
  }
  return out;
}

// Carte de hauteurs (texture) pour faire voler la neige au ras du sol.
export const HMAP = { x0: -220, z0: -260, w: 440, d: 740, nx: 440, nz: 740 };
export function buildHeightTexture() {
  const { x0, z0, w, d, nx, nz } = HMAP;
  const data = new Float32Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * w / nx, z = z0 + (j + 0.5) * d / nz;
    const k = (j * nx + i) * 4;
    const hh = Math.max(H(x, z), roadDist(x, z) < ROAD.half ? ROAD.y : -1e3);
    data[k] = hh; data[k + 1] = 0; data[k + 2] = 0; data[k + 3] = 1;
  }
  const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// Surface réellement roulable : asphalte (avec bombé) ou neige.
export function groundY(x, z) {
  const d = roadDist(x, z);
  if (d < ROAD.half) return ROAD.y + 0.04 * (1 - (d / ROAD.half) ** 2);
  return H(x, z);
}
export function onAsphalt(x, z) { return roadDist(x, z) < ROAD.half; }
