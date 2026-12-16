require('./load.js')(['util.js','world.js','shaders.js','geom.js','sim.js','particles.js','film.js']);
Film.init();
const f=Film;
console.log('tIce',Sim.P.tIce,'->T',f.filmTime(Sim.P.tIce).toFixed(2));
console.log('tHit',Sim.tHit.toFixed(2),'->T',f.filmTime(Sim.tHit).toFixed(2));
for(const e of Sim.events) console.log(e.kind,e.t.toFixed(2),'T=',f.filmTime(e.t).toFixed(2), e.pos?e.pos.map(v=>v.toFixed(0)).join(','):'');
let tc=-1; for(let ts=Sim.tHit;ts<Sim.tEnd;ts+=0.01){ if(Sim.at(ts).pos[1]<0){tc=ts;break;} } console.log('cloud entry ts',tc,'T=',f.filmTime(tc).toFixed(2),'tEnd',Sim.tEnd.toFixed(2),'T=',f.filmTime(Sim.tEnd).toFixed(2));
for(const T of [0,3,6,9,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26]) { const ts=f.simTime(T); const s=Sim.at(ts); console.log('T',T,'ts',ts.toFixed(2),'pos',s.pos.map(v=>v.toFixed(0)).join(','),'theta',(Math.atan2(s.pos[2],s.pos[0])*180/Math.PI).toFixed(0)); }
