// Végétation et petits objets du décor : cyprès, pins parasols, chênes, haies, lavande,
// herbes folles, mas, montgolfières, oiseaux, nuages. Tout est instancié.
import * as THREE from 'three';
import { Kit, M, C, bevelBox, blob } from './kit.js';
import { G, patch } from './sky.js';
import { rng, hash1, hash2, smoothstep, fbm, noise2, lerp, clamp } from './util.js';
import { heightAt, normalAt, nearestRoad, fieldAt, farmland, fieldMask, roadPoint, sAtZ, road, L0, L1 } from './terrain.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();

function instanced(geom, mat, list, cast = true, receive = true) {
  const m = new THREE.InstancedMesh(geom, mat, list.length);
  list.forEach((o, i) => {
    _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); _q.setFromEuler(_e);
    _p.set(o.x, o.y, o.z); _s.set(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.sx ?? o.s ?? 1);
    m.setMatrixAt(i, _m.compose(_p, _q, _s));
    if (o.c !== undefined) { _c.setScalar(o.c); if (o.tint) _c.multiply(o.tint); m.setColorAt(i, _c); }
  });
  m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = cast; m.receiveShadow = receive;
  m.computeBoundingSphere();
  return m;
}

// ---------------------------------------------------------------- géométries
function geoCypress() {
  const k = new Kit();
  const prof = [[0.001, 0.0], [0.42, 0.3], [0.80, 1.7], [0.84, 3.3], [0.66, 5.5], [0.40, 7.7], [0.15, 9.3], [0.001, 10.2]];
  const g = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), 6).toNonIndexed();
  const dark = C(0x24391f), mid = C(0x3b5628);
  k.add(g, null, (c, n) => dark.clone().lerp(mid, clamp(0.5 + 0.5 * n.y + c.y / 14, 0, 1)), 0.10);
  return k.build();
}
function geoPine(far = false) {
  const k = new Kit(); const bark = C(0x5b4534);
  if (far) k.add(new THREE.CylinderGeometry(0.2, 0.36, 7.2, 4), M(0.1, 3.6, 0), bark, 0.08);
  else {
    k.add(new THREE.CylinderGeometry(0.27, 0.42, 4.2, 7), M(0, 2.1, 0, 0, 0, 0.05), bark, 0.08);
    k.add(new THREE.CylinderGeometry(0.20, 0.27, 3.0, 7), M(0.22, 5.55, 0, 0, 0, -0.10), bark, 0.08);
    for (const [a, l] of [[0.3, 2.1], [2.4, 1.9], [4.4, 1.7]]) k.add(new THREE.CylinderGeometry(0.08, 0.14, l, 5), M(0.35 + Math.cos(a) * l * 0.36, 6.9, Math.sin(a) * l * 0.36, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9), bark, 0.08);
  }
  const top = C(0x5f7d36), under = C(0x2c3f1c);
  const cf = (c, n) => under.clone().lerp(top, smoothstep(-0.5, 0.6, n.y));
  const blobs = far ? [[0.3, 7.7, 0, 3.0, 1], [1.7, 7.3, 0.9, 2.1, 2], [-1.6, 7.4, -0.9, 2.2, 3]] : [[0.3, 7.7, 0, 2.7, 1], [1.9, 7.3, 0.9, 1.9, 2], [-1.6, 7.4, -0.7, 2.1, 3], [0.4, 7.9, -1.7, 1.7, 4], [-0.3, 7.35, 1.9, 1.6, 5]];
  for (const [x, y, z, r, i] of blobs) k.add(blob(r, far ? 0 : 1, i, 0.16), M(x, y, z, 0, i, 0, 1, 0.40, 1), cf, 0.07);
  return k.build();
}
function geoOak(seed, far = false) {
  const k = new Kit(); const bark = C(0x5d4532);
  k.add(new THREE.CylinderGeometry(0.16, 0.26, 2.4, far ? 4 : 6), M(0, 1.2, 0), bark, 0.08);
  const top = C(0x6d8438), under = C(0x33471f);
  const cf = (c, n) => under.clone().lerp(top, smoothstep(-0.6, 0.7, n.y));
  k.add(blob(far ? 2.3 : 2.1, far ? 0 : 1, seed, 0.2), M(0, 3.6, 0, 0, 0, 0, 1, 0.85, 1), cf, 0.08);
  k.add(blob(1.5, far ? 0 : 1, seed + 1, 0.2), M(1.3, 3.0, 0.5, 0, 1, 0, 1, 0.8, 1), cf, 0.08);
  if (!far) k.add(blob(1.4, 1, seed + 2, 0.2), M(-1.1, 3.2, -0.7, 0, 2, 0, 1, 0.8, 1), cf, 0.08);
  return k.build();
}
function geoBush() {
  const k = new Kit(); const top = C(0x66793a), under = C(0x36481f);
  const cf = (c, n) => under.clone().lerp(top, smoothstep(-0.6, 0.7, n.y));
  k.add(blob(0.8, 0, 3, 0.2), M(0, 0.45, 0, 0, 0, 0, 1, 0.7, 1), cf, 0.08);
  k.add(blob(0.55, 0, 4, 0.2), M(0.6, 0.32, 0.25, 0, 0, 0, 1, 0.7, 1), cf, 0.08);
  return k.build();
}
function geoLavender(simple = false) {
  const N = simple ? 5 : 6; const leaf = C(0x66704a), fl1 = C(0x8a6fa8), fl2 = C(0xae96c8);
  const ring = (r, y, off) => Array.from({ length: N }, (_, i) => { const a = ((i + off) / N) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); });
  const r0 = ring(0.36, 0.0, 0), r1 = ring(0.44, 0.22, 0.5), r2 = ring(0.26, 0.46, 0);
  const top = new THREE.Vector3(0, 0.56, 0);
  const g = new THREE.BufferGeometry(); const pos = []; const cols = [];
  const tri = (a, b, c, col) => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); for (let i = 0; i < 3; i++) cols.push(col.r, col.g, col.b); };
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (simple) { tri(r0[i], r1[i], r0[j], fl1); tri(r0[j], r1[i], r1[j], fl1); tri(r1[i], top, r1[j], fl2); continue; }
    tri(r0[i], r1[i], r0[j], leaf); tri(r0[j], r1[i], r1[j], leaf);
    tri(r1[i], r2[j], r1[j], fl1); tri(r1[i], r2[i], r2[j], fl1);
    tri(r2[i], top, r2[j], fl2);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  // vérifie l'orientation : les normales doivent pointer vers l'extérieur
  const nrm = g.attributes.normal, p = g.attributes.position; let out = 0;
  for (let i = 0; i < p.count; i++) out += nrm.getX(i) * p.getX(i) + nrm.getZ(i) * p.getZ(i) + nrm.getY(i) * 0.2;
  if (out < 0) { for (let i = 0; i < p.count; i += 3) { const a = [p.getX(i), p.getY(i), p.getZ(i)]; p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)); p.setXYZ(i + 1, a[0], a[1], a[2]); } g.computeVertexNormals(); }
  return g;
}
function geoTuft() {
  const pos = [], cols = []; const base = C(0x8f8a45), tip = C(0xd9c070);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + 0.3, lean = 0.10 + 0.07 * (i % 3), h = 0.34 + 0.11 * ((i * 7) % 4), w = 0.016;
    const cx = Math.cos(a), sz = Math.sin(a);
    pos.push(-sz * w, 0, cx * w, sz * w, 0, -cx * w, cx * lean, h, sz * lean);
    cols.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const nor = new Float32Array(pos.length); for (let i = 0; i < nor.length; i += 3) nor[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));     // l'herbe est éclairée comme le sol
  return g;
}
function geoPoppy() {
  const k = new Kit();
  k.add(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 3), M(0, 0.25, 0), C(0x5e7a36));
  k.add(blob(0.07, 0, 2, 0.15), M(0, 0.52, 0, 0, 0, 0, 1, 0.55, 1), C(0xe2331c), 0.08);
  return k.build();
}

