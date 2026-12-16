// « Le sapin » — cinématique 3D de 30 secondes, entièrement procédurale.
// Tout (géométrie, lumière, animation) est une fonction déterministe du temps t.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 1920, H = 1080, FPS = 30, DURATION = 30;
const T_BRAKE = 14, T_IMPACT = 17.5, T_HAZARD = 18.6, T_CABIN = 24.2;

// ---------------------------------------------------------------- utilitaires
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261216);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const sstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
function hash2(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}
function fbm(x, y) {
  let a = 0.5, s = 0;
  for (let k = 0; k < 4; k++) { s += a * vnoise(x, y); x *= 2.03; y *= 2.03; a *= 0.5; }
  return s;
}
// Spline de Hermite sur clés [t, v] non uniformes.
function spline(keys) {
  const n = keys.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = keys[Math.max(i - 1, 0)], b = keys[Math.min(i + 1, n - 1)];
    m[i] = (b[1] - a[1]) / (b[0] - a[0]);
  }
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (keys[i + 1][0] < t) i++;
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1], h = t1 - t0, u = (t - t0) / h;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m[i + 1];
  };
}

// ---------------------------------------------------------------- le terrain
// La route serpente le long de z ; (s, o) = abscisse le long de la route, écart latéral.
const roadX = (z) => 35 * (Math.cos(z / 140) - 1) + 12 * (Math.cos(z / 53) - 1);
const roadDX = (z) => -35 / 140 * Math.sin(z / 140) - 12 / 53 * Math.sin(z / 53);
const roadY = (z) => 2.5 * Math.sin(z / 110);
function heightFn(x, z) {
  const d = Math.abs(x - roadX(z));
  const b = sstep(7, 45, d);
  let h = roadY(z);
  h += b * (fbm(x / 70 + 3.1, z / 70 + 7.7) - 0.45) * 22;
  h += Math.pow(Math.max(d - 30, 0) / 220, 2) * 95 * (0.6 + 0.8 * fbm(x / 160 + 11, z / 160 + 5));
  h += 0.32 * Math.exp(-Math.pow((d - 5.6) / 1.3, 2));                 // congère de bord de route
  h += sstep(6, 12, d) * (fbm(x / 7, z / 7) - 0.5) * 0.5;
  return h;
}
const TS = 900, TN = 300, TCELL = TS / TN, TX0 = -TS / 2, TZ0 = -TS / 2 - 100;
const hgrid = new Float32Array((TN + 1) * (TN + 1));
for (let j = 0; j <= TN; j++) for (let i = 0; i <= TN; i++) hgrid[j * (TN + 1) + i] = heightFn(TX0 + i * TCELL, TZ0 + j * TCELL);
const hg = (i, j) => hgrid[j * (TN + 1) + i];
function ground(x, z) {   // hauteur exacte du maillage (mêmes triangles que le rendu)
  const fx = clamp((x - TX0) / TCELL, 0, TN - 1e-4), fz = clamp((z - TZ0) / TCELL, 0, TN - 1e-4);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const h00 = hg(i, j), h10 = hg(i + 1, j), h01 = hg(i, j + 1), h11 = hg(i + 1, j + 1);
  return u + v < 1 ? h00 + u * (h10 - h00) + v * (h01 - h00) : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
}
const P = (s, o, h = 0) => { const x = roadX(s) + o; return new THREE.Vector3(x, ground(x, s) + h, s); };

// ---------------------------------------------------------------- rendu
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color(0x2a3a63);
scene.fog = new THREE.FogExp2(FOG, 0.0048);
scene.background = FOG;
const camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 6000);

