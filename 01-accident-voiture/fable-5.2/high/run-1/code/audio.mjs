// Bande-son entièrement synthétisée (aucun échantillon) : vent, moteur, glissade, choc, silence, warnings, quelques notes.
// usage : node audio.mjs audio.wav
import fs from 'node:fs';

const SR = 48000, DUR = 30, N = SR * DUR, TB = 12.0, TI = 15.6, T_HAZ = 19.6;
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 20261216;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const white = () => rnd() * 2 - 1;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
// automation linéaire par points [t, v]
const key = (pts) => (t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const a = pts[i - 1], b = pts[i]; return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0])); } return pts[pts.length - 1][1]; };
class LP { constructor() { this.y = 0; } run(x, fc) { this.y += (1 - Math.exp(-TAU * fc / SR)) * (x - this.y); return this.y; } }
const out = (i, v, pan = 0) => { if (i < 0 || i >= N) return; L[i] += v * Math.min(1, 1 - pan); R[i] += v * Math.min(1, 1 + pan); };
// événement ponctuel : fn(dt) appelé sur une durée
const event = (t0, dur, fn, pan = 0) => { const i0 = Math.round(t0 * SR), n = Math.round(dur * SR); for (let i = 0; i < n; i++) out(i0 + i, fn(i / SR), pan); };

