// models.js — la voiture, le cerf, la silhouette humaine, les sapins : tout est construit à la main, en code.
import { MB, hex } from './geom.js';
import { m4translate, m4rotX, m4rotY, m4rotZ, m4mul, m4scale, m4mulN, lerp, mix3, add, sub, mul, norm, cross, rng, TAU, noise2, sstep } from './math.js';

// canaux émissifs
export const EMI = { HL_L: 1, HL_R: 2, TAIL: 3, BLINK: 4, EYE: 5, CABIN: 6, LAMP_OFF: 7 };

// ================================================================ sapin (hauteur 1, pied en y=0)
// sapin réduit à deux cônes (quelques pixels à l'écran)
export function buildFirMicro() {
  const b = new MB(), green = hex('#12281f'), sides = 4;
  for (const [y0, y1, r, ph] of [[0.10, 0.66, 0.30, 0.3], [0.46, 1.0, 0.185, 1.1]]) {
    const apex = [0, y1, 0];
    for (let i = 0; i < sides; i++) {
      const a0 = ph + i / sides * TAU, a1 = ph + (i + 1) / sides * TAU;
      const r0 = [Math.cos(a0) * r, y0, Math.sin(a0) * r], r1 = [Math.cos(a1) * r, y0, Math.sin(a1) * r];
      const m0 = mix3(apex, r0, 0.62), m1 = mix3(apex, r1, 0.62);
      b.color(green); b.m = [0, 1]; b.tri(apex, m1, m0);
      b.m = [0, 0]; b.quad(m0, m1, r1, r0);
    }
  }
  return outward(b.data());
}
// normales tournées vers l'extérieur de l'axe (pour l'éclairage par sommet, qui ne connaît pas la face vue)
function outward(d) {
  for (let i = 0; i < d.pos.length; i += 9) {
    const cx = (d.pos[i] + d.pos[i + 3] + d.pos[i + 6]) / 3, cz = (d.pos[i + 2] + d.pos[i + 5] + d.pos[i + 8]) / 3;
    if (d.nrm[i] * cx + d.nrm[i + 2] * cz + d.nrm[i + 1] * 0.05 < 0) for (let k = 0; k < 9; k++) d.nrm[i + k] = -d.nrm[i + k];
  }
  return d;
}
export function buildFir(detail = 1) {
  // detail : 0 = lointain, 1 = proche, 2 = le grand sapin du pré (tronc dégagé, plus d'étages)
  const b = new MB();
  const green = hex('#12281f'), under = hex('#07130f'), trunk = hex('#2a1c14');
  const sides = detail === 2 ? 11 : detail ? 7 : 5;
  b.color(trunk); b.m = [0, 2];
  b.cyl([0, -0.06, 0], [0, detail === 2 ? 0.55 : 0.42, 0], detail === 2 ? 0.021 : 0.024, 0.012, detail ? 7 : 4, false, false);
  let tiers;
  if (detail === 2) {
    tiers = []; const n = 9;
    for (let k = 0; k < n; k++) { const u = k / (n - 1); const y0 = lerp(0.20, 0.84, Math.pow(u, 0.92)); tiers.push([y0, Math.min(1, y0 + lerp(0.30, 0.16, u)), lerp(0.215, 0.050, Math.pow(u, 0.9))]); }
  } else if (detail) tiers = [[0.13, 0.50, 0.300], [0.29, 0.635, 0.250], [0.45, 0.77, 0.196], [0.60, 0.895, 0.142], [0.75, 1.0, 0.088]];
  else tiers = [[0.13, 0.56, 0.300], [0.38, 0.80, 0.215], [0.62, 1.0, 0.125]];
  const R = rng(77 + detail);
  tiers.forEach(([y0, y1, r], k) => {
    const apex = [0, y1, 0], ph = k * 0.9 + R();
    const rim = [], midp = [], cov = [];
    for (let i = 0; i < sides; i++) {
      const a = ph + i / sides * TAU, jag = (i & 1) ? 0.80 : 1.0, droop = (i & 1) ? 0.035 : -0.01;
      const rr = r * jag * (0.90 + 0.20 * R());
      rim.push([Math.cos(a) * rr, y0 - droop * (r / 0.3), Math.sin(a) * rr]);
      const t = 0.56;
      midp.push([Math.cos(a) * rr * t, lerp(y1, y0, t * 0.9), Math.sin(a) * rr * t]);
      cov.push(0.25 + 0.70 * R());       // part de la jupe couverte de neige, par face
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, c = detail ? cov[i] : 0.5;
      b.color(green); b.m = [0, 1];
      b.tri(apex, midp[j], midp[i]);
      const qi = mix3(midp[i], rim[i], c), qj = mix3(midp[j], rim[j], c * 0.8 + 0.2 * cov[j]);
      b.quad(midp[i], midp[j], qj, qi);
      b.m = [0, 0]; b.color(green);
      b.quad(qi, qj, rim[j], rim[i]);
      if (detail) { b.color(under); b.tri([0, y0 + 0.05 * (r / 0.3), 0], rim[i], rim[j]); }
    }
  });
  return detail === 0 ? outward(b.data()) : b.data();
}

