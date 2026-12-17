// The other bolide: a grazing fireball crossing the sky, flaring, bursting, and leaving a
// persistent train that drifts in the high winds. Lives in sky space (camera at the origin).
import * as THREE from 'three';
import { smoothstep, clamp, lerp, mulberry32 } from '../lib/rng.js';

export const METEOR = {
  t0: 8.75,          // appears (story time)
  flare: 13.85,      // first fragmentation flare: the driver is dazzled
  burst: 17.08,      // terminal burst
  // a long, grazing path in front of the car (which drives toward -X): it appears high-ish on
  // the left, crosses the road ahead and dies low on the right, over the afterglow of sunset
  D0: new THREE.Vector3(-0.883, 0.225, 0.412).normalize(),   // elevation 13 deg, 25 deg left
  D1: new THREE.Vector3(-0.763, 0.087, -0.640).normalize(),  // elevation 5 deg, 40 deg right
  R: 900,
};

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
function slerpDir(a, b, u, out) {
  const ang = Math.acos(clamp(a.dot(b), -1, 1));
  const s = Math.sin(ang);
  const wa = Math.sin((1 - u) * ang) / s, wb = Math.sin(u * ang) / s;
  return out.set(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb);
}
// path parameter of the head at story time t (slightly accelerating as it comes closer)
export function headU(t) {
  const x = clamp((t - METEOR.t0) / (METEOR.burst - METEOR.t0), 0, 1.08);
  return 0.92 * x + 0.08 * x * x;
}
export function headDir(t, out = new THREE.Vector3()) { return slerpDir(METEOR.D0, METEOR.D1, Math.min(headU(t), 1.06), out); }

// brightness of the head (relative units; ~1 = bright fireball)
export function brightness(t) {
  if (t < METEOR.t0) return 0;
  const a = t - METEOR.t0;
  let b = 0.15 + 0.6 * smoothstep(0, 4.5, a) ** 1.2 + 1.0 * smoothstep(3.5, 5.0, a) ** 2;
  // flicker
  b *= 1 + 0.18 * Math.sin(t * 37.0) * Math.sin(t * 23.0 + 1.3) * smoothstep(1, 3, a);
  // first flare
  const f = t - METEOR.flare;
  if (f > -0.05) b += 9.0 * Math.exp(-Math.max(f, 0) / 0.22) * smoothstep(-0.05, 0.02, f) + 1.2 * smoothstep(0, 0.4, f);
  // a smaller secondary pulse
  const f2 = t - (METEOR.flare + 1.7);
  if (f2 > -0.05) b += 2.5 * Math.exp(-Math.max(f2, 0) / 0.15) * smoothstep(-0.05, 0.02, f2);
  // terminal burst then extinction
  const g = t - METEOR.burst;
  if (g > -0.06) b += 22.0 * Math.exp(-Math.max(g, 0) / 0.12) * smoothstep(-0.06, 0.0, g) + 4.0 * Math.exp(-Math.max(g, 0) / 0.45) * smoothstep(-0.06, 0.0, g);
  if (g > 0) b *= Math.exp(-g / 0.35) * (g < 0.5 ? 1 : 1);
  return b;
}

