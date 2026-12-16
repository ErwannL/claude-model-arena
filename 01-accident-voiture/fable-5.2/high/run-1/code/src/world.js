// Le décor : relief enneigé, route verglacée, forêt de pins, ciel, lune, montagnes.
import * as THREE from 'three';
import { rng, lerp, smooth, fbm, noise2, clamp } from './util.js';
import { roadX, roadY, terrainH, ROAD_HALF } from './path.js';
import { TREE } from './timeline.js';
import { CLEAR } from './shots.js';

export const MOON_AZ = 0.035, MOON_EL = 0.262;                     // dans l'axe de la route, basse sur l'horizon
export const moonDir = new THREE.Vector3(Math.sin(MOON_AZ) * Math.cos(MOON_EL), Math.sin(MOON_EL), Math.cos(MOON_AZ) * Math.cos(MOON_EL)).normalize();
export const FOG_COLOR = new THREE.Color(0.030, 0.052, 0.105);

// ---------------------------------------------------------------- géométrie utilitaire
export class GeoBuilder {
  constructor() { this.pos = []; this.col = []; }
  add(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position.array;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.length; i += 9) {
      a.set(p[i], p[i + 1], p[i + 2]); b.set(p[i + 3], p[i + 4], p[i + 5]); c.set(p[i + 6], p[i + 7], p[i + 8]);
      if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() < 1e-12) continue; // triangles dégénérés
      for (let k = 0; k < 9; k++) this.pos.push(p[i + k]);
      for (let k = 0; k < 3; k++) this.col.push(color.r, color.g, color.b);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}
const M = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

function jitterCone(r, h, seg, R, amt, open) {
  const g = new THREE.ConeGeometry(r, h, seg, 1, open);
  const p = g.attributes.position;
  // on déplace l'anneau de base de façon cohérente (sommets dupliqués par position)
  const offs = new Map();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i); if (y > -h / 2 + 1e-4) continue;
    const x = p.getX(i), z = p.getZ(i); if (Math.abs(x) + Math.abs(z) < 1e-4) continue;
    const key = Math.round(Math.atan2(z, x) * 100);
    if (!offs.has(key)) offs.set(key, [1 + (R() - 0.5) * amt, (R() - 0.5) * amt * h * 0.5]);
    const o = offs.get(key);
    p.setXYZ(i, x * o[0], y + o[1], z * o[0]);
  }
  return g;
}

const COL_BARK = new THREE.Color(0.075, 0.055, 0.045);
const COL_PINE = new THREE.Color(0.030, 0.075, 0.060);
const COL_SNOW = new THREE.Color(0.80, 0.86, 0.98);

function makePineGeo(seed, tiers, seg, withTrunk) {
  const R = rng(seed), b = new GeoBuilder();
  if (withTrunk) b.add(new THREE.CylinderGeometry(0.10, 0.2, 2.4, 5, 1, true), COL_BARK, M(0, 1.1, 0));
  let y = 1.25;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1), r = lerp(1.85, 0.5, f) * (0.88 + 0.24 * R()), h = lerp(2.5, 1.7, f);
    const rot = new THREE.Matrix4().makeRotationY(R() * 6.28);
    const green = COL_PINE.clone().multiplyScalar(0.8 + 0.4 * R());
    b.add(jitterCone(r, h, seg, R, 0.28, false), green, M(0, y + h / 2, 0).multiply(rot));
    b.add(jitterCone(r * 0.83, h * 0.7, seg, R, 0.22, true), COL_SNOW, M(0, y + h - h * 0.35 + 0.07, 0).multiply(rot));
    y += h * lerp(0.56, 0.62, f);
  }
  return b.build();
}

// ---------------------------------------------------------------- terrain
function buildTerrain() {
  const ds = []; for (let d = -8; d <= 8.001; d += 0.5) ds.push(d);
  { let d = 8, step = 0.5; while (d < 520) { step *= 1.24; d += step; ds.push(d); ds.unshift(-d); } }
  const zs = []; for (let z = -440; z <= 340.001; z += 1.5) zs.push(z);
  const nx = ds.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const z = zs[j], x = roadX(z) + ds[i], k = (j * nx + i) * 3;
    pos[k] = x; pos[k + 1] = terrainH(x, z); pos[k + 2] = z;
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.84, 0.97), roughness: 0.82, metalness: 0, flatShading: true });
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = false;
  return m;
}

