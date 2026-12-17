// Mobilier de la route : glissière en bois du virage, balises à chevrons, panneau, délinéateurs.
// La travée que la voiture traverse est faite de pièces libres, simulées séparément.
import * as THREE from 'three';
import { Kit, M, C, bevelBox } from './kit.js';
import { patch } from './sky.js';
import { rng, clamp, lerp } from './util.js';
import { road, roadPoint, sAtZ, groundAt, nearestRoad, SHOULDER } from './terrain.js';

// La barrière court juste derrière l'accotement, sur la crête du talus ; les chevrons sont devant.
export const FENCE_OFF = SHOULDER + 0.5;
const CHEVRON_OFF = SHOULDER - 0.4;

// ---------------------------------------------------------------- petit solide « débris »
// Balistique + rebonds sur le relief ; s'aplatit au repos. Enregistré à 120 Hz.
export function simDebris({ pos, quat, vel, ang, radius = 0.15, thick = 0.05, T0, duration = 7, bounce = 0.32, flat = new THREE.Vector3(0, 0, 1) }) {
  const dt = 1 / 120, N = Math.round(duration / dt) + 1;
  const rp = new Float32Array(N * 3), rq = new Float32Array(N * 4);
  const p = pos.clone(), q = quat.clone(), v = vel.clone(), w = ang.clone();
  const n = new THREE.Vector3(), dq = new THREE.Quaternion(), ax = new THREE.Vector3(), tq = new THREE.Quaternion();
  let resting = 0;
  for (let i = 0; i < N; i++) {
    rp[i * 3] = p.x; rp[i * 3 + 1] = p.y; rp[i * 3 + 2] = p.z; rq[i * 4] = q.x; rq[i * 4 + 1] = q.y; rq[i * 4 + 2] = q.z; rq[i * 4 + 3] = q.w;
    if (resting > 0.6) continue;
    v.y -= 9.81 * dt; p.addScaledVector(v, dt);
    dq.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q); q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    const h = groundAt(p.x, p.z), r = resting > 0 ? thick : radius;
    if (p.y - r < h) {
      const e = 0.5; n.set(-(groundAt(p.x + e, p.z) - groundAt(p.x - e, p.z)), 2 * e, -(groundAt(p.x, p.z + e) - groundAt(p.x, p.z - e))).normalize();
      p.y = h + r;
      const vn = v.dot(n);
      if (vn < 0) { v.addScaledVector(n, -(1 + bounce) * vn); v.multiplyScalar(0.72); w.multiplyScalar(0.62); }
      if (v.length() < 1.1) {
        // au sol : on couche la pièce à plat et on l'immobilise en douceur
        resting += dt; v.multiplyScalar(0.8); w.multiplyScalar(0.7);
        ax.copy(flat).applyQuaternion(q); if (ax.dot(n) < 0) ax.negate();
        tq.setFromUnitVectors(ax, n); tq.multiply(q); q.slerp(tq, 0.2);
      }
    }
  }
  return { T0, dt, N, rp, rq };
}
const _q2 = new THREE.Quaternion();
export function applyDebris(rec, T, obj) {
  const f = clamp((T - rec.T0) / rec.dt, 0, rec.N - 1.001), i = Math.floor(f), u = f - i;
  obj.position.set(lerp(rec.rp[i * 3], rec.rp[i * 3 + 3], u), lerp(rec.rp[i * 3 + 1], rec.rp[i * 3 + 4], u), lerp(rec.rp[i * 3 + 2], rec.rp[i * 3 + 5], u));
  obj.quaternion.set(rec.rq[i * 4], rec.rq[i * 4 + 1], rec.rq[i * 4 + 2], rec.rq[i * 4 + 3]);
  _q2.set(rec.rq[i * 4 + 4], rec.rq[i * 4 + 5], rec.rq[i * 4 + 6], rec.rq[i * 4 + 7]); obj.quaternion.slerp(_q2, u);
}