// ---------------------------------------------------------------- plantation
export function buildFlora({ exclude = [], heroTree }) {
  const group = new THREE.Group();
  const matTree = patch(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const R = rng(4242);
  const blocked = (x, z, pad = 0) => exclude.some((e) => (x - e.x) ** 2 + (z - e.z) ** 2 < (e.r + pad) ** 2);
  const lists = { cypN: [], cypF: [], pineN: [], pineF: [], oakN: [], oakF: [], bushN: [], bushF: [] };
  const near = (x, z) => x > L0.x0 - 110 && x < L0.x1 + 140 && z > L0.z0 - 120 && z < L0.z1 + 160;
  const put = (kind, x, z, s, extra = {}) => {
    const y = heightAt(x, z); if (y < 1.5) return;
    if (!near(x, z) && Math.hypot(x, z - 150) > 650 && hash2(x * 7.7, z * 1.3) < 0.45) return;   // on éclaircit les lointains
    lists[kind + (near(x, z) ? 'N' : 'F')].push({ x, y: y - 0.08, z, s, sy: s * (extra.tall || 1), ry: R() * 6.28, rz: (R() - 0.5) * 0.07, rx: (R() - 0.5) * 0.07, c: 0.82 + 0.36 * R(), ...extra });
  };
  const rd = { d: 0 };
  // 1. alignements de cyprès le long de la route
  const row = (z0, z1, off, step, kind = 'cyp', prob = 0.9) => {
    const s0 = sAtZ(z0), s1 = sAtZ(z1);
    for (let s = Math.min(s0, s1); s < Math.max(s0, s1); s += step) {
      if (R() > prob) continue;
      const p = roadPoint(s + (R() - 0.5) * 1.2, off + (R() - 0.5) * 0.8);
      if (blocked(p.x, p.z)) continue;
      put(kind, p.x, p.z, 0.8 + 0.45 * R(), { tall: 0.9 + 0.3 * R() });
    }
  };
  row(470, 300, 8.2, 8.0); row(300, 214, 8.4, 9.5, 'cyp', 0.75);
  row(196, 108, -8.0, 6.4, 'cyp', 0.94);
  row(700, 520, -8.6, 11, 'cyp', 0.6); row(860, 600, 9, 13, 'oak', 0.6);
  // 2. haies entre parcelles, 3. bosquets en terrain sauvage
  const STEP = 6.5;
  for (let z = L1.z0 + 20; z < L1.z1 - 20; z += STEP) for (let x = L1.x0 + 20; x < L1.x1 - 20; x += STEP) {
    const jx = x + (hash2(x * 3, z * 7) - 0.5) * STEP, jz = z + (hash2(z * 5, x * 11) - 0.5) * STEP;
    const r = nearestRoad(jx, jz, rd); if (r.d < 9.5) continue;
    if (fieldMask(jx, jz) > 0.04) continue;
    if (blocked(jx, jz)) continue;
    const h = heightAt(jx, jz); if (h < 2.2) continue;
    const fl = farmland(jx, jz, h), u = hash2(jx * 13.7, jz * 3.1);
    if (fl > 0.5) {
      const f = fieldAt(jx, jz);
      if (f.edge < 2.6) {
        const hv = hash1(f.id + 77);           // chaque limite a son caractère
        if (u < 0.30 + 0.4 * hv) put(hv > 0.72 ? 'cyp' : hv > 0.35 ? 'oak' : 'bush', jx, jz, hv > 0.72 ? 0.7 + 0.5 * u : 0.6 + 0.7 * u);
      } else if (f.type === 1 && u < 0.012) put('oak', jx, jz, 1.0 + 0.6 * hash2(jx, jz));   // arbre isolé dans un pré
    } else {
      const dens = smoothstep(-0.1, 0.45, fbm(jx / 210 + 3, jz / 210 - 8, 3)) * (0.25 + 0.75 * smoothstep(60, 190, h)) * (1 - smoothstep(300, 400, h));
      if (u < dens * 0.55) {
        const t = hash2(jx * 1.3 + 5, jz * 2.9);
        put(t < 0.42 ? 'oak' : t < 0.70 ? 'pine' : t < 0.86 ? 'cyp' : 'bush', jx, jz, 0.75 + 0.7 * hash2(jz, jx));
      } else if (u > 0.985) put('bush', jx, jz, 0.8 + 0.8 * hash2(jz, jx));
    }
  }
  if (heroTree) lists.pineN.push({ x: heroTree.x, y: heightAt(heroTree.x, heroTree.z) - 0.1, z: heroTree.z, s: 1.25, ry: heroTree.ry || 0.6, c: 1.0 });
  const gC = geoCypress(), gB = geoBush();
  for (const [key, geo, geoFar] of [['cyp', gC, gC], ['pine', geoPine(), geoPine(true)], ['oak', geoOak(1), geoOak(1, true)], ['bush', gB, gB]]) {
    if (lists[key + 'N'].length) group.add(instanced(geo, matTree, lists[key + 'N'], true, true));
    if (lists[key + 'F'].length) group.add(instanced(geoFar, matTree, lists[key + 'F'], false, false));
  }
  const count = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length]));

  // 4. herbes folles et coquelicots au bord de la route
  {
    const tufts = [], poppies = []; const R2 = rng(99);
    const s0 = sAtZ(480), s1 = road.len - 260;
    for (let s = s0; s < s1; s += 0.085) {
      for (const side of [-1, 1]) {
        const off = side * (5.15 + Math.pow(R2(), 1.6) * 7.5);
        const p = roadPoint(s + R2(), off);
        if (fieldMask(p.x, p.z) > 0.5 && Math.abs(off) > 9) continue;
        const y = heightAt(p.x, p.z);
        const o = { x: p.x, y: y - 0.03, z: p.z, s: 0.7 + 0.9 * R2(), ry: R2() * 6.28, c: 0.75 + 0.5 * R2() };
        if (R2() < 0.025) poppies.push({ ...o, s: 0.8 + 0.6 * R2(), c: 1 }); else tufts.push(o);
      }
    }
    const mg = patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    group.add(instanced(geoTuft(), mg, tufts, false, true));
    group.add(instanced(geoPoppy(), matTree, poppies, false, true));
    count.tufts = tufts.length; count.poppies = poppies.length;
  }
  return { group, count };
}

