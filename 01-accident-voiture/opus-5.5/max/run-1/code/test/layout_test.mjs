import { ROAD, groundHeight, CRASH_S, roadElevation } from '../src/world/layout.js';
console.log('road length', ROAD.length.toFixed(1), 'crash s', CRASH_S, ROAD.point(CRASH_S));
for (const s of [CRASH_S-400, CRASH_S-100, CRASH_S, CRASH_S+100]) { const p = ROAD.point(s); console.log(s.toFixed(0), p.x.toFixed(1), p.z.toFixed(1), 'elev', roadElevation(s).toFixed(2), 'ground', groundHeight(p.x, p.z).toFixed(2)); }
let t0=Date.now(); let acc=0; for(let i=0;i<200000;i++){acc+=groundHeight(Math.random()*900-250, Math.random()*500-250);} console.log('200k samples ms', Date.now()-t0);
for (const [x,z] of [[0,-10],[0,-30],[3000,-4000],[0,-5000],[-4000,-3000],[8000,0]]) console.log(x,z,groundHeight(x,z).toFixed(1));
