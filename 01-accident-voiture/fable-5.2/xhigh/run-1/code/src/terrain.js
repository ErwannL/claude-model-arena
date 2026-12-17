// Relief, route et maillages du terrain. Tout est analytique : heightAt(x, z) sert autant
// au maillage qu'à la physique de la voiture et au placement de la végétation.
// Repère : x = est, y = haut, z = sud. Le lac est à l'ouest, la voiture roule vers le nord (-z).
import * as THREE from 'three';
import { clamp, lerp, sat, smoothstep, fbm, noise2, hash2, hash1 } from './util.js';

export const ROAD_HALF = 3.3;   // demi-largeur de l'asphalte
export const SHOULDER = 5.0;    // bord extérieur de l'accotement
const FILL = 0.74, CUT = 0.85;   // pentes des talus (remblai / déblai)

// ---------------------------------------------------------------- profil ouest → est
const PROFILE = [[-9000, -10], [-900, -10], [-640, -6], [-470, 0], [-250, 30], [0, 66], [300, 124], [700, 196], [1500, 240], [4000, 320]];
const PM = (() => {
  const n = PROFILE.length, m = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const s0 = (PROFILE[i][1] - PROFILE[i - 1][1]) / (PROFILE[i][0] - PROFILE[i - 1][0]);
    const s1 = (PROFILE[i + 1][1] - PROFILE[i][1]) / (PROFILE[i + 1][0] - PROFILE[i][0]);
    m[i] = s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1);
  }
  return m;
})();
function profile(u) {
  const n = PROFILE.length;
  if (u <= PROFILE[0][0]) return PROFILE[0][1];
  if (u >= PROFILE[n - 1][0]) return PROFILE[n - 1][1];
  let i = 0;
  while (u > PROFILE[i + 1][0]) i++;
  const x0 = PROFILE[i][0], x1 = PROFILE[i + 1][0], h = x1 - x0, t = (u - x0) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * PROFILE[i][1] + (t3 - 2 * t2 + t) * h * PM[i] + (-2 * t3 + 3 * t2) * PROFILE[i + 1][1] + (t3 - t2) * h * PM[i + 1];
}
const ridge = (x, z) => { const n = 1 - Math.abs(fbm(x, z, 4)); return n * n; };

// ---------------------------------------------------------------- champ de lavande (le « théâtre »)
// Un replat en pente douce au nord du virage : c'est là que la voiture retombe.
// Une combe en pente douce au nord-est du virage : c'est là que la voiture retombe.
export const FIELD = { y0: 65.4, z0: 0, sz: 0.03, sx: 0.028, drop: 4.8 };   // y0 est recalé sur la route plus bas
export function fieldMask(x, z) {
  const mx = smoothstep(-52, -22, x) * (1 - smoothstep(118, 155, x));
  const zs = lerp(-22, 8, smoothstep(-6, 10, x));          // limite sud : la route, à l'ouest du virage
  const mz = smoothstep(-205, -168, z) * (1 - smoothstep(zs, zs + 18, z));
  return mx * mz;
}
function fieldPlane(x, z) {
  return FIELD.y0 + FIELD.sz * (z - FIELD.z0) + FIELD.sx * x + 0.3 * fbm(x / 23, z / 23, 2);
}

export function baseHeight(x, z) {
  const u = x + 150 * noise2(z / 760, 3.1) + 55 * noise2(z / 240, 8.7);
  let h = profile(u);
  const g = smoothstep(-470, 220, u);
  h += (5 + 30 * g) * fbm(x / 540 + 4.2, z / 540 - 1.3, 4);
  h += 2.4 * g * fbm(x / 70, z / 70, 3);
  // île
  { const dx = x + 1500, dz = z + 520; h += 46 * Math.exp(-(dx * dx + dz * dz * 1.6) / (190 * 190)); }
  // montagnes de l'autre rive, et fermeture du lac au nord et au sud
  const mw = smoothstep(-3300, -6400, x);
  if (mw > 0) h += mw * (190 + 300 * ridge(x / 2100 + 7, z / 2100));
  const mz = smoothstep(2600, 5600, Math.abs(z - 200));
  if (mz > 0) h += mz * (150 + 260 * ridge(x / 1900 - 3, z / 1900 + 5));
  const m = fieldMask(x, z);
  if (m > 0) h = lerp(h, fieldPlane(x, z), m);
  return h;
}