// ---------------------------------------------------------------- champ de lavande
// Rangs réguliers ; chaque pied sait à quel instant la voiture l'écrase (attribut aCrush).
export const ROW_DIR = new THREE.Vector2(-0.22, -0.975).normalize();
export function buildLavender(crushTime, isHero = (x, z) => x > -45 && x < 45 && z > -115 && z < -8) {
  const dir = ROW_DIR, perp = new THREE.Vector2(-dir.y, dir.x);
  const list = [], crush = [], listFar = [];
  const R = rng(777);
  const ROWS = 1.75, STEP = 0.8;
  const rd = { d: 0 };
  for (let a = -130; a <= 130; a += ROWS) for (let b = -140; b <= 140; b += STEP) {
    const x = 50 + perp.x * a + dir.x * b + (R() - 0.5) * 0.12, z = -90 + perp.y * a + dir.y * b + (R() - 0.5) * 0.2;
    const m = fieldMask(x, z); if (m < 0.6) { R(); R(); R(); continue; }
    if (nearestRoad(x, z, rd).d < 12.6) { R(); R(); R(); continue; }
    if (R() < 0.035) { R(); R(); continue; }                 // quelques manques dans les rangs
    const s = 0.85 + 0.4 * R();
    const o = { x, y: heightAt(x, z) - 0.02, z, s, sy: s * (0.9 + 0.3 * R()), ry: R() * 6.28, c: 0.8 + 0.4 * hash2(Math.round(a * 10), Math.round(b)) };
    if (isHero(x, z)) { list.push(o); crush.push(crushTime ? crushTime(x, z) : 1e9); } else listFar.push(o);
  }
  const mat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCrush;\nuniform float uWorldTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float cr = smoothstep(0.0, 0.12, uWorldTime - aCrush);
        transformed.y *= mix(1.0, 0.16, cr); transformed.xz *= mix(1.0, 1.25, cr);`);
  }, 'lavender');
  const mesh = instanced(geoLavender(), mat, list, true, true);
  mesh.geometry.setAttribute('aCrush', new THREE.InstancedBufferAttribute(new Float32Array(crush), 1));
  const far = instanced(geoLavender(true), patch(new THREE.MeshLambertMaterial({ vertexColors: true })), listFar, false, true);
  const group = new THREE.Group(); group.add(mesh, far);
  return { group, mesh, list, count: list.length + listFar.length };
}

// ---------------------------------------------------------------- mas provençaux
export function buildHouses(spots) {
  const k = new Kit();
  const wall = C(0xe3cfa2), roof = C(0xb9613a), shut = C(0x6f8fb0), dark = C(0x2a2420);
  for (const sp of spots) {
    const y = heightAt(sp.x, sp.z) - 0.4, T = M(sp.x, y, sp.z, 0, sp.ry || 0, 0, sp.s || 1);
    const add = (g, m, c, j = 0.03) => k.add(g, T.clone().multiply(m), c, j);
    add(new THREE.BoxGeometry(11, 5.6, 6.5), M(0, 2.8, 0), wall);
    add(new THREE.BoxGeometry(6, 3.6, 5), M(8, 1.8, 0.4), wall);
    const prism = (w, h, d) => { const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g; };
    add(prism(11.8, 1.9, 7.6), M(0, 5.6, 0), roof, 0.06);
    add(prism(6.6, 1.3, 5.9), M(8, 3.6, 0.4), roof, 0.06);
    add(new THREE.BoxGeometry(0.9, 1.6, 0.9), M(-3, 7.0, 0.8), wall);
    for (const x of [-3.5, 0, 3.5]) for (const yy of [1.5, 4.0]) { add(new THREE.BoxGeometry(0.9, 1.3, 0.1), M(x, yy, 3.27), dark, 0); add(new THREE.BoxGeometry(0.45, 1.3, 0.06), M(x - 0.72, yy, 3.3), shut, 0); add(new THREE.BoxGeometry(0.45, 1.3, 0.06), M(x + 0.72, yy, 3.3), shut, 0); }
  }
  const m = new THREE.Mesh(k.build(), patch(new THREE.MeshLambertMaterial({ vertexColors: true })));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- montgolfières
export function buildBalloons() {
  const group = new THREE.Group(); const items = [];
  const prof = [[0.9, 0], [1.6, 1.6], [3.6, 4.6], [5.9, 8.0], [7.2, 11.2], [7.5, 13.6], [6.9, 15.9], [5.2, 18.0], [2.7, 19.4], [0.001, 19.9]];
  const NG = 12;
  const schemes = [
    (g, y) => ((g + Math.floor(y / 4.2)) % 2 ? C(0xd8432a) : C(0xf3e4c0)),
    (g, y) => [C(0xe9a92c), C(0xf3e4c0), C(0x2f7f8a)][(g + (y > 9 ? 1 : 0)) % 3],
    (g, y) => (y > 7.5 && y < 12 ? C(0x35518f) : g % 2 ? C(0xf0d060) : C(0xf5efe0)),
  ];
  const spots = [
    { x: -150, y: 70, z: 50, s: 1.0, drift: [-1.4, 0.25, 0.0] },     // replacée par setHero (voir shots.js)
    { x: -760, y: 250, z: -420, s: 1.1, drift: [0.6, 0.35, -0.3] },
    { x: -1250, y: 200, z: -400, s: 1.15, drift: [0.5, 0.25, -0.2] },
  ];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  spots.forEach((sp, i) => {
    const k = new Kit();
    const g = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), NG).toNonIndexed();
    k.add(g, null, (c) => schemes[i](Math.floor(((Math.atan2(c.z, c.x) + Math.PI) / (2 * Math.PI)) * NG + 1e-3) % NG, c.y), 0.03);
    k.add(bevelBox(1.3, 1.1, 1.3, 0.1), M(0, -3.0, 0), C(0x6b4a2c), 0.05);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.add(new THREE.CylinderGeometry(0.025, 0.025, 2.7, 3), M(a * 0.62, -1.25, b * 0.62, b * 0.07, 0, -a * 0.07), C(0x3a2c20));
    const m = new THREE.Mesh(k.build(), patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.5, 6), flameMat.clone()); flame.position.y = -1.3;
    const o = new THREE.Group(); o.add(m, flame); o.scale.setScalar(sp.s); group.add(o);
    items.push({ o, sp, flame });
  });
  function update(T) {
    for (const [i, it] of items.entries()) {
      const { sp } = it;
      it.o.position.set(sp.x + sp.drift[0] * T, sp.y + sp.drift[1] * T + Math.sin(T * 0.4 + i) * 0.6, sp.z + sp.drift[2] * T);
      it.o.rotation.y = 0.4 * i + T * 0.03;
      const on = smoothstep(0.55, 0.7, Math.sin(T * (0.9 + 0.23 * i) + i * 2.1)) * (0.75 + 0.25 * Math.sin(T * 31 + i));
      it.flame.material.color.setRGB(1 + 26 * on, 0.5 + 9 * on, 0.1 + 1.5 * on); it.flame.scale.setScalar(0.4 + 0.8 * on);
    }
  }
  // place la première montgolfière pour qu'elle soit en `at` à l'instant Th
  function setHero(at, Th) { const sp = items[0].sp; sp.x = at.x - sp.drift[0] * Th; sp.y = at.y - sp.drift[1] * Th; sp.z = at.z - sp.drift[2] * Th; }
  const heroAt = (T, out) => { const sp = items[0].sp; return out.set(sp.x + sp.drift[0] * T, sp.y + sp.drift[1] * T + Math.sin(T * 0.4) * 0.6 + 11.5, sp.z + sp.drift[2] * T); };
  return { group, items, update, setHero, heroAt };
}

// ---------------------------------------------------------------- oiseaux
export function buildBirds(n = 16) {
  const g = new THREE.BufferGeometry();
  // deux ailes ; w = 0 au corps, 1 au bout de l'aile
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.18, 0, 0, -0.22, -0.75, 0, -0.05, 0, 0, 0.18, 0.75, 0, -0.05, 0, 0, -0.22], 3));
  g.setAttribute('aW', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 0], 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, uFlockTime: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float aW; uniform float uFlockTime; varying vec3 vRel;
      void main() {
        float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
        vec3 p = position;
        float f = sin(uFlockTime * 9.0 + ph);
        p.y += aW * (f * 0.42 + 0.08); p.x *= 1.0 - aW * 0.18 * abs(f);
        p.y += sin(uFlockTime * 1.3 + ph) * 0.5 * (1.0 - aW * 0.0);
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vRel = w.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${''}
      uniform vec3 uSunDir; uniform float uDusk; uniform float uFogDensity; varying vec3 vRel;
      void main() { gl_FragColor = vec4(vec3(0.045, 0.035, 0.04), 1.0); }`,
    side: THREE.DoubleSide, fog: false,
  });
  const R = rng(31);
  const mesh = new THREE.InstancedMesh(g, mat, n);
  for (let i = 0; i < n; i++) {
    // formation en V un peu désordonnée
    const k = Math.ceil(i / 2), sd = i % 2 ? 1 : -1;
    _p.set(sd * k * 2.4 + (R() - 0.5) * 1.6, (R() - 0.5) * 2.2, k * 2.1 + (R() - 0.5) * 1.6);
    _q.identity(); _s.setScalar(1.6 + 0.5 * R());
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  }
  mesh.frustumCulled = false;
  const group = new THREE.Group(); group.add(mesh);
  return { group, mat };
}

