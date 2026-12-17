// Bande-son entièrement synthétisée (aucun échantillon) : ambiance, voiture, accident, musique.
//   node tools/sound.mjs [out/timeline.json] [out/sound.wav]
// La chronologie (coupes, instants de l'accident, vitesse image par image) vient de la page :
//   node tools/info.mjs "JSON.stringify(window.timeline())"   → out/timeline.json
import fs from 'node:fs';
import { rng, clamp, lerp, smoothstep, noise1 } from '../src/util.js';

const TL = JSON.parse(fs.readFileSync(process.argv[2] || 'out/timeline.json', 'utf8'));
const OUT = process.argv[3] || 'out/sound.wav';
const SR = 48000, DUR = TL.duration, N = Math.round(SR * DUR), TAU = 2 * Math.PI;
const [C1, C2, C3, C4, C5, C6] = TL.cuts, T = TL.T, hitT = TL.hitT, E1 = TL.E1;
const FR = TL.frames, fr = (t, k) => { const f = clamp(t * TL.fps, 0, FR.length - 1.001), i = Math.floor(f); return lerp(FR[i][k], FR[i + 1][k], f - i); };
const T6a = FR[Math.round(C5 * TL.fps)][0];                 // instant monde de la première image du plan 6
const film6 = (Tw) => C5 + (Tw - T6a);                       // plan 6 : temps réel
const film5 = (Tw) => { for (let i = Math.round(C4 * TL.fps); i < Math.round(C5 * TL.fps); i++) if (FR[i][0] >= Tw) return i / TL.fps; return C5; };
const tImpact = film6(E1), tRest = film6(T.rest);

// ---------------------------------------------------------------- outils
const buf = () => new Float32Array(N);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const gate = (t, a, b, r = 0.012) => clamp((t - a) / r, 0, 1) * clamp((b - t) / r, 0, 1);
const auto = (pts) => (t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const a = pts[i - 1], b = pts[i]; return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0])); } return pts[pts.length - 1][1]; };
function white(seed, n = N) { const r = rng(seed), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = r() * 2 - 1; return o; }
function pink(seed, n = N) { const w = white(seed, n), o = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < n; i++) { b0 = 0.99765 * b0 + w[i] * 0.0990460; b1 = 0.96300 * b1 + w[i] * 0.2965164; b2 = 0.57000 * b2 + w[i] * 1.0526913; o[i] = (b0 + b1 + b2 + w[i] * 0.1848) * 0.22; } return o; }
function biq(type, f, Q) {
  const w = TAU * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Q); let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al; return [b0 / a0, b1 / a0, b2 / a0, -2 * c / a0, (1 - al) / a0];
}
function filt(x, type, f, Q = 0.707) { const [b0, b1, b2, a1, a2] = biq(type, f, Q), y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; }
// passe-bas à un pôle dont la fréquence varie dans le temps
function sweepLP(x, fAt) { const y = new Float32Array(x.length); let s = 0, a = 0; for (let i = 0; i < x.length; i++) { if ((i & 63) === 0) a = 1 - Math.exp(-TAU * fAt(i / SR) / SR); s += a * (x[i] - s); y[i] = s; } return y; }
const gain = (x, g) => { const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] * g(i / SR); return y; };

