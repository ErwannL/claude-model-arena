// "Le Cerf" — cinématique 3D procédurale, 30 s. Tout est généré par le code.
import * as THREE from './three.js';

const W = 1920, H = 1080;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.width = '100vw';
renderer.domElement.style.height = '56.25vw';

const scene = new THREE.Scene();
const FOG = new THREE.Color(0x2a3550);
scene.fog = new THREE.FogExp2(FOG, 0.0042);
const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 3000);

// ---------- aléatoire déterministe ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------- géographie ----------
const roadX = z => 14 * Math.sin(z / 70) + 6 * Math.sin(z / 23 + 1);
const roadDX = z => (14 / 70) * Math.cos(z / 70) + (6 / 23) * Math.cos(z / 23 + 1);
const noise = (x, z) => Math.sin(x * 0.05 + z * 0.03) * 3 + Math.sin(x * 0.13 - z * 0.07) * 1.5 + Math.sin(z * 0.011) * 6;
function height(x, z) {
  const d = x - roadX(z);
  if (d < -5) { const k = -d - 5; return k * 0.55 + noise(x, z) * Math.min(1, k / 25) + Math.max(0, k - 80) * 0.8; }
  if (d > 5) {
    const k = d - 5;
    let y = -k * 0.85 + noise(x, z) * 0.25 * Math.min(1, k / 10);
    if (y < -27) y = -27 - (k - 32) * 0.15;
    return Math.max(y, -45);
  }
  return 0;
}

// ---------- ciel ----------
const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {},
  vertexShader: `varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec3 v; void main(){
    float h = v.y;
    vec3 top = vec3(0.03,0.05,0.14);
    vec3 mid = vec3(0.17,0.21,0.36);
    vec3 glow = vec3(0.95,0.45,0.25);
    float sun = pow(max(0., dot(normalize(vec3(v.x,0.,v.z)), normalize(vec3(0.6,0.,-1.)))), 6.);
    vec3 c = mix(mid, top, smoothstep(0.0, 0.45, h));
    c += glow * sun * exp(-max(h,0.)*14.) * 0.9;
    c = mix(c, vec3(0.16,0.2,0.31), smoothstep(0.02,-0.1,h));
    gl_FragColor = vec4(c,1.);
  }`
}));
scene.add(sky);

// ---------- lumières ----------
scene.add(new THREE.HemisphereLight(0x6f7fae, 0x1a1a22, 0.9));
const moon = new THREE.DirectionalLight(0xffb48a, 0.9);
moon.position.set(300, 120, -500);
scene.add(moon);

