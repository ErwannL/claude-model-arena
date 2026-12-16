'use strict';
/* ===== Le monde : un col enneigé enroulé autour d'un pic, au-dessus d'une mer de nuages ===== */
const W = {
  Y0: 64,            // altitude de la route au-dessus du sommet des nuages (y = 0)
  R0: 200,           // rayon moyen de la route
  halfRoad: 3.6,
  shelf: 4.8,
  sunAz: rad(38),    // azimut du soleil (angle dans le plan xz, depuis le pic)
  sunEl: rad(6.5),   // hauteur du soleil
  thIce: 0.37,       // centre angulaire du verglas
  iceHalf: 24,       // demi-longueur (m)
  thRail: rad(8),    // position angulaire de l'impact
  cloudY: 0,
};
function roadR(th) { return W.R0 + 14 * Math.sin(2 * th + 0.7) + 6 * Math.sin(4 * th + 2.1); }
function roadY(th) { return W.Y0 + 2.2 * Math.sin(2 * th + 1.0); }
// point de la route : theta, décalage latéral s (positif = vers l'intérieur / la montagne)
function roadXZ(th, s) { const r = roadR(th) - s; return [r * Math.cos(th), r * Math.sin(th)]; }

const OUT_U = [0, 4.8, 7, 12, 18, 26, 38, 55, 80, 120, 200, 400, 2000];
const OUT_D = [0, -0.2, -2.5, -14, -26, -46, -68, -100, -135, -190, -280, -480, -1500];
function profileOut(u) {
  if (u <= 0) return 0;
  if (u >= OUT_U[OUT_U.length - 1]) return OUT_D[OUT_D.length - 1];
  let i = 0; while (i < OUT_U.length - 2 && u > OUT_U[i + 1]) i++;
  const t = (u - OUT_U[i]) / (OUT_U[i + 1] - OUT_U[i]);
  const e = 0.82 * t + 0.18 * t * t * (3 - 2 * t);
  return OUT_D[i] + (OUT_D[i + 1] - OUT_D[i]) * e;
}
function Hnear(x, z) {
  const rho = Math.hypot(x, z), th = Math.atan2(z, x);
  const Rr = roadR(th), s = Rr - rho, ry = roadY(th);
  let nat;
  if (s >= 0) {
    const a = s;
    const aw = a + 22 * gnoise(x * 0.012, z * 0.012, 17);
    nat = W.Y0 + 0.62 * aw + 0.0034 * aw * aw + 240 * Math.exp(-(rho * rho) / 6400);
    nat += 2.6 * (1 - Math.exp(-Math.max(a - 4.8, 0) / 2.2));
    nat += (ridged(x * 0.008, z * 0.008, 6, 11) - 0.40) * 300 * sstep(6, 90, a);
    nat += fbm(x * 0.07, z * 0.07, 3, 3) * 2.2 * sstep(5, 20, a);
  } else {
    const u = -s * (1 + 0.26 * gnoise(th * 3.0, 0.5, 5) + 0.20 * gnoise(th * 9.0 + 3, 1.5, 6) + 0.14 * gnoise(th * 27.0 + 1, 2.5, 8)) - 8 * gnoise(th * 6.0, 2.5, 7);
    nat = W.Y0 + profileOut(u);
    nat += (ridged(x * 0.02, z * 0.02, 4, 21) - 0.35) * 22 * sstep(5, 45, u);
    nat += fbm(x * 0.09, z * 0.09, 3, 8) * 2.6 * sstep(5, 22, u);
  }
  const w = 1 - sstep(W.shelf, 9.5, Math.abs(s));
  return lerp(nat, ry, w);
}
function Hfar(x, z) {
  const rho = Math.hypot(x, z);
  const wx = x + 700 * gnoise(x / 1700, z / 1700, 31), wz = z + 700 * gnoise(x / 1700 + 7.3, z / 1700, 32);
  const r = ridged(wx / 2600, wz / 2600, 5, 40);
  const rp = sstep(0.50, 0.93, r);
  let h = rp * 1150 - 330 + 30 * fbm(x / 500, z / 500, 3, 9) * (0.3 + rp);
  // le soleil doit passer entre les pics
  const az = Math.atan2(z, x); let da = Math.abs(az - W.sunAz); if (da > Math.PI) da = TAU - da;
  const win = Math.exp(-(da * da) / (2 * 0.36 * 0.36));
  h = lerp(h, Math.min(h, 90), win * sstep(900, 2500, rho));
  const m = sstep(1300, 3600, rho);
  return lerp(-900, h, m);
}
function H(x, z) { return smax(Hnear(x, z), Hfar(x, z), 40); }

// ---------- directions ----------
const SUN = (() => { const c = Math.cos(W.sunEl); return V3.norm([c * Math.cos(W.sunAz), Math.sin(W.sunEl), c * Math.sin(W.sunAz)]); })();