// ---------------------------------------------------------------- construction
// hit : { x, z, dirx, dirz, T, v } — point et instant où le nez de la voiture touche la glissière
export function buildProps(hit) {
  const group = new THREE.Group();
  const k = new Kit();
  const WOOD = C(0x8a6a48), WOOD2 = C(0x6f5438), WHITE = C(0xeeeae0), BLUE = C(0x1d4fa0), GREY = C(0x8d8f92), REDS = C(0xc2261c), BLACK = C(0x18181a);
  const mat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const R = rng(55);
  const debris = [];
  const mkDebris = (geomKit, pos, quat, opt) => {
    const m = new THREE.Mesh(geomKit.build(), mat); m.castShadow = true; m.receiveShadow = true;
    m.position.copy(pos); m.quaternion.copy(quat); group.add(m);
    // vitesse : celle de la voiture, dispersée
    const sp = hit.v * (0.45 + 0.55 * R());
    const vel = new THREE.Vector3(hit.dirx * sp + (R() - 0.5) * 5, 2.2 + R() * 4.2, hit.dirz * sp + (R() - 0.5) * 5);
    const ang = new THREE.Vector3((R() - 0.5) * 20, (R() - 0.5) * 12, (R() - 0.5) * 20);
    const rec = simDebris({ pos, quat, vel, ang, T0: hit.T + (opt.delay || 0), ...opt });
    debris.push({ mesh: m, rec, home: { pos: pos.clone(), quat: quat.clone() } });
  };

  // --- glissière en bois sur l'extérieur du virage (côté droit)
  const s0 = sAtZ(31), s1 = s0 + 62, BAY = 2.0;
  const posts = [];
  for (let s = s0; s <= s1 + 0.01; s += BAY) { const p = roadPoint(s, FENCE_OFF); posts.push({ x: p.x, z: p.z, y: Math.max(groundAt(p.x, p.z), p.y - 0.06) - 0.02, tx: p.tx, tz: p.tz }); }
  const near = (x, z, r) => Math.hypot(x - hit.x, z - hit.z) < r;
  posts.forEach((p, i) => {
    const yaw = Math.atan2(-p.tz, p.tx);
    if (near(p.x, p.z, 1.9)) {
      k.add(new THREE.BoxGeometry(0.12, 0.92, 0.12), M(p.x, p.y - 0.24, p.z, 0, yaw, 0), WOOD2, 0.06);      // le moignon reste en terre
      const kk = new Kit().add(new THREE.BoxGeometry(0.12, 0.72, 0.12), null, WOOD2, 0.06);
      mkDebris(kk, new THREE.Vector3(p.x, p.y + 0.58, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), { radius: 0.2, thick: 0.06, flat: new THREE.Vector3(1, 0, 0), delay: R() * 0.03 });
    } else k.add(new THREE.BoxGeometry(0.12, 1.65, 0.12), M(p.x, p.y + 0.125, p.z, 0, yaw, (R() - 0.5) * 0.04), WOOD2, 0.06);
    if (i === posts.length - 1) return;
    const b = posts[i + 1], mx = (p.x + b.x) / 2, mz = (p.z + b.z) / 2, len = Math.hypot(b.x - p.x, b.z - p.z);
    const ry = Math.atan2(-(b.z - p.z), b.x - p.x), sl = Math.atan2(b.y - p.y, len);
    for (const hgt of [0.80, 0.46]) {
      const y = (p.y + b.y) / 2 + hgt;
      if (near(mx, mz, 2.7)) {
        // planche brisée en deux
        for (const sd of [-1, 1]) {
          const kk = new Kit().add(new THREE.BoxGeometry(len * 0.5 - 0.03, 0.12, 0.035), null, WOOD, 0.07);
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, sl, 'YXZ'));
          mkDebris(kk, new THREE.Vector3(mx + Math.cos(ry) * sd * len * 0.25, y, mz - Math.sin(ry) * sd * len * 0.25), q, { radius: 0.22, thick: 0.03, flat: new THREE.Vector3(0, 0, 1), delay: R() * 0.04 });
        }
      } else k.add(new THREE.BoxGeometry(len + 0.1, 0.12, 0.035), M(mx, y, mz, 0, ry, sl), WOOD, 0.07);
    }
  });

  // --- balises à chevrons (blanc sur bleu), tournées vers qui arrive
  const facing = Math.atan2(-roadPoint(s0, 0).tz, roadPoint(s0, 0).tx);     // cap de la route à l'entrée du virage
  for (let i = 0; i < 6; i++) {
    const p = roadPoint(s0 + 9 + i * 8.2, CHEVRON_OFF);
    const y = groundAt(p.x, p.z);
    // fauché si la voiture lui passe dessus
    const lat = (p.x - hit.x) * -hit.dirz + (p.z - hit.z) * hit.dirx, along = (p.x - hit.x) * hit.dirx + (p.z - hit.z) * hit.dirz;
    const add = (kit, T) => {
      kit.add(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), T.clone().multiply(M(0, 0.75, 0)), GREY);
      kit.add(new THREE.BoxGeometry(0.03, 0.62, 0.62), T.clone().multiply(M(0, 1.42, 0)), BLUE);
      for (const sgn of [1, -1]) kit.add(new THREE.BoxGeometry(0.012, 0.11, 0.40), T.clone().multiply(M(-0.022, 1.42 + sgn * 0.125, 0.0, -sgn * 0.72, 0, 0)), WHITE);   // « < » : virage à gauche
    };
    if (Math.abs(lat) < 1.15 && along > -6 && along < 1.5) {
      const kk = new Kit(); add(kk, M(0, -0.9, 0));
      mkDebris(kk, new THREE.Vector3(p.x, y + 0.9, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, facing, 0)), { radius: 0.4, thick: 0.04, flat: new THREE.Vector3(1, 0, 0), delay: along / Math.max(8, hit.v) });
    } else add(k, M(p.x, y, p.z, 0, facing, 0));
  }
  // --- panneau « virage à gauche » en amont
  {
    const p = roadPoint(sAtZ(128), SHOULDER - 0.5), y = groundAt(p.x, p.z), T = M(p.x, y, p.z, 0, Math.atan2(-p.tz, p.tx), 0);
    k.add(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 6), T.clone().multiply(M(0, 1.05, 0)), GREY);
    const tri = (r) => { const s = new THREE.Shape(); for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }); g.rotateY(-Math.PI / 2); return g; };
    k.add(tri(0.52), T.clone().multiply(M(0, 2.0, 0)), REDS);
    k.add(tri(0.38), T.clone().multiply(M(-0.012, 2.0, 0)), WHITE);
    // flèche coudée vers la gauche
    k.add(new THREE.BoxGeometry(0.012, 0.20, 0.05), T.clone().multiply(M(-0.036, 1.88, 0.03)), BLACK);
    k.add(new THREE.BoxGeometry(0.012, 0.05, 0.17), T.clone().multiply(M(-0.036, 2.02, -0.03, 0.5, 0, 0)), BLACK);
  }
  // --- délinéateurs
  for (let s = sAtZ(470); s < road.len - 280; s += 24) for (const side of [-1, 1]) {
    if (side > 0 && s > s0 - 4 && s < s1 + 4) continue;
    const p = roadPoint(s, side * (SHOULDER - 0.45)), y = groundAt(p.x, p.z), yaw = Math.atan2(-p.tz, p.tx);
    k.add(bevelBox(0.07, 0.95, 0.12, 0.02), M(p.x, y + 0.47, p.z, 0, yaw, 0), WHITE);
    k.add(new THREE.BoxGeometry(0.075, 0.16, 0.125), M(p.x, y + 0.74, p.z, 0, yaw, 0), BLACK);
    k.add(new THREE.BoxGeometry(0.08, 0.10, 0.06), M(p.x, y + 0.74, p.z, 0, yaw, 0), side > 0 ? REDS : WHITE);
  }
  const m = new THREE.Mesh(k.build(), mat); m.castShadow = true; m.receiveShadow = true; group.add(m);

  function update(T) {
    for (const d of debris) {
      if (T < d.rec.T0) { d.mesh.position.copy(d.home.pos); d.mesh.quaternion.copy(d.home.quat); } else applyDebris(d.rec, T, d.mesh);
    }
  }
  return { group, update, debris, mat };
}
