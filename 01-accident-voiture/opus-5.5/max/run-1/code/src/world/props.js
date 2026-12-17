// Roadside furniture and desert vegetation, all instanced and procedural.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from '../../node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD, ROAD_HALF, groundHeight, roadElevation, CRASH_S } from './layout.js';
import { mulberry32, noise2 } from '../lib/rng.js';
import { patchMaterial } from './fog.js';
import { RETRO_UNIFORMS } from './road.js';

const rng = mulberry32(1977);

// ---------------------------------------------------------------- cacti ----
// Tubes are built ring by ring so each vertex knows its angle around the tube axis (aAng) and the
// direction "around" (aTan): the ribs are then shaded per pixel instead of being modelled.
function tubeRings(rings, M, closeTip) {
  // rings: [{c: Vector3, r, n: Vector3, b: Vector3}]
  const pos = [], ang = [], tan = [], idx = [];
  for (const g of rings) for (let m = 0; m < M; m++) {
    const ph = (m / M) * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
    pos.push(g.c.x + g.r * (cp * g.n.x + sp * g.b.x), g.c.y + g.r * (cp * g.n.y + sp * g.b.y), g.c.z + g.r * (cp * g.n.z + sp * g.b.z));
    ang.push(cp, sp);
    tan.push(-sp * g.n.x + cp * g.b.x, -sp * g.n.y + cp * g.b.y, -sp * g.n.z + cp * g.b.z);
  }
  for (let k = 0; k < rings.length - 1; k++) for (let m = 0; m < M; m++) {
    const a = k * M + m, b = k * M + (m + 1) % M, c = a + M, d = b + M;
    idx.push(a, c, b, b, c, d);
  }
  if (closeTip) {
    const g = rings[rings.length - 1], t = g.tip;
    const ci = pos.length / 3;
    pos.push(t.x, t.y, t.z); ang.push(1, 0); tan.push(g.b.x, g.b.y, g.b.z);
    const base = (rings.length - 1) * M;
    for (let m = 0; m < M; m++) idx.push(base + m, ci, base + (m + 1) % M);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 2));
  geo.setAttribute('aTan', new THREE.Float32BufferAttribute(tan, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
function domeRadius(u) { return Math.sqrt(Math.max(0.0, 1 - u * u)); }
function cactusColumn(r, h, M, R) {
  const rings = [];
  const n = new THREE.Vector3(1, 0, 0), b = new THREE.Vector3(0, 0, -1);
  const ys = [-0.2, 0.0, 0.25];
  const mid = Math.max(2, Math.round((h - r - 0.25) / 1.4));
  for (let i = 1; i <= mid; i++) ys.push(0.25 + (h - r - 0.25) * (i / mid));
  const dome = M > 10 ? 5 : 3;
  for (let i = 1; i <= dome; i++) ys.push(h - r + r * Math.sin((i / (dome + 0.6)) * Math.PI / 2));
  const wob = R() * 6.28;
  for (const y of ys) {
    let rr = r * (1 + 0.10 * Math.exp(-Math.max(y, 0) / 0.35)) * (1 + 0.035 * Math.sin(y * 0.8 + wob));
    if (y > h - r) rr *= domeRadius((y - (h - r)) / r) * 0.97 + 0.03;
    rings.push({ c: new THREE.Vector3(0, y, 0), r: rr, n, b });
  }
  rings[rings.length - 1].tip = new THREE.Vector3(0, h, 0);
  return tubeRings(rings, M, true);
}
function cactusArm(r, oy, dir, out, up, K, M) {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, oy, 0),
    new THREE.Vector3(dir.x * out * 0.6, oy + 0.05, dir.z * out * 0.6),
    new THREE.Vector3(dir.x * out, oy + 0.35, dir.z * out),
    new THREE.Vector3(dir.x * out, oy + 0.35 + up * 0.5, dir.z * out),
    new THREE.Vector3(dir.x * out * 1.02, oy + 0.35 + up, dir.z * out * 1.02),
  ]);
  const fr = path.computeFrenetFrames(K, false);
  const rings = [];
  const cap = M > 8 ? 3 : 2;
  for (let k = 0; k <= K; k++) {
    const u = k / K;
    rings.push({ c: path.getPointAt(u), r: r * (k === 0 ? 0.8 : 1), n: fr.normals[k], b: fr.binormals[k] });
  }
  // rounded end
  const end = path.getPointAt(1), T = fr.tangents[K];
  for (let i = 1; i <= cap; i++) {
    const a = (i / (cap + 0.6)) * Math.PI / 2;
    rings.push({ c: end.clone().addScaledVector(T, r * Math.sin(a)), r: r * Math.cos(a), n: fr.normals[K], b: fr.binormals[K] });
  }
  rings[rings.length - 1].tip = end.clone().addScaledVector(T, r);
  return tubeRings(rings, M, true);
}
function cactusGeometry(seed, hi) {
  const R = mulberry32(seed);
  const h = 4.5 + R() * 5.5, r = 0.22 + R() * 0.12;
  const parts = [cactusColumn(r, h, hi ? 14 : 8, R)];
  const nArms = Math.floor(R() * 4.2);
  for (let i = 0; i < nArms; i++) {
    const ang = R() * Math.PI * 2;
    const oy = h * (0.35 + R() * 0.3);
    const up = 0.8 + R() * (h - oy - 0.6) * 0.8;
    parts.push(cactusArm(r * (0.7 + R() * 0.15), oy, { x: Math.cos(ang), z: Math.sin(ang) }, 0.45 + R() * 0.35, up, hi ? 12 : 6, hi ? 10 : 6));
  }
  return mergeGeometries(parts);
}

function bushGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const n = 0.65 + 0.55 * Math.abs(noise2(v.x * 2.1 + seed, v.z * 2.1 + v.y * 1.7, 5));
    v.multiplyScalar(n);
    v.y = Math.max(v.y, -0.15) * 0.62 + 0.15;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = mergeVertices(g);
  m.computeVertexNormals();
  // normalised height inside the bush (for darker, denser undersides)
  const mp = m.attributes.position, h = new Float32Array(mp.count);
  for (let i = 0; i < mp.count; i++) h[i] = mp.getY(i);
  m.setAttribute('aH', new THREE.BufferAttribute(h, 1));
  return m;
}

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const n = 0.7 + 0.35 * noise2(v.x * 1.3 + seed, v.y * 1.3 + v.z, 9) + 0.1 * noise2(v.x * 4 + seed, v.z * 4, 3);
    v.multiplyScalar(n); v.y *= 0.6;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = mergeVertices(g);
  m.computeVertexNormals();
  return m;
}

function scatter(count, accept) {
  const out = [];
  let tries = 0;
  while (out.length < count && tries < count * 40) {
    tries++;
    const c = accept(rng);
    if (c) out.push(c);
  }
  return out;
}

function nearRoadClear(x, z, clear) {
  const c = ROAD.closest(x, z, 40);
  return !c || Math.abs(c.d) > clear;
}

// keep the crash corridor free of tall things so the car can tumble
function inCrashZone(x, z) { return x > -70 && x < 60 && z < 2 && z > -70; }

// Bake instances into one static mesh per ground cell (frustum culling per cell, few draw calls).
function bakeCells(items, cell, mat, { cast = true, receive = true } = {}) {
  const cells = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const out = [];
  const nm = new THREE.Matrix3();
  for (const list of cells.values()) {
    let cx = 0, cz = 0; list.forEach((it) => { cx += it.x; cz += it.z; }); cx /= list.length; cz /= list.length;
    const geos = list.map((it) => {
      const g = it.geo.clone();
      const m = it.m.clone(); m.elements[12] -= cx; m.elements[14] -= cz;
      g.applyMatrix4(m);
      if (g.attributes.aTan) { nm.setFromMatrix4(m); g.attributes.aTan.applyMatrix3(nm); }
      const n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = it.tint[0]; col[i * 3 + 1] = it.tint[1]; col[i * 3 + 2] = it.tint[2]; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    });
    const merged = mergeGeometries(geos);
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.position.set(cx, 0, cz);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    out.push(mesh);
  }
  return out;
}

const CACTUS_GLSL_V = (s) => s.replace('void main() {', 'attribute vec2 aAng; attribute vec3 aTan; varying vec2 vAng; varying vec3 vTanV; varying vec3 vCWP;\nvoid main() {')
  .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vAng = aAng; vTanV = normalMatrix * aTan; vCWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