// bus : sec gauche/droite + envoi vers la réverbération
const bus = () => ({ L: buf(), R: buf(), WL: buf(), WR: buf() });
const SFX = bus(), MUS = bus();
function put(b, x, t0, pan = 0, g = 1, send = 0) {
  const o = Math.round(t0 * SR), a = (pan + 1) * Math.PI / 4, gl = Math.cos(a) * g, gr = Math.sin(a) * g;
  for (let i = Math.max(0, -o); i < x.length && i + o < N; i++) { const v = x[i]; b.L[i + o] += v * gl; b.R[i + o] += v * gr; if (send) { b.WL[i + o] += v * gl * send; b.WR[i + o] += v * gr * send; } }
}
// réverbération (peignes amortis + passe-tout), légèrement différente à gauche et à droite
function reverb(x, spread, decay = 0.84, damp = 0.25) {
  const combs = [1687, 1601, 2053, 2251, 1783, 1949].map((d) => d + spread), aps = [347 + spread, 113, 37];
  const y = new Float32Array(x.length);
  for (const d of combs) { const line = new Float32Array(d); let p = 0, lp = 0; for (let i = 0; i < x.length; i++) { const o = line[p]; lp = o * (1 - damp) + lp * damp; line[p] = x[i] + lp * decay; p = (p + 1) % d; y[i] += o; } }
  for (const d of aps) { const line = new Float32Array(d); let p = 0; for (let i = 0; i < x.length; i++) { const o = line[p], v = y[i] + o * 0.5; line[p] = v; y[i] = o - v * 0.5; p = (p + 1) % d; } }
  for (let i = 0; i < y.length; i++) y[i] *= 0.16;
  return y;
}
// impulsion : bruit filtré à décroissance exponentielle
function burst(seed, dur, decay, type, f, Q = 1) { const n = Math.round(dur * SR), w = white(seed, n); for (let i = 0; i < n; i++) w[i] *= Math.exp(-i / SR / decay) * Math.min(1, i / 24); return filt(w, type, f, Q); }
function thump(f0, f1, dur, drive = 1.6) { const n = Math.round(dur * SR), o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const u = i / n; ph += TAU * (f1 + (f0 - f1) * Math.exp(-u * 5)) / SR; o[i] = Math.tanh(drive * Math.sin(ph)) * Math.exp(-u * 4.2) * Math.min(1, i / 60); } return o; }
function ping(f, decay, n2 = 0) { const n = Math.round(decay * 7 * SR), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (Math.sin(TAU * f * i / SR) + n2 * Math.sin(TAU * f * 2.76 * i / SR)) * Math.exp(-i / SR / decay) * Math.min(1, i / 12); return o; }

// ---------------------------------------------------------------- 1. ambiance
{
  // vent : niveau et couleur selon le plan
  const lvl = auto([[0, 0.0], [0.6, 0.085], [C1 - 0.01, 0.085], [C1, 0.13], [C2 - 0.01, 0.13], [C2, 0.075], [12.4, 0.075], [14.6, 0.03], [15.55, 0.03], [15.6, 0.085], [C3 - 0.01, 0.085], [C3, 0.07], [C4 - 0.01, 0.07], [C4, 0.11], [C5 - 0.3, 0.07], [C5, 0.05], [C6, 0.045], [29.2, 0.04], [29.95, 0]]);
  const col = auto([[0, 700], [C1, 700], [C1 + 0.01, 1400], [C2, 1400], [C2 + 0.01, 520], [12.4, 520], [14.6, 260], [15.55, 260], [15.6, 620], [C3, 620], [C3 + 0.01, 900], [C4, 900], [C4 + 0.01, 210], [C5, 240], [C5 + 0.01, 800], [DUR, 650]]);
  const wl = sweepLP(pink(11), col), wr = sweepLP(pink(12), col);
  const g = (t) => lvl(t) * (0.8 + 0.35 * noise1(t * 0.45, 3));
  put(SFX, gain(filt(wl, 'hp', 90), g), 0, -0.75, 2.8); put(SFX, gain(filt(wr, 'hp', 90), g), 0, 0.75, 2.8);

  // cigales (chaleur du soir) : se taisent pendant l'accident, reprennent timidement
  const cig = auto([[0, 0], [0.8, 1], [C1 - 0.01, 1], [C1, 0.45], [C2 - 0.01, 0.45], [C2, 0.22], [12.6, 0.22], [14.4, 0.0], [C3, 0.0], [C3 + 0.01, 0.55], [C4 - 0.01, 0.55], [C4, 0.0], [tRest + 0.6, 0.0], [C6 - 0.4, 0.3], [C6 + 0.5, 0.0]]);
  for (let k = 0; k < 3; k++) {
    const base = filt(white(20 + k), 'bp', 6200 + 900 * k, 2.2), rate = 150 + 23 * k, sw = 1.1 + 0.37 * k;
    const y = new Float32Array(N); for (let i = 0; i < N; i++) { const t = i / SR; y[i] = base[i] * (0.5 + 0.5 * Math.sin(TAU * rate * t)) ** 2 * (0.55 + 0.45 * Math.sin(TAU * sw * t + k * 2)) * cig(t); }
    put(SFX, y, 0, [-0.6, 0.5, 0.05][k], 0.12 * [1, 0.8, 0.55][k]);
  }
  // grillons (le soir) : trilles de trois ou quatre impulsions
  const gri = auto([[0, 0], [tRest + 1.0, 0], [C6 - 0.3, 0.25], [C6 + 0.6, 1], [29.2, 1], [29.95, 0]]);
  const Rg = rng(31);
  for (let k = 0; k < 7; k++) {
    const f = 4100 + Rg() * 1300, per = 0.42 + Rg() * 0.5, pan = Rg() * 1.8 - 0.9, amp = 0.05 + Rg() * 0.1, np = 3 + (k % 2), y = buf();
    for (let t0 = tRest + 0.8 + Rg() * per; t0 < DUR; t0 += per * (0.92 + 0.16 * Rg())) for (let p = 0; p < np; p++) {
      const s = Math.round((t0 + p * 0.021) * SR), n = Math.round(0.013 * SR);
      for (let i = 0; i < n && s + i < N; i++) y[s + i] += Math.sin(TAU * f * i / SR) * Math.sin(Math.PI * i / n) ** 2 * gri((s + i) / SR);
    }
    put(SFX, y, 0, pan, amp, 0.25);
  }
  // deux ou trois oiseaux au loin
  const Rb = rng(41);
  const tweet = (t0, f0, pan, amp) => { const n = Math.round(0.09 * SR), y = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const u = i / n; ph += TAU * (f0 * (1 + 0.25 * Math.sin(u * 9))) / SR; y[i] = Math.sin(ph) * Math.sin(Math.PI * u) ** 2; } put(SFX, y, t0, pan, amp, 0.5); };
  for (const t0 of [0.9, 1.05, 1.22, 2.9, 3.05, 27.4, 27.56, 27.7, 28.9]) tweet(t0, 2900 + Rb() * 1400, Rb() * 1.6 - 0.8, 0.012 + 0.008 * Rb());
}

