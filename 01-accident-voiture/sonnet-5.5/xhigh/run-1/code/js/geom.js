'use strict';
/* ===== Géométrie procédurale : la voiture, les roues, la rambarde ===== */
// Hermite cubique monotone par morceaux (profil de la carrosserie)
function pchip(pts) {
  const n = pts.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = (d[i - 1] * d[i] <= 0) ? 0 : (d[i - 1] + d[i]) / 2;
  return x => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (i < n - 2 && x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
const CAR = {
  L0: -1.83, L1: 1.83, wheelR: 0.285, axleF: 1.12, axleR: -1.18, trackHalf: 0.665,
  topPts: [[-1.83, 0.86], [-1.80, 0.93], [-1.74, 1.03], [-1.62, 1.22], [-1.50, 1.39], [-1.36, 1.49], [-1.10, 1.525], [-0.40, 1.54], [0.05, 1.52], [0.22, 1.43], [0.50, 1.12], [0.72, 0.915], [0.86, 0.86], [1.20, 0.835], [1.55, 0.755], [1.72, 0.64], [1.83, 0.52]],
};
CAR.ytop = pchip(CAR.topPts);

function buildCarBody() {
  const NS = 120, K = 22; // stations, points par demi-contour
  const ys = CAR.ytop;
  const stations = [];
  for (let i = 0; i <= NS; i++) { const u = i / NS; stations.push(CAR.L0 + (CAR.L1 - CAR.L0) * (0.5 - 0.5 * Math.cos(Math.PI * u))); }
  const ring = 2 * K, pos = [], nor = [], idx = [];
  const rows = [];
  for (const x of stations) {
    const ax = Math.abs(x);
    const ytop = ys(x);
    const ymin = 0.215 + 0.13 * sstep(1.25, 1.83, ax);
    const wmax = 0.795 - 0.075 * sstep(1.25, 1.83, ax) - (x > 0 ? 0.0 : 0.012 * sstep(1.2, 1.83, ax));
    const cab = sstep(0.88, 1.35, ytop);
    const wroof = lerp(0.72, 0.555, cab);
    const yb = Math.min(0.90, ytop - 0.15);
    const ctl = [
      [ymin, 0], [ymin, wmax - 0.22], [ymin + 0.045, wmax - 0.065], [ymin + 0.15, wmax],
      [yb - 0.05, wmax], [yb + 0.02, wmax - 0.012], [lerp(yb, ytop, 0.55), lerp(wmax - 0.03, wroof + 0.07, 0.55)],
      [ytop - 0.04, wroof + 0.015], [ytop - 0.012, wroof - 0.07], [ytop, wroof - 0.20], [ytop, 0.0],
    ];
    // Catmull-Rom → K+1 points
    const half = [];
    const nC = ctl.length - 1;
    for (let k = 0; k <= K; k++) {
      const f = k / K * nC, i = Math.min(nC - 1, Math.floor(f)), t = f - i;
      const p0 = ctl[Math.max(0, i - 1)], p1 = ctl[i], p2 = ctl[i + 1], p3 = ctl[Math.min(nC, i + 2)];
      half.push(crom(p0, p1, p2, p3, t));
    }
    // arrondi des extrémités
    let e = 1; const T = 0.215;
    if (x > CAR.L1 - T) { const t = (x - (CAR.L1 - T)) / T; e = Math.pow(Math.max(0, 1 - Math.pow(t, 3)), 1 / 3); }
    else if (x < CAR.L0 + T) { const t = ((CAR.L0 + T) - x) / T; e = Math.pow(Math.max(0, 1 - Math.pow(t, 3)), 1 / 3); }
    const yc = (ymin + ytop) * 0.5 + (ax > 1.2 ? -0.02 : 0);
    const row = [];
    for (let k = 0; k <= K; k++) { const y = yc + (half[k][0] - yc) * e, w = half[k][1] * e; row.push([y, w]); }
    // contour fermé : droite (z>0) de bas en haut, puis gauche de haut en bas
    const loop = [];
    for (let k = 0; k <= K; k++) loop.push([x, row[k][0], row[k][1]]);
    for (let k = K - 1; k >= 1; k--) loop.push([x, row[k][0], -row[k][1]]);
    rows.push(loop);
  }
  const S = rows.length;
  for (let i = 0; i < S; i++) for (let j = 0; j < ring; j++) pos.push(...rows[i][j]);
  const P = (i, j) => rows[Math.min(S - 1, Math.max(0, i))][((j % ring) + ring) % ring];
  for (let i = 0; i < S; i++) for (let j = 0; j < ring; j++) {
    const a = P(i + 1, j), b = P(i - 1, j), c = P(i, j + 1), d = P(i, j - 1);
    const tx = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], tj = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    let n = V3.cross(tj, tx); const l = V3.len(n);
    const p = rows[i][j]; const out = [p[0] - clamp(p[0], -1.4, 1.4), p[1] - 0.85, p[2]];
    if (l < 1e-9) n = V3.norm(out); else n = V3.scale(n, 1 / l);
    if (V3.dot(n, out) < 0) n = V3.scale(n, -1);
    nor.push(...n);
  }
  for (let i = 0; i < S - 1; i++) for (let j = 0; j < ring; j++) {
    const a = i * ring + j, b = i * ring + (j + 1) % ring, c = (i + 1) * ring + j, d = (i + 1) * ring + (j + 1) % ring;
    idx.push(a, c, b, b, c, d);
  }
  const verts = pos.length / 3, vb = new Float32Array(verts * 7);
  for (let i = 0; i < verts; i++) { vb.set([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], 0], i * 7); }
  return { vb, ib: new Uint32Array(idx) };
}
// ellipsoïde (rétroviseurs)
function buildEllipsoid(c, r, matId, nu = 14, nv = 10) {
  const vb = [], ib = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const a = i / nu * TAU, b = j / nv * Math.PI; const n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
    const nn = V3.norm([n[0] / r[0], n[1] / r[1], n[2] / r[2]]);
    vb.push(c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2], nn[0], nn[1], nn[2], matId);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c2 = a + nu + 1, d = c2 + 1; ib.push(a, c2, b, b, c2, d); }
  return { vb: new Float32Array(vb), ib: new Uint32Array(ib) };
}
function mergeMeshes(list) {
  let nv = 0, ni = 0; for (const m of list) { nv += m.vb.length; ni += m.ib.length; }
  const vb = new Float32Array(nv), ib = new Uint32Array(ni); let ov = 0, oi = 0, base = 0;
  for (const m of list) { vb.set(m.vb, ov); for (let i = 0; i < m.ib.length; i++) ib[oi + i] = m.ib[i] + base; ov += m.vb.length; oi += m.ib.length; base += m.vb.length / 7; }
  return { vb, ib };
}
// roue : axe local = +z (face extérieure), centre à l'origine
function buildWheel() {
  const prof = [[0.165, 0.060], [0.19, 0.083], [0.235, 0.093], [0.268, 0.088], [0.282, 0.068], [0.2865, 0.04], [0.2875, 0.0], [0.2865, -0.04], [0.282, -0.068], [0.268, -0.088], [0.235, -0.093], [0.19, -0.083], [0.165, -0.06]];
  const NA = 56, vb = [], ib = [];
  for (let a = 0; a <= NA; a++) {
    const ang = a / NA * TAU, c = Math.cos(ang), s = Math.sin(ang);
    for (let k = 0; k < prof.length; k++) {
      const r = prof[k][0], w = prof[k][1];
      const p0 = prof[Math.max(0, k - 1)], p1 = prof[Math.min(prof.length - 1, k + 1)];
      let nr = (p1[1] - p0[1]), nw = -(p1[0] - p0[0]); const l = Math.hypot(nr, nw) || 1; nr /= l; nw /= l; if (w < 0 && Math.abs(k - 6) > 5) { }
      // normale radiale/axiale (le profil va de l'extérieur +z vers -z) : on oriente vers l'extérieur
      let n = [c * nr, s * nr, nw]; const outv = [c * (r - 0.2), s * (r - 0.2), w * 2]; if (V3.dot(n, outv) < 0) n = V3.scale(n, -1);
      vb.push(c * r, s * r, w, n[0], n[1], n[2], 0);
    }
  }
  const pk = prof.length;
  for (let a = 0; a < NA; a++) for (let k = 0; k < pk - 1; k++) { const i0 = a * pk + k, i1 = i0 + 1, i2 = i0 + pk, i3 = i2 + 1; ib.push(i0, i2, i1, i1, i2, i3); }
  const mk = (z, r, mat, nz, n = 40) => { const base = vb.length / 7; vb.push(0, 0, z, 0, 0, nz, mat); for (let a = 0; a <= n; a++) { const ang = a / n * TAU; vb.push(Math.cos(ang) * r, Math.sin(ang) * r, z, 0, 0, nz, mat); } for (let a = 0; a < n; a++) ib.push(base, base + 1 + a, base + 2 + a); };
  mk(0.066, 0.178, 1, 1);    // face de jante
  mk(0.0, 0.17, 2, 1);       // frein
  mk(-0.17, 0.375, 3, 1, 48); // doublure de passage de roue (reste face au corps, côté extérieur)
  // la doublure est placée plus loin vers l'intérieur : face +z visible depuis l'extérieur
  return { vb: new Float32Array(vb), ib: new Uint32Array(ib) };
}

