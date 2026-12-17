// World layout: road centerline, ground height function, key directions.
// Pure JS (three.js math only) so the node-side simulation shares it exactly.
import * as THREE from 'three';
import { fbm2, noise2, smoothstep, clamp, lerp } from '../lib/rng.js';

// --- Directions ------------------------------------------------------------
// The sun has just set behind the western horizon (-Z). Twilight glow there.
export const SUN_DIR = new THREE.Vector3(0.18, -0.10, -1).normalize();

// --- Road ------------------------------------------------------------------
// The car drives from +X toward -X, then the road bends gently left (+Z).
const CTRL = [
  [5200, 0], [3000, 0], [1500, 0], [700, 2], [300, 1], [120, 0], [40, 3],
  [-40, 14], [-120, 38], [-200, 74], [-290, 128], [-420, 222], [-800, 520],
  [-1600, 1180], [-3200, 2500],
];

function buildRoad() {
  const pts = CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const approxLen = curve.getLength();
  const n = Math.ceil(approxLen / 0.5);
  const P = curve.getSpacedPoints(n);
  const xs = new Float64Array(P.length), zs = new Float64Array(P.length), ss = new Float64Array(P.length);
  let acc = 0;
  for (let i = 0; i < P.length; i++) {
    if (i > 0) acc += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
    xs[i] = P[i].x; zs[i] = P[i].z; ss[i] = acc;
  }
  const length = acc;
  // Spatial hash of samples for closest-point queries.
  const CELL = 25;
  const grid = new Map();
  for (let i = 0; i < P.length; i++) {
    const k = Math.floor(xs[i] / CELL) + ',' + Math.floor(zs[i] / CELL);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  function indexAt(s) {
    s = clamp(s, 0, length);
    let lo = 0, hi = ss.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] <= s) lo = m; else hi = m; }
    return [lo, hi, (s - ss[lo]) / Math.max(1e-9, ss[hi] - ss[lo])];
  }
  const road = {
    length,
    point(s) { const [a, b, t] = indexAt(s); return { x: lerp(xs[a], xs[b], t), z: lerp(zs[a], zs[b], t) }; },
    tangent(s) {
      const [a, b] = indexAt(s);
      const i0 = Math.max(0, a - 2), i1 = Math.min(xs.length - 1, b + 2);
      const dx = xs[i1] - xs[i0], dz = zs[i1] - zs[i0]; const l = Math.hypot(dx, dz);
      return { x: dx / l, z: dz / l };
    },
    // Closest point: returns arc length s and signed lateral offset d (d>0 = left of travel, i.e. +Z side).
    closest(x, z, maxDist = 60) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      const r = Math.ceil(maxDist / CELL);
      let best = -1, bd = Infinity;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const arr = grid.get((cx + i) + ',' + (cz + j)); if (!arr) continue;
        for (const k of arr) { const d = (xs[k] - x) ** 2 + (zs[k] - z) ** 2; if (d < bd) { bd = d; best = k; } }
      }
      if (best < 0) return null;
      // refine on the segment
      const k0 = Math.max(0, best - 1), k1 = Math.min(xs.length - 1, best + 1);
      let bs = ss[best], bdist = Math.sqrt(bd), bx = xs[best], bz = zs[best];
      for (const [a, b] of [[k0, best], [best, k1]]) {
        if (a === b) continue;
        const ex = xs[b] - xs[a], ez = zs[b] - zs[a]; const L2 = ex * ex + ez * ez;
        const t = clamp(((x - xs[a]) * ex + (z - zs[a]) * ez) / L2, 0, 1);
        const px = xs[a] + ex * t, pz = zs[a] + ez * t; const dd = Math.hypot(x - px, z - pz);
        if (dd < bdist) { bdist = dd; bs = ss[a] + t * Math.sqrt(L2); bx = px; bz = pz; }
      }
      const tg = road.tangent(bs);
      // left of travel direction = (tz, -tx)?  travel t=(tx,tz); up=y; left = up x t = (tz, 0, -tx)
      const lx = tg.z, lz = -tg.x;
      const side = Math.sign((x - bx) * lx + (z - bz) * lz) || 1;
      return { s: bs, d: side * bdist, px: bx, pz: bz };
    },
  };
  return road;
}
export const ROAD = buildRoad();
export const ROAD_HALF = 3.9;      // paved half width (m)
export const ROAD_RAISE = 0.42;    // roadbed above surrounding ground

