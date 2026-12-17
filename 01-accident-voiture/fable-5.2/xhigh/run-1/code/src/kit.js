// Petite boîte à outils de modélisation : on empile des primitives transformées et colorées
// dans un seul maillage non indexé (une normale et une teinte par facette).
import * as THREE from 'three';
import { hash1 } from './util.js';

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export function M(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

export class Kit {
  constructor() { this.pos = []; this.col = []; this.faces = 0; }
  // color : THREE.Color | (centre, normale) => THREE.Color ; jitter : variation de luminosité par facette
  add(geom, matrix, color, jitter = 0) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const p = g.attributes.position;
    const tmp = new THREE.Color();
    for (let i = 0; i < p.count; i += 3) {
      _a.fromBufferAttribute(p, i); _b.fromBufferAttribute(p, i + 1); _c.fromBufferAttribute(p, i + 2);
      if (matrix) { _a.applyMatrix4(matrix); _b.applyMatrix4(matrix); _c.applyMatrix4(matrix); }
      let col = color;
      if (typeof color === 'function') {
        _v.copy(_a).add(_b).add(_c).multiplyScalar(1 / 3);
        const n = new THREE.Vector3().subVectors(_b, _a).cross(new THREE.Vector3().subVectors(_c, _a)).normalize();
        col = color(_v, n);
      }
      const j = jitter ? 1 + jitter * (hash1(this.faces * 31 + 7) * 2 - 1) : 1;
      tmp.copy(col).multiplyScalar(j);
      this.pos.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
      for (let k = 0; k < 3; k++) this.col.push(tmp.r, tmp.g, tmp.b);
      this.faces++;
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export const C = (hex) => new THREE.Color(hex);

// boîte aux arêtes adoucies (chanfrein simple)
export function bevelBox(w, h, d, r = 0.02) {
  const s = new THREE.Shape();
  const x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

// blob facetté : icosaèdre déformé
export function blob(r, detail = 1, seed = 1, amp = 0.18) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  // les sommets dupliqués doivent bouger ensemble : on hache la position arrondie
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const k = Math.round(_v.x / r * 50) * 73856093 ^ Math.round(_v.y / r * 50) * 19349663 ^ Math.round(_v.z / r * 50) * 83492791;
    const s = 1 + amp * (hash1(k + seed * 977) * 2 - 1);
    p.setXYZ(i, _v.x * s, _v.y * s, _v.z * s);
  }
  return g;
}

// Normales lissées sauf aux arêtes vives (angle > crease) : reflets propres sur la tôle.
// `keys` : positions de référence servant à reconnaître les sommets voisins (utile pour
// calculer aussi les normales de la forme cabossée, qui partage la même topologie).
export function creasedNormals(pos, keys = pos, creaseDeg = 32) {
  const n = pos.length / 9, fn = new Float32Array(n * 3), out = new Float32Array(pos.length);
  const cosT = Math.cos((creaseDeg * Math.PI) / 180);
  const map = new Map();
  for (let f = 0; f < n; f++) {
    const i = f * 9;
    const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
    const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;       // pondéré par l'aire
    fn[f * 3] = nx; fn[f * 3 + 1] = ny; fn[f * 3 + 2] = nz;
    for (let v = 0; v < 3; v++) {
      const k = Math.round(keys[i + v * 3] * 2000) + '_' + Math.round(keys[i + v * 3 + 1] * 2000) + '_' + Math.round(keys[i + v * 3 + 2] * 2000);
      let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(f);
    }
  }
  for (let f = 0; f < n; f++) {
    const fl = Math.hypot(fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]) || 1;
    for (let v = 0; v < 3; v++) {
      const i = f * 9 + v * 3;
      const k = Math.round(keys[i] * 2000) + '_' + Math.round(keys[i + 1] * 2000) + '_' + Math.round(keys[i + 2] * 2000);
      let x = 0, y = 0, z = 0;
      for (const g of map.get(k)) {
        const gl = Math.hypot(fn[g * 3], fn[g * 3 + 1], fn[g * 3 + 2]) || 1;
        const d = (fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2]) / (fl * gl);
        if (d >= cosT) { x += fn[g * 3]; y += fn[g * 3 + 1]; z += fn[g * 3 + 2]; }
      }
      const l = Math.hypot(x, y, z) || 1;
      out[i] = x / l; out[i + 1] = y / l; out[i + 2] = z / l;
    }
  }
  return out;
}
