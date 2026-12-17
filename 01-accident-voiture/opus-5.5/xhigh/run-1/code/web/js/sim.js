// Le tonneau : un corps rigide 2D (coupe transversale de la voiture) qui glisse, accroche la neige
// et roule dans le plan vertical de sa trajectoire. Intégration déterministe à 4 kHz.
import { groundY, onAsphalt } from './world.js';

// points de contact dans le repère de la coupe (x : côté droit de la voiture, y : haut), centre de gravité en (0, 0)
const CG = 0.56;
const PTS = [
  [0.80, -CG + 0.0, 'w'], [-0.80, -CG + 0.0, 'w'],
  [0.66, -CG + 0.0, 'w'], [-0.66, -CG + 0.0, 'w'],
  [0.88, 0.32 - CG, 'b'], [-0.88, 0.32 - CG, 'b'],
  [0.88, 0.62 - CG, 'b'], [-0.88, 0.62 - CG, 'b'],
  [0.86, 0.92 - CG, 'b'], [-0.86, 0.92 - CG, 'b'],
  [0.74, 1.40 - CG, 'r'], [-0.74, 1.40 - CG, 'r'],
  [0.30, 1.47 - CG, 'r'], [-0.30, 1.47 - CG, 'r'], [0.0, 1.48 - CG, 'r'],
];
export const SIM_CG = CG;

export function simulateCrash(opt) {
  const { P0, D, v0, dur = 9, dt = 1 / 4000, mu = {}, trip = 1.0, w0 = 0 } = opt;
  const M = 1250, I = 560, g = 9.81;
  const k = 2.6e5, c = 9e3;
  // profil du sol le long de la trajectoire
  const prof = (xi) => { const x = P0.x + D.x * xi, z = P0.z + D.z * xi; return groundY(x, z); };
  const asph = (xi) => onAsphalt(P0.x + D.x * xi, P0.z + D.z * xi);
  const PR = 0.05, P_MIN = -10, P_N = 2000;
  const ptab = new Float32Array(P_N), atab = new Uint8Array(P_N);
  for (let i = 0; i < P_N; i++) { ptab[i] = prof(P_MIN + i * PR); atab[i] = asph(P_MIN + i * PR) ? 1 : 0; }
  const G = (xi) => { const f = (xi - P_MIN) / PR; const i = Math.max(0, Math.min(P_N - 2, Math.floor(f))); const u = f - i; return ptab[i] * (1 - u) + ptab[i + 1] * u; };
  const isA = (xi) => { const f = Math.round((xi - P_MIN) / PR); return atab[Math.max(0, Math.min(P_N - 1, f))] === 1; };

  let x = 0, y = G(0) + CG + 0.0, th = 0, vx = v0, vy = 0, w = w0;
  const out = []; // échantillons à 240 Hz
  const events = [];
  const contacts = []; // [t, xi, y, Fn, vt, kind, lx]
  const inContact = new Array(PTS.length).fill(false);
  const steps = Math.round(dur / dt);
  const every = Math.round(1 / 240 / dt);
  let rest = false;
  for (let n = 0; n <= steps; n++) {
    const t = n * dt;
    const rec = n % every === 0;
    if (rec) out.push([t, x, y, th, vx, vy, w]);
    if (rest) continue;
    let fx = 0, fy = -M * g, tq = 0;
    const cs = Math.cos(th), sn = Math.sin(th);
    for (let i = 0; i < PTS.length; i++) {
      const [lx, ly, kind] = PTS[i];
      const rx = cs * lx - sn * ly, ry = sn * lx + cs * ly;
      const px = x + rx, py = y + ry;
      const gh = G(px);
      const pen = gh - py;
      if (pen <= 0) { inContact[i] = false; continue; }
      // normale du sol
      const sl = (G(px + 0.1) - G(px - 0.1)) / 0.2;
      const nl = Math.hypot(1, sl); const nx = -sl / nl, ny = 1 / nl; const tx = ny, ty = -nx;
      const vpx = vx - w * ry, vpy = vy + w * rx;
      const vn = vpx * nx + vpy * ny, vt = vpx * tx + vpy * ty;
      if (!inContact[i]) { inContact[i] = true; if (-vn > 1.2) events.push({ t, xi: px, y: gh, v: -vn, kind, side: Math.sign(lx) }); }
      const snow = !isA(px);
      const kk = snow ? k * 0.55 : k, cc = snow ? c * 1.3 : c;
      let Fn = kk * pen - cc * vn;
      if (Fn < 0) Fn = 0;
      let m = kind === 'w' ? (snow ? (mu.wSnow ?? 1.25) : (mu.wRoad ?? 0.32)) : (snow ? (mu.bSnow ?? 0.5) : (mu.bRoad ?? 0.45));
      let Ft = -m * Fn * Math.max(-1, Math.min(1, vt / 0.4));
      // la neige s'accumule contre les roues qui glissent : effet « trottoir »
      if (snow && kind === 'w') Ft -= trip * 2.2e4 * Math.min(pen, 0.12) * Math.max(-1, Math.min(1, vt / 2)) * Math.min(Math.abs(vt), 12);
      if (snow && kind !== 'w') Ft -= 6e3 * Math.min(pen, 0.15) * vt;
      if (rec && snow && Fn > 2000) contacts.push([t, px, gh, Fn, vt, kind, lx]);
      const Fx = Fn * nx + Ft * tx, Fy = Fn * ny + Ft * ty;
      fx += Fx; fy += Fy; tq += rx * Fy - ry * Fx;
    }
    vx += fx / M * dt; vy += fy / M * dt; w += tq / I * dt;
    // amortissement aérodynamique / rotationnel léger
    w *= 1 - 0.15 * dt;
    x += vx * dt; y += vy * dt; th += w * dt;
    if (t > 1.5 && Math.abs(vx) < 0.05 && Math.abs(vy) < 0.05 && Math.abs(w) < 0.05) { rest = true; vx = vy = w = 0; }
  }
  const sample = (t) => {
    const f = Math.max(0, Math.min(out.length - 1.001, t * 240));
    const i = Math.floor(f), u = f - i;
    const a = out[i], b = out[i + 1];
    return { xi: a[1] + (b[1] - a[1]) * u, y: a[2] + (b[2] - a[2]) * u, th: a[3] + (b[3] - a[3]) * u, vx: a[4] + (b[4] - a[4]) * u, vy: a[5], w: a[6] + (b[6] - a[6]) * u };
  };
  return { sample, events, contacts, out, G };
}