// ---------------------------------------------------------------- 2. la voiture
{
  // moteur : somme d'harmoniques du demi-ordre, écrêtée, modulée à la cadence des explosions
  const vAt = (t) => fr(t, 1);
  const f0At = (t) => (t < T.react ? 100 + 1.6 * noise1(t * 0.8, 5) + 0.8 * noise1(t * 7, 6) : t < T.exit + 0.02 ? Math.max(40, 100 * vAt(t) / 21) : 0);
  const amps = [1, 0.9, 0.5, 0.72, 0.33, 0.44, 0.2, 0.26, 0.12, 0.15, 0.08, 0.1];
  const eng = buf(); let ph = 0;
  for (let i = 0; i < N; i++) { const t = i / SR; if (t > T.exit + 0.05) break; const f = f0At(t); ph += TAU * (f / 2) / SR; let s = 0; for (let k = 1; k <= 12; k++) s += amps[k - 1] * Math.sin(k * ph + k * k * 0.7); eng[i] = Math.tanh(0.4 * s) * (0.72 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(2 * ph), 6)); }
  const road = pink(51), road2 = pink(52);
  // le regard s'évade : tout s'éloigne (jusqu'au retour brutal à 15,56 s)
  const duck = auto([[0, 1], [12.3, 1], [14.3, 0.2], [15.55, 0.16], [15.585, 1.25], [15.9, 1], [DUR, 1]]);
  // plan 1 — très loin ; plan 2 — on roule avec elle ; plan 3 — dans l'habitacle ; plan 4 — elle arrive au-dessus de nous
  const g1 = (t) => gate(t, 0.2, C1, 0.3) * 0.075, g2 = (t) => gate(t, C1, C2) * 0.27, g3 = (t) => gate(t, C2, C3) * 0.2 * duck(t), g4 = (t) => gate(t, C3, T.exit + 0.03) * 0.16;
  const pan1 = (t) => clamp(fr(t, 3) * 2.2, -0.9, 0.9);
  const far = filt(eng, 'lp', 420), mid = filt(filt(eng, 'lp', 2600), 'hp', 70), cab = filt(eng, 'lp', 620, 1.1), out4 = filt(eng, 'lp', 1500);
  for (let i = 0; i < N; i++) {
    const t = i / SR; if (t > T.exit + 0.1) break;
    const p = t < C1 ? pan1(t) : t < C2 ? 0.15 : 0, a = (p + 1) * Math.PI / 4;
    const v = far[i] * g1(t) + mid[i] * g2(t) + cab[i] * g3(t) + out4[i] * g4(t);
    SFX.L[i] += v * Math.cos(a) * 1.3; SFX.R[i] += v * Math.sin(a) * 1.3;
  }
  // roulement des pneus
  const tyresExt = filt(filt(road, 'bp', 1300, 0.7), 'hp', 300), tyresCab = filt(road2, 'lp', 380), boom = filt(road, 'bp', 62, 3);
  const y = buf(); for (let i = 0; i < N; i++) { const t = i / SR; if (t > T.exit) break; const sp = vAt(t) / 21; y[i] = (tyresExt[i] * (g1(t) * 0.5 + g2(t) * 2.0 + g4(t) * 0.8) + (tyresCab[i] * 2.2 + boom[i] * 5) * g3(t)) * sp; }
  put(SFX, y, 0, 0, 1);
  // les cyprès qui défilent : souffle à chaque arbre (plans 2 et 3)
  const whoosh = filt(white(55, Math.round(0.5 * SR)), 'bp', 650, 0.9); for (let i = 0; i < whoosh.length; i++) whoosh[i] *= Math.exp(-(((i / SR - 0.25) / 0.075) ** 2));
  for (let k = 0; k < 14; k++) { const t0 = T.free - (196 - 6.4 * k - 44) / 21; if (t0 > C2 + 0.1) put(SFX, whoosh, t0 - 0.25, -0.65, 0.11 * duck(t0)); }
  for (let k = 0; k < 10; k++) { const t0 = T.free - (300 - 9.5 * k - 44) / 21; if (t0 > C1 + 0.2 && t0 < C2 - 0.2) put(SFX, whoosh, t0 - 0.25, 0.5, 0.07); }
  // le brûleur de la montgolfière, au loin, quand elle passe devant le soleil
  const burn = filt(filt(pink(57, Math.round(1.2 * SR)), 'lp', 900), 'hp', 120); for (let i = 0; i < burn.length; i++) { const t = i / SR; burn[i] *= smoothstep(0, 0.12, t) * (0.8 + 0.2 * Math.sin(t * 60)); }
  { const t0 = 14.74, n = Math.round((15.57 - t0) * SR); put(SFX, burn.subarray(0, n).map((v, i) => v * Math.min(1, (n - i) / 400)), t0, -0.1, 0.22, 0.3); }

  // crissement des pneus, du coup de frein jusqu'au bord
  { const n = Math.round((T.exit - T.react + 0.08) * SR), s = new Float32Array(n), w = filt(white(61, n), 'bp', 1900, 1.2); let p1 = 0, p2 = 0, p3 = 0;
    for (let i = 0; i < n; i++) { const t = i / SR, u = i / n, f = lerp(1290, 1040, u) * (1 + 0.012 * Math.sin(TAU * 13 * t) + 0.01 * noise1(t * 60, 9));
      p1 += TAU * f / SR; p2 += TAU * f * 1.507 / SR; p3 += TAU * f * 2.03 / SR;
      const tone = Math.sin(p1) * (0.7 + 0.3 * noise1(t * 35, 10)) + 0.55 * Math.sin(p2) * (0.6 + 0.4 * noise1(t * 28, 11)) + 0.3 * Math.sin(p3);
      s[i] = (Math.tanh(1.4 * tone) * 0.6 + w[i] * 0.9) * smoothstep(0, 0.035, t) * (1 - smoothstep(T.exit - T.react - 0.03, T.exit - T.react + 0.07, t)); }
    // dans l'habitacle jusqu'à la coupe, puis vu d'en bas
    const inCab = filt(s, 'lp', 3200), below = s; const yy = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = T.react + i / SR; yy[i] = t < C3 ? inCab[i] * 0.55 : below[i] * lerp(0.4, 0.62, smoothstep(C3, hitT, t)); }
    put(SFX, yy, T.react, 0, 1, 0.12); }
}

