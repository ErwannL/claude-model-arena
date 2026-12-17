import { simulate, Track, SCRIPT } from '../src/car/sim.js';
import { ROAD } from '../src/world/layout.js';
import { mulberry32 } from '../src/lib/rng.js';
const R = mulberry32(+process.argv[2] || 1);
const N = +process.argv[3] || 40;
const results = [];
for (let k = 0; k < N; k++) {
  const y0 = 0.55 + R() * 0.6, ya = 0.18 + R() * 0.2, yd = 0.3 + R() * 0.3;
  const f0 = y0 + yd * (0.6 + R() * 0.5), fa = -(0.25 + R() * 0.25), fd = 0.4 + R() * 0.4;
  const g0 = f0 + fd * (0.7 + R() * 0.4), ga = 0.1 + R() * 0.25, gd = 0.4 + R() * 0.4;
  const l0 = y0 + R() * 1.2, l1 = l0 + 0.4 + R() * 1.2;
  const script = { hold: -0.006 - R() * 0.02, yank: [y0, y0 + yd, ya], fight: [f0, f0 + fd, fa], fight2: [g0, g0 + gd, ga], brakeAt: 0.6 + R() * 0.8, brake: 0.3 + R() * 0.5, lock: R() < 0.7 ? [l0, l1] : [9, 9] };
  const sim = simulate({ script, duration: 26 });
  const tr = new Track(sim);
  let left = null, flips = 0, prevUp = 1, leftSide = 0, maxUpNeg = 1;
  let sideAtExit = 0;
  for (let t = 13.8; t <= 25; t += 0.05) {
    const s = tr.sample(t); const [x, y, z, w] = s.q; const upY = 1 - 2 * (x * x + z * z);
    const c = ROAD.closest(s.p[0], s.p[2], 80);
    if (!left && c && Math.abs(c.d) > 4.5) {
      left = t; leftSide = Math.sign(c.d);
      const v = tr.velocity(t); const fx = 1 - 2 * (y * y + z * z), fz = 2 * (x * z - w * y);
      const vl = Math.hypot(v[0], v[2]); sideAtExit = Math.abs(fx * v[2] - fz * v[0]) / vl; // |sin| of slip
    }
    if (prevUp > 0.0 && upY <= 0.0) flips++;
    prevUp = upY;
  }
  const fin = tr.sample(25); const [x, y, z, w] = fin.q; const upF = 1 - 2 * (x * x + z * z);
  const cf = ROAD.closest(fin.p[0], fin.p[2], 120);
  results.push({ k, left: left && +left.toFixed(2), side: leftSide, slip: +sideAtExit.toFixed(2), flips, upF: +upF.toFixed(2), dist: cf ? +cf.d.toFixed(1) : 999, p: fin.p.map((a) => +a.toFixed(1)), script });
}
const score = (r) => (r.upF < -0.8 ? 10 : 0) + Math.min(r.flips, 3) * 2 + (Math.abs(r.dist) > 10 && Math.abs(r.dist) < 32 ? 4 : 0) + r.slip * 4 + (r.side < 0 ? 2 : 0);
results.sort((a, b) => score(b) - score(a));
for (const r of results.slice(0, 8)) console.log(JSON.stringify(r));
