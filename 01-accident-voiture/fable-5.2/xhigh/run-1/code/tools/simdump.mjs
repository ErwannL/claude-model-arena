import * as THREE from 'three';
import { buildDrive } from '../src/sim.js';
const P = JSON.parse(process.argv[2] || '{}');
const d = buildDrive(P), s = d.sim;
const up = new THREE.Vector3(), q = new THREE.Quaternion();
for (let t = 0; t < (P.simTime || 9); t += 0.25) {
  const i = Math.min(s.N - 1, Math.round(t / s.dt));
  q.set(s.rq[i * 4], s.rq[i * 4 + 1], s.rq[i * 4 + 2], s.rq[i * 4 + 3]); up.set(0, 1, 0).applyQuaternion(q);
  const f = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  console.log(t.toFixed(2), 'p', s.rp[i * 3].toFixed(1), s.rp[i * 3 + 1].toFixed(2), s.rp[i * 3 + 2].toFixed(1), 'v', s.rv[i].toFixed(2), 'up', up.y.toFixed(2), 'fwd', f.x.toFixed(2), f.y.toFixed(2), f.z.toFixed(2));
}
console.log('rest', s.tRest, 'events', d.events.map((e) => `${e.t.toFixed(2)}:${e.s.toFixed(1)}`).join(' '));
