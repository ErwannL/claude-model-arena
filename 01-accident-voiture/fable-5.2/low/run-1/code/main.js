// L'écart — cinématique 3D de 30 s, entièrement procédurale (three.js).
// Tout est généré par ce fichier : terrain, forêt, voiture, cerf, neige, lumière.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 1920, H = 1080, FPS = 30, DURATION = 30;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- hasard déterministe et bruit ----------
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v); }
function fbm(x, y, o = 4) { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); a *= .5; f *= 2.03; } return s; }

// ---------- route et trajectoire ----------
const roadCurve = new THREE.CatmullRomCurve3([[-400, 160], [-330, 120], [-270, 60], [-200, 70], [-140, 20], [-90, -30], [-40, -20], [0, 0], [30, -6], [55, -22], [75, -45], [100, -60], [160, -70], [240, -40], [330, -60]].map(p => V3(p[0], 0, p[1])), false, 'centripetal');
roadCurve.arcLengthDivisions = 3000;
const roadS = roadCurve.getSpacedPoints(420);
function distRoad(x, z) { let m = 1e9; for (let i = 0; i < roadS.length; i++) { const dx = roadS[i].x - x, dz = roadS[i].z - z, d = dx * dx + dz * dz; if (d < m) m = d; } return Math.sqrt(m); }
function ground(x, z, dr) {
  if (dr === undefined) dr = distRoad(x, z);
  const low = 6 * Math.sin(x * .011 + 1) * Math.cos(z * .013) + 3 * Math.sin(x * .023 + z * .017);
  const w = sstep(14, 45, dr);
  const m = Math.pow(sstep(40, 300, dr), 1.3) * (50 + 80 * fbm(x * .006 + 3, z * .006 + 7));
  return low + w * (fbm(x * .05, z * .05) - .5) * 5 + m;
}
const TREE = V3(36.9, 0, 8.9); TREE.y = ground(TREE.x, TREE.z);
let kO = 0; { let m = 1e9; roadS.forEach((p, i) => { const d = p.lengthSq(); if (d < m) { m = d; kO = i; } }); }
const carPts = []; for (let i = 0; i < kO - 1; i += 3) carPts.push(roadS[i].clone());
carPts.push(V3(0, 0, 0), V3(12, 0, 2.2), V3(22, 0, 4.4), V3(30, 0, 6.8), V3(34.4, 0, 8.3));
const carCurve = new THREE.CatmullRomCurve3(carPts, false, 'centripetal'); carCurve.arcLengthDivisions = 4000;
const D = carCurve.getLength();
const V0 = 16, TB = -1.6, V1 = 7, DB = (V0 + V1) / 2 * -TB;
function carDist(tau) {
  if (tau < TB) return D - DB - V0 * (TB - tau);
  if (tau < 0) { const u = tau - TB; return D - DB + V0 * u + .5 * ((V1 - V0) / -TB) * u * u; }
  return D - .28 * (1 - Math.exp(-8 * tau));
}
function pathAt(d) {
  const u = clamp(d / D, 0, 1), p = carCurve.getPointAt(u), t = carCurve.getTangentAt(u);
  p.y = ground(p.x, p.z); t.y = 0; t.normalize(); return { p, f: t, l: V3(t.z, 0, -t.x) };
}
function distSwerve(x, z) { let m = 1e9; for (let d = D - 45; d <= D; d += 1.5) { const p = carCurve.getPointAt(d / D); m = Math.min(m, Math.hypot(p.x - x, p.z - z)); } return m; }

// ---------- rendu ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const FOG = new THREE.Color(0x4a5f8f);
scene.fog = new THREE.FogExp2(FOG, .0052);
const camera = new THREE.PerspectiveCamera(35, W / H, .1, 2500);

const hemi = new THREE.HemisphereLight(0x6f8fd8, 0x27304d, 1.15); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa9bcff, .9); moon.position.set(-.5, .7, -.6); scene.add(moon);

// ciel
{
  const g = new THREE.SphereGeometry(2000, 32, 20);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { fog: { value: FOG } },
    vertexShader: `varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 d; uniform vec3 fog;
      float h(vec3 p){ return fract(sin(dot(floor(p),vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){ float y=max(d.y,0.); vec3 top=vec3(.012,.025,.075), mid=vec3(.05,.10,.25);
        vec3 c=mix(fog,mid,smoothstep(0.,.22,y)); c=mix(c,top,smoothstep(.15,.8,y));
        float west=max(dot(normalize(d.xz),normalize(vec2(1.,-.25))),0.);
        c+=vec3(.55,.24,.16)*pow(west,5.)*exp(-y*11.)*.55;
        vec3 sp=d*260.; float s=step(.9965,h(sp))*smoothstep(.12,.5,y); c+=vec3(.9,.95,1.)*s*(.5+h(sp+7.));
        vec3 md=normalize(vec3(-.5,.42,-.6)); float a=dot(d,md);
        c+=vec3(1.3,1.35,1.5)*smoothstep(.99965,.9998,a)+vec3(.25,.3,.45)*pow(max(a,0.),900.);
        gl_FragColor=vec4(c,1.); }`
  });
  scene.add(new THREE.Mesh(g, m));
}