// ---------- terrain ----------
const ZMIN = -900, ZMAX = 300;
{
  const geo = new THREE.PlaneGeometry(1400, ZMAX - ZMIN, 280, 300);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, (ZMAX + ZMIN) / 2);
  const p = geo.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const y = height(x, z);
    p.setY(i, y);
    const d = Math.abs(x - roadX(z));
    const s = 0.78 + 0.12 * Math.sin(x * 0.7 + z * 0.3);
    if (d < 4.2) col.push(0.08, 0.085, 0.1);
    else if (d < 5.2) col.push(0.45, 0.47, 0.52);
    else col.push(0.72 * s, 0.78 * s, 0.9 * s);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })));
}
// route : ligne centrale pointillée
{
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.02, 2.5), new THREE.MeshStandardMaterial({ color: 0xd8d0b0, roughness: 0.6 }), 400);
  const m = new THREE.Object3D();
  for (let i = 0; i < 400; i++) {
    const z = ZMAX - i * 6;
    m.position.set(roadX(z), 0.03, z);
    m.rotation.y = Math.atan2(roadDX(z), 1);
    m.updateMatrix(); dash.setMatrixAt(i, m.matrix);
  }
  scene.add(dash);
}
// lac
{
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x0c1424, metalness: 0.9, roughness: 0.15 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -30;
  scene.add(water);
}
// sapins
{
  const N = 5000;
  const g = new THREE.ConeGeometry(1, 1, 7); g.translate(0, 0.5, 0);
  const trees = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x0f1d1a, roughness: 1, flatShading: true }), N);
  const snowCap = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xbfc9de, roughness: 1, flatShading: true }), N);
  const m = new THREE.Object3D();
  let n = 0;
  while (n < N) {
    const z = ZMIN + rnd() * (ZMAX - ZMIN);
    const x = roadX(z) + (rnd() - 0.5) * 900;
    const d = x - roadX(z);
    if (Math.abs(d) < 9) continue;
    const y = height(x, z);
    if (y < -28.5) continue;
    if (d > 0 && rnd() < 0.55) continue;
    const s = 3 + rnd() * 6;
    m.position.set(x, y - 0.3, z); m.scale.set(s * 0.32, s * 1.6, s * 0.32); m.rotation.set(0, rnd() * 6, 0);
    m.updateMatrix(); trees.setMatrixAt(n, m.matrix);
    m.position.y += s * 1.6 * 0.62; m.scale.multiplyScalar(0.4);
    m.updateMatrix(); snowCap.setMatrixAt(n, m.matrix);
    n++;
  }
  scene.add(trees, snowCap);
}
// montagnes lointaines
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x3a4a6e, roughness: 1, flatShading: true });
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI * 0.1 + (i / 26) * Math.PI * 1.2;
    const r = 1100 + rnd() * 300;
    const h = 220 + rnd() * 380;
    const mtn = new THREE.Mesh(new THREE.ConeGeometry(h * 1.1, h, 6), mat);
    mtn.position.set(Math.cos(a) * r + 400, h / 2 - 50, -Math.sin(a) * r - 300);
    mtn.rotation.y = rnd() * 3;
    scene.add(mtn);
  }
}

// ---------- glissière ----------
const RAIL_D = 5.4;
const rails = [];
{
  const postG = new THREE.BoxGeometry(0.12, 0.9, 0.12), beamG = new THREE.BoxGeometry(0.06, 0.25, 4.05);
  const mat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.7, roughness: 0.35 });
  for (let z = 120; z > -700; z -= 4) {
    const seg = new THREE.Group();
    const post = new THREE.Mesh(postG, mat); post.position.set(0, 0.45, 0);
    const beam = new THREE.Mesh(beamG, mat); beam.position.set(0, 0.7, -2);
    seg.add(post, beam);
    seg.position.set(roadX(z) + RAIL_D, 0, z);
    seg.rotation.y = Math.atan2(roadDX(z), 1);
    seg.userData.z = z;
    scene.add(seg); rails.push(seg);
  }
}

// ---------- voiture ----------
const car = new THREE.Group();      // position / cap
const carBody = new THREE.Group();  // roulis / tangage
car.add(carBody);
const paint = new THREE.MeshStandardMaterial({ color: 0xc01818, metalness: 0.35, roughness: 0.35 });
const glass = new THREE.MeshStandardMaterial({ color: 0x0a0d14, metalness: 0.9, roughness: 0.1 });
const black = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
{
  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 4.3), paint); lower.position.y = 0.6;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2.1), glass); cabin.position.set(0, 1.12, -0.3);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 1.7), paint); roof.position.set(0, 1.4, -0.35);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.2, 0.2), black); bumper.position.set(0, 0.4, 2.15);
  carBody.add(lower, cabin, roof, bumper);
}
const wheels = [];
{
  const wg = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18); wg.rotateZ(Math.PI / 2);
  const hub = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.3 });
  for (const [x, z] of [[-0.88, 1.35], [0.88, 1.35], [-0.88, -1.35], [0.88, -1.35]]) {
    const w = new THREE.Group();
    w.add(new THREE.Mesh(wg, black));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.5, 0.08), hub); w.add(spoke);
    w.position.set(x, 0.36, z); carBody.add(w); wheels.push(w);
  }
}
const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4d8 });
const tailMat = new THREE.MeshBasicMaterial({ color: 0x550000 });
for (const x of [-0.62, 0.62]) {
  const h = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.05), headMat); h.position.set(x, 0.72, 2.16); carBody.add(h);
  const t = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.05), tailMat); t.position.set(x, 0.75, -2.16); carBody.add(t);
}
const beams = [];
for (const x of [-0.6, 0.6]) {
  const s = new THREE.SpotLight(0xfff1d0, 120, 90, 0.42, 0.5, 1.4);
  s.position.set(x, 0.72, 2.2);
  s.target.position.set(x * 3, -0.4, 22);
  carBody.add(s, s.target); beams.push(s);
}
const tailLight = new THREE.PointLight(0xff1a10, 2, 8, 2); tailLight.position.set(0, 0.8, -2.6); carBody.add(tailLight);
// cône lumineux volumétrique (faux) dans la neige
const coneMat = new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.03, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
for (const x of [-0.6, 0.6]) {
  const cg = new THREE.ConeGeometry(3.2, 26, 20, 1, true); cg.translate(0, -13, 0); cg.rotateX(-Math.PI / 2 - 0.02);
  const c = new THREE.Mesh(cg, coneMat); c.position.set(x, 0.72, 2.2); carBody.add(c);
}
scene.add(car);