// ---------------------------------------------------------------- route (ruban + textures générées)
function roadTextures() {
  const W = 256, H = 1024, R = rng(77);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const r = document.createElement('canvas'); r.width = W; r.height = H;
  const cx = c.getContext('2d'), rx = r.getContext('2d');
  const img = cx.createImageData(W, H), rough = rx.createImageData(W, H);
  const tracks = [-1.95, -0.55, 0.55, 1.95];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const m = (x / W - 0.5) * 2 * ROAD_HALF;                           // mètres depuis l'axe
    let tr = 0;
    for (const t of tracks) { const w = 0.24 + 0.05 * Math.sin(y * 0.02 + t); tr = Math.max(tr, Math.exp(-Math.pow((m - t + 0.05 * Math.sin(y * 6.283 / H * 3 + t * 2)) / w, 2))); }
    const n = fbm(x * 0.06, y * 0.03, 3), n2 = noise2(x * 0.5, y * 0.5);
    tr = clamp(tr * (0.75 + 0.5 * n) - 0.08);
    const edge = smooth(2.3, 3.0, Math.abs(m));
    let v = lerp(0.62 + 0.10 * n + 0.04 * n2, 0.22 + 0.06 * n, tr);     // neige tassée -> glace sombre
    v = lerp(v, 0.80, edge);
    const k = (y * W + x) * 4;
    img.data[k] = v * 225; img.data[k + 1] = v * 238; img.data[k + 2] = Math.min(255, v * 268); img.data[k + 3] = 255;
    const ro = lerp(lerp(0.78, 0.22 + 0.12 * n2, tr), 0.9, edge) * 255;
    rough.data[k] = ro; rough.data[k + 1] = ro; rough.data[k + 2] = ro; rough.data[k + 3] = 255;
  }
  cx.putImageData(img, 0, 0); rx.putImageData(rough, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const rmap = new THREE.CanvasTexture(r);
  for (const t of [map, rmap]) { t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; }
  return { map, rmap };
}
function buildRoad() {
  const pos = [], uv = [], idx = [];
  let n = 0;
  for (let z = -440; z <= 340.001; z += 1.0, n++) {
    const x = roadX(z), y = roadY(z) + 0.005;
    pos.push(x + ROAD_HALF, y, z, x - ROAD_HALF, y, z);
    uv.push(0, z / 14, 1, z / 14);
    if (n) { const a = (n - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const { map, rmap } = roadTextures();
  const mat = new THREE.MeshStandardMaterial({ map, roughnessMap: rmap, roughness: 1, metalness: 0, color: 0xffffff });
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- forêt
function distSeg(px, pz, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - s[0]) * dx + (pz - s[1]) * dz) / l2) : 0;
  return Math.hypot(px - s[0] - t * dx, pz - s[1] - t * dz);
}
function buildForest(scene) {
  const R = rng(2026);
  const near = [makePineGeo(11, 5, 7, true), makePineGeo(12, 5, 7, true), makePineGeo(13, 4, 6, true)];
  const far = [makePineGeo(21, 3, 5, false), makePineGeo(22, 3, 5, false)];
  const lists = [[], [], [], [], []];
  const cell = 4.3;
  for (let z = -400; z < 300; z += cell) for (let d = -260; d < 260; d += cell) {
    const jx = (R() - 0.5) * cell * 0.9, jz = (R() - 0.5) * cell * 0.9, pick = R(), sR = R(), rot = R(), tilt = R();
    const zz = z + jz, x = roadX(zz) + d + jx, ad = Math.abs(d + jx);
    if (ad < 4.9 + 1.6 * pick) continue;
    const dens = (0.42 + 0.5 * fbm(x * 0.02 + 3, zz * 0.02 + 9, 2)) * lerp(1.0, 0.7, smooth(60, 220, ad));
    if (pick > dens) continue;
    let ok = true;
    for (const s of CLEAR) if (distSeg(x, zz, s) < s[4]) { ok = false; break; }
    if (!ok) continue;
    const isNear = ad < 75 && zz > -290 && zz < 130;
    const scale = (0.75 + 0.8 * sR * sR) * (isNear ? 1 : 1.25);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, terrainH(x, zz) - 0.15, zz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler((tilt - 0.5) * 0.08, rot * 6.283, (pick - 0.5) * 0.08)),
      new THREE.Vector3(scale, scale * (0.9 + 0.3 * tilt), scale));
    const li = isNear ? Math.floor(rot * 2.999) : 3 + Math.floor(rot * 1.999);
    lists[li].push(m);
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const geos = [...near, ...far];
  let total = 0;
  lists.forEach((l, i) => {
    const im = new THREE.InstancedMesh(geos[i], mat, l.length);
    l.forEach((m, k) => im.setMatrixAt(k, m));
    im.castShadow = i < 3; im.receiveShadow = i < 3; im.frustumCulled = false;
    scene.add(im); total += l.length;
  });
  return total;
}

