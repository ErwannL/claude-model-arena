// Dust, tyre smoke and steam: GPU particles whose whole life is a closed-form function of time,
// spawned from the simulation's contact events. Lit per particle by the scene's few key lights.
import * as THREE from 'three';
import { mulberry32 } from '../lib/rng.js';
import { FOG_UNIFORMS, SKY_UNIFORMS } from '../world/fog.js';

export const DUST_UNIFORMS = {
  uT: { value: 0 },
  uWind: { value: new THREE.Vector3(0.55, 0.0, -0.70) },
  uAmb: { value: new THREE.Color(0.05, 0.07, 0.13) },
  uHeadP0: { value: new THREE.Vector3() }, uHeadD0: { value: new THREE.Vector3(1, 0, 0) }, uHeadI0: { value: 0 },
  uHeadP1: { value: new THREE.Vector3() }, uHeadD1: { value: new THREE.Vector3(1, 0, 0) }, uHeadI1: { value: 0 },
  uMetDir: { value: new THREE.Vector3(0, 1, 0) }, uMetI: { value: 0 }, uMetCol: { value: new THREE.Color(0.72, 1.0, 0.88) },
  uHazP: { value: new THREE.Vector3() }, uHazI: { value: 0 },
  uTailP: { value: new THREE.Vector3() }, uTailI: { value: 0 },
  uOpacity: { value: 1 },
  // keep the car readable: thin the dust that sits between the lens and the wreck
  uCarP: { value: new THREE.Vector3() }, uCarR: { value: 2.4 }, uClear: { value: 0 },
};

export function createDust(sim) {
  const R = mulberry32(99);
  const P = []; // particles: [t0, x, y, z, vx, vy, vz, size0, grow, life, alpha, kind]
  const add = (t0, x, y, z, vx, vy, vz, size0, grow, life, alpha, kind = 0) => P.push([t0, x, y, z, vx, vy, vz, size0, grow, life, alpha, kind]);

  for (const e of sim.events) {
    if (e.type === 'dust') {
      const n = 1 + Math.floor(e.k * 2.5);
      for (let i = 0; i < n; i++) {
        add(e.t + R() * 0.03, e.x + (R() - 0.5) * 0.4, e.y + 0.1, e.z + (R() - 0.5) * 0.4,
          e.vx * (0.15 + R() * 0.25) + (R() - 0.5) * 1.5, 0.6 + R() * 1.6 * e.k, e.vz * (0.15 + R() * 0.25) + (R() - 0.5) * 1.5,
          0.35 + R() * 0.4, 1.4 + R() * 1.6, 5 + R() * 6, 0.04 + 0.07 * e.k, 0);
      }
    } else if (e.type === 'impact' && !e.road) {
      const n = Math.min(22, 6 + Math.floor(e.vn * 2.5));
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, sp = (0.5 + R() * 2.2) * Math.min(e.vn, 7) * 0.5;
        add(e.t + R() * 0.05, e.x + (R() - 0.5) * 1.2, e.y + 0.15 + R() * 0.3, e.z + (R() - 0.5) * 1.2,
          Math.cos(a) * sp, 0.8 + R() * 2.8, Math.sin(a) * sp, 0.5 + R() * 0.6, 1.6 + R() * 1.8, 7 + R() * 9, 0.07 + R() * 0.05, 0);
      }
    } else if (e.type === 'scrape') {
      add(e.t, e.x, e.y + 0.05, e.z, e.vx * 0.2, 0.3, e.vz * 0.2, 0.25, 0.8, 2.5, 0.1, 1);
    }
  }
  // tyre smoke while sliding on the asphalt
  sim.skid.forEach((list) => list.forEach((s, j) => {
    if (s.road && j % 2 === 0) add(s.t, s.x, s.y + 0.15, s.z, (R() - 0.5) * 0.8, 0.4 + R() * 0.6, (R() - 0.5) * 0.8, 0.3, 1.1 + R(), 3 + R() * 2, 0.10 * s.a, 1);
  }));
  // steam from the broken radiator, rising for the rest of the film
  for (let t = 18.4; t < 32; t += 0.07) {
    const k = Math.min(1, (t - 18.4) / 1.5);
    P.push(['steam', t + R() * 0.05, R(), R(), R(), k]);
  }
  // the lingering cloud over the crash site: it rises once the car has passed through,
  // mostly beyond the wreck (as seen from the road) so the tumble stays readable
  for (let i = 0; i < 34; i++) {
    const t = 18.3 + R() * 1.6;
    add(t, -29 + R() * 13, 0.4 + R() * 0.8, -13 + R() * 9, (R() - 0.5) * 0.6, 0.15 + R() * 0.35, (R() - 0.5) * 0.6, 1.4 + R() * 1.4, 0.9 + R() * 0.8, 9 + R() * 12, 0.045 + R() * 0.03, 0);
  }
  return P;
}

