// Neige qui tombe, poudreuse soulevée, vapeur, souffle, traces de glissade.
import * as THREE from 'three';
import { rng, lerp, clamp, smooth, hash2 } from './util.js';
import { roadX, surfaceH, terrainH } from './path.js';
import { TB, TI, TW_LAND, carPose, carLocal, TREE, FIR } from './timeline.js';
import { FOG_COLOR } from './world.js';

const quadGeo = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

// ---------------------------------------------------------------- flocons (étirés par le mouvement)
export function buildSnow(count) {
  const R = rng(31337), g = quadGeo();
  const off = new Float32Array(count * 3), rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { off[i * 3] = R(); off[i * 3 + 1] = R(); off[i * 3 + 2] = R(); rnd[i * 4] = R(); rnd[i * 4 + 1] = R(); rnd[i * 4 + 2] = R(); rnd[i * 4 + 3] = R(); }
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
  g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
  g.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 }, uDt: { value: 0.01 }, uBox: { value: new THREE.Vector3(40, 20, 40) }, uCenter: { value: new THREE.Vector3() },
      uWind: { value: new THREE.Vector2(-0.55, -0.25) }, uPrevView: { value: new THREE.Matrix4() }, uPxScale: { value: 1000 },
      uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uHeadDir: { value: new THREE.Vector3(0, 0, 1) },
      uHeadCol: { value: [new THREE.Vector3(), new THREE.Vector3()] },
      uHazPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uHazCol: { value: new THREE.Vector3() },
      uTailPos: { value: new THREE.Vector3() }, uTailCol: { value: new THREE.Vector3() },
      uAmb: { value: new THREE.Vector3(0.10, 0.14, 0.24) }, uFocus: { value: 8 }, uFog: { value: 0.01 }, uFogCol: { value: FOG_COLOR },
    },
    vertexShader: `
      attribute vec3 aOff; attribute vec4 aRnd;
      uniform float uTime, uDt, uPxScale, uFog, uFocus; uniform vec3 uBox, uCenter; uniform vec2 uWind; uniform mat4 uPrevView;
      uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir; uniform vec3 uHeadCol[2]; uniform vec3 uHazPos[2]; uniform vec3 uHazCol; uniform vec3 uTailPos; uniform vec3 uTailCol; uniform vec3 uAmb;
      varying vec2 vQ; varying float vHalf; varying float vR; varying vec4 vCol;
      vec3 raw(float t){
        vec3 p = aOff * uBox; float fall = 0.9 + aRnd.x * 0.9;
        p.y -= t * fall;
        p.x += t * uWind.x * (0.6 + 0.8 * aRnd.z) + sin(t * (0.6 + aRnd.y) + aRnd.z * 6.283) * 0.22;
        p.z += t * uWind.y * (0.6 + 0.8 * aRnd.w) + cos(t * (0.5 + aRnd.w) + aRnd.x * 6.283) * 0.22;
        return p;
      }
      void main(){
        vec3 r1 = raw(uTime), r0 = raw(uTime - uDt);
        vec3 p1 = mod(r1 - uCenter + 0.5 * uBox, uBox) - 0.5 * uBox + uCenter;
        vec3 p0 = p1 - (r1 - r0);
        vec4 v1 = viewMatrix * vec4(p1, 1.0), v0 = uPrevView * vec4(p0, 1.0);
        float size = 0.011 + 0.017 * aRnd.y * aRnd.y;
        float depth = max(-v1.z, 0.05);
        float px = size * uPxScale / depth, a = 1.0;
        float minPx = 0.85;
        if (px < minPx) { a = px * px / (minPx * minPx); px = minPx; }
        // profondeur de champ : les flocons hors du plan de netteté deviennent de grands disques pâles
        float coc = min(0.011 * abs(1.0 / depth - 1.0 / uFocus) * uPxScale, 46.0);
        float pxB = px + coc;
        a *= pow(px / pxB, 1.7) * smoothstep(0.35, 0.8, depth);
        size = pxB * depth / uPxScale;
        vec2 d = v1.xy - v0.xy; float len = length(d);
        vec2 dir = len > 1e-5 ? d / len : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
        vec2 c = position.xy;
        vec3 base = mix(v0.xyz, v1.xyz, c.x * 0.5 + 0.5);
        base.xy += dir * c.x * size + nrm * c.y * size;
        vQ = vec2(c.x * (len * 0.5 + size), c.y * size); vHalf = len * 0.5; vR = size;
        gl_Position = projectionMatrix * vec4(base, 1.0);
        if (v0.z > -0.1 || v1.z > -0.1) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vec3 L = uAmb;
        for (int i = 0; i < 2; i++) {
          vec3 dl = p1 - uHeadPos[i]; float dist = length(dl);
          float cone = smoothstep(0.80, 0.975, dot(dl / dist, uHeadDir));
          L += uHeadCol[i] * cone / (1.0 + 0.006 * dist * dist);
          vec3 dh = p1 - uHazPos[i]; L += uHazCol / (1.0 + 0.10 * dot(dh, dh));
        }
        vec3 dt = p1 - uTailPos; L += uTailCol / (1.0 + 0.25 * dot(dt, dt));
        float cover = (3.1416 * size) / (3.1416 * size + 2.0 * len);
        float wrapFade = 1.0;
        float fog = exp(-uFog * uFog * depth * depth);
        vCol = vec4(L, a * cover * fog * 0.85);
      }`,
    fragmentShader: `
      varying vec2 vQ; varying float vHalf; varying float vR; varying vec4 vCol;
      void main(){
        float dx = max(abs(vQ.x) - vHalf, 0.0);
        float dist = length(vec2(dx, vQ.y)) / vR;
        float a = smoothstep(1.0, 0.25, dist) * vCol.a;
        gl_FragColor = vec4(vCol.rgb * a, a);
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 10;
  return m;
}

// ---------------------------------------------------------------- particules douces (CPU)
export class Particles {
  constructor(max) {
    this.max = max; this.n = 0;
    const g = quadGeo();
    this.pos = new Float32Array(max * 4); this.col = new Float32Array(max * 4);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 4); this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4); this.aCol.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol);
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uFog: { value: 0.01 } },
      vertexShader: `attribute vec4 iPos; attribute vec4 iCol; uniform float uFog; varying vec2 vUv; varying vec4 vCol;
        void main(){ vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0); float d = -mv.z; mv.xy += position.xy * iPos.w; vUv = position.xy;
          vCol = iCol; vCol.a *= exp(-uFog * uFog * d * d) * smoothstep(0.15, 0.9, d); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying vec4 vCol;
        void main(){ float r2 = dot(vUv, vUv); float a = exp(-r2 * 3.2) * smoothstep(1.0, 0.6, sqrt(r2)) * vCol.a; gl_FragColor = vec4(vCol.rgb * a, a); }`,
    });
    this.mat = mat;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  begin() { this.n = 0; }
  add(x, y, z, size, r, g, b, a) {
    if (this.n >= this.max || a <= 0.002) return;
    const k = this.n * 4; this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.pos[k + 3] = size;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b; this.col[k + 3] = a; this.n++;
  }
  end() { this.geo.instanceCount = this.n; this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; }
}

// éclairage approché d'un point (pour teinter les particules)
export function makeLighting() {
  const S = { headPos: [new THREE.Vector3(), new THREE.Vector3()], headDir: new THREE.Vector3(0, 0, 1), headCol: [new THREE.Vector3(), new THREE.Vector3()],
    hazPos: [new THREE.Vector3(), new THREE.Vector3()], hazCol: new THREE.Vector3(), tailPos: new THREE.Vector3(), tailCol: new THREE.Vector3(), amb: new THREE.Vector3(0.10, 0.14, 0.24) };
  const out = [0, 0, 0], d = new THREE.Vector3();
  S.at = (x, y, z) => {
    let r = S.amb.x, g = S.amb.y, b = S.amb.z;
    for (let i = 0; i < 2; i++) {
      d.set(x, y, z).sub(S.headPos[i]); const dist = d.length() + 1e-4;
      const cone = 0.5 * smooth(0.80, 0.975, d.dot(S.headDir) / dist) / (1 + 0.03 * dist * dist);
      r += S.headCol[i].x * cone; g += S.headCol[i].y * cone; b += S.headCol[i].z * cone;
      d.set(x, y, z).sub(S.hazPos[i]); const hz = 0.7 / (1 + 0.14 * d.lengthSq());
      r += S.hazCol.x * hz; g += S.hazCol.y * hz; b += S.hazCol.z * hz;
    }
    d.set(x, y, z).sub(S.tailPos); const tl = 1 / (1 + 0.25 * d.lengthSq());
    r += S.tailCol.x * tl; g += S.tailCol.y * tl; b += S.tailCol.z * tl;
    out[0] = r; out[1] = g; out[2] = b; return out;
  };
  return S;
}

// ---------------------------------------------------------------- émetteurs (tous analytiques)
export function buildEmitters(bigPine) {
  const R = rng(4242);
  const WHEELS = [[0.7, 1.12], [-0.7, 1.12], [0.7, -1.12], [-0.7, -1.12]];
  // 1. poudreuse des roues pendant la glissade
  const spray = [];
  for (let i = 0; i < 900; i++) {
    const b = TB + 0.03 + (TI - TB - 0.03) * Math.pow(R(), 0.75), p = carPose(b), p2 = carPose(b + 0.02);
    const w = WHEELS[i % 4], o = carLocal(p, w[0], 0.05, w[1]);
    const vx = (p2.x - p.x) / 0.02, vz = (p2.z - p.z) / 0.02, sp = Math.hypot(vx, vz) + 1e-3;
    const side = (R() - 0.5) * 2;
    spray.push({ b, o, vx: vx * 0.25 + (-vz / sp) * side * 2.2 + (R() - 0.5), vy: 0.8 + 2.6 * R() * R(), vz: vz * 0.25 + (vx / sp) * side * 2.2 + (R() - 0.5), life: 0.7 + 0.8 * R(), s: 0.12 + 0.2 * R() });
  }
  // 2. bourrelet de neige traversé
  let tBerm = TB;
  for (let t = TB; t < TI; t += 0.01) { const p = carPose(t); if (p.x - roadX(p.z) > 3.1) { tBerm = t; break; } }
  const berm = [];
  { const p = carPose(tBerm), p2 = carPose(tBerm + 0.02), vx = (p2.x - p.x) / 0.02, vz = (p2.z - p.z) / 0.02;
    for (let i = 0; i < 260; i++) { const o = carLocal(p, (R() - 0.5) * 1.6, 0.1, 1.2 + R() * 0.8);
      berm.push({ b: tBerm + R() * 0.35, o, vx: vx * (0.3 + 0.5 * R()) + (R() - 0.5) * 3, vy: 1.5 + 3.5 * R(), vz: vz * (0.3 + 0.5 * R()) + (R() - 0.5) * 3, life: 0.9 + 0.7 * R(), s: 0.16 + 0.3 * R() }); } }
  // 3. choc : la neige au pied du pin
  const impact = [];
  for (let i = 0; i < 240; i++) { const a = R() * 6.283, sp = 1 + 5 * R();
    impact.push({ b: TI + R() * 0.05, o: new THREE.Vector3(TREE.x + Math.cos(a) * 0.5, surfaceH(TREE.x, TREE.z) + 0.2 + R() * 0.8, TREE.z + Math.sin(a) * 0.5), vx: Math.cos(a) * sp, vy: 0.5 + 3.5 * R(), vz: Math.sin(a) * sp, life: 0.8 + 0.9 * R(), s: 0.14 + 0.3 * R() }); }
  // 4. la neige du grand pin qui dégringole
  const dump = [];
  const gy = surfaceH(TREE.x, TREE.z);
  for (let i = 0; i < 1500; i++) {
    const ti = bigPine.tierInfo[Math.floor(R() * bigPine.tierInfo.length)], t = R(), a = R() * 6.283;
    const rr = ti.r * (0.25 + 0.75 * Math.sqrt(R())) * (1 - t * 0.7), y = gy + ti.y + ti.h * t * 0.7;
    const delay = (y - gy - 4.3) * 0.035 + Math.pow(R(), 1.7) * 1.9;
    dump.push({ b: TI + 0.03 + delay, x: TREE.x + Math.cos(a) * rr, y, z: TREE.z + Math.sin(a) * rr, vx: Math.cos(a) * (0.2 + 0.7 * R()), vz: Math.sin(a) * (0.2 + 0.7 * R()), vt: 5.5 + 3 * R(), s: 0.035 + 0.09 * R() * R(), big: R() > 0.9 });
  }
  // 5. vapeur du radiateur
  const steam = []; for (let i = 0; i < 150; i++) steam.push({ off: i / 150, jx: R() - 0.5, jz: R() - 0.5, r1: R(), r2: R() });
  // 6. l'atterrissage du sapin
  const puff = [];
  for (let i = 0; i < 160; i++) { const a = R() * 6.283, sp = 0.6 + 2.4 * R(); puff.push({ a, sp, vy: 0.4 + 1.8 * R(), life: 0.8 + 0.9 * R(), s: 0.1 + 0.22 * R(), b: TW_LAND + R() * 0.04 }); }
  const breath = []; for (let i = 0; i < 10; i++) breath.push({ r1: R(), r2: R(), r3: R() });

  const ballistic = (P, e, tw, lit, alpha, grav = 6, grow = 0.7) => {
    const age = tw - e.b; if (age < 0 || age > e.life) return;
    const drag = (1 - Math.exp(-2.2 * age)) / 2.2;
    const x = e.o.x + e.vx * drag, z = e.o.z + e.vz * drag;
    let y = e.o.y + e.vy * drag - 0.5 * grav * age * age * 0.35;
    const g0 = surfaceH(x, z) + 0.05; if (y < g0) y = g0;
    const c = lit.at(x, y, z), k = age / e.life;
    P.add(x, y, z, e.s + grow * age, c[0] * 0.9, c[1] * 0.9, c[2] * 0.95, alpha * (1 - k) * smooth(0, 0.08, k));
  };

  function update(P, tw, t, lit, ctx) {
    if (tw > TB && tw < TI + 2) for (const e of spray) ballistic(P, e, tw, lit, 0.5);
    if (tw > tBerm && tw < tBerm + 2.2) for (const e of berm) ballistic(P, e, tw, lit, 0.42, 7, 0.8);
    if (tw > TI && tw < TI + 2) for (const e of impact) ballistic(P, e, tw, lit, 0.4, 5, 0.9);
    if (tw > TI && tw < TI + 9) for (const e of dump) {
      const age = tw - e.b; if (age < 0) continue;
      const k = 1.4, fall = e.vt * (age - (1 - Math.exp(-k * age)) / k);
      const y = e.y - fall; const x = e.x + e.vx * age - 0.3 * age, z = e.z + e.vz * age - 0.12 * age;
      const g0 = surfaceH(x, z); if (y < g0 - 0.1) continue;
      const c = lit.at(x, y, z), s = e.big ? e.s * 3.2 : e.s, a = (e.big ? 0.5 : 0.85) * smooth(0, 0.1, age) * smooth(g0 - 0.1, g0 + 0.4, y);
      P.add(x, y, z, s * (1 + 0.25 * age), c[0], c[1], c[2] * 1.02, a);
    }
    if (tw > TI + 0.2) {
      const period = 3.0, t0 = TI + 0.2, nose = ctx.nose;
      for (const e of steam) {
        const age = (((tw - t0) + e.off * period) % period), birth = tw - age; if (birth < t0) continue;
        const k = age / period, strength = 0.35 + 0.65 * Math.exp(-(birth - t0) / 7);
        const x = nose.x + e.jx * 0.9 - 0.32 * age + Math.sin(age * 1.3 + e.r1 * 6) * 0.15 * age, z = nose.z + e.jz * 0.6 - 0.14 * age;
        const y = nose.y + (0.55 + 0.5 * e.r2) * age * (1 - 0.12 * age) + 0.1;
        const c = lit.at(x, y, z);
        P.add(x, y, z, 0.2 + 0.4 * age, c[0] * 0.7, c[1] * 0.7, c[2] * 0.75, 0.065 * strength * Math.sin(Math.PI * Math.min(1, k * 1.0)) ** 0.8);
      }
    }
    if (tw > TW_LAND && tw < TW_LAND + 2.2) for (const e of puff) {
      const age = tw - e.b; if (age < 0 || age > e.life) continue;
      const drag = (1 - Math.exp(-2.5 * age)) / 2.5, k = age / e.life;
      const x = FIR.x + Math.cos(e.a) * (0.2 + e.sp * drag), z = FIR.z + Math.sin(e.a) * (0.2 + e.sp * drag);
      const y = Math.max(FIR.y + 0.05, FIR.y + 0.1 + e.vy * drag - 1.6 * age * age);
      const c = lit.at(x, y, z);
      P.add(x, y, z, e.s + 0.55 * age, c[0], c[1], c[2], 0.7 * (1 - k) * smooth(0, 0.1, k));
    }
    // souffles
    const puffBreath = (origin, dir, t0, per, phase) => {
      const cyc = ((t - t0) % per + per) % per;
      for (let i = 0; i < breath.length; i++) {
        const e = breath[i], age = cyc - phase - i * 0.035; if (age < 0 || age > 1.3) continue;
        const k = age / 1.3, dd = (1 - Math.exp(-2.5 * age)) / 2.5;
        const x = origin.x + dir.x * 1.1 * dd + (e.r1 - 0.5) * 0.25 * age - 0.2 * age, y = origin.y + dir.y * dd + 0.16 * age + (e.r2 - 0.5) * 0.1, z = origin.z + dir.z * 1.1 * dd + (e.r3 - 0.5) * 0.25 * age;
        const c = lit.at(x, y, z);
        P.add(x, y, z, 0.07 + 0.28 * age, c[0] * 0.9, c[1] * 0.9, c[2] * 0.9, 0.22 * (1 - k) * smooth(0, 0.12, k));
      }
    };
    if (ctx.stagNose && t < 24.3) puffBreath(ctx.stagNose, ctx.stagDir, 0.35, 2.3, 0);
    if (ctx.humanMouth) puffBreath(ctx.humanMouth, ctx.humanDir, 21.9, 2.0, 0);
    // scintillement du sapin : la guirlande involontaire
    if (ctx.firGlints) {
      const hz = lit.hazCol.length();
      for (let i = 0; i < ctx.firGlints.length; i++) {
        const g = ctx.firGlints[i];
        const tw1 = Math.pow(Math.max(0, Math.sin(t * (2.0 + (i % 5) * 0.7) + i * 2.4)), 6);
        const base = 0.04 + 0.3 * tw1;
        const warm = hz * (0.25 + 0.75 * hash2(i, Math.floor(t / 0.8 + 0.3)));
        P.add(g.x, g.y, g.z, 0.04 + 0.025 * tw1 + 0.035 * Math.min(1, warm), 0.6 * base + 3.4 * warm, 0.75 * base + 1.5 * warm, 1.0 * base + 0.28 * warm, ctx.firGlintAlpha * Math.min(1, base * 2 + warm * 1.6));
      }
    }
  }
  return { update, tBerm };
}

// ---------------------------------------------------------------- traces de glissade
export function buildSkids() {
  const WH = [[0.7, 1.12], [-0.7, 1.12], [0.7, -1.12], [-0.7, -1.12]], N = 160, group = new THREE.Group(), meshes = [];
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.20, 0.25, 0.36), roughness: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const w of WH) {
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const tw = TB + (TI - TB) * i / N, p = carPose(tw), c = carLocal(p, w[0], 0, w[1]);
      const s = Math.sin(p.yaw), co = Math.cos(p.yaw), hw = 0.10 + 0.10 * smooth(0.2, 1, i / N);
      const ax = c.x + co * hw, az = c.z - s * hw, bx = c.x - co * hw, bz = c.z + s * hw;
      pos.push(ax, surfaceH(ax, az) + 0.025, az, bx, surfaceH(bx, bz) + 0.025, bz);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; group.add(m); meshes.push(m);
  }
  function set(tw) { const k = clamp((tw - TB) / (TI - TB)); for (const m of meshes) m.geometry.setDrawRange(0, Math.floor(k * N) * 6); group.visible = tw > TB; }
  return { group, set };
}
