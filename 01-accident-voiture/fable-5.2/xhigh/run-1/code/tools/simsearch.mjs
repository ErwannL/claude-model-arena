// Recherche aléatoire de paramètres donnant une sortie de route « lisible » :
// un vol franc, un tonneau, et la voiture qui retombe sur ses roues.
import { buildDrive } from '../src/sim.js';
import { fieldMask } from '../src/terrain.js';
import { rng } from '../src/util.js';
const seed = +(process.argv[2] || 1), count = +(process.argv[3] || 40);
const R = rng(seed * 7919);
const pick = (a, b) => a + (b - a) * R();
for (let i = 0; i < count; i++) {
  const P = { yawRate: +pick(0.2, 1.5).toFixed(2), slip: +pick(0.15, 0.5).toFixed(2), mu: +pick(0.45, 0.8).toFixed(2), rest: +pick(0.08, 0.3).toFixed(2), rollRate: +pick(-0.5, 0.5).toFixed(2), pitchRate: +pick(-0.2, 0.5).toFixed(2), drag: +pick(0.3, 0.9).toFixed(2), muRoll: +pick(0.12, 0.4).toFixed(2), muSide: +pick(0.6, 1.0).toFixed(2), adrag: +pick(0.5, 1.6).toFixed(2), susp: +pick(2, 8).toFixed(1), ixx: Math.round(pick(700, 1800)), turn: +pick(0.0, 0.25).toFixed(2), tree: false, simTime: 8 };
  const d = buildDrive(P), s = d.sim;
  const ok = s.upEnd > 0.97 && s.minUpAir > 0.6 && s.tRest < 5.4 && fieldMask(s.end.x, s.end.z) > 0.9;
  console.log(`${ok ? 'OK ' : '-- '} up ${s.upEnd.toFixed(2)} min ${s.minUp.toFixed(2)} air ${s.minUpAir.toFixed(2)} tours ${s.rollTurns.toFixed(2)} rest ${s.tRest.toFixed(2)} touch ${(s.firstTouch ?? 0).toFixed(2)} end ${s.end.x.toFixed(0)},${s.end.z.toFixed(0)} ${JSON.stringify(P)}`);
}
