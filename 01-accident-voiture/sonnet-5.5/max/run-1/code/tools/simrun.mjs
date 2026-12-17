// Lance la simulation de l'accident hors ligne ; écrit out/sim.json et un résumé.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;
for (const f of ['util', 'world', 'sim']) require(path.join(ROOT, 'src', f + '.js'));
const F = globalThis.F;
const GX0 = -300, GZ0 = -70, GX1 = 50, GZ1 = 230, GH = 0.25;
let grid;
const cache = path.join(ROOT, 'out', 'grid.bin');
fs.mkdirSync(path.join(ROOT, 'out'), { recursive: true });
if (fs.existsSync(cache)) {
  const b = fs.readFileSync(cache); const nx = Math.ceil((GX1 - GX0) / GH), nz = Math.ceil((GZ1 - GZ0) / GH);
  grid = new F.Sim.Grid(GX0, GZ0, nx, nz, GH, new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
} else {
  const t0 = Date.now(); grid = F.Sim.Grid.build(F.World, GX0, GZ0, GX1, GZ1, GH);
  fs.writeFileSync(cache, Buffer.from(grid.d.buffer)); console.log('grille construite en', Date.now() - t0, 'ms');
}
export { F, grid, ROOT };
