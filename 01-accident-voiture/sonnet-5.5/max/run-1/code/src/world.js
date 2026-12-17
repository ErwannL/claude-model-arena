// ───────────────────────────────────────────────────────────────────────────
//  world.js — le paysage : relief aligné sur la route, route, virage, vallée.
//  Repère : x = est, y = haut, z = sud.  Le soleil se couche à l'ouest (−x).
//  L'origine (0,0) est l'entrée du virage où la voiture quittera la route.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F;
  const { sin, cos, sqrt, abs, floor, min, max, PI, exp, atan2, hypot, pow, log } = Math;
  const W = F.World = {};
  const sm = F.smoothstep;

  const R_BEND = 21;           // rayon du virage (axe de la chaussée)
  const BEND_ANG = 110 * PI / 180;
  const HALF_W = 3.15;         // demi-largeur de chaussée
  const SHOULDER = 1.25;       // accotement
  const YR0 = 480;             // altitude de la route à l'entrée du virage
  W.HALF_W = HALF_W; W.R_BEND = R_BEND; W.SHOULDER = SHOULDER; W.YR0 = YR0; W.BEND_ANG = BEND_ANG;

  function V2len(a, b) { return hypot(a[0] - b[0], a[1] - b[1]); }

  // ═══ 1. Tracé de la route ══════════════════════════════════════════════════
  // Le tracé réel (dessiné) va de x≈2900 (est) jusqu'au point (−640,−640) ; il est prolongé aux deux bouts par un
  // « fantôme » non dessiné pour que le relief reste cohérent très loin.
  const road = W.road = { P: [], S: [], T: [], Y: [], N: 0, len: 0 };
  (function initRoad() {
    const pts = [];
    const cr = (ctrl, ghostA, ghostB) => { // Catmull-Rom sur points (x,z)
      const c = ctrl.slice(); c.unshift(ghostA); c.push(ghostB);
      for (let i = 1; i < c.length - 2; i++) {
        const seg = V2len(c[i], c[i + 1]); const n = max(2, Math.ceil(seg / 2));
        for (let k = 0; k < n; k++) { const p = F.catmull([c[i - 1][0], 0, c[i - 1][1]], [c[i][0], 0, c[i][1]], [c[i + 1][0], 0, c[i + 1][1]], [c[i + 2][0], 0, c[i + 2][1]], k / n); pts.push([p[0], p[2]]); }
      }
    };
    // fantôme est (x décroissant), puis tronçon bas serpentant le long du versant
    const low = [[14000, 0], [9000, 20], [6000, 40], [4600, 55], [3600, 62], [2900, 70], [2600, 98], [2300, 122], [2000, 150], [1750, 142], [1500, 128], [1300, 150], [1120, 144], [960, 116], [800, 84], [650, 70], [520, 82], [400, 70], [300, 44], [215, 24], [140, 10], [75, 2.5], [28, 0.3]];
    cr(low, [16000, -10], [-10, 0]);
    // droite finale puis virage à droite (ouest → nord)
    for (let x = 22; x > 0; x -= 2) pts.push([x, 0]);
    const nArc = Math.ceil(R_BEND * BEND_ANG / 1.5);
    for (let i = 0; i <= nArc; i++) { const phi = BEND_ANG * i / nArc; pts.push([-R_BEND * sin(phi), -R_BEND + R_BEND * cos(phi)]); }
    // sortie du virage : cap nord-nord-est, la route monte puis revient vers l'ouest ; prolongement fantôme lointain
    const ex = -R_BEND * sin(BEND_ANG), ez = -R_BEND + R_BEND * cos(BEND_ANG);
    const tx = -cos(BEND_ANG), tz = -sin(BEND_ANG); // tangente en fin d'arc
    const outC = [[ex + tx * 38, ez + tz * 38], [ex + tx * 90 + 4, ez + tz * 90], [ex + tx * 150 + 12, ez + tz * 150 - 6], [ex + tx * 215 + 6, ez + tz * 215 - 10], [ex + tx * 290 - 26, ez + tz * 290 - 8], [ex + tx * 360 - 80, ez + tz * 360 + 10],
      [-30, -450], [-100, -540], [-200, -610], [-330, -650], [-480, -660], [-640, -640],
      [-1000, -600], [-1800, -520], [-3000, -380], [-5000, -150], [-8000, 100], [-12000, 300], [-16000, 500]];
    cr(outC, [ex - tx * 1.5, ez - tz * 1.5], [-18000, 600]);
    // dédoublonne
    const dd = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (V2len(pts[i], dd[dd.length - 1]) > 0.4) dd.push(pts[i]);
    // rééchantillonnage ≈ 1.5 m (plus lâche sur les fantômes)
    const out = [dd[0]];
    for (let i = 1; i < dd.length; i++) {
      let a = out[out.length - 1], b = dd[i]; let d = V2len(a, b);
      const step = (abs(b[0]) > 3200 || b[0] < -700) ? 12 : 1.5;
      while (d >= step) { const t = step / d; const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push(p); a = p; d = V2len(a, b); }
    }
    road.P = out; road.N = out.length;
    road.S = new Float32Array(out.length); let s = 0;
    for (let i = 0; i < out.length; i++) { if (i) s += V2len(out[i], out[i - 1]); road.S[i] = s; }
    road.len = s;
    road.T = out.map((p, i) => { const a = out[max(0, i - 2)], b = out[min(out.length - 1, i + 2)]; const dx = b[0] - a[0], dz = b[1] - a[1], l = hypot(dx, dz) || 1; return [dx / l, dz / l]; });
    let i0 = 0, best = 1e9; for (let i = 0; i < out.length; i++) { const d = hypot(out[i][0], out[i][1]); if (d < best) { best = d; i0 = i; } }
    road.iEntry = i0; road.sEntry = road.S[i0];
    road.sBendEnd = road.sEntry + R_BEND * BEND_ANG;
    // portion dessinée
    let iStart = 0; while (iStart < out.length && out[iStart][0] > 2900) iStart++;
    let iEnd = out.length - 1; while (iEnd > 0 && out[iEnd][0] < -650) iEnd--;
    road.sDrawStart = road.S[iStart]; road.sDrawEnd = road.S[iEnd];
    // profil en long : descend de 4,5 % vers l'ouest, plat dans le virage, remonte à 6 % ensuite (plafonné loin)
    const y0 = new Float32Array(out.length);
    for (let i = 0; i < out.length; i++) {
      const sx = road.S[i] - road.sEntry;
      if (sx < 0) y0[i] = YR0 + 0.045 * min(-sx, 6000) * 0.92;
      else if (sx < R_BEND * BEND_ANG) y0[i] = YR0 + 0.0;
      else y0[i] = YR0 + 0.06 * min(sx - R_BEND * BEND_ANG, 1100);
    }
    const y1 = new Float32Array(out.length);
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < out.length; i++) { let a = 0, c = 0; for (let k = -14; k <= 14; k++) { const j = i + k; if (j >= 0 && j < out.length) { a += y0[j]; c++; } } y1[i] = a / c; }
      y0.set(y1);
    }
    road.Y = y0;
    // tableaux typés (accès rapide)
    road.X = new Float64Array(out.length); road.Z = new Float64Array(out.length);
    road.TX = new Float64Array(out.length); road.TZ = new Float64Array(out.length);
    for (let i = 0; i < out.length; i++) { road.X[i] = out[i][0]; road.Z[i] = out[i][1]; road.TX[i] = road.T[i][0]; road.TZ[i] = road.T[i][1]; }
    // polylignes décimées (écart ≤ tol) pour les requêtes plus lointaines
    const decimate = (tol, maxLen) => {
      const cp = [0]; let last = 0;
      for (let i = 2; i < out.length; i++) {
        const a = out[last], b = out[i]; let ok = V2len(a, b) < maxLen;
        if (ok) { const ex2 = b[0] - a[0], ez2 = b[1] - a[1], l = hypot(ex2, ez2) || 1; for (let k = last + 1; k < i; k++) { const dd2 = abs((out[k][0] - a[0]) * ez2 - (out[k][1] - a[1]) * ex2) / l; if (dd2 > tol) { ok = false; break; } } }
        if (!ok) { cp.push(i - 1); last = i - 1; }
      }
      cp.push(out.length - 1);
      const u = [cp[0]]; for (let k = 1; k < cp.length; k++) if (cp[k] !== u[u.length - 1]) u.push(cp[k]);
      return Int32Array.from(u);
    };
    road.C1 = decimate(0.6, 80); road.C2 = decimate(10, 1500);
    const CELL = 64; road.cell = CELL; road.grid = new Map();
    for (let i = 0; i < out.length; i++) {
      const cx = floor(out[i][0] / CELL), cz = floor(out[i][1] / CELL);
      const k = cx * 100003 + cz; let l = road.grid.get(k); if (!l) { l = []; road.grid.set(k, l); } l.push(i);
    }
  })();

  // ── requêtes de proximité ───────────────────────────────────────────────
  // remplit {d, s, y, i, side, sn, px, pz, tx, tz} pour le segment [ia, ib] et le point (x,z)
  function fillSeg(ia, ib, t, x, z, out) {
    const X = road.X, Z = road.Z;
    out.px = X[ia] + (X[ib] - X[ia]) * t; out.pz = Z[ia] + (Z[ib] - Z[ia]) * t;
    const dx = out.px - x, dz = out.pz - z; out.d = sqrt(dx * dx + dz * dz); out.i = ia;
    out.s = road.S[ia] + (road.S[ib] - road.S[ia]) * t;
    out.y = road.Y[ia] + (road.Y[ib] - road.Y[ia]) * t;
    const tx = road.TX[ia] + (road.TX[ib] - road.TX[ia]) * t, tz = road.TZ[ia] + (road.TZ[ib] - road.TZ[ia]) * t;
    const tl = hypot(tx, tz) || 1; out.tx = tx / tl; out.tz = tz / tl;
    const cr = (x - out.px) * out.tz - (z - out.pz) * out.tx;
    out.side = cr > 0 ? 1 : -1; out.sn = cr / max(out.d, 1e-3);
    return out;
  }
  const _r = { d: 0, s: 0, y: 0, i: 0, side: 1, px: 0, pz: 0, tx: 1, tz: 0, sn: 1 };
  // plus proche point de l'axe (tracé fin)
  W.nearestRoad = function (x, z, maxD = 60, out = _r) {
    const CELL = road.cell, cx = floor(x / CELL), cz = floor(z / CELL), X = road.X, Z = road.Z;
    let bd = 1e18, bi = -1, bt = 0;
    const r = Math.ceil(maxD / CELL);
    for (let ix = cx - r; ix <= cx + r; ix++) for (let iz = cz - r; iz <= cz + r; iz++) {
      const l = road.grid.get(ix * 100003 + iz); if (!l) continue;
      for (let m = 0; m < l.length; m++) {
        const i = l[m]; if (i + 1 >= road.N) continue;
        const ex = X[i + 1] - X[i], ez = Z[i + 1] - Z[i];
        let t = ((x - X[i]) * ex + (z - Z[i]) * ez) / (ex * ex + ez * ez); t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = X[i] + ex * t - x, dz = Z[i] + ez * t - z; const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; bi = i; bt = t; }
      }
    }
    if (bi < 0) { out.d = 1e9; return out; }
    return fillSeg(bi, bi + 1, bt, x, z, out);
  };
  // point de la route à l'abscisse s : {x,z,y,tx,tz}
  W.roadAt = function (s, out = {}) {
    s = F.clamp(s, 0, road.len);
    let lo = 0, hi = road.N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (road.S[m] <= s) lo = m; else hi = m; }
    const t = (s - road.S[lo]) / ((road.S[hi] - road.S[lo]) || 1);
    out.x = road.P[lo][0] + (road.P[hi][0] - road.P[lo][0]) * t; out.z = road.P[lo][1] + (road.P[hi][1] - road.P[lo][1]) * t;
    out.y = road.Y[lo] + (road.Y[hi] - road.Y[lo]) * t;
    const tx = road.T[lo][0] + (road.T[hi][0] - road.T[lo][0]) * t, tz = road.T[lo][1] + (road.T[hi][1] - road.T[lo][1]) * t; const l = hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l; out.s = s; return out;
  };

  // ═══ 2. Relief ═════════════════════════════════════════════════════════════
  // Tout le relief est « aligné sur la route » : banquette, déblai côté montagne, remblai côté vallée,
  // profil de vallée qui s'enfonce loin de la route. Les contributions de plusieurs tronçons voisins sont fondues
  // (pas de falaise sur les axes médians).
  const HILL_DOWN = 640, HILL_UP = 1050;
  const _p = { d: 0, s: 0, y: 0, i: 0, side: 1, px: 0, pz: 0, tx: 1, tz: 0, sn: 1 };
  function roadProfile(r) {
    const d = r.d, flat = HALF_W + SHOULDER;
    const dd = max(0, d - flat);
    const edge = 1 - exp(-dd / 0.6);          // arrondi de l'accotement
    const f = sm(-0.2, 0.2, r.sn);            // côté vallée (gauche) / montagne (droite), fondu en continu
    const sb = r.s - road.sEntry;             // abscisse relative à l'entrée du virage
    const bend = sm(-26, -4, sb) * (1 - sm(R_BEND * BEND_ANG + 6, R_BEND * BEND_ANG + 30, sb));
    const wall = 7.0 * bend * sm(0.2, 3.2, dd);   // ressaut de 7 m dans le virage
    // replat en contrebas du virage (« alpage ») : pente douce sur ~130 m, puis chute vers la vallée
    const tm = sm(-90, -20, sb) * (1 - sm(R_BEND * BEND_ANG + 20, R_BEND * BEND_ANG + 110, sb));
    const base = 423 * (1 - exp(-dd / HILL_DOWN));
    const shelf = 0.27 * dd * (1 - sm(170, 520, dd)) + base * sm(170, 520, dd);
    const outer = -(base + (shelf - base) * tm) - wall + 820 * sm(2200, 4800, dd);
    const inner = 700 * (1 - exp(-dd / HILL_UP));
    const prof = inner + (outer - inner) * f;
    const camber = d < HALF_W ? -0.012 * d : (-0.012 * HALF_W - 0.02 * (d - HALF_W));
    return r.y + prof * edge + camber;
  }
  // champ routier : fond les segments dont la distance est proche du minimum.
  // 'idx' = polyligne (indices dans road.X/Z) ou null pour le tracé fin via la grille
  // Près de la route (< 8 m) : profil du point le plus proche seul (chaussée parfaitement plane, talus nets).
  // Plus loin (> 40 m) : moyenne pondérée de tous les tronçons voisins (poids à support compact), qui efface les
  // arêtes de l'axe médian entre deux lacets. Entre les deux : fondu continu.
  const NC = 4096, NSEG = 16384;
  const _cand = new Int32Array(NC), _candB = new Int32Array(NC), _candT = new Float64Array(NC), _candD = new Float64Array(NC);
  const QMAX = 2, WMIN = exp(-QMAX * QMAX);
  let _tt = 0;
  function segD2(ia, ib, x, z) {
    const X = road.X, Z = road.Z; const ex = X[ib] - X[ia], ez = Z[ib] - Z[ia];
    let t = ((x - X[ia]) * ex + (z - Z[ia]) * ez) / (ex * ex + ez * ez); t = t < 0 ? 0 : (t > 1 || t !== t) ? 1 : t;
    const dx = X[ia] + ex * t - x, dz = Z[ia] + ez * t - z; _tt = t; return dx * dx + dz * dz;
  }
  function blend(x, z, n, dmin2, kn, out) {
    const dmin = sqrt(dmin2);
    fillSeg(_cand[kn], _candB[kn], _candT[kn], x, z, _p);
    const hN = roadProfile(_p);
    out.d = dmin;
    const b = F.smoothstep(8, 40, dmin);
    if (b <= 0) return hN;
    const wid = 0.22 * dmin + 6; let sw = 0, sh = 0;
    for (let k = 0; k < n; k++) {
      const q = (sqrt(_candD[k]) - dmin) / wid; if (q >= QMAX) continue;
      const w = exp(-q * q) - WMIN; if (w <= 0) continue;
      fillSeg(_cand[k], _candB[k], _candT[k], x, z, _p);
      sh += roadProfile(_p) * w; sw += w;
    }
    return hN + (sh / sw - hN) * b;
  }
  function fieldFine(x, z, out) {
    const CELL = road.cell, cx = floor(x / CELL), cz = floor(z / CELL);
    let n = 0, dmin2 = 1e18, kn = -1;
    for (let ix = cx - 2; ix <= cx + 2; ix++) for (let iz = cz - 2; iz <= cz + 2; iz++) {
      const l = road.grid.get(ix * 100003 + iz); if (!l) continue;
      for (let m = 0; m < l.length; m++) {
        const i = l[m]; if (i + 1 >= road.N) continue;
        const d2 = segD2(i, i + 1, x, z);
        if (d2 < 16900 && n < NC) { _cand[n] = i; _candB[n] = i + 1; _candT[n] = _tt; _candD[n] = d2; if (d2 < dmin2) { dmin2 = d2; kn = n; } n++; }
      }
    }
    if (n === 0) return null;
    return blend(x, z, n, dmin2, kn, out);
  }
  function fieldPoly(x, z, C, out) {
    const nseg = C.length - 1; let dmin2 = 1e18, kn = -1, n = 0;
    for (let m = 0; m < nseg; m++) { const d2 = segD2(C[m], C[m + 1], x, z); if (d2 < dmin2) { dmin2 = d2; kn = m; } _dT[m] = d2; _tT[m] = _tt; }
    // candidats : tous les tronçons dans le rayon utile (le plus proche en premier)
    const dmin = sqrt(dmin2), dl = dmin + QMAX * (0.22 * dmin + 6), lim = dl * dl;
    _cand[0] = C[kn]; _candB[0] = C[kn + 1]; _candT[0] = _tT[kn]; _candD[0] = dmin2; n = 1;
    if (F.smoothstep(8, 40, dmin) > 0) {
      for (let m = 0; m < nseg && n < NC; m++) { if (m === kn) continue; const d2 = _dT[m]; if (d2 < lim) { _cand[n] = C[m]; _candB[n] = C[m + 1]; _candT[n] = _tT[m]; _candD[n] = d2; n++; } }
    }
    return blend(x, z, n, dmin2, 0, out);
  }
  const _dT = new Float64Array(NSEG), _tT = new Float64Array(NSEG);
  // montagnes lointaines : champs basse fréquence échantillonnés sur une grille (200 m)
  const MG = { cell: 200, x0: -24000, z0: -9000, nx: 0, nz: 0, a: null };
  function mountains(x, z) {
    let h = 0;
    const dist = hypot(x * 0.8, z * 1.0);
    const mask = sm(900, 4200, dist);
    h += mask * (F.ridged2(x / 5200 + 3.1, z / 5200 - 1.7, 5, 11) * 1700 - 220);
    h += sm(-5500, -15000, x) * 1000 * (0.4 + 0.8 * F.ridged2(x / 3600 - 4.0, z / 3600 + 8.0, 5, 23));
    h += sm(2600, 6200, z) * 460 * F.ridged2(x / 3300 + 9.0, z / 3300 + 2.0, 5, 29);
    return h;
  }
  function buildMG() {
    MG.nx = Math.ceil((14000 - MG.x0) / MG.cell); MG.nz = Math.ceil((16000 - MG.z0) / MG.cell);
    MG.a = new Float32Array(MG.nx * MG.nz);
    for (let j = 0; j < MG.nz; j++) for (let i = 0; i < MG.nx; i++) MG.a[j * MG.nx + i] = mountains(MG.x0 + i * MG.cell, MG.z0 + j * MG.cell);
  }
  function mountainsFast(x, z) {
    if (!MG.a) buildMG();
    const fx = (x - MG.x0) / MG.cell, fz = (z - MG.z0) / MG.cell;
    if (fx < 0 || fz < 0 || fx >= MG.nx - 1 || fz >= MG.nz - 1) return mountains(x, z);
    const ix = fx | 0, iz = fz | 0, ax = fx - ix, az = fz - iz, i0 = iz * MG.nx + ix, A = MG.a;
    return (A[i0] + (A[i0 + 1] - A[i0]) * ax) * (1 - az) + (A[i0 + MG.nx] + (A[i0 + MG.nx + 1] - A[i0 + MG.nx]) * ax) * az;
  }
  // détails (ravines, ondulations) ; far = 0 près de la route, 1 loin ; sp = pas du maillage (pour couper les octaves inutiles)
  W.detail = function (x, z, far, dRoad, sp = 1) {
    // (le résultat ne dépend pas du pas du maillage : indispensable pour raccorder les tuiles)
    const e = F.fbmErode(x / 380 + 7.0, z / 380 - 3.0, 6, 3, 2.0, 0.5, 1.2);
    let h = e * (14 + 130 * sm(0, 1400, dRoad)) * (0.07 + 0.93 * far);
    h += F.fbm2(x / 55 + 5.0, z / 55 + 1.0, 4, 31) * (2.2 + 12 * far);
    h += F.fbm2(x / 13 + 1.3, z / 13 - 4.0, 3, 41) * (0.45 + 0.5 * far);
    return h;
  };
  W._f = { fieldFine, fieldPoly, roadProfile, mountainsFast };
  const _o1 = { d: 0 }, _o2 = { d: 0 }, _o3 = { d: 0 };
  W.height = function (x, z, sp = 1) {
    // niveau lointain, puis intermédiaire, puis fin selon la distance
    let h = fieldPoly(x, z, road.C2, _o1), d = _o1.d;
    if (d < 420) {
      const hm = fieldPoly(x, z, road.C1, _o3);
      const k = sm(330, 420, d); h = hm + (h - hm) * k; d = _o3.d * (1 - k) + d * k;
      if (_o3.d < 64) {
        const hf = fieldFine(x, z, _o2);
        if (hf !== null) { const k2 = sm(48, 64, _o3.d); h = hf + (h - hf) * k2; d = _o2.d * (1 - k2) + d * k2; }
      }
    }
    const far = sm(60, 500, d);
    h += mountainsFast(x, z) * sm(500, 3500, d);
    const flatMask = d < HALF_W + SHOULDER + 1 ? sm(HALF_W + SHOULDER + 1, HALF_W + SHOULDER + 7, d) : 1;
    h += W.detail(x, z, far, d, sp) * flatMask;
    return h;
  };

  // normale par différences finies
  W.normal = function (x, z, e = 0.5, out = [0, 1, 0]) {
    const hx = W.height(x + e, z) - W.height(x - e, z), hz = W.height(x, z + e) - W.height(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz, l = hypot(nx, ny, nz);
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l; return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
