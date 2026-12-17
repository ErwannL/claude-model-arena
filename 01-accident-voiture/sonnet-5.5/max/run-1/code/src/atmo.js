// ───────────────────────────────────────────────────────────────────────────
//  atmo.js — atmosphère côté CPU : couleur du soleil, cube ambiant, lecture de la LUT du ciel.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F;
  const A = F.Atmo = {};
  const Rg = 6360e3, Ra = 6460e3;
  const bR = [5.8e-6, 13.5e-6, 33.1e-6], bM = 21e-6 * 1.11, bO = [0.65e-6, 1.881e-6, 0.085e-6];
  function raySph(ox, oy, dx, dy, R) { const b = ox * dx + oy * dy, c = ox * ox + oy * oy - R * R, d = b * b - c; return d < 0 ? -1 : -b + Math.sqrt(d); }
  // transmittance du soleil (élévation el en rad) vu d'une altitude h0
  A.sunTrans = function (el, h0) {
    const ox = 0, oy = Rg + h0, dx = Math.cos(el), dy = Math.sin(el);
    // bloqué par la Terre ?
    const b = ox * dx + oy * dy, c = ox * ox + oy * oy - Rg * Rg, disc = b * b - c;
    if (disc > 0 && -b - Math.sqrt(disc) > 0) return [0, 0, 0];
    const tMax = raySph(ox, oy, dx, dy, Ra), n = 64; let odR = 0, odM = 0, odO = 0;
    for (let i = 0; i < n; i++) {
      const t = tMax * (i + 0.5) / n, h = Math.hypot(ox + dx * t, oy + dy * t) - Rg, ds = tMax / n;
      odR += Math.exp(-h / 8000) * ds; odM += Math.exp(-h / 1200) * ds; odO += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds;
    }
    return [0, 1, 2].map(k => Math.exp(-(bR[k] * odR + bM * odM + bO[k] * odO)));
  };
  // lecture bilinéaire de la LUT (Float32Array RGBA, w×h)
  A.lut = null; A.lw = 0; A.lh = 0;
  A.setLUT = (data, w, h) => { A.lut = data; A.lw = w; A.lh = h; };
  A.sky = function (dx, dy, dz, sunAzX, sunAzZ, out = [0, 0, 0]) {
    const el = Math.asin(Math.min(1, Math.max(0, dy)));
    const hl = Math.hypot(dx, dz) || 1e-7; const c = (dx * sunAzX + dz * sunAzZ) / hl / (Math.hypot(sunAzX, sunAzZ) || 1);
    const relAz = Math.acos(Math.min(1, Math.max(-1, c)));
    const u = Math.sqrt(relAz / Math.PI), v = Math.sqrt(el / 1.5707963);
    const fx = Math.min(A.lw - 1.001, Math.max(0, u * A.lw - 0.5)), fy = Math.min(A.lh - 1.001, Math.max(0, v * A.lh - 0.5));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, L = A.lut, w = A.lw;
    for (let k = 0; k < 3; k++) {
      const a = L[(iy * w + ix) * 4 + k], b = L[(iy * w + ix + 1) * 4 + k], c2 = L[((iy + 1) * w + ix) * 4 + k], d = L[((iy + 1) * w + ix + 1) * 4 + k];
      out[k] = (a + (b - a) * ax) * (1 - ay) + (c2 + (d - c2) * ax) * ay;
    }
    return out;
  };
  // cube ambiant (6 couleurs) : irradiance/π reçue par une normale ± x, ± y, ± z ; sunDir = [x,y,z] unité
  const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  A.ambientCube = function (sunDir, sunCol, groundAlbedo = 0.16) {
    const acc = faces.map(() => [0, 0, 0]); const NA = 24, NE = 12; const tmp = [0, 0, 0];
    const sazX = sunDir[0], sazZ = sunDir[2];
    // luminance moyenne du ciel (pour le rebond du sol)
    let zen = A.sky(0, 1, 0, sazX, sazZ, [0, 0, 0]);
    for (let ie = 0; ie < NE * 2; ie++) {
      const el = -Math.PI / 2 + (ie + 0.5) / (NE * 2) * Math.PI; const ce = Math.cos(el), se = Math.sin(el);
      for (let ia = 0; ia < NA; ia++) {
        const az = (ia + 0.5) / NA * 2 * Math.PI; const dx = ce * Math.cos(az), dy = se, dz = ce * Math.sin(az);
        const dO = ce * (Math.PI / (NE * 2)) * (2 * Math.PI / NA);
        let L;
        if (dy >= 0) { L = A.sky(dx, dy, dz, sazX, sazZ, tmp); }
        else {
          const sun = Math.max(sunDir[1], 0.02);
          L = [groundAlbedo * (sunCol[0] * sun + zen[0] * 0.7), groundAlbedo * (sunCol[1] * sun + zen[1] * 0.7), groundAlbedo * (sunCol[2] * sun + zen[2] * 0.7)];
        }
        for (let f = 0; f < 6; f++) {
          const c = dx * faces[f][0] + dy * faces[f][1] + dz * faces[f][2]; if (c <= 0) continue;
          const w = c * dO / Math.PI; acc[f][0] += L[0] * w; acc[f][1] += L[1] * w; acc[f][2] += L[2] * w;
        }
      }
    }
    return acc;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
