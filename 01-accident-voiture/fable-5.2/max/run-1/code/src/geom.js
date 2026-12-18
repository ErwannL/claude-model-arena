// geom.js — constructeur de maillages procéduraux (triangles non indexés, normales par face).
import { m4, m4mul, m4point, m4dir, sub, cross, norm, add, mul, dot, TAU } from './math.js';

// couleur sRGB hexadécimale → linéaire
export function hex(h, k = 1) {
  const n = parseInt(h.replace('#', ''), 16);
  const f = c => { c /= 255; return (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * k; };
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
}

export class MB {
  constructor() {
    this.pos = []; this.nrm = []; this.col = []; this.mat = [];
    this.c = [1, 1, 1]; this.m = [0, 0]; this.M = m4(); this.stack = [];
    this.smoothNext = false;
  }
  color(c) { this.c = typeof c === 'string' ? hex(c) : c; return this; }
  emi(ch) { this.m = [ch, this.m[1]]; return this; }       // canal émissif (0 = aucun)
  spec(s) { this.m = [this.m[0], s]; return this; }         // brillance 0..1
  push(m) { this.stack.push(this.M); this.M = m4mul(this.M, m); return this; }
  pop() { this.M = this.stack.pop(); return this; }
  _v(p, n) {
    const q = m4point(this.M, p), k = norm(m4dir(this.M, n));
    this.pos.push(q[0], q[1], q[2]); this.nrm.push(k[0], k[1], k[2]);
    this.col.push(this.c[0], this.c[1], this.c[2]); this.mat.push(this.m[0], this.m[1]);
  }
  tri(a, b, c, na, nb, nc) {
    if (!na) { na = nb = nc = norm(cross(sub(b, a), sub(c, a))); }
    this._v(a, na); this._v(b, nb); this._v(c, nc); return this;
  }
  quad(a, b, c, d, na, nb, nc, nd) {
    if (na) { this.tri(a, b, c, na, nb, nc); this.tri(a, c, d, na, nc, nd); }
    else {
      // normale commune (quad éventuellement gauche)
      const n = norm(cross(sub(c, a), sub(d, b)));
      this.tri(a, b, c, n, n, n); this.tri(a, c, d, n, n, n);
    }
    return this;
  }
  // hexaèdre : 8 coins, bas 0-3 (antihoraire vu de dessus), haut 4-7. faces: masque optionnel
  hexa(p, faces = 63) {
    if (faces & 1) this.quad(p[3], p[2], p[1], p[0]);   // bas
    if (faces & 2) this.quad(p[4], p[5], p[6], p[7]);   // haut
    if (faces & 4) this.quad(p[0], p[1], p[5], p[4]);
    if (faces & 8) this.quad(p[1], p[2], p[6], p[5]);
    if (faces & 16) this.quad(p[2], p[3], p[7], p[6]);
    if (faces & 32) this.quad(p[3], p[0], p[4], p[7]);
    return this;
  }
  // boîte centrée c, taille s ; top = [kx, kz] échelle du dessus, off = décalage [x,z] du dessus
  box(c, s, top = [1, 1], off = [0, 0], faces = 63) {
    const [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const tx = hx * top[0], tz = hz * top[1];
    // vu de dessus (y vers le haut, x droite, z vers nous) : antihoraire = (-x,+z),(+x,+z),(+x,-z),(-x,-z)
    const p = [
      [c[0] - hx, c[1] - hy, c[2] + hz], [c[0] + hx, c[1] - hy, c[2] + hz], [c[0] + hx, c[1] - hy, c[2] - hz], [c[0] - hx, c[1] - hy, c[2] - hz],
      [c[0] - tx + off[0], c[1] + hy, c[2] + tz + off[1]], [c[0] + tx + off[0], c[1] + hy, c[2] + tz + off[1]],
      [c[0] + tx + off[0], c[1] + hy, c[2] - tz + off[1]], [c[0] - tx + off[0], c[1] + hy, c[2] - tz + off[1]],
    ];
    return this.hexa(p, faces);
  }
  // tronc de cône entre p0 et p1 ; n côtés ; smooth = normales lissées autour de l'axe
  cyl(p0, p1, r0, r1, n = 8, cap0 = true, cap1 = true, smooth = false, phase = 0) {
    const ax = norm(sub(p1, p0));
    let t = Math.abs(ax[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(t, ax)), v = cross(ax, u);
    const ring = (p, r, i) => { const a = phase + i / n * TAU; return add(p, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))); };
    const nr = i => { const a = phase + i / n * TAU; return add(mul(u, Math.cos(a)), mul(v, Math.sin(a))); };
    for (let i = 0; i < n; i++) {
      const a = ring(p0, r0, i), b = ring(p0, r0, i + 1), c = ring(p1, r1, i + 1), d = ring(p1, r1, i);
      if (smooth) {
        const n0 = nr(i), n1 = nr(i + 1);
        if (r1 > 1e-6) this.quad(a, b, c, d, n0, n1, n1, n0); else this.tri(a, b, d, n0, n1, nr(i + 0.5));
      } else if (r1 > 1e-6 && r0 > 1e-6) this.quad(a, b, c, d);
      else if (r0 > 1e-6) this.tri(a, b, d);
      else this.tri(a, c, d);
      if (cap0 && r0 > 1e-6) this.tri(p0, b, a);
      if (cap1 && r1 > 1e-6) this.tri(p1, d, c);
    }
    return this;
  }
  // ellipsoïde basse résolution
  ball(c, r, nu = 8, nv = 5, smooth = false) {
    const R = Array.isArray(r) ? r : [r, r, r];
    const pt = (i, j) => {
      const th = i / nu * TAU, ph = j / nv * Math.PI;
      return [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
    };
    const P = d => [c[0] + d[0] * R[0], c[1] + d[1] * R[1], c[2] + d[2] * R[2]];
    const N = d => norm([d[0] / R[0], d[1] / R[1], d[2] / R[2]]);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = pt(i, j), b = pt(i + 1, j), cc = pt(i + 1, j + 1), d = pt(i, j + 1);
      if (j === 0) { smooth ? this.tri(P(a), P(cc), P(d), N(a), N(cc), N(d)) : this.tri(P(a), P(cc), P(d)); }
      else if (j === nv - 1) { smooth ? this.tri(P(a), P(b), P(d), N(a), N(b), N(d)) : this.tri(P(a), P(b), P(d)); }
      else { smooth ? this.quad(P(a), P(b), P(cc), P(d), N(a), N(b), N(cc), N(d)) : this.quad(P(a), P(b), P(cc), P(d)); }
    }
    return this;
  }
  // polygone plan (points 3D, antihoraire vu de face) — triangulation par oreilles
  poly(pts) {
    const n = pts.length; if (n < 3) return this;
    // normale de Newell
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const N = norm([nx, ny, nz]);
    const ax = Math.abs(N[0]), ay = Math.abs(N[1]), az = Math.abs(N[2]);
    let pr;
    if (ax >= ay && ax >= az) pr = p => N[0] > 0 ? [p[1], p[2]] : [p[2], p[1]];
    else if (ay >= az) pr = p => N[1] > 0 ? [p[2], p[0]] : [p[0], p[2]];
    else pr = p => N[2] > 0 ? [p[0], p[1]] : [p[1], p[0]];
    const q = pts.map(pr), idx = q.map((_, i) => i);
    const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inside = (p, a, b, c) => area(a, b, p) >= -1e-12 && area(b, c, p) >= -1e-12 && area(c, a, p) >= -1e-12;
    let guard = 0;
    while (idx.length > 3 && guard++ < 10000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
        if (area(q[i0], q[i1], q[i2]) <= 1e-12) continue;
        let ok = true;
        for (const k of idx) { if (k === i0 || k === i1 || k === i2) continue; if (inside(q[k], q[i0], q[i1], q[i2])) { ok = false; break; } }
        if (!ok) continue;
        this.tri(pts[i0], pts[i1], pts[i2], N, N, N); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) { idx.splice(0, 1); }
    }
    if (idx.length === 3) this.tri(pts[idx[0]], pts[idx[1]], pts[idx[2]], N, N, N);
    return this;
  }
  // peau entre anneaux successifs (mêmes nombres de points). Les anneaux tournent antihoraire vus depuis la fin.
  loft(rings, capStart = true, capEnd = true, closed = true) {
    for (let k = 0; k < rings.length - 1; k++) {
      const A = rings[k], B = rings[k + 1], n = A.length, m = closed ? n : n - 1;
      for (let i = 0; i < m; i++) { const j = (i + 1) % n; this.quad(A[i], A[j], B[j], B[i]); }
    }
    if (capStart) this.poly(rings[0].slice().reverse());
    if (capEnd) this.poly(rings[rings.length - 1]);
    return this;
  }
  merge(o) {
    // ajoute un autre MB (déjà transformé) en appliquant la matrice courante
    for (let i = 0; i < o.pos.length; i += 3) {
      const p = m4point(this.M, [o.pos[i], o.pos[i + 1], o.pos[i + 2]]), n = norm(m4dir(this.M, [o.nrm[i], o.nrm[i + 1], o.nrm[i + 2]]));
      this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]);
      this.col.push(o.col[i], o.col[i + 1], o.col[i + 2]); this.mat.push(o.mat[i / 3 * 2], o.mat[i / 3 * 2 + 1]);
    }
    return this;
  }
  // déformation libre des sommets : f(p) → p'  (normales recalculées par face)
  deform(f) {
    for (let i = 0; i < this.pos.length; i += 3) {
      const p = f([this.pos[i], this.pos[i + 1], this.pos[i + 2]]);
      this.pos[i] = p[0]; this.pos[i + 1] = p[1]; this.pos[i + 2] = p[2];
    }
    for (let i = 0; i < this.pos.length; i += 9) {
      const a = [this.pos[i], this.pos[i + 1], this.pos[i + 2]], b = [this.pos[i + 3], this.pos[i + 4], this.pos[i + 5]], c = [this.pos[i + 6], this.pos[i + 7], this.pos[i + 8]];
      const n = norm(cross(sub(b, a), sub(c, a)));
      for (let k = 0; k < 9; k += 3) { this.nrm[i + k] = n[0]; this.nrm[i + k + 1] = n[1]; this.nrm[i + k + 2] = n[2]; }
    }
    return this;
  }
  data() {
    return { pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), col: new Float32Array(this.col), mat: new Float32Array(this.mat) };
  }
  get tris() { return this.pos.length / 9; }
}