// ================================================================ jalon à neige
export function buildPole() {
  const b = new MB();
  b.color(hex('#c8421c')); b.cyl([0, -0.2, 0], [0, 1.55, 0], 0.032, 0.030, 5, false, false);
  b.color(hex('#0c0c0e')); b.cyl([0, 1.55, 0], [0, 1.80, 0], 0.031, 0.031, 5, false, false);
  b.color([1.6, 1.5, 1.3]); b.cyl([0, 1.80, 0], [0, 1.98, 0], 0.034, 0.034, 5, false, false);
  b.color(hex('#c8421c')); b.cyl([0, 1.98, 0], [0, 2.15, 0], 0.031, 0.026, 5, false, true);
  return b.data();
}

// ================================================================ voiture
// repère local : avant = −Z, droite = +X, haut = +Y, origine au sol entre les essieux.
export const CAR = {
  axF: 1.17, axR: -1.13, track: 0.665, wheelR: 0.285, wheelW: 0.17,
  halfW: 0.78, halfL: 1.82, height: 1.40,
  hl: [[-0.52, 0.635, -1.84], [0.52, 0.635, -1.84]],       // phares (gauche, droite)
  tl: [[-0.56, 0.70, 1.83], [0.56, 0.70, 1.83]],            // feux arrière
  cg: [0, 0.55, 0],
};

function archPts(c, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); out.push([c + Math.cos(a) * r, CAR.wheelR + Math.sin(a) * r]); }
  return out;
}