// ---------- cerf ----------
const deer = new THREE.Group();
const deerLegs = [];
{
  const fur = new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 1.4), fur); body.position.y = 1.15; deer.add(body);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.25), fur); neck.position.set(0, 1.6, 0.6); neck.rotation.x = 0.45; deer.add(neck);
  const head = new THREE.Group(); head.position.set(0, 1.95, 0.8); deer.add(head);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.45), fur); skull.position.z = 0.12; head.add(skull);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xa8ffd8 });
  for (const x of [-0.115, 0.115]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), eyeM); e.position.set(x, 0.05, 0.12); head.add(e); }
  const ant = new THREE.MeshStandardMaterial({ color: 0xcbb89a, roughness: 0.9 });
  for (const sx of [-1, 1]) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.6), ant); a.position.set(sx * 0.12, 0.35, -0.05); a.rotation.z = -sx * 0.4; head.add(a);
    for (let k = 0; k < 3; k++) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.25), ant); t.position.set(sx * (0.17 + k * 0.05), 0.35 + k * 0.12, 0.05); t.rotation.set(0.6, 0, -sx * 0.2); head.add(t); }
  }
  for (const [x, z] of [[-0.18, 0.5], [0.18, 0.5], [-0.18, -0.5], [0.18, -0.5]]) {
    const leg = new THREE.Group(); leg.position.set(x, 0.95, z);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 0.1), fur); l.position.y = -0.47; leg.add(l);
    deer.add(leg); deerLegs.push(leg);
  }
  deer.userData.head = head;
}
scene.add(deer);

// ---------- neige ----------
const SNOW = 9000;
const snowGeo = new THREE.BufferGeometry();
const snowBase = new Float32Array(SNOW * 3);
for (let i = 0; i < SNOW; i++) { snowBase[i * 3] = rnd() * 60 - 30; snowBase[i * 3 + 1] = rnd() * 30; snowBase[i * 3 + 2] = rnd() * 60 - 30; }
snowGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SNOW * 3), 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.05, transparent: true, opacity: 0.85, depthWrite: false }));
snow.frustumCulled = false;
scene.add(snow);

// étincelles
const SP = 160;
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SP * 3), 3));
const sparkDir = []; for (let i = 0; i < SP; i++) sparkDir.push([(rnd() - 0.2) * 10, rnd() * 7, (rnd() - 0.5) * 12, rnd()]);
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xffb040, size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
sparks.frustumCulled = false; scene.add(sparks);
const impactFlash = new THREE.PointLight(0xffa040, 0, 30, 2); scene.add(impactFlash);

// ---------- chorégraphie ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);

const V = 24;                 // m/s (~86 km/h)
const T_SEE = 16.6, T_SWERVE = 17.4, T_HIT = 19.0, T_REST = 23.2;
// position longitudinale de la voiture (z décroissant)
function carZ(t) {
  if (t < T_SWERVE) return 60 - V * t;
  const z0 = 60 - V * T_SWERVE, dt = Math.min(t, T_HIT) - T_SWERVE;
  return z0 - (V * dt - 3.5 * dt * dt);   // freinage
}
const Z_HIT = carZ(T_HIT);
const V_HIT = V - 7 * (T_HIT - T_SWERVE);
const Z_DEER = carZ(T_SWERVE) - 26;