// terrain
{
  const g0 = new THREE.PlaneGeometry(800, 600, 266, 200); g0.rotateX(-Math.PI / 2); g0.translate(-50, 0, 0);
  const p0 = g0.attributes.position;
  for (let i = 0; i < p0.count; i++) p0.setY(i, ground(p0.getX(i), p0.getZ(i)));
  const g = g0.toNonIndexed(); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const ny = n.getY(i), r = hash2(i, 5), rock = sstep(.78, .6, ny);
    const s = .86 + .1 * r, col = [lerp(s * .93, .23, rock), lerp(s * .96, .25, rock), lerp(s, .31, rock)];
    for (let k = 0; k < 3; k++) c.set(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));
}

// route : neige tassée, deux ornières
{
  const off = [-3.3, -2.3, -1.05, -.74, -.43, 0, .43, .74, 1.05, 2.3, 3.3];
  const cs = [[.84, .87, .93], [.62, .66, .76], [.56, .6, .7], [.2, .22, .29], [.56, .6, .7], [.7, .74, .83], [.56, .6, .7], [.2, .22, .29], [.56, .6, .7], [.62, .66, .76], [.84, .87, .93]];
  const N = 900, pos = [], col = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, q = roadCurve.getPointAt(u), t = roadCurve.getTangentAt(u), lx = t.z, lz = -t.x;
    off.forEach((o, k) => { const x = q.x + lx * o, z = q.z + lz * o; pos.push(x, ground(x, z) + .035 - Math.abs(o) * .004, z); col.push(...cs[k]); });
    if (i < N) for (let k = 0; k < off.length - 1; k++) { const a = i * off.length + k, b = a + off.length; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // balises
  const pg = mergeGeometries([tint(new THREE.BoxGeometry(.09, 1.0, .09).translate(0, .5, 0), 0x1a1c24), tint(new THREE.BoxGeometry(.11, .16, .11).translate(0, .95, 0), 0xff7a1a)]);
  const L = roadCurve.getLength(), n = Math.floor(L / 24), im = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ vertexColors: true }), n * 2), M = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const u = (i + .5) / n, q = roadCurve.getPointAt(u), t = roadCurve.getTangentAt(u); for (const s of [-1, 1]) { const x = q.x + t.z * 3.9 * s, z = q.z - t.x * 3.9 * s; M.makeTranslation(x, ground(x, z), z); im.setMatrixAt(i * 2 + (s > 0), M); } }
  scene.add(im);
}
function tint(g, hex) { const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }

// sapins
function pineParts() {
  const green = [], snow = [];
  green.push(tint(new THREE.CylinderGeometry(.16, .22, 1.4, 6).translate(0, .7, 0), 0x2a1c14));
  const tiers = [[1.7, 1.9, 1.0], [1.4, 1.7, 2.0], [1.08, 1.5, 3.0], [.75, 1.4, 3.95], [.42, 1.2, 4.8]];
  tiers.forEach(([r, h, y], i) => {
    green.push(tint(new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0).rotateY(i * .5), 0x12301f));
    snow.push(tint(new THREE.ConeGeometry(r * .8, h * .74, 7).translate(0, y + h * .63 + .1, 0).rotateY(i * .5), 0xe9eef8));
  });
  return { green: mergeGeometries(green), snow: mergeGeometries(snow), tiers };
}
const PP = pineParts();
{
  const g = mergeGeometries([PP.green, PP.snow]).toNonIndexed(); g.computeVertexNormals();
  const R = rng(7), list = [];
  for (let i = 0; i < 16000 && list.length < 3600; i++) {
    const x = -445 + R() * 790, z = -295 + R() * 590, s = 1.25 + R() * 1.5, ry = R() * 6.28, cv = .8 + R() * .4;
    const dr = distRoad(x, z); if (dr < 7.5) continue;
    if (fbm(x * .012 + 9, z * .012) < .5 && dr > 22) continue; if (dr < 22 && R() < .45) continue;
    if (Math.hypot(x - TREE.x, z - TREE.z) < 6 || distSwerve(x, z) < 5) continue;
    if (x > 18 && x < 34 && z < -8 && z > -40 && Math.abs(x - 26) < 4) continue; if (x > 17 && x < 35 && z > -12 && z < 6.5) continue; if (x > 37 && x < 48 && z > -2 && z < 8) continue; // passage du cerf
    const y = ground(x, z, dr); if (y > 75) continue;
    list.push([x, y, z, s, ry, cv]);
  }
  const im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((t, i) => { o.position.set(t[0], t[1] - .2, t[2]); o.scale.set(t[3], t[3] * (.9 + .25 * hash2(i, 3)), t[3]); o.rotation.y = t[4]; o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setScalar(t[5])); });
  scene.add(im);
}
// l'arbre de l'accident
const TS = 2.7;
const bigTree = new THREE.Group(); bigTree.position.copy(TREE); bigTree.position.y -= .2; bigTree.scale.setScalar(TS);
const flatL = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
bigTree.add(new THREE.Mesh(PP.green, flatL()));
const bigSnow = new THREE.Mesh(PP.snow, flatL()); bigTree.add(bigSnow); scene.add(bigTree);