export function buildCar(damaged = false) {
  const b = new MB();
  const paint = hex('#c02a1b'), paintD = hex('#9a1f14'), black = hex('#0b0b0d'), dark = hex('#050506'), plastic = hex('#16171a');
  const glass = [0.012, 0.016, 0.022], chrome = hex('#b8bcc2'), rubber = hex('#0a0a0b');
  const R = rng(5);
  const SP = 0.55;   // brillance de la peinture

  // ---- profil latéral de la caisse (zf = vers l'avant, y) — sens antihoraire
  const rA = 0.365, e = 0.24;
  const tag = [];    // matériau du segment partant de chaque point
  const prof = [];
  const P = (zf, y, t = 'body') => { prof.push([zf, y]); tag.push(t); };
  P(-1.80, 0.25, 'under'); P(-1.50, 0.20, 'arch');
  archPts(CAR.axR, rA, Math.PI - e, e, 7).forEach((p, i, arr) => P(p[0], p[1], i < arr.length - 1 ? 'arch' : 'under'));
  P(-0.76, 0.20, 'under'); P(0.80, 0.20, 'arch');
  archPts(CAR.axF, rA, Math.PI - e, e, 7).forEach((p, i, arr) => P(p[0], p[1], i < arr.length - 1 ? 'arch' : 'under'));
  P(1.54, 0.20, 'under'); P(1.80, 0.25, 'bumper');
  P(1.84, 0.33, 'bumper'); P(1.84, 0.47, 'body'); P(1.81, 0.52, 'front'); P(1.79, 0.745, 'hood');
  P(1.55, 0.80, 'hood'); P(0.80, 0.895, 'belt'); P(-1.66, 0.93, 'body');
  P(-1.80, 0.86, 'rear'); P(-1.83, 0.52, 'body'); P(-1.84, 0.47, 'bumper'); P(-1.84, 0.33, 'bumper');
  // stations transversales : flancs plats, coins avant/arrière chanfreinés
  const station = (x, k) => prof.map(([zf, y]) => {
    let z = zf;
    if (k > 0) { if (z > 1.42) z = 1.42 + (z - 1.42) * (1 - 0.62 * k); if (z < -1.48) z = -1.48 + (z + 1.48) * (1 - 0.55 * k); }
    return [x, y, -z];
  });
  const xs = [[-CAR.halfW, 1], [-0.64, 0], [0.64, 0], [CAR.halfW, 1]];
  const rings = xs.map(([x, k]) => station(x, k));
  const colOf = t => t === 'arch' ? dark : t === 'under' ? dark : t === 'bumper' ? plastic : paint;
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1], n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, t = tag[i];
      b.color(colOf(t)); b.spec(t === 'arch' || t === 'under' ? 0 : t === 'bumper' ? 0.15 : SP);
      b.quad(A[i], A[j], B[j], B[i]);
    }
  }
  // flancs
  b.color(paint).spec(SP);
  b.poly(rings[0].slice().reverse()); b.poly(rings[rings.length - 1]);
  // dessous
  b.color(dark).spec(0); b.box([0, 0.24, 0], [1.2, 0.12, 3.3]);

  // ---- pavillon (serre) : tronc de pyramide
  const yb0 = 0.895, yb1 = 0.93, yr = 1.40;
  const zb0 = -0.80, zb1 = 1.66;      // base (z local : avant négatif)
  const zr0 = -0.36, zr1 = 1.20;      // toit
  const wb = 0.735, wr = 0.615;
  const G = [
    [-wb, yb0, zb0], [wb, yb0, zb0], [wb, yb1, zb1], [-wb, yb1, zb1],       // base : AVG, AVD, ARD, ARG
    [-wr, yr, zr0], [wr, yr, zr0], [wr, yr - 0.015, zr1], [-wr, yr - 0.015, zr1],
  ];
  const bil = (q, u, v) => { const a = mix3(q[0], q[1], u), c = mix3(q[3], q[2], u); return mix3(a, c, v); };
  const face = (q, panes, col = paint) => {
    // q : 4 coins antihoraires vus de l'extérieur (bas-gauche, bas-droite, haut-droite, haut-gauche)
    b.color(col).spec(SP); b.quad(q[0], q[1], q[2], q[3]);
    const n = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
    for (const [u0, u1, v0, v1, c] of panes) {
      const off = mul(n, 0.006), pts = [bil(q, u0, v0), bil(q, u1, v0), bil(q, u1, v1), bil(q, u0, v1)].map(p => add(p, off));
      b.color(c || glass).spec(1.0); b.quad(pts[0], pts[1], pts[2], pts[3]);
    }
  };
  b.color(paint).spec(SP); b.quad(G[4], G[7], G[6], G[5]);                       // toit
  const crackle = damaged ? [0.16, 0.19, 0.24] : glass;
  face([G[1], G[0], G[4], G[5]], [[0.05, 0.95, 0.07, 0.93, crackle]]);           // pare-brise
  face([G[3], G[2], G[6], G[7]], [[0.07, 0.93, 0.10, 0.90]]);                    // lunette arrière
  face([G[0], G[3], G[7], G[4]], [[0.035, 0.40, 0.09, 0.88], [0.445, 0.70, 0.09, 0.88], [0.745, 0.955, 0.16, 0.86]]);   // côté gauche (de l'avant vers l'arrière)
  face([G[2], G[1], G[5], G[6]], [[0.045, 0.255, 0.16, 0.86], [0.30, 0.555, 0.09, 0.88], [0.60, 0.965, 0.09, 0.88]]);   // côté droit

  // ---- pare-chocs, calandre, optiques
  b.color(plastic).spec(0.15);
  b.box([0, 0.40, -1.80], [1.50, 0.17, 0.16]); b.box([0, 0.40, 1.79], [1.50, 0.17, 0.16]);
  // coins de pare-chocs
  for (const sx of [-1, 1]) { b.box([sx * 0.735, 0.40, -1.66], [0.10, 0.17, 0.30]); b.box([sx * 0.735, 0.40, 1.64], [0.10, 0.17, 0.30]); }
  // face avant : calandre sombre + phares
  b.color(dark).spec(0.1); b.box([0, 0.635, -1.806], [0.70, 0.13, 0.03]);
  b.color(chrome).spec(0.9); b.box([0, 0.635, -1.822], [0.70, 0.016, 0.012]);
  for (const [i, sx] of [[0, -1], [1, 1]]) {
    b.color(chrome).spec(0.9); b.box([sx * 0.52, 0.635, -1.810], [0.30, 0.175, 0.03]);
    b.color([1, 0.93, 0.78]).emi(i === 0 ? EMI.HL_L : EMI.HL_R); b.box([sx * 0.52, 0.635, -1.826], [0.26, 0.135, 0.012]); b.emi(0);
    // clignotants avant et répétiteurs d'aile
    b.color([1.0, 0.45, 0.06]).emi(EMI.BLINK); b.box([sx * 0.70, 0.635, -1.765], [0.07, 0.11, 0.09]);
    b.box([sx * (CAR.halfW + 0.004), 0.66, -1.30], [0.012, 0.035, 0.07]); b.emi(0);
  }
  // feux arrière, plaque
  for (const sx of [-1, 1]) {
    b.color([1.0, 0.06, 0.03]).emi(EMI.TAIL); b.box([sx * 0.55, 0.70, 1.775], [0.24, 0.14, 0.10]); b.emi(0);
    b.color([1.0, 0.45, 0.06]).emi(EMI.BLINK); b.box([sx * 0.705, 0.70, 1.745], [0.06, 0.14, 0.12]); b.emi(0);
  }
  b.color(hex('#d8d4c4')).spec(0.2); b.box([0, 0.66, 1.832], [0.50, 0.11, 0.01]);
  b.box([0, 0.40, -1.886], [0.48, 0.10, 0.01]);
  // baguettes latérales, joints de porte, poignées, rétroviseurs
  for (const sx of [-1, 1]) {
    const X = sx * (CAR.halfW + 0.008);
    b.color(plastic).spec(0.1); b.box([X, 0.50, 0.03], [0.016, 0.045, 1.52]);
    b.color(paintD).spec(0.2);
    b.box([sx * (CAR.halfW + 0.002), 0.60, -0.76], [0.006, 0.60, 0.014]); b.box([sx * (CAR.halfW + 0.002), 0.60, 0.26], [0.006, 0.60, 0.014]);
    b.color(dark).spec(0.3); b.box([X, 0.80, 0.13], [0.014, 0.03, 0.11]);
    if (!(damaged && sx === 1)) { b.color(plastic).spec(0.2); b.box([sx * 0.845, 0.975, -0.66], [0.12, 0.085, 0.06]); b.box([sx * 0.78, 0.95, -0.66], [0.08, 0.03, 0.03]); }
  }
  // essuie-glaces, antenne, échappement
  b.color(dark).spec(0);
  b.box([-0.28, 0.955, -0.768], [0.42, 0.012, 0.012]); b.box([0.22, 0.955, -0.768], [0.42, 0.012, 0.012]);
  b.cyl([0.45, 0.22, 1.70], [0.45, 0.22, 1.90], 0.028, 0.028, 6, false, true);
  if (!damaged) b.cyl([-0.55, 1.39, -0.20], [-0.55, 2.02, 0.02], 0.006, 0.004, 4, false, false);
  // galerie de toit
  b.color(hex('#1c1d20')).spec(0.3);
  for (const z of [0.0, 0.92]) b.box([0, 1.455, z], [1.26, 0.022, 0.03]);
  for (const sx of [-1, 1]) { b.box([sx * 0.60, 1.455, 0.46], [0.022, 0.022, 1.06]); for (const z of [0.0, 0.92]) b.box([sx * 0.60, 1.425, z], [0.022, 0.06, 0.03]); }

  if (damaged) {
    // tôle froissée : pavillon enfoncé côté droit, capot plissé, aile avant droite rentrée
    b.deform(p => {
      let [x, y, z] = p;
      if (y > 0.95) { const k = sstep(0.95, 1.40, y) * sstep(-0.9, 0.8, x); y -= 0.11 * k * (0.7 + 0.5 * noise2(x * 3, z * 3)); x -= 0.05 * k; }
      if (z < -0.8 && y > 0.6 && y < 0.95) y += 0.045 * Math.max(0, noise2(x * 4 + 1, z * 5)) * sstep(-0.8, -1.2, z);
      if (x > 0.3 && z < -1.2) { const k = sstep(0.3, 0.78, x) * sstep(-1.2, -1.8, z); z += 0.16 * k; x -= 0.07 * k; }
      return [x, y, z];
    });
  }
  return b.data();
}