function carState(t) {
  const st = { pos: new THREE.Vector3(), yaw: 0, roll: 0, pitch: 0, wheelSpin: 0, brake: 0, lights: 1 };
  if (t < T_HIT) {
    const z = carZ(t);
    // dérive : légèrement à droite de l'axe, puis embardée vers le ravin
    let d = 1.8;
    const u = clamp((t - T_SWERVE) / (T_HIT - T_SWERVE));
    d += -1.6 * Math.sin(u * Math.PI) * (1 - u) + 4.2 * u * u;  // contre-braquage puis sortie
    st.pos.set(roadX(z) + d, 0, z);
    const ddz = (-1.6 * Math.PI * Math.cos(u * Math.PI) * (1 - u) + 1.6 * Math.sin(u * Math.PI) + 8.4 * u) / ((T_HIT - T_SWERVE) * V_HIT + 0.01);
    st.yaw = Math.atan2(-(roadDX(z)) - (t > T_SWERVE ? ddz * 1.0 : 0), -1);
    st.yaw += t > T_SWERVE ? 0.35 * Math.sin(u * Math.PI * 1.5) : 0;
    st.roll = t > T_SWERVE ? -0.06 * Math.sin(u * Math.PI * 2) : 0;
    st.brake = t > T_SEE + 0.4 ? 1 : 0;
    st.wheelSpin = (60 - z) / 0.36;
  } else {
    // sortie de route : chute et tonneaux, scénarisés
    const u = clamp((t - T_HIT) / (T_REST - T_HIT));
    const e = easeOut(u);
    const z = Z_HIT - 19 * e;
    const d = RAIL_D + 30 * e;
    const x = roadX(z) + d;
    const bounce = Math.abs(Math.sin(e * Math.PI * 3.2)) * (1 - e) * 3.2;
    st.pos.set(x, height(x, z) + bounce + 0.15 * (1 - u), z);
    st.yaw = Math.atan2(-roadDX(Z_HIT), -1) + 0.7 + 0.9 * e;
    st.roll = -e * Math.PI * 3;       // termine sur le toit
    st.pitch = Math.sin(e * 9) * 0.25 * (1 - e);
    st.wheelSpin = (60 - Z_HIT) / 0.36 + (t - T_HIT) * 25;
    st.brake = 0.4;
    // phares qui vacillent puis s'éteignent
    const fl = Math.sin(t * 37) * Math.sin(t * 13.7) + Math.sin(t * 5.1);
    st.lights = t < T_REST ? 1 : (t < 27.6 ? (fl > -0.2 ? 0.8 : 0.08) : 0.0);
  }
  return st;
}

function placeCar(t) {
  const s = carState(t);
  car.position.copy(s.pos);
  car.rotation.set(0, s.yaw, 0);
  carBody.rotation.set(s.pitch, 0, s.roll);
  carBody.position.y = s.roll ? Math.abs(Math.sin(s.roll / 2)) * 1.5 : 0;
  wheels.forEach(w => (w.rotation.x = s.wheelSpin));
  beams.forEach(b => (b.intensity = 120 * s.lights));
  coneMat.opacity = 0.03 * s.lights;
  headMat.color.setRGB(s.lights, s.lights * 0.96, s.lights * 0.85);
  tailMat.color.setRGB(0.35 + 0.65 * s.brake, 0, 0);
  tailLight.intensity = 1 + 5 * s.brake;
  return s;
}

