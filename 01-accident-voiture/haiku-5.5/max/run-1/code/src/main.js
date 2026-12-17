// Scene assembly, camera direction and frame rendering.
// The page exposes window.renderFrame(t) for the renderer to call once per frame.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import {
  heightAt, normalAt, zRoad, dzRoad, hRoad, GRID, gridX, gridZ, surfaceColor, rockAmount,
  scatterTrees, scatterRocks, ROAD_HALF, WATER_OFFSET,
} from './world.js';
import { ROCKS, storyTime, FRAMES, FPS, DURATION } from './story.js';
import { runSimulation, poseAt } from './physics.js';
import { buildCar, buildFigure, buildBird, rockGeometry } from './props.js';
import { buildFx } from './fx.js';
import { mulberry32 } from './noise.js';
import { smooth01 } from './world.js';

const params = new URLSearchParams(location.search);
const W = Number(params.get('w') || 1920);
const H = Number(params.get('h') || 1080);
const SHADOW = Number(params.get('shadow') || 4096);

// ---- renderer -------------------------------------------------------------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0.95, 0.58, 0.38);
scene.fog = new THREE.FogExp2(HORIZON, 0.0009);
const camera = new THREE.PerspectiveCamera(38, W / H, 0.5, 9000);

// ---- sun and sky ----------------------------------------------------------
const sunTarget = new THREE.Vector3(-90, 40, 0);
function sunDirection(t) {
  const e = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(7.5, 20, t / DURATION));
  const az = 1.0; // the sun rises over the gorge side, lighting the cliff that faces the road
  return new THREE.Vector3(Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az)).normalize();
}
const sunDir0 = sunDirection(0);

const skyUniforms = { sunDir: { value: sunDir0.clone() }, time: { value: 0 } };
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * p;
      gl_Position.z = gl_Position.w * 0.99999;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 sunDir;
    uniform float time;
    varying vec3 vDir;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 6; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
      return v;
    }
    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;
      vec3 zenith = vec3(0.09, 0.16, 0.34);
      vec3 mid = vec3(0.30, 0.36, 0.58);
      vec3 horizon = vec3(1.0, 0.58, 0.32);
      vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
      col = mix(col, zenith, smoothstep(0.18, 0.85, h));
      float sd = max(dot(d, sunDir), 0.0);
      col += vec3(1.0, 0.55, 0.25) * pow(sd, 6.0) * 0.55;
      col += vec3(1.0, 0.85, 0.6) * pow(sd, 220.0) * 6.0;
      if (h > 0.01) {
        vec2 uv = d.xz / (h + 0.12) * 0.9 + vec2(time * 0.004, 0.0);
        float c = fbm(uv * 1.1);
        float cl = smoothstep(0.50, 0.78, c) * smoothstep(0.01, 0.2, h);
        vec3 cloudLit = mix(vec3(0.95, 0.58, 0.42), vec3(1.0, 0.92, 0.82), clamp(sd * 1.4, 0.0, 1.0));
        col = mix(col, cloudLit * (0.55 + 0.45 * smoothstep(0.5, 0.9, c)), cl * 0.55);
      }
      if (h < 0.0) col = mix(horizon, vec3(0.2, 0.18, 0.2), smoothstep(0.0, -0.2, h));
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 48, 24), skyMat);
sky.frustumCulled = false;
sky.renderOrder = -10;
scene.add(sky);

const pmrem = new THREE.PMREMGenerator(renderer);
{
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), skyMat));
  scene.environment = pmrem.fromScene(envScene, 0, 1, 1000).texture;
  scene.environmentIntensity = 0.85;
}

// ---- lights ---------------------------------------------------------------
const sun = new THREE.DirectionalLight(0xffc690, 5.6);
sun.castShadow = true;
sun.shadow.mapSize.set(SHADOW, SHADOW);
const sc = sun.shadow.camera;
sc.left = -560;
sc.right = 560;
sc.top = 560;
sc.bottom = -560;
sc.near = 50;
sc.far = 2200;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 1.2;
sun.target.position.copy(sunTarget);
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9bb0d8, 0x2a2018, 0.95);
scene.add(hemi);

