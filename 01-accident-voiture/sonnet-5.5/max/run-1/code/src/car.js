// ───────────────────────────────────────────────────────────────────────────
//  car.js — la voiture : petite citadine rouge à hayon, modélisée par fonctions de distance (aucun modèle importé).
//  Repère local : x = avant, y = haut, z = droite ; y = 0 au contact des pneus.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, S = F.SDF;
  const { abs, min, max, sqrt, exp, sin, cos, atan2, PI } = Math;
  const sm = S.sm;
  const C = F.Car = {};
  C.AX_F = 1.25; C.AX_R = -1.25; C.WR = 0.31; C.TRACK = 0.735; C.LEN = 4.05; C.WID = 1.74; C.HGT = 1.455;

  // profil latéral (sens trigo), x avant
  const PROFILE = [
    [1.93, 0.27], [2.02, 0.42], [2.035, 0.58], [1.995, 0.72], [1.90, 0.805], [1.35, 0.91], [0.85, 0.975], [0.22, 1.385],
    [-0.10, 1.455], [-0.95, 1.45], [-1.55, 1.30], [-1.90, 1.00], [-2.00, 0.92], [-2.025, 0.70], [-2.00, 0.42], [-1.86, 0.28],
    [-1.2, 0.20], [1.2, 0.20]];
  C.PROFILE = PROFILE;

  C.halfW = function (x, y) {
    let w = 0.868;
    w -= 0.125 * sm(1.25, 2.05, x);
    w -= 0.045 * sm(-1.55, -2.05, x);
    w -= 0.30 * Math.pow(sm(0.99, 1.46, y), 1.25);
    w -= 0.07 * sm(0.42, 0.20, y);
    for (const cx of [C.AX_F, C.AX_R]) { const r = sqrt((x - cx) ** 2 + (y - C.WR) ** 2); w += 0.03 * exp(-(((r - 0.44) / 0.10) ** 2)); }
    return w;
  };

  // carrosserie (sans roues)
  C.body = function (x, y, z) {
    const d2 = S.poly2(x, y, PROFILE);
    const w = C.halfW(x, y);
    const rr = 0.09 + 0.07 * sm(0.98, 1.40, y);
    const qx = d2 + rr, qy = abs(z) - w + rr;
    let d = min(max(qx, qy), 0) + sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2) - rr;
    // passages de roue
    for (const cx of [C.AX_F, C.AX_R]) {
      const dc = max(sqrt((x - cx) ** 2 + (y - C.WR) ** 2) - 0.385, 0.50 - abs(z));
      d = S.smax(d, -dc, 0.05);
    }
    // rétroviseurs
    const az = abs(z);
    d = S.smin(d, S.ellipsoid(x, y, az, 0.52, 1.05, 0.945, 0.055, 0.047, 0.078), 0.03);
    // dessous : échappement, silencieux, traverses, réservoir
    d = S.smin(d, S.capsule(x, y, az, -2.0, 0.165, 0.34, 0.2, 0.15, 0.34, 0.034), 0.03);
    d = S.smin(d, S.rbox(x, y, az, -1.45, 0.155, 0.34, 0.36, 0.075, 0.12, 0.05), 0.03);
    d = S.smin(d, S.capsule(x, y, z, -1.25, 0.25, -0.72, -1.25, 0.25, 0.72, 0.04), 0.03);
    d = S.smin(d, S.rbox(x, y, z, 0.95, 0.165, 0, 0.33, 0.045, 0.55, 0.03), 0.03);
    d = S.smin(d, S.rbox(x, y, z, -0.75, 0.16, 0, 0.5, 0.06, 0.45, 0.04), 0.03);
    return d;
  };

  // roue : axe z, centre à l'origine ; rayon extérieur 0.31
  C.wheel = function (x, y, z) {
    const r = sqrt(x * x + y * y), a = abs(z);
    // pneu : rectangle arrondi dans le plan (r, a)
    const tr = r - 0.2565, rr = 0.036;
    const qx = abs(tr) - 0.0535 + rr, qy = a - 0.0975 + rr;
    let tyre = min(max(qx, qy), 0) + sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2) - rr;
    // jante : disque bombé (les cinq ouvertures sont peintes dans le shader : la géométrie reste symétrique en rotation)
    const zface = 0.060 - 0.020 * (1 - sm(0.04, 0.2, r));
    const disc = max(r - 0.2, abs(a - zface) - 0.012);
    const barrel = max(abs(r - 0.193) - 0.011, a - 0.085);
    const hub = max(r - 0.05, abs(a - 0.07) - 0.014);
    const nut = max(r - 0.022, abs(a - 0.088) - 0.008);
    const brake = max(r - 0.142, abs(a - 0.03) - 0.010);
    let rim = S.smin(disc, barrel, 0.01); rim = S.smin(rim, hub, 0.008); rim = min(rim, nut);
    return min(S.smin(tyre, rim, 0.006), brake);
  };

  // ── intérieur (visible seulement du plan dans l'habitacle) ───────────────────
  C.DRV_Z = -0.37; // conduite à gauche
  C.interior = function (x, y, z) {
    let d = 1e9;
    const mn = (v) => { if (v < d) d = v; };
    // planche de bord + auvent + bloc d'instruments
    mn(S.rbox(x, y, z, 0.62, 0.86, 0, 0.30, 0.095, 0.80, 0.035));
    mn(S.rbox(x, y, z, 0.50, 0.99, C.DRV_Z, 0.12, 0.05, 0.19, 0.03));        // visière du combiné
    mn(S.rbox(x, y, z, 0.50, 0.70, 0, 0.12, 0.12, 0.75, 0.05));
    // volant : jante + moyeu + 3 branches + colonne (volant incliné)
    const sx = 0.40, sy = 0.93, sz = C.DRV_Z; const tilt = 0.45;            // normale du volant : vers l'arrière et le haut
    const rx = x - sx, ry = y - sy, rz = z - sz;
    const c = cos(tilt), s = sin(tilt);
    const ax = -rx * c + ry * s, ay = rx * s + ry * c;                        // ax : le long de la normale
    const rim = sqrt(ay * ay + rz * rz) - 0.19;
    mn(sqrt(rim * rim + ax * ax) - 0.019);
    mn(max(sqrt(ay * ay + rz * rz) - 0.055, abs(ax) - 0.03));
    mn(S.capsule(ay, rz, ax, -0.19, 0, 0, 0.19, 0, 0, 0.016) * 1.0);
    mn(S.capsule(ay, rz, ax, 0, 0, 0, -0.1, 0.18, 0, 0.016));
    mn(S.capsule(x, y, z, sx + 0.02, sy - 0.04, sz, 0.62, 0.78, sz, 0.045));
    // sièges
    for (const zz of [C.DRV_Z, 0.37]) {
      mn(S.rbox(x, y, z, -0.42, 0.64, zz, 0.075, 0.30, 0.23, 0.05));         // dossier
      mn(S.rbox(x, y, z, -0.18, 0.40, zz, 0.30, 0.07, 0.23, 0.04));          // assise
      mn(S.rbox(x, y, z, -0.47, 1.02, zz, 0.045, 0.085, 0.10, 0.03));        // appui-tête
    }
    mn(S.rbox(x, y, z, -0.95, 0.62, 0, 0.1, 0.25, 0.62, 0.05));              // banquette
    mn(S.rbox(x, y, z, 0.05, 0.50, 0, 0.30, 0.17, 0.065, 0.04));            // console
    // rétroviseur intérieur
    mn(S.rbox(x, y, z, 0.285, 1.285, 0.0, 0.015, 0.025, 0.11, 0.012));
    mn(S.capsule(x, y, z, 0.31, 1.33, 0, 0.30, 1.285, 0, 0.007));
    return d;
  };

  // silhouette du conducteur (sombre à contre-jour)
  C.driver = function (x, y, z) {
    const zz = C.DRV_Z;
    let d = S.ellipsoid(x, y, z, -0.30, 1.185, zz, 0.105, 0.125, 0.092);             // tête
    d = S.smin(d, S.capsule(x, y, z, -0.34, 1.07, zz, -0.34, 1.0, zz, 0.045), 0.04);    // cou
    d = S.smin(d, S.rbox(x, y, z, -0.38, 0.86, zz, 0.12, 0.20, 0.215, 0.09), 0.06);  // buste
    d = S.smin(d, S.capsule(x, y, z, -0.36, 0.98, zz - 0.2, 0.14, 0.99, zz - 0.17, 0.052), 0.04); // bras gauche
    d = S.smin(d, S.capsule(x, y, z, -0.36, 0.98, zz + 0.2, 0.14, 0.99, zz + 0.17, 0.052), 0.04); // bras droit
    d = S.smin(d, S.ellipsoid(x, y, z, -0.325, 1.255, zz, 0.095, 0.045, 0.088), 0.03);  // cheveux
    return d;
  };

  // petit pendentif suspendu au rétroviseur (origine = point d'attache, y vers le bas = -y)
  C.charm = function (x, y, z) {
    let d = S.capsule(x, y, z, 0, 0, 0, 0, -0.085, 0, 0.0035);
    d = min(d, S.sphere(x, y, z, 0, -0.112, 0, 0.026));
    d = min(d, S.sphere(x, y, z, 0, -0.158, 0, 0.011));
    return d;
  };

  // ── génération des maillages ──────────────────────────────────────────────
  C.build = function () {
    const t0 = performance.now();
    const out = {};
    out.body = S.surfaceNets(C.body, -2.12, 0.02, -1.06, 143, 51, 71, 0.03);
    const t1 = performance.now();
    out.wheel = S.surfaceNets(C.wheel, -0.34, -0.34, -0.12, 68, 68, 24, 0.01);
    out.interior = S.surfaceNets(C.interior, -0.55, 0.20, -0.83, 91, 70, 138, 0.012, { refine: 1 });
    out.driver = S.surfaceNets(C.driver, -0.55, 0.72, -0.75, 65, 60, 76, 0.012, { refine: 1 });
    out.charm = S.surfaceNets(C.charm, -0.04, -0.20, -0.04, 40, 40, 40, 0.002, { refine: 1 });
    out.timing = { body: t1 - t0, total: performance.now() - t0 };
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
