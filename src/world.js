// Monde procédural : relief, route, glissières, forêt, ciel. Rien n'est importé : tout est calculé ici.
import * as THREE from '../vendor/three.module.min.js';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, y) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2; a *= 0.5; }
  return s;
}
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---- tracé de la route ----
const PTS = [[0, 0, -60], [0, 0, 40], [10, 1, 110], [40, 3, 170], [70, 5, 215], [76, 7, 280], [52, 10, 340],
  [10, 13, 392], [-30, 16, 445], [-42, 18, 540], [-40, 20, 640]];
export const curve = new THREE.CatmullRomCurve3(PTS.map(p => new THREE.Vector3(...p)), false, 'centripetal');
export const L = curve.getLength();
const NS = 1600;
const SX = new Float32Array(NS), SY = new Float32Array(NS), SZ = new Float32Array(NS), TX = new Float32Array(NS), TZ = new Float32Array(NS);
for (let i = 0; i < NS; i++) {
  const u = i / (NS - 1), p = curve.getPointAt(u), t = curve.getTangentAt(u);
  SX[i] = p.x; SY[i] = p.y; SZ[i] = p.z; TX[i] = t.x; TZ[i] = t.z;
}
const _t = new THREE.Vector3(), _p = new THREE.Vector3();
export function roadAt(s) { // position + tangent + droite (droite = côté falaise)
  const u = clamp(s / L, 0, 1);
  curve.getPointAt(u, _p); curve.getTangentAt(u, _t);
  const T = _t.clone(); const hl = Math.hypot(T.x, T.z);
  const R = new THREE.Vector3(-T.z / hl, 0, T.x / hl);
  return { p: _p.clone(), T, R };
}
export function roadPoint(s, lat, h = 0) {
  const r = roadAt(s); return r.p.addScaledVector(r.R, lat).add(new THREE.Vector3(0, h, 0));
}
export function nearest(x, z) {
  let best = 1e18, bi = 0;
  for (let i = 0; i < NS; i += 1) {
    const dx = x - SX[i], dz = z - SZ[i], d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; bi = i; }
  }
  const tl = Math.hypot(TX[bi], TZ[bi]);
  const rx = -TZ[bi] / tl, rz = TX[bi] / tl;
  const l = (x - SX[bi]) * rx + (z - SZ[bi]) * rz;
  return { d: Math.sqrt(best), l, y: SY[bi], i: bi, s: bi / (NS - 1) * L };
}

