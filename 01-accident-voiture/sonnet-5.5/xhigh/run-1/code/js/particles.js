'use strict';
/* ===== Particules : neige soulevée, étincelles, éclats de verre, bouffées de nuage — évaluées analytiquement sur le GPU ===== */
const Particles = { data: null, n: 0 };
Particles.build = function () {
  const R = rng(99173); const out = []; // [p0.xyz,birth, v0.xyz,life, size0,size1,seed,type, alpha,r,g,b]
  const add = (p, birth, v, life, s0, s1, type, am = 1, tint = [1, 1, 1]) => out.push(p[0], p[1], p[2], birth, v[0], v[1], v[2], life, s0, s1, R(), type, am, tint[0], tint[1], tint[2]);
  const rnd = (a, b) => a + (b - a) * R();
  const rv = (s) => [(R() - 0.5) * 2 * s, (R() - 0.5) * 2 * s, (R() - 0.5) * 2 * s];
  const wheelWorld = (st, i) => { const x = i < 2 ? CAR.axleF : CAR.axleR, z = (i % 2 === 0 ? 1 : -1) * CAR.trackHalf; const l = Q.rot(st.q, [x, 0.05, z]); return V3.add(st.pos, l); };
  const P = Sim.P;
  // (a) poudreuse légère derrière les roues arrière pendant le trajet
  for (let ts = 0.5; ts < P.tIce; ts += 0.075) {
    const st = Sim.at(ts); const f = Q.rot(st.q, [1, 0, 0]);
    for (const wi of [2, 3]) { const p = wheelWorld(st, wi); const sp = 14;
      add(p, ts, V3.add(V3.scale(f, -sp * 0.35), [rnd(-0.6, 0.6), rnd(0.8, 2.0), rnd(-0.6, 0.6)]), rnd(1.1, 1.9), 0.22, rnd(1.0, 1.8), 0, 0.30); }
  }
  // (b) glissade : grosse gerbe latérale
  const tIceEnd = Sim.tHit + 1.6;
  for (let ts = P.tIce; ts < tIceEnd; ts += 0.016) {
    const st = Sim.at(ts), st2 = Sim.at(ts + 0.02); const vel = V3.scale(V3.sub(st2.pos, st.pos), 1 / 0.02); const sp = V3.len(vel);
    const f = Q.rot(st.q, [1, 0, 0]), r = Q.rot(st.q, [0, 0, 1]);
    const k = sstep(P.tIce, P.tIce + 0.8, ts);
    for (let wi = 0; wi < 4; wi++) { const p = wheelWorld(st, wi);
      const sl = V3.sub(vel, V3.scale(f, V3.dot(vel, f)));  // glissement latéral
      const back = V3.scale(vel, -0.12);
      add(p, ts, V3.add(V3.add(back, V3.scale(sl, -0.25 * k)), [rnd(-1.5, 1.5), rnd(1.5, 4.5) * (0.4 + k), rnd(-1.5, 1.5)]), rnd(1.4, 2.4), 0.35, rnd(2.0, 3.8), 0, 0.55 * (0.4 + 0.6 * k)); }
  }
  // (c) impacts
  for (const e of Sim.events) {
    if (e.kind === 'ground' || e.kind === 'wheelHit') {
      const nP = Math.min(90, Math.round(18 + e.speed * 9)); const n = e.n || [0, 1, 0];
      for (let i = 0; i < nP; i++) { const dir = V3.norm(V3.add(V3.scale(n, 1.1), rv(1))); const sp = rnd(2, 6 + e.speed * 1.3);
        add(V3.add(e.pos, rv(0.4)), e.t + rnd(0, 0.06), V3.scale(dir, sp), rnd(1.6, 3.4), 0.4, rnd(2.5, 6.5 + e.speed * 0.3), 0, 0.8); }
      for (let i = 0; i < 60; i++) { const dir = V3.norm(V3.add(V3.scale(n, 1.4), rv(1))); add(V3.add(e.pos, rv(0.3)), e.t, V3.scale(dir, rnd(3, 11)), rnd(0.6, 1.6), 0.05, 0.03, 1, 1.0, [1, 1, 1]); } // cristaux de neige scintillants
    }
    if (e.kind === 'wall') { // étincelles
      for (let i = 0; i < 170; i++) { const dir = V3.norm([rnd(-1, 1), rnd(0.1, 1.2), rnd(-1, 1)]); add(V3.add(e.pos, rv(0.5)), e.t + rnd(0, 0.5), V3.scale(dir, rnd(4, 16)), rnd(0.35, 1.1), 0.045, 0.03, 2, 1.0, [1.0, 0.62, 0.22]); }
    }
  }
  // étincelles continues pendant la glissade contre la glissière
  for (let ts = Sim.tHit - 0.05; ts < Sim.tHit + 0.75; ts += 0.012) {
    const st = Sim.at(ts); const lp = Q.rot(st.q, [rnd(-1.6, 1.6), 0.28, 0.82]); const p = V3.add(st.pos, lp);
    const a = Math.atan2(p[2], p[0]); const dir = [Math.cos(a) * rnd(0.2, 1), rnd(0.2, 1.3), Math.sin(a) * rnd(0.2, 1)]; add(p, ts, V3.scale(V3.norm(V3.add(dir, rv(0.6))), rnd(3, 11)), rnd(0.3, 0.9), 0.04, 0.025, 2, 1.0, [1.0, 0.6, 0.2]);
  }
  // poussière de neige qui s'envole au contact de la glissière
  for (let i = 0; i < 70; i++) { const st = Sim.at(Sim.tHit); const p = V3.add(st.pos, [0, 0.5, 0]); const a = Math.atan2(p[2], p[0]);
    add(V3.add(p, rv(1.2)), Sim.tHit + rnd(0, 0.5), [Math.cos(a) * rnd(0, 5) + rnd(-2, 2), rnd(1, 6), Math.sin(a) * rnd(0, 5) + rnd(-2, 2)], rnd(1.4, 2.6), 0.5, rnd(3, 6), 0, 0.7); }
  // (f) éclats de verre
  if (Sim.glassT > 0) { const st = Sim.at(Sim.glassT), st2 = Sim.at(Sim.glassT + 0.03); const vel = V3.scale(V3.sub(st2.pos, st.pos), 1 / 0.03);
    for (let i = 0; i < 260; i++) { const lp = [rnd(0.1, 0.7), rnd(0.9, 1.4), rnd(-0.5, 0.5)]; const p = V3.add(st.pos, Q.rot(st.q, lp));
      add(p, Sim.glassT + rnd(0, 0.05), V3.add(V3.scale(vel, 0.9), V3.scale(V3.norm(rv(1)), rnd(1.5, 8))), rnd(2.0, 4.2), 0.045, 0.035, 1, 1.0, [1.0, 0.96, 0.9]); } }
  // (d) traînée de poudre pendant la chute libre / roulade
  for (let ts = Sim.tHit + 0.8; ts < Sim.tEnd - 0.2; ts += 0.035) {
    const st = Sim.at(ts), st2 = Sim.at(ts + 0.03); const vel = V3.scale(V3.sub(st2.pos, st.pos), 1 / 0.03); const near = Math.max(0, H(st.pos[0], st.pos[2]) + 14 - st.pos[1]);
    if (near <= 0 && ts < Sim.tHit + 3) continue; const k = clamp(near / 14, 0, 1);
    for (let j = 0; j < 2; j++) add(V3.add(st.pos, [rnd(-0.8, 0.8), rnd(0.2, 1.2), rnd(-0.8, 0.8)]), ts, V3.add(V3.scale(vel, 0.12), rv(1.8)), rnd(2.0, 3.6), 0.9, rnd(4, 9), 0, 0.5 * (0.35 + 0.65 * k));
  }
  // (g) entrée dans les nuages
  { let tc = -1; for (let ts = Sim.tHit; ts < Sim.tEnd; ts += 0.01) { if (Sim.at(ts).pos[1] < 0) { tc = ts; break; } }
    Sim.tCloud = tc > 0 ? tc : Sim.tEnd - 1; const st = Sim.at(Sim.tCloud);
    for (let i = 0; i < 90; i++) { const a = rnd(0, TAU), rr = Math.sqrt(R()); const sp = rnd(4, 16) * (0.3 + rr);
      add([st.pos[0] + Math.cos(a) * rr * 5, rnd(-2, 3), st.pos[2] + Math.sin(a) * rr * 5], Sim.tCloud + rnd(0, 0.35), [Math.cos(a) * sp, rnd(2, 12) * (1.1 - rr * 0.5), Math.sin(a) * sp], rnd(3.5, 7), rnd(6, 11), rnd(24, 52), 3, 0.9);
    }
  }
  // flocons / poudrin emporté par le vent dans le plan final
  for (let i = 0; i < 220; i++) { add([rnd(-120, 380), rnd(40, 140), rnd(-120, 260)], rnd(Sim.tHit + 5, Sim.tHit + 9), [rnd(2, 7), rnd(-0.3, 0.4), rnd(-1, 1)], rnd(5, 9), 0.05, 0.04, 1, 0.5, [1, 0.93, 0.85]); }
  Particles.data = new Float32Array(out); Particles.n = out.length / 16;
};
const VS_PART = GL_HEAD + `
layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; layout(location=2) in vec4 a2; layout(location=3) in vec4 a3;
uniform mat4 uVP; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uCam; uniform float uTs;
out vec2 vUv; out float vAlpha; out float vType; out float vSeed; out vec3 vW; out float vAge; out vec3 vTint; out float vU;
void main(){
  vec2 c=vec2((gl_VertexID&1)==1?1.:-1., (gl_VertexID&2)==2?1.:-1.);
  float age=uTs-a0.w, life=a1.w; float type=a2.w;
  if(age<0.||age>life){ gl_Position=vec4(2.,2.,2.,1.); vAlpha=0.; vUv=vec2(0.); vType=0.; vSeed=0.; vW=vec3(0.); vAge=0.; vTint=vec3(1.); vU=0.; return; }
  float u=age/life;
  float k=type<0.5?1.5:(type<1.5?0.12:(type<2.5?0.06:0.5));
  float gr=type<0.5?-1.3:(type<1.5?-9.8:(type<2.5?-9.8:-0.4));
  float f=(1.-exp(-k*age))/k;
  vec3 p=a0.xyz+a1.xyz*f+vec3(0.,gr*(age-f)/k,0.);
  vec3 vel=a1.xyz*exp(-k*age)+vec3(0.,gr*f,0.);
  float size=mix(a2.x,a2.y,1.-pow(1.-u,type<0.5?2.5:1.5));
  vec3 pw;
  if(type>1.5&&type<2.5){ // étincelle : traînée selon la vitesse
    vec3 d=normalize(vel+1e-4); vec3 vd=normalize(p-uCam); vec3 sd=normalize(cross(d,vd)); float len=min(length(vel)*0.035,0.9)+size;
    pw=p+d*c.y*len+sd*c.x*size;
  } else pw=p+(uRight*c.x+uUp*c.y)*size;
  float fi=smoothstep(0.,0.06,u), fo=1.-smoothstep(type<2.5?(type<0.5?0.30:0.7):0.45,1.,u);
  vAlpha=fi*fo*a3.x*(type>2.5?1.:smoothstep(-8.,6.,p.y));
  vUv=c; vType=type; vSeed=a2.z; vW=pw; vAge=age; vTint=a3.yzw; vU=u;
  gl_Position=uVP*vec4(pw,1.);
}`;
const FS_PART = GL_HEAD + GL_CONST + GL_NOISE + GL_LIGHT + GL_FS_OUT + `
in vec2 vUv; in float vAlpha; in float vType; in float vSeed; in vec3 vW; in float vAge; in vec3 vTint; in float vU;
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd;
void main(){
  if(vAlpha<=0.001) discard;
  vec3 rd=normalize(vW-uCam); float mu=max(dot(rd,uSun),0.);
  if(vType<0.5||vType>2.5){
    float r=length(vUv); if(r>1.) discard;
    float n=vnoise(vUv*2.6+vSeed*31.+vAge*0.35); float n2=vnoise(vUv*6.+vSeed*7.+vAge*0.6);
    float a=smoothstep(1.,0.15,r+(n-0.5)*0.75+(n2-0.5)*0.25);
    vec3 N=normalize(uRight*vUv.x*0.9+uUp*vUv.y*0.9-uFwd*sqrt(max(1.-r*r,0.05)));
    float vis=bakedVis(vW,0);
    float ndl=dot(N,uSun); float wrap=clamp((ndl+0.5)/1.5,0.,1.);
    vec3 col=vec3(0.96,0.97,1.0)*(uSunCol*wrap*wrap*vis*0.85+ambientL(N)*1.15)+uSunCol*vis*pow(mu,3.)*0.55*(1.-r*0.5);
    col*=vTint; col=applyFog(col,vW);
    float al=a*vAlpha; fragColor=vec4(col*al,al);
  } else if(vType<1.5){ // scintillement
    float r=length(vUv); if(r>1.) discard;
    float fl=pow(abs(sin(vAge*(18.+vSeed*40.)+vSeed*30.)),14.);
    float g=(0.15+fl*1.0)*smoothstep(1.,0.2,r);
    vec3 col=uSunCol*vTint*g*28.*smoothstep(0.0,0.1,uSun.y+0.1);
    fragColor=vec4(col*vAlpha,0.);
  } else { // étincelle
    float x=abs(vUv.x), y=abs(vUv.y); float g=smoothstep(1.,0.,x)*smoothstep(1.,0.,y*y);
    vec3 col=vTint*vec3(5.,3.,1.2)*g*(1.-vU*0.7);
    fragColor=vec4(col*vAlpha,0.);
  }
}`;
const ParticleObj = {
  init() {
    this.p = new Prog('part', VS_PART, FS_PART);
    this.vbo = mkBuf(Particles.data);
    const st = 64; gl.bindVertexArray(null);
    this.vao = mkVAO([[0, 4, gl.FLOAT, false, st, 0, 1], [1, 4, gl.FLOAT, false, st, 16, 1], [2, 4, gl.FLOAT, false, st, 32, 1], [3, 4, gl.FLOAT, false, st, 48, 1]], this.vbo, null);
  },
  after(cm, cam, S) {
    if (!Particles.n) return;
    const p = this.p.use(); RN.setCommon(p, cam, S);
    const V = cm.V; const right = [V[0], V[4], V[8]], up = [V[1], V[5], V[9]], fwd = [-V[2], -V[6], -V[10]];
    p.m('uVP', cm.VP).v('uRight', right).v('uUp', up).v('uFwd', fwd).f('uTs', S.ts);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Particles.n);
  },
};