// bagages de la galerie (pièce séparée : ils s'envolent pendant le tonneau)
// bagages de la galerie : chaque pièce est centrée sur son origine (elles s'envolent séparément au tonneau)
export const RACK = { y: 1.47, z: 0.46, suitcase: [-0.24, 0.13, 0], duffel: [0.21, 0.11, 0], skis: [0.50, 0.012, 0] };
export function buildSuitcase() {
  const b = new MB();
  b.color(hex('#6a4324')).spec(0.1); b.box([0, 0, 0], [0.54, 0.24, 0.82]);
  b.color(hex('#3c2614')); b.box([0, 0, -0.20], [0.555, 0.05, 0.04]); b.box([0, 0, 0.20], [0.555, 0.05, 0.04]);
  b.color(hex('#b9b3a4')); b.box([0, 0.0, 0.415], [0.12, 0.03, 0.02]);
  return b.data();
}
export function buildDuffel() {
  const b = new MB();
  b.color(hex('#27506b')); b.cyl([0, 0, -0.42], [0, 0, 0.42], 0.11, 0.11, 7, true, true);
  b.color(hex('#16303f')); b.cyl([0, 0, -0.06], [0, 0, 0.06], 0.114, 0.114, 7, false, false);
  return b.data();
}
export function buildSkis() {
  const b = new MB();
  b.color(hex('#d8b03a')).spec(0.3); b.box([-0.045, 0, 0], [0.075, 0.018, 1.72]); b.box([0.045, 0, 0], [0.075, 0.018, 1.72]);
  b.color(hex('#202226')); b.box([0, 0.018, 0.05], [0.17, 0.035, 0.16]);
  return b.data();
}
// portière conducteur ouverte (vue finale) : charnière à l'origine, panneau vers +Z
export function buildDoor() {
  const b = new MB();
  const paint = hex('#c02a1b');
  b.color(paint).spec(0.55); b.box([0, 0.34, 0.51], [0.05, 0.68, 1.00]);
  b.color(hex('#16171a')).spec(0.1); b.box([-0.03, 0.29, 0.51], [0.016, 0.045, 1.00]);
  // cadre de vitre
  b.color(paint).spec(0.55);
  b.box([0, 0.90, 0.03], [0.04, 0.46, 0.05]); b.box([0, 0.90, 0.98], [0.04, 0.46, 0.05]); b.box([0, 1.12, 0.51], [0.04, 0.04, 1.00]);
  b.color([0.012, 0.016, 0.022]).spec(1); b.box([0, 0.89, 0.51], [0.012, 0.42, 0.90]);
  b.color(hex('#141416')).spec(0); b.box([0.03, 0.34, 0.51], [0.016, 0.60, 0.92]);
  return b.data();
}
// ouverture de portière (intérieur sombre) : même repère que la voiture
export function buildDoorHole() {
  const b = new MB();
  b.color(hex('#050506')).spec(0); b.box([-(CAR.halfW + 0.006), 0.565, -0.25], [0.012, 0.66, 0.99]);
  b.box([-0.755, 1.12, -0.22], [0.012, 0.40, 0.86]);
  b.color(hex('#3a3026')); b.box([-(CAR.halfW - 0.10), 0.52, -0.10], [0.2, 0.10, 0.5]);     // assise du siège
  return b.data();
}
// roue (axe X, face extérieure vers +X)
export function buildWheel() {
  const b = new MB();
  const w = CAR.wheelW / 2, r = CAR.wheelR;
  b.color(hex('#0a0a0b')).spec(0.05);
  b.cyl([-w, 0, 0], [w, 0, 0], r, r, 14, true, false);
  // flanc extérieur : pneu puis jante
  const n = 14, rim = 0.185;
  for (let i = 0; i < n; i++) {
    const a0 = i / n * TAU, a1 = (i + 1) / n * TAU;
    const o0 = [w, Math.cos(a0) * r, Math.sin(a0) * r], o1 = [w, Math.cos(a1) * r, Math.sin(a1) * r];
    const i0 = [w - 0.012, Math.cos(a0) * rim, Math.sin(a0) * rim], i1 = [w - 0.012, Math.cos(a1) * rim, Math.sin(a1) * rim];
    b.color(hex('#0a0a0b')).spec(0.05); b.quad(o0, o1, i1, i0);
    b.color((i % 2) ? hex('#8b9097') : hex('#4c5057')).spec(0.5); b.tri([w - 0.035, 0, 0], i0, i1);
  }
  b.color(hex('#9a9fa6')).spec(0.6); b.cyl([w - 0.035, 0, 0], [w + 0.004, 0, 0], 0.045, 0.04, 6, false, true);
  return b.data();
}
// neige tombée sur la voiture (apparaît après la chute du sapin)
export function buildCarSnow() {
  const b = new MB(); const R = rng(11);
  b.color([0.80, 0.83, 0.90]).spec(0);
  const blob = (c, r) => b.ball(c, r, 7, 4);
  blob([0.05, 1.40, 0.30], [0.62, 0.16, 0.78]); blob([0.20, 1.44, 0.55], [0.42, 0.14, 0.40]);
  blob([-0.15, 0.86, -1.30], [0.50, 0.10, 0.42]); blob([0.30, 0.90, -1.05], [0.34, 0.11, 0.30]);
  blob([0.0, 0.93, 1.55], [0.55, 0.09, 0.22]);
  for (let i = 0; i < 7; i++) blob([(R() - 0.5) * 1.3, 0.12, (R() - 0.5) * 3.8], [0.25 + R() * 0.2, 0.14, 0.25 + R() * 0.2]);
  return b.data();
}