// ---- relief ----
const GX0 = -520, GZ0 = -260, GS = 3.5, GNX = 330, GNZ = 300;
const GH = new Float32Array(GNX * GNZ);
function terrainRaw(x, z) {
  const c = nearest(x, z);
  const n = fbm(x / 70, z / 70), far = fbm(x / 240 + 11, z / 240 + 7);
  let h;
  if (c.l < 0) h = c.y + sstep(5.5, 45, c.d) * (22 + 55 * far) + sstep(40, 420, c.d) * (240 * far * far + 70) + n * 6 * sstep(8, 40, c.d);
  else h = c.y - sstep(5.5, 36, c.d) * 32 + (n - 0.5) * 12 * sstep(10, 50, c.d) + sstep(90, 520, c.d) * (200 * far + 50);
  return mix(c.y - 0.3, h, sstep(4.4, 6.2, c.d));
}
for (let j = 0; j < GNZ; j++) for (let i = 0; i < GNX; i++) GH[j * GNX + i] = terrainRaw(GX0 + i * GS, GZ0 + j * GS);
export function H(x, z) {
  const fx = clamp((x - GX0) / GS, 0, GNX - 1.001), fz = clamp((z - GZ0) / GS, 0, GNZ - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = GH[j * GNX + i], b = GH[j * GNX + i + 1], c = GH[(j + 1) * GNX + i], d = GH[(j + 1) * GNX + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function Nrm(x, z, out = new THREE.Vector3()) {
  const e = 1.2;
  return out.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
}

function distSeg(x, z, c) { const dx = c.bx - c.ax, dz = c.bz - c.az, t = clamp(((x - c.ax) * dx + (z - c.az) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - c.ax - t * dx, z - c.az - t * dz); }
export function buildWorld(scene, clear) {
  const rnd = mulberry32(7);
  // terrain
  const geo = new THREE.PlaneGeometry((GNX - 1) * GS, (GNZ - 1) * GS, GNX - 1, GNZ - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let j = 0; j < GNZ; j++) for (let i = 0; i < GNX; i++) {
    const k = j * GNX + i;
    pos.setXYZ(k, GX0 + i * GS, GH[k], GZ0 + j * GS);
  }
  geo.computeVertexNormals();
  const nor = geo.attributes.normal, col = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k), ny = nor.getY(k);
    const rock = 1 - sstep(0.52, 0.8, ny);
    const m = fbm(x / 9, z / 9, 3);
    const sn = [0.80 + 0.06 * m, 0.86 + 0.05 * m, 0.98], rk = [0.30 + 0.1 * m, 0.28 + 0.08 * m, 0.31 + 0.08 * m];
    col[k * 3] = mix(sn[0], rk[0], rock); col[k * 3 + 1] = mix(sn[1], rk[1], rock); col[k * 3 + 2] = mix(sn[2], rk[2], rock);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }));
  scene.add(terrain);

  // route : ruban texturé
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#26282e'; g.fillRect(0, 0, 256, 512);
  const r2 = mulberry32(3);
  for (let i = 0; i < 9000; i++) { const v = 30 + r2() * 40; g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r2() * 0.4})`; g.fillRect(r2() * 256, r2() * 512, 1 + r2() * 2, 1 + r2() * 2); }
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(215,225,240,${0.06 + r2() * 0.12})`; g.beginPath(); g.ellipse(r2() * 256, r2() * 512, 4 + r2() * 14, 2 + r2() * 5, r2() * 3, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(230,230,225,.85)'; g.fillRect(14, 0, 5, 512); g.fillRect(237, 0, 5, 512);
  g.fillStyle = 'rgba(230,230,225,.8)'; g.fillRect(125, 20, 6, 190);
  const rtex = new THREE.CanvasTexture(cv); rtex.wrapT = THREE.RepeatWrapping; rtex.anisotropy = 8; rtex.colorSpace = THREE.SRGBColorSpace;
  const SEG = 700, HW = 3.6, rp = [], ru = [], ri = [];
  for (let i = 0; i <= SEG; i++) {
    const s = i / SEG * L, r = roadAt(s);
    for (const sd of [-1, 1]) {
      const q = r.p.clone().addScaledVector(r.R, sd * HW); rp.push(q.x, q.y + 0.06, q.z); ru.push(sd < 0 ? 0 : 1, s / 8);
    }
    if (i < SEG) { const a = i * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
  rg.setIndex(ri); rg.computeVertexNormals(); { const na = rg.attributes.normal; for (let i = 0; i < na.count; i++) if (na.getY(i) < 0) na.setXYZ(i, -na.getX(i), -na.getY(i), -na.getZ(i)); }
  const road = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: rtex, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  scene.add(road);

  // glissière : segments individuels (ceux près de l'impact sont animés)
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.5, metalness: 0.7 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 0.7, metalness: 0.4 });
  const snowCap = new THREE.MeshStandardMaterial({ color: 0xe8eefa, roughness: 1 });
  const rails = [];
  const RLAT = 4.5, SEGL = 4;
  for (let s = 40; s < L - 20; s += SEGL) {
    const r = roadAt(s + SEGL / 2), grp = new THREE.Group();
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, SEGL + 0.06), railMat); rail.position.y = 0.72;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, SEGL), snowCap); cap.position.y = 0.9;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), postMat); post.position.set(-0.1, 0.4, -SEGL / 2);
    grp.add(rail, cap, post);
    const base = r.p.clone().addScaledVector(r.R, RLAT);
    grp.position.copy(base); grp.rotation.y = Math.atan2(r.T.x, r.T.z);
    scene.add(grp);
    rails.push({ grp, s: s + SEGL / 2, base, R: r.R, T: r.T, rotY: grp.rotation.y });
  }

  // forêt : pins fusionnés en une seule géométrie instanciée
  const parts = [];
  const addCone = (rad, h, y, c) => { const cg = new THREE.ConeGeometry(rad, h, 7, 1).toNonIndexed(); cg.translate(0, y + h / 2, 0); parts.push({ g: cg, c }); };
  const tg = new THREE.CylinderGeometry(0.18, 0.28, 2, 5).toNonIndexed(); tg.translate(0, 1, 0); parts.push({ g: tg, c: [0.18, 0.12, 0.09], trunk: true });
  addCone(2.3, 4.2, 1.6, [0.05, 0.16, 0.12]); addCone(1.8, 3.6, 4.0, [0.06, 0.18, 0.13]); addCone(1.2, 3.2, 6.3, [0.07, 0.2, 0.15]);
  let nv = 0; for (const p of parts) nv += p.g.attributes.position.count;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), C = new Float32Array(nv * 3);
  let o = 0;
  for (const p of parts) {
    const pa = p.g.attributes.position, na = p.g.attributes.normal;
    for (let i = 0; i < pa.count; i++, o++) {
      P.set([pa.getX(i), pa.getY(i), pa.getZ(i)], o * 3); Nn.set([na.getX(i), na.getY(i), na.getZ(i)], o * 3);
      const sn = p.trunk ? 0 : sstep(0.0, 0.55, na.getY(i) + (pa.getY(i) % 1) * 0.0);
      C.set([mix(p.c[0], 0.82, sn * 0.85), mix(p.c[1], 0.88, sn * 0.85), mix(p.c[2], 0.97, sn * 0.85)], o * 3);
    }
  }
  const tgeo = new THREE.BufferGeometry();
  tgeo.setAttribute('position', new THREE.BufferAttribute(P, 3)); tgeo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); tgeo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  const trees = [];
  for (let tries = 0; tries < 26000 && trees.length < 5200; tries++) {
    const x = GX0 + 30 + rnd() * (GNX - 20) * GS * 0.92, z = GZ0 + 30 + rnd() * (GNZ - 20) * GS * 0.92;
    const c = nearest(x, z);
    if (c.d < 8.5 || c.d > 330) continue;
    if (clear && distSeg(x, z, clear) < clear.r) continue;
    if (c.l > 0 && c.d < 11) continue;
    const y = H(x, z), sl = Math.abs(H(x + 3, z) - y) + Math.abs(H(x, z + 3) - y);
    if (sl > 4.2 || y - c.y > 110) continue;
    const dens = fbm(x / 60 + 40, z / 60) ; if (rnd() > dens * 1.5) continue;
    trees.push([x, y - 0.3, z, 0.8 + rnd() * 1.0]);
  }
  const forest = new THREE.InstancedMesh(tgeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), trees.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), cc = new THREE.Color();
  trees.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28); sc.set(t[3] * 0.9, t[3] * (0.9 + rnd() * 0.5), t[3] * 0.9); ps.set(t[0], t[1], t[2]);
    M.compose(ps, q, sc); forest.setMatrixAt(i, M); const v = 0.8 + rnd() * 0.4; cc.setRGB(v, v, v); forest.setColorAt(i, cc);
  });
  scene.add(forest);

  // ciel
  const sunDir = new THREE.Vector3(0.18, 0.025, 1).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: sunDir } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vD; uniform vec3 sunDir;
      float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      void main(){ vec3 d=normalize(vD); float h=d.y;
        vec3 hor=vec3(.74,.50,.55), mid=vec3(.30,.27,.52), top=vec3(.035,.055,.17);
        vec3 c=mix(hor,mid,smoothstep(0.,.22,h)); c=mix(c,top,smoothstep(.12,.85,h));
        float s=max(dot(d,sunDir),0.);
        c+=vec3(1.,.48,.22)*pow(s,5.)*.75+vec3(1.,.72,.42)*pow(s,40.)*.9;
        c=mix(c,vec3(.52,.42,.55),smoothstep(0.,-.08,h));
        vec2 g=floor(vec2(atan(d.x,d.z)*220.,d.y*220.)); float st=step(.9965,h21(g))*smoothstep(.25,.6,h);
        c+=vec3(st)*.8; gl_FragColor=vec4(c,1.); }`
  }));
  sky.renderOrder = -10; scene.add(sky);
  return { terrain, road, rails, forest, sky, sunDir, RLAT };
}