// ---------------------------------------------------------------- route
const ROAD_XZ = [
  [80, 880], [58, 760], [30, 640], [20, 540], [-10, 450], [9, 360], [-5, 270], [1, 190], [0, 110],
  [0, 40], [-2.6, 13], [-12.5, -7], [-31, -16], [-56, -18.5], [-95, -27], [-150, -52], [-205, -95], [-250, -160], [-270, -240],
];
export const road = (() => {
  const curve = new THREE.CatmullRomCurve3(ROAD_XZ.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const len = curve.getLength();
  const n = Math.round(len);            // ≈ 1 échantillon par mètre
  const pts = curve.getSpacedPoints(n);
  const ds = len / n;
  const sx = new Float32Array(n + 1), sz = new Float32Array(n + 1), sy = new Float32Array(n + 1);
  const tx = new Float32Array(n + 1), tz = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) { sx[i] = pts[i].x; sz[i] = pts[i].z; }
  for (let i = 0; i <= n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n, i + 1);
    const dx = sx[b] - sx[a], dz = sz[b] - sz[a], l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l;
  }
  // altitude : terrain naturel lissé le long du tracé, légèrement relevé
  const raw = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) raw[i] = baseHeightNoField(sx[i], sz[i]);
  const R = 70;
  for (let i = 0; i <= n; i++) {
    let s = 0, w = 0;
    for (let k = -R; k <= R; k += 2) {
      const j = clamp(i + k, 0, n), ww = Math.exp(-(k * k) / (2 * 30 * 30));
      s += raw[j] * ww; w += ww;
    }
    sy[i] = s / w + 0.9;
  }
  // index spatial
  const CELL = 12, grid = new Map();
  for (let i = 0; i <= n; i++) {
    const k = (Math.floor(sx[i] / CELL) + 4096) * 8192 + (Math.floor(sz[i] / CELL) + 4096);
    let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i);
  }
  return { n, ds, len, sx, sy, sz, tx, tz, CELL, grid };
})();

// le fond de la combe est calé à `drop` mètres sous la chaussée, au droit du virage
{ let i = 0; while (i < road.n && !(road.sz[i] >= 8 && road.sz[i + 1] < 8)) i++; FIELD.y0 = road.sy[i] - FIELD.drop; }

function baseHeightNoField(x, z) {
  const u = x + 150 * noise2(z / 760, 3.1) + 55 * noise2(z / 240, 8.7);
  const g = smoothstep(-470, 220, u);
  return profile(u) + (5 + 30 * g) * fbm(x / 540 + 4.2, z / 540 - 1.3, 4);
}

const _nr = { d: Infinity, s: 0, y: 0, side: 0, tx: 0, tz: 0, px: 0, pz: 0 };
// Point de la route le plus proche. side > 0 : à droite du sens de marche.
export function nearestRoad(x, z, out = _nr) {
  const { CELL, grid, sx, sz, sy, tx, tz, n, ds } = road;
  const cx = Math.floor(x / CELL) + 4096, cz = Math.floor(z / CELL) + 4096;
  let best = 1e18, bi = -1;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const a = grid.get((cx + i) * 8192 + (cz + j));
    if (!a) continue;
    for (let k = 0; k < a.length; k++) {
      const q = a[k], dx = x - sx[q], dz = z - sz[q], d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = q; }
    }
  }
  if (bi < 0) { out.d = Infinity; return out; }
  let bd = 1e18, bs = 0, by = 0, bpx = 0, bpz = 0, bseg = bi;
  for (let q = Math.max(0, bi - 1); q <= Math.min(n - 1, bi); q++) {
    const ax = sx[q], az = sz[q], ex = sx[q + 1] - ax, ez = sz[q + 1] - az;
    const t = sat(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez));
    const px = ax + ex * t, pz = az + ez * t, d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < bd) { bd = d; bs = (q + t) * ds; by = lerp(sy[q], sy[q + 1], t); bpx = px; bpz = pz; bseg = q; }
  }
  out.d = Math.sqrt(bd); out.s = bs; out.y = by; out.px = bpx; out.pz = bpz;
  out.tx = tx[bseg]; out.tz = tz[bseg];
  out.side = (out.tx * (z - bpz) - out.tz * (x - bpx)) >= 0 ? 1 : -1;
  return out;
}

