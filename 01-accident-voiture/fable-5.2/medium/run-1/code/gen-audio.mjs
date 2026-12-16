// Bande-son synthétisée (aucun échantillon) : vent, moteur, glissade, choc, neige, warnings.
import fs from 'node:fs';
const SR = 44100, D = 30, N = SR * D, out = new Float32Array(N);
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const ss = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const T_IMPACT = 17.5, T_HAZARD = 18.6;
let lp1 = 0, lp2 = 0, bp = 0, bpv = 0, lp3 = 0, ph = 0, lpe = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR, n = rnd(), ti = t - T_IMPACT;
  // vent
  lp1 += (n - lp1) * 0.012; lp2 += (lp1 - lp2) * 0.02;
  let v = lp2 * 5.5 * (0.5 + 0.25 * Math.sin(t * 0.7) + 0.15 * Math.sin(t * 1.9 + 1)) * (0.6 + 0.5 * ss(19, 24, t));
  // moteur : distance selon le plan, régime qui tombe au freinage
  const gain = t < 6 ? 0.035 + 0.02 * t / 6 : t < 11 ? 0.2 : t < 14 ? 0.03 + 0.1 * ss(11, 14, t) : t < T_IMPACT ? 0.22 : 0;
  const f = 62 * (1 - 0.45 * ss(14.05, 17.3, t)) * (t >= 11 && t < 14 ? 1.03 : 1);
  ph += f / SR; const p = ph % 1;
  let e = (2 * p - 1) + 0.5 * Math.sin(2 * Math.PI * ph * 0.5) + 0.3 * (2 * ((ph * 2) % 1) - 1);
  lpe += (e - lpe) * 0.09; v += lpe * gain * (0.85 + 0.15 * Math.sin(2 * Math.PI * t * 11));
  // glissade : souffle des pneus bloqués sur la neige
  const sk = ss(14.15, 14.5, t) * ss(T_IMPACT + 0.02, T_IMPACT - 0.1, t);
  bpv += (n - bp) * 0.35 - bpv * 0.25; bp += bpv * 0.35; v += bp * 0.05 * sk * (0.7 + 0.3 * Math.sin(t * 23));
  // choc : coup sourd + tôle
  if (ti >= 0 && ti < 1.2) {
    v += Math.sin(2 * Math.PI * (38 * ti + 30 * (1 - Math.exp(-ti * 9)) / 9)) * Math.exp(-ti * 6) * 0.75;
    v += n * Math.exp(-ti * 22) * 0.55;
    v += (Math.sin(2 * Math.PI * 317 * ti) + Math.sin(2 * Math.PI * 523 * ti) + Math.sin(2 * Math.PI * 811 * ti)) * Math.exp(-ti * 14) * 0.07;
  }
  // la neige du sapin s'effondre
  lp3 += (n - lp3) * 0.06; v += lp3 * 0.9 * ss(0.15, 0.9, ti) * ss(3.2, 1.1, ti);
  // relais des feux de détresse
  if (t > T_HAZARD) {
    const u = ((t - T_HAZARD) * 1.5) % 1, k = u < 0.5 ? u : u - 0.5, fr = u < 0.5 ? 2100 : 1500;
    if (k < 0.012 / 1.5) v += Math.sin(2 * Math.PI * fr * k / 1.5) * Math.exp(-k / 1.5 * 500) * 0.11 * (t < 21 ? 0.5 : 1);
  }
  out[i] = v * ss(0, 1.5, t) * ss(29.8, 27.8, t);
}
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { const s = Math.round(Math.tanh(out[i] * 1.4) * 30000); buf.writeInt16LE(s, 44 + i * 4); buf.writeInt16LE(s, 46 + i * 4); }
fs.writeFileSync(new URL('./audio.wav', import.meta.url), buf);
console.log('audio.wav');