const CACTUS_GLSL_F = (s) => s.replace('void main() {', 'varying vec2 vAng; varying vec3 vTanV; varying vec3 vCWP;\nvoid main() {')
  .replace('#include <color_fragment>', `#include <color_fragment>
    float cTh = atan(vAng.y, vAng.x);
    float cFade = 1.0 - smoothstep(50.0, 150.0, length(vCWP - cameraPosition));
    float cRib = cos(cTh * 16.0);
    diffuseColor.rgb *= mix(1.0, 0.70 + 0.30 * (0.5 + 0.5 * cRib), cFade);`)
  .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    normal = normalize(normal + normalize(vTanV) * sin(cTh * 16.0) * 0.55 * cFade);`);

const BUSH_GLSL_V = (s) => s.replace('void main() {', 'attribute float aH; varying vec3 vBWP; varying float vBH;\nvoid main() {')
  .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vBWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vBH = aH;');
const BUSH_GLSL_F = (s) => s.replace('void main() {', `varying vec3 vBWP; varying float vBH;
  float bh(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float bn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float bTw;
  void main() {`)
  .replace('#include <color_fragment>', `#include <color_fragment>
    {
      // twiggy, see-through edges: holes in the silhouette, denser in the middle
      bTw = bn(vBWP * 9.0) * 0.6 + bn(vBWP * 23.0 + 5.0) * 0.4;
      float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
      float thr = 0.66 * (1.0 - smoothstep(0.10, 0.80, ndv));
      if (bTw < thr) discard;
      diffuseColor.rgb *= (0.50 + 0.65 * bTw) * (0.55 + 0.45 * clamp(vBH * 1.6, 0.0, 1.0));
    }`)
  .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    {
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
      vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1);
      vec2 dh = vec2(dFdx(bTw), dFdy(bTw)) * 2.0;
      vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
      normal = normalize(abs(det) * normal - grad);
    }`);

export function createVegetation() {
  const group = new THREE.Group();
  const cactusMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.72 }), {
    key: 'cactus', vertex: CACTUS_GLSL_V, fragment: CACTUS_GLSL_F });
  const seeds = [11, 23, 37, 41, 59, 61, 73, 89];
  const hiGeo = seeds.map((sd) => cactusGeometry(sd, true));
  const loGeo = seeds.map((sd) => cactusGeometry(sd, false));
  const cactusSpots = scatter(520, (R) => {
    const ang = R() * Math.PI * 2, rad = 20 + Math.pow(R(), 0.8) * 1500;
    const x = 120 + Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    if (!nearRoadClear(x, z, 16) || inCrashZone(x, z)) return null;
    // clumpy distribution: cacti like some patches of ground better than others
    if (noise2(x / 140, z / 140, 77) < -0.05 && R() < 0.8) return null;
    return { x, z, s: 0.55 + R() * 0.45, r: R() * Math.PI * 2, v: Math.floor(R() * seeds.length) };
  });
  const e = new THREE.Euler(), q = new THREE.Quaternion();
  const cactusItems = cactusSpots.map((c) => {
    e.set((rng() - 0.5) * 0.06, c.r, (rng() - 0.5) * 0.06); q.setFromEuler(e);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(c.x, groundHeight(c.x, c.z) - 0.1, c.z), q, new THREE.Vector3(c.s, c.s, c.s));
    const near = Math.hypot(c.x - 100, c.z) < 260;
    const k = 0.85 + rng() * 0.3, g = 0.9 + rng() * 0.2;
    return { x: c.x, z: c.z, m, geo: near ? hiGeo[c.v] : loGeo[c.v], tint: [0.085 * k, 0.105 * k * g, 0.068 * k] };
  });
  bakeCells(cactusItems, 260, cactusMat).forEach((m) => group.add(m));

  const bushMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95 }), {
    key: 'bush', vertex: BUSH_GLSL_V, fragment: BUSH_GLSL_F });
  const bushGeos = [3, 7, 13, 17].map((sd) => bushGeometry(sd));
  const bushSpots = scatter(3600, (R) => {
    const x = -250 + R() * 880, z = -230 + R() * 480;
    const c = ROAD.closest(x, z, 40);
    if (c && Math.abs(c.d) < 6.5) return null;
    if (inCrashZone(x, z)) return null;
    const dens = 0.55 + 0.45 * noise2(x / 40, z / 40, 5);
    if (R() > dens) return null;
    return { x, z, s: 0.35 + Math.pow(R(), 2) * 1.0, r: R() * 6.28, v: Math.floor(R() * 4) };
  });
  const bushItems = bushSpots.map((b) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.r);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, groundHeight(b.x, b.z) - 0.08, b.z), q, new THREE.Vector3(b.s * 1.1, b.s * (0.8 + rng() * 0.5), b.s));
    // olive creosote to grey, half-dead brittlebush
    const t = rng(), k = 0.8 + rng() * 0.4;
    const tint = [(0.15 + 0.07 * t) * k, (0.155 + 0.03 * t) * k, (0.085 + 0.05 * t) * k];
    return { x: b.x, z: b.z, m, geo: bushGeos[b.v], tint };
  });
  bakeCells(bushItems, 110, bushMat).forEach((m) => group.add(m));

  const rockMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 }), { key: 'rock' });
  const rockGeos = [5, 9, 15].map(rockGeometry);
  const rockSpots = scatter(1200, (R) => {
    const x = -250 + R() * 880, z = -230 + R() * 480;
    if (!nearRoadClear(x, z, 6)) return null;
    return { x, z, s: 0.08 + Math.pow(R(), 3) * 0.9, r: R() * 6.28, v: Math.floor(R() * 3) };
  });
  const rockItems = rockSpots.map((b) => {
    q.setFromEuler(new THREE.Euler(rng() * 0.4, b.r, rng() * 0.4));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, groundHeight(b.x, b.z) - b.s * 0.25, b.z), q, new THREE.Vector3(b.s, b.s, b.s));
    const k = 0.8 + rng() * 0.4;
    return { x: b.x, z: b.z, m, geo: rockGeos[b.v], tint: [0.30 * k, 0.20 * k, 0.14 * k] };
  });
  bakeCells(rockItems, 110, rockMat).forEach((m) => group.add(m));
  return { group };
}