// ---------------------------------------------------------------- 3. la barrière
{
  const R = rng(71);
  put(SFX, thump(95, 42, 0.22), hitT, 0, 1.1, 0.1);
  for (const dt of [0, 0.011, 0.027, 0.046, 0.07, 0.1, 0.14, 0.2, 0.27]) put(SFX, burst(80 + Math.floor(R() * 99), 0.2, 0.012 + R() * 0.035, 'bp', 600 + R() * 2400, 1.6), hitT + dt, R() * 0.8 - 0.4, 0.8 + 0.7 * R(), 0.15);
  put(SFX, burst(79, 0.25, 0.06, 'lp', 2400), hitT, 0, 0.8, 0.1);
  // échardes : pluie de petits chocs secs (jusqu'à la coupe)
  for (let k = 0; k < 26; k++) { const t0 = hitT + 0.06 + R() * (C4 - hitT - 0.08); put(SFX, burst(200 + k, 0.05, 0.004 + R() * 0.006, 'bp', 1800 + R() * 3500, 3), t0, R() * 1.4 - 0.7, 0.10 + 0.1 * R(), 0.15); }
}

// ---------------------------------------------------------------- 4. le ralenti : presque rien
{
  const R = rng(81);
  // souffle grave, comme si l'air lui-même ralentissait
  const sub = buf(); let ph = 0; for (let i = Math.round(C4 * SR); i < Math.round(C5 * SR); i++) { const t = i / SR, u = (t - C4) / (C5 - C4); ph += TAU * lerp(46, 38, u) / SR; sub[i] = Math.sin(ph) * (0.6 + 0.4 * Math.sin(TAU * 0.7 * t)) * gate(t, C4, C5, 0.25) * 0.055; }
  put(SFX, sub, 0, 0, 1);
  // les planches qui tournent : chocs rares, graves, étirés
  for (let k = 0; k < 9; k++) { const t0 = C4 + 0.15 + R() * 3.0; put(SFX, burst(300 + k, 0.3, 0.03 + R() * 0.05, 'bp', 350 + R() * 600, 2.5), t0, R() * 1.6 - 0.8, 0.05 + 0.05 * R(), 0.6); }
  // la chute reprend : l'air monte jusqu'à la coupe
  const n = Math.round(1.1 * SR), rise = sweepLP(pink(88, n), (t) => 200 + 3800 * (t / 1.1) ** 3); for (let i = 0; i < n; i++) { const u = i / n; rise[i] *= u * u * u * Math.min(1, (n - i) / 200); }
  put(SFX, rise, C5 - 1.1, 0.1, 0.5, 0.1);
}

