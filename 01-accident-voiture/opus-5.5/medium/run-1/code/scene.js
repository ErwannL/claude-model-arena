// « Biche » — cinématique 3D de 30 secondes, entièrement procédurale (three.js).
// Une route de campagne enneigée, la nuit. Une voiture, une biche, un écart.
//
// Le temps est piloté de façon déterministe : window.renderAt(t) dessine l'image à
// l'instant t (secondes). Sans ?capture dans l'URL, la page joue en temps réel.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 1920, H = 1080, DURATION = 30;
const CAPTURE = new URLSearchParams(location.search).has('capture');
const NOPOST = new URLSearchParams(location.search).has('nopost');

// ---------------------------------------------------------------- utilitaires
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(1947);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smoothstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => k * k * (3 - 2 * k);
const bump = (x, c, w) => Math.exp(-((x - c) * (x - c)) / (2 * w * w));

// bruit de valeur 2D + fbm
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
function fbm(x, z) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < 5; i++) { s += amp * (vnoise(x * f, z * f) - 0.5); f *= 2.03; amp *= 0.5; }
  return s;
}

// relief : route plate, fossé, talus de neige, puis collines au loin
function heightAt(x, z) {
  const az = Math.abs(z);
  let h = 0;
  h += -0.45 * bump(az, 6.2, 1.3);
  h += 0.75 * bump(az, 10.0, 1.7);
  h += smoothstep(4, 14, az) * fbm(x * 0.12, z * 0.12) * 0.35;
  const far = smoothstep(22, 90, az);
  h += far * ((fbm(x * 0.006 + 7, z * 0.006) + 0.35) * 40 + fbm(x * 0.03, z * 0.03) * 4);
  return h;
}

// ---------------------------------------------------------------- moteur de rendu
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color(0x0b1424);
scene.fog = new THREE.FogExp2(FOG, 0.0085);
scene.background = FOG;

const camera = new THREE.PerspectiveCamera(38, W / H, 0.05, 4000);

