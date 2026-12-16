import { runSim } from './src/sim.js';
import fs from 'fs';
const r = runSim({});
const rd = (v,n=3)=>Math.round(v*10**n)/10**n;
// compact pre-phase at 120 Hz
const pre = r.pre.filter((_,i)=>i%2===0).map(p=>[rd(p.t,4),rd(p.x,3),rd(p.z,3),rd(p.psi,4),rd(p.v,3),rd(p.delta,4),rd(p.yc,3),rd(p.a,2)]);
const lastPre = r.pre[r.pre.length-1];
const out = {
  P: r.P, s0: r.s0, tFree: r.tFree, tRest: r.events.rest,
  pre, preLast: [lastPre.t,lastPre.x,lastPre.z,lastPre.psi,lastPre.v,lastPre.delta,lastPre.yc,lastPre.a],
  postDt: r.post.dt, car: r.post.car.map(a=>a.map(v=>rd(v,4))),
  rails: r.post.rails.map(arr=>arr.map(a=>a?a.map(v=>rd(v,4)):0)), wheel: r.post.wheel.map(a=>a?a.map(v=>rd(v,4)):0),
  events: r.events, railsInfo: r.rails,
};
fs.writeFileSync('sim.json', JSON.stringify(out));
console.log('sim.json', (fs.statSync('sim.json').size/1e6).toFixed(2),'MB', 'tFree', r.tFree.toFixed(2), 'rest', r.events.rest, 'frames', r.post.car.length);
console.log('events', Object.fromEntries(Object.entries(r.events).map(([k,v])=>[k,Array.isArray(v)?v.length:v&&1])));
