// math.js — vecteurs, matrices, bruit, interpolation. Aucune dépendance.

export const PI = Math.PI, TAU = Math.PI * 2, DEG = Math.PI / 180;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sat = x => Math.min(1, Math.max(0, x));
export const smooth = t => t * t * (3 - 2 * t);
export const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
export const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lstep = (a, b, x) => sat((x - a) / (b - a));
export const easeIn = t => t * t, easeOut = t => 1 - (1 - t) * (1 - t);
export const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
export const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
export const easeInCubic = t => t * t * t;
export const fract = x => x - Math.floor(x);
export const mod = (x, m) => ((x % m) + m) % m;

// ---------- vec3 (tableaux [x,y,z]) ----------
export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const mulv = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const madd = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

// ---------- mat4 (Float32Array, colonnes) ----------
export function m4() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
export function m4mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
export function m4mulN(...ms) { let o = ms[0]; for (let i = 1; i < ms.length; i++) o = m4mul(o, ms[i]); return o; }
export function m4translate(x, y, z) { const m = m4(); m[12] = x; m[13] = y; m[14] = z; return m; }
export function m4scale(x, y = x, z = x) { const m = m4(); m[0] = x; m[5] = y; m[10] = z; return m; }
export function m4rotX(a) { const m = m4(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; }
export function m4rotY(a) { const m = m4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; }
export function m4rotZ(a) { const m = m4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; }
export function m4rotAxis(axis, a) {
  const [x, y, z] = norm(axis), c = Math.cos(a), s = Math.sin(a), t = 1 - c, m = m4();
  m[0] = t * x * x + c; m[1] = t * x * y + s * z; m[2] = t * x * z - s * y;
  m[4] = t * x * y - s * z; m[5] = t * y * y + c; m[6] = t * y * z + s * x;
  m[8] = t * x * z + s * y; m[9] = t * y * z - s * x; m[10] = t * z * z + c;
  return m;
}
export function m4fromBasis(x, y, z, p) {
  const m = m4();
  m[0] = x[0]; m[1] = x[1]; m[2] = x[2]; m[4] = y[0]; m[5] = y[1]; m[6] = y[2];
  m[8] = z[0]; m[9] = z[1]; m[10] = z[2]; m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
}
export function m4perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = 2 * far * near / (near - far);
  return m;
}
export function m4ortho(l, r, b, t, n, f) {
  const m = m4();
  m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
  m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n);
  return m;
}
export function m4lookAt(eye, target, up = [0, 1, 0]) {
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x), m = m4();
  m[0] = x[0]; m[4] = x[1]; m[8] = x[2]; m[1] = y[0]; m[5] = y[1]; m[9] = y[2]; m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
  m[12] = -dot(x, eye); m[13] = -dot(y, eye); m[14] = -dot(z, eye);
  return m;
}
export function m4invert(a) {
  const o = new Float32Array(16);
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
    a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
    b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
    b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  det = 1 / det;
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return o;
}
export function m4point(m, p) {
  const x = p[0], y = p[1], z = p[2];
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}
export function m4dir(m, p) {
  const x = p[0], y = p[1], z = p[2];
  return [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
}
// TRS pratique : translation · rotY(yaw) · rotX(pitch) · rotZ(roll) · scale
export function m4trs(p, yaw = 0, pitch = 0, roll = 0, s = 1) {
  let m = m4translate(p[0], p[1], p[2]);
  if (yaw) m = m4mul(m, m4rotY(yaw));
  if (pitch) m = m4mul(m, m4rotX(pitch));
  if (roll) m = m4mul(m, m4rotZ(roll));
  if (s !== 1) m = m4mul(m, Array.isArray(s) ? m4scale(s[0], s[1], s[2]) : m4scale(s));
  return m;
}

// ---------- hasard déterministe ----------
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); }
export function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7 + 74.7) * 43758.5453123; return s - Math.floor(s); }

// ---------- bruit de Perlin 2D / 3D ----------
const P = new Uint8Array(512);
(() => { const r = rng(1337), p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]; })();
const G2 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = smoother(xf), v = smoother(yf), X = xi & 255, Y = yi & 255;
  const g = (ix, iy, dx, dy) => { const q = G2[P[P[ix] + iy] & 7]; return q[0] * dx + q[1] * dy; };
  const a = g(X, Y, xf, yf), b = g(X + 1, Y, xf - 1, yf), c = g(X, Y + 1, xf, yf - 1), d = g(X + 1, Y + 1, xf - 1, yf - 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 1.41;   // ~[-1,1]
}
export function noise1(x) { return noise2(x, 37.31); }
export function fbm2(x, y, oct = 5, lac = 2, gain = 0.5) {
  let a = 0, w = 1, n = 0;
  for (let i = 0; i < oct; i++) { a += w * noise2(x, y); n += w; x = x * lac + 17.13; y = y * lac - 9.71; w *= gain; }
  return a / n;
}
export function ridged2(x, y, oct = 5, lac = 2.1, gain = 0.5) {
  let a = 0, w = 1, n = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(noise2(x, y)); r *= r;
    a += w * r * prev; n += w; prev = sat(r * 1.6); x = x * lac + 31.7; y = y * lac + 11.3; w *= gain;
  }
  return a / n;   // [0,1]
}

// ---------- splines / clés ----------
export function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
// Courbe à clés [[t, v], ...] — interpolation cubique d'Hermite (tangentes Catmull-Rom, non uniformes).
// v peut être un nombre ou un tableau. mode: 'smooth' | 'linear' | 'step'
export function keys(K, t, mode = 'smooth') {
  const n = K.length;
  if (t <= K[0][0]) return K[0][1];
  if (t >= K[n - 1][0]) return K[n - 1][1];
  let i = 0; while (i < n - 2 && t > K[i + 1][0]) i++;
  const t1 = K[i][0], t2 = K[i + 1][0], u = (t - t1) / (t2 - t1);
  const f = (v1, v2, v0, v3, t0, t3) => {
    if (mode === 'linear') return v1 + (v2 - v1) * u;
    if (mode === 'step') return v1;
    const m1 = i > 0 ? (v2 - v0) / (t2 - t0) : (v2 - v1) / (t2 - t1);
    const m2 = i < n - 2 ? (v3 - v1) / (t3 - t1) : (v2 - v1) / (t2 - t1);
    const h = t2 - t1, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * h * m2;
  };
  const a = K[i][1], b = K[i + 1][1], a0 = K[Math.max(0, i - 1)], b3 = K[Math.min(n - 1, i + 2)];
  if (typeof a === 'number') return f(a, b, a0[1], b3[1], a0[0], b3[0]);
  return a.map((_, k) => f(a[k], b[k], a0[1][k], b3[1][k], a0[0], b3[0]));
}
// Clés avec « ease » par segment : [[t, v, ease?], ...] interpolation lissée entre clés (pas de dépassement).
export function keysE(K, t, ease = smooth) {
  const n = K.length;
  if (t <= K[0][0]) return K[0][1];
  if (t >= K[n - 1][0]) return K[n - 1][1];
  let i = 0; while (i < n - 2 && t > K[i + 1][0]) i++;
  const e = K[i + 1][2] || ease;
  const u = e((t - K[i][0]) / (K[i + 1][0] - K[i][0]));
  const a = K[i][1], b = K[i + 1][1];
  if (typeof a === 'number') return a + (b - a) * u;
  return a.map((_, k) => a[k] + (b[k] - a[k]) * u);
}
