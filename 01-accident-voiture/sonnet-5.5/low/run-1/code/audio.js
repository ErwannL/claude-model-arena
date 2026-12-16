// Bande-son synthétisée (aucun échantillon) : node audio.js audio.json out.wav
const fs=require('fs');const A=JSON.parse(fs.readFileSync(process.argv[2]));const SR=44100,DUR=30,N=SR*DUR;
const L=new Float32Array(N),R=new Float32Array(N);
let seed=12345;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};const noise=()=>rnd()*2-1;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));const ss=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const TI=A.T_IMP_F,TR=A.T_REST_F;
function lp(){let y=0;return(x,f)=>{const a=1-Math.exp(-2*Math.PI*f/SR);y+=a*(x-y);return y}}
function hp(){const l=lp();return(x,f)=>x-l(x,f)}
function bp(){const a=lp(),b=lp();return(x,f,w)=>a(x,f*w)-b(x,f/w)}
// --- lits continus
const windL=lp(),windR=lp(),windL2=lp(),windR2=lp();
let ph=[0,0,0,0,0,0,0,0];let eph=0,ph2=0;
const eLP=lp(),eLP2=lp(),roadL=lp(),roadR=lp(),sq=bp(),hissH=hp(),ringP=0;
const pad=[55,82.41,110,164.81];
const sh=[];
for(let i=0;i<N;i++){
 const t=i/SR;let l=0,r=0;
 // vent
 const w=0.55+0.3*Math.sin(t*0.37)+0.15*Math.sin(t*1.13+1);const wg=(0.10+0.10*ss(14,28,t))*w;
 l+=windL2(windL(noise(),500+250*w),900)*wg*3;r+=windR2(windR(noise(),500+250*w),900)*wg*3;
 // nappe grave
 let tens=0.05+0.07*ss(8,17,t)*(1-ss(17.7,19,t));
 const calm=ss(24,28,t);
 for(let k=0;k<4;k++){ph[k]+=2*Math.PI*pad[k]*(1+(k==3?0.004*Math.sin(t*0.3):0))/SR;const g=(k<2?1:0.5)*(tens+0.06*calm);const s=Math.sin(ph[k])*g;l+=s*(0.8+0.2*Math.sin(k));r+=s*(0.8-0.2*Math.sin(k))}
 // accord chaud final (la majeur ouvert)
 if(calm>0){for(const[f,g]of[[220,.5],[277.2,.35],[329.6,.4],[440,.2]]){const s=Math.sin(2*Math.PI*f*t+Math.sin(t*0.5)*0.3)*0.022*g*calm*(1-ss(29,30,t));l+=s;r+=s}}
 // moteur
 if(t<TI+0.4){
  let dist=t<6.4?0.12:(t<9.5?0.0:0.0);
  let gain,pan=0.5,f0;
  const v=17-3.2*ss(12.8,14.6,t);
  f0=48+v*1.55;
  let dopp=1;
  if(t>=6.0&&t<9.6){ // passage devant la caméra à t≈8.0
   const x=(t-8.0)*17;const d=Math.hypot(x,8);const vr=17*x/d;dopp=1/(1+vr/343);
   gain=clamp(9/d,0.12,1.0)*0.5;pan=clamp(0.5+x/40,0.05,0.95)}
  else if(t<6){gain=0.07+0.04*ss(0,6,t);}
  else if(t<12.1){gain=0.34}
  else {gain=0.4}
  gain*=1-ss(TI-0.2,TI+0.4,t);
  const f=f0*dopp;eph+=2*Math.PI*f/SR;
  let s=0;for(let h=1;h<=9;h++)s+=Math.sin(eph*h+h*0.7*Math.sin(eph*0.5))/h*(h%2?1:0.6);
  s=eLP(s,300+700*ss(5,12,t))*0.7;
  const rough=0.5+0.5*Math.sin(eph*0.5*2);
  const rn=roadL(noise(),400)*(0.2+0.8*clamp(v/17,0,1));
  const out=(s*1.2+rn*0.9)*gain;
  l+=out*(1-pan)*1.6;r+=out*pan*1.6;
 }
 // freinage (crissement)
 if(t>13.2&&t<15.4){const e=ss(13.2,13.6,t)*(1-ss(14.8,15.4,t));const f=1700-380*(t-13.2);const s=sq(noise(),f,1.25)*e*0.55*(0.7+0.3*Math.sin(t*95));l+=s;r+=s}
 // battement de cœur
 if(t>11.8&&t<14.4){const hb=(t-11.8)*(1.7+0.9*ss(11.8,14,t));const p=hb%1;let e=0;if(p<0.12)e=Math.exp(-p*40);else if(p>0.22&&p<0.34)e=0.7*Math.exp(-(p-0.22)*45);
  const s=Math.sin(2*Math.PI*(58-20*Math.min(p,0.3))*t)*e*0.5*ss(11.8,12.6,t);l+=s;r+=s}
 sh.push(0);
 L[i]=l;R[i]=r;
}
// --- événements ponctuels
function burst(t0,dur,amp,fc,type,pan=0.5){const i0=Math.floor(t0*SR),n=Math.floor(dur*SR);const f=lp(),f2=lp();
 for(let k=0;k<n&&i0+k<N;k++){const e=Math.exp(-k/(n*0.28));let s=noise();s=f(s,fc);if(type==='crunch')s=(s-f2(s,fc*0.3))*1.8;
  L[i0+k]+=s*e*amp*(1-pan)*1.4;R[i0+k]+=s*e*amp*pan*1.4}}