// ---- vent ----------------------------------------------------------------------------------
{
  const gain = key([[0, 0], [1.3, 0.11], [3.99, 0.12], [4.0, 0.06], [15.6, 0.06], [15.9, 0.025], [18.3, 0.025], [18.7, 0.11], [28.4, 0.11], [29.95, 0]]);
  const a1 = new LP(), a2 = new LP(), b1 = new LP(), b2 = new LP(), s1 = new LP(), s2 = new LP();
  for (let i = 0; i < N; i++) {
    const t = i / SR, slow = s1.run(white(), 0.25) * 30, slow2 = s2.run(white(), 0.4) * 22;
    const fc = 330 + 160 * clamp(slow, -1, 1), g = gain(t) * (1 + 0.5 * clamp(slow2, -1, 1));
    L[i] += a2.run(a1.run(white(), fc), fc * 1.6) * g * 5;
    R[i] += b2.run(b1.run(white(), fc * 1.07), fc * 1.7) * g * 5;
  }
}
// ---- moteur + roulement ---------------------------------------------------------------------
{
  const gain = key([[0, 0.02], [3.99, 0.06], [4.0, 0.34], [7.59, 0.42], [7.6, 0.26], [10.59, 0.26], [10.6, 0.02], [11.99, 0.2], [12.0, 0.26], [13.29, 0.2], [13.3, 0.16], [14.4, 0.24], [15.6, 0.2], [15.61, 0]]);
  const cut = key([[0, 220], [3.99, 300], [4.0, 1700], [7.59, 2100], [7.6, 800], [10.59, 800], [10.6, 300], [11.99, 800], [12.0, 1300], [15.6, 1300]]);
  const pan = key([[0, 0], [13.29, 0], [13.3, -0.55], [15.6, 0.4]]);
  const roll = key([[0, 0.01], [3.99, 0.02], [4.0, 0.10], [7.59, 0.12], [7.6, 0.07], [10.59, 0.07], [10.6, 0.005], [11.99, 0.03], [12.0, 0]]);
  const slide = key([[11.99, 0], [12.05, 0.30], [13.29, 0.34], [13.3, 0.22], [14.5, 0.34], [15.6, 0.30], [15.61, 0]]);
  const l1 = new LP(), l2 = new LP(), n1 = new LP(), r1 = new LP(), r2 = new LP(), h1 = new LP(), h2 = new LP(), rm = new LP(), wob = new LP();
  let ph = 0;
  for (let i = 0; i < Math.round((TI + 0.02) * SR); i++) {
    const t = i / SR;
    const f0 = t < TB ? 57 + 1.6 * Math.sin(TAU * 0.31 * t) + 0.7 * Math.sin(TAU * 1.27 * t) : lerp(57, 26, smooth(TB, TB + 1.1, t));
    ph += f0 / SR;
    let s = 0;
    for (let k = 1; k <= 9; k++) s += Math.sin(TAU * k * ph + k * 1.3) / Math.pow(k, 0.85) * (k % 2 ? 0.75 : 1);
    s *= 1 + 0.3 * Math.sin(TAU * 0.5 * ph);
    s += n1.run(white(), 900) * 2.2 * Math.abs(Math.sin(TAU * ph));
    const fc = cut(t), g = gain(t), p = pan(t);
    const e = l2.run(l1.run(Math.tanh(s * 0.7), fc), fc);
    const w = white(), ro = (r1.run(w, 1300) - r2.run(w, 220)) * roll(t) * 3;
    const w2 = white(), hiss = (h1.run(w2, 3200 + 900 * wob.run(white(), 3) * 20) - h2.run(w2, 700)) * 2.2 + rm.run(white(), 110) * 9;
    out(i, e * g * 0.62 + ro * 0.8 + hiss * slide(t) * 0.8, p);
  }
}
// ---- tension avant le freinage (bourdon) -------------------------------------------------------
{
  const gain = key([[7.6, 0], [10.6, 0.035], [11.9, 0.11], [12.0, 0.03], [12.3, 0]]);
  const lp = new LP();
  for (let i = Math.round(7.6 * SR); i < Math.round(12.3 * SR); i++) {
    const t = i / SR, g = gain(t);
    let s = 0; for (const f of [55, 55.4, 82.4, 110.3, 164.6]) s += Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * 2 * f * t + 1);
    const v = lp.run(s, 300) * g * (1 + 0.25 * Math.sin(TAU * 0.9 * t));
    L[i] += v; R[i] += v;
  }
}
// ---- le choc -------------------------------------------------------------------------------------
{
  const lp = new LP(), lp2 = new LP();
  event(TI, 1.2, (dt) => Math.sin(TAU * (34 * dt + 70 / 18 * (1 - Math.exp(-dt * 18)))) * 0.95 * Math.exp(-dt * 6.5), 0.25);
  event(TI, 0.5, (dt) => lp.run(white(), 4500) * 0.75 * Math.exp(-dt * 20), 0.3);
  event(TI + 0.05, 0.6, (dt) => lp2.run(white(), 1800) * 0.5 * Math.exp(-dt * 10) * (0.6 + 0.4 * Math.sin(dt * 190)), 0.2);
  const partials = [[212, 7], [347, 9], [533, 6], [801, 11], [1190, 8], [1630, 13], [2440, 10], [3120, 16]];
  event(TI, 1.0, (dt) => { let s = 0; for (const [f, d] of partials) s += Math.sin(TAU * f * dt) * Math.exp(-d * dt); return s * 0.085; }, 0.3);
  for (let k = 0; k < 34; k++) { const t0 = TI + 0.02 + rnd() * rnd() * 0.9, f = 3200 + rnd() * 5200, d = 50 + rnd() * 90, a = 0.03 + 0.06 * rnd(); event(t0, 0.12, (dt) => Math.sin(TAU * f * dt) * a * Math.exp(-d * dt), rnd() * 1.2 - 0.3); }
  // la neige qui tombe du pin (ralentie)
  const g = key([[15.65, 0], [16.1, 0.16], [18.3, 0.11], [20.0, 0.05], [21.2, 0]]);
  const a = new LP(), b = new LP(), c = new LP();
  for (let i = Math.round(15.65 * SR); i < Math.round(21.2 * SR); i++) { const t = i / SR, w = white(), fc = t < 18.3 ? 500 : 1100; const v = (a.run(w, fc) - b.run(w, 90)) * g(t) * 3.2 * (0.7 + 0.3 * c.run(white(), 5) * 12); L[i] += v * 0.8; R[i] += v; }
}
// ---- ralenti : sifflement d'oreille, infra, le sapin qui tournoie, puis se plante -----------------
{
  const ring = key([[15.62, 0], [15.8, 0.03], [17.6, 0.016], [19.0, 0]]), sub = key([[15.7, 0], [16.0, 0.11], [18.0, 0.07], [18.7, 0]]);
  const w1 = new LP(), w2 = new LP(), pan = key([[15.6, -0.35], [18.0, 0.45]]);
  for (let i = Math.round(15.6 * SR); i < Math.round(19 * SR); i++) {
    const t = i / SR;
    const v = (Math.sin(TAU * 3150 * t) + Math.sin(TAU * 3163 * t)) * ring(t) + Math.sin(TAU * 41 * t) * sub(t);
    L[i] += v; R[i] += v;
    if (t < 18.0) { const u = (t - 15.6) / 2.4, phi = 2.5 * Math.PI * u, w = white(); const a = 0.11 * Math.pow(0.5 + 0.5 * Math.sin(2 * phi - 1), 2) * smooth(0, 0.1, u); out(i, (w1.run(w, 700) - w2.run(w, 180)) * a * 3, pan(t)); }
  }
  const lp = new LP();
  event(18.0, 0.8, (dt) => Math.sin(TAU * 52 * dt) * 0.5 * Math.exp(-dt * 8) + lp.run(white(), 1000) * 0.4 * Math.exp(-dt * 9), 0.4);
}
// ---- après : vapeur, métal qui refroidit ------------------------------------------------------------
{
  const g = key([[15.8, 0], [16.3, 0.012], [18.59, 0.02], [18.6, 0.085], [22.59, 0.055], [22.6, 0.007], [25.39, 0.007], [25.4, 0.026], [28.5, 0.02], [29.9, 0]]);
  const hp = new LP(), fl = new LP();
  for (let i = Math.round(15.8 * SR); i < N; i++) { const t = i / SR, w = white(); const v = (w - hp.run(w, 3800)) * g(t) * (0.75 + 0.25 * clamp(fl.run(white(), 7) * 14, -1, 1)); L[i] += v; R[i] += v * 0.7; }
  const amp = key([[18.6, 0.09], [22.59, 0.09], [22.6, 0], [25.4, 0], [25.41, 0.035], [29, 0.02]]);
  for (let t = 18.9; t < 29; t += 0.25 + rnd() * 0.9) { const f = 3800 + rnd() * 2500, a = amp(t) * (0.5 + rnd()); if (a > 0) event(t, 0.05, (dt) => Math.sin(TAU * f * dt) * a * Math.exp(-dt * 260), 0.1); }
}
// ---- les warnings : tic… tac… -------------------------------------------------------------------------
{
  const amp = key([[19.6, 0.30], [22.59, 0.30], [22.6, 0.09], [25.39, 0.09], [25.4, 0.2], [28.4, 0.2], [29.9, 0.08]]);
  for (let n = 0; T_HAZ + 0.8 * n < 29.95; n++) for (const [off, f, k] of [[0, 2150, 1], [0.4, 1480, 0.8]]) {
    const t0 = T_HAZ + 0.8 * n + off, a = amp(t0) * k; if (t0 > 29.95) continue;
    event(t0, 0.06, (dt) => (Math.sin(TAU * f * dt) + 0.5 * Math.sin(TAU * f * 2.7 * dt) + 0.4 * white()) * a * Math.exp(-dt * 170), 0.05);
  }
}
// ---- la portière, les pas, le cerf ----------------------------------------------------------------------
{
  const crunch = (t0, a, pan, fc = 1400) => { const x = new LP(), y = new LP(); event(t0, 0.16, (dt) => { const w = white(); return (x.run(w, fc * 2) - y.run(w, fc * 0.4)) * a * 3 * Math.exp(-dt * 22) * (0.5 + 0.5 * Math.abs(Math.sin(dt * 240))); }, pan); };
  const lp = new LP();
  event(20.5, 0.05, (dt) => (Math.sin(TAU * 760 * dt) + lp.run(white(), 2500)) * 0.16 * Math.exp(-dt * 120), 0.1);
  event(20.56, 0.5, (dt) => Math.sin(TAU * (410 * dt + 60 * dt * dt) + 2.5 * Math.sin(TAU * 31 * dt)) * 0.022 * Math.sin(Math.PI * dt / 0.5), 0.1);
  crunch(21.75, 0.12, 0.2); crunch(22.2, 0.10, 0.25);
  // souffle du cerf
  const sn = new LP(), sn2 = new LP();
  event(11.05, 0.35, (dt) => sn.run(white(), 800) * 0.16 * Math.sin(Math.PI * dt / 0.35) ** 2, 0.1);
  event(23.25, 0.4, (dt) => sn2.run(white(), 750) * 0.34 * Math.sin(Math.PI * dt / 0.4) ** 2, -0.1);
  for (const t of [24.35, 24.7, 25.0, 25.28]) crunch(t, 0.11, -0.2, 1100);
  for (let t = 25.6, k = 0; t < 28.2; t += 0.34, k++) crunch(t, 0.035 * (1 - k * 0.09), -0.6, 1000);
}
// ---- quelques notes : une nappe, et la « guirlande » qui tinte avec les warnings ---------------------------
{
  const g = key([[22.6, 0], [25.4, 0.035], [27.5, 0.085], [28.6, 0.085], [29.95, 0]]);
  const notes = [174.61, 261.63, 392.0, 440.0, 659.25];
  const lp = new LP(), lp2 = new LP();
  for (let i = Math.round(22.6 * SR); i < N; i++) {
    const t = i / SR; let a = 0, b = 0;
    notes.forEach((f, k) => { const w = 1 / (1 + k * 0.35); a += w * (Math.sin(TAU * f * 0.998 * t + k) + 0.25 * Math.sin(TAU * 2 * f * t)); b += w * (Math.sin(TAU * f * 1.003 * t + k * 2) + 0.25 * Math.sin(TAU * 2.002 * f * t)); });
    const trem = 1 + 0.12 * Math.sin(TAU * 0.21 * t);
    L[i] += lp.run(a, 1500) * g(t) * trem; R[i] += lp2.run(b, 1500) * g(t) * trem;
  }
  const bell = (t0, f, a, pan) => event(t0, 3.6, (dt) => (Math.sin(TAU * f * dt) + 0.42 * Math.sin(TAU * 2.76 * f * dt) * Math.exp(-5 * dt) + 0.2 * Math.sin(TAU * 5.4 * f * dt) * Math.exp(-11 * dt)) * a * Math.exp(-2.0 * dt) * Math.min(1, dt * 400), pan);
  bell(26.0, 1046.5, 0.15, 0.35); bell(26.8, 880.0, 0.14, 0.2); bell(27.6, 783.99, 0.14, 0.4); bell(28.4, 698.46, 0.13, 0.25);
  bell(29.2, 523.25, 0.10, 0.3); bell(29.2, 698.46, 0.06, 0.3);
}
// ---- mixage final ---------------------------------------------------------------------------------------------
let peak = 0;
for (let i = 0; i < N; i++) { const t = i / SR, f = Math.min(1, (DUR - t) / 0.05); L[i] = Math.tanh(L[i] * 1.5) * f; R[i] = Math.tanh(R[i] * 1.5) * f; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const k = 0.9 / peak, buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(L[i] * k * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(R[i] * k * 32767), 46 + i * 4); }
fs.writeFileSync(process.argv[2] || 'audio.wav', buf);
console.log('audio écrit, crête', peak.toFixed(3));
