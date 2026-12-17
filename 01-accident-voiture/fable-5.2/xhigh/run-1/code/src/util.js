// Outils : hasard déterministe, bruit, interpolation.
// Tout le film est une fonction pure du temps : aucun Math.random(), aucun état caché.

export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sat = (x) => clamp(x, 0, 1);
export function smoothstep(a, b, x) {
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export function smootherstep(a, b, x) {
  const t = sat((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
}
export const remap = (x, a, b, c, d) => c + (d - c) * sat((x - a) / (b - a));
export const easeOut = (t) => 1 - Math.pow(1 - sat(t), 3);
export const easeIn = (t) => Math.pow(sat(t), 3);
export const easeInOut = (t) => {
  t = sat(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};

// --- Bruit de gradient 2D (Perlin) à table de permutation déterministe
const PERM = new Uint8Array(512);
{
  const r = rng(1337);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const G2 = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const g = (ix, iy, dx, dy) => {
    const v = G2[PERM[PERM[ix] + iy] & 7];
    return v[0] * dx + v[1] * dy;
  };
  const u = fade(xf), v = fade(yf);
  const a = g(X, Y, xf, yf), b = g(X + 1, Y, xf - 1, yf);
  const c = g(X, Y + 1, xf, yf - 1), d = g(X + 1, Y + 1, xf - 1, yf - 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 1.4142; // ≈ [-1, 1]
}

export function fbm(x, y, oct = 4, lac = 2.03, gain = 0.5) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x * f + i * 17.3, y * f - i * 9.1);
    n += a; a *= gain; f *= lac;
  }
  return s / n;
}

// bruit 1D lisse (tremblement de caméra, suspension…)
export function noise1(t, seed = 0) {
  return noise2(t, seed * 37.17 + 11.5);
}

// hachage entier → [0,1)
export function hash1(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
export function hash2(i, j) { return hash1(Math.imul(i | 0, 73856093) ^ Math.imul(j | 0, 19349663)); }