// Position sur la route à l'abscisse s, décalée de `off` vers la droite.
export function roadPoint(s, off = 0, out = new THREE.Vector3()) {
  const { n, ds, sx, sy, sz, tx, tz } = road;
  const f = clamp(s / ds, 0, n - 1e-4), i = Math.floor(f), t = f - i;
  const txx = lerp(tx[i], tx[i + 1], t), tzz = lerp(tz[i], tz[i + 1], t);
  out.set(lerp(sx[i], sx[i + 1], t) - tzz * off, lerp(sy[i], sy[i + 1], t), lerp(sz[i], sz[i + 1], t) + txx * off);
  out.tx = txx; out.tz = tzz;
  return out;
}
// abscisse curviligne du point de la route le plus proche de (x,z)
export function roadS(x, z) { return nearestRoad(x, z).s; }

const _h = { d: 0, s: 0, y: 0, side: 0 };
// La route est posée sur une plate-forme : remblai côté aval, déblai côté amont, à pente
// constante — d'où une arête franche au bord de l'accotement. `widen` élargit la plate-forme
// pour les grilles grossières des lointains.
export function heightAt(x, z, widen = 0) {
  const h = baseHeight(x, z);
  const r = nearestRoad(x, z, _h);
  if (r.d === Infinity) return h;
  const t = Math.max(0, r.d - SHOULDER - widen), k = widen ? 0.45 : 1;
  return Math.min(Math.max(h, r.y - 0.07 - FILL * k * t), r.y - 0.07 + CUT * k * t);
}
export function normalAt(x, z, out = new THREE.Vector3(), e = 0.6) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// ---------------------------------------------------------------- parcelles (damier de champs)
const _f = { id: 0, edge: 0, type: 0 };
export function fieldAt(x, z, out = _f) {
  const S = 135, gx = Math.floor(x / S), gz = Math.floor(z / S);
  let d1 = 1e9, d2 = 1e9, id = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = gx + i, b = gz + j;
    const px = (a + 0.12 + 0.76 * hash2(a, b)) * S, pz = (b + 0.12 + 0.76 * hash2(b + 91, a + 37)) * S;
    const d = Math.hypot(x - px, z - pz);
    if (d < d1) { d2 = d1; d1 = d; id = a * 7919 + b * 104729; } else if (d < d2) d2 = d;
  }
  out.id = id; out.edge = (d2 - d1) * 0.5;
  const r = hash1(id);
  out.type = r < 0.34 ? 0 : r < 0.52 ? 1 : r < 0.66 ? 2 : r < 0.82 ? 3 : 4; // blé, pré, lavande, labour, chaume
  return out;
}
// 0 = nature sauvage, 1 = terres cultivées
export function farmland(x, z, h) {
  const u = x + 150 * noise2(z / 760, 3.1);
  return smoothstep(-455, -405, u) * (1 - smoothstep(170, 330, u)) * smoothstep(-0.25, 0.15, fbm(x / 420 - 9, z / 420 + 2, 2) + 0.25) * smoothstep(3200, 2400, Math.abs(z - 200));
}