// le grand pin : celui que la voiture va rencontrer
export function buildBigPine() {
  const R = rng(5), g = new THREE.Group();
  const bark = new GeoBuilder(), snow = new GeoBuilder();
  bark.add(new THREE.CylinderGeometry(0.16, 0.42, 17.5, 9, 1, true), COL_BARK.clone().multiplyScalar(1.5), M(0, 8.5, 0));
  bark.add(new THREE.CylinderGeometry(0.42, 0.62, 0.5, 9, 1, true), COL_BARK.clone().multiplyScalar(1.5), M(0, 0.1, 0));
  const tiers = 9, tierInfo = [];
  let y = 4.3;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1), r = lerp(2.7, 0.6, Math.pow(f, 0.85)) * (0.92 + 0.16 * R()), h = lerp(3.4, 2.0, f);
    const rot = new THREE.Matrix4().makeRotationY(R() * 6.28);
    bark.add(jitterCone(r, h, 9, R, 0.25, false), COL_PINE.clone().multiplyScalar(0.85 + 0.3 * R()), M(0, y + h / 2, 0).multiply(rot));
    snow.add(jitterCone(r * 0.84, h * 0.7, 9, R, 0.2, true), COL_SNOW, M(0, y + h - h * 0.35 + 0.09, 0).multiply(rot));
    tierInfo.push({ y, r, h });
    y += h * 0.46;
  }
  // moignons de branches mortes sur le fût
  for (let i = 0; i < 7; i++) {
    const a = R() * 6.283, yy = 1.6 + R() * 2.6, len = 0.35 + 0.5 * R();
    const m4 = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0.3 + len / 2, yy, 0)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2 - 0.25));
    bark.add(new THREE.CylinderGeometry(0.015, 0.05, len, 4, 1, true), COL_BARK.clone().multiplyScalar(1.3), m4);
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const tree = new THREE.Mesh(bark.build(), mat); tree.castShadow = true; tree.receiveShadow = true;
  const snowMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 1 });
  const caps = new THREE.Mesh(snow.build(), snowMat); caps.castShadow = false;
  g.add(tree, caps);
  g.position.set(TREE.x, terrainH(TREE.x, TREE.z) - 0.1, TREE.z);
  return { group: g, caps, snowMat, tierInfo };
}

