// world.js — pure logic (no three.js): noise, road, terrain, shared by browser and node.
// Everything in the film is generated from this code: no external asset of any kind.

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const smootherstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

// ---------- deterministic noise ----------
export function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
export function fbm(x, z, oct = 4, seed = 0) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f, z * f, seed + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return s / n; // 0..1
}
export function ridged(x, z, oct = 5, seed = 0) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(noise2(x * f, z * f, seed + i * 31) * 2 - 1);
    s += a * v * v; n += a; a *= 0.5; f *= 2.1;
  }
  return s / n;
}
// seeded rng
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- natural landscape (no road) ----------
// The landscape is defined relative to the road so the road always runs along a mountain flank.
const Yt = (x) => 92 - 0.04 * x + 3 * Math.sin(x * 0.013);      // road elevation as a function of x
let zRoadOfX = (x) => 0;                                          // replaced once the road exists
const C0 = 300 * smootherstep(140, -400, 0);
export function G(x, z) {
  const zl = z - zRoadOfX(x);
  const base = Yt(x);
  const near = 300 * smootherstep(140, -400, zl) - C0;
  const far = 520 * smootherstep(420, 1300, zl);
  const mUp = ridged(x * 0.0021 + 3, zl * 0.0021 - 7, 5, 11) * 210 * smoothstep(-60, -480, zl);
  const mFar = ridged(x * 0.0017 - 5, zl * 0.0017 + 2, 5, 21) * 420 * smoothstep(380, 1250, zl);
  const hills = 22 * fbm(x * 0.0055, z * 0.0055, 4, 5) + 7 * fbm(x * 0.022, z * 0.022, 3, 9);
  const floorV = 8 * fbm(x * 0.0018 + 10, z * 0.0018, 3, 3);
  return base + near + far + mUp + mFar + hills + floorV - 12;
}

// ---------- road ----------
const bump = (s, c, w) => Math.exp(-((s - c) * (s - c)) / (2 * w * w));
function curvature(s) {
  return 0.0070 * bump(s, -330, 38) - 0.0095 * bump(s, -255, 30) + 0.0080 * bump(s, -170, 32)
    - 0.0085 * bump(s, -98, 24) - 0.0150 * bump(s, 6, 23) + 0.0050 * bump(s, 130, 40) + 0.0012 * Math.sin(s * 0.011);
}

