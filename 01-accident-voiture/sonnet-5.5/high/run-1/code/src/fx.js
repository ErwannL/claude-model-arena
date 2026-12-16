// fx.js — GPU particles with closed-form motion (deterministic for any frame): dust/steam, sparks, glass shards, and drifting mist.
import * as THREE from 'three';

class Emitter {
  constructor() { this.p0 = []; this.v0 = []; this.t = []; }
  add(p, v, t0, life, size, seed = Math.random()) { this.p0.push(p[0], p[1], p[2]); this.v0.push(v[0], v[1], v[2]); this.t.push(t0, life, size, seed); }
  get count() { return this.t.length / 4; }
  geometry() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aP0', new THREE.InstancedBufferAttribute(new Float32Array(this.p0), 3));
    g.setAttribute('aV0', new THREE.InstancedBufferAttribute(new Float32Array(this.v0), 3));
    g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(this.t), 4));
    g.instanceCount = this.count;
    return g;
  }
}

const noiseGLSL = `
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;

export function makeDust(em, { steam = false } = {}) {
  const geo = em.geometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uT: { value: 0 }, uCol: { value: new THREE.Color(0.5, 0.45, 0.4) }, uLight: { value: new THREE.Color(1, 0.8, 0.6) },
      uFogCol: { value: new THREE.Color() }, uFogD: { value: 0.0015 },
      uL0: { value: new THREE.Vector4(0, -999, 0, 0) }, uL1: { value: new THREE.Vector4(0, -999, 0, 0) }, uLC: { value: new THREE.Color(1, 0.85, 0.6) },
      uSteam: { value: steam ? 1 : 0 }, uGrav: { value: 0 },
    },
    vertexShader: `
      attribute vec3 aP0; attribute vec3 aV0; attribute vec4 aT; uniform float uT; uniform float uSteam; varying vec2 vUv; varying float vA; varying vec3 vW; varying float vSeed; varying float vAge; varying float vDist;
      void main(){
        float age = uT - aT.x; float life = aT.y;
        if (age < 0.0 || age > life) { gl_Position = vec4(2.0,2.0,2.0,1.0); return; }
        float u = age / life;
        float k = uSteam > 0.5 ? 0.8 : 1.7;
        vec3 disp = aV0 * (1.0 - exp(-k*age)) / k + vec3(0.0, uSteam > 0.5 ? 0.9 : 0.55, 0.0) * (age - 0.5*age*age/life);
        // gentle wind
        disp += vec3(0.25, 0.0, 0.1) * age * age * 0.2;
        vec3 wp = aP0 + disp;
        float size = aT.z * (uSteam > 0.5 ? (0.5 + 2.2 * pow(u, 0.6)) : (0.5 + 2.0 * pow(u, 0.55)));
        vec4 mv = viewMatrix * vec4(wp, 1.0); vDist = length(mv.xyz);
        mv.xy += position.xy * size;
        gl_Position = projectionMatrix * mv;
        vUv = uv; vSeed = aT.w; vAge = u; vW = wp;
        vA = smoothstep(0.0, 0.08, u) * pow(1.0 - u, uSteam > 0.5 ? 1.2 : 1.6) * (uSteam > 0.5 ? 0.22 : 0.24);
      }`,
    fragmentShader: `
      uniform vec3 uCol, uLight, uFogCol, uLC; uniform float uFogD, uSteam; uniform vec4 uL0, uL1; varying vec2 vUv; varying float vA; varying vec3 vW; varying float vSeed; varying float vAge; varying float vDist;
      ${noiseGLSL}
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p);
        float n = vn(p * 3.0 + vSeed * 40.0) * 0.6 + vn(p * 7.0 - vSeed * 13.0) * 0.4;
        float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.55) * vA * smoothstep(2.5, 14.0, vDist);
        if (a < 0.003) discard;
        vec3 col = uCol * (0.55 + 0.5 * n) + uLight * smoothstep(-0.5, 0.8, p.y + n * 0.3) * 0.3;
        vec3 d0 = vW - uL0.xyz; col += uLC * uL0.w / (1.0 + dot(d0,d0) * 0.06);
        vec3 d1 = vW - uL1.xyz; col += uLC * uL1.w / (1.0 + dot(d1,d1) * 0.06);
        float dist = length(vW - cameraPosition); float f = 1.0 - exp(-uFogD*uFogD*dist*dist);
        col = mix(col, uFogCol, f);
        gl_FragColor = vec4(col, a);
      }`,
  });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 8;
  return m;
}

export function makeSparks(em) {
  const geo = em.geometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uT: { value: 0 }, uAspect: { value: 16 / 9 } },
    vertexShader: `
      attribute vec3 aP0; attribute vec3 aV0; attribute vec4 aT; uniform float uT; uniform float uAspect; varying float vA; varying float vS; varying vec2 vUv;
      void main(){
        float age = uT - aT.x; float life = aT.y;
        if (age < 0.0 || age > life) { gl_Position = vec4(2.0,2.0,2.0,1.0); return; }
        vec3 g = vec3(0.0,-9.81,0.0);
        vec3 wp = aP0 + aV0*age + 0.5*g*age*age; vec3 vel = aV0 + g*age;
        vec4 mv = viewMatrix * vec4(wp,1.0);
        vec3 vv = (viewMatrix * vec4(vel,0.0)).xyz;
        vec2 dir = normalize(vv.xy + 1e-4); vec2 nrm = vec2(-dir.y, dir.x);
        float len = aT.z * (0.6 + min(length(vv.xy) * 0.06, 2.4)); float wid = aT.z * 0.28;
        mv.xy += dir * position.x * len + nrm * position.y * wid;
        gl_Position = projectionMatrix * mv;
        float u = age / life; vA = (1.0 - u) * (1.0 - u); vS = aT.w; vUv = uv;
      }`,
    fragmentShader: `varying float vA; varying float vS; varying vec2 vUv;
      void main(){ vec2 p = vUv*2.0-1.0; float a = smoothstep(1.0, 0.0, abs(p.x)) * smoothstep(1.0, 0.2, abs(p.y)); vec3 hot = mix(vec3(1.0,0.45,0.12), vec3(1.0,0.9,0.7), vA); gl_FragColor = vec4(hot * (3.0 * a * vA), a*vA); }`,
  });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 9;
  return m;
}

export function makeShards(em) {
  const geo = em.geometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(0.8, 0.9, 1.0) } },
    vertexShader: `
      attribute vec3 aP0; attribute vec3 aV0; attribute vec4 aT; uniform float uT; varying float vA; varying vec2 vUv;
      void main(){
        float age = uT - aT.x; float life = aT.y;
        if (age < 0.0 || age > life) { gl_Position = vec4(2.0,2.0,2.0,1.0); return; }
        vec3 g = vec3(0.0,-9.81,0.0);
        vec3 wp = aP0 + aV0*age*exp(-0.35*age) + 0.5*g*age*age;
        vec4 mv = viewMatrix * vec4(wp,1.0);
        float rot = age * (8.0 + aT.w * 14.0) + aT.w * 6.28; float c = cos(rot), s = sin(rot);
        vec2 q = vec2(c*position.x - s*position.y, s*position.x + c*position.y);
        q.x *= 0.45 + 0.55 * abs(sin(age * (5.0 + aT.w * 9.0) + aT.w * 3.0));
        mv.xy += q * aT.z;
        gl_Position = projectionMatrix * mv;
        float flick = pow(abs(sin(age * (14.0 + aT.w * 20.0) + aT.w * 50.0)), 6.0);
        vA = (1.0 - age/life) * (0.15 + 0.85 * flick); vUv = uv;
      }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; varying vec2 vUv; void main(){ vec2 p = vUv*2.0-1.0; float a = smoothstep(1.0, 0.5, max(abs(p.x)+abs(p.y)*0.5, abs(p.y))); gl_FragColor = vec4(uCol * 4.0 * a * vA, a*vA); }`,
  });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 9;
  return m;
}

export { Emitter };

// ground mist sheets: big translucent planes with animated noise, faded near the camera
export function makeMist(level, size = 3200) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(0.7, 0.75, 0.85) }, uAmt: { value: 0.4 }, uFogCol: { value: new THREE.Color() }, uFogD: { value: 0.0015 }, uCenter: { value: new THREE.Vector2(0, 0) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uT, uAmt, uFogD; uniform vec3 uCol, uFogCol; uniform vec2 uCenter; varying vec3 vW;
      ${noiseGLSL}
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.02+vec2(5.2,1.7); a*=.5;} return s; }
      void main(){
        vec2 p = vW.xz * 0.0042 + vec2(uT*0.004, uT*0.0016);
        float n = fbm(p) * 0.65 + fbm(p*3.1 + 4.0) * 0.35;
        float cover = smoothstep(0.42, 0.75, n);
        float dist = length(vW - cameraPosition);
        float fade = smoothstep(25.0, 140.0, abs(cameraPosition.y - vW.y) * 3.0 + 0.0) ;
        float a = cover * uAmt * smoothstep(20.0, 160.0, dist) * (1.0 - smoothstep(2200.0, 3000.0, dist));
        a *= 1.0 - smoothstep(55.0, 160.0, cameraPosition.y - vW.y) * 0.0;
        float f = 1.0 - exp(-uFogD*uFogD*dist*dist);
        gl_FragColor = vec4(mix(uCol, uFogCol, f * 0.7), a);
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), mat); m.rotation.x = -Math.PI / 2; m.position.y = level; m.frustumCulled = false; m.renderOrder = 4;
  return m;
}