// ---------------------------------------------------------------- ciel, lune, étoiles
const MOON_DIR = new THREE.Vector3(-0.8, 0.25, -0.42).normalize();
{
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { moonDir: { value: MOON_DIR } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 moonDir;
      void main(){
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 horizon = vec3(0.045, 0.075, 0.13);
        vec3 zenith  = vec3(0.004, 0.007, 0.018);
        vec3 c = mix(horizon, zenith, pow(max(h,0.0), 0.45));
        float m = max(dot(normalize(vDir), moonDir), 0.0);
        c += vec3(0.10,0.12,0.18) * pow(m, 18.0) + vec3(0.03,0.04,0.06) * pow(m, 3.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.userData.followCamera = true;
  scene.add(sky);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(26, 32, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.96, 0.86).multiplyScalar(4), fog: false }));
  moon.position.copy(MOON_DIR).multiplyScalar(2600);
  moon.userData.followCamera = true;
  scene.add(moon);

  const n = 4000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rand(), v = rand() * 0.95 + 0.05;
    const th = u * Math.PI * 2, y = v, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(th) * r * 2800, y * 2800, Math.sin(th) * r * 2800], i * 3);
    const b = Math.pow(rand(), 6) * 2.2 + 0.15;
    col.set([b * 0.9, b * 0.95, b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
  stars.userData.followCamera = true;
  stars.renderOrder = -9;
  scene.add(stars);
}

// ---------------------------------------------------------------- reflets (environnement généré)
{
  const envScene = new THREE.Scene();
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { moonDir: { value: MOON_DIR } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 moonDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 sky = mix(vec3(0.05,0.08,0.16), vec3(0.01,0.015,0.04), smoothstep(0.0, 0.6, d.y));
        vec3 snow = vec3(0.16,0.19,0.27);
        vec3 c = d.y > 0.0 ? sky : mix(snow, snow * 0.6, smoothstep(0.0, -0.5, d.y));
        c += vec3(3.0, 2.9, 2.6) * smoothstep(0.995, 0.999, dot(d, moonDir));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 1.0;
}

// ---------------------------------------------------------------- lumières d'ambiance
const hemi = new THREE.HemisphereLight(0x5b72a8, 0x0a0e18, 0.55);
scene.add(hemi);
const moonLight = new THREE.DirectionalLight(0xa9bcff, 0.9);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
moonLight.shadow.camera.left = -45; moonLight.shadow.camera.right = 45;
moonLight.shadow.camera.top = 45; moonLight.shadow.camera.bottom = -45;
moonLight.shadow.camera.near = 1; moonLight.shadow.camera.far = 400;
moonLight.shadow.bias = -0.0005;
moonLight.shadow.normalBias = 0.04;
scene.add(moonLight, moonLight.target);

// ---------------------------------------------------------------- textures générées
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const softDot = canvasTexture(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const roadTex = canvasTexture(1024, 256, (g, w, h) => {
  const r = mulberry32(7);
  g.fillStyle = '#2b2d31'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) {
    const v = 30 + r() * 40; g.fillStyle = `rgb(${v},${v},${v + 3})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
  // traces de pneus plus sombres et neige tassée entre elles
  g.fillStyle = 'rgba(15,15,18,0.45)';
  [0.32, 0.42, 0.58, 0.68].forEach((p) => g.fillRect(0, p * h - 7, w, 14));
  g.fillStyle = 'rgba(210,220,235,0.16)';
  g.fillRect(0, 0.47 * h, w, 0.06 * h);
  // lignes de rive
  g.fillStyle = 'rgba(225,225,215,0.85)';
  g.fillRect(0, 0.07 * h, w, 6); g.fillRect(0, 0.93 * h - 6, w, 6);
  // ligne médiane pointillée
  for (let x = 0; x < w; x += 256) g.fillRect(x, h / 2 - 4, 150, 8);
  // neige soufflée sur les bords
  for (let i = 0; i < 900; i++) {
    const side = r() < 0.5 ? r() * 0.12 : 1 - r() * 0.12;
    g.fillStyle = `rgba(220,228,240,${0.2 + r() * 0.5})`;
    g.beginPath(); g.ellipse(r() * w, side * h, 6 + r() * 30, 2 + r() * 6, 0, 0, Math.PI * 2); g.fill();
  }
});
roadTex.wrapS = THREE.RepeatWrapping;

// ---------------------------------------------------------------- terrain enneigé
{
  const geo = new THREE.PlaneGeometry(2600, 1400, 520, 280);
  geo.rotateX(-Math.PI / 2);
  geo.translate(400, 0, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8e2f2, roughness: 0.92, metalness: 0 });
  const ground = new THREE.Mesh(geo, mat);
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(1600, 7.6), new THREE.MeshStandardMaterial({
    map: roadTex, roughness: 0.78, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(450, 0.015, 0);
  roadTex.repeat.set(1600 / 24, 1);
  road.receiveShadow = true;
  scene.add(road);

  // balises de bord de route, avec catadioptres
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.2, 6); poleGeo.translate(0, 0.6, 0);
  const refGeo = new THREE.BoxGeometry(0.12, 0.16, 0.12); refGeo.translate(0, 1.02, 0);
  const n = 60;
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.6 }), n);
  const refl = new THREE.InstancedMesh(refGeo, new THREE.MeshStandardMaterial({ color: 0x220400, emissive: 0xff4a10, emissiveIntensity: 1.6 }), n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const x = -100 + Math.floor(i / 2) * 50 + (i % 2) * 25;
    const z = i % 2 ? 4.7 : -4.7;
    m.makeTranslation(x, heightAt(x, z) - 0.1, z);
    poles.setMatrixAt(i, m); refl.setMatrixAt(i, m);
  }
  poles.castShadow = true;
  scene.add(poles, refl);
}

// ---------------------------------------------------------------- voiture
const CAR = { halfH: 0.72, halfW: 0.9, wheelR: 0.34 };
function buildCar() {
  const car = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xa3141b, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0f16, roughness: 0.05, metalness: 0.6, clearcoat: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.7 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.25, metalness: 1 });

  const extrude = (pts, depth, bevel = 0.04) => {
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
    g.translate(0, 0, -depth / 2);
    return g;
  };
  const body = new THREE.Mesh(extrude([
    [-2.12, -0.42], [2.06, -0.42], [2.16, -0.28], [2.16, -0.04], [2.02, 0.06], [1.0, 0.15],
    [-1.75, 0.17], [-2.1, 0.14], [-2.17, -0.08],
  ], 1.72), paint);
  const cabin = new THREE.Mesh(extrude([[0.98, 0.13], [0.28, 0.6], [-1.08, 0.62], [-1.78, 0.15]], 1.52, 0.03), glass);
  const roof = new THREE.Mesh(extrude([[0.34, 0.58], [0.24, 0.67], [-1.1, 0.69], [-1.24, 0.59]], 1.56, 0.03), paint);
  const pillarF = new THREE.Mesh(extrude([[0.98, 0.13], [1.08, 0.13], [0.36, 0.6], [0.26, 0.6]], 1.6, 0.02), paint);
  const pillarB = new THREE.Mesh(extrude([[-1.7, 0.15], [-1.84, 0.15], [-1.2, 0.6], [-1.08, 0.6]], 1.6, 0.02), paint);
  const pillarM = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 1.6), paint); pillarM.position.set(-0.4, 0.38, 0);
  for (const m of [body, cabin, roof, pillarF, pillarB, pillarM]) { m.castShadow = true; m.receiveShadow = true; car.add(m); }
  const upper = [cabin, roof, pillarF, pillarB, pillarM];  // rétroviseurs ajoutés plus bas

  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.78), dark); bumperF.position.set(2.17, -0.34, 0);
  const bumperR = bumperF.clone(); bumperR.position.x = -2.15;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.7), chrome); grille.position.set(2.19, -0.12, 0);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.84), dark); sill.position.set(-0.05, -0.4, 0);
  const mirrorsHolder = new THREE.Group(); car.add(mirrorsHolder);
  const mirrorGeo = new THREE.BoxGeometry(0.14, 0.1, 0.18);
  const mL = new THREE.Mesh(mirrorGeo, paint); mL.position.set(0.82, 0.24, -0.98);
  const mR = new THREE.Mesh(mirrorGeo, paint); mR.position.set(0.82, 0.24, 0.98);
  car.add(bumperF, bumperR, grille, sill); mirrorsHolder.add(mL, mR); upper.push(mirrorsHolder);

  // phares et feux
  const headMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d8, emissiveIntensity: 6 });
  const headMatL = headMat.clone();
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1208, emissiveIntensity: 3 });
  const headGeo = new THREE.BoxGeometry(0.06, 0.11, 0.34);
  const hL = new THREE.Mesh(headGeo, headMatL); hL.position.set(2.14, -0.08, -0.6);
  const hR = new THREE.Mesh(headGeo, headMat); hR.position.set(2.14, -0.08, 0.6);
  const tailGeo = new THREE.BoxGeometry(0.05, 0.1, 0.36);
  const tL = new THREE.Mesh(tailGeo, tailMat); tL.position.set(-2.17, 0.0, -0.62);
  const tR = new THREE.Mesh(tailGeo, tailMat); tR.position.set(-2.17, 0.0, 0.62);
  car.add(hL, hR, tL, tR);

  const mkSpot = (z) => {
    const s = new THREE.SpotLight(0xfff0d6, 900, 0, 0.42, 0.55, 2);
    s.position.set(2.2, -0.08, z);
    s.target.position.set(30, -1.6, z * 2);
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.camera.near = 0.3; s.shadow.camera.far = 140;
    s.shadow.bias = -0.0008;
    car.add(s, s.target);
    return s;
  };
  const spotL = mkSpot(-0.6), spotR = mkSpot(0.6);
  const tailLight = new THREE.PointLight(0xff2010, 6, 12, 2);
  tailLight.position.set(-2.5, 0.0, 0);
  car.add(tailLight);

  // roues
  const tire = new THREE.CylinderGeometry(CAR.wheelR, CAR.wheelR, 0.24, 24); tire.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.2, 0.2, 0.25, 10); rim.rotateX(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(0.36, 0.05, 0.26);
  const wheels = [];
  for (const [x, z] of [[1.35, -0.8], [1.35, 0.8], [-1.35, -0.8], [-1.35, 0.8]]) {
    const w = new THREE.Group();
    w.position.set(x, -0.72 + CAR.wheelR, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tire, dark); t.castShadow = true;
    const r = new THREE.Mesh(rim, chrome);
    const s1 = new THREE.Mesh(spoke, chrome), s2 = new THREE.Mesh(spoke, chrome);
    s2.rotation.z = Math.PI / 2;
    spin.add(t, r, s1, s2);
    w.add(spin);
    car.add(w);
    wheels.push({ group: w, spin });
  }
  car.rotation.order = 'YXZ';
  return { car, wheels, spotL, spotR, headMat, headMatL, tailMat, tailLight, upper };
}
const C = buildCar();
scene.add(C.car);

// ---------------------------------------------------------------- trajectoire de la voiture (pré-calculée)
// avant 15,3 s : ligne droite à 86 km/h. Freinage, écart à gauche pour éviter la biche,
// perte d'adhérence, sortie de route, tonneaux, immobilisation sur le toit.
const SIM_HZ = 600;
const T_BRAKE = 15.0, T_STEER = 15.3, T_TRIP = 16.7, ROLL_DUR = 2.5;
const sim = [];
{
  let x = 0, z = 1.8, psi = 0, slip = 0, spinExtra = 0, v = 24, wheelAng = 0, wheelW = 0;
  const dt = 1 / SIM_HZ;
  for (let i = 0; i <= DURATION * SIM_HZ; i++) {
    const t = i * dt;
    if (t > T_BRAKE) {
      const decel = t < T_TRIP ? 4.5 : t < T_TRIP + 1.4 ? 8 : 12;
      v = Math.max(0, v - decel * dt);
    }
    if (t > T_STEER && t < T_STEER + 1.0) psi += 0.56 * dt;
    if (t > 15.9 && t < 16.95) slip += 1.45 * dt;
    if (t > T_TRIP) spinExtra += 0.9 * Math.exp(-(t - T_TRIP) * 1.6) * dt;
    x += v * Math.cos(psi) * dt;
    z -= v * Math.sin(psi) * dt;

    const u = clamp((t - T_TRIP) / ROLL_DUR, 0, 1);
    const roll = 3 * Math.PI * easeOutCubic(u);
    let lift = 0;
    if (t > T_TRIP && t < T_TRIP + 0.75) lift = 1.5 * Math.sin(Math.PI * (t - T_TRIP) / 0.75);
    else if (t > T_TRIP + 0.95 && t < T_TRIP + 1.45) lift = 0.5 * Math.sin(Math.PI * (t - T_TRIP - 0.95) / 0.5);
    const ground = heightAt(x, z);
    const ext = CAR.halfH * Math.abs(Math.cos(roll)) + CAR.halfW * Math.abs(Math.sin(roll));
    const settle = t > T_TRIP + ROLL_DUR - 0.2 ? -0.08 * smoothstep(T_TRIP + ROLL_DUR - 0.2, T_TRIP + ROLL_DUR + 0.4, t) : 0;
    const y = ground + ext + lift + settle;
    // tangage : léger plongeon au freinage, puis secousse dans le fossé
    let pitch = 0;
    if (t > T_BRAKE && t < T_TRIP) pitch = -0.035 * smoothstep(T_BRAKE, T_BRAKE + 0.3, t);
    if (t > 16.35 && t < T_TRIP + 0.2) pitch += 0.12 * Math.sin(Math.PI * (t - 16.35) / 0.55);
    if (t > T_TRIP) pitch += 0.18 * Math.sin((t - T_TRIP) * 5.0) * Math.exp(-(t - T_TRIP) * 1.2);

    if (t < T_TRIP) { wheelW = v / CAR.wheelR; } else { wheelW *= Math.exp(-0.28 * dt); }
    if (t > 15.6 && t < T_TRIP) wheelW *= Math.exp(-2.0 * dt); // roues bloquées au freinage
    wheelAng += wheelW * dt;

    sim.push({ x, y, z, yaw: psi + slip + spinExtra, roll, pitch, v, wheelAng, steer: t > T_STEER && t < T_TRIP ? 0.45 : 0 });
  }
}
function carAt(t) {
  const f = clamp(t, 0, DURATION) * SIM_HZ;
  const i = Math.min(Math.floor(f), sim.length - 2), k = f - i;
  const a = sim[i], b = sim[i + 1];
  const o = {};
  for (const key in a) o[key] = lerp(a[key], b[key], k);
  return o;
}
const FINAL = carAt(DURATION);
const FINAL_POS = new THREE.Vector3(FINAL.x, FINAL.y, FINAL.z);
// direction du phare encore allumé, une fois la voiture immobilisée
const BEAM = new THREE.Vector3(Math.cos(FINAL.yaw), 0, -Math.sin(FINAL.yaw)).normalize();
const BEAM_N = new THREE.Vector3(-BEAM.z, 0, BEAM.x);

function applyCar(t) {
  const s = carAt(t);
  C.car.position.set(s.x, s.y, s.z);
  C.car.rotation.set(s.roll, s.yaw, s.pitch, 'YXZ');
  C.wheels.forEach((w, i) => {
    w.spin.rotation.z = -s.wheelAng * (i % 2 ? 1 : 0.97);
    w.group.rotation.y = i < 2 ? s.steer : 0;
  });
  // les phares : le gauche meurt au premier impact, le droit vacille puis tient
  const h = (n) => hash2(Math.floor(t * 30) + n, 17);
  let left = 1, right = 1;
  if (t > T_TRIP + 0.55) left = 0;
  else if (t > T_TRIP + 0.3) left = h(1) > 0.5 ? 1 : 0.1;
  if (t > T_TRIP + 0.4 && t < T_TRIP + 4.2) right = h(2) > 0.25 ? 0.6 + 0.4 * h(3) : 0.05;
  if (t > 24 && t < 24.4) right = h(4) > 0.5 ? 1 : 0.15;
  C.spotL.intensity = 900 * left; C.headMatL.emissiveIntensity = 6 * left;
  C.spotR.intensity = 900 * right; C.headMat.emissiveIntensity = 6 * right;
  const brake = t > T_BRAKE && t < T_TRIP + 0.4 ? 2.5 : 1;
  C.tailMat.emissiveIntensity = 3 * brake;
  C.tailLight.intensity = 6 * brake;
  return s;
}

// ---------------------------------------------------------------- biche
function buildDeer() {
  const deer = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0x8a6142, roughness: 0.9 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xcdb8a0, roughness: 0.95 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.5 });
  const add = (parent, geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.castShadow = true; parent.add(m); return m;
  };
  const sph = new THREE.SphereGeometry(1, 20, 14);
  add(deer, sph, fur, 0, 1.0, 0, 0.62, 0.3, 0.24);
  add(deer, sph, fur, 0.38, 1.06, 0, 0.32, 0.3, 0.23);
  add(deer, sph, fur, -0.4, 1.04, 0, 0.3, 0.28, 0.24);
  add(deer, sph, pale, 0.0, 0.86, 0, 0.5, 0.12, 0.18);
  const tail = add(deer, new THREE.ConeGeometry(0.06, 0.2, 8), pale, -0.68, 1.12, 0);
  tail.rotation.z = 2.3;

  const neck = new THREE.Group(); neck.position.set(0.52, 1.14, 0); deer.add(neck);
  const neckMesh = add(neck, new THREE.CylinderGeometry(0.09, 0.15, 0.5, 10), fur, 0.14, 0.18, 0);
  neckMesh.rotation.z = -0.75;
  const head = new THREE.Group(); head.position.set(0.3, 0.38, 0); head.scale.setScalar(1.25); neck.add(head);
  add(head, sph, fur, 0, 0, 0, 0.16, 0.12, 0.11);
  const snout = add(head, new THREE.CylinderGeometry(0.035, 0.085, 0.24, 10), fur, 0.17, -0.04, 0);
  snout.rotation.z = -Math.PI / 2 - 0.25;
  add(head, sph, black, 0.29, -0.07, 0, 0.035, 0.03, 0.04);
  const earGeo = new THREE.SphereGeometry(1, 10, 8);
  for (const zz of [-1, 1]) {
    const ear = add(head, earGeo, fur, -0.07, 0.13, zz * 0.08, 0.05, 0.11, 0.035);
    ear.rotation.x = zz * 0.6; ear.rotation.z = 0.25;
  }
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.0, 0.75) });
  const eyes = [];
  for (const zz of [-1, 1]) eyes.push(add(head, new THREE.SphereGeometry(0.022, 10, 8), eyeMat, 0.07, 0.03, zz * 0.095));

  const legs = [];
  const upper = new THREE.CylinderGeometry(0.045, 0.06, 0.46, 8); upper.translate(0, -0.23, 0);
  const lower = new THREE.CylinderGeometry(0.022, 0.034, 0.5, 8); lower.translate(0, -0.25, 0);
  const hoof = new THREE.BoxGeometry(0.06, 0.05, 0.05);
  for (const [x, z, front] of [[0.42, -0.12, 1], [0.42, 0.12, 1], [-0.42, -0.12, 0], [-0.42, 0.12, 0]]) {
    const hip = new THREE.Group(); hip.position.set(x, 0.98, z); deer.add(hip);
    add(hip, upper, fur, 0, 0, 0);
    const knee = new THREE.Group(); knee.position.set(0, -0.46, 0); hip.add(knee);
    add(knee, lower, fur, 0, 0, 0);
    add(knee, hoof, black, 0.01, -0.5, 0);
    legs.push({ hip, knee, front });
  }
  return { deer, neck, head, legs, eyeMat, tail };
}
const D = buildDeer();
scene.add(D.deer);

// trajet de la biche : [t, x, z] ; elle regarde « lookAt » quand elle s'arrête
const DEER_ROAD = new THREE.Vector3(392, 0, 0.9);
const fromBeam = (s, n) => FINAL_POS.clone().addScaledVector(BEAM, s).addScaledVector(BEAM_N, n);
const deerKeys = [
  { t: 0, p: new THREE.Vector3(388, 0, -26) },
  { t: 11.4, p: new THREE.Vector3(388, 0, -26) },
  { t: 12.4, p: new THREE.Vector3(390, 0, -12) },
  { t: 13.4, p: DEER_ROAD.clone() },
  { t: 25.0, p: DEER_ROAD.clone() },
  { t: 25.6, p: fromBeam(14, -9) },
  { t: 26.1, p: fromBeam(14, -9) },
  { t: 27.5, p: fromBeam(12.5, -0.3) },
  { t: 28.9, p: fromBeam(12.5, -0.3) },
  { t: 30.5, p: fromBeam(16, 6) },
];
function deerPos(t) {
  for (let i = 0; i < deerKeys.length - 1; i++) {
    const a = deerKeys[i], b = deerKeys[i + 1];
    if (t <= b.t) {
      const k = (t - a.t) / (b.t - a.t);
      if (a.t === 25.0) return k < 1 ? a.p.clone() : b.p.clone(); // saut hors champ entre deux plans
      return a.p.clone().lerp(b.p, k);
    }
  }
  return deerKeys[deerKeys.length - 1].p.clone();
}
let deerYawPrev = Math.PI / 2;
function applyDeer(t, carPos) {
  const p = deerPos(t);
  const p2 = deerPos(t + 0.05), p0 = deerPos(t - 0.05);
  const vel = p2.clone().sub(p0).divideScalar(0.1);
  if (t > 24.95 && t < 25.65) vel.set(0, 0, 0);
  const speed = Math.hypot(vel.x, vel.z);
  p.y = heightAt(p.x, p.z);
  D.deer.position.copy(p);
  let yaw;
  if (speed > 0.3) yaw = Math.atan2(-vel.z, vel.x);
  else if (t < 25) yaw = Math.PI / 2 - 0.35; // planté sur la route, de trois quarts
  else yaw = Math.atan2(-(BEAM_N.z), BEAM_N.x);
  if (t > 26.1 && t < 27.5) yaw = Math.atan2(-vel.z, vel.x);
  if (t >= 27.5 && t < 28.9) yaw = Math.atan2(-BEAM_N.z, BEAM_N.x);
  D.deer.rotation.y = yaw;
  deerYawPrev = yaw;

  // tête : vers la voiture quand elle est immobile
  let headYaw = 0, headPitch = 0;
  const lookAt = (target) => {
    const local = D.deer.worldToLocal(target.clone());
    const a = Math.atan2(-local.z, local.x);
    return clamp(a, -1.5, 1.5);
  };
  if (speed < 0.3) {
    D.deer.updateMatrixWorld();
    const target = t < 25 ? new THREE.Vector3(carPos.x, 1, carPos.z) : FINAL_POS;
    const k = t < 25 ? smoothstep(13.3, 13.9, t) : smoothstep(27.6, 28.1, t);
    headYaw = lookAt(target) * k;
    if (t > 16.2 && t < 25) headYaw = lookAt(target); // elle suit la voiture du regard
    if (t > 25 && t > 28.6) headYaw *= 1 - smoothstep(28.6, 28.95, t);
  }
  D.neck.rotation.y = headYaw * 0.55;
  D.head.rotation.y = headYaw * 0.45;
  D.neck.rotation.z = speed > 0.3 ? -0.1 : 0.05 + headPitch;
  // oreilles / queue frémissantes
  D.tail.rotation.z = 2.3 + 0.2 * Math.sin(t * 9) * (speed > 0.3 ? 1 : 0.2);

  // allure : pas ou trot
  const gait = speed > 4 ? 2.2 : 1.6;
  const phase = (deerPhase(t)) * gait;
  const amp = clamp(speed / 5, 0, 1) * 0.55;
  D.legs.forEach((l, i) => {
    const off = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5][i];
    const s = Math.sin(phase + off);
    l.hip.rotation.z = s * amp;
    l.knee.rotation.z = (l.front ? 1 : -1) * Math.max(0, Math.cos(phase + off)) * amp * 1.2;
  });
  D.deer.position.y += Math.abs(Math.sin(phase)) * amp * 0.08;
}
function deerPhase(t) { // intégrale grossière de la vitesse
  let acc = 0;
  const step = 0.05;
  for (let s = 0; s < t; s += step) {
    const a = deerPos(s), b = deerPos(s + step);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 2) acc += d;
  }
  return acc * 2.2;
}

// ---------------------------------------------------------------- forêt
{
  const tiers = [];
  for (let i = 0; i < 4; i++) {
    const r = 2.3 - i * 0.48, h = 3.4 - i * 0.45, y = 2.2 + i * 2.0;
    const g = new THREE.ConeGeometry(r, h, 9, 1); g.translate(0, y + h / 2 - 0.6, 0);
    tiers.push(g);
  }
  const foliage = mergeGeometries(tiers);
  const p = foliage.attributes.position, col = new Float32Array(p.count * 3);
  const dark = new THREE.Color(0x0f2219), snow = new THREE.Color(0xc8d4e8);
  const r2 = mulberry32(99);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const local = ((y - 1.6) % 2.0) / 2.0;
    const k = clamp(Math.pow(local, 1.5) * 0.9 + r2() * 0.25, 0, 1);
    const c = dark.clone().lerp(snow, k);
    col.set([c.r, c.g, c.b], i * 3);
  }
  foliage.setAttribute('color', new THREE.BufferAttribute(col, 3));
  foliage.computeVertexNormals();
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 2.6, 6); trunk.translate(0, 1.3, 0);

  const avoid = [];
  const keepOut = (x, z) => {
    for (const [ax, az, ar] of avoid) if (Math.hypot(x - ax, z - az) < ar) return true;
    return false;
  };
  // dégager l'axe des plans de l'accident
  for (let k = 0; k <= 1; k += 0.05) {
    avoid.push([lerp(393, FINAL.x, k), lerp(-34, FINAL.z, k), 9]);
    avoid.push([lerp(393, 395, k), lerp(-34, 0, k), 9]);
  }
  avoid.push([393, -34, 14]);
  avoid.push([200, -12, 30]);
  avoid.push([FINAL.x, FINAL.z, 15]);

  const max = 9000, mats = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  let tries = 0;
  while (mats.length < max && tries < 60000) {
    tries++;
    const x = -320 + rand() * 1500;
    const side = rand() < 0.5 ? -1 : 1;
    const z = side * (24 + Math.pow(rand(), 1.6) * 420);
    const cluster = vnoise(x * 0.02, z * 0.02);
    if (cluster < 0.42 && Math.abs(z) > 30) continue;
    if (keepOut(x, z)) continue;
    const s = 0.7 + rand() * 0.9;
    pos.set(x, heightAt(x, z) - 0.2, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
    sc.set(s, s * (0.9 + rand() * 0.35), s);
    mats.push(m.compose(pos, q, sc).clone());
  }
  const fMesh = new THREE.InstancedMesh(foliage, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), mats.length);
  const tMesh = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x1c140e, roughness: 1 }), mats.length);
  mats.forEach((mm, i) => { fMesh.setMatrixAt(i, mm); tMesh.setMatrixAt(i, mm); });
  fMesh.castShadow = true; fMesh.receiveShadow = true; tMesh.castShadow = true;
  scene.add(fMesh, tMesh);
}

// ---------------------------------------------------------------- traces de pneus dans la neige
const skid = (() => {
  const samples = [];
  for (let t = 15.65; t <= T_TRIP + 0.05; t += 0.01) samples.push(t);
  const wheelsLocal = [[1.35, -0.8], [1.35, 0.8], [-1.35, -0.8], [-1.35, 0.8]];
  const verts = [], idx = [];
  const per = samples.length;
  const obj = new THREE.Object3D(); obj.rotation.order = 'YXZ';
  // sommets rangés par échantillon puis par roue, pour révéler les traces avec drawRange
  samples.forEach((t, i) => {
    const s = carAt(t), s2 = carAt(t + 0.01);
    obj.position.set(s.x, s.y, s.z); obj.rotation.set(0, s.yaw, 0, 'YXZ'); obj.updateMatrix();
    const dir = new THREE.Vector3(s2.x - s.x, 0, s2.z - s.z).normalize();
    const nrm = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.12);
    wheelsLocal.forEach(([lx, lz], w) => {
      const c = new THREE.Vector3(lx, 0, lz).applyMatrix4(obj.matrix);
      const y1 = heightAt(c.x + nrm.x, c.z + nrm.z) + 0.03, y2 = heightAt(c.x - nrm.x, c.z - nrm.z) + 0.03;
      verts.push(c.x + nrm.x, y1, c.z + nrm.z, c.x - nrm.x, y2, c.z - nrm.z);
      if (i > 0) {
        const b = (i * 4 + w) * 2, p = ((i - 1) * 4 + w) * 2;
        idx.push(p, p + 1, b, p + 1, b + 1, b);
      }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 1, transparent: true, opacity: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
  scene.add(mesh);
  return {
    update(t) {
      const n = clamp(Math.floor((t - 15.65) / 0.01), 0, per - 1);
      g.setDrawRange(0, n * 4 * 6);
    },
  };
})();

// ---------------------------------------------------------------- particules (neige, gerbes, fumée)
function particleSystem(count, color, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(count), 1));
  g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(count), 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { color: { value: new THREE.Color(color) }, map: { value: softDot }, scale: { value: 1000 } },
    vertexShader: `attribute float size; attribute float alpha; varying float vA; uniform float scale;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = clamp(size * scale / -mv.z, 0.0, 512.0);
        vA = alpha * smoothstep(0.05, 0.6, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform sampler2D map; varying float vA;
      void main(){ float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.003) discard; gl_FragColor = vec4(color, a); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return { pts, g, mat, pos: g.attributes.position, size: g.attributes.size, alpha: g.attributes.alpha, count };
}

// neige qui tombe, stable dans le monde, repliée autour de la caméra
const SNOW_N = 9000;
const snow = particleSystem(SNOW_N, new THREE.Color(0.85, 0.9, 1.0));
const snowSeed = [];
for (let i = 0; i < SNOW_N; i++) snowSeed.push([rand() * 70, rand() * 34, rand() * 70, 0.9 + rand() * 0.9, rand() * 6.28, 0.025 + rand() * 0.035]);
const wrap = (v, r) => ((v % r) + r) % r - r / 2;
function updateSnow(t, cam) {
  for (let i = 0; i < SNOW_N; i++) {
    const [bx, by, bz, sp, ph, sz] = snowSeed[i];
    const x = bx + Math.sin(t * 0.7 + ph) * 0.6 + t * 0.8;
    const y = by - t * sp;
    const z = bz + Math.cos(t * 0.5 + ph) * 0.6;
    snow.pos.setXYZ(i, cam.x + wrap(x - cam.x, 70), cam.y + wrap(y - cam.y, 34), cam.z + wrap(z - cam.z, 70));
    snow.size.setX(i, sz);
    snow.alpha.setX(i, 0.85);
  }
  snow.pos.needsUpdate = snow.size.needsUpdate = snow.alpha.needsUpdate = true;
}

// gerbes de neige aux impacts
const SPRAY_EVENTS = [T_TRIP - 0.25, T_TRIP, T_TRIP + 0.72, T_TRIP + 1.4, T_TRIP + 2.0].map((te, k) => ({ te, k }));
const PER_EVENT = 900;
const spray = particleSystem(SPRAY_EVENTS.length * PER_EVENT, new THREE.Color(0.95, 0.97, 1.0));
const spraySeed = SPRAY_EVENTS.map(({ te, k }) => {
  const s = carAt(te), s2 = carAt(te + 0.02);
  const vx = (s2.x - s.x) / 0.02, vz = (s2.z - s.z) / 0.02;
  const r = mulberry32(500 + k);
  const parts = [];
  const strength = [0.7, 1.0, 0.8, 0.55, 0.35][k];
  for (let i = 0; i < PER_EVENT; i++) {
    const a = r() * Math.PI * 2, e = r();
    parts.push({
      x: s.x + (r() - 0.5) * 3, y: heightAt(s.x, s.z) + r() * 0.5, z: s.z + (r() - 0.5) * 3,
      vx: vx * (0.3 + r() * 0.6) + Math.cos(a) * 4 * e * strength,
      vy: (2 + r() * 7) * strength,
      vz: vz * (0.3 + r() * 0.6) + Math.sin(a) * 4 * e * strength,
      life: 0.9 + r() * 1.8, size: 0.05 + Math.pow(r(), 3) * 0.35,
    });
  }
  return { te, parts };
});
function updateSpray(t) {
  let j = 0;
  for (const ev of spraySeed) {
    const dt = t - ev.te;
    for (const p of ev.parts) {
      if (dt < 0 || dt > p.life) {
        spray.alpha.setX(j, 0); spray.pos.setXYZ(j, 0, -100, 0);
      } else {
        const drag = (1 - Math.exp(-1.6 * dt)) / 1.6;
        const x = p.x + p.vx * drag, z = p.z + p.vz * drag;
        let y = p.y + p.vy * drag - 4.0 * dt * dt;
        y = Math.max(y, heightAt(x, z) + 0.05);
        spray.pos.setXYZ(j, x, y, z);
        spray.size.setX(j, p.size * (1 + dt * 1.5));
        spray.alpha.setX(j, 0.7 * (1 - dt / p.life) * (1 - smoothstep(19.9, 20.5, t)));
      }
      j++;
    }
  }
  spray.pos.needsUpdate = spray.size.needsUpdate = spray.alpha.needsUpdate = true;
}

// fumée / vapeur du moteur après l'accident
const SMOKE_N = 260;
const smoke = particleSystem(SMOKE_N, new THREE.Color(0.55, 0.58, 0.64));
const smokeSeed = [];
{ const r = mulberry32(31); for (let i = 0; i < SMOKE_N; i++) smokeSeed.push([r() * 4, r(), r(), r()]); }
const engineLocal = new THREE.Vector3(1.6, 0.1, 0);
function updateSmoke(t) {
  const on = smoothstep(T_TRIP + 2.4, T_TRIP + 3.4, t);
  const src = engineLocal.clone().applyMatrix4(C.car.matrixWorld);
  for (let i = 0; i < SMOKE_N; i++) {
    const [off, a, b, c] = smokeSeed[i];
    const age = ((t + off) % 4);
    const k = age / 4;
    const x = src.x + (a - 0.5) * 0.5 + age * 0.35 + Math.sin(age * 1.3 + b * 6) * 0.3 * k;
    const y = src.y + age * 0.55 + c * 0.1;
    const z = src.z + (b - 0.5) * 0.5 + Math.cos(age * 1.1 + a * 6) * 0.3 * k;
    smoke.pos.setXYZ(i, x, y, z);
    smoke.size.setX(i, 0.25 + k * 1.2);
    smoke.alpha.setX(i, on * 0.07 * Math.sin(Math.PI * k));
  }
  smoke.pos.needsUpdate = smoke.size.needsUpdate = smoke.alpha.needsUpdate = true;
}

// ---------------------------------------------------------------- post-traitement
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: Number(new URLSearchParams(location.search).get('msaa') ?? 4) });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(1);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
// garde-fou : les valeurs infinies (lumières très proches) contamineraient le flou du bloom
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = vec3(0.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 40.0), 1.0); }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.75, 0.55, 0.9);
if (!new URLSearchParams(location.search).has('nobloom')) composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, fade: { value: 1 }, bars: { value: 0.12 }, shake: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, fade, bars, shake; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      // légère aberration chromatique sur les bords
      vec2 d = (uv - 0.5) * (0.0018 + shake * 0.004);
      vec3 c = vec3(texture2D(tDiffuse, uv + d).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d).b);
      // étalonnage froid : ombres bleutées, hautes lumières un peu chaudes
      float l = dot(c, vec3(0.299,0.587,0.114));
      c = mix(c, c * vec3(0.86, 0.95, 1.12), 1.0 - smoothstep(0.0, 0.5, l));
      c = mix(c, c * vec3(1.05, 1.0, 0.93), smoothstep(0.6, 1.0, l));
      float vig = smoothstep(0.95, 0.25, length((uv - 0.5) * vec2(1.25, 1.0)));
      c *= mix(0.55, 1.0, vig);
      c += (h(uv * 1000.0 + time * 13.1) - 0.5) * 0.035;
      c *= fade;
      if (uv.y < bars || uv.y > 1.0 - bars) c = vec3(0.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

// ---------------------------------------------------------------- découpage des plans
function shakeVec(t, amp, f = 1) {
  return new THREE.Vector3(
    (Math.sin(t * 13.1 * f) + Math.sin(t * 29.7 * f + 1.3) * 0.5) * amp,
    (Math.sin(t * 17.3 * f + 2.1) + Math.sin(t * 23.9 * f + 0.4) * 0.5) * amp,
    (Math.sin(t * 11.7 * f + 4.2)) * amp * 0.5,
  );
}
const tmpObj = new THREE.Object3D(); tmpObj.rotation.order = 'YXZ';
function carLocal(s, v) {
  tmpObj.position.set(s.x, s.y, s.z); tmpObj.rotation.set(s.roll, s.yaw, s.pitch, 'YXZ'); tmpObj.updateMatrix();
  return v.clone().applyMatrix4(tmpObj.matrix);
}
const SHOTS = [
  // 1. Plan d'ensemble : la vallée, la lune, deux phares minuscules.
  { end: 5.6, cam(t, s) {
      const k = t / 5.6;
      const pos = new THREE.Vector3(lerp(205, 196, k), lerp(26, 17, easeInOut(k)), lerp(-14, -9, k));
      const look = new THREE.Vector3(lerp(60, 120, easeInOut(k)), lerp(4, 1, k), 2);
      return { pos, look, fov: 30 };
  } },
  // 2. Travelling latéral : la voiture file dans la nuit.
  { end: 10.0, cam(t, s) {
      const k = (t - 5.6) / 4.4;
      const pos = carLocal({ ...s, roll: 0, pitch: 0 }, new THREE.Vector3(lerp(-3.6, 1.2, k), 0.45, -6.0)).add(shakeVec(t, 0.02, 0.6));
      const look = carLocal({ ...s, roll: 0, pitch: 0 }, new THREE.Vector3(lerp(0.5, 2.5, k), 0.0, 0));
      return { pos, look, fov: 36 };
  } },
  // 3. Poursuite : la route qui défile dans les phares.
  { end: 12.6, cam(t, s) {
      const pos = new THREE.Vector3(s.x - 8.5, s.y + 2.6, s.z - 2.2).add(shakeVec(t, 0.03, 0.7));
      const look = new THREE.Vector3(s.x + 30, 0.4, 0.2);
      return { pos, look, fov: 42 };
  } },
  // 4. La biche sort du bois et s'arrête sur la route ; au loin, la lumière approche.
  { end: 14.4, cam(t, s) {
      const k = (t - 12.6) / 1.8;
      const pos = new THREE.Vector3(lerp(397.2, 396.6, k), 1.05, lerp(5.2, 4.7, k));
      const look = new THREE.Vector3(lerp(391.5, 390.5, k), 1.25, lerp(-1.5, 0.4, k));
      return { pos, look, fov: 34 };
  } },
  // 5. Vue conducteur : les yeux dans les phares, le coup de volant.
  { end: 16.25, cam(t, s) {
      const pos = carLocal(s, new THREE.Vector3(-0.35, 0.42, -0.38));
      const extra = t > T_STEER ? shakeVec(t, 0.025 * smoothstep(T_STEER, 16.0, t), 1.4) : new THREE.Vector3();
      pos.add(extra);
      const look = carLocal(s, new THREE.Vector3(10, 0.25 - 0.25, -0.1));
      return { pos, look, fov: 48, shake: smoothstep(T_STEER, 16.1, t) };
  } },
  // 6. L'accident, en plan large et fixe.
  { end: 20.6, cam(t, s) {
      const base = new THREE.Vector3(396, 2.2, -31);
      base.y = heightAt(base.x, base.z) + 1.8;
      let amp = 0;
      for (const te of [T_TRIP, T_TRIP + 0.72, T_TRIP + 1.4]) amp += 0.12 * Math.exp(-Math.max(0, t - te) * 5) * (t > te ? 1 : 0);
      const pos = base.add(shakeVec(t, amp, 1.5));
      const look = new THREE.Vector3(lerp(s.x, FINAL.x, 0.35), lerp(s.y, 0.5, 0.4), lerp(s.z, FINAL.z, 0.35));
      return { pos, look, fov: lerp(30, 36, smoothstep(16.6, 18.5, t)), shake: amp * 4 };
  } },
  // 7. Le silence. Une roue tourne encore. La neige continue.
  { end: 25.6, cam(t, s) {
      const k = (t - 20.6) / 5.0;
      const ang = lerp(-0.9, -0.55, k);
      const fwd = new THREE.Vector3(Math.cos(FINAL.yaw), 0, -Math.sin(FINAL.yaw));
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const r = lerp(6.2, 5.0, k);
      const pos = FINAL_POS.clone().addScaledVector(fwd, Math.cos(ang) * r).addScaledVector(side, Math.sin(ang) * r);
      pos.y = heightAt(pos.x, pos.z) + 0.95;
      const look = FINAL_POS.clone().add(new THREE.Vector3(0, -0.2, 0));
      return { pos, look, fov: 38 };
  } },
  // 8. Dans le faisceau, la biche revient, regarde, et repart.
  { end: 30.01, cam(t, s) {
      const k = (t - 25.6) / 4.4;
      const pos = FINAL_POS.clone().addScaledVector(BEAM, lerp(-5.5, -4.6, k)).addScaledVector(BEAM_N, -1.6);
      pos.y = heightAt(pos.x, pos.z) + 1.35;
      const look = FINAL_POS.clone().addScaledVector(BEAM, 13).addScaledVector(BEAM_N, -0.3);
      look.y = heightAt(look.x, look.z) + 1.0;
      return { pos, look, fov: 36 };
  } },
];
function shotAt(t) { for (const s of SHOTS) if (t < s.end) return s; return SHOTS[SHOTS.length - 1]; }

// ---------------------------------------------------------------- rendu d'une image
const followers = [];
scene.traverse((o) => { if (o.userData.followCamera) { o.userData.base = o.position.clone(); followers.push(o); } });

function renderAt(t) {
  t = clamp(t, 0, DURATION - 1e-4);
  const s = applyCar(t);
  C.car.updateMatrixWorld(true);
  applyDeer(t, C.car.position);
  skid.update(t);

  const pov = t >= 14.4 && t < 16.25;
  for (const m of C.upper) m.visible = !pov;
  const shot = shotAt(t).cam(t, s);
  camera.position.copy(shot.pos);
  camera.fov = shot.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(shot.look);
  for (const f of followers) f.position.set(camera.position.x, 0, camera.position.z).add(f.userData.base);

  // l'ombre de la lune suit l'action
  const focus = t < 5.6 ? new THREE.Vector3(s.x + 20, 0, 0) : (t < 16.25 ? new THREE.Vector3(s.x + 6, 0, s.z) : FINAL_POS.clone());
  if (t >= 12.6 && t < 14.4) focus.copy(DEER_ROAD);
  moonLight.position.copy(focus).addScaledVector(MOON_DIR, 150);
  moonLight.target.position.copy(focus);

  // les yeux brillent quand les phares les éclairent
  const eyeGlow = t < 25 ? smoothstep(12.8, 14.6, t) * 4 + 0.3 : 0.3 + 3.2 * smoothstep(27.4, 28.0, t) * (1 - smoothstep(28.7, 29.0, t));
  D.eyeMat.color.setRGB(0.55 * eyeGlow, 1.0 * eyeGlow, 0.75 * eyeGlow);

  updateSnow(t, camera.position);
  updateSpray(t);
  updateSmoke(t);
  const scale = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  for (const ps of [snow, spray, smoke]) ps.mat.uniforms.scale.value = scale;

  grade.uniforms.time.value = t;
  grade.uniforms.shake.value = shot.shake || 0;
  grade.uniforms.fade.value = smoothstep(0, 1.6, t) * (1 - smoothstep(28.7, 29.9, t));
  if (NOPOST) renderer.render(scene, camera); else composer.render();
}
window.renderAt = renderAt;
window.DURATION = DURATION;
window.sceneReady = true;

if (!CAPTURE) {
  const t0 = performance.now();
  const loop = () => { renderAt(((performance.now() - t0) / 1000) % DURATION); requestAnimationFrame(loop); };
  loop();
}
