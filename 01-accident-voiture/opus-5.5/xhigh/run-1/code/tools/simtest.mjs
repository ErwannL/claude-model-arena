import { simulateCrash } from '../web/js/sim.js';
import { roadAt, ROAD, roadDist, groundY } from '../web/js/world.js';
const [a = 0.20, v0 = 19, trip = 1.0, wSnow = 1.25, xj = 2.8, zj = -6] = process.argv.slice(2).map(Number);
const D = { x: Math.sin(a), z: -Math.cos(a) };
const P0 = { x: xj, z: zj };
const r = simulateCrash({ P0, D, v0, trip, mu: { wSnow } });
for (let t = 0; t <= 9; t += 0.25) {
  const s = r.sample(t);
  const x = P0.x + D.x * s.xi, z = P0.z + D.z * s.xi;
  console.log(t.toFixed(2), 'xi', s.xi.toFixed(2), 'y', s.y.toFixed(2), 'g', r.G(s.xi).toFixed(2), 'th(deg)', (s.th * 180 / Math.PI).toFixed(0), 'v', s.vx.toFixed(1), 'd', roadDist(x, z).toFixed(1));
}
console.log('events', r.events.filter(e => e.v > 2).map(e => `${e.t.toFixed(2)}:${e.kind}${e.v.toFixed(1)}`).join(' '));