function placeDeer(t) {
  // le cerf traverse, s'arrête dans les phares, puis reste au bord après
  let z = Z_DEER, x, walk = 0, look = 0;
  if (t < 15.6) { x = roadX(z) - 9; deer.visible = t > 13; }
  else if (t < T_SEE) { x = roadX(z) - 9 + (t - 15.6) * 6; walk = t * 9; deer.visible = true; }
  else if (t < T_SWERVE + 0.5) { x = roadX(z) - 3; look = 1; }
  else if (t < T_SWERVE + 1.6) { x = roadX(z) - 3 - (t - T_SWERVE - 0.5) * 3; walk = t * 10; }
  else { x = roadX(z) - 6.3; }
  if (t > 26) {
    // il s'approche du parapet brisé et regarde en bas
    const u = smooth((t - 26) / 2.2);
    const tz = Z_HIT - 2, tx = roadX(tz) + 3.8;
    x = THREE.MathUtils.lerp(roadX(z) - 6.3, tx, u); z = THREE.MathUtils.lerp(z, tz, u);
    walk = u < 1 ? t * 7 : 0;
  }
  deer.position.set(x, 0, z);
  const facing = t > 26 ? Math.atan2(1, -0.3) : (t < T_SEE ? Math.PI / 2 : (t < T_SWERVE + 0.5 ? Math.PI * 0.85 : -Math.PI / 2));
  deer.rotation.y = facing;
  deerLegs.forEach((l, i) => (l.rotation.x = walk ? Math.sin(walk + i * 1.7) * 0.5 : 0));
  const head = deer.userData.head;
  head.rotation.x = t > 28.2 ? 0.55 : (look ? -0.1 : 0.2 * Math.sin(t));
  head.rotation.y = look ? -0.9 : 0;
}

function placeRails(t) {
  for (const r of rails) {
    const z = r.userData.z;
    const dz = z - Z_HIT;
    r.rotation.x = 0; r.rotation.z = 0;
    r.position.set(roadX(z) + RAIL_D, 0, z);
    if (t > T_HIT && dz < 6 && dz > -10) {
      const u = clamp((t - T_HIT) / 0.5);
      const k = 1 - Math.abs(dz + 2) / 10;
      r.rotation.z = -1.3 * u * k;
      r.position.x += 2.5 * u * k;
      r.position.y = -0.5 * u * k;
    }
  }
}

function updateFx(t, cam) {
  // neige autour de la caméra
  const p = snowGeo.attributes.position.array;
  for (let i = 0; i < SNOW; i++) {
    const bx = snowBase[i * 3], by = snowBase[i * 3 + 1], bz = snowBase[i * 3 + 2];
    let y = ((by - t * 1.3) % 30 + 30) % 30;
    const x = bx + Math.sin(t * 0.7 + i) * 0.6 + t * 0.8;
    p[i * 3] = cam.x + ((x - cam.x) % 60 + 90) % 60 - 30;
    p[i * 3 + 1] = cam.y + y - 15;
    p[i * 3 + 2] = cam.z + ((bz - cam.z) % 60 + 90) % 60 - 30;
  }
  snowGeo.attributes.position.needsUpdate = true;
  // étincelles d'impact
  const sp = sparkGeo.attributes.position.array;
  const a = t - T_HIT;
  const hx = roadX(Z_HIT) + RAIL_D, hz = Z_HIT;
  for (let i = 0; i < SP; i++) {
    const [vx, vy, vz, r] = sparkDir[i];
    const tt = a - r * 0.15;
    if (tt < 0 || tt > 0.9) { sp[i * 3 + 1] = -999; continue; }
    sp[i * 3] = hx + vx * tt; sp[i * 3 + 1] = 0.7 + vy * tt - 4.9 * tt * tt; sp[i * 3 + 2] = hz + vz * tt;
  }
  sparkGeo.attributes.position.needsUpdate = true;
  impactFlash.position.set(hx, 1, hz);
  impactFlash.intensity = a > 0 && a < 0.6 ? 60 * (1 - a / 0.6) : 0;
}

