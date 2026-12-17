// ───────────────────────────────────────────────────────────────────────────
//  sdf.js — fonctions de distance signée + extraction de maillage (« surface nets »).
//  Tout ce qui est modélisé dans le film (voiture, roues, rochers) sort de ces fonctions : aucun modèle importé.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F;
  const { sqrt, abs, min, max, exp, floor } = Math;
  const S = F.SDF = {};

  // ── opérateurs ──────────────────────────────────────────────────────────
  S.smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
  S.smax = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * 0.25; };
  S.mix = (a, b, t) => a + (b - a) * t;
  S.sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ── primitives (retournent la distance) ──────────────────────────────────
  S.sphere = (x, y, z, cx, cy, cz, r) => sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r;
  S.ellipsoid = (x, y, z, cx, cy, cz, rx, ry, rz) => { // approximation (Quilez)
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const k0 = sqrt(px * px + py * py + pz * pz);
    const qx = px / rx, qy = py / ry, qz = pz / rz; const k1 = sqrt(qx * qx + qy * qy + qz * qz);
    return k1 < 1e-9 ? -min(rx, ry, rz) : k0 * (k0 - 1) / k1;
  };
  S.rbox = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
    const qx = abs(x - cx) - hx + r, qy = abs(y - cy) - hy + r, qz = abs(z - cz) - hz + r;
    return sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2 + max(qz, 0) ** 2) + min(max(qx, qy, qz), 0) - r;
  };
  S.capsule = (x, y, z, ax, ay, az, bx, by, bz, r) => {
    const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
    const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
    return sqrt((pax - bax * h) ** 2 + (pay - bay * h) ** 2 + (paz - baz * h) ** 2) - r;
  };
  // cylindre d'axe z (plan xy), demi-longueur hz
  S.cylZ = (x, y, z, cx, cy, hz, r, rr = 0) => {
    const dx = sqrt((x - cx) ** 2 + (y - cy) ** 2) - r + rr, dz = abs(z) - hz + rr;
    return min(max(dx, dz), 0) + sqrt(max(dx, 0) ** 2 + max(dz, 0) ** 2) - rr;
  };
  // tore d'axe z centré sur (cx,cy,cz) : R grand rayon, r petit rayon
  S.torusZ = (x, y, z, cx, cy, cz, R, r) => { const q = sqrt((x - cx) ** 2 + (y - cy) ** 2) - R; return sqrt(q * q + (z - cz) ** 2) - r; };
  // polygone 2D (sens trigo, sommets [[x,y],…]) : distance signée (négative à l'intérieur)
  S.poly2 = (px, py, P) => {
    const n = P.length; let d = (px - P[0][0]) ** 2 + (py - P[0][1]) ** 2, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = px - P[i][0], wy = py - P[i][1];
      const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
      const bx = wx - ex * t, by = wy - ey * t; const dd = bx * bx + by * by; if (dd < d) d = dd;
      const c1 = py >= P[i][1], c2 = py < P[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * sqrt(d);
  };

  // ── surface nets ─────────────────────────────────────────────────────────
  // f(x,y,z) → distance ; grille [x0,x0+nx·h] × … ; renvoie {pos, nrm, idx, nv, nt}
  S.surfaceNets = function (f, x0, y0, z0, nx, ny, nz, h, opt = {}) {
    const gx = nx + 1, gy = ny + 1, gz = nz + 1, N = gx * gy * gz;
    const val = new Float32Array(N);
    let o = 0;
    for (let k = 0; k < gz; k++) for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) val[o++] = f(x0 + i * h, y0 + j * h, z0 + k * h);
    const id = (i, j, k) => i + gx * (j + gy * k);
    const cellV = new Int32Array(nx * ny * nz).fill(-1);
    const px = [], py = [], pz = [];
    const cid = (i, j, k) => i + nx * (j + ny * k);
    const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const cv = new Float32Array(8);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) { const v = val[id(i + corner[c][0], j + corner[c][1], k + corner[c][2])]; cv[c] = v; if (v < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const [a, b] of edges) {
        const va = cv[a], vb = cv[b]; if ((va < 0) === (vb < 0)) continue;
        const t = va / (va - vb);
        sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t; sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t; sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t; cnt++;
      }
      cellV[cid(i, j, k)] = px.length;
      px.push(x0 + (i + sx / cnt) * h); py.push(y0 + (j + sy / cnt) * h); pz.push(z0 + (k + sz / cnt) * h);
    }
    const nv = px.length;
    // projection sur l'isosurface (rétablit les arêtes vives perdues par le moyennage) + normales
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
    const e = h * 0.35;
    const grad = (x, y, z, out) => {
      out[0] = f(x + e, y, z) - f(x - e, y, z); out[1] = f(x, y + e, z) - f(x, y - e, z); out[2] = f(x, y, z + e) - f(x, y, z - e);
      const l = sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return l / (2 * e);
    };
    const g = [0, 0, 0];
    for (let v = 0; v < nv; v++) {
      let x = px[v], y = py[v], z = pz[v];
      for (let it = 0; it < (opt.refine === undefined ? 2 : opt.refine); it++) {
        const d = f(x, y, z); const gl = grad(x, y, z, g);
        const step = Math.max(-h * 0.6, Math.min(h * 0.6, d / (gl || 1)));
        x -= g[0] * step; y -= g[1] * step; z -= g[2] * step;
      }
      grad(x, y, z, g);
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 3] = g[0]; nrm[v * 3 + 1] = g[1]; nrm[v * 3 + 2] = g[2];
    }
    const idx = [];
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) { const t = b; b = d; d = t; }
      // diagonale la plus courte
      const dab = (pos[a * 3] - pos[c * 3]) ** 2 + (pos[a * 3 + 1] - pos[c * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[c * 3 + 2]) ** 2;
      const dbd = (pos[b * 3] - pos[d * 3]) ** 2 + (pos[b * 3 + 1] - pos[d * 3 + 1]) ** 2 + (pos[b * 3 + 2] - pos[d * 3 + 2]) ** 2;
      if (dab <= dbd) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d);
    };
    for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
      const v0 = val[id(i, j, k)] < 0;
      // arêtes sortant du point (i,j,k) vers +x, +y, +z
      if ((val[id(i + 1, j, k)] < 0) !== v0 && i < nx) quad(cellV[cid(i, j - 1, k - 1)], cellV[cid(i, j, k - 1)], cellV[cid(i, j, k)], cellV[cid(i, j - 1, k)], !v0);
      if ((val[id(i, j + 1, k)] < 0) !== v0 && j < ny) quad(cellV[cid(i - 1, j, k - 1)], cellV[cid(i - 1, j, k)], cellV[cid(i, j, k)], cellV[cid(i, j, k - 1)], !v0);
      if ((val[id(i, j, k + 1)] < 0) !== v0 && k < nz) quad(cellV[cid(i - 1, j - 1, k)], cellV[cid(i, j - 1, k)], cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)], !v0);
    }
    // orientation : on retourne les triangles dont la normale géométrique contredit le gradient
    const ix = new Uint32Array(idx.length);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const nx_ = uy * vz - uz * vy, ny_ = uz * vx - ux * vz, nz_ = ux * vy - uy * vx;
      const gx_ = nrm[a * 3] + nrm[b * 3] + nrm[c * 3], gy_ = nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1], gz_ = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
      if (nx_ * gx_ + ny_ * gy_ + nz_ * gz_ >= 0) { ix[t] = a; ix[t + 1] = b; ix[t + 2] = c; } else { ix[t] = a; ix[t + 1] = c; ix[t + 2] = b; }
    }
    return { pos, nrm, idx: ix, nv, nt: ix.length / 3 };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
