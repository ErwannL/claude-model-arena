// Vue de plan : grille de hauteurs + axe de la route -> /tmp/plan.bin (+ json), pour l'implantation des caméras.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;
for (const f of ['util', 'world']) require(path.join(ROOT, 'src', f + '.js'));
const F = globalThis.F, W = F.World;
const [x0, z0, x1, z1, h] = (process.argv[2] || '-130,-100,70,60,0.5').split(',').map(Number);
const nx = Math.round((x1 - x0) / h), nz = Math.round((z1 - z0) / h);
const g = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) g[j * nx + i] = W.height(x0 + (i + 0.5) * h, z0 + (j + 0.5) * h);
fs.writeFileSync('/tmp/plan.bin', Buffer.from(g.buffer));
// axe de la route
const pts = []; const r = W.road;
for (let i = 0; i < r.N; i++) { const p = r.P[i]; if (p[0] > x0 - 20 && p[0] < x1 + 20 && p[1] > z0 - 20 && p[1] < z1 + 20) pts.push([p[0], p[1], r.S[i]]); }
fs.writeFileSync('/tmp/plan.json', JSON.stringify({ x0, z0, x1, z1, h, nx, nz, road: pts, halfW: W.HALF_W }));
console.log('ok', nx, nz, pts.length);