// --- Ground ----------------------------------------------------------------
function desertBase(x, z) {
  let h = 1.6 * fbm2(x / 300, z / 300, 4, 11) + 0.45 * fbm2(x / 52, z / 52, 3, 23) + 0.06 * noise2(x / 6.5, z / 6.5, 31);
  const r = Math.hypot(x - 100, z);
  // rolling hills in the middle distance
  h += smoothstep(500, 1800, r) * (18 * (fbm2(x / 900, z / 900, 4, 41) + 0.35));
  // mesas and buttes far away
  const m = fbm2(x / 2300 + 7.3, z / 2300 - 2.1, 5, 57);
  const plateau = smoothstep(0.16, 0.235, m) * smoothstep(1700, 2900, r);
  const capH = 150 + 90 * fbm2(x / 1400, z / 1400, 3, 61);
  h += plateau * capH * (1 + 0.04 * noise2(x / 120, z / 120, 71));
  const b = fbm2(x / 900 - 3.7, z / 900 + 5.1, 4, 83);
  h += smoothstep(0.30, 0.36, b) * smoothstep(1200, 2200, r) * 70;
  // far mountain range
  const mr = smoothstep(6500, 11000, r);
  if (mr > 0) {
    const rid = 1 - Math.abs(noise2(x / 2600, z / 2600, 97));
    h += mr * (420 * rid * rid + 260 * fbm2(x / 1700, z / 1700, 4, 101));
  }
  return h;
}

// Road elevation follows a heavily smoothed base along its length.
const ROAD_ELEV = (() => {
  const N = Math.ceil(ROAD.length / 4);
  const raw = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) { const p = ROAD.point(i * 4); raw[i] = desertBase(p.x, p.z); }
  const out = new Float64Array(N + 1); const W = 30;
  for (let i = 0; i <= N; i++) {
    let s = 0, w = 0;
    for (let k = -W; k <= W; k++) { const j = clamp(i + k, 0, N); const g = Math.exp(-(k * k) / (2 * (W / 2.5) ** 2)); s += raw[j] * g; w += g; }
    out[i] = s / w;
  }
  return out;
})();
export function roadElevation(s) {
  const f = clamp(s / 4, 0, ROAD_ELEV.length - 1); const i = Math.floor(f); const t = f - i;
  return lerp(ROAD_ELEV[i], ROAD_ELEV[Math.min(i + 1, ROAD_ELEV.length - 1)], t) + ROAD_RAISE;
}

// Ground height everywhere. `onRoad` info is optional output.
export function groundHeight(x, z, info) {
  const base = desertBase(x, z);
  const c = ROAD.closest(x, z, 40);
  if (!c) { if (info) { info.road = 0; info.d = 1e9; } return base; }
  const ad = Math.abs(c.d);
  const re = roadElevation(c.s);
  // embankment: flat paved + gravel shoulder, then slope down to the desert
  const w = 1 - smoothstep(ROAD_HALF + 0.7, ROAD_HALF + 4.2, ad);
  if (info) { info.road = ad < ROAD_HALF ? 1 : 0; info.d = c.d; info.s = c.s; }
  const shoulderDrop = smoothstep(ROAD_HALF, ROAD_HALF + 0.6, ad) * 0.06;
  return lerp(base, re - shoulderDrop, w);
}

// Key places
export const CRASH_S = (() => { // arc length nearest to x=20 on the road
  let best = 0, bd = 1e9;
  for (let s = 0; s < ROAD.length; s += 1) { const p = ROAD.point(s); const d = Math.abs(p.x - 20); if (d < bd) { bd = d; best = s; } }
  return best;
})();