// ---------- voiture ----------
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .55, metalness: .1, flatShading: true, ...o });
const car = new THREE.Group(); car.rotation.order = 'YZX'; scene.add(car);
const carB = new THREE.Group(); car.add(carB);
const RED = 0xb3261e;
{
  const sh = new THREE.Shape(); [[-2, .36], [-2, .92], [-1.78, 1.43], [.22, 1.46], [.8, .98], [1.9, .9], [2, .72], [2, .36]].forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]));
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.6, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 1 }).translate(0, 0, -.8), mat(RED));
  carB.add(body);
  const glass = new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: .2, emissive: 0xffb060, emissiveIntensity: .1 });
  const ws = new THREE.Shape(); [[-1.62, 1.0], [-1.52, 1.36], [.16, 1.39], [.6, 1.0]].forEach((p, i) => i ? ws.lineTo(p[0], p[1]) : ws.moveTo(p[0], p[1]));
  carB.add(new THREE.Mesh(new THREE.ExtrudeGeometry(ws, { depth: 1.69, bevelEnabled: false }).translate(0, 0, -.845), glass));
  for (const x of [-.55, -1.6 + .5]) carB.add(new THREE.Mesh(new THREE.BoxGeometry(.09, .42, 1.71).translate(x, 1.19, 0), mat(RED)));
  const quad = (a, b, w) => { const g = new THREE.BufferGeometry(); const e = .02; g.setAttribute('position', new THREE.Float32BufferAttribute([a[0] + e, a[1] + e, -w, a[0] + e, a[1] + e, w, b[0] + e, b[1] + e, w, b[0] + e, b[1] + e, -w], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: .2, emissive: 0xffb060, emissiveIntensity: .1, side: THREE.DoubleSide })); };
  carB.add(quad([.74, 1.03], [.27, 1.42], .7));
  const rq = quad([-1.83, 1.38], [-1.99, 1.0], .66); rq.position.x = -.045; carB.add(rq);
  const dark = mat(0x101114, { roughness: .9 }), chrome = mat(0x9aa0aa, { metalness: .7, roughness: .3 });
  car.wheels = [];
  for (const x of [-1.25, 1.28]) for (const z of [-.76, .76]) {
    const w = new THREE.Group(); w.position.set(x, .33, z);
    w.add(new THREE.Mesh(new THREE.CylinderGeometry(.33, .33, .2, 14).rotateX(Math.PI / 2), dark));
    w.add(new THREE.Mesh(new THREE.CylinderGeometry(.17, .17, .22, 6).rotateX(Math.PI / 2), chrome));
    car.add(w); car.wheels.push(w);
  }
  carB.add(new THREE.Mesh(new THREE.BoxGeometry(.12, .14, 1.72).translate(-2.03, .45, 0), chrome));
  car.bumper = new THREE.Mesh(new THREE.BoxGeometry(.12, .14, 1.72), chrome); car.bumper.position.set(2.03, .45, 0); carB.add(car.bumper);
  carB.add(new THREE.Mesh(new THREE.BoxGeometry(.04, .2, .9).translate(2.02, .68, 0), dark));
  car.hood = new THREE.Group(); car.hood.position.set(.84, .955, 0);
  car.hood.add(new THREE.Mesh(new THREE.BoxGeometry(1.05, .04, 1.56).translate(.53, 0, 0), mat(RED))); car.hood.rotation.z = -.07; carB.add(car.hood);
  car.lampM = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0xffffff }));
  [-.56, .56].forEach((z, i) => carB.add(new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .05, 12).rotateZ(Math.PI / 2).translate(2.02, .7, z), car.lampM[i])));
  car.tailM = new THREE.MeshBasicMaterial({ color: 0xff2010 });
  for (const z of [-.6, .6]) carB.add(new THREE.Mesh(new THREE.BoxGeometry(.05, .14, .3).translate(-2.02, .8, z), car.tailM));
  car.hazM = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (const x of [-2.02, 2.02]) for (const z of [-.74, .74]) carB.add(new THREE.Mesh(new THREE.BoxGeometry(.06, .1, .12).translate(x, .62 + (x < 0 ? .3 : 0), z), car.hazM));
  // galerie + sapin de Noël
  for (const x of [-1.2, -.1]) carB.add(new THREE.Mesh(new THREE.BoxGeometry(.05, .05, 1.5).translate(x, 1.53, 0), dark));
  car.xmas = new THREE.Group();
  car.xmas.add(new THREE.Mesh(new THREE.ConeGeometry(.42, 2.5, 7).rotateZ(Math.PI / 2).translate(-.45, 1.83, 0), mat(0x1c4a2c, { roughness: .95 })));
  car.xmas.add(new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .5, 5).rotateZ(Math.PI / 2).translate(.95, 1.83, 0), mat(0x3a281c)));
  for (const x of [-1.2, -.1]) car.xmas.add(new THREE.Mesh(new THREE.TorusGeometry(.3 + (x < -.5 ? .08 : -.06), .018, 4, 10).rotateY(Math.PI / 2).translate(x, 1.8, 0), mat(0xd8c9a0)));
  carB.add(car.xmas);
  // phares
  car.spots = [-.56, .56].map(z => { const s = new THREE.SpotLight(0xffe2b0, 0, 75, .5, .7, 1.6); s.position.set(1.95, .72, z); s.target.position.set(12, .1, z * 1.6); car.add(s, s.target); return s; });
  const cg = new THREE.ConeGeometry(5.2, 30, 28, 1, true).translate(0, -15, 0).rotateZ(Math.PI / 2);
  car.cones = [-.56, .56].map(z => {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { k: { value: 1 } },
      vertexShader: `varying float vx; varying vec3 vn, vp; void main(){ vx=position.x/30.; vn=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vp=mv.xyz; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vx; varying vec3 vn, vp; uniform float k; void main(){ float e=pow(abs(dot(normalize(vn),normalize(-vp))),2.2); float a=pow(1.-vx,2.4)*e*k*.045*smoothstep(0.,.03,vx); gl_FragColor=vec4(vec3(1.,.86,.62)*a,1.); }` });
    const c = new THREE.Mesh(cg, m); c.position.set(2.03, .7, z); c.rotation.z = -.035; car.add(c); return c;
  });
  car.tailL = new THREE.PointLight(0xff2a10, 0, 14, 1.6); car.tailL.position.set(-2.3, .8, 0); car.add(car.tailL);
  car.hazL = new THREE.PointLight(0xff8a1a, 0, 26, 1.5); car.hazL.position.set(0, 1.9, 0); car.add(car.hazL);
}