// neige plaquée sur la carrosserie par les tonneaux : couches minces sur le dessus, mottes sur les flancs
export function buildCarSnowRoll() {
  const b = new MB(); const R = rng(23);
  b.color([0.80, 0.83, 0.90]).spec(0);
  const blob = (c, r) => b.ball(c, r, 7, 3);
  blob([-0.12, 1.404, 0.46], [0.47, 0.032, 0.66]); blob([0.28, 1.404, -0.08], [0.24, 0.030, 0.24]);        // toit
  blob([0.10, 0.842, -1.24], [0.50, 0.030, 0.36]); blob([-0.26, 0.915, -0.83], [0.38, 0.045, 0.09]);       // capot, bas du pare-brise
  blob([0.0, 0.50, -1.835], [0.58, 0.10, 0.05]);                                                            // calandre bourrée
  blob([0.05, 0.945, 1.62], [0.46, 0.035, 0.12]);                                                           // hayon
  for (const sx of [-1, 1]) {
    const n = sx < 0 ? 34 : 16;                                                                             // le flanc gauche a labouré la neige
    for (let i = 0; i < n; i++) {
      const y = 0.26 + Math.pow(R(), 1.6) * 0.60, z = (R() - 0.5) * 3.3;
      if (Math.abs(Math.abs(z) - 1.15) < 0.40 && y < 0.62) continue;                                        // passages de roue
      const k = 0.45 + 0.55 * R();
      blob([sx * 0.781, y, z], [0.016, (0.028 + R() * 0.04) * k, (0.045 + R() * 0.08) * k]);
    }
    for (let i = 0; i < (sx < 0 ? 9 : 4); i++) blob([sx * 0.781, 0.30 + R() * 0.52, (R() - 0.5) * 2.9], [0.010, 0.012 + R() * 0.012, 0.10 + R() * 0.16]);   // traînées
    for (let i = 0; i < 5; i++) blob([sx * (0.60 - R() * 0.05), 1.405, -0.25 + R() * 1.35], [0.05 + R() * 0.04, 0.035, 0.07 + R() * 0.06]);   // bord du toit
  }
  return b.data();
}