// ciel : dégradé d'heure bleue, dernière lueur à l'ouest, étoiles, lune
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { horizon: { value: FOG }, top: { value: new THREE.Color(0x060b22) }, glow: { value: new THREE.Color(0xb9566a) } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 horizon, top, glow;
      void main(){ vec3 n = normalize(d); float h = max(n.y, 0.);
        vec3 c = mix(horizon, top, pow(h, 0.45));
        float w = pow(max(dot(normalize(n.xz), normalize(vec2(-0.35, -1.))), 0.), 4.);
        c += glow * w * exp(-h * 7.) * 0.45;
        gl_FragColor = vec4(c, 1.); }`,
  }));
scene.add(sky);
{
  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, y = 0.12 + rnd() * 0.88, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 2800, y * 2800, Math.sin(a) * r * 2800], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fb4e8, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
}
const MOON_DIR = new THREE.Vector3(0.22, 0.33, -1).normalize();
const moon = new THREE.Mesh(new THREE.CircleGeometry(38, 32), new THREE.MeshBasicMaterial({ color: 0xf2f4ff, fog: false }));
moon.material.color.multiplyScalar(1.6);
moon.position.copy(MOON_DIR).multiplyScalar(2700); moon.lookAt(0, 0, 0); scene.add(moon);

scene.add(new THREE.HemisphereLight(0x5a74c0, 0x1a2238, 0.95));
const moonLight = new THREE.DirectionalLight(0x9db4ff, 0.75);
moonLight.position.copy(MOON_DIR).multiplyScalar(100); scene.add(moonLight);

// terrain enneigé, facettes franches
{
  const pos = new Float32Array(TN * TN * 18); let k = 0;
  const put = (i, j) => { pos[k++] = TX0 + i * TCELL; pos[k++] = hg(i, j); pos[k++] = TZ0 + j * TCELL; };
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
    put(i, j); put(i, j + 1); put(i + 1, j);
    put(i + 1, j); put(i, j + 1); put(i + 1, j + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xdfe7f6, roughness: 0.95, flatShading: true }));
  m.receiveShadow = true; scene.add(m);
}
// route
{
  const pos = [], idx = []; let n = 0;
  for (let z = -540; z <= 340; z += 2) {
    const x = roadX(z), y = roadY(z) + 0.05;
    pos.push(x - 3.5, y, z, x + 3.5, y, z);
    if (n > 0) { const a = (n - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    n++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x2c3344, roughness: 0.7 }));
  m.receiveShadow = true; scene.add(m);
}
// balises de bord de route
{
  const zs = []; for (let z = -520; z <= 320; z += 20) zs.push(z);
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.0, 0.09), new THREE.MeshStandardMaterial({ color: 0x11141c }), zs.length * 2);
  const refl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.14, 0.1), new THREE.MeshBasicMaterial({ color: 0xff7a22 }), zs.length * 2);
  const M = new THREE.Matrix4(); let i = 0;
  for (const z of zs) for (const side of [-1, 1]) {
    const p = P(z, side * 4.3);
    M.makeTranslation(p.x, p.y + 0.5, p.z); post.setMatrixAt(i, M);
    M.makeTranslation(p.x, p.y + 0.85, p.z); refl.setMatrixAt(i, M); i++;
  }
  scene.add(post, refl);
}

// ---------------------------------------------------------------- les sapins
const TIERS = [[1.7, 2.4, 1.0], [1.35, 2.2, 2.3], [1.0, 2.0, 3.5], [0.6, 1.8, 4.6]];
function colorize(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function treeGreen() {
  const parts = [colorize(new THREE.CylinderGeometry(0.13, 0.19, 1.3, 6).translate(0, 0.65, 0), 0x2a1d16)];
  for (const [r, h, y] of TIERS) parts.push(colorize(new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0), 0x12382c));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}
function snowCap([r, h, y]) { return colorize(new THREE.ConeGeometry(r * 0.8, h * 0.8, 7).translate(0, y + h * 0.6 + 0.1, 0).toNonIndexed(), 0xe9f0fb); }
const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
const HERO = { s: -3.85, o: -10.9, k: 1.9 };
{
  const geo = mergeGeometries([treeGreen(), ...TIERS.map(snowCap)]);
  const list = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let n = 0; n < 26000; n++) {
    const x = (rnd() - 0.5) * 760, z = -520 + rnd() * 840, o = x - roadX(z), d = Math.abs(o);
    const sc = 0.7 + rnd() * rnd() * 1.4, tilt = rnd(), rot = rnd(), keep = rnd();
    if (d < 7.5) continue;
    if (z > -34 && z < 14 && o > -15 && o < -4) continue;              // la trajectoire de la sortie de route
    if (z > -40 && z < -6 && o > 3 && o < 16) continue;                // la caméra finale
    if (z > -6 && z < 6 && o > 3 && o < 14) continue;                  // le passage du cerf
    const y = ground(x, z);
    if (y - roadY(z) > 70) continue;
    const dens = fbm(x / 85 + 40, z / 85 + 9);
    if (dens < 0.36 + keep * 0.12 && d > 16) continue;
    e.set((tilt - 0.5) * 0.08, rot * 6.28, 0); q.setFromEuler(e);
    M.compose(new THREE.Vector3(x, y - 0.15, z), q, new THREE.Vector3(sc, sc * (0.9 + keep * 0.3), sc));
    list.push(M.clone());
  }
  const inst = new THREE.InstancedMesh(geo, treeMat, list.length);
  list.forEach((m, i) => inst.setMatrixAt(i, m));
  inst.castShadow = true; inst.receiveShadow = true; inst.frustumCulled = false; scene.add(inst);
}
// le grand sapin : celui qui arrête la voiture
const hero = new THREE.Group();
const heroPos = P(HERO.s, HERO.o, -0.2);
hero.position.copy(heroPos); hero.scale.setScalar(HERO.k);
const heroGreen = new THREE.Mesh(treeGreen(), treeMat); heroGreen.castShadow = true; hero.add(heroGreen);
const heroCaps = TIERS.map((t) => { const m = new THREE.Mesh(snowCap(t), treeMat); m.castShadow = true; hero.add(m); return m; });
scene.add(hero);

// la neige qui tombe du sapin au moment du choc
const CHUNKS = 320;
const chunkMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshStandardMaterial({ color: 0xeef3fc, flatShading: true, roughness: 0.9 }), CHUNKS);
chunkMesh.frustumCulled = false; chunkMesh.castShadow = true; scene.add(chunkMesh);
const chunks = [];
for (let i = 0; i < CHUNKS; i++) {
  const ti = Math.floor(rnd() * 4), [r, h, y] = TIERS[ti], a = rnd() * 6.283, f = 0.25 + rnd() * 0.75;
  const rr = r * 0.8 * f * HERO.k, yy = (y + h * 0.6 + 0.1 - h * 0.4 + h * 0.8 * (1 - f)) * HERO.k;
  const p0 = new THREE.Vector3(heroPos.x + Math.cos(a) * rr, heroPos.y + yy, heroPos.z + Math.sin(a) * rr);
  chunks.push({ p0, delay: 0.05 + ti * 0.22 + rnd() * 0.55, vx: Math.cos(a) * (0.3 + rnd() * 1.4), vz: Math.sin(a) * (0.3 + rnd() * 1.4), sc: 0.6 + rnd() * 1.6, spin: rnd() * 6 });
}
// nuage de poudreuse
const puffs = [], puffGeo = new THREE.IcosahedronGeometry(1, 3);
for (let i = 0; i < 26; i++) {
  const m = new THREE.Mesh(puffGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { opacity: { value: 0 } },
    vertexShader: 'varying float k; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); k = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float opacity; varying float k; void main(){ gl_FragColor = vec4(0.62, 0.68, 0.84, opacity * k * k * k); }',
  }));
  const a = rnd() * 6.283;
  puffs.push({ m, a, r: 0.5 + rnd() * 2.8, y: 0.3 + rnd() * 6, delay: rnd() * 1.3, sz: 0.7 + rnd() * 1.2 });
  scene.add(m);
}

// ---------------------------------------------------------------- la voiture
const car = new THREE.Group(); car.rotation.order = 'YXZ'; scene.add(car);
const bodyMat = new THREE.MeshStandardMaterial({ color: 0xc22a1c, roughness: 0.45, metalness: 0.2, flatShading: true, emissive: 0x3a0a06 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.7 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.15, metalness: 0.4, emissive: 0xffb46a, emissiveIntensity: 0 });
const lampL = new THREE.MeshBasicMaterial({ color: 0xffffff }), lampR = new THREE.MeshBasicMaterial({ color: 0xffffff });
const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2010 });
const blinkMat = new THREE.MeshBasicMaterial({ color: 0x331500 });
const carBody = new THREE.Group(); car.add(carBody);
function box(w, h, l, x, y, z, mat, parent = carBody) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
box(1.66, 0.52, 3.9, 0, 0.58, 0, bodyMat);                       // caisse
box(1.52, 0.56, 1.9, 0, 1.12, -0.35, bodyMat);                   // habitacle
box(1.56, 0.05, 1.96, 0, 1.42, -0.35, bodyMat);                  // toit
box(1.36, 0.4, 0.03, 0, 1.12, 0.61, glassMat);                   // pare-brise
box(1.36, 0.4, 0.03, 0, 1.12, -1.31, glassMat);                  // lunette
box(0.03, 0.38, 1.6, 0.765, 1.12, -0.35, glassMat);
box(0.03, 0.38, 1.6, -0.765, 1.12, -0.35, glassMat);
box(1.72, 0.16, 0.14, 0, 0.4, 1.93, darkMat);                    // pare-chocs
box(1.72, 0.16, 0.14, 0, 0.4, -1.93, darkMat);
box(0.9, 0.12, 0.03, 0, 0.66, 1.96, darkMat);                    // calandre
box(0.3, 0.17, 0.04, 0.6, 0.68, 1.96, lampL);
box(0.3, 0.17, 0.04, -0.6, 0.68, 1.96, lampR);
box(0.34, 0.14, 0.04, 0.6, 0.7, -1.96, tailMat);
box(0.34, 0.14, 0.04, -0.6, 0.7, -1.96, tailMat);
for (const [x, z] of [[0.8, 1.9], [-0.8, 1.9], [0.8, -1.9], [-0.8, -1.9]]) box(0.1, 0.1, 0.12, x, 0.68, z, blinkMat);
// galerie et sapin de Noël couché sur le toit
box(0.04, 0.04, 1.5, 0.6, 1.48, -0.35, darkMat); box(0.04, 0.04, 1.5, -0.6, 1.48, -0.35, darkMat);
const xmas = new THREE.Mesh(treeGreen(), treeMat); xmas.castShadow = true;
xmas.scale.set(0.2, 0.36, 0.2); xmas.rotation.x = -Math.PI / 2; xmas.position.set(0, 1.7, 0.75); carBody.add(xmas);
// neige tombée sur la voiture
const pileMat = new THREE.MeshStandardMaterial({ color: 0xeef3fc, flatShading: true, roughness: 0.9 });
const piles = [[0, 0.84, 1.2, 0.8, 0.22, 0.7], [0.1, 1.5, -0.6, 0.7, 0.2, 0.8], [-0.3, 0.86, 0.5, 0.5, 0.16, 0.4]].map(([x, y, z, sx, sy, sz]) => {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), pileMat); m.position.set(x, y, z); m.userData.s = [sx, sy, sz]; m.scale.setScalar(0.0001); carBody.add(m); return m;
});
// roues
const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12).rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 6).rotateZ(Math.PI / 2);
const hubMat = new THREE.MeshStandardMaterial({ color: 0x9aa3b4, roughness: 0.5, flatShading: true });
const WHEELS = [[0.78, 1.25], [-0.78, 1.25], [0.78, -1.25], [-0.78, -1.25]];
const wheels = WHEELS.map(([x, z]) => {
  const steer = new THREE.Group(); steer.position.set(x, 0.32, z); car.add(steer);
  const w = new THREE.Group(); steer.add(w);
  const t = new THREE.Mesh(wheelGeo, darkMat); t.castShadow = true; w.add(t, new THREE.Mesh(hubGeo, hubMat));
  return { steer, w, front: z > 0 };
});
// phares
const spot = new THREE.SpotLight(0xffd9a6, 650, 85, 0.5, 0.7, 2);
spot.position.set(0, 0.72, 1.95); spot.target.position.set(0, 0.1, 30);
spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0015; spot.shadow.camera.near = 0.5; spot.shadow.camera.far = 85;
car.add(spot, spot.target);
function beam(x) {
  const L = 20, g = new THREE.ConeGeometry(4.2, L, 24, 8, true).translate(0, -L / 2, 0).rotateX(-Math.PI / 2);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = Math.pow(1 - p.getZ(i) / L, 2.2); c.set([k, k * 0.86, k * 0.62], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  m.position.set(x, 0.68, 1.98); m.rotation.x = 0.02; car.add(m); return m;
}
const beamL = beam(0.6), beamR = beam(-0.6);
const brakeLight = new THREE.PointLight(0xff2a10, 0, 14, 2); brakeLight.position.set(0, 0.5, -3.3); car.add(brakeLight);
const hazardLight = new THREE.PointLight(0xff8a1c, 0, 16, 2); hazardLight.position.set(0, 1.0, 0); car.add(hazardLight);
const cabinLight = new THREE.PointLight(0xffb878, 0, 7, 2); cabinLight.position.set(0, 1.25, -0.3); car.add(cabinLight);

// trajectoire : régulière jusqu'au freinage, puis coup de volant, glissade, sapin
const V = 18;
const sKey = spline([[12, -76], [13, -58], [14, -40], [15, -25], [16, -14.5], [16.8, -8.8], [T_IMPACT, -4.6], [17.75, -5.0], [18.4, -4.9], [30, -4.9]]);
const oKey = spline([[13, -1.7], [14, -1.7], [14.7, -2.0], [15.4, -2.9], [16, -4.0], [16.8, -6.3], [T_IMPACT, -8.6], [17.75, -8.35], [18.4, -8.45], [30, -8.45]]);
const yKey = spline([[13, 0], [14, 0], [14.6, 0.28], [15.3, 0.12], [16, 0.45], [16.8, 0.9], [T_IMPACT, 1.25], [17.75, 1.14], [18.4, 1.18], [30, 1.18]]);
function carPose(t) {
  const s = t < T_BRAKE ? -40 - V * (T_BRAKE - t) : sKey(t);
  const o = t < T_BRAKE ? -1.7 + 0.12 * Math.sin(t * 0.7) * sstep(14, 12, t) : oKey(t);
  const rel = yKey(t);
  const yaw = Math.atan(roadDX(s)) * sstep(T_IMPACT, T_BRAKE, t) + Math.atan(roadDX(-10)) * 0 - rel;
  const x = roadX(s) + o, z = s;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const yF = ground(x + fx * 1.25, z + fz * 1.25), yB = ground(x - fx * 1.25, z - fz * 1.25);
  const yL = ground(x + fz * 0.78, z - fx * 0.78), yR = ground(x - fz * 0.78, z + fx * 0.78);
  const ti = t - T_IMPACT;
  let pitch = Math.atan2(yB - yF, 2.5), roll = Math.atan2(yL - yR, 1.56);
  pitch += 0.035 * sstep(14.05, 14.4, t) * sstep(T_IMPACT + 0.3, T_IMPACT, t);
  roll += (yKey(t + 0.05) - yKey(t - 0.05)) * 0.9 * 0.12;
  if (ti > 0) { pitch += 0.09 * Math.exp(-4.5 * ti) * Math.cos(17 * ti); roll += 0.03 * Math.exp(-3 * ti) * Math.sin(13 * ti); }
  return { s, o, x, y: (yF + yB + yL + yR) / 4, z, yaw, pitch, roll, fx, fz };
}
const wheelWorld = (p, [lx, lz]) => [p.x + lx * Math.cos(p.yaw) + lz * Math.sin(p.yaw), p.z - lx * Math.sin(p.yaw) + lz * Math.cos(p.yaw)];
// traces de freinage, révélées au fil de la glissade
const TR0 = 14.2, TRN = 110;
const tracks = WHEELS.map((wl) => {
  const pos = [], idx = [];
  for (let i = 0; i <= TRN; i++) {
    const t = lerp(TR0, T_IMPACT, i / TRN), a = wheelWorld(carPose(t), wl), b = wheelWorld(carPose(t + 0.03), wl);
    let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    for (const sgn of [-1, 1]) { const x = a[0] - dz * 0.13 * sgn, z = a[1] + dx * 0.13 * sgn; pos.push(x, Math.max(ground(x, z), roadY(z) + 0.05) + 0.035, z); }
    if (i > 0) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1a2233, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  m.frustumCulled = false; scene.add(m); return m;
});

// ---------------------------------------------------------------- le cerf
const deer = new THREE.Group(); scene.add(deer);
const furMat = new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.9, flatShading: true });
const paleMat = new THREE.MeshStandardMaterial({ color: 0xd9cdb4, roughness: 0.9, flatShading: true });
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
const dbox = (w, h, l, x, y, z, mat, parent) => box(w, h, l, x, y, z, mat, parent);
dbox(0.42, 0.5, 1.2, 0, 1.08, 0, furMat, deer);
dbox(0.36, 0.2, 0.9, 0, 0.84, 0, paleMat, deer);
dbox(0.1, 0.14, 0.08, 0, 1.25, -0.63, paleMat, deer);
const legs = [[0.14, 0.45], [-0.14, 0.45], [0.14, -0.45], [-0.14, -0.45]].map(([x, z]) => {
  const g = new THREE.Group(); g.position.set(x, 0.88, z); deer.add(g);
  dbox(0.1, 0.5, 0.12, 0, -0.22, 0, furMat, g); dbox(0.07, 0.46, 0.07, 0, -0.65, 0, furMat, g); return g;
});
const neck = new THREE.Group(); neck.rotation.order = 'YXZ'; neck.position.set(0, 1.2, 0.5); deer.add(neck);
dbox(0.2, 0.7, 0.24, 0, 0.3, 0, furMat, neck);
const head = new THREE.Group(); head.position.set(0, 0.68, 0); neck.add(head);
dbox(0.2, 0.2, 0.3, 0, 0, 0.06, furMat, head); dbox(0.13, 0.13, 0.2, 0, -0.04, 0.3, furMat, head); dbox(0.1, 0.06, 0.04, 0, -0.03, 0.41, darkMat, head);
for (const sx of [-1, 1]) {
  const ear = dbox(0.16, 0.08, 0.03, sx * 0.17, 0.1, -0.06, furMat, head); ear.rotation.z = sx * 0.5;
  const e = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), eyeMat); e.position.set(sx * 0.103, 0.03, 0.12); head.add(e);
  const a = new THREE.Group(); a.position.set(sx * 0.07, 0.1, -0.02); a.rotation.z = -sx * 0.35; head.add(a);
  dbox(0.03, 0.5, 0.03, 0, 0.25, 0, paleMat, a);
  const b1 = dbox(0.025, 0.25, 0.025, 0, 0.3, 0.09, paleMat, a); b1.rotation.x = 0.8;
  const b2 = dbox(0.025, 0.2, 0.025, 0, 0.45, 0.07, paleMat, a); b2.rotation.x = 0.7;
  const b3 = dbox(0.025, 0.2, 0.025, sx * 0.06, 0.52, 0, paleMat, a); b3.rotation.z = -sx * 0.7;
}
const DEER_S = 0.4;
function updateDeer(t) {
  const cross = sstep(11.1, 13.4, t), ti = t - T_IMPACT;
  let s = DEER_S, o = lerp(8.5, -1.2, cross), yaw = -Math.PI / 2, walk = (8.5 - o) * 3.2, hop = 0;
  if (ti > 0) { const k = sstep(0, 0.35, ti); o += 0.7 * k; s += 0.5 * k; hop = 0.28 * Math.sin(Math.PI * clamp(ti / 0.35, 0, 1)); walk += k * 4; }
  // plus tard, il s'approche
  const ap = sstep(23.2, 27.2, t), turn = sstep(23.0, 24.4, t);
  const cp = carPose(30), x0 = roadX(s) + o, dx = cp.x - x0, dz = cp.z - s, dl = Math.hypot(dx, dz);
  const yawTo = Math.atan2(dx, dz) - (Math.atan2(dx, dz) > 0 ? Math.PI * 2 : 0);
  yaw = lerp(yaw, yawTo, turn);
  const x = x0 + dx / dl * 3.2 * ap, z = s + dz / dl * 3.2 * ap; walk += ap * 3.2 * 3.2;
  deer.position.set(x, ground(x, z) + hop + 0.02, z); deer.rotation.y = yaw;
  const moving = Math.max(sstep(11.1, 11.3, t) * sstep(13.4, 13.1, t), sstep(23.2, 23.5, t) * sstep(27.2, 26.8, t), hop > 0 ? 1 : 0);
  legs.forEach((l, i) => { l.rotation.x = Math.sin(walk + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.3 * moving; });
  const look = sstep(12.7, 13.3, t);
  neck.rotation.y = lerp(-1.3 * look, -0.62, sstep(T_IMPACT + 0.2, T_IMPACT + 1.2, t)) * (1 - turn);
  neck.rotation.x = 0.55 - 0.3 * look + 0.25 * sstep(26.6, 28.2, t) + 0.05 * Math.sin(walk * 2) * moving;
  head.rotation.x = -neck.rotation.x + 0.15;
  const glow = sstep(12.6, 13.4, t) * sstep(T_IMPACT + 0.6, T_IMPACT - 0.2, t);
  eyeMat.color.setRGB(3.2 * glow, 2.9 * glow, 2.2 * glow);
}

// ---------------------------------------------------------------- flocons
const FL = 9000, FBOX = new THREE.Vector3(56, 26, 56);
const flBase = new Float32Array(FL * 3), flPos = new Float32Array(FL * 3), flCol = new Float32Array(FL * 3), flSize = new Float32Array(FL);
for (let i = 0; i < FL; i++) { flBase.set([rnd() * FBOX.x, rnd() * FBOX.y, rnd() * FBOX.z], i * 3); flSize[i] = 0.6 + rnd() * 0.9; }
const flGeo = new THREE.BufferGeometry();
flGeo.setAttribute('position', new THREE.BufferAttribute(flPos, 3));
flGeo.setAttribute('color', new THREE.BufferAttribute(flCol, 3));
flGeo.setAttribute('size', new THREE.BufferAttribute(flSize, 1));
const flakes = new THREE.Points(flGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `attribute float size; attribute vec3 color; varying vec3 c; varying float a;
    void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); c = color; a = smoothstep(30., 18., -mv.z) * smoothstep(0.3, 1.5, -mv.z);
      gl_PointSize = min(size * 62. / -mv.z, 9.); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 c; varying float a; void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard;
      gl_FragColor = vec4(c, a * smoothstep(.5, .15, d)); }`,
}));
flakes.frustumCulled = false; scene.add(flakes);
const lampW = new THREE.Vector3(), lampDir = new THREE.Vector3();
function updateFlakes(t, lampOn) {
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  for (let i = 0; i < FL; i++) {
    const k = i * 3, w = flSize[i];
    let x = flBase[k] + t * (0.5 + 0.2 * w) + 0.3 * Math.sin(t * 0.9 + i), y = flBase[k + 1] - t * (0.9 + 0.5 * w), z = flBase[k + 2] + t * 0.25 + 0.3 * Math.cos(t * 0.7 + i * 1.3);
    x = ((x - cx) % FBOX.x + FBOX.x) % FBOX.x - FBOX.x / 2 + cx;
    y = ((y - cy) % FBOX.y + FBOX.y) % FBOX.y - FBOX.y / 2 + cy;
    z = ((z - cz) % FBOX.z + FBOX.z) % FBOX.z - FBOX.z / 2 + cz;
    flPos[k] = x; flPos[k + 1] = y; flPos[k + 2] = z;
    // les flocons s'allument en traversant le faisceau des phares
    const dx = x - lampW.x, dy = y - lampW.y, dz = z - lampW.z, d = Math.hypot(dx, dy, dz) + 1e-3;
    const cs = (dx * lampDir.x + dy * lampDir.y + dz * lampDir.z) / d;
    const lit = lampOn * sstep(0.9, 0.975, cs) * sstep(34, 4, d);
    flCol[k] = 0.42 + lit * 2.2; flCol[k + 1] = 0.5 + lit * 1.9; flCol[k + 2] = 0.68 + lit * 1.3;
  }
  flGeo.attributes.position.needsUpdate = true; flGeo.attributes.color.needsUpdate = true;
}

// ---------------------------------------------------------------- post-traitement
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.45, 0.7, 0.92));
composer.addPass(new OutputPass());
const finish = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, fade: { value: 1 }, seed: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float fade, seed; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; vec2 q = vUv - .5;
      c *= 1. - dot(q, q) * 0.9;                                  // vignette
      c += (h(vUv * vec2(1920., 1080.)) - .5) * 0.022;            // grain
      c *= fade;
      c *= step(abs(q.y), 0.5 * (1920. / 2.39) / 1080.);          // format 2.39:1
      gl_FragColor = vec4(c, 1.); }`,
});
composer.addPass(finish);

