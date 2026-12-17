// Effets : bouffées (poussière, fumée de pneus, vapeur), éclats (pétales de lavande, terre,
// verre, échardes), traces de freinage. Aucun état : chaque particule est une fonction
// fermée de son âge, donc de l'instant monde T.
import * as THREE from 'three';
import { patch } from './sky.js';
import { rng, clamp, lerp, smoothstep } from './util.js';
import { groundAt, heightAt } from './terrain.js';
import { blob } from './kit.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _ax = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------------------------------------------------------------- bouffées
export class Puffs {
  constructor(max = 900) {
    this.list = []; this.max = max;
    // à contre-jour la poussière s'allume : un peu de diffusion vers l'avant
    const mat = patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        { float fs = pow(max(dot(normalize(vFogRel), uSunDir), 0.0), 4.0);
          outgoingLight += diffuseColor.rgb * vec3(1.0, 0.74, 0.44) * fs * 1.7 * (1.0 - 0.5 * uDusk); }
        #include <opaque_fragment>`);
    }, 'puff');
    this.mesh = new THREE.InstancedMesh(blob(1, 1, 9, 0.16), mat, max);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  }
  // p : { T, x, y, z, vx, vy, vz, life, s0, s1, k (frein), rise, color[r,g,b], wind }
  add(p) { if (this.list.length < this.max) this.list.push(p); }
  finish() {
    this.list.forEach((p, i) => { this.mesh.setColorAt(i, _c.setRGB(p.color[0], p.color[1], p.color[2])); p.seed = i * 1.618; });
    this.mesh.instanceColor.needsUpdate = true; this.mesh.count = this.list.length;
  }
  update(T) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const p = L[i], a = T - p.T;
      if (a <= 0 || a >= p.life) { this.mesh.setMatrixAt(i, ZERO); continue; }
      const u = a / p.life, k = p.k ?? 2.2, e = (1 - Math.exp(-k * a)) / k;
      _p.set(p.x + p.vx * e + (p.wind ?? 0.5) * a, p.y + p.vy * e + (p.rise ?? 0.35) * a, p.z + p.vz * e - 0.25 * a * (p.wind ?? 0.5));
      // gonfle vite, puis se dissout (rétrécit) lentement
      const s = lerp(p.s0, p.s1, 1 - Math.pow(1 - Math.min(1, u * 1.6), 2)) * (1 - smoothstep(0.5, 1, u)) * smoothstep(0, 0.04, u);
      _q.setFromAxisAngle(_ax.set(0.3, 1, 0.2).normalize(), p.seed + a * 0.6);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s.set(s, s * 0.85, s)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- éclats
export class Flakes {
  constructor(max = 4000, bright = false) {
    this.list = []; this.max = max;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.35, 0.5, 0, -0.2, 0, 0, 0.5], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    const mat = bright ? new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false }) : patch(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false; this.mesh.castShadow = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  }
  // f : { T, x, y, z, vx, vy, vz, k (traînée), size, color, spin, life }
  add(f) {
    if (this.list.length >= this.max) return;
    // instant d'atterrissage (sol supposé plan sous le point de chute estimé)
    const k = f.k, g = 9.81, vt = g / k;
    const yAt = (a) => f.y + ((f.vy + vt) * (1 - Math.exp(-k * a))) / k - vt * a;
    const xAt = (a) => f.x + (f.vx * (1 - Math.exp(-k * a))) / k, zAt = (a) => f.z + (f.vz * (1 - Math.exp(-k * a))) / k;
    let a = 0.05; const life = f.life ?? 9;
    for (; a < life; a += 0.05) if (yAt(a) < groundAt(xAt(a), zAt(a)) + 0.03) break;
    f.land = a; f.gy = groundAt(xAt(a), zAt(a)) + 0.03 + (f.lift ?? 0);
    this.list.push(f);
  }
  finish() {
    this.list.forEach((f, i) => { this.mesh.setColorAt(i, _c.setRGB(f.color[0], f.color[1], f.color[2])); f.seed = i * 2.399; });
    this.mesh.instanceColor.needsUpdate = true; this.mesh.count = this.list.length;
  }
  update(T) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const f = L[i]; let a = T - f.T;
      if (a <= 0 || (f.vanish && a > f.land + f.vanish)) { this.mesh.setMatrixAt(i, ZERO); continue; }
      const landed = a >= f.land; if (landed) a = f.land;
      const k = f.k, vt = 9.81 / k, e = (1 - Math.exp(-k * a)) / k;
      const fl = landed ? 0 : 1;
      // les pétales papillonnent : petite dérive sinusoïdale tant qu'ils volent
      _p.set(f.x + f.vx * e + fl * (f.flut ?? 0) * Math.sin(a * 5 + f.seed), landed ? f.gy : f.y + (f.vy + vt) * e - vt * a, f.z + f.vz * e + fl * (f.flut ?? 0) * Math.cos(a * 4.3 + f.seed));
      if (landed) _q.setFromAxisAngle(_ax.set(0, 1, 0), f.seed); else _q.setFromAxisAngle(_ax.set(Math.sin(f.seed), Math.cos(f.seed * 1.3), Math.sin(f.seed * 2.1)).normalize(), f.seed + a * (f.spin ?? 9));
      const s = f.size * smoothstep(0, 0.03, T - f.T);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s.set(s, s, s)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- traces de freinage
// Deux rubans sombres qui s'allongent sous les roues arrière.
export function buildSkid(samples /* [{T, lx, ly, lz, rx, ry, rz, yaw}] */) {
  const W = 0.19, n = samples.length;
  const pos = new Float32Array(n * 4 * 3), idx = [];
  samples.forEach((sm, i) => {
    const c = Math.cos(sm.yaw), s = Math.sin(sm.yaw);
    // travers de la roue = axe Z local = (sin yaw, 0, cos yaw)
    const ox = s * W * 0.5, oz = c * W * 0.5;
    pos.set([sm.lx - ox, sm.ly + 0.018, sm.lz - oz, sm.lx + ox, sm.ly + 0.018, sm.lz + oz, sm.rx - ox, sm.ry + 0.018, sm.rz - oz, sm.rx + ox, sm.ry + 0.018, sm.rz + oz], i * 12);
    if (i < n - 1) { const a = i * 4, b = a + 4; idx.push(a, a + 1, b, a + 1, b + 1, b, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const nor = new Float32Array(n * 12); for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const mat = patch(new THREE.MeshLambertMaterial({ color: 0x0d0c0c, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
  const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 5; mesh.frustumCulled = false;
  const times = samples.map((s) => s.T);
  function update(T) {
    let k = 0; while (k < n - 1 && times[k + 1] <= T) k++;
    g.setDrawRange(0, T < times[0] ? 0 : k * 12);
  }
  return { mesh, update };
}

// secousse de caméra : somme d'impulsions amorties déclenchées par les chocs
export function shakeAt(T, events, scale = 1) {
  let s = 0;
  for (const e of events) { const a = T - e.T; if (a > 0 && a < 1.2) s += Math.min(e.s, 9) * Math.exp(-a * 5.5) * scale; }
  return s;
}