// traces de pneus
const tracks = (() => {
  const pos = [], idx = [], STEP = .5; let n = 0;
  for (let d = 0; d <= D; d += STEP, n++) {
    const { p, f, l } = pathAt(d);
    for (const s of [-.74, .74]) for (const e of [-.13, .13]) { const x = p.x + l.x * (s + e) - f.x * 1.25, z = p.z + l.z * (s + e) - f.z * 1.25; pos.push(x, ground(x, z) + .06, z); }
    if (n > 0) { const a = (n - 1) * 4, b = n * 4; idx.push(a, a + 1, b, a + 1, b + 1, b, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x2a3350, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.frustumCulled = false; scene.add(m);
  return { set(d) { g.setDrawRange(0, Math.max(0, Math.floor((d) / STEP)) * 12); } };
})();

// ---------- cerf ----------
const deer = new THREE.Group(); scene.add(deer);
{
  const fur = mat(0x8a6244, { roughness: 1, emissive: 0x2a1c12, emissiveIntensity: .5 }), pale = mat(0xd8c7ae, { roughness: 1 }), dk = mat(0x2a1d15, { roughness: 1 });
  const B = (w, h, d, x, y, z, m = fur) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), m);
  deer.add(B(1.25, .5, .42, 0, 1.08, 0), B(.5, .56, .46, .42, 1.1, 0), B(.12, .3, .3, -.66, 1.14, 0, pale), B(.1, .16, .1, -.7, 1.3, 0, pale));
  deer.legs = [[.5, -.14], [.5, .14], [-.5, -.14], [-.5, .14]].map(([x, z]) => { const g = new THREE.Group(); g.position.set(x, .9, z); g.add(B(.1, .5, .1, 0, -.22, 0), B(.07, .5, .07, 0, -.66, 0, dk)); deer.add(g); return g; });
  deer.neck = new THREE.Group(); deer.neck.position.set(.6, 1.25, 0);
  const nk = B(.22, .7, .24, 0, .3, 0); nk.rotation.z = -.45; deer.neck.add(nk);
  deer.head = new THREE.Group(); deer.head.position.set(.3, .62, 0);
  deer.head.add(B(.26, .22, .22, .04, 0, 0), B(.2, .13, .14, .24, -.04, 0), B(.05, .06, .1, .34, -.02, 0, dk));
  for (const s of [-1, 1]) {
    const ear = B(.05, .16, .1, -.06, .15, s * .15); ear.rotation.x = s * .5; deer.head.add(ear);
    const a = new THREE.Group(); a.position.set(-.04, .1, s * .07); a.rotation.x = s * .4; a.rotation.z = .25;
    const C = (len, x, y, rz) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.014, .022, len, 4).translate(0, len / 2, 0), pale); m.position.set(x, y, 0); m.rotation.z = rz; return m; };
    a.add(C(.55, 0, 0, .2), C(.25, -.03, .2, -.9), C(.24, -.07, .36, -.7), C(.2, -.1, .5, -.5)); deer.head.add(a);
  }
  deer.neck.add(deer.head); deer.add(deer.neck);
}
// ---------- silhouette ----------
const person = new THREE.Group(); scene.add(person);
{
  person.add(new THREE.Mesh(new THREE.CylinderGeometry(.2, .27, .85, 7).translate(0, 1.07, 0), mat(0xd9a033, { roughness: 1 })));
  for (const z of [-.1, .1]) person.add(new THREE.Mesh(new THREE.BoxGeometry(.14, .68, .14).translate(0, .34, z), mat(0x1b2030)));
  person.add(new THREE.Mesh(new THREE.SphereGeometry(.13, 8, 6).translate(0, 1.64, 0), mat(0xe0b090)));
  person.add(new THREE.Mesh(new THREE.SphereGeometry(.145, 8, 5, 0, 6.3, 0, 1.5).translate(0, 1.67, 0), mat(0xb3261e)));
  person.add(new THREE.Mesh(new THREE.CylinderGeometry(.16, .18, .1, 7).translate(0, 1.5, 0), mat(0xe9eef8)));
}