// ---------------------------------------------------------------- 5. la lavande : chocs, tonneau, puis le silence
{
  const R = rng(91);
  const impact = (t0, k, pan) => {
    put(SFX, thump(110, 34, 0.42, 2.2), t0, pan * 0.3, 0.95 * k, 0.08);
    put(SFX, burst(400 + Math.floor(t0 * 10), 0.5, 0.11, 'lp', 900), t0, pan, 0.9 * k, 0.1);                 // terre, lavande
    for (const [f, q, d] of [[212, 9, 0.16], [371, 12, 0.13], [548, 14, 0.2], [823, 12, 0.1], [1270, 10, 0.12], [1940, 9, 0.07], [2870, 8, 0.05]])
      put(SFX, burst(410 + f, 0.6, d * (0.7 + 0.6 * R()), 'bp', f * (0.94 + 0.12 * R()), q), t0 + R() * 0.012, pan + R() * 0.3 - 0.15, 2.4 * k * (0.6 + 0.6 * R()), 0.12);   // tôle
    put(SFX, burst(430 + Math.floor(t0 * 7), 0.12, 0.022, 'hp', 1500), t0, pan, 0.55 * k, 0.1);
  };
  const glass = (t0, n, amp, pan) => { for (let i = 0; i < n; i++) { const dt = Math.pow(R(), 1.8) * 0.75; put(SFX, ping(2800 + R() * 6500, 0.006 + R() * 0.03, 0.4), t0 + dt, pan + R() * 0.8 - 0.4, amp * (0.3 + 0.7 * R()) * (1 - dt * 0.9), 0.2); } };
  // sifflement de l'air juste avant
  { const n = Math.round((tImpact - C5) * SR), w = filt(pink(93, n), 'bp', 900, 0.8); for (let i = 0; i < n; i++) w[i] *= (i / n) ** 2; put(SFX, w, C5, -0.3, 0.5); }
  const strong = TL.events.filter((e) => e.T > T.exit + 0.6);
  for (const e of strong) { const t0 = film6(e.T), k = clamp(e.s / 3.6, 0.3, 1), pan = clamp(fr(t0, 3) * 2, -0.7, 0.7); if (t0 < C5 || t0 > C6) continue; impact(t0, k, pan); if (e.s > 2.2) glass(t0 + 0.01, Math.round(46 * k), 0.085 * k, pan); }
  // entre les chocs : la caisse racle, la lavande craque
  const scr = filt(pink(95), 'bp', 520, 0.8), crk = filt(white(96), 'hp', 2200); const y = buf();
  for (let i = Math.round(tImpact * SR); i < Math.round((tRest + 0.2) * SR); i++) { const t = i / SR, v = clamp(fr(t, 1) / 9, 0, 1); y[i] = (scr[i] * 1.4 * (0.6 + 0.4 * noise1(t * 22, 12)) + crk[i] * 0.22 * Math.max(0, noise1(t * 60, 13)) ** 2 * 3) * (0.25 + 0.75 * v) * 2.0; }
  put(SFX, y, 0, clamp(fr(tImpact + 1, 3) * 2, -0.5, 0.5), 1, 0.1);
  // après : la tôle qui tiédit, la vapeur du radiateur
  for (const dt of [0.35, 0.8, 1.05, 1.9, 2.6, 3.5, 4.7, 5.6]) if (tRest + dt < DUR - 0.5) put(SFX, ping(2300 + R() * 2200, 0.012 + R() * 0.012, 0.5), tRest + dt, 0.25 + R() * 0.2, 0.06 + 0.04 * R(), 0.4);
  const steam = filt(white(97), 'hp', 4200), sg = auto([[0, 0], [tRest - 0.25, 0], [tRest + 0.15, 0.11], [tRest + 1.6, 0.07], [C6, 0.045], [C6 + 0.5, 0.016], [29.2, 0.012], [29.95, 0]]);
  put(SFX, gain(steam, (t) => sg(t) * (0.8 + 0.2 * noise1(t * 3, 14))), 0, 0.3, 1);
  // feux de détresse : tic… tac…
  const rel = (hi) => { const b = burst(hi ? 98 : 99, 0.03, 0.003, 'bp', hi ? 2400 : 1500, 4); return b; };
  let n = 0; for (let Tw = T.rest + 1.2; film6(Tw) < C6; Tw += 1 / 2.6) put(SFX, rel(n++ % 2 === 0), film6(Tw), 0.3, 0.1, 0.3);
  const Td = TL.Tdusk, k0 = Math.ceil((Td - T.rest) * 2.6); for (let k = k0; ; k++) { const t0 = C6 + (T.rest + k / 2.6 - Td); if (t0 > DUR - 0.25) break; put(SFX, rel(k % 2 === 0), t0, 0.3, 0.1 * (1 - smoothstep(29.2, 29.9, t0)), 0.3); }
}