export const ROAD_HALF = 3.1;  // asphalt half width
export const RAIL_D = 4.35;    // lateral position of guard-rail
const STEP = 2;
const S0 = -1400, S1 = 1400;
const N = Math.round((S1 - S0) / STEP) + 1;
export const road = { S: new Float64Array(N), X: new Float64Array(N), Z: new Float64Array(N), Y: new Float64Array(N), TH: new Float64Array(N) };
(function buildRoad() {
  let th = 0.30, x = -60, z = -20; // calibrated below so that s=0 is at (0,0)
  const idx0 = Math.round((0 - S0) / STEP);
  // integrate relative to s=0 point so that s=0 maps to world origin
  const th_arr = new Float64Array(N);
  let t = 0.0;
  for (let i = 0; i < N; i++) {
    const s = S0 + i * STEP;
    th_arr[i] = t;
    t += curvature(s) * STEP;
  }
  // normalise heading so that th(s=-30) = 0.10
  const iN = Math.round((-30 - S0) / STEP); const off = 0.10 - th_arr[iN];
  for (let i = 0; i < N; i++) th_arr[i] += off;
  const X = road.X, Z = road.Z;
  X[idx0] = 0; Z[idx0] = 0;
  for (let i = idx0 + 1; i < N; i++) { X[i] = X[i - 1] + Math.cos(th_arr[i - 1]) * STEP; Z[i] = Z[i - 1] + Math.sin(th_arr[i - 1]) * STEP; }
  for (let i = idx0 - 1; i >= 0; i--) { X[i] = X[i + 1] - Math.cos(th_arr[i]) * STEP; Z[i] = Z[i + 1] - Math.sin(th_arr[i]) * STEP; }
  for (let i = 0; i < N; i++) { road.S[i] = S0 + i * STEP; road.TH[i] = th_arr[i]; road.Y[i] = Yt(X[i]); }
  zRoadOfX = (x) => {
    if (x <= X[0]) return Z[0] + (x - X[0]) * Math.tan(th_arr[0]);
    if (x >= X[N - 1]) return Z[N - 1] + (x - X[N - 1]) * Math.tan(th_arr[N - 1]);
    let lo = 0, hi = N - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (X[mid] <= x) lo = mid; else hi = mid; }
    const u = (x - X[lo]) / (X[hi] - X[lo]);
    return Z[lo] + (Z[hi] - Z[lo]) * u;
  };
})();
export function roadAt(s) {
  const f = (s - S0) / STEP;
  const i = clamp(Math.floor(f), 0, N - 2), u = clamp(f - i, 0, 1);
  const th = lerp(road.TH[i], road.TH[i + 1], u);
  return { x: lerp(road.X[i], road.X[i + 1], u), z: lerp(road.Z[i], road.Z[i + 1], u), y: lerp(road.Y[i], road.Y[i + 1], u), th, tx: Math.cos(th), tz: Math.sin(th), rx: -Math.sin(th), rz: Math.cos(th) };
}
// world position at road station s and lateral offset d (+ = right/cliff side)
export function roadPoint(s, d, out = {}) {
  const r = roadAt(s);
  out.x = r.x + r.rx * d; out.z = r.z + r.rz * d; out.y = r.y; out.th = r.th; out.s = s;
  return out;
}
// nearest road info for a world point
export function roadQuery(x, z, out = {}) {
  let best = 1e18, bi = 0;
  for (let i = 0; i < N; i += 4) {
    const dx = x - road.X[i], dz = z - road.Z[i];
    const d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; bi = i; }
  }
  let lo = Math.max(0, bi - 4), hi = Math.min(N - 1, bi + 4);
  best = 1e18;
  for (let i = lo; i <= hi; i++) {
    const dx = x - road.X[i], dz = z - road.Z[i];
    const d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; bi = i; }
  }
  // project to adjacent segments
  let bs = road.S[bi], bd2 = best, bd = Math.sqrt(best);
  for (const j of [bi - 1, bi]) {
    if (j < 0 || j >= N - 1) continue;
    const ax = road.X[j], az = road.Z[j], bx = road.X[j + 1], bz = road.Z[j + 1];
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
    const u = clamp(((x - ax) * ex + (z - az) * ez) / L2, 0, 1);
    const px = ax + ex * u, pz = az + ez * u;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 <= bd2) { bd2 = d2; bs = road.S[j] + u * STEP; const cross = ex * (z - az) - ez * (x - ax); bd = Math.sqrt(d2) * (cross >= 0 ? 1 : -1); }
  }
  out.s = bs; out.d = bd;
  out.y = lerp(road.Y[Math.floor((bs - S0) / STEP)], road.Y[Math.min(N - 1, Math.floor((bs - S0) / STEP) + 1)], ((bs - S0) / STEP) % 1);
  return out;
}

// ---------- terrain including road, embankment and meadow ----------
const _q = {};
export function roadMask(d) { return 1 - smoothstep(ROAD_HALF + 1.2, ROAD_HALF + 2.6, Math.abs(d)); }
export function terrainH(x, z) {
  roadQuery(x, z, _q);
  const d = _q.d, yc = _q.y;
  const g = G(x, z);
  const ad = Math.abs(d);
  // detail noise, damped near the road
  const det = (fbm(x * 0.03, z * 0.03, 3, 41) - 0.5) * 7 + (fbm(x * 0.13, z * 0.13, 2, 43) - 0.5) * 1.3;
  const detW = smoothstep(7, 45, ad);
  let h;
  if (d <= 0) {
    // hillside, cut slope
    const cut = yc + Math.max(0, -d - 5.2) * 0.62;
    h = lerp(cut, g, smoothstep(18, 120, -d));
    h += det * detW;
    if (-d < 5.2) h = yc;
  } else {
    // embankment dropping to a meadow
    const drop = 13.5 * smootherstep(5.6, 27, d);
    const meadow = yc - drop - 0.05 * Math.max(0, d - 27);
    h = lerp(meadow, g, smoothstep(55, 340, d));
    h += det * 0.35 * detW * smoothstep(20, 80, d) + (fbm(x * 0.05, z * 0.05, 2, 77) - 0.5) * 1.1 * smoothstep(24, 40, d) * (1 - smoothstep(60, 200, d));
    if (d < 5.6) h = yc;
  }
  return h;
}
export function terrainNormal(x, z, out = [0, 1, 0]) {
  const e = 0.6;
  const hx = terrainH(x + e, z) - terrainH(x - e, z);
  const hz = terrainH(x, z + e) - terrainH(x, z - e);
  const nx = -hx / (2 * e), nz = -hz / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  out[0] = nx / l; out[1] = 1 / l; out[2] = nz / l;
  return out;
}
// height used by physics: asphalt sits 0.02 above plateau
export function groundH(x, z) {
  roadQuery(x, z, _q);
  const h = terrainH(x, z);
  return h;
}