// ---- terrain --------------------------------------------------------------
// Tileable noise texture used for colour breakup and bump on the ground.
function detailTexture() {
  if (detailTexture.cache) return detailTexture.cache;
  const N = 256;
  const rnd = mulberry32(4711);
  const grid = (P) => Array.from({ length: P * P }, () => rnd());
  const octaves = [
    { P: 8, g: grid(8), amp: 0.55 },
    { P: 16, g: grid(16), amp: 0.3 },
    { P: 32, g: grid(32), amp: 0.15 },
  ];
  const data = new Uint8Array(N * N * 4);
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      for (const o of octaves) {
        const fx = (x / N) * o.P;
        const fy = (y / N) * o.P;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = sm(fx - x0);
        const ty = sm(fy - y0);
        const g = (i, j) => o.g[((j % o.P + o.P) % o.P) * o.P + ((i % o.P + o.P) % o.P)];
        const a = g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx;
        const b = g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx;
        v += o.amp * (a * (1 - ty) + b * ty);
      }
      const c = Math.round(255 * Math.min(1, Math.max(0, 0.9 + (v - 0.5) * 0.25)));
      const k = (y * N + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = c;
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  detailTexture.cache = tex;
  return tex;
}

function buildTerrain() {
  const nx = GRID.nx + 1;
  const nz = GRID.nz + 1;
  const pos = new Float32Array(nx * nz * 3);
  const xs = new Float64Array(nx);
  const zs = new Float64Array(nz);
  for (let i = 0; i < nx; i++) xs[i] = gridX(i);
  for (let j = 0; j < nz; j++) zs[j] = gridZ(j);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      const x = xs[i];
      const z = zs[j];
      pos[k] = x;
      pos[k + 1] = heightAt(x, z);
      pos[k + 2] = z;
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let p = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      idx.set([a, c, b, b, c, d], p);
      p += 6;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  // Analytic normals: triangle-averaged ones show zig-zag stripes on steep faces.
  const nrmArr = new Float32Array(nx * nz * 3);
  for (let v = 0; v < nx * nz; v++) {
    const n = normalAt(pos[v * 3], pos[v * 3 + 2]);
    nrmArr.set(n, v * 3);
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  // Rock-versus-grass decisions use a wide-baseline slope: the fine relief makes
  // the short-baseline normal flicker from one grid column to the next.
  const col = new Float32Array(nx * nz * 3);
  const rock = new Float32Array(nx * nz);
  for (let v = 0; v < nx * nz; v++) {
    const cn = normalAt(pos[v * 3], pos[v * 3 + 2], 3);
    const c = surfaceColor(pos[v * 3], pos[v * 3 + 2], pos[v * 3 + 1], cn);
    col[v * 3] = c[0];
    col[v * 3 + 1] = c[1];
    col[v * 3 + 2] = c[2];
    rock[v] = rockAmount(cn);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aRock', new THREE.BufferAttribute(rock, 1));
  const uv = new Float32Array(nx * nz * 2);
  for (let v = 0; v < nx * nz; v++) {
    uv[v * 2] = pos[v * 3] * 0.11;
    uv[v * 2 + 1] = pos[v * 3 + 2] * 0.11;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: params.get('nomap') ? null : detailTexture(), roughness: 0.93, metalness: 0 });
  // Canyon strata, drawn per pixel on bare rock: bands of red and pale sandstone that follow
  // the height, with wavy boundaries. Per-pixel, so they stay crisp on the steep faces.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRock;\nvarying float vRock;\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = aRock;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRock;\nvarying vec3 vWP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float warp = 2.0 * sin(vWP.x * 0.021 + 0.7) + 1.4 * sin(vWP.z * 0.017 - 1.1) + 0.6 * sin(vWP.x * 0.063 + vWP.y * 0.02);
    float ph = vWP.y * 0.62 + warp + 0.9 * sin(vWP.y * 0.19 + 0.5);
    float band = 0.5 + 0.5 * sin(ph);
    float layer = fract(sin(floor(ph / 3.14159265) * 12.9898 + 4.1) * 43758.5453); // each layer differs a little
    vec3 tint = mix(vec3(0.9, 0.74, 0.8), vec3(1.08, 1.18, 1.14), smoothstep(0.15, 0.85, band));
    tint *= 0.92 + 0.16 * layer;
    diffuseColor.rgb *= mix(vec3(1.0), tint, vRock * 0.8);
  }`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildRoad() {
  const rnd = mulberry32(88);
  const tex = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#5a5e64';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const s = 0.5 + rnd() * 1.6;
      const v = 40 + rnd() * 50;
      g.fillStyle = `rgba(${v},${v + 2},${v + 6},0.35)`;
      g.fillRect(rnd() * w, rnd() * h, s, s);
    }
    g.fillStyle = 'rgba(220,216,200,0.85)';
    g.fillRect(w * 0.035, 0, w * 0.018, h);
    g.fillRect(w * 0.947, 0, w * 0.018, h);
    g.fillStyle = 'rgba(232,226,200,0.9)';
    for (let y = 0; y < h; y += 128) g.fillRect(w * 0.49, y, w * 0.02, 64);
  });
  tex.repeat.set(1, 1 / 10);
  const positions = [];
  const uvs = [];
  const index = [];
  const step = 1;
  let row = 0;
  for (let x = -1000; x <= 800; x += step) {
    const z = zRoad(x);
    const dz = dzRoad(x);
    const L = Math.hypot(1, dz);
    const nx = -dz / L;
    const nz = 1 / L;
    const y = hRoad(x) + 0.07;
    positions.push(x - nx * ROAD_HALF, y, z - nz * ROAD_HALF);
    positions.push(x + nx * ROAD_HALF, y, z + nz * ROAD_HALF);
    uvs.push(0, x / 10, 1, x / 10);
    if (row > 0) {
      const a = (row - 1) * 2;
      const b = row * 2;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    row++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildRiver() {
  const positions = [];
  const index = [];
  let row = 0;
  for (let x = -1000; x <= 800; x += 2) {
    const base = hRoad(x) + WATER_OFFSET;
    const z = zRoad(x);
    positions.push(x, base, z + 40, x, base, z + 72);
    if (row > 0) {
      const a = (row - 1) * 2;
      const b = row * 2;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    row++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x1d3c46, roughness: 0.06, metalness: 0, envMapIntensity: 1.1, clearcoat: 0.4 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// ---- vegetation and loose rock --------------------------------------------
function buildTrees(count) {
  const trunk = new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6);
  trunk.translate(0, 0.8, 0);
  const cones = [
    [1.9, 2.8, 1.5],
    [1.45, 2.4, 2.9],
    [0.95, 2.0, 4.1],
  ].map(([r, h, y]) => {
    const g = new THREE.ConeGeometry(r, h, 7, 1);
    g.translate(0, y, 0);
    return g;
  });
  const colorise = (g, c) => {
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };
  const parts = [colorise(trunk, [0.09, 0.06, 0.04]), ...cones.map((g) => colorise(g, [0.035, 0.085, 0.045]))];
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const spots = scatterTrees(count);
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  spots.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.r);
    const h = 0.9 + t.s * 0.45;
    s.set(t.s * 1.05, h, t.s * 1.05);
    p.set(t.x, t.y - 0.1, t.z);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    c.setRGB(0.7 + 0.5 * t.t, 0.8 + 0.3 * t.t, 0.7 + 0.4 * t.t);
    mesh.setColorAt(i, c);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function buildRockField(count) {
  const spots = scatterRocks(count);
  const variants = [0, 1, 2].map((k) => rockGeometry(k + 3, 2, 0.28));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const groups = variants.map((g, k) => {
    const list = spots.filter((_, i) => i % 3 === k);
    const im = new THREE.InstancedMesh(g, mat, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    list.forEach((r, i) => {
      q.setFromEuler(new THREE.Euler(r.seed * 0.01, r.r, (r.seed % 7) * 0.05));
      s.set(r.s * (1.0 + 0.3 * (r.seed % 1)), r.s * 0.75, r.s * 1.1);
      p.set(r.x, r.y + r.s * 0.1, r.z);
      m.compose(p, q, s);
      im.setMatrixAt(i, m);
      const v = 0.7 + 0.6 * ((r.seed * 0.37) % 1);
      c.setRGB(0.1 * v, 0.092 * v, 0.082 * v);
      im.setColorAt(i, c);
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  });
  return groups;
}

// ---- assemble the world ---------------------------------------------------
const terrain = buildTerrain();
scene.add(terrain);
scene.add(buildRoad());
scene.add(buildRiver());
scene.add(buildTrees(2300));
for (const g of buildRockField(300)) scene.add(g);

// ---- physics run ----------------------------------------------------------
const sim = runSimulation();
const BODY = { car: 0 };
const rockBodies = ROCKS.map((r, i) => ({ def: r, index: i + 1 }));

const car = buildCar();
scene.add(car.root);

const rockMeshes = [];
const rockGeoBig = rockGeometry(21, 4, 0.2);
const rockGeoMid = rockGeometry(22, 4, 0.22);
const bigMat = new THREE.MeshStandardMaterial({ color: 0x3f3934, roughness: 0.92, metalness: 0 });
for (const rb of rockBodies) {
  if (rb.def.small) continue;
  const mesh = new THREE.Mesh(rb.def.id === 'big' ? rockGeoBig : rockGeoMid, bigMat);
  mesh.scale.setScalar(rb.def.r);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  rockMeshes.push({ mesh, index: rb.index });
}
const smallRocks = rockBodies.filter((r) => r.def.small);
const smallGeo = rockGeometry(40, 2, 0.25);
const smallMesh = new THREE.InstancedMesh(smallGeo, new THREE.MeshStandardMaterial({ color: 0x776d63, roughness: 0.95 }), smallRocks.length);
smallMesh.castShadow = true;
smallMesh.receiveShadow = true;
scene.add(smallMesh);

const figure = buildFigure();
scene.add(figure.root);
const birds = [0, 1, 2, 3, 4].map((i) => {
  const b = buildBird(1.1 + (i % 2) * 0.25);
  scene.add(b.root);
  return b;
});

const fx = buildFx(sim.events);
scene.add(fx.dust.points, fx.smoke.points, fx.sparks.points);
const FX_LIST = [fx.dust, fx.smoke, fx.sparks];

// ---- post -----------------------------------------------------------------
const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.setPixelRatio(1);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.38, 0.55, 0.94);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uFade: { value: 1 },
    uFlash: { value: 0 },
    uFrame: { value: 0 },
    uRes: { value: new THREE.Vector2(W, H) },
    uAberr: { value: 0.0035 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uFade;
    uniform float uFlash;
    uniform float uFrame;
    uniform vec2 uRes;
    uniform float uAberr;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * uAberr * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      col *= 1.0 + uFlash;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(vec3(0.90, 0.98, 1.10), vec3(1.07, 1.0, 0.90), smoothstep(0.02, 0.6, l));
      col *= 1.0 - 0.42 * pow(length(c) * 1.4, 2.3);
      float g = hash(floor(vUv * uRes * 0.5) + fract(uFrame * 0.618) * 131.0) - 0.5;
      col += g * 0.018 * (1.0 - 0.6 * smoothstep(0.1, 0.9, l));
      gl_FragColor = vec4(col * uFade, 1.0);
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// ---- camera ---------------------------------------------------------------
const V = (...a) => new THREE.Vector3(...a);
const lerpV = (a, b, t) => a.clone().lerp(b, t);
const ease = (u) => smooth01(u, 0, 1);

// Pose of the physics bodies at story time S.
function carAt(S) {
  const p = poseAt(sim, BODY.car, S);
  return { pos: V(...p.pos), q: new THREE.Quaternion(...p.q) };
}
function rockAt(i, S) {
  return V(...poseAt(sim, i, S).pos);
}

// Shot list: [start video time, end video time, function(t, S) -> {pos, look, fov}].
const SHOTS = [
  {
    t0: 0, t1: 4.6,
    f: (t) => {
      const u = ease(t / 4.6);
      return { pos: lerpV(V(-330, 236, 170), V(-262, 168, 74), u), look: lerpV(V(-200, 40, 6), V(-150, 46, 0), u), fov: 40 };
    },
  },
  {
    t0: 4.6, t1: 9.8,
    f: (t, S) => {
      const c = carAt(S).pos;
      const sway = Math.sin(t * 1.7) * 0.25;
      return { pos: c.clone().add(V(-10.5, 3.4 + sway, 2.2)), look: c.clone().add(V(16, 1.0, 0.0)), fov: 46 };
    },
  },
  {
    t0: 9.8, t1: 12.9,
    f: (t, S) => {
      const u = ease((t - 9.8) / 3.1);
      const rock = rockAt(1, S);
      const shake = V(Math.sin(t * 23) * 0.12, Math.sin(t * 17) * 0.08, Math.cos(t * 19) * 0.12);
      return { pos: lerpV(V(-46, 72, 46), V(-36, 76, 40), u).add(shake), look: rock.clone().lerp(V(-21, 150, -26), 0.3), fov: 40 - 6 * u };
    },
  },
  {
    t0: 12.9, t1: 16.4,
    f: (t, S) => {
      const u = ease((t - 12.9) / 3.5);
      const impact = V(-19, 54.5, 1);
      const amp = 0.06 + 0.25 * Math.exp(-Math.max(0, S - 13.2) * 2.5) * (S > 13.2 ? 1 : 0);
      const shake = V(Math.sin(t * 31) * amp, Math.sin(t * 27) * amp * 0.6, Math.cos(t * 29) * amp);
      return { pos: lerpV(V(-22, 58, 24), V(-20, 60, 27), u).add(shake), look: impact.clone().lerp(carAt(S).pos, 0.45), fov: 38 };
    },
  },
  {
    t0: 16.4, t1: 20.2,
    f: (t, S) => {
      const c = carAt(S).pos;
      const u = ease((t - 16.4) / 3.8);
      const a = 0.4 + 1.8 * u;
      const r = 24 - 8 * u;
      const pos = c.clone().add(V(Math.cos(a) * r, 8 + 6 * u, Math.sin(a) * r));
      return { pos, look: c.clone().add(V(0, -1.5, 0)), fov: 40 };
    },
  },
  {
    t0: 20.2, t1: 23.6,
    f: (t, S) => {
      const c = carAt(S).pos;
      const u = ease((t - 20.2) / 3.4);
      const pos = lerpV(c.clone().add(V(-16, 26, 34)), c.clone().add(V(-30, 36, 56)), u);
      return { pos, look: c.clone().add(V(4, -4, 2)), fov: 44 };
    },
  },
  {
    t0: 23.6, t1: 27.0,
    f: (t) => {
      const u = ease((t - 23.6) / 3.4);
      const F = figurePos(t);
      const pos = lerpV(F.clone().add(V(-7, 2.2, -8.5)), F.clone().add(V(-6, 2.6, -8)), u);
      return { pos, look: F.clone().add(V(6, 1.2, 10)), fov: 40 };
    },
  },
  {
    t0: 27.0, t1: 30.01,
    f: (t) => {
      const u = ease((t - 27.0) / 3.0);
      const F = figurePos(27);
      const pos = lerpV(F.clone().add(V(-6, 4, -8)), F.clone().add(V(-90, 125, -20)), u);
      const look = lerpV(F.clone().add(V(40, 10, 40)), F.clone().add(V(150, -12, 70)), u);
      return { pos, look, fov: 46 };
    },
  },
];

// The driver walks to the edge of the road and looks down into the gorge.
function figurePos(t) {
  const x = THREE.MathUtils.lerp(-20.5, -13.5, smooth01(t, 23.0, 26.4));
  const z = zRoad(x) + 2.4;
  return V(x, heightAt(x, z), z);
}

// A camera never goes under the ground.
function keepAboveGround(p) {
  const floor = heightAt(p.x, p.z) + 2.5;
  if (p.y < floor) p.y = floor;
}

function shotAt(t) {
  for (const s of SHOTS) if (t >= s.t0 && t < s.t1) return { s, u: t - s.t0 };
  const last = SHOTS[SHOTS.length - 1];
  return { s: last, u: t - last.t0 };
}

// ---- per-frame state ------------------------------------------------------
const upY = V(0, 1, 0);
const tmpOff = V();
function placeBody(obj, pose, ownerLocal = null) {
  obj.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
  obj.quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
  if (ownerLocal) {
    tmpOff.copy(ownerLocal).applyQuaternion(obj.quaternion);
    obj.position.sub(tmpOff);
  }
}

const smallDummy = new THREE.Object3D();
function updateSmallRocks(S) {
  smallRocks.forEach((rb, i) => {
    const p = poseAt(sim, rb.index, S);
    smallDummy.position.set(p.pos[0], p.pos[1], p.pos[2]);
    smallDummy.quaternion.set(p.q[0], p.q[1], p.q[2], p.q[3]);
    smallDummy.scale.setScalar(rb.def.r);
    smallDummy.updateMatrix();
    smallMesh.setMatrixAt(i, smallDummy.matrix);
  });
  smallMesh.instanceMatrix.needsUpdate = true;
}

function updateBirds(t) {
  birds.forEach((b, i) => {
    const k = i / 5;
    const x = THREE.MathUtils.lerp(-520, 480, ((t - 25.5) * 0.09 + k * 0.6) % 1);
    const y = 220 + 40 * k + Math.sin(t * 0.7 + i) * 6;
    const z = -190 + 70 * k + Math.cos(t * 0.5 + i) * 8;
    b.root.position.set(x, y, z);
    b.root.rotation.set(0, 0.2 + Math.sin(t * 0.3 + i) * 0.06, Math.sin(t * 0.5 + i) * 0.05);
    const flap = Math.sin(t * 9 + i * 1.7) * 0.7;
    b.wings[0].rotation.z = flap;
    b.wings[1].rotation.z = -flap;
    b.root.visible = t > 24.2;
  });
}

function updateFigure(t) {
  const walking = t < 26.2;
  const F = figurePos(t);
  figure.root.position.copy(F);
  figure.root.rotation.y = 0;
  const phase = t * 4.2;
  figure.legs[0].rotation.x = walking ? Math.sin(phase) * 0.45 : 0;
  figure.legs[2].rotation.x = walking ? -Math.sin(phase) * 0.45 : 0;
  figure.legs[1].rotation.x = walking ? -Math.sin(phase) * 0.35 : 0;
  figure.legs[3].rotation.x = walking ? Math.sin(phase) * 0.35 : 0;
  figure.root.visible = t > 22.6;
  figure.head.rotation.x = t > 26.2 ? 0.35 : 0;
}

function setupSun(t) {
  const d = sunDirection(t);
  sun.position.copy(sunTarget).addScaledVector(d, 1200);
  sun.target.position.copy(sunTarget);
  sun.target.updateMatrixWorld();
  skyUniforms.sunDir.value.copy(d);
  skyUniforms.time.value = t;
  sun.intensity = 5.4 + 0.8 * smooth01(t, 0, 30);
  return d;
}

// ---- frame ----------------------------------------------------------------
const pxState = { value: 0 };
function renderAt(t) {
  const S = storyTime(t);
  setupSun(t);

  // Car: its visual origin is at ground level, the physics body at its centre of mass.
  const cp = poseAt(sim, BODY.car, S);
  car.root.position.set(cp.pos[0], cp.pos[1], cp.pos[2]);
  car.root.quaternion.set(cp.q[0], cp.q[1], cp.q[2], cp.q[3]);
  tmpOff.set(0, -0.8, 0).applyQuaternion(car.root.quaternion);
  car.root.position.add(tmpOff);
  const braking = S > 9.4 && S < 14.4 ? 1 : 0.2;
  car.brakeMats.forEach((m) => (m.emissiveIntensity = 1.2 + 4.5 * braking));
  for (const w of car.wheels) w.rotation.z = -(S * 16) / 0.34;

  for (const rm of rockMeshes) {
    const p = poseAt(sim, rm.index, S);
    rm.mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    rm.mesh.quaternion.set(p.q[0], p.q[1], p.q[2], p.q[3]);
  }
  updateSmallRocks(S);
  updateBirds(t);
  updateFigure(t);

  // Effects share the story clock, so slow motion slows them too.
  const pxPerM = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  for (const f of FX_LIST) {
    f.mat.uniforms.uS.value = S;
    f.mat.uniforms.uPx.value = pxPerM;
  }

  // Camera.
  const { s, u } = shotAt(t);
  const cam = s.f(t, S, u);
  keepAboveGround(cam.pos);
  camera.fov = cam.fov;
  camera.aspect = W / H;
  camera.position.copy(cam.pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(cam.look);
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);

  // Grade: impact flash, fades.
  const flash = S > 13.2 ? 0.7 * Math.exp(-(S - 13.2) * 9) : 0;
  const fadeIn = smooth01(t, 0, 0.8);
  const fadeOut = 1 - smooth01(t, 28.9, 30.0);
  grade.uniforms.uFlash.value = flash;
  grade.uniforms.uFade.value = fadeIn * fadeOut;
  grade.uniforms.uFrame.value = Math.round(t * FPS);
  bloom.strength = 0.36 + 0.5 * flash;

  composer.render();
}

window.renderFrame = (frame) => {
  renderAt(frame / FPS);
  return canvas.toDataURL('image/png');
};
window.renderTime = (t) => {
  renderAt(t);
  return canvas.toDataURL('image/png');
};
// Debug hook: render an arbitrary camera at video time t (not used for the film).
window.renderDebug = (t, px, py, pz, lx, ly, lz, fov) => {
  setupSun(t);
  const S = storyTime(t);
  const cp = poseAt(sim, BODY.car, S);
  car.root.position.set(cp.pos[0], cp.pos[1], cp.pos[2]);
  car.root.quaternion.set(cp.q[0], cp.q[1], cp.q[2], cp.q[3]);
  tmpOff.set(0, -0.8, 0).applyQuaternion(car.root.quaternion);
  car.root.position.add(tmpOff);
  updateSmallRocks(S);
  for (const rm of rockMeshes) {
    const p = poseAt(sim, rm.index, S);
    rm.mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    rm.mesh.quaternion.set(p.q[0], p.q[1], p.q[2], p.q[3]);
  }
  camera.fov = fov;
  camera.aspect = W / H;
  camera.position.set(px, py, pz);
  camera.lookAt(lx, ly, lz);
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  composer.render();
  return canvas.toDataURL('image/png');
};
window.cameraClearance = (t) => {
  const S = storyTime(t);
  const { s, u } = shotAt(t);
  const p = s.f(t, S, u).pos;
  return p.y - heightAt(p.x, p.z);
};
window.__info = { FRAMES, FPS, fx: fx.counts, events: sim.events.length };

// Playback in the browser: opened without render parameters, the film plays in real time,
// ends on black, and a click on the picture plays it again. The renderer passes w and h,
// so it never runs this loop.
let playing = false;
let playStart = 0;
function playFrame(now) {
  const t = (now - playStart) / 1000;
  if (t >= DURATION) {
    renderAt(DURATION - 0.001);
    playing = false;
    return;
  }
  renderAt(t);
  requestAnimationFrame(playFrame);
}
function play() {
  if (playing) return;
  playing = true;
  playStart = performance.now();
  requestAnimationFrame(playFrame);
}
canvas.addEventListener('click', play);
if (!params.has('w') && !params.has('h')) play();

window.__ready = true;