// ---------------------------------------------------------------- 6. musique
{
  // corde pincée : harmoniques dont les aiguës s'éteignent plus vite
  const pluck = (t0, m, vel = 1, pan = 0, tau = 1.5) => {
    const f = midi(m), dur = Math.min(4.5, tau * 3.2), n = Math.round(dur * SR), y = new Float32Array(n), H = Math.min(10, Math.floor(9000 / f));
    for (let k = 1; k <= H; k++) { const a = (1 / Math.pow(k, 1.25)) * (1 + 0.35 * Math.cos(k * 1.7)), w = TAU * f * k * (1 + 0.00012 * k * k) / SR, d = 1 / (tau / (1 + 0.55 * (k - 1)) * SR); for (let i = 0; i < n; i++) y[i] += a * Math.sin(w * i) * Math.exp(-i * d); }
    for (let i = 0; i < n; i++) y[i] *= Math.min(1, i / 70) * Math.min(1, (n - i) / 2000);
    put(MUS, y, t0, pan, 0.085 * vel, 0.5);
  };
  // nappe : trois oscillateurs légèrement désaccordés par note, attaque lente
  const pad = (t0, t1, notes, level, att = 1.4, rel = 1.6, bright = 0.25) => {
    const n = Math.round((t1 - t0 + rel) * SR);
    notes.forEach((m, j) => { for (const [det, pan] of [[-0.0035, -0.6], [0.0, 0.0], [0.004, 0.6]]) {
      const f = midi(m) * (1 + det), w = TAU * f / SR, y = new Float32Array(n), ph0 = j * 1.3 + det * 900;
      for (let i = 0; i < n; i++) { const t = i / SR, e = smoothstep(0, att, t) * (1 - smoothstep(t1 - t0, t1 - t0 + rel, t)); y[i] = (Math.sin(w * i + ph0) + bright * Math.sin(2 * w * i + ph0 * 2) + bright * 0.5 * Math.sin(3 * w * i)) * e * (0.85 + 0.15 * Math.sin(TAU * (0.21 + 0.07 * j) * t + j)); }
      put(MUS, y, t0, pan, level / 3, 0.6);
    } });
  };
  const D = [50, 57, 62, 66, 69, 66, 62, 57], G = [43, 50, 55, 59, 62, 59, 55, 50], Bm = [47, 54, 59, 62, 66, 62, 59, 54], A = [45, 52, 57, 61, 64, 61, 57, 52];
  // ouverture : le paysage s'éveille
  pad(0.2, 5.8, [38, 50, 57, 66], 0.05, 2.2, 1.2);
  pluck(0.9, 50, 0.8, -0.2, 2.2); pluck(1.7, 69, 0.7, 0.2); pluck(2.1, 74, 0.8, -0.1); pluck(2.5, 78, 0.9, 0.25, 1.8); pluck(3.3, 76, 0.7, -0.2); pluck(3.7, 74, 0.7, 0.1);
  // la route : arpèges réguliers (un accord toutes les 1,6 s)
  const arp = (t0, ch, vel, n = 8) => { for (let i = 0; i < n; i++) pluck(t0 + i * 0.2, ch[i], vel * (i % 4 === 0 ? 1 : 0.72), (i % 2 ? 0.3 : -0.3), 1.1); };
  arp(4.2, D, 0.8); arp(5.8, G, 0.8); arp(7.4, Bm, 0.62); arp(9.0, A, 0.62); arp(10.6, D, 0.62);
  pad(5.8, 7.4, [43, 55, 59, 62], 0.045, 0.6, 0.8); pad(7.4, 9.0, [47, 54, 59, 66], 0.04, 0.5, 0.8); pad(9.0, 10.6, [45, 52, 57, 61], 0.04, 0.5, 0.8); pad(10.6, 12.2, [50, 57, 62, 66], 0.04, 0.5, 0.9);
  for (const [t0, m, v] of [[4.2, 78, 1], [5.0, 81, 0.9], [5.8, 83, 1], [6.6, 81, 0.85], [7.4, 78, 0.8], [8.2, 74, 0.75], [9.0, 76, 0.8], [9.8, 73, 0.7], [10.6, 74, 0.8], [11.4, 78, 0.8]]) pluck(t0, m, v, 0.1, 1.9);
  // le regard s'en va : l'arpège se défait, la nappe monte et reste suspendue (sol, neuvième ajoutée)
  for (const [t0, m, v] of [[12.2, 43, 0.7], [12.6, 55, 0.6], [13.0, 62, 0.6], [13.4, 71, 0.6], [13.85, 86, 0.75], [14.3, 90, 0.8], [14.7, 93, 0.95], [15.1, 91, 0.7], [15.38, 90, 0.6]]) pluck(t0, m, v, (m % 5) * 0.2 - 0.4, 2.4);
  pad(12.0, 15.6, [43, 50, 59, 62, 69, 74], 0.1, 2.6, 0.3, 0.35); pad(13.4, 15.6, [81, 86], 0.028, 1.6, 0.3, 0.1);
  // ralenti : un seul accord, sans tierce, qui ne se résout pas
  pad(C4 - 0.05, C5 - 0.25, [45, 52, 57, 62, 64], 0.075, 1.3, 0.25, 0.3); pad(C4 + 0.4, C5 - 0.5, [81, 88], 0.016, 1.5, 0.3, 0.1);
  const tSun = film5(T.exit + 0.34);
  pluck(tSun, 74, 0.9, 0, 3.0); pluck(tSun + 1.25, 81, 0.6, 0.3, 3.0); pluck(tSun + 2.3, 76, 0.5, -0.3, 3.0);
  // le soir : le thème du début, plus lent, et il se pose
  pad(C6 - 0.3, 29.1, [38, 45, 50, 57, 66], 0.085, 1.8, 1.0, 0.25);
  pluck(26.7, 69, 0.7, -0.2, 2.4); pluck(27.4, 74, 0.8, 0.2, 2.4); pluck(28.1, 78, 0.9, -0.1, 2.6); pluck(28.75, 76, 0.7, 0.2, 2.4); pluck(29.2, 74, 0.8, 0, 2.6); pluck(29.2, 50, 0.7, 0, 2.6);
}

