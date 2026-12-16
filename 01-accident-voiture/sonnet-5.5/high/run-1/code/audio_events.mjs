import fs from 'fs';
import {buildWarp} from './src/timeline.js';
const s=JSON.parse(fs.readFileSync('sim.json'));
const w=buildWarp(); const ev=s.events; const out={};
const F=t=>+w.inv(t).toFixed(3);
out.rail=ev.rail.map(e=>F(e.t)); out.impacts=ev.impacts.map(e=>({t:F(e.t),fn:e.fn}));
out.dust=ev.dust.map(e=>F(e.t)); out.sparks=ev.sparks.map(e=>F(e.t)); out.wheelOff=F(ev.wheelOff.t);
out.dents=ev.dents.map(e=>({t:F(e.t),fn:e.fn})); out.rest=F(ev.rest);
const dt=s.postDt, sp=[];
for(let f=0;f<900;f++){const tw=w(f/30);let v;
 if(tw<s.tFree)v=17.5; else{const i=Math.min(s.car.length-2,Math.max(0,Math.floor((tw-s.tFree)/dt)));const a=s.car[i],b=s.car[i+1];v=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])/dt;}
 sp.push(+v.toFixed(1));}
out.speed=sp; fs.writeFileSync('audio_events.json',JSON.stringify(out));
console.log(JSON.stringify({...out,speed:undefined}));
console.log(sp.filter((_,i)=>i%15==0).join(' '));