// ---------- neige ----------
const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
function flakeLayer(n, S, SY, size, seed) {
  const R = rng(seed), base = new Float32Array(n * 4); for (let i = 0; i < n; i++) base.set([R() * S, R() * SY, R() * S, R()], i * 4);
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, map: dot, transparent: true, depthWrite: false, vertexColors: true, sizeAttenuation: true, fog: true })); pts.frustumCulled = false; scene.add(pts);
  const mod = (a, m) => ((a % m) + m) % m;
  return (T, cam, lamp, dir, I) => {
    for (let i = 0; i < n; i++) {
      const r = base[i * 4 + 3], sp = 1.1 + r * .9;
      const x = mod(base[i * 4] + T * 1.3 + Math.sin(T * .7 + r * 40) * .35 - cam.x, S) - S / 2 + cam.x;
      const y = mod(base[i * 4 + 1] - T * sp - cam.y, SY) - SY / 2 + cam.y;
      const z = mod(base[i * 4 + 2] + T * .5 + Math.cos(T * .6 + r * 31) * .35 - cam.z, S) - S / 2 + cam.z;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      let b = 0; if (I > 0) { const vx = x - lamp.x, vy = y - lamp.y, vz = z - lamp.z, al = vx * dir.x + vy * dir.y + vz * dir.z; if (al > .3 && al < 34) { const rad = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - al * al)), cr = al * .2 + .75; if (rad < cr) b = (1 - rad / cr) * (1 - al / 34) * I; } }
      col[i * 3] = .62 + b * 3.2; col[i * 3 + 1] = .7 + b * 2.7; col[i * 3 + 2] = .9 + b * 1.9;
    }
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
  };
}
const flakes = [flakeLayer(7000, 34, 22, .075, 1), flakeLayer(9000, 130, 60, .2, 2)];

