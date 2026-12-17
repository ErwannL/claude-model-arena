import { F, grid, ROOT } from './simrun.mjs';
import fs from 'node:fs';
const seed = +(process.argv[2] || 1);
const p = JSON.parse(process.argv[3] || '{}'); p.seed = seed;
const t0 = Date.now();
const r = F.Sim.simulate(grid, p);
console.log('sim', Date.now() - t0, 'ms, N', r.N, 'restT', r.restT, 'events', r.events.length);
const ev = r.events.filter(e => e.kind === 'rail' || e.kind === 'railbreak' || e.kind === 'wheeloff');
console.log(JSON.stringify(ev.map(e => ({ t: +e.t.toFixed(2), kind: e.kind, p: e.p.map(v => +v.toFixed(1)) }))));
// résumé temporel
for (let i = 0; i < r.N; i += 60) {
  const q = r.quat[i], up = F.Q.rot(q, [0, 1, 0]), fw = F.Q.rot(q, [1, 0, 0]);
  const gy = grid.at(r.pos[i][0], r.pos[i][2]);
  console.log(r.t[i].toFixed(2).padStart(5), 'pos', r.pos[i].map(v => v.toFixed(1).padStart(7)).join(' '), 'agl', (r.pos[i][1] - gy).toFixed(1).padStart(5), 'v', Math.hypot(...r.vel[i]).toFixed(1).padStart(5), 'up.y', up[1].toFixed(2), 'fw', fw.map(v => v.toFixed(2)).join(','));
}
fs.writeFileSync('/tmp/simresult.json', JSON.stringify({ t: r.t, pos: r.pos, quat: r.quat }));
