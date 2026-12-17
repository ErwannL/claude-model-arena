import { simulate, Track, SCENARIO, SCRIPT } from '../src/car/sim.js';
import { ROAD } from '../src/world/layout.js';
const over = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const script = { ...SCRIPT, ...(over.script || {}) };
const sim = simulate({ ...over, script });
const tr = new Track(sim);
const rows = [];
let left = null, maxRoll = 0, rolls = 0, prevUp = 1;
for (let t = 13.5; t <= 31; t += 0.1) {
  const s = tr.sample(t); const [x, y, z, w] = s.q; const upY = 1 - 2 * (x * x + z * z);
  const c = ROAD.closest(s.p[0], s.p[2], 80);
  if (!left && c && Math.abs(c.d) > 4.3) left = t;
  if (prevUp > 0 && upY <= 0) rolls++;
  prevUp = upY;
  const v = tr.velocity(t);
  rows.push(`${t.toFixed(1)} d=${c ? c.d.toFixed(1) : '--'} up=${upY.toFixed(2)} v=${Math.hypot(v[0], v[2]).toFixed(1)} p=${s.p[0].toFixed(1)},${s.p[1].toFixed(2)},${s.p[2].toFixed(1)}`);
}
const fin = tr.sample(30); const [x, y, z, w] = fin.q; const upF = 1 - 2 * (x * x + z * z);
console.log('left road at', left && left.toFixed(1), 'flips', rolls, 'final up', upF.toFixed(2), 'final p', fin.p.map((a) => a.toFixed(1)).join(','));
if (over.verbose) console.log(rows.join('\n'));