// neige qui tombe de l'arbre
const dump = (() => {
  const n = 3200, R = rng(11), src = [], g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const t = PP.tiers[Math.floor(R() * 5)], a = R() * 6.28, rr = Math.sqrt(R()) * t[0] * .85 * TS; src.push({ x: TREE.x + Math.cos(a) * rr, z: TREE.z + Math.sin(a) * rr, y: TREE.y + (t[2] + t[1] * .5 * (1 - rr / (t[0] * TS)) + .3) * TS, d: .04 + R() * .55 + (t[2] / 5) * .25, a, k: R() }); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: .3, map: dot, color: 0xb9c6e4, transparent: true, depthWrite: false, alphaTest: .05 })); pts.frustumCulled = false; scene.add(pts);
  return (tau, cp, cf) => {
    pts.visible = tau > 0;
    for (let i = 0; i < n; i++) {
      const s = src[i], u = Math.max(0, tau - s.d), sp = Math.min(u, 1.2) * (.5 + s.k);
      const x = s.x + Math.cos(s.a) * sp, z = s.z + Math.sin(s.a) * sp; let fl = ground(x, z, 12) + .08;
      const rx = x - cp.x, rz = z - cp.z, lx = rx * cf.x + rz * cf.z, lz = rx * cf.z - rz * cf.x;
      if (Math.abs(lx) < 2 && Math.abs(lz) < .85) fl = cp.y + (lx > .75 ? 1.0 : lx > -1.8 ? 1.52 : 1.0);
      pos[i * 3] = x; pos[i * 3 + 1] = Math.max(fl, s.y - 4.9 * u * u); pos[i * 3 + 2] = z;
    }
    g.attributes.position.needsUpdate = true;
  };
})();
const mounds = []; { const R = rng(5), m = new THREE.MeshLambertMaterial({ color: 0xe6ecf7, flatShading: true }); for (let i = 0; i < 9; i++) { const o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), m); o.userData = { lx: i < 3 ? 1.3 + R() * .5 : i < 5 ? -.4 + R() : 1 + R() * 3.5, lz: i < 5 ? (R() - .5) * 1.0 : (R() < .5 ? -1 : 1) * (1.2 + R() * 1.6), top: i < 3 ? .98 : i < 5 ? 1.5 : 0, s: [.5 + R() * .35, .16 + R() * .12, .45 + R() * .3] }; if (i >= 5) o.userData.s = [.9 + R(), .25 + R() * .2, .8 + R()]; scene.add(o); mounds.push(o); } }
const steam = []; { for (let i = 0; i < 22; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xaab6d6, transparent: true, depthWrite: false, opacity: 0 })); scene.add(s); steam.push(s); } }

