require('./load.js')(['util.js','world.js','geom.js','sim.js']);
const t0=Date.now(); Sim.build(); console.log('sim ms',Date.now()-t0,'n',Sim.n,'tHit',Sim.tHit.toFixed(2),'tEnd',Sim.tEnd.toFixed(2));
for(const e of Sim.events) console.log(e.t.toFixed(2),e.kind,e.speed?e.speed.toFixed(1):'', e.pos?e.pos.map(v=>v.toFixed(1)).join(','):'');
console.log('dents',Sim.dents.length,'glass',Sim.glassT, 'big', Sim.tImpactBig);
// trajectoire : y vs t
for(let t=Sim.tHit-0.5;t<Sim.tEnd;t+=0.5){const s=Sim.at(t);const th=Math.atan2(s.pos[2],s.pos[0]);console.log(t.toFixed(1),'pos',s.pos.map(v=>v.toFixed(1)).join(','),'rho-Rr',(Math.hypot(s.pos[0],s.pos[2])-roadR(th)).toFixed(1),'ry',roadY(th).toFixed(1));}