// ---------------------------------------------------------------- nuages
export function buildClouds() {
  const k = new Kit(); const R = rng(2024); const white = C(0xf4e6dc);
  const sun = G.uSunDir.value;
  const az0 = Math.atan2(sun.z, sun.x);
  const specs = [];
  for (let i = 0; i < 16; i++) {
    const az = az0 + (R() - 0.5) * 2.4 + (i > 10 ? Math.PI * (0.6 + 0.8 * R()) : 0);
    const dist = 5200 + R() * 5200, alt = 950 + R() * 900;
    specs.push({ x: Math.cos(az) * dist, y: alt, z: Math.sin(az) * dist, len: 700 + R() * 1300, az: az + Math.PI / 2 + (R() - 0.5) * 0.5 });
  }
  for (const sp of specs) {
    const n = 5 + Math.floor(R() * 5);
    for (let j = 0; j < n; j++) {
      const t = (j / (n - 1) - 0.5), r = (150 + R() * 170) * (1 - 1.4 * t * t);
      const x = sp.x + Math.cos(sp.az) * t * sp.len + (R() - 0.5) * 120, z = sp.z + Math.sin(sp.az) * t * sp.len + (R() - 0.5) * 120;
      k.add(blob(r, 1, j + 3, 0.22), M(x, sp.y + (R() - 0.3) * 50, z, 0, R() * 6, 0, 1.7, 0.30, 1.1), white, 0.04);
    }
  }
  const mat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const m = new THREE.Mesh(k.build(), mat);
  return m;
}