// ---------------------------------------------------------------- couleurs (sRGB → linéaire)
const col = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const PAL = {
  grassDry: col(0xb59a4c), grassGreen: col(0x6f8436), grassDark: col(0x4c6a2c), rock: col(0x9a8468), sand: col(0xc9b383),
  wet: col(0x6e6248), wheat: col(0xd9b65a), pasture: col(0x7d9440), lavender: col(0x7a5fa8), plough: col(0xa9795a),
  stubble: col(0xd8c684), soil: col(0xa98f6a), gravel: col(0xa79a80), hedge: col(0x445c2a), scree: col(0x8d8474),
};
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const _fc = { id: 0, edge: 0, type: 0 }, _rc = { d: 0 };
export function terrainColor(x, z, h, ny) {
  let c = mix3(PAL.grassDry, PAL.grassGreen, smoothstep(-0.35, 0.45, fbm(x / 130, z / 130, 3) + 0.25 * noise2(x / 17, z / 17)));
  c = mix3(c, PAL.grassDark, smoothstep(0.1, 0.6, fbm(x / 300 + 40, z / 300, 2)) * 0.6);
  const fl = farmland(x, z, h);
  if (fl > 0.02) {
    const f = fieldAt(x, z, _fc);
    const tcol = [PAL.wheat, PAL.pasture, PAL.lavender, PAL.plough, PAL.stubble][f.type];
    const tint = 0.86 + 0.28 * hash1(f.id + 5);
    let fcx = [tcol[0] * tint, tcol[1] * tint, tcol[2] * tint];
    if (f.type === 2) fcx = mix3(fcx, PAL.soil, 0.25);
    fcx = mix3(PAL.hedge, fcx, smoothstep(1.5, 5.5, f.edge));
    c = mix3(c, fcx, fl * smoothstep(0.02, 0.5, fl));
  }
  const slope = 1 - ny;
  c = mix3(c, PAL.rock, smoothstep(0.16, 0.34, slope) * 0.85);
  if (h > 250) c = mix3(c, PAL.scree, smoothstep(250, 420, h) * 0.7);
  c = mix3(c, PAL.sand, 1 - smoothstep(1.0, 5.0, h));
  c = mix3(c, PAL.wet, 1 - smoothstep(0.0, 0.9, h));
  const fm = fieldMask(x, z);
  if (fm > 0.3) c = mix3(c, PAL.soil, smoothstep(0.3, 0.75, fm) * (0.9 + 0.1 * noise2(x / 3, z / 3)));
  const r = nearestRoad(x, z, _rc);
  if (r.d < 9) c = mix3(PAL.gravel, c, smoothstep(4.2, 8.5, r.d + 1.2 * noise2(x / 5, z / 5)));
  return c;
}

// ---------------------------------------------------------------- maillages
// Trois grilles emboîtées (1,6 m / 9 m / 70 m). Géométrie non indexée : une couleur et une
// normale par triangle, pour l'aspect « papier plié ».
function buildGrid({ x0, x1, z0, z1, cell, hole, sink = 0, material, chunks = 1, widen = 0 }) {
  const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
  const W = nx + 1, H = nz + 1;
  const px = new Float32Array(W * H), py = new Float32Array(W * H), pz = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, border = i === 0 || j === 0 || i === nx || j === nz;
    let x = x0 + (i / nx) * (x1 - x0), z = z0 + (j / nz) * (z1 - z0);
    if (!border) { x += (hash2(i * 3 + 1, j * 5 + cell) - 0.5) * cell * 0.5; z += (hash2(j * 7 + 3, i * 11 + cell) - 0.5) * cell * 0.5; }
    let y = heightAt(x, z, widen);
    if (hole && x > hole.x0 && x < hole.x1 && z > hole.z0 && z < hole.z1) y -= sink;
    px[k] = x; py[k] = y; pz[k] = z;
  }
  const group = new THREE.Group();
  const cw = Math.ceil(nx / chunks), ch = Math.ceil(nz / chunks);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nrm = new THREE.Vector3();
  for (let cj = 0; cj < chunks; cj++) for (let ci = 0; ci < chunks; ci++) {
    const pos = [], colr = [], nor = [];
    for (let j = cj * ch; j < Math.min(nz, (cj + 1) * ch); j++) for (let i = ci * cw; i < Math.min(nx, (ci + 1) * cw); i++) {
      if (hole) {
        const ccx = x0 + ((i + 0.5) / nx) * (x1 - x0), ccz = z0 + ((j + 0.5) / nz) * (z1 - z0);
        if (ccx > hole.x0 + cell * 1.5 && ccx < hole.x1 - cell * 1.5 && ccz > hole.z0 + cell * 1.5 && ccz < hole.z1 - cell * 1.5) continue;
      }
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      const tris = (i + j) & 1 ? [[a, c, b], [b, c, d]] : [[a, c, d], [a, d, b]];
      for (const t of tris) {
        e1.set(px[t[1]] - px[t[0]], py[t[1]] - py[t[0]], pz[t[1]] - pz[t[0]]);
        e2.set(px[t[2]] - px[t[0]], py[t[2]] - py[t[0]], pz[t[2]] - pz[t[0]]);
        nrm.crossVectors(e1, e2).normalize();
        const mx = (px[t[0]] + px[t[1]] + px[t[2]]) / 3, mz = (pz[t[0]] + pz[t[1]] + pz[t[2]]) / 3, my = (py[t[0]] + py[t[1]] + py[t[2]]) / 3;
        const cc = terrainColor(mx, mz, my, nrm.y);
        const j2 = 0.94 + 0.12 * hash2(a * 3 + t[1], t[2]);
        for (let q = 0; q < 3; q++) {
          pos.push(px[t[q]], py[t[q]], pz[t[q]]);
          nor.push(nrm.x, nrm.y, nrm.z);
          colr.push(cc[0] * j2, cc[1] * j2, cc[2] * j2);
        }
      }
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true; m.castShadow = true;
    group.add(m);
  }
  return group;
}