// ================================================================ cerf
// repère : avant = −Z. Renvoie le corps et la partie mobile (encolure + tête + bois) pivotant en NECK.
export const STAG = { neck: [0, 1.20, -0.50] };
export function buildStag() {
  const coat = hex('#6a5545'), dark = hex('#3a2c23'), belly = hex('#7b6957'), rumpC = hex('#8f7d66'), legC = hex('#2a2019'), antler = hex('#a89070'), tip = hex('#d8ccb2');
  const ring = (zf, cy, hw, hh, n = 8, sq = 0.0) => {
    const out = [];
    for (let i = 0; i < n; i++) { const a = -i / n * TAU + Math.PI / n; let cx = Math.cos(a), sy = Math.sin(a); out.push([cx * hw, cy + sy * hh * (sy < 0 ? 1.0 : 0.92), -zf]); }
    return out;
  };
  const body = new MB();
  // tronc : de la croupe au poitrail (anneaux orientés pour un loft vers l'avant = −Z)
  const st = [[-0.865, 1.040, 0.035, 0.045], [-0.848, 1.046, 0.090, 0.115], [-0.805, 1.054, 0.150, 0.190], [-0.735, 1.062, 0.195, 0.245], [-0.62, 1.07, 0.224, 0.278],
    [-0.24, 1.03, 0.255, 0.30], [0.28, 1.02, 0.245, 0.335], [0.56, 1.07, 0.20, 0.31], [0.70, 1.13, 0.11, 0.19]];
  const rings = st.map(s => ring(s[0], s[1], s[2], s[3]));
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1], n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const low = (A[i][1] + A[j][1]) / 2 < st[k][1] - 0.12;
      body.color(low ? belly : (k >= 7 ? dark : coat));
      body.quad(A[i], B[i], B[j], A[j]);
    }
  }
  body.color(coat); body.poly(rings[0]); body.color(dark); body.poly(rings[rings.length - 1].slice().reverse());
  // queue
  body.color(rumpC); body.cyl([0, 1.215, 0.80], [0, 1.03, 0.905], 0.038, 0.013, 5, false, false);
  // pattes
  const leg = (pts, radii, col) => { for (let i = 0; i < pts.length - 1; i++) { body.color(col[i] || col[col.length - 1]); body.cyl(pts[i], pts[i + 1], radii[i], radii[i + 1], 6, i === 0, i === pts.length - 2); } };
  for (const sx of [-1, 1]) {
    leg([[sx * 0.14, 1.00, -0.46], [sx * 0.135, 0.60, -0.49], [sx * 0.13, 0.12, -0.46], [sx * 0.13, 0.0, -0.48]], [0.085, 0.045, 0.031, 0.044], [coat, legC, hex('#0d0b0a')]);
    leg([[sx * 0.135, 1.07, 0.56], [sx * 0.16, 0.68, 0.41], [sx * 0.15, 0.46, 0.66], [sx * 0.145, 0.11, 0.60], [sx * 0.145, 0.0, 0.58]], [0.155, 0.085, 0.042, 0.031, 0.044], [coat, coat, legC, hex('#0d0b0a')]);
  }
  // ---- encolure + tête + bois, dans un repère dont l'origine est STAG.neck
  const h = new MB();
  h.push(m4translate(-STAG.neck[0], -STAG.neck[1], -STAG.neck[2]));
  const nk = [[0.50, 1.10, 0.20, 0.31], [0.66, 1.32, 0.165, 0.26], [0.80, 1.54, 0.125, 0.19], [0.90, 1.71, 0.095, 0.125]];
  const nr = nk.map(s => ring(s[0], s[1], s[2], s[3], 7));
  for (let k = 0; k < nr.length - 1; k++) {
    const A = nr[k], B = nr[k + 1], n = A.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; const low = (A[i][1] + A[j][1]) / 2 < nk[k][1] - 0.04; h.color(low ? hex('#241a14') : dark); h.quad(A[i], B[i], B[j], A[j]); }
  }
  // crâne et museau (hexaèdres effilés)
  const skull = (z0, y0, w0, h0, z1, y1, w1, h1) => [
    [-w0, y0 - h0, -z0], [w0, y0 - h0, -z0], [w1, y1 - h1, -z1], [-w1, y1 - h1, -z1],
    [-w0, y0 + h0, -z0], [w0, y0 + h0, -z0], [w1, y1 + h1, -z1], [-w1, y1 + h1, -z1]];
  // attention : hexa attend bas antihoraire vu de dessus : (-x,+z),(+x,+z),(+x,-z),(-x,-z) ; ici z0 (arrière) = +z relatif
  h.color(coat); h.hexa(skull(0.84, 1.80, 0.088, 0.105, 1.06, 1.735, 0.066, 0.078));
  h.color(hex('#6b5747')); h.hexa(skull(1.06, 1.735, 0.066, 0.078, 1.27, 1.665, 0.040, 0.048));
  h.color(hex('#0c0a09')); h.hexa(skull(1.27, 1.665, 0.040, 0.048, 1.30, 1.655, 0.030, 0.036));
  // oreilles
  for (const sx of [-1, 1]) {
    const a = [sx * 0.085, 1.86, -0.86], t = [sx * 0.25, 1.97, -0.80], f = [sx * 0.15, 1.95, -0.90], k = [sx * 0.16, 1.86, -0.82];
    h.color(coat); h.tri(a, f, t); h.tri(a, t, k); h.color(hex('#1c1511')); h.tri(f, k, t); h.tri(a, k, f);
    // yeux : réfléchissent les phares
    h.color([1, 1, 1]).emi(EMI.EYE); h.ball([sx * 0.079, 1.795, -1.005], [0.013, 0.022, 0.025], 6, 4); h.emi(0);
  }
  // bois
  const seg = (a, b2, r0, r1) => h.cyl(a, b2, r0, r1, 5, false, r1 > 0.004);
  for (const sx of [-1, 1]) {
    const X = p => [p[0] * sx, p[1], -p[2]];
    const beam = [[0.055, 1.89, 0.86], [0.15, 2.04, 0.80], [0.27, 2.24, 0.73], [0.36, 2.46, 0.74], [0.37, 2.66, 0.84], [0.30, 2.82, 0.98]].map(X);
    const rad = [0.030, 0.027, 0.024, 0.021, 0.016, 0.004];
    h.color(antler);
    for (let i = 0; i < beam.length - 1; i++) { if (i === beam.length - 2) h.color(tip); seg(beam[i], beam[i + 1], rad[i], rad[i + 1]); }
    const tine = (from, to, r) => { h.color(antler); const m = mix3(from, X(to), 0.55); seg(from, m, r, r * 0.7); h.color(tip); seg(m, X(to), r * 0.7, 0.003); };
    tine(beam[0], [0.10, 2.03, 1.13], 0.020);
    tine(beam[1], [0.26, 2.18, 1.04], 0.019);
    tine(beam[2], [0.44, 2.40, 0.96], 0.018);
    tine(beam[3], [0.54, 2.63, 0.70], 0.016);
    tine(beam[4], [0.50, 2.84, 0.80], 0.013);
  }
  h.pop();
  return { body: body.data(), head: h.data() };
}

