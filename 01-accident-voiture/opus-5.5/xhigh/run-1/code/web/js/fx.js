// Particules et effets : neige qui court au ras du sol, gerbes de poudreuse, éclats de verre,
// vapeur du pot d'échappement et du moteur, ombre de contact, trace dans la neige.
import * as THREE from 'three';
import { rng } from './util.js';
import { HMAP, H } from './world.js';
import { NOISE } from './glsl.js';
import { MOON_DIR } from './sky.js';

// Éclairage commun des particules (lune + phares + feux de détresse)
export function makeLightUniforms() {
  return {
    uHeadPos: { value: [new THREE.Vector3(0, -999, 0), new THREE.Vector3(0, -999, 0)] },
    uHeadDir: { value: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)] },
    uHeadI: { value: [0, 0] },
    uHazPos: { value: new THREE.Vector3(0, -999, 0) }, uHazI: { value: 0 },
    uTailPos: { value: new THREE.Vector3(0, -999, 0) }, uTailI: { value: 0 },
    uAmb: { value: new THREE.Color(0.15, 0.18, 0.26) },
    uMoonDir: { value: MOON_DIR.clone() },
    uCam: { value: new THREE.Vector3() },
    uScale: { value: 1 },
    uHMap: { value: null },
    uHM: { value: new THREE.Vector4(HMAP.x0, HMAP.z0, HMAP.w, HMAP.d) },
  };
}
const LIGHT_GLSL = /* glsl */`
uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir[2]; uniform float uHeadI[2];
uniform vec3 uHazPos; uniform float uHazI; uniform vec3 uTailPos; uniform float uTailI;
uniform vec3 uAmb; uniform vec3 uMoonDir; uniform vec3 uCam; uniform float uScale;
uniform sampler2D uHMap; uniform vec4 uHM;
float groundAt(vec2 xz){ vec2 uv = (xz - uHM.xy) / uHM.zw; return texture2D(uHMap, uv).r; }
vec3 lightAt(vec3 p){
  vec3 V = normalize(uCam - p);
  vec3 L = uAmb * (0.8 + 1.2 * pow(max(dot(-V, uMoonDir), 0.0), 6.0));
  for (int i = 0; i < 2; i++) {
    vec3 d = p - uHeadPos[i];
    float dist = length(d);
    float c = dot(d / max(dist, 1e-3), uHeadDir[i]);
    float cone = smoothstep(0.80, 0.94, c);
    float fwd = 0.35 + 1.6 * pow(max(dot(d / max(dist, 1e-3), V), 0.0), 5.0);
    L += vec3(1.0, 0.9, 0.76) * uHeadI[i] * cone * fwd / (1.0 + dist * 0.4 + dist * dist * 0.05);
  }
  vec3 dh = p - uHazPos; L += vec3(1.0, 0.45, 0.06) * uHazI / (1.0 + dot(dh, dh) * 0.6);
  vec3 dt = p - uTailPos; L += vec3(1.0, 0.04, 0.02) * uTailI / (1.0 + dot(dt, dt) * 1.5);
  // saturation douce : la poudreuse ne « brûle » pas l'image
  return L / (1.0 + 0.35 * max(max(L.r, L.g), L.b));
}`;