// ---------------------------------------------------------------- mixage
const mg = auto([[0, 0], [0.4, 1], [12.2, 1], [15.3, 1.25], [15.555, 1.25], [15.585, 0], [C4 - 0.06, 0], [C4, 1], [C5 - 0.03, 1], [C5, 0], [C6 - 0.4, 0], [C6 - 0.3, 1], [DUR, 1]]);   // la musique se tait net quand le regard revient
const mwL = reverb(MUS.WL, 0, 0.86, 0.3), mwR = reverb(MUS.WR, 23, 0.86, 0.3), swL = reverb(SFX.WL, 7, 0.78, 0.4), swR = reverb(SFX.WR, 31, 0.78, 0.4);
const master = auto([[0, 0], [0.5, 1], [29.3, 1], [29.96, 0], [DUR, 0]]);
const L = buf(), R = buf(); let peak = 0;
for (let i = 0; i < N; i++) { const t = i / SR, m = mg(t), g = master(t);
  L[i] = ((MUS.L[i] + mwL[i]) * m * 1.5 + SFX.L[i] + swL[i]) * g; R[i] = ((MUS.R[i] + mwR[i]) * m * 1.5 + SFX.R[i] + swR[i]) * g; }
// limiteur doux, puis normalisation à −1 dBFS
for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i] * 1.5) / 1.5; R[i] = Math.tanh(R[i] * 1.5) / 1.5; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const norm = 0.89 / peak;
const pcm = Buffer.alloc(44 + N * 4);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + N * 4, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(N * 4, 40);
const dith = rng(5);
for (let i = 0; i < N; i++) { pcm.writeInt16LE(Math.round(clamp(L[i] * norm, -1, 1) * 32766 + dith() - dith()), 44 + i * 4); pcm.writeInt16LE(Math.round(clamp(R[i] * norm, -1, 1) * 32766 + dith() - dith()), 46 + i * 4); }
fs.writeFileSync(OUT, pcm);
// contrôle : niveau efficace par seconde
const rms = []; for (let s = 0; s < DUR; s++) { let a = 0; for (let i = s * SR; i < (s + 1) * SR; i++) a += (L[i] * norm) ** 2 + (R[i] * norm) ** 2; rms.push((10 * Math.log10(a / (2 * SR) + 1e-12)).toFixed(0)); }
console.log(`écrit ${OUT} — crête avant normalisation ${peak.toFixed(2)}, impact à ${tImpact.toFixed(2)} s, arrêt à ${tRest.toFixed(2)} s`);
console.log('niveau efficace (dB) par seconde :', rms.join(' '));
if (process.env.DIAG) {
  const db = (x) => (10 * Math.log10(x + 1e-12)).toFixed(0).padStart(4);
  const rows = { mus: [], sfx: [], peak: [] };
  for (let s = 0; s < DUR; s++) { let a = 0, b = 0, p = 0; for (let i = s * SR; i < (s + 1) * SR; i++) { const m = mg(i / SR) * 1.5; a += ((MUS.L[i] + mwL[i]) * m) ** 2; b += (SFX.L[i] + swL[i]) ** 2; p = Math.max(p, Math.abs(L[i] * norm)); } rows.mus.push(db(a / SR)); rows.sfx.push(db(b / SR)); rows.peak.push(db(p * p)); }
  console.log('sec  :', Array.from({ length: DUR }, (_, i) => String(i).padStart(4)).join(''));
  for (const k in rows) console.log(k.padEnd(5) + ':', rows[k].join(''));
}