// ---------------------------------------------------------------- ciel
function buildSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { uMoon: { value: moonDir }, uMoonR: { value: 0.040 }, uDisc: { value: 1 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uMoon; uniform float uMoonR; uniform float uDisc;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 zen = vec3(0.006, 0.012, 0.036), hor = vec3(0.030, 0.052, 0.105);
        vec3 col = mix(hor, zen, pow(h, 0.42));
        float md = dot(d, uMoon);
        col += vec3(0.10, 0.15, 0.25) * pow(max(md, 0.0), 5.0) * 0.55;
        col += vec3(0.30, 0.38, 0.52) * pow(max(md, 0.0), 90.0) * 0.8;
        col += vec3(0.70, 0.78, 0.90) * pow(max(md, 0.0), 1400.0) * 1.2;
        // étoiles
        vec3 sp = d * 150.0; vec3 ci = floor(sp); vec3 lf = fract(sp) - 0.5;
        float sh = hash(ci);
        float star = step(0.9965, sh) * smoothstep(0.22, 0.0, length(lf)) * (0.4 + 2.5 * fract(sh * 91.7));
        col += vec3(0.8, 0.9, 1.0) * star * smoothstep(0.06, 0.3, h) * (1.0 - smoothstep(0.90, 0.995, md));
        // voile de nuages très fin
        float cl = vnoise(d * vec3(3.0, 9.0, 3.0) + 4.0) * vnoise(d * 7.0);
        col += vec3(0.05, 0.07, 0.11) * cl * smoothstep(0.0, 0.25, h) * (0.4 + 1.6 * pow(max(md, 0.0), 8.0));
        // la lune
        float ang = acos(clamp(md, -1.0, 1.0));
        float disc = smoothstep(uMoonR, uMoonR * 0.93, ang) * uDisc;
        vec3 q = cross(uMoon, vec3(0.0, 1.0, 0.0)); vec3 e1 = normalize(q), e2 = cross(uMoon, e1);
        vec2 mp = vec2(dot(d, e1), dot(d, e2)) / uMoonR;
        float mare = vnoise(vec3(mp * 2.2 + 3.0, 1.0)) * 0.6 + vnoise(vec3(mp * 5.0, 2.0)) * 0.4;
        vec3 moonCol = vec3(1.0, 0.96, 0.86) * (1.9 - 0.9 * smoothstep(0.42, 0.62, mare)) * (1.0 - 0.25 * dot(mp, mp));
        col = mix(col, moonCol, disc);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

function buildMountains() {
  const g = new THREE.Group();
  const mk = (radius, hMin, hMax, seed, c1, c2) => {
    const N = 220, pos = [], col = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, cx = Math.cos(a) * 3 + seed, cz = Math.sin(a) * 3 + seed * 1.7;
      const ridge = Math.pow(fbm(cx, cz, 5), 1.4) * 1.9;
      const h = hMin + (hMax - hMin) * clamp(ridge) + (noise2(i * 0.9, seed) - 0.5) * 18;
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      pos.push(x, -60, z, x, h, z);
      col.push(c1.r, c1.g, c1.b); const k = smooth(hMin + (hMax - hMin) * 0.35, hMax, h); col.push(lerp(c1.r, c2.r, k), lerp(c1.g, c2.g, k), lerp(c1.b, c2.b, k));
      if (i) { const p = (i - 1) * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; return m;
  };
  g.add(mk(1900, 50, 300, 3.3, new THREE.Color(0.024, 0.042, 0.088), new THREE.Color(0.060, 0.090, 0.160)));
  g.add(mk(1300, 20, 150, 8.1, new THREE.Color(0.018, 0.032, 0.070), new THREE.Color(0.036, 0.058, 0.110)));
  return g;
}

export function buildWorld(scene, renderer) {
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.010);
  const sky = buildSky(); scene.add(sky);
  const mountains = buildMountains(); scene.add(mountains);

  // environnement (reflets) : le ciel lui-même, sans le disque lunaire
  const envScene = new THREE.Scene();
  const envSky = buildSky(); envSky.material.uniforms.uDisc.value = 0.25; envScene.add(envSky);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.85;

  const terrain = buildTerrain(); scene.add(terrain);
  const road = buildRoad(); scene.add(road);
  const treeCount = buildForest(scene);
  const big = buildBigPine(); scene.add(big.group);

  const hemi = new THREE.HemisphereLight(new THREE.Color(0.22, 0.34, 0.62), new THREE.Color(0.06, 0.08, 0.14), 0.45);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(new THREE.Color(0.62, 0.76, 1.0), 1.15);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.06;
  scene.add(moon, moon.target);
  const moonLightDir = new THREE.Vector3(Math.sin(MOON_AZ) * Math.cos(0.42), Math.sin(0.42), Math.cos(MOON_AZ) * Math.cos(0.42)).normalize();
  function setShadow(focus, size) {
    moon.target.position.copy(focus);
    moon.position.copy(focus).addScaledVector(moonLightDir, 260);
    const c = moon.shadow.camera;
    c.left = -size; c.right = size; c.top = size; c.bottom = -size; c.near = 20; c.far = 520;
    c.updateProjectionMatrix();
  }
  return { sky, mountains, terrain, road, big, hemi, moon, setShadow, treeCount };
}