// ---------- post-traitement ----------
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), .5, .6, .95));
composer.addPass(new OutputPass());
const fin = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uFade: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT, uFade; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7))+uT*91.7)*43758.5453); }
    void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; vec2 q=vUv-.5; q.x*=1.2;
      c*=1.-smoothstep(.28,.85,length(q))*.6; c+= (h(gl_FragCoord.xy)-.5)*.035;
      c=mix(c,c*vec3(.96,1.,1.06),.5); c*=uFade;
      if(abs(vUv.y-.5)>.5*(16./9.)/2.39) c=vec3(0.);
      gl_FragColor=vec4(c,1.); }`
});
composer.addPass(fin);

// ---------- mise en scène ----------
const DEER0 = V3(23.5, 0, -3.0);
const SHOTS = [
  { a: 0, b: 5.5, tau: t => -25.6 + t * .95 },
  { a: 5.5, b: 10.6, tau: t => -14 + (t - 5.5) * .95 },
  { a: 10.6, b: 13.6, tau: t => -4.75 + (t - 10.6) },
  { a: 13.6, b: 16.5, tau: t => -1.95 + (t - 13.6) * .6 },
  { a: 16.5, b: 19.6, tau: t => -.3 + (t - 16.5) * .42 },
  { a: 19.6, b: 24, tau: t => 4 + (t - 19.6) },
  { a: 24, b: 30.01, tau: t => 14 + (t - 24) },
];
const hazardOn = tau => tau > 1.5 && Math.floor((tau - 1.5) / .42) % 2 === 0;
const tmp = V3(0, 0, 0), look = V3(0, 0, 0);
const titleEl = document.getElementById('title');

function carState(tau) {
  const d = carDist(tau), s = pathAt(d);
  const slide = .34 * sstep(-1.35, -.35, tau) * (1 - .25 * sstep(0, .2, tau));
  const yaw = Math.atan2(-s.f.z, s.f.x) + slide;
  const e = .8, pa = ground(s.p.x + s.f.x * e, s.p.z + s.f.z * e), pb = ground(s.p.x - s.f.x * e, s.p.z - s.f.z * e);
  return { d, ...s, yaw, pitch: Math.atan2(pa - pb, 2 * e), fw: V3(Math.cos(yaw), 0, -Math.sin(yaw)) };
}

function frame(i) {
  const t = i / FPS, si = SHOTS.findIndex(s => t >= s.a && t < s.b), S = SHOTS[si], tau = S.tau(t), u = (t - S.a) / (S.b - S.a);
  const cs = carState(tau), cp = cs.p;
  // voiture
  car.position.copy(cp);
  const hit = tau > 0 ? Math.exp(-5 * tau) : 0;
  car.rotation.set(0, cs.yaw, cs.pitch - .05 * sstep(TB, TB + .3, tau) * (tau < 0 ? 1 : 0) - .09 * hit * Math.cos(tau * 14) - .025 * sstep(0, .2, tau));
  carB.rotation.x = .05 * sstep(-1.3, -.5, tau) * (tau < 0 ? 1 : Math.exp(-4 * tau));
  car.wheels.forEach(w => w.rotation.z = -cs.d / .33);
  car.hood.rotation.z = -.07 + .42 * sstep(0, .16, tau);
  car.bumper.rotation.y = .12 * sstep(0, .1, tau); car.bumper.position.x = 2.03 - .1 * sstep(0, .1, tau);
  car.xmas.position.x = .55 * sstep(0, .22, tau); car.xmas.rotation.y = .12 * sstep(0, .22, tau);
  const flick = tau < 0 ? 1 : tau < .7 ? (hash2(Math.floor(tau * 40), 3) > .45 ? .8 : .05) * (1 - tau / .7) : 0;
  const lampI = [tau > 0 ? lerp(1, .3, sstep(0, .3, tau)) : 1, flick];
  car.spots.forEach((s, k) => s.intensity = 380 * lampI[k] * (si === 3 ? .4 : 1));
  car.cones.forEach((c, k) => { c.material.uniforms.k.value = lampI[k] * (si === 3 ? .1 : 1) * (1 - sstep(-.05, .1, tau)); c.visible = tau < .1; });
  car.lampM.forEach((m, k) => m.color.setRGB(5 * lampI[k] + .08, 4.4 * lampI[k] + .08, 3.2 * lampI[k] + .08));
  const brake = tau > TB && tau < 2.2, hz = hazardOn(tau);
  car.tailM.color.setRGB(brake ? 9 : 2.2, brake ? .9 : .2, .1); car.tailL.intensity = brake ? 40 : 7;
  car.hazM.color.setRGB(hz ? 10 : .1, hz ? 4.2 : .05, 0); car.hazL.intensity = hz ? 32 : 0;
  tracks.set(cs.d - 1);
  // arbre
  const sh = tau > 0 ? Math.exp(-2.2 * tau) * Math.sin(tau * 11) : 0;
  bigTree.rotation.z = -.035 * sh; bigTree.rotation.x = .02 * sh;
  bigSnow.scale.setScalar(1 - .97 * sstep(.05, .75, tau)); bigSnow.position.y = 3.2 * sstep(.05, .75, tau); bigSnow.visible = tau < .75;
  dump(tau, cp, cs.fw);
  const mg = sstep(.5, 1.5, tau);
  mounds.forEach(o => { const q = o.userData; o.visible = mg > 0; const x = cp.x + cs.fw.x * q.lx - cs.fw.z * -q.lz, z = cp.z + cs.fw.z * q.lx + cs.fw.x * -q.lz; o.position.set(x, (q.top ? cp.y + q.top : ground(x, z)) + .02, z); o.scale.set(q.s[0] * mg, q.s[1] * mg, q.s[2] * mg); o.rotation.y = cs.yaw; });
  steam.forEach((s, k) => { const ph = ((tau * .33 + k / steam.length) % 1), on = tau > .25 ? 1 : 0, r = hash2(k, 9) - .5; s.position.set(cp.x + cs.fw.x * 1.75 + r * .9 + ph * 1.2, cp.y + 1.0 + ph * 3.4, cp.z + cs.fw.z * 1.75 + (hash2(k, 4) - .5) * .9 + ph * .5); const sc = .5 + ph * 2.2; s.scale.set(sc, sc, 1); s.material.opacity = on * Math.sin(ph * Math.PI) * .2 * (1 - .5 * sstep(14, 20, tau)); });

  // cerf et silhouette
  let dp = DEER0.clone(), dyaw = Math.PI / 2, hyaw = 1.25, hpitch = 0, walk = 0;
  person.visible = si === 6;
  if (si <= 4) { hyaw = lerp(.1, 1.3, sstep(-3.9, -3.2, tau)); hpitch = -.5 * (1 - sstep(-4.2, -3.5, tau)); if (tau > -.9) { const j = sstep(-.9, -.2, tau); dp.z -= 3.2 * j; dp.x += .6 * j; dp.y += Math.sin(j * Math.PI) * .55; walk = j * 7; hyaw = 1.3 * (1 - j); } }
  else {
    const lt = t - 24, start = V3(27.6, 0, -2.2), tw = sstep(2.3, 3.4, lt), wd = Math.max(0, lt - 2.9) * 1.25 * sstep(2.9, 3.6, lt);
    dyaw = lerp(-1.05, Math.PI / 2 + .12, tw); dp.set(start.x - Math.sin(.12) * wd * 0 - .1 * wd, 0, start.z - wd);
    hyaw = si === 5 ? 0 : -.5 * (1 - sstep(1.9, 2.8, lt)) + .0; walk = wd * 4.2;
  }
  dp.y += ground(dp.x, dp.z); deer.position.copy(dp); deer.rotation.y = dyaw; deer.neck.rotation.y = hyaw; deer.neck.rotation.z = hpitch;
  deer.legs.forEach((l, k) => l.rotation.z = Math.sin(walk + (k === 0 || k === 3 ? 0 : Math.PI)) * .45 * Math.min(1, walk));
  const pl = V3(cs.fw.z, 0, -cs.fw.x); person.position.copy(cp).addScaledVector(pl, 1.75).addScaledVector(cs.fw, .1); person.position.y = ground(person.position.x, person.position.z);
  person.rotation.y = Math.atan2(-(dp.z - person.position.z), dp.x - person.position.x);

  // caméra
  camera.up.set(0, 1, 0); let fov = 35;
  if (si === 0) {
    const a0 = pathAt(carDist(-23) + 135); camera.position.copy(a0.p).addScaledVector(a0.l, -16 + u * 3); camera.position.y = a0.p.y + 30 - u * 3;
    look.copy(pathAt(carDist(lerp(-24.2, -21.2, u)) + 25).p); look.y += 9 - u * 3; fov = 30 - u * 2;
  } else if (si === 1) {
    camera.position.copy(cp).addScaledVector(cs.f, 6.5 - u * 4.5).addScaledVector(cs.l, 3.2 + u * 1.0); camera.position.y = ground(camera.position.x, camera.position.z) + .75 + u * .25;
    look.copy(cp).addScaledVector(cs.f, .6); look.y += .95; fov = 40;
  } else if (si === 2) {
    camera.position.set(31.5 - u * .8, 0, -6.6); camera.position.y = ground(31.5, -6.6) + 1.5; look.set(8, ground(8, -1) + 1.15, -1.2); fov = 30;
  } else if (si === 3) {
    camera.up.set(.25, 0, -1).normalize(); const x = 13 + u * 9; camera.position.set(x, cp.y + 27, 1.5); look.set(x, cp.y, 1.4); fov = 36;
  } else if (si === 4) {
    const k = hit * .16; camera.position.set(32 + k * Math.sin(tau * 90), TREE.y + 1.0 + k * Math.cos(tau * 70), -4.2 + u * .6); look.set(35.9, TREE.y + 2.6 + sstep(.1, 1, tau) * .8, 8.9); fov = 38;
  } else if (si === 5) {
    camera.position.set(37.2 - u * .5, TREE.y + 1.5, 15.2 - u * 1.2); look.set(35.4, TREE.y + 1.25, 8.4); fov = 36;
  } else {
    const e = sstep(0, 1, u); camera.position.set(lerp(24.6, 23.2, e), TREE.y + lerp(1.6, 5.4, e * e), lerp(-13.5, -18, e)); look.set(lerp(31.2, 33.5, e), TREE.y + lerp(.8, 2.6, e), lerp(4.5, 8, e)); fov = 29;
  }
  camera.fov = fov; camera.updateProjectionMatrix(); camera.lookAt(look);

  const T = si < 5 ? tau + si * 13.7 : tau + 80;
  const lamp = tmp.copy(cp).addScaledVector(cs.fw, 2.05); lamp.y += .7; const ldir = cs.fw.clone(); ldir.y = Math.sin(cs.pitch) - .03;
  flakes.forEach(f => f(T, camera.position, lamp, ldir, (lampI[0] + lampI[1]) * .5));

  fin.uniforms.uT.value = i; fin.uniforms.uFade.value = sstep(0, 1, t) * (1 - sstep(28.4, 29.7, t));
  titleEl.style.opacity = sstep(1.2, 2.2, t) * (1 - sstep(4.2, 5.1, t)) * .92;
  composer.render();
}
window.TOTAL = FPS * DURATION;
window.renderFrame = frame;
const q = new URLSearchParams(location.search);
if (q.has('play')) { const t0 = performance.now(); const loop = () => { frame(Math.floor((performance.now() - t0) / 1000 * FPS) % window.TOTAL); requestAnimationFrame(loop); }; loop(); }
else frame(+(q.get('f') || 0));
window.READY = true;
