// ───────────────────────────────────────────────────────────────────────────
//  terrain.js — maillage du relief (quadtree à niveaux de détail + jupes), ruban de route,
//  carte d'horizon (ombres portées de la montagne pour n'importe quelle hauteur de soleil).
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, W = F.World;
  const { floor, min, max, hypot, sqrt, abs, atan2, tan, sin, cos, PI } = Math;
  const T = F.Terrain = {};
  const N = 32;                        // cellules par tuile
  const NV = N + 3;                    // sommets avec jupe
  T.N = N;

  // ── indices partagés par toutes les tuiles ────────────────────────────────
  function tileIndices() {
    const idx = new Uint16Array((N + 2) * (N + 2) * 6); let k = 0;
    for (let j = 0; j < N + 2; j++) for (let i = 0; i < N + 2; i++) {
      const a = j * NV + i, b = a + 1, c = a + NV, d = c + 1;
      if (((i + j) & 1) === 0) { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
      else { idx[k++] = a; idx[k++] = c; idx[k++] = d; idx[k++] = a; idx[k++] = d; idx[k++] = b; }
    }
    return idx;
  }

  // ── quadtree ─────────────────────────────────────────────────────────────
  // foci : [{x,z,r,minSize,K}] ; une tuile est subdivisée tant que sa taille dépasse la taille exigée au point le plus proche
  function reqSize(foci, x0, z0, s) {
    let req = 1e9;
    for (const f of foci) {
      const dx = max(x0 - f.x, 0, f.x - (x0 + s)), dz = max(z0 - f.z, 0, f.z - (z0 + s));
      const d = max(0, hypot(dx, dz) - f.r);
      const r = f.minSize + f.K * d;
      if (r < req) req = r;
    }
    return req;
  }
  // quadtree équilibré (écart d'un seul niveau entre voisins) : pas de fissures, raccords par accrochage des sommets impairs
  T.plan = function (rootX, rootZ, rootSize, foci, minSize = 16) {
    const mk = (x0, z0, s) => ({ x0, z0, s, kids: null });
    const root = mk(rootX, rootZ, rootSize);
    (function rec(n) {
      const req = reqSize(foci, n.x0, n.z0, n.s);
      if (n.s > req && n.s > minSize) { const h = n.s / 2; n.kids = [mk(n.x0, n.z0, h), mk(n.x0 + h, n.z0, h), mk(n.x0, n.z0 + h, h), mk(n.x0 + h, n.z0 + h, h)]; n.kids.forEach(rec); }
    })(root);
    const leafAt = (x, z) => { let n = root; if (x < rootX || z < rootZ || x >= rootX + rootSize || z >= rootZ + rootSize) return null; while (n.kids) { const h = n.s / 2; n = n.kids[(x >= n.x0 + h ? 1 : 0) + (z >= n.z0 + h ? 2 : 0)]; } return n; };
    const leaves = () => { const L = []; (function r(n) { if (n.kids) n.kids.forEach(r); else L.push(n); })(root); return L; };
    for (let it = 0; it < 12; it++) {
      let changed = false;
      for (const L of leaves()) {
        const e = L.s * 0.5, eps = L.s * 0.01;
        const probes = [[L.x0 - eps, L.z0 + e], [L.x0 + L.s + eps, L.z0 + e], [L.x0 + e, L.z0 - eps], [L.x0 + e, L.z0 + L.s + eps],
          [L.x0 - eps, L.z0 + L.s * 0.25], [L.x0 - eps, L.z0 + L.s * 0.75], [L.x0 + L.s + eps, L.z0 + L.s * 0.25], [L.x0 + L.s + eps, L.z0 + L.s * 0.75],
          [L.x0 + L.s * 0.25, L.z0 - eps], [L.x0 + L.s * 0.75, L.z0 - eps], [L.x0 + L.s * 0.25, L.z0 + L.s + eps], [L.x0 + L.s * 0.75, L.z0 + L.s + eps]];
        for (const [px, pz] of probes) { const nb = leafAt(px, pz); if (nb && nb.s * 2 < L.s) { const h = L.s / 2; L.kids = [mk(L.x0, L.z0, h), mk(L.x0 + h, L.z0, h), mk(L.x0, L.z0 + h, h), mk(L.x0 + h, L.z0 + h, h)]; changed = true; break; } }
      }
      if (!changed) break;
    }
    const out = leaves();
    // drapeaux : côté adjacent à un voisin plus grossier (W, E, N(z-), S(z+))
    for (const L of out) {
      const eps = L.s * 0.01, e = L.s * 0.5;
      const chk = (px, pz) => { const nb = leafAt(px, pz); return nb && nb.s > L.s * 1.5; };
      L.coarse = [chk(L.x0 - eps, L.z0 + e), chk(L.x0 + L.s + eps, L.z0 + e), chk(L.x0 + e, L.z0 - eps), chk(L.x0 + e, L.z0 + L.s + eps)];
    }
    return out;
  };

  // ── génération d'une tuile : positions + normales ─────────────────────────
  const _hbuf = new Float32Array(NV * NV);
  T.buildTile = function (x0, z0, s, coarse = [false, false, false, false]) {
    const step = s / N, H = _hbuf;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) H[j * NV + i] = W.height(x0 + (i - 1) * step, z0 + (j - 1) * step, step);
    // accrochage aux voisins plus grossiers : sommets impairs du bord = moyenne des pairs
    for (let a = 1; a < N; a += 2) {
      const k = a + 1; // index grille (1..N+1)
      if (coarse[0]) H[k * NV + 1] = 0.5 * (H[(k - 1) * NV + 1] + H[(k + 1) * NV + 1]);
      if (coarse[1]) H[k * NV + N + 1] = 0.5 * (H[(k - 1) * NV + N + 1] + H[(k + 1) * NV + N + 1]);
      if (coarse[2]) H[1 * NV + k] = 0.5 * (H[1 * NV + k - 1] + H[1 * NV + k + 1]);
      if (coarse[3]) H[(N + 1) * NV + k] = 0.5 * (H[(N + 1) * NV + k - 1] + H[(N + 1) * NV + k + 1]);
    }
    const out = new Float32Array(NV * NV * 6);
    let miny = 1e9, maxy = -1e9;
    const skirt = step * 0.12 + 0.6;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const ci = min(max(i, 1), N + 1), cj = min(max(j, 1), N + 1);      // coordonnées de la valeur réelle
      const h = H[cj * NV + ci];
      const hx = (H[cj * NV + ci + 1] - H[cj * NV + ci - 1]) / (2 * step), hz = (H[(cj + 1) * NV + ci] - H[(cj - 1) * NV + ci]) / (2 * step);
      const nl = sqrt(hx * hx + 1 + hz * hz);
      const o = (j * NV + i) * 6;
      const isSkirt = i === 0 || j === 0 || i === NV - 1 || j === NV - 1;
      out[o] = x0 + (ci - 1) * step; out[o + 1] = h - (isSkirt ? skirt : 0); out[o + 2] = z0 + (cj - 1) * step;
      out[o + 3] = -hx / nl; out[o + 4] = 1 / nl; out[o + 5] = -hz / nl;
      if (h < miny) miny = h; if (h > maxy) maxy = h;
    }
    return { verts: out, minY: miny - skirt, maxY: maxy };
  };

  T.buildAll = function (glh, foci, root) {
    const gl = glh.gl;
    const leaves = T.plan(root.x, root.z, root.size, foci, root.minSize || 16);
    const ib = glh.buffer(tileIndices(), gl.ELEMENT_ARRAY_BUFFER);
    const tiles = [];
    const t0 = performance.now();
    for (const lf of leaves) {
      const tb = T.buildTile(lf.x0, lf.z0, lf.s, lf.coarse);
      const vb = glh.buffer(tb.verts);
      const vao = glh.vao(vb, [{ loc: 0, size: 3, offset: 0 }, { loc: 1, size: 3, offset: 12 }], 24, ib);
      tiles.push({ vao, x0: lf.x0, z0: lf.z0, s: lf.s, minY: tb.minY, maxY: tb.maxY, vb });
    }
    console.log(`terrain: ${tiles.length} tuiles, ${(tiles.length * NV * NV / 1e6).toFixed(2)} M sommets, ${(performance.now() - t0).toFixed(0)} ms`);
    return { tiles, indexCount: (N + 2) * (N + 2) * 6, ib };
  };

  // ═══ Ruban de route ═════════════════════════════════════════════════════════
  // sommets : pos(3) normal(3) uv(2) = (décalage latéral en m, abscisse curviligne)
  T.buildRoadMesh = function (glh) {
    const gl = glh.gl, road = W.road;
    const offs = [-4.9, -4.35, -W.HALF_W, -W.HALF_W + 0.28, -1.6, 0, 1.6, W.HALF_W - 0.28, W.HALF_W, 4.35, 4.9];
    const NOFF = offs.length;
    const verts = [], idx = [];
    let rows = 0;
    const ra = {};
    const sStart = road.sDrawStart, sEnd = road.sDrawEnd;
    for (let s = sStart; s <= sEnd; s += 1.5) {
      W.roadAt(s, ra);
      // normale gauche du sens de marche : (tz, -tx) en repère (x, z) — cf. nearestRoad
      const lx = ra.tz, lz = -ra.tx;
      for (let k = 0; k < NOFF; k++) {
        const o = offs[k]; const x = ra.x + lx * o, z = ra.z + lz * o;
        const y = W.height(x, z) + 0.035;
        const n = W.normal(x, z, 0.6);
        verts.push(x, y, z, n[0], n[1], n[2], o, s);
      }
      rows++;
    }
    for (let r = 0; r < rows - 1; r++) for (let k = 0; k < NOFF - 1; k++) {
      const a = r * NOFF + k, b = a + 1, c = a + NOFF, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const vb = glh.buffer(new Float32Array(verts));
    const ib = glh.buffer(new Uint32Array(idx), gl.ELEMENT_ARRAY_BUFFER);
    const vao = glh.vao(vb, [{ loc: 0, size: 3, offset: 0 }, { loc: 1, size: 3, offset: 12 }, { loc: 2, size: 2, offset: 24 }], 32, ib);
    return { vao, count: idx.length, type: gl.UNSIGNED_INT };
  };

  // ═══ Carte d'horizon ════════════════════════════════════════════════════════
  // Pour chaque texel (x,z) : angle d'élévation maximal du relief dans la direction du soleil (azimut fixe).
  // Ombre portée : soleil caché si son élévation < horizon (avec pénombre).
  T.buildHorizon = function (glh, dom, sunAz) {
    // dom = {x0, z0, w, h, texels} ; grille grossière de hauteurs puis marche vers le soleil
    const gl = glh.gl;
    const TW = dom.tw, TH = dom.th;
    const gx = 1024, gz = Math.round(1024 * dom.h / dom.w);
    const cellX = dom.w / gx, cellZ = dom.h / gz;
    const t0 = performance.now();
    const Hc = new Float32Array(gx * gz);
    for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) Hc[j * gx + i] = W.height(dom.x0 + (i + 0.5) * cellX, dom.z0 + (j + 0.5) * cellZ);
    const t1 = performance.now();
    const sampleH = (x, z) => {
      const fx = (x - dom.x0) / cellX - 0.5, fz = (z - dom.z0) / cellZ - 0.5;
      if (fx < 0 || fz < 0 || fx >= gx - 1 || fz >= gz - 1) return -1e9;
      const ix = fx | 0, iz = fz | 0, ax = fx - ix, az = fz - iz;
      const a = Hc[iz * gx + ix], b = Hc[iz * gx + ix + 1], c = Hc[(iz + 1) * gx + ix], d = Hc[(iz + 1) * gx + ix + 1];
      return (a + (b - a) * ax) * (1 - az) + (c + (d - c) * ax) * az;
    };
    const sx = sunAz[0], sz = sunAz[1];
    const data = new Float32Array(TW * TH);
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
      const x = dom.x0 + (i + 0.5) / TW * dom.w, z = dom.z0 + (j + 0.5) / TH * dom.h;
      const h0 = sampleH(x, z); let best = -0.05;
      if (h0 > -1e8) {
        let d = 12;
        for (let k = 0; k < 80; k++) {
          const px = x + sx * d, pz = z + sz * d; const hh = sampleH(px, pz);
          if (hh < -1e8) break;
          const a = Math.atan2(hh - h0, d); if (a > best) best = a;
          d *= 1.075 + 0.0;
        }
      } else best = 0;
      data[j * TW + i] = best;
    }
    console.log(`horizon: grille ${((t1 - t0)).toFixed(0)} ms, marche ${(performance.now() - t1).toFixed(0)} ms`);
    const tex = glh.tex2D(TW, TH, gl.R32F, gl.RED, gl.FLOAT, data, { filter: gl.LINEAR });
    return { tex, dom, data };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