// ---------------------------------------------------------------- mise en scène
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3();
function setCamera(t, p) {
  const carP = new THREE.Vector3(p.x, p.y + 0.8, p.z);
  let pos, look, fov = 35;
  if (t < 6) {                       // 1. la vallée, vue d'en haut
    const k = sstep(0, 6, t);
    pos = carP.clone().add(new THREE.Vector3(lerp(52, 20, k), lerp(64, 22, k), lerp(105, 52, k)));
    look = carP.clone().add(new THREE.Vector3(0, lerp(14, 0, k), lerp(-30, 4, k))); fov = 38;
  } else if (t < 11) {               // 2. au ras de la route, à côté d'elle
    const k = t - 6;
    pos = P(p.s + 10 - 1.3 * k, 2.9 + 0.12 * k, 0.75 + 0.1 * k); look = carP.clone().add(new THREE.Vector3(0, -0.05, 0)); fov = 34;
  } else if (t < 14) {               // 3. le cerf entre dans la lumière
    const k = (t - 11) / 3;
    pos = P(8.6 - 0.9 * k, 1.5, 1.2); look = P(-30, -0.9, 1.25); fov = 31;
  } else if (t < 16.5) {             // 4. derrière la voiture : feux stop, coup de volant
    pos = P(p.s - 7.2, -1.0 + (p.o + 1.7) * 0.25, 2.0); look = P(p.s + 12, p.o * 0.55 - 0.4, 0.9); fov = 42;
  } else if (t < 21) {               // 5. le sapin
    const ti = t - T_IMPACT, k = sstep(16.5, 18.2, t);
    pos = P(6.6, -6.4, 1.25);
    look = carP.clone().lerp(P(HERO.s, HERO.o + 1.2, 2.6), k * 0.75); look.y += sstep(0, 2.5, ti) * 0.8; fov = lerp(40, 37, sstep(16.5, 21, t));
    if (ti > 0) { const a = 0.16 * Math.exp(-5 * ti); pos.x += a * Math.sin(ti * 47); pos.y += a * Math.cos(ti * 61); look.y += a * 2 * Math.sin(ti * 53); }
  } else {                           // 6. le silence
    const k = sstep(21, 30, t);
    pos = P(lerp(-15, -22, k), lerp(4.6, 7.5, k), lerp(1.3, 5.5, k)); look = P(-2.6, -4.6, lerp(1.3, 1.9, k)); fov = 34;
  }
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.copy(pos); camera.lookAt(look);
}