export function buildDustMesh(particles, steamSource) {
  // resolve steam particles (they need the car's resting front position)
  const R = mulberry32(5);
  const list = [];
  for (const p of particles) {
    if (p[0] === 'steam') {
      const [, t, a, b, c, k] = p;
      const s = steamSource;
      list.push([t, s.x + (a - 0.5) * 0.5, s.y + (b - 0.5) * 0.2, s.z + (c - 0.5) * 0.5, (R() - 0.5) * 0.15, 0.45 + R() * 0.35, (R() - 0.5) * 0.15, 0.12, 0.65 + R() * 0.3, 5.5 + R() * 2.5, 0.07 * k, 2]);
    } else list.push(p);
  }
  const n = list.length;
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
  const a0 = new Float32Array(n * 4), a1 = new Float32Array(n * 4), a2 = new Float32Array(n * 4);
  list.forEach((p, i) => {
    a0.set([p[0], p[1], p[2], p[3]], i * 4);
    a1.set([p[4], p[5], p[6], p[7]], i * 4);
    a2.set([p[8], p[9], p[10], p[11] + (i % 97) / 97 * 0.9], i * 4);
  });
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(a0, 4));
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(a1, 4));
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(a2, 4));
  g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...DUST_UNIFORMS, ...FOG_UNIFORMS, ...SKY_UNIFORMS },
    vertexShader: /* glsl */`
      attribute vec4 aA, aB, aC;
      uniform float uT; uniform vec3 uWind; uniform vec3 uAmb;
      uniform vec3 uHeadP0, uHeadD0, uHeadP1, uHeadD1; uniform float uHeadI0, uHeadI1;
      uniform vec3 uMetDir, uMetCol; uniform float uMetI;
      uniform vec3 uHazP; uniform float uHazI; uniform vec3 uTailP; uniform float uTailI;
      uniform vec3 uCarP; uniform float uCarR, uClear;
      varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
      float spot(vec3 p, vec3 lp, vec3 ld, float I){
        vec3 L = p - lp; float d = length(L); L /= d;
        float c = dot(L, ld);
        return I * smoothstep(0.78, 0.95, c) / (d * d + 2.0);
      }
      void main(){
        float age = uT - aA.x;
        float life = aC.y;
        vUv = uv - 0.5; vSeed = aC.w;
        if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        float kind = floor(aC.w);
        float drag = kind > 1.5 ? 0.6 : 1.6;
        float tau = (1.0 - exp(-drag * age)) / drag;
        vec3 p = aA.yzw + aB.xyz * tau + uWind * age * (kind > 1.5 ? 0.6 : 0.85);
        // settle back down slowly (heavy grains) / rise (steam)
        p.y += kind > 1.5 ? 0.0 : -0.05 * age * age * 0.3;
        float size = aB.w + aC.x * sqrt(age) * 0.9;
        p.y = max(p.y, size * 0.35);
        // a puff thins out as it grows (same mass spread over a larger area), and fades with age
        float a = aC.z * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(life * 0.3, life, age));
        a *= pow(clamp(aB.w / size, 0.0, 1.0), 1.2);
        // never fill the lens: fade particles that come too close to the camera
        a *= smoothstep(0.6, 2.5, length(p - cameraPosition) - size * 0.5);
        if (uClear > 0.0 && kind < 1.5) {
          vec3 toCar = uCarP - cameraPosition; float dc = length(toCar); vec3 dirC = toCar / dc;
          vec3 rel = p - cameraPosition; float along = dot(rel, dirC);
          float off = max(length(rel - dirC * along) - size * 0.4, 0.0) * dc / max(along, 0.5);
          float front = smoothstep(dc + 1.5, dc - 1.0, along);
          a *= 1.0 - uClear * 0.85 * front * (1.0 - smoothstep(uCarR * 0.7, uCarR * 1.5, off));
        }
        // lighting at the particle centre
        vec3 col = uAmb;
        col += vec3(1.0, 0.92, 0.80) * (spot(p, uHeadP0, uHeadD0, uHeadI0) + spot(p, uHeadP1, uHeadD1, uHeadI1));
        col += uMetCol * uMetI * 0.08;
        vec3 hz = p - uHazP; col += vec3(1.0, 0.42, 0.06) * uHazI / (dot(hz, hz) + 1.0);
        vec3 tl = p - uTailP; col += vec3(1.0, 0.05, 0.03) * uTailI / (dot(tl, tl) + 0.5);
        vec3 tint = kind > 1.5 ? vec3(0.85, 0.88, 0.92) : (kind > 0.5 ? vec3(0.75, 0.74, 0.72) : vec3(0.78, 0.62, 0.48));
        vCol = col * tint;
        vA = a;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float rot = aC.w * 6.28 + age * 0.3;
        vec2 q = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * position.xy;
        vec3 wp = p + (right * q.x + up * q.y) * size;
        vFogWP = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`.replace('void main(){', 'varying vec3 vFogWP;\nvoid main(){'),
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
      varying vec3 vFogWP;
      uniform float uOpacity;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        float r = length(vUv) * 2.0;
        if (r > 1.0 || vA <= 0.0) discard;
        vec2 q = vUv * 3.0 + vSeed * 17.0;
        float n = n2(q) * 0.6 + n2(q * 2.3) * 0.4;
        float a = vA * smoothstep(1.0, 0.15, r) * (0.45 + 0.75 * n) * uOpacity;
        gl_FragColor = vec4(vCol * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, count: n };
}
