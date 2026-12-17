// Cuit la simulation retenue en out/sim.json (poses de la voiture à 120 Hz, événements, déformation de glissière, roue).
import { F, grid, ROOT } from './simrun.mjs';
import fs from 'node:fs';
import path from 'node:path';
const params = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', 'chosen_params.json'), 'utf8'));
params.T = params.T || 12;
const r = F.Sim.simulate(grid, params);
const Q = F.Q, COM = F.Sim.COM;
const r4 = (v) => Math.round(v * 10000) / 10000, r3 = (v) => Math.round(v * 1000) / 1000;
const step = 2; const pos = [], quat = [], vel = [], wv = [];
for (let i = 0; i < r.N; i += step) {
  const R = Q.toMat3(r.quat[i]);
  const c = [R[0] * COM[0] + R[3] * COM[1] + R[6] * COM[2], R[1] * COM[0] + R[4] * COM[1] + R[7] * COM[2], R[2] * COM[0] + R[5] * COM[1] + R[8] * COM[2]];
  pos.push(r.pos[i].map((v, k) => r3(v - c[k]))); quat.push(r.quat[i].map(r4)); vel.push(r.vel[i].map(r3)); wv.push(r.wv[i].map(r3));
}
// glissière : déplacement plastique par case de 0,5 m (u de −40 à +40), échantillonné à 60 Hz
const railBins = []; const final = r.railPen; let b0 = 160, b1 = -1;
for (let k = 0; k < 160; k++) if (final[k] > 0.02) { b0 = Math.min(b0, k); b1 = Math.max(b1, k); }
b0 = Math.max(0, b0 - 6); b1 = Math.min(159, b1 + 6);
const rail = { u0: -40 + b0 * 0.5, du: 0.5, n: b1 - b0 + 1, dt: 1 / 60, frames: [] };
for (let i = 0; i < r.N; i += 4) rail.frames.push(r.rail[i].slice(b0, b1 + 1).map(r3));
const events = r.events.filter(e => e.kind === 'rail' || e.kind === 'railbreak' || e.kind === 'wheeloff' || e.kind === 'wheelhit' || (e.speed && e.speed > 2.5)).map(e => ({ t: r3(e.t), kind: e.kind, i: e.i, p: e.p.map(r3), n: e.n ? e.n.map(r3) : undefined, speed: e.speed ? r3(e.speed) : undefined, j: e.j ? Math.round(e.j) : undefined }));
const out = { params, dt: step / 480 * 2 / 2, N: pos.length, pos, quat, vel, wv, events, rail, restT: r.restT || null, railBreakT: r.railBreakT, wheelStartT: r.wheelStartT || null };
if (r.wheel) out.wheel = { t0: r.wheel.t0, dt: 1 / 240 * (r.wheel.pos.length ? 1 : 1), pos: r.wheel.pos.map(p => p.map(r3)), quat: r.wheel.quat.map(q => q.map(r4)) };
out.dt = 1 / 120;
fs.writeFileSync(path.join(ROOT, 'out', 'sim.json'), JSON.stringify(out));
console.log('sim.json', (fs.statSync(path.join(ROOT, 'out', 'sim.json')).size / 1024).toFixed(0), 'Ko', 'N', out.N, 'events', events.length, 'wheel', !!out.wheel, 'railBreak', out.railBreakT);