// ------------------------------------------------------------- neige ambiante
export function buildDrift(LU) {
  const N = 26000, R = rng(5);
  const base = new Float32Array(N * 3), prm = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    base.set([R(), R(), R()], i * 3);
    const hi = R() < 0.18;
    prm.set([hi ? 1.5 + R() * 14 : Math.pow(R(), 2.2) * 1.6, 0.6 + R() * 0.8, R() * 100, hi ? 1 : 0], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('aPrm', new THREE.BufferAttribute(prm, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...LU, uT: { value: 0 }, uWind: { value: new THREE.Vector3(4.5, 0, 1.2) }, uBox: { value: 60 }, uI: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `${LIGHT_GLSL}
      attribute vec4 aPrm; uniform float uT, uBox, uI; uniform vec3 uWind; varying vec3 vC; varying float vA;
      void main(){
        float h = aPrm.x, sp = aPrm.y, ph = aPrm.z;
        vec2 w = uWind.xz * sp * (aPrm.w > 0.5 ? 0.5 : 1.0);
        vec2 xz = position.xz * uBox + w * uT + vec2(sin(uT * 1.3 + ph) * 0.4, cos(uT * 1.1 + ph * 1.7) * 0.4);
        xz = uCam.xz + (fract((xz - uCam.xz) / uBox + 0.5) - 0.5) * uBox;
        float y = groundAt(xz) + h + 0.15 * sin(uT * 2.0 + ph) * (h + 0.2);
        vec3 p = vec3(xz.x, y, xz.y);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;
        float sz = (aPrm.w > 0.5 ? 0.018 : 0.03) * 1080.0 * uScale / max(dist, 0.1);
        gl_PointSize = clamp(sz, 1.0, 14.0);
        float edge = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(xz - uCam.xz));
        vA = uI * edge * smoothstep(0.3, 1.5, dist) * (sz < 1.0 ? sz : 1.0) * (aPrm.w > 0.5 ? 0.9 : 0.5);
        vC = lightAt(p);
      }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord - 0.5; float a = exp(-dot(q, q) * 14.0) * vA; gl_FragColor = vec4(vC * a * 0.6, 1.0); }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  return pts;
}

// ------------------------------------------------------- gerbes de l'accident
// Particules au mouvement analytique (gravité + traînée linéaire), dans le temps de la simulation.
export function buildSpray(LU, spawns) {
  const N = spawns.length;
  const a0 = new Float32Array(N * 3), a1 = new Float32Array(N * 3), a2 = new Float32Array(N * 4), a3 = new Float32Array(N * 2);
  spawns.forEach((s, i) => {
    a0.set(s.p, i * 3); a1.set(s.v, i * 3); a2.set([s.t0, s.life, s.size, s.type], i * 4); a3.set([s.k, s.seed], i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a0, 3));
  g.setAttribute('aV', new THREE.BufferAttribute(a1, 3));
  g.setAttribute('aS', new THREE.BufferAttribute(a2, 4));
  g.setAttribute('aK', new THREE.BufferAttribute(a3, 2));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...LU, uT: { value: -10 }, uRealT: { value: 0 } },
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `${LIGHT_GLSL}
      attribute vec3 aV; attribute vec4 aS; attribute vec2 aK; uniform float uT, uRealT;
      varying vec3 vC; varying float vA; varying float vType; varying float vSeed;
      float h11(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        float age = uT - aS.x;
        vType = aS.w; vSeed = aK.y;
        if (age < 0.0 || age > aS.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        float k = aK.x;
        float e = (1.0 - exp(-k * age)) / k;
        vec3 p = position + aV * e;
        float gk = aS.w < 0.5 ? 1.1 : 9.81;
        p.y += -gk / k * (age - e);
        // la poudreuse retombe lentement et dérive avec le vent
        if (aS.w < 0.5) p += vec3(1.6, 0.25, 0.5) * age;
        float gy = groundAt(p.xz) + (aS.w < 0.5 ? 0.3 : 0.03);
        p.y = max(p.y, gy);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(-mv.z, 0.05);
        gl_Position = projectionMatrix * mv;
        float u = age / aS.y;
        float size = aS.z;
        float alpha;
        if (aS.w < 0.5) { size *= 1.0 + 3.0 * sqrt(u); alpha = 0.22 * (1.0 - u) * (1.0 - u) * smoothstep(0.0, 0.05, u); }
        else if (aS.w < 1.5) { alpha = 0.9 * (1.0 - smoothstep(0.7, 1.0, u)); }
        else { alpha = 1.0 * (1.0 - smoothstep(0.85, 1.0, u)); }
        float px = size * 1080.0 * uScale / dist * 0.5;
        gl_PointSize = clamp(px, 1.0, 400.0);
        vA = alpha * min(px, 1.0) * (aS.w < 0.5 ? smoothstep(0.6, 4.0, dist) : smoothstep(0.15, 0.6, dist));
        vec3 lit = lightAt(p);
        if (aS.w > 1.5) {
          // éclats de verre : scintillent quand ils tournent
          float fl = pow(h11(floor(uRealT * 24.0) + aK.y * 91.7), 6.0);
          lit *= 0.4 + 7.0 * fl;
        }
        vC = lit;
      }`,
    fragmentShader: `${NOISE}
      varying vec3 vC; varying float vA; varying float vType; varying float vSeed;
      void main(){
        vec2 q = gl_PointCoord - 0.5;
        float r2 = dot(q, q);
        float a;
        vec3 col;
        if (vType < 0.5) {
          float n = vnoise(gl_PointCoord * 3.0 + vSeed * 13.0);
          a = exp(-r2 * 9.0) * (0.6 + 0.6 * n) * vA;
          col = vC * 1.0;
        } else if (vType < 1.5) { a = smoothstep(0.25, 0.15, sqrt(r2)) * vA; col = vC * 1.1; }
        else { a = smoothstep(0.5, 0.0, sqrt(r2)) * vA; col = vC * 2.0; }
        gl_FragColor = vec4(col * a, a);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 7;
  return pts;
}

// --------------------------------------------- bouffées (pot d'échappement, vapeur)
export function buildPuffs(LU, max = 600) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), prm = new Float32Array(max * 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aP', new THREE.BufferAttribute(prm, 4).setUsage(THREE.DynamicDrawUsage));
  g.setDrawRange(0, 0);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...LU },
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `${LIGHT_GLSL}
      attribute vec4 aP; varying vec3 vC; varying float vA; varying float vSeed;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mv.z, 0.05);
        gl_Position = projectionMatrix * mv;
        float px = aP.x * 1080.0 * uScale / dist * 0.5;
        gl_PointSize = clamp(px, 1.0, 400.0);
        vA = aP.y * smoothstep(0.2, 0.8, dist);
        vC = lightAt(position) * aP.z;
        vSeed = aP.w;
      }`,
    fragmentShader: `${NOISE}
      varying vec3 vC; varying float vA; varying float vSeed;
      void main(){
        vec2 q = gl_PointCoord - 0.5;
        float n = vnoise(gl_PointCoord * 2.5 + vSeed * 7.0) * 0.6 + vnoise(gl_PointCoord * 6.0 - vSeed * 3.0) * 0.4;
        float a = exp(-dot(q, q) * 10.0) * (0.4 + 0.9 * n) * vA;
        gl_FragColor = vec4(vC * a * 1.3, a);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 8;
  const api = {
    mesh: pts,
    set(list) {
      const n = Math.min(list.length, max);
      for (let i = 0; i < n; i++) { const p = list[i]; pos.set(p.p, i * 3); prm.set([p.size, p.alpha, p.tint ?? 1, p.seed], i * 4); }
      g.attributes.position.needsUpdate = true; g.attributes.aP.needsUpdate = true;
      g.setDrawRange(0, n);
    },
  };
  return api;
}

// ---------------------------------------------------- ombre de contact (voiture)
export function buildContactShadow() {
  const g = new THREE.PlaneGeometry(2.4, 5.2); g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0.7 } }, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uA; varying vec2 vUv; void main(){ vec2 p = (vUv - 0.5) * 2.0; float d = length(p * vec2(1.0, 1.0)); float a = (1.0 - smoothstep(0.35, 1.0, d)) * uA; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 1;
  return mesh;
}

// ---------------------------------------------------------- trace dans la neige
export function buildTrail(points) {
  // points : [{x, z, t, w, dx, dz}] le long du parcours ; dx,dz = direction latérale (largeur)
  const pos = [], col = [], tt = [], idx = [];
  const R = rng(31);
  points.forEach((p, i) => {
    for (let k = -4; k <= 4; k++) {
      const o = (k / 4) * p.w * 0.5 * (0.85 + 0.3 * R());
      const x = p.x + p.dx * o, z = p.z + p.dz * o;
      pos.push(x, H(x, z) + 0.04, z);
      const edge = 1 - Math.abs(k) / 4;
      col.push(edge, R(), p.s === undefined ? 1 : p.s);
      tt.push(p.t);
    }
    if (i > 0) for (let k = 0; k < 8; k++) {
      const a = (i - 1) * 9 + k, b = a + 1, c = a + 9, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aE', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(tt, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.57, 0.68), roughness: 1.0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const uT = { value: -10 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = uT;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aE; attribute float aT; varying vec3 vE; varying float vT; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = aE; vT = aT; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uT; varying vec3 vE; varying float vT; varying vec3 vW;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float n = vnoise(vW.xz * 2.5) * 0.6 + vnoise(vW.xz * 9.0) * 0.4;
        float a = smoothstep(0.0, 0.75, vE.x) * smoothstep(0.3, 0.75, n + vE.x * 0.25) * smoothstep(0.05, 0.5, vE.z) * step(vT, uT);
        diffuseColor.rgb *= 0.8 + 0.4 * n;
        diffuseColor.a = a * 0.7;`);
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return { mesh, uT };
}
