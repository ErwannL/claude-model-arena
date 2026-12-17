// Dust, smoke and sparks. Each particle is a pure function of story time: its
// position is computed in the vertex shader from its birth time, so any frame
// can be drawn directly without simulating the particles frame by frame.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const vert = /* glsl */ `
  attribute vec3 aVel;
  attribute float aBirth;
  attribute float aLife;
  attribute float aSize;
  attribute vec4 aCol;
  uniform float uS;
  uniform float uPx;
  uniform float uDrag;
  uniform vec3 uG;
  varying vec4 vCol;
  void main() {
    float age = uS - aBirth;
    float alive = step(0.0, age) * step(age, aLife);
    float k = uDrag;
    float e = 1.0 - exp(-k * age);
    vec3 p = position + aVel * (e / k) + uG * (age / k - e / (k * k));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float life = clamp(age / aLife, 0.0, 1.0);
    float grow = 1.0 + 1.5 * life;
    gl_PointSize = aSize * grow * uPx / max(-mv.z, 0.1) * alive;
    gl_PointSize = min(gl_PointSize, 320.0);
    float fade = smoothstep(0.0, 0.06, age) * pow(1.0 - life, 1.5);
    vCol = vec4(aCol.rgb, aCol.a * fade * alive);
    gl_Position = projectionMatrix * mv;
  }
`;

const frag = /* glsl */ `
  varying vec4 vCol;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    float a = smoothstep(1.0, 0.0, r);
    a = a * a * (3.0 - 2.0 * a);
    float alpha = vCol.a * a;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(vCol.rgb, alpha);
  }
`;

function system(list, { additive = false, gravity = [0, -1, 0], drag = 1 } = {}) {
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const birth = new Float32Array(n);
  const life = new Float32Array(n);
  const size = new Float32Array(n);
  const col = new Float32Array(n * 4);
  list.forEach((p, i) => {
    pos.set(p.p, i * 3);
    vel.set(p.v, i * 3);
    birth[i] = p.birth;
    life[i] = p.life;
    size[i] = p.size;
    col.set(p.c, i * 4);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  g.setAttribute('aBirth', new THREE.BufferAttribute(birth, 1));
  g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e6);
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uS: { value: 0 },
      uPx: { value: 1000 },
      uDrag: { value: drag },
      uG: { value: new THREE.Vector3(...gravity) },
    },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return { points, mat };
}

// Build the particle systems from the physics events.
export function buildFx(events) {
  const rnd = mulberry32(555);
  const dust = [];
  const smoke = [];
  const sparks = [];
  const dir = (up) => {
    // Random direction in the upper hemisphere (or sphere when up is 0).
    const a = rnd() * Math.PI * 2;
    const y = up + rnd() * (1 - up);
    const s = Math.sqrt(Math.max(0, 1 - y * y));
    return [Math.cos(a) * s, y, Math.sin(a) * s];
  };
  for (const e of events) {
    if (e.kind === 'impact' || e.kind === 'hit') {
      const big = e.src === 'rock' || e.src === 'car' || e.kind === 'hit';
      const r = e.r ?? 0.8;
      const count = Math.min(90, Math.max(8, Math.round(6 + e.speed * 1.1 + r * 10)));
      for (let i = 0; i < count; i++) {
        const d = dir(0.15);
        const sp = (1.5 + rnd() * 3.5 + e.speed * 0.1) * (big ? 1.2 : 0.7);
        dust.push({
          p: [e.p[0] + (rnd() - 0.5) * r, e.p[1] + rnd() * r * 0.5, e.p[2] + (rnd() - 0.5) * r],
          v: [d[0] * sp, d[1] * sp * 0.7 + 0.8, d[2] * sp],
          birth: e.S + rnd() * 0.12,
          life: 2.2 + rnd() * 2.2,
          size: (big ? 1.0 : 0.6) + rnd() * 1.1 + r * 0.3,
          c: [0.34, 0.29, 0.23, 0.14 + rnd() * 0.08].map((v, k) => (k < 3 ? v * (0.85 + rnd() * 0.3) : v)),
        });
      }
    } else if (e.kind === 'slide') {
      for (let i = 0; i < 2; i++) {
        const d = dir(0.4);
        smoke.push({
          p: [e.p[0] + (rnd() - 0.5) * 0.6, e.p[1] + 0.2, e.p[2] + (rnd() - 0.5) * 0.6],
          v: [d[0] * 1.2 - 2.0, 0.8 + rnd() * 1.4, d[2] * 1.2],
          birth: e.S + rnd() * 0.05,
          life: 1.4 + rnd() * 1.0,
          size: 1.2 + rnd() * 1.2,
          c: [0.42, 0.39, 0.35, 0.22],
        });
      }
    } else if (e.kind === 'spark') {
      for (let i = 0; i < 16; i++) {
        const d = dir(0.25);
        const sp = 4 + rnd() * 9;
        sparks.push({
          p: [e.p[0], e.p[1] + 0.1, e.p[2]],
          v: [d[0] * sp, d[1] * sp, d[2] * sp],
          birth: e.S + rnd() * 0.03,
          life: 0.25 + rnd() * 0.35,
          size: 0.07 + rnd() * 0.09,
          c: [3.2, 1.7, 0.6, 1],
        });
      }
    }
  }
  return {
    dust: system(dust, { gravity: [0, -2.2, 0], drag: 0.9 }),
    smoke: system(smoke, { gravity: [0, 0.6, 0], drag: 0.9 }),
    sparks: system(sparks, { additive: true, gravity: [0, -9.8, 0], drag: 0.7 }),
    counts: { dust: dust.length, smoke: smoke.length, sparks: sparks.length },
  };
}
