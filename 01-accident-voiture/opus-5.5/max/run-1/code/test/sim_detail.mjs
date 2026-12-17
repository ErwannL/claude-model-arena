import { simulate, Track } from '../src/car/sim.js';
import { ROAD } from '../src/world/layout.js';
const sim = simulate({});
const tr = new Track(sim);
for (let t = 15.6; t <= 22; t += 0.1) {
  const s = tr.sample(t); const [x, y, z, w] = s.q;
  const upY = 1 - 2 * (x * x + z * z);
  const fx = 1 - 2 * (y * y + z * z), fz = 2 * (x * z - w * y);
  const yaw = Math.atan2(-fz, fx) * 57.3;
  const c = ROAD.closest(s.p[0], s.p[2], 80);
  const v = tr.velocity(t);
  console.log(t.toFixed(1), 'd', c ? c.d.toFixed(1) : '--', 'up', upY.toFixed(2), 'yaw', yaw.toFixed(0), 'v', Math.hypot(v[0], v[2]).toFixed(1), 'vy', v[1].toFixed(1), 'p', s.p.map((a) => a.toFixed(2)).join(','));
}
const imp = sim.events.filter((e) => e.type === 'impact');
console.log('impacts', imp.map((e) => `${e.t.toFixed(2)}:${e.vn.toFixed(1)}${e.road ? 'R' : 'S'}`).join(' '));
console.log('dust events', sim.events.filter((e) => e.type === 'dust').length, 'scrape', sim.events.filter((e) => e.type === 'scrape').length);
console.log('skid', sim.skid.map((a) => a.length));