// ---------- plans ----------
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
function shot(t, s) {
  const cp = s.pos;
  let pos, look, fov = 40;
  if (t < 6) {                                   // 1. le paysage
    const u = t / 6;
    pos = v3(220 - 40 * u, 75 - 10 * u, 140 - 80 * u);
    look = v3(roadX(cp.z), 0, cp.z - 60).lerp(v3(-50, -10, -300), 0.4);
    fov = 38;
  } else if (t < 10.5) {                         // 2. au bord de la route, la voiture passe
    const zc = carZ(8.3);
    pos = v3(roadX(zc) - 6.5, 1.1, zc - 4);
    look = cp.clone().add(v3(0, 0.8, 0));
    fov = 32;
  } else if (t < 14) {                           // 3. de trois-quarts arrière, ravin en contrebas
    const fwd = v3(Math.sin(s.yaw), 0, Math.cos(s.yaw)), right = v3(-fwd.z, 0, fwd.x);
    const u = (t - 10.5) / 3.5;
    pos = cp.clone().addScaledVector(fwd, -9 + u * 2).addScaledVector(right, -4 - u * 2).add(v3(0, 3.2 - u, 0));
    look = cp.clone().addScaledVector(fwd, 12).add(v3(0, 0.5, 0));
    fov = 45;
  } else if (t < T_SWERVE) {                     // 4. capot : le cerf dans les phares
    const fwd = v3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    pos = cp.clone().add(fwd.clone().multiplyScalar(0.9)).add(v3(0, 1.3, 0));
    look = pos.clone().add(fwd.multiplyScalar(30)).add(v3(0, -0.6, 0));
    fov = THREE.MathUtils.lerp(55, 28, smooth((t - T_SEE + 0.3) / 0.8));
    pos.x += Math.sin(t * 40) * 0.01;
  } else if (t < T_HIT + 0.9) {                  // 5. l'embardée, plan large latéral
    const zc = Z_HIT + 6;
    pos = v3(roadX(zc - 16) + 13, -7, zc - 16);
    look = cp.clone().add(v3(0, 0.6, 0));
    fov = 36;
  } else if (t < 24) {                           // 6. la chute, depuis le bas de la pente
    const zc = Z_HIT - 18;
    pos = v3(roadX(zc) + 46, -24, zc - 22);
    look = cp.clone().lerp(v3(roadX(zc) + 30, -26, zc), smooth((t - 22) / 2));
    fov = 34;
  } else if (t < 27.5) {                         // 7. l'épave
    const u = (t - 24) / 3.5;
    const off = v3(-6 + u * 1.5, 0.5, 5 - u * 1.2);
    pos = cp.clone().add(off);
    pos.y = Math.max(height(pos.x, pos.z), -29.5) + 0.9;
    look = cp.clone().add(v3(0, 0.5, 0));
    fov = 32;
  } else {                                        // 8. le cerf, la route, le silence
    const tz = Z_HIT - 2;
    pos = v3(roadX(tz) + 11, -4.5, tz - 7);
    look = v3(roadX(tz) + 4, 1.4, tz);
    fov = 30;
  }
  camera.position.copy(pos); camera.fov = fov; camera.updateProjectionMatrix();
  camera.lookAt(look);
  // secousse à l'impact
  if (t > T_HIT && t < T_HIT + 0.6) { const k = (1 - (t - T_HIT) / 0.6) * 0.03; camera.rotation.z += Math.sin(t * 90) * k; camera.rotation.x += Math.cos(t * 77) * k; }
}

// fondus
const fade = document.createElement('div');
document.body.appendChild(fade);
function fadeLevel(t) {
  if (t < 1.2) return 1 - t / 1.2;
  if (t > 28.4) return clamp((t - 28.4) / 1.5);
  if (t > T_HIT + 0.85 && t < T_HIT + 0.95) return 0;
  return 0;
}
const fadeScene = new THREE.Scene();
const fadeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fadeMat = new THREE.MeshBasicMaterial({ color: 0, transparent: true, depthTest: false });
fadeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fadeMat));
renderer.autoClear = false;

window.renderAt = t => {
  const s = placeCar(t);
  placeDeer(t);
  placeRails(t);
  shot(t, s);
  updateFx(t, camera.position);
  renderer.clear();
  renderer.render(scene, camera);
  fadeMat.opacity = fadeLevel(t);
  if (fadeMat.opacity > 0) renderer.render(fadeScene, fadeCam);
};
window.ready = true;

if (!location.search.includes('capture')) {
  const t0 = performance.now();
  const loop = () => { window.renderAt(((performance.now() - t0) / 1000) % 30); requestAnimationFrame(loop); };
  loop();
}