// ================================================================ silhouette humaine (pièces rigides)
export const HUMAN = { hip: 0.90, shoulder: 1.40, shoulderX: 0.20, hipX: 0.085 };
export function buildHuman() {
  const parka = hex('#d7a11e'), parkaD = hex('#a87a12'), trousers = hex('#151b2a'), boots = hex('#1c1410'), skin = hex('#c99a7a'), beanie = hex('#27506b'), scarf = hex('#c9c2b4');
  const torso = new MB();
  // parka (tronc de pyramide), col, tête, bonnet
  torso.color(parka).spec(0.05); torso.box([0, 1.13, 0], [0.42, 0.66, 0.26], [0.92, 0.85]);
  torso.color(parkaD); torso.box([0, 0.80, 0], [0.44, 0.06, 0.28]);
  torso.color(scarf); torso.cyl([0, 1.44, 0], [0, 1.52, 0], 0.105, 0.095, 7, false, true); torso.box([0.07, 1.28, 0.13], [0.09, 0.34, 0.03]);
  torso.color(skin); torso.ball([0, 1.615, 0], [0.098, 0.115, 0.105], 7, 5);
  torso.color(beanie); torso.ball([0, 1.665, 0.01], [0.108, 0.095, 0.112], 7, 4); torso.cyl([0, 1.62, 0.01], [0, 1.66, 0.01], 0.112, 0.110, 7, false, false);
  torso.color(scarf); torso.ball([0, 1.775, 0.02], 0.038, 5, 3);
  const leg = new MB();   // origine à la hanche
  leg.color(trousers); leg.box([0, -0.40, 0], [0.108, 0.80, 0.12], [1.25, 1.25]);
  leg.color(boots); leg.box([0, -0.845, -0.03], [0.12, 0.11, 0.26]);
  // bras en deux segments (origine en haut du segment, vers −Y) : épaule→coude, coude→main
  const armU = new MB();
  armU.color(parka).spec(0.05); armU.box([0, -0.15, 0], [0.105, 0.33, 0.115], [1.15, 1.15]);
  const armF = new MB();
  armF.color(parka).spec(0.05); armF.box([0, -0.13, 0], [0.092, 0.28, 0.10], [1.15, 1.15]);
  armF.color(hex('#22252b')); armF.box([0, -0.315, 0], [0.085, 0.11, 0.10]);
  return { torso: torso.data(), leg: leg.data(), armU: armU.data(), armF: armF.data() };
}
export const ARM = { upper: 0.30, fore: 0.30 };

// ================================================================ cône englobant des phares (pour le volume lumineux)
export function buildBeamCone(len = 60, half = 0.42) {
  const b = new MB();
  const r = Math.tan(half) * len;
  b.cyl([0, 0, 0.6], [0, 0, -len], 0.9, r, 20, true, true);
  return b.data();
}
// quad unitaire [-1,1]²
export function buildQuad() {
  return { pos: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]) };
}
// disque dans le plan XZ (pastilles)
export function buildDisc() {
  return { pos: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, -1, 1, 0, 1, -1, 0, 1]) };
}
