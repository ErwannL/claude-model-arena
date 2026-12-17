import { simulate, Track, SCENARIO } from '../src/car/sim.js';
import { ROAD, CRASH_S } from '../src/world/layout.js';
const opts = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const t0 = Date.now();
const sim = simulate(opts);
console.log('sim ms', Date.now() - t0, 'samples', sim.t.length, 'events', sim.events.length);
const tr = new Track(sim);
function eul(q) { // body up vector y component, roll/pitch info
  const [x, y, z, w] = q;
  const upY = 1 - 2 * (x * x + z * z);
  const fwd = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
  const yaw = Math.atan2(-fwd[2], fwd[0]) * 180 / Math.PI;
  return { upY: upY.toFixed(2), yaw: yaw.toFixed(0) };
}
for (let t = 0; t <= SCENARIO.duration; t += (t < 12 ? 2 : 0.25)) {
  const s = tr.sample(t); const c = ROAD.closest(s.p[0], s.p[2], 60);
  const v = tr.velocity(t); const sp = Math.hypot(v[0], v[2]).toFixed(1);
  const e = eul(s.q);
  console.log(t.toFixed(2).padStart(6), 'p', s.p.map((x) => x.toFixed(1)).join(','), 'd', c ? c.d.toFixed(1) : '--', 'v', sp, 'up', e.upY, 'yaw', e.yaw, 'steer', s.steer.toFixed(2));
}
const imp = sim.events.filter((e) => e.type === 'impact');
console.log('impacts', imp.length, imp.slice(0, 20).map((e) => `${e.t.toFixed(2)}:${e.vn.toFixed(1)}${e.road ? 'R' : 'S'}h${e.hull}`).join(' '));