export const L0 = { x0: -130, x1: 150, z0: -200, z1: 420 };
export const L1 = { x0: -1150, x1: 1010, z0: -1300, z1: 1400 };
const L2 = { x0: -9800, x1: 3800, z0: -7000, z1: 7400 };

export function buildTerrain(material) {
  const g = new THREE.Group();
  g.add(buildGrid({ ...L0, cell: 1.6, material, chunks: 4 }));
  g.add(buildGrid({ ...L1, cell: 9, hole: L0, sink: 0.6, material, chunks: 6, widen: 7 }));
  const far = buildGrid({ ...L2, cell: 80, hole: L1, sink: 9, material, chunks: 4 });
  far.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  g.add(far);
  return g;
}

// ---------------------------------------------------------------- ruban de route
// Asphalte, accotement, lignes blanches : des rubans posés sur le terrain aplani.
export function buildRoad(mats) {
  const { n, sx, sy, sz, tx, tz, ds } = road;
  const group = new THREE.Group();
  const ribbon = (offA, offB, lift, mat, opt = {}) => {
    const pos = [], nor = [], idx = [], uv = [];
    const step = opt.step || 2;
    let k = 0;
    for (let i = 0; i <= n; i += step) {
      const s = i * ds;
      if (opt.dash) { /* géré plus bas */ }
      const la = typeof lift === 'function' ? lift(0) : lift, lb = typeof lift === 'function' ? lift(1) : lift;
      pos.push(sx[i] - tz[i] * offA, sy[i] + la, sz[i] + tx[i] * offA, sx[i] - tz[i] * offB, sy[i] + lb, sz[i] + tx[i] * offB);
      nor.push(0, 1, 0, 0, 1, 0);
      uv.push(0, s, 1, s);
      if (i + step <= n) {
        const on = !opt.dash || (Math.floor(s / opt.dash) % 2 === 0);
        if (on) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      k += 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.renderOrder = opt.order || 0;
    group.add(m);
    return m;
  };
  ribbon(-SHOULDER - 0.4, SHOULDER + 0.4, (e) => -0.03, mats.shoulder, { order: 1 });
  ribbon(-ROAD_HALF, ROAD_HALF, 0.0, mats.asphalt, { order: 2, step: 1 });
  ribbon(-ROAD_HALF + 0.18, -ROAD_HALF + 0.33, 0.012, mats.line, { order: 3, step: 1 });
  ribbon(ROAD_HALF - 0.33, ROAD_HALF - 0.18, 0.012, mats.line, { order: 3, step: 1 });
  ribbon(-0.07, 0.07, 0.012, mats.line, { order: 3, step: 1, dash: 3 });
  return group;
}

// abscisse s de la route à la latitude z (partie nord-sud du tracé)
export function sAtZ(z) {
  const { n, sz, ds } = road;
  for (let i = 0; i < n; i++) if (sz[i] >= z && sz[i + 1] < z) return (i + (sz[i] - z) / (sz[i] - sz[i + 1])) * ds;
  return 0;
}

// Sol « physique » : comme heightAt, mais avec la vraie surface de la chaussée.
const _g = { d: 0, y: 0 };
export function groundAt(x, z) {
  const r = nearestRoad(x, z, _g);
  let h = baseHeight(x, z);
  if (r.d !== Infinity) { const t = Math.max(0, r.d - SHOULDER); h = Math.min(Math.max(h, r.y - 0.07 - FILL * t), r.y - 0.07 + CUT * t); }
  if (r.d < ROAD_HALF) return r.y;
  if (r.d < SHOULDER + 0.4) return Math.max(h, r.y - 0.03);
  return h;
}