// ---------- niveaux de détail : anneaux de tuiles ----------
const TERRAIN_LEVELS = [
  { half: 300, step: 1.0 }, { half: 1200, step: 4.0 }, { half: 4800, step: 16 }, { half: 19200, step: 64 },
];
function buildTerrainLevel(lv, innerHalf, tiles, flat) {
  const n = Math.round(2 * lv.half / lv.step), N = n + 1;
  const hg = new Float32Array((N + 2) * (N + 2));
  const x0 = -lv.half - lv.step;
  for (let j = 0; j < N + 2; j++) for (let i = 0; i < N + 2; i++) hg[j * (N + 2) + i] = flat ? 0 : H(x0 + i * lv.step, x0 + j * lv.step);
  const at = (i, j) => hg[(j + 1) * (N + 2) + (i + 1)];
  const T = tiles, cells = Math.ceil(n / T);
  const out = [];
  for (let tj = 0; tj < T; tj++) for (let ti = 0; ti < T; ti++) {
    const ci0 = ti * cells, cj0 = tj * cells, ci1 = Math.min(n, ci0 + cells), cj1 = Math.min(n, cj0 + cells);
    if (ci1 <= ci0 || cj1 <= cj0) continue;
    const wx0 = -lv.half + ci0 * lv.step, wx1 = -lv.half + ci1 * lv.step, wz0 = -lv.half + cj0 * lv.step, wz1 = -lv.half + cj1 * lv.step;
    if (innerHalf && wx0 >= -innerHalf && wx1 <= innerHalf && wz0 >= -innerHalf && wz1 <= innerHalf) continue; // sous le niveau plus fin
    const nx = ci1 - ci0 + 1, nz = cj1 - cj0 + 1;
    const vb = new Float32Array(nx * nz * 4); // x,y,z + normale packée
    const nb = new Int8Array(vb.buffer);
    let ymin = 1e9, ymax = -1e9;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const gi = ci0 + i, gj = cj0 + j, o = (j * nx + i) * 4;
      const y = at(gi, gj);
      vb[o] = -lv.half + gi * lv.step; vb[o + 1] = y - (innerHalf ? lv.step * 0.04 : 0); vb[o + 2] = -lv.half + gj * lv.step;
      const dx = (at(gi + 1, gj) - at(gi - 1, gj)) / (2 * lv.step), dz = (at(gi, gj + 1) - at(gi, gj - 1)) / (2 * lv.step);
      const l = Math.hypot(dx, 1, dz); nb[o * 4 + 12] = Math.round(-dx / l * 127); nb[o * 4 + 13] = Math.round(1 / l * 127); nb[o * 4 + 14] = Math.round(-dz / l * 127); nb[o * 4 + 15] = 0;
      ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
    }
    const ib = new Uint32Array((nx - 1) * (nz - 1) * 6); let k = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      ib[k++] = a; ib[k++] = c; ib[k++] = b; ib[k++] = b; ib[k++] = c; ib[k++] = d;
    }
    out.push({ vb, ib, bmin: [wx0, ymin - 2, wz0], bmax: [wx1, ymax + 2, wz1], level: lv });
  }
  return out;
}
// ---------- visibilité du soleil précalculée (ombres du relief à grande échelle) ----------
function bakeSunVisibility(size, half) {
  const step = 2 * half / size, hg = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) hg[j * size + i] = H(-half + (i + 0.5) * step, -half + (j + 0.5) * step);
  const bil = (x, z) => {
    const fx = (x + half) / step - 0.5, fz = (z + half) / step - 0.5;
    if (fx < 0 || fz < 0 || fx >= size - 1 || fz >= size - 1) return -1e4;
    const ix = Math.floor(fx), iz = Math.floor(fz), ux = fx - ix, uz = fz - iz;
    const a = hg[iz * size + ix], b = hg[iz * size + ix + 1], c = hg[(iz + 1) * size + ix], d = hg[(iz + 1) * size + ix + 1];
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  const out = new Uint8Array(size * size * 4);
  const lx = SUN[0] / Math.hypot(SUN[0], SUN[2]), lz = SUN[2] / Math.hypot(SUN[0], SUN[2]), slope = SUN[1] / Math.hypot(SUN[0], SUN[2]);
  const marchVis = (x, y, z) => {
    let vis = 1, t = step * 1.5;
    for (let k = 0; k < 90; k++) {
      const px = x + lx * t, pz = z + lz * t, py = y + slope * t;
      const h = bil(px, pz); if (h < -9000) break;
      const d = py - h; // distance verticale au relief
      vis = Math.min(vis, clamp(d / (0.10 * t + 4), 0, 1));
      if (vis <= 0) break; t *= 1.045; if (t > 7000) break;
    }
    return vis;
  };
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = -half + (i + 0.5) * step, z = -half + (j + 0.5) * step, h = hg[j * size + i];
    const o = (j * size + i) * 4;
    out[o] = Math.round(sstep(0, 1, marchVis(x, h + 0.5, z)) * 255);          // à la surface du relief
    out[o + 1] = Math.round(sstep(0, 1, marchVis(x, W.cloudY + 6, z)) * 255);  // à la surface des nuages
    out[o + 2] = Math.round(clamp((h + 150) / 700, 0, 1) * 255);
    out[o + 3] = 255;
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = { H };