// ---------- glissière de sécurité et poteaux (anneau autour du pic) ----------
function buildRails(th0, th1) {
  const U = 4.45; // distance à l'axe de la route (vers l'extérieur)
  const prof = [[0.0, 0.48], [0.032, 0.53], [0.032, 0.585], [0.0, 0.625], [0.0, 0.665], [0.032, 0.705], [0.032, 0.76], [0.0, 0.80]];
  const vb = [], ib = [];
  const N = Math.round((th1 - th0) * W.R0 / 1.2);
  const P = (th, lat, y) => { const r = roadR(th) + U + lat; return [r * Math.cos(th), roadY(th) + y, r * Math.sin(th)]; };
  for (let i = 0; i <= N; i++) {
    const th = th0 + (th1 - th0) * i / N;
    for (let k = 0; k < prof.length; k++) { const p = P(th, prof[k][0], prof[k][1]); vb.push(p[0], p[1], p[2], Math.cos(th), 0.0, Math.sin(th), 0, th, 0.0, 0.0); }
  }
  const pk = prof.length;
  for (let i = 0; i < N; i++) for (let k = 0; k < pk - 1; k++) { const a = i * pk + k, b = a + 1, c = a + pk, d = c + 1; ib.push(a, c, b, b, c, d); }
  // normales : à partir du profil
  for (let i = 0; i <= N; i++) for (let k = 0; k < pk; k++) {
    const p0 = prof[Math.max(0, k - 1)], p1 = prof[Math.min(pk - 1, k + 1)];
    let nl = (p1[1] - p0[1]), ny = -(p1[0] - p0[0]); const l = Math.hypot(nl, ny) || 1; nl /= l; ny /= l;
    const th = th0 + (th1 - th0) * i / N, o = (i * pk + k) * 10; if (nl < 0) { nl = -nl; ny = -ny; }
    vb[o + 3] = Math.cos(th) * nl; vb[o + 4] = ny; vb[o + 5] = Math.sin(th) * nl;
  }
  // poteaux
  const base0 = vb.length / 10, NP = Math.round((th1 - th0) * W.R0 / 3.9);
  const box = (th, hw, hd, y0, y1) => {
    const c = P(th, 0.17, 0), tx = [-Math.sin(th), 0, Math.cos(th)], rx = [Math.cos(th), 0, Math.sin(th)];
    const corners = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) corners.push([c[0] + rx[0] * hd * sz + tx[0] * hw * sx, 0, c[2] + rx[2] * hd * sz + tx[2] * hw * sx]);
    const faces = [[0, 1, [-1, 0, 0]], [1, 3, [0, 0, 1]], [3, 2, [1, 0, 0]], [2, 0, [0, 0, -1]]];
    const ry = roadY(th);
    for (const [a, b, nn] of faces) {
      const nw = V3.norm(V3.add(V3.scale(tx, nn[0]), V3.scale(rx, nn[2])));
      const b0 = vb.length / 10;
      for (const [cc, yy] of [[corners[a], y0], [corners[b], y0], [corners[a], y1], [corners[b], y1]]) vb.push(cc[0], ry + yy, cc[2], nw[0], nw[1], nw[2], 1, th, yy, 0);
      ib.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
    }
    const b0 = vb.length / 10; // dessus
    for (const cc of [corners[0], corners[1], corners[2], corners[3]]) vb.push(cc[0], ry + y1, cc[2], 0, 1, 0, 1, th, y1, 0);
    ib.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
  };
  for (let i = 0; i <= NP; i++) { const th = th0 + (th1 - th0) * i / NP; box(th, 0.045, 0.06, -0.1, 0.84); }
  return { vb: new Float32Array(vb), ib: new Uint32Array(ib) };
}
