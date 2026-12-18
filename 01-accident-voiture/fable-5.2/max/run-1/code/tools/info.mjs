import * as story from '../src/story.js';
import * as W from '../src/world.js';
const f = a => Array.from(a).map(v => +v.toFixed(2));
const I = story.info;
console.log('S_BEND', W.S_BEND.toFixed(1), 'S_APEX', W.S_APEX.toFixed(1), 'L', W.road.L);
console.log('STAG', f(story.STAG_POS), 'EXIT', f(story.EXIT), 'BREACH', f(I.BREACH), 'T_BANK', I.T_BANK.toFixed(3));
console.log('REST', f(story.REST), 'FIR', f([W.HERO_FIR.x, W.HERO_FIR.y, W.HERO_FIR.z]), 'YAW_REST', (I.YAW_REST * 180 / Math.PI).toFixed(1));
console.log('STAG2', f(I.STAG2_POS), 'FIG', f(I.FIG), 'CAM_END', f(I.CAM_END));
for (const D of I.DEBRIS) console.log('bagage', D.name, 'vol', D.tl.toFixed(2), 's → ', f(D.pl));
for (const tw of [12, 12.9, 13.8, 13.95, 14.5, 15.3, 16, 17, 17.6, 18]) {
  const c = story.carAt(tw);
  console.log('tw', tw, 'pos', f([c.x, c.y, c.z]), 'yaw', (c.yaw * 180 / Math.PI).toFixed(0), 'v', c.speed.toFixed(1), 'roll', (c.rollA * 180 / Math.PI).toFixed(0), 'd', W.roadSD(c.x, c.z).d.toFixed(1));
}
const P = story.particles(); console.log('particules', P.length / 16);
const T = story.tracks(); console.log('traces : sommets', T.pos.length / 3);
