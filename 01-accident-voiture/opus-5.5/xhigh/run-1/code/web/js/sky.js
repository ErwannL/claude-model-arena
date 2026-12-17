// Le ciel : dôme, étoiles, lune, aurore boréale. Tout suit la caméra (à l'infini).
import * as THREE from 'three';
import { rng } from './util.js';
import { NOISE } from './glsl.js';

export const MOON_DIR = new THREE.Vector3(-0.06, 0.135, 1.0).normalize();
export const HORIZON = new THREE.Color(0.020, 0.034, 0.070);

const azDir = (a, e = 0) => new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));

export function buildSky() {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uAurora: { value: 0 }, uScale: { value: 1 }, uMoonDir: { value: MOON_DIR }, uGround: { value: new THREE.Color(0, 0, 0) } };

  // ---- dôme
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(480, 64, 32),
    new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        ${NOISE}
        varying vec3 vDir; uniform vec3 uMoonDir; uniform float uAurora; uniform vec3 uGround;
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 hor = vec3(${HORIZON.r.toFixed(4)}, ${HORIZON.g.toFixed(4)}, ${HORIZON.b.toFixed(4)});
          vec3 zen = vec3(0.0025, 0.0045, 0.0125);
          vec3 c = mix(hor, zen, pow(clamp(h, 0.0, 1.0), 0.45));
          c = h < 0.0 ? mix(hor * 0.9, uGround, smoothstep(0.0, -0.08, h)) : c;
          float m = max(dot(d, uMoonDir), 0.0);
          c += vec3(0.008, 0.011, 0.020) * pow(m, 10.0) + vec3(0.03, 0.033, 0.04) * pow(m, 300.0) + vec3(0.12, 0.11, 0.10) * pow(m, 6000.0);
          // lueur verte de l'aurore, basse sur l'horizon nord
          vec2 hd = normalize(d.xz + 1e-5);
          float north = smoothstep(-0.3, 1.0, dot(hd, normalize(vec2(0.25, -1.0))));
          c += vec3(0.010, 0.050, 0.030) * uAurora * north * exp(-max(h, 0.0) * 3.5);
          // voie lactée très discrète
          vec3 mw = normalize(vec3(0.5, 0.8, 0.3));
          float band = exp(-pow(dot(d, mw) * 6.0, 2.0));
          c += vec3(0.010, 0.011, 0.016) * band * (0.5 + fbm2(d.xz * 9.0 + d.y * 5.0)) * smoothstep(0.0, 0.3, h);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
  dome.renderOrder = -10;
  group.add(dome);

  // ---- étoiles
  const R = rng(4242);
  const N = 6500;
  const sp = new Float32Array(N * 3), ss = new Float32Array(N), sc = new Float32Array(N * 3), sph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let v;
    do { v = new THREE.Vector3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1); } while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
    v.normalize(); if (v.y < -0.05) v.y = -v.y;
    sp.set([v.x * 440, v.y * 440, v.z * 440], i * 3);
    const mag = Math.pow(R(), 9.0);
    ss[i] = 0.5 + mag * 6.0;
    const tcol = R();
    const col = tcol < 0.2 ? [1.0, 0.82, 0.65] : tcol < 0.55 ? [0.85, 0.9, 1.0] : [1, 1, 1];
    const b = 0.25 + mag * 6.0;
    sc.set([col[0] * b, col[1] * b, col[2] * b], i * 3);
    sph[i] = R() * 100;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('aSize', new THREE.BufferAttribute(ss, 1));
  sg.setAttribute('aCol', new THREE.BufferAttribute(sc, 3));
  sg.setAttribute('aPh', new THREE.BufferAttribute(sph, 1));
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `
      attribute float aSize; attribute vec3 aCol; attribute float aPh;
      uniform float uTime; uniform float uScale; uniform vec3 uMoonDir; varying vec3 vCol;
      void main(){
        vec3 d = normalize(position);
        float ext = smoothstep(0.0, 0.25, d.y);
        float moon = 1.0 - 0.8 * pow(max(dot(d, uMoonDir), 0.0), 30.0);
        float tw = 0.75 + 0.25 * sin(uTime * (3.0 + fract(aPh) * 4.0) + aPh);
        vCol = aCol * ext * moon * tw;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(aSize * uScale, 1.0);
      }`,
    fragmentShader: `varying vec3 vCol; void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q,q)*4.0; float a = exp(-r*4.0); gl_FragColor = vec4(vCol * a, 1.0); }`,
  }));
  stars.renderOrder = -9;
  group.add(stars);

  // ---- lune (gibbeuse)
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, fog: false, transparent: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `${NOISE} varying vec2 vUv; void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p);
      float disc = smoothstep(1.0, 0.96, r);
      float lit = smoothstep(-0.15, 0.1, p.x + 0.35 * sqrt(max(1.0 - p.y*p.y, 0.0)));
      float maria = 0.75 + 0.25 * fbm2(p * 3.0 + 4.0);
      vec3 c = vec3(1.0, 0.93, 0.82) * 1.15 * disc * (0.03 + lit * maria * maria);
      gl_FragColor = vec4(c, 1.0); }`,
  }));
  const md = MOON_DIR.clone().multiplyScalar(430);
  moon.position.copy(md); moon.scale.setScalar(6.8);
  moon.lookAt(0, 0, 0);
  moon.renderOrder = -8;
  group.add(moon);

  // ---- aurore : rideaux (rubans verticaux) animés dans le vertex shader
  const aurora = new THREE.Group();
  const curtain = (seed, a0, a1, e0, e1, rad, amp, intensity, nU = 700) => {
    const pos = [], prm = [], idx = [];
    const nV = 6;
    for (let i = 0; i <= nU; i++) for (let j = 0; j <= nV; j++) {
      pos.push(0, 0, 0); prm.push(i / nU, j / nV);
    }
    for (let i = 0; i < nU; i++) for (let j = 0; j < nV; j++) {
      const a = i * (nV + 1) + j, b = a + 1, c = a + nV + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(prm, 2));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSeed: { value: seed }, uA: { value: new THREE.Vector4(a0, a1, e0, e1) }, uRad: { value: rad }, uAmp: { value: amp }, uI: { value: intensity } },
      depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: `
        ${NOISE}
        attribute vec2 aP; uniform float uTime, uSeed, uRad, uAmp; uniform vec4 uA;
        varying vec2 vP; varying float vEdge; varying float vH;
        float azAt(float u, float t){
          float span = uA.y - uA.x;
          float amp = uAmp * (0.4 + 1.2 * vnoise(vec2(u * 3.0 + uSeed, t * 0.03)));
          float f = 0.0;
          f += 0.050 * sin(u * 7.0 + t * 0.09 + uSeed);
          f += 0.030 * sin(u * 19.0 - t * 0.21 + uSeed * 2.0);
          f += 0.014 * sin(u * 47.0 + t * 0.55 + uSeed * 3.0);
          return uA.x + span * u + f * amp * span;
        }
        void main(){
          float t = uTime, u = aP.x;
          float span = uA.y - uA.x;
          float az = azAt(u, t);
          float da = (azAt(u + 0.001, t) - az) / 0.001;
          vEdge = clamp(pow(abs(span) / (abs(da) + 0.2 * abs(span)), 0.55), 0.6, 1.9);
          float e0 = uA.z + 0.07 * sin(u * 3.0 + uSeed + t * 0.05) + 0.05 * (vnoise(vec2(u * 6.0, uSeed + t * 0.06)) - 0.5);
          float hgt = (uA.w - uA.z) * (0.45 + 0.75 * vnoise(vec2(u * 6.0 + uSeed * 5.0, t * 0.04)));
          float e = e0 + hgt * aP.y;
          vH = hgt;
          vec3 p = vec3(sin(az) * cos(e), sin(e), -cos(az) * cos(e)) * uRad;
          vP = aP;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        ${NOISE}
        uniform float uTime, uSeed, uAurora, uI; varying vec2 vP; varying float vEdge; varying float vH;
        void main(){
          float u = vP.x, v = vP.y, t = uTime;
          float rays = 0.0;
          rays += 0.55 * vnoise1(u * 260.0 + t * 0.5 + uSeed * 10.0);
          rays += 0.30 * vnoise1(u * 830.0 - t * 1.2 + uSeed * 20.0);
          rays += 0.15 * vnoise1(u * 2300.0 + t * 2.0);
          rays = 0.45 + 0.9 * pow(rays, 2.5);
          float wave = vnoise(vec2(u * 5.5 - t * 0.12, uSeed));
          wave = 0.32 + 0.68 * smoothstep(0.2, 0.8, wave);
          wave *= 0.45 + 0.55 * vnoise(vec2(u * 21.0 + t * 0.35, uSeed + 3.0));
          wave *= 0.8 + 0.2 * sin(t * 0.9 + u * 30.0 + uSeed);
          float vb = v + 0.025 * (vnoise1(u * 90.0 + uSeed + t * 0.2) - 0.5);
          float rayLen = 0.45 + 0.55 * vnoise1(u * 300.0 + uSeed * 4.0);
          float prof = smoothstep(0.0, 0.07, vb) * exp(-vb * 3.0) * smoothstep(rayLen, rayLen - 0.35, v);
          // halo diffus au-dessus du bord inférieur
          prof += 0.25 * smoothstep(0.0, 0.2, vb) * exp(-vb * 1.2) * smoothstep(1.0, 0.5, v);
          float ends = smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);
          vec3 green = vec3(0.12, 1.0, 0.40);
          vec3 teal = vec3(0.06, 0.60, 0.55);
          vec3 purple = vec3(0.50, 0.12, 0.70);
          vec3 col = mix(green, teal, smoothstep(0.25, 0.6, v));
          col = mix(col, purple, smoothstep(0.55, 0.95, v));
          col += vec3(1.0, 0.2, 0.5) * smoothstep(0.05, 0.0, abs(vb - 0.02)) * 0.6 * wave;
          float I = 0.62 * uI * uAurora * prof * ends * wave * rays * vEdge;
          gl_FragColor = vec4(col * I, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = -7;
    mesh.frustumCulled = false;
    return mesh;
  };
  const D = Math.PI / 180;
  aurora.add(curtain(1.0, -125 * D, 55 * D, 9 * D, 46 * D, 380, 0.42, 1.4, 900));
  aurora.add(curtain(2.7, -45 * D, 105 * D, 30 * D, 70 * D, 360, 0.5, 0.75, 700));
  aurora.add(curtain(5.3, -175 * D, -85 * D, 4 * D, 20 * D, 400, 0.35, 0.55, 400));
  group.add(aurora);

  return { group, uniforms, dome, stars, moon, aurora };
}