function thump(t0,f,amp,dur=0.5){const i0=Math.floor(t0*SR),n=Math.floor(dur*SR);for(let k=0;k<n&&i0+k<N;k++){const tt=k/SR;const s=Math.sin(2*Math.PI*(f*(1+1.2*Math.exp(-tt*18)))*tt)*Math.exp(-tt*9)*amp;L[i0+k]+=s;R[i0+k]+=s}}
function ring(t0,f0,amp,dur){const i0=Math.floor(t0*SR),n=Math.floor(dur*SR);const par=[1,2.756,5.404,8.933,13.34];
 for(let k=0;k<n&&i0+k<N;k++){const tt=k/SR;let s=0;par.forEach((p,j)=>{s+=Math.sin(2*Math.PI*f0*p*tt)*Math.exp(-tt*(2.2+j*2.2))/(j+1)});L[i0+k]+=s*amp*0.7;R[i0+k]+=s*amp*0.9}}
// impact principal
burst(TI-0.02,0.9,0.9,3500,'crunch');thump(TI,48,0.9,0.9);ring(TI+0.02,330,0.28,1.8);ring(TI+0.05,610,0.14,1.4);
burst(TI+0.05,1.6,0.35,1200,'crunch',0.7);
// raclement du rail 17.75→18.9
{const f=bp();for(let k=Math.floor(TI*SR);k<Math.floor((TI+1.2)*SR);k++){const tt=k/SR-TI;const e=Math.exp(-tt*2.2)*(0.6+0.4*Math.sin(tt*70));const s=f(noise(),2600+1200*Math.sin(tt*6),1.6)*e*0.25;L[k]+=s;R[k]+=s}}
// chocs de la chute
for(const[t,sp,vn,body]of A.ev){if(t<TI+0.2)continue;const a=clamp(Math.abs(vn)/9+0.1,0.1,1);thump(t,38+Math.min(40,sp*2),a*0.8,0.7);burst(t,0.5,a*0.7,body?2600:1200,'crunch',0.3+Math.random()*0.4);if(body)ring(t,260+Math.abs(vn)*30,a*0.12,1.2)}
// verre / débris (cliquetis)
for(let k=0;k<70;k++){const t=TI+0.05+Math.pow(rnd(),1.7)*3.2;ring(t,1800+rnd()*2400,0.012+0.02*rnd(),0.12)}
// sifflement d'oreille après l'impact
{const i0=Math.floor((TI+0.4)*SR),i1=Math.floor((TI+5.5)*SR);for(let i=i0;i<i1&&i<N;i++){const tt=(i-i0)/(i1-i0);const e=Math.sin(Math.PI*Math.min(1,tt*1.2))*Math.exp(-tt*1.5)*0.035;const s=Math.sin(2*Math.PI*4100*i/SR)*e;L[i]+=s;R[i]+=s}}
// vapeur et métal qui refroidit
{const f=hp();for(let i=Math.floor((TR-0.5)*SR);i<N;i++){const t=i/SR;const e=ss(TR-0.5,TR+1,t)*Math.exp(-(t-TR)*0.22)*0.05;const s=f(noise(),3500)*e;L[i]+=s;R[i]-=0;R[i]+=s*0.9}}
for(let k=0;k<26;k++){const t=TR+0.4+k*0.55+rnd()*0.4;ring(t,900+rnd()*900,0.018,0.09)}
// oiseaux
function chirp(t0,f,pan){const n=Math.floor(0.07*SR),i0=Math.floor(t0*SR);for(let k=0;k<n&&i0+k<N;k++){const tt=k/n;const fr=f*(1+0.35*tt-0.5*tt*tt);const s=Math.sin(2*Math.PI*fr*(k/SR)+3*Math.sin(2*Math.PI*30*k/SR))*Math.sin(Math.PI*tt)*0.05*ss(26,28,i0/SR);L[i0+k]+=s*(1-pan);R[i0+k]+=s*pan}}
for(let g=0;g<7;g++){const t=26.3+g*0.55+rnd()*0.3,pan=rnd(),f=2800+rnd()*1800;for(let j=0;j<2+Math.floor(rnd()*3);j++)chirp(t+j*0.11,f*(1+0.04*j),pan)}
// réverbération (peignes de Schroeder)
function reverb(buf,delays,g){const out=new Float32Array(buf.length);for(const d of delays){const b=new Float32Array(d);let p=0;for(let i=0;i<buf.length;i++){const y=b[p];b[p]=buf[i]+y*g;out[i]+=y*0.25;p=(p+1)%d}}return out}
const rl=reverb(L,[1687,1931,2113,2381],0.78),rr=reverb(R,[1747,1993,2221,2447],0.78);
let pk=0;for(let i=0;i<N;i++){const t=i/SR;const m=Math.min(1,t/1.5)*(1-ss(28.6,30,t));L[i]=(L[i]+rl[i]*0.7)*m;R[i]=(R[i]+rr[i]*0.7)*m;pk=Math.max(pk,Math.abs(L[i]),Math.abs(R[i]))}
const sc=0.9/pk;const out=Buffer.alloc(44+N*4);out.write('RIFF',0);out.writeUInt32LE(36+N*4,4);out.write('WAVEfmt ',8);out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(2,22);out.writeUInt32LE(SR,24);out.writeUInt32LE(SR*4,28);out.writeUInt16LE(4,32);out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(N*4,40);
for(let i=0;i<N;i++){out.writeInt16LE(Math.round(clamp(Math.tanh(L[i]*sc*1.3)*0.95,-1,1)*32767),44+i*4);out.writeInt16LE(Math.round(clamp(Math.tanh(R[i]*sc*1.3)*0.95,-1,1)*32767),46+i*4)}
fs.writeFileSync(process.argv[3],out);console.log('ok',pk);