// --------------------------------------------------- poles, posts, signs ----
export function createRoadside() {
  const group = new THREE.Group();
  const wood = patchMaterial(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.20, 0.15, 0.11), roughness: 0.9 }), { key: 'wood' });
  const poleParts = [];
  const wireParts = [];
  const tops = [];
  for (let s = CRASH_S - 1700, i = 0; s < CRASH_S + 1400; s += 58, i++) {
    const p = ROAD.point(s), t = ROAD.tangent(s);
    const lx = t.z, lz = -t.x;
    const x = p.x + lx * 10.5, z = p.z + lz * 10.5;
    const y = groundHeight(x, z);
    const h = 8.6 + (rng() - 0.5) * 0.5;
    const lean = new THREE.Euler((rng() - 0.5) * 0.04, Math.atan2(-t.x, -t.z), (rng() - 0.5) * 0.04);
    const pole = new THREE.CylinderGeometry(0.11, 0.15, h, 8); pole.translate(0, h / 2, 0);
    const arm = new THREE.BoxGeometry(2.3, 0.12, 0.12); arm.translate(0, h - 0.55, 0);
    const parts = [pole, arm];
    const ins = [];
    for (const ox of [-0.95, 0.0, 0.95]) {
      const c = new THREE.CylinderGeometry(0.045, 0.06, 0.2, 6); c.translate(ox, h - 0.38 + (ox === 0 ? 0.25 : 0), 0); parts.push(c);
      ins.push(new THREE.Vector3(ox, h - 0.27 + (ox === 0 ? 0.25 : 0), 0));
    }
    const g = mergeGeometries(parts.map((q) => q.toNonIndexed()));
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.3, z), new THREE.Quaternion().setFromEuler(lean), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(mtx);
    poleParts.push(g);
    tops.push(ins.map((v) => v.applyMatrix4(mtx)));
  }
  for (let i = 0; i < tops.length - 1; i++) for (let k = 0; k < 3; k++) {
    const a = tops[i][k], b = tops[i + 1][k];
    const pts = [];
    for (let j = 0; j <= 16; j++) { const u = j / 16; const v = a.clone().lerp(b, u); v.y -= 0.9 * 4 * u * (1 - u); pts.push(v); }
    wireParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.012, 3, false).toNonIndexed());
  }
  const poles = new THREE.Mesh(mergeGeometries(poleParts), wood);
  poles.castShadow = true; poles.receiveShadow = true;
  // wires never get thinner than about a pixel (no shimmering dashes on the horizon)
  const wires = new THREE.Mesh(mergeGeometries(wireParts), patchMaterial(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.02), roughness: 0.8, metalness: 0.0 }), {
    key: 'wire',
    vertex: (s) => s.replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 wpw = (modelMatrix * vec4(transformed, 1.0)).xyz; float dw = length(wpw - cameraPosition);
        transformed += objectNormal * max(0.0, 0.0008 * dw - 0.012); }`),
  }));
  wires.castShadow = true;
  group.add(poles, wires);

  // delineator posts with retro-reflectors
  const postGeo = new THREE.BoxGeometry(0.09, 1.05, 0.03); postGeo.translate(0, 0.52, 0);
  const reflGeo = new THREE.BoxGeometry(0.075, 0.16, 0.035); reflGeo.translate(0, 0.92, 0);
  const posts = [];
  for (let s = CRASH_S - 1500; s < CRASH_S + 1200; s += 38) for (const side of [-1, 1]) {
    const p = ROAD.point(s + (side > 0 ? 19 : 0)), t = ROAD.tangent(s);
    const lx = t.z, lz = -t.x, d = side * (ROAD_HALF + 1.15);
    const x = p.x + lx * d, z = p.z + lz * d;
    posts.push({ x, z, y: groundHeight(x, z) - 0.05, yaw: Math.atan2(t.x, t.z), side });
  }
  const postMat = patchMaterial(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.75, 0.72), roughness: 0.6 }), { key: 'post' });
  const postIM = new THREE.InstancedMesh(postGeo, postMat, posts.length);
  const reflMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  patchMaterial(reflMat, { key: 'refl' });
  const reflIM = new THREE.InstancedMesh(reflGeo, reflMat, posts.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  posts.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw + (rng() - 0.5) * 0.15);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
    postIM.setMatrixAt(i, m); reflIM.setMatrixAt(i, m);
    reflIM.setColorAt(i, new THREE.Color(0, 0, 0));
  });
  postIM.castShadow = true;
  group.add(postIM, reflIM);

  // curve warning sign before the bend, on the right-hand side
  const signS = CRASH_S - 135;
  const sp = ROAD.point(signS), st = ROAD.tangent(signS);
  const sx = sp.x + st.z * -(ROAD_HALF + 1.6), sz = sp.z + -st.x * -(ROAD_HALF + 1.6);
  const sy = groundHeight(sx, sz);
  const signGroup = new THREE.Group();
  const postS = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.2, 0.07), postMat); postS.position.y = 1.1; postS.castShadow = true;
  const faceMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, side: THREE.DoubleSide }), {
    key: 'sign',
    uniforms: RETRO_UNIFORMS,
    vertex: (s) => s.replace('void main() {', 'varying vec2 vSUV; varying vec3 vSWP;\nvoid main() {').replace('#include <uv_vertex>', '#include <uv_vertex>\n vSUV = uv;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vSWP = (modelMatrix*vec4(transformed,1.0)).xyz;'),
    fragment: (s) => s.replace('void main() {', `varying vec2 vSUV; varying vec3 vSWP; uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uHeadOn;
      float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p-a, ba = b-a; float h = clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0); return length(pa-ba*h); }
      float signMask; float signBlack;
      void main() {`).replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vSUV * 2.0 - 1.0;
        float dia = abs(q.x) + abs(q.y);
        float border = smoothstep(0.80, 0.83, dia) * (1.0 - smoothstep(0.90, 0.93, dia));
        // left-bending arrow: a vertical stem that curves to the upper left, with a head
        vec2 p = q * 1.25;
        float stem = sdSeg(p, vec2(0.15, -0.55), vec2(0.15, -0.05));
        float ang = atan(p.y + 0.05, p.x + 0.35); float rr = length(p - vec2(-0.35, -0.05));
        float arc = abs(rr - 0.5); arc = (ang > 0.0 && ang < 1.5708) ? arc : 1e3;
        float head = max(abs(p.x + 0.35 + 0.0) * 0.0 + sdSeg(p, vec2(-0.35, 0.45), vec2(-0.08, 0.62)), 0.0);
        float head2 = sdSeg(p, vec2(-0.35, 0.45), vec2(-0.10, 0.25));
        float arrow = min(min(stem, arc), min(head, head2));
        signBlack = max(border, 1.0 - smoothstep(0.085, 0.105, arrow));
        diffuseColor.rgb = mix(vec3(0.85, 0.62, 0.04), vec3(0.02), signBlack);
        signMask = 1.0 - smoothstep(0.92, 0.95, dia);
        if (signMask < 0.5) discard;`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 L = uHeadPos - vSWP; float dl = length(L); L /= dl; vec3 V = normalize(cameraPosition - vSWP);
          float beam = smoothstep(0.85, 0.97, dot(-L, uHeadDir)); float obs = pow(max(dot(L, V), 0.0), 40.0);
          totalEmissiveRadiance += diffuseColor.rgb * (1.0 - signBlack) * uHeadOn * beam * obs * 2500.0 / (dl*dl + 4.0); }`),
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), faceMat);
  face.position.y = 2.0; face.castShadow = true;
  signGroup.add(postS, face);
  signGroup.position.set(sx, sy - 0.05, sz);
  signGroup.rotation.y = Math.atan2(st.x, st.z) + Math.PI;
  group.add(signGroup);

  return { group, posts, reflIM, signPos: new THREE.Vector3(sx, sy + 2, sz) };
}