function update(t) {
  const p = carPose(t), ti = t - T_IMPACT;
  car.position.set(p.x, p.y, p.z); car.rotation.set(p.pitch, p.yaw, p.roll);
  carBody.position.y = 0.012 * Math.sin(t * 31) * sstep(T_IMPACT, T_IMPACT - 0.5, t);
  const spinT = Math.min(t, 14.25), spin = (-40 - V * (T_BRAKE - spinT)) / 0.32;
  const steer = -(yKey(t + 0.25) - yKey(t)) * 2.2 * sstep(T_IMPACT + 0.5, T_IMPACT, t) - 0.3 * sstep(T_IMPACT, T_IMPACT + 0.5, t);
  wheels.forEach((w) => { w.w.rotation.x = spin; if (w.front) w.steer.rotation.y = clamp(steer, -0.6, 0.6); });
  // sapin de Noël sur le toit : il glisse vers l'avant au choc
  const sl = sstep(0, 0.25, ti);
  xmas.position.set(0.12 * sl, 1.7, 0.75 + 0.75 * sl); xmas.rotation.set(-Math.PI / 2 + 0.1 * sl, 0, 0.22 * sl);
  // lumières
  const flick = ti < 0 ? 1 : (ti > 1.6 ? 0 : (Math.sin(ti * 40) * Math.sin(ti * 13.7) > -0.1 - ti * 0.5 ? 0 : 1));
  lampL.color.setScalar(0.03 + 3 * flick); lampR.color.setScalar(3);
  beamL.visible = flick > 0; spot.intensity = 650 * (0.55 + 0.45 * flick);
  const brake = sstep(14.05, 14.2, t) * sstep(22.5, 21.5, t);
  tailMat.color.setRGB(0.9 + 1.0 * brake, 0.06 + 0.06 * brake, 0.03 + 0.03 * brake); brakeLight.intensity = 1.5 + 6 * brake;
  const hz = t > T_HAZARD && ((t - T_HAZARD) * 1.5) % 1 < 0.5 ? 1 : 0;
  blinkMat.color.setRGB(0.2 + 3.2 * hz, 0.08 + 1.4 * hz, 0.02 * hz); hazardLight.intensity = 14 * hz;
  const cab = sstep(T_CABIN, T_CABIN + 0.25, t) * (t - T_CABIN < 0.12 ? 0.4 : 1);
  glassMat.emissiveIntensity = 1.6 * cab; cabinLight.intensity = 5 * cab;
  // grand sapin : secousse, puis sa neige tombe
  hero.rotation.z = ti > 0 ? 0.045 * Math.exp(-2.6 * ti) * Math.sin(21 * ti) : 0;
  hero.rotation.x = ti > 0 ? 0.03 * Math.exp(-2.2 * ti) * Math.sin(17 * ti + 1) : 0;
  heroCaps.forEach((c, i) => { const k = 1 - sstep(0.1 + i * 0.22, 0.6 + i * 0.22, ti); c.visible = k > 0.01; c.scale.set(k, 1, k); });
  chunks.forEach((c, i) => {
    const tt = ti - c.delay;
    if (tt <= 0) { M4.makeScale(0, 0, 0); chunkMesh.setMatrixAt(i, M4); return; }
    const x = c.p0.x + c.vx * Math.min(tt, 1.6), z = c.p0.z + c.vz * Math.min(tt, 1.6);
    let gy = ground(x, z) + 0.05;
    const lx = (x - p.x) * Math.cos(p.yaw) - (z - p.z) * Math.sin(p.yaw), lz = (x - p.x) * Math.sin(p.yaw) + (z - p.z) * Math.cos(p.yaw);
    if (Math.abs(lx) < 0.8 && Math.abs(lz) < 1.95) gy = p.y + (lz > -1.3 && lz < 0.6 ? 1.47 : 0.86);
    const y = Math.max(c.p0.y - 0.5 * 7.5 * tt * tt, gy), landed = y === gy;
    E.set(landed ? c.spin : c.spin + tt * 3, c.spin, 0); Q.setFromEuler(E);
    const sc = c.sc * sstep(0, 0.15, tt);
    M4.compose(V3.set(x, y, z), Q, S3.set(sc, landed ? sc * 0.55 : sc, sc)); chunkMesh.setMatrixAt(i, M4);
  });
  chunkMesh.instanceMatrix.needsUpdate = true;
  puffs.forEach((f) => {
    const tt = ti - f.delay; f.m.visible = tt > 0 && tt < 2.6; if (!f.m.visible) return;
    const g = 1 + tt * 0.35, fall = Math.min(tt * 3.5, f.y * 0.75);
    f.m.position.set(heroPos.x + Math.cos(f.a) * f.r * g, heroPos.y + f.y * HERO.k * 0.5 - fall + 0.6, heroPos.z + Math.sin(f.a) * f.r * g);
    f.m.scale.setScalar(f.sz * (0.5 + tt * 0.45)); f.m.material.uniforms.opacity.value = 0.2 * sstep(0, 0.3, tt) * sstep(2.6, 0.6, tt);
  });
  piles.forEach((m, i) => { const k = sstep(0.5 + i * 0.3, 2.4 + i * 0.3, ti); m.scale.set(m.userData.s[0] * k + 1e-4, m.userData.s[1] * k + 1e-4, m.userData.s[2] * k + 1e-4); });
  tracks.forEach((m) => m.geometry.setDrawRange(0, Math.floor(clamp((t - TR0) / (T_IMPACT - TR0), 0, 1) * TRN) * 6));
  updateDeer(t);
  setCamera(t, p);
  sky.position.copy(camera.position);
  car.updateMatrixWorld(true);
  lampW.set(0, 0.7, 1.95).applyMatrix4(car.matrixWorld); lampDir.set(0, -0.02, 1).transformDirection(car.matrixWorld);
  updateFlakes(t, 1);
  finish.uniforms.fade.value = sstep(0, 1.3, t) * sstep(29.7, 28.2, t);
  finish.uniforms.seed.value = (Math.round(t * FPS) % 97) * 1.37;
}

window.renderFrame = (n) => { update(n / FPS); composer.render(); };
window.capture = (n) => { window.renderFrame(n); return renderer.domElement.toDataURL('image/png'); };
window.ready = true;

// lecture en direct dans le navigateur (?t=12.5 pour figer un instant)
const q = new URLSearchParams(location.search);
if (!q.has('offline')) {
  if (q.has('t')) window.renderFrame(Math.round(parseFloat(q.get('t')) * FPS));
  else { const t0 = performance.now(); const loop = () => { window.renderFrame(Math.floor(((performance.now() - t0) / 1000 % DURATION) * FPS)); requestAnimationFrame(loop); }; loop(); }
}