export function createMeteor() {
  const group = new THREE.Group();
  // head: an additive billboard with a hot core and halo
  const headMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, blending: THREE.AdditiveBlending,
    uniforms: { uI: { value: 0 }, uCol: { value: new THREE.Color(0.75, 1.0, 0.85) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `varying vec2 vUv; uniform float uI; uniform vec3 uCol;
      void main(){ float r = length(vUv); float core = exp(-r*r*60.0) * 30.0; float halo = exp(-r*4.5) * 1.6 + exp(-r * 1.5) * 0.2;
        vec3 c = (vec3(1.0) * core + uCol * halo) * uI; gl_FragColor = vec4(c * (1.0 - smoothstep(0.85, 1.0, r)), 1.0); }`,
  });
  const head = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), headMat);
  head.frustumCulled = false;
  group.add(head);

  // trail ribbon: N points behind the head; intensity by age; widens as it cools
  const N = 360;
  const pos = new Float32Array(N * 2 * 3), att = new Float32Array(N * 2 * 4);
  const idx = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('aData', new THREE.BufferAttribute(att, 4)); // x: across (-1..1), y: hot intensity, z: train intensity, w: along
  tg.setIndex(idx);
  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute vec4 aData; varying vec4 vD; void main(){ vD = aData; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `varying vec4 vD; uniform float uTime;
      float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
      void main(){
        float x = vD.x; float prof = exp(-x*x*5.0);
        float core = exp(-x*x*40.0);
        vec3 hot = vec3(1.0, 0.86, 0.45) * core * 3.0 + vec3(0.45, 1.0, 0.55) * prof * 0.9;
        float wob = 0.75 + 0.25 * sin(vD.w * 160.0 + uTime * 3.0) * sin(vD.w * 57.0 - uTime * 1.7);
        vec3 train = mix(vec3(0.35, 0.9, 0.55), vec3(0.85, 0.45, 0.35), clamp(vD.z * 0.0 + 0.3, 0.0, 1.0)) * prof * wob;
        gl_FragColor = vec4(hot * vD.y + train * vD.z, 1.0);
      }`,
  });
  const trail = new THREE.Mesh(tg, trailMat);
  trail.frustumCulled = false;
  group.add(trail);

  // fragments after the flare: small heads with short tails
  const R = mulberry32(4242);
  const frags = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), headMat.clone());
    m.frustumCulled = false; group.add(m);
    frags.push({ m, delay: 0.05 + R() * 0.35, lag: 0.004 + R() * 0.02, off: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), spread: 0.004 + R() * 0.012, k: 0.15 + R() * 0.35, born: METEOR.flare + (i < 3 ? 0 : 1.7) });
  }

  const light = new THREE.DirectionalLight(new THREE.Color(0.72, 1.0, 0.88), 0);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.bias = -0.0003; light.shadow.normalBias = 0.04; light.shadow.radius = 3;
  light.shadow.camera.near = 1; light.shadow.camera.far = 800;

  const st = { dir: new THREE.Vector3(), b: 0 };

  function update(t, camQuat, pixelAngle) {
    const b = brightness(t);
    st.b = b;
    const visible = t > METEOR.t0 - 0.01;
    group.visible = visible;
    headDir(t, st.dir);
    const R0 = METEOR.R;
    // head billboard
    const alive = t < METEOR.burst + 0.6;
    head.visible = alive && b > 0.001;
    head.position.copy(st.dir).multiplyScalar(R0);
    head.quaternion.copy(camQuat);
    const sz = R0 * pixelAngle * (26 + 30 * Math.sqrt(b));
    head.scale.set(sz, sz, 1);
    headMat.uniforms.uI.value = b * 0.6;

    // trail
    const uH = Math.min(headU(t), 1.06);
    const uStart = 0.0;
    const tg2 = trail.geometry;
    const P = tg2.attributes.position.array, A = tg2.attributes.aData.array;
    const side = new THREE.Vector3(), tan = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const w = i / (N - 1);                    // 0 = start of path, 1 = head
      const u = lerp(uStart, uH, w);
      // time when the head was at u: invert headU (monotonic) numerically
      let lo = METEOR.t0, hi = t;
      for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (headU(mid) < u) lo = mid; else hi = mid; }
      const age = Math.max(0, t - lo);
      const bAt = brightness(lo);
      slerpDir(METEOR.D0, METEOR.D1, Math.min(u, 1.06), p);
      slerpDir(METEOR.D0, METEOR.D1, Math.min(u + 0.002, 1.07), q);
      tan.subVectors(q, p).normalize();
      side.crossVectors(p, tan).normalize();
      // persistent train: drifts and twists with the high-altitude winds
      const trainAge = Math.max(0, t - lo);
      const drift = Math.min(trainAge, 30) * 0.0016;
      p.addScaledVector(side, Math.sin(u * 31.0 + 0.6) * drift + Math.sin(u * 83.0 + 2.0) * drift * 0.35);
      p.addScaledVector(tan, Math.sin(u * 17.0) * drift * 0.4);
      p.normalize();
      const hot = bAt * Math.exp(-age / 0.85) * (u > uH - 1e-4 ? 0 : 1) * smoothstep(0.0, 0.012, uH - u + 0.0001);
      // the train is brightest where the fireball was brightest (late path), fades over ~20 s
      const trainK = smoothstep(0.35, 0.85, u) * (1 - smoothstep(1.0, 1.06, u));
      const train = trainK * Math.min(1, trainAge / 0.8) * (0.55 * Math.exp(-trainAge / 9.0) + 0.12) * (t > METEOR.t0 ? 1 : 0) * smoothstep(METEOR.t0 + 3.5, METEOR.t0 + 6.5, lo);
      const width = R0 * (0.0012 + 0.0018 * Math.sqrt(bAt) * Math.exp(-age / 0.7) + 0.0009 * Math.min(trainAge, 25) * trainK * 0.25);
      for (let s = 0; s < 2; s++) {
        const sg = s ? 1 : -1;
        const o = (i * 2 + s) * 3;
        P[o] = p.x * R0 + side.x * width * sg; P[o + 1] = p.y * R0 + side.y * width * sg; P[o + 2] = p.z * R0 + side.z * width * sg;
        const oa = (i * 2 + s) * 4;
        A[oa] = sg; A[oa + 1] = hot * 0.8; A[oa + 2] = train * 0.08; A[oa + 3] = u;
      }
    }
    tg2.attributes.position.needsUpdate = true;
    tg2.attributes.aData.needsUpdate = true;
    trailMat.uniforms.uTime.value = t;

    // fragments
    for (const f of frags) {
      const age = t - f.born - f.delay;
      const on = age > 0 && t < METEOR.burst + 0.05;
      f.m.visible = on;
      if (!on) continue;
      const u = Math.min(headU(t) - f.lag * Math.min(age, 1) * 3, 1.05);
      slerpDir(METEOR.D0, METEOR.D1, u, p);
      p.addScaledVector(f.off, f.spread * Math.min(age, 2) * 0.5).normalize();
      f.m.position.copy(p).multiplyScalar(R0);
      f.m.quaternion.copy(camQuat);
      const fb = b * f.k * (0.7 + 0.3 * Math.sin(t * 40 + f.k * 10));
      const s2 = R0 * pixelAngle * (14 + 18 * Math.sqrt(fb));
      f.m.scale.set(s2, s2, 1);
      f.m.material.uniforms.uI.value = fb * 0.5;
    }
    return st;
  }

  return { group, light, update, state: st };
}
