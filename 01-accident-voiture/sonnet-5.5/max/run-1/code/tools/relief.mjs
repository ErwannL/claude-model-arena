// Carte de relief ombrée vue de dessus (outil de conception du paysage)
import { createRequire } from 'node:module';
import { writePNG } from './png.mjs';
const require = createRequire(import.meta.url);
globalThis.F = {};
require('../src/util.js'); require('../src/world.js');
const F = globalThis.F, W = F.World;
const [cx, cz, half, N] = [process.argv[2] ?? 0, process.argv[3] ?? 0, process.argv[4] ?? 1500, process.argv[5] ?? 700].map(Number);
const out = process.argv[6] || '/tmp/relief.png';
const H = new Float32Array(N * N); const step = 2 * half / N;
console.time('height');
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = W.height(cx - half + i * step, cz - half + j * step);
console.timeEnd('height');
let mn = 1e9, mx = -1e9; for (const h of H) { mn = Math.min(mn, h); mx = Math.max(mx, h); }
console.log('height range', mn.toFixed(1), mx.toFixed(1), 'road len', W.road.len.toFixed(0));
const rgb = new Uint8Array(N * N * 3);
const L = [-0.8, 0.45, 0.4]; const ll = Math.hypot(...L); L[0] /= ll; L[1] /= ll; L[2] /= ll;
for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
  const dx = (H[j * N + i + 1] - H[j * N + i - 1]) / (2 * step), dz = (H[(j + 1) * N + i] - H[(j - 1) * N + i]) / (2 * step);
  const nl = Math.hypot(dx, 1, dz); const nx = -dx / nl, ny = 1 / nl, nz = -dz / nl;
  let s = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) * 0.8 + 0.2;
  const t = (H[j * N + i] - mn) / (mx - mn);
  const k = (j * N + i) * 3;
  rgb[k] = Math.min(255, s * (80 + 150 * t)); rgb[k + 1] = Math.min(255, s * (110 + 120 * t)); rgb[k + 2] = Math.min(255, s * (70 + 150 * t));
}
// route
for (let m = 0; m < W.road.N; m++) {
  const [x, z] = W.road.P[m]; const i = Math.round((x - (cx - half)) / step), j = Math.round((z - (cz - half)) / step);
  if (i >= 0 && i < N && j >= 0 && j < N) { const k = (j * N + i) * 3; rgb[k] = 255; rgb[k + 1] = 60; rgb[k + 2] = 40; }
}
// origine
{ const i = Math.round((0 - (cx - half)) / step), j = Math.round((0 - (cz - half)) / step); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const ii = i + a, jj = j + b; if (ii >= 0 && ii < N && jj >= 0 && jj < N) { const k = (jj * N + ii) * 3; rgb[k] = 255; rgb[k + 1] = 255; rgb[k + 2] = 0; } } }
writePNG(out, N, N, rgb);
console.log('wrote', out);
