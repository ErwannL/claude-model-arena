// Bande-son entièrement synthétisée (vent, moteur, dérapage, choc, warnings, nappe) -> audio.wav
import fs from 'node:fs';
const SR = 48000, DUR = 30, N = SR * DUR, L = new Float32Array(N), R = new Float32Array(N);
let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296 * 2 - 1; };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const win = (t, a, b, f = .15) => ss(a - f, a + f, t) * (1 - ss(b - f, b + f, t));
const IMPACT = 16.5 + .3 / .42;
// filtres à un pôle
const lp = c => { let y = 0; return x => (y += c * (x - y)); };
const wl = lp(.02), wr = lp(.02), wl2 = lp(.004), wr2 = lp(.004), en = lp(.03), sk1 = lp(.35), sk2 = lp(.08), cr = lp(.25), sn = lp(.06), tr = lp(.012);
let ph = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR; let l = 0, r = 0;
  // vent
  const g = .16 + .07 * Math.sin(t * .7) + .05 * Math.sin(t * .23 + 1);
  l += (wl(rnd()) - wl2(0) * 0) * g * 2.2; r += wr(rnd()) * g * 2.2;
  // moteur
  let ev = .05 * win(t, 0, 5.5) * (.5 + .5 * t / 5.5) + .42 * win(t, 5.5, 10.6, .05) + win(t, 10.6, 13.6, .05) * (.03 + .3 * Math.pow((t - 10.6) / 3, 2.5)) + .3 * win(t, 13.6, 16.5, .05) * (1 - .5 * (t - 13.6) / 2.9) + (t >= 16.5 && t < IMPACT ? .3 : 0);
  let f = 62 + 3 * Math.sin(t * 2.1); if (t > 13.6 && t < IMPACT) f = 62 - 26 * ss(13.6, IMPACT, t);
  ph += f / SR; let e = 0; for (let h = 1; h <= 8; h++) e += Math.sin(6.2832 * ph * h + h) / h * (h % 2 ? 1 : .6);
  e = en(e + rnd() * .5) * ev; const roll = tr(rnd()) * ev * 5; l += e + roll; r += e * .9 + roll;
  // dérapage dans la neige
  const sv = win(t, 14.3, IMPACT, .25) * .5; const s = (sk1(rnd()) - sk2(rnd())) * sv; l += s * .8; r += s;
  // choc
  if (t >= IMPACT) { const u = t - IMPACT; const boom = Math.sin(6.2832 * (38 * u + 30 * (1 - Math.exp(-u * 9)) / 9)) * Math.exp(-u * 3.2) * 1.1; const c = cr(rnd()) * Math.exp(-u * 9) * 1.6 + rnd() * Math.exp(-u * 40) * .5; l += boom + c; r += boom + c * .9; }
  // la neige tombe de l'arbre
  const sw = sn(rnd()) * win(t, IMPACT + .5, 19.4, .5) * 1.6; l += sw; r += sw;
  // warnings
  for (const [a, b, o] of [[19.6, 24, 4 - 19.6], [24, 30, 14 - 24]]) if (t >= a && t < b) { const tau = t + o, u = ((tau - 1.5) % .42 + .42) % .42; const tick = Math.sin(6.2832 * (Math.floor((tau - 1.5) / .42) % 2 ? 1500 : 2100) * u) * Math.exp(-u * 260) * (a > 20 ? .1 : .22); l += tick * .7; r += tick; }
  // nappe
  const pe = ss(18.5, 23, t) * .09; let p = 0; for (const [fq, d] of [[110, 0], [164.8, .3], [220, .7], [261.6, 1.1], [329.6, .2], [392, 1.7]]) p += Math.sin(6.2832 * fq * t + d + .4 * Math.sin(t * .5 + d)) * (.6 + .4 * Math.sin(t * .31 + d * 3));
  l += p * pe; r += Math.sin(t * .2) * .2 * p * pe + p * pe;
  const fade = ss(0, 1, t) * (1 - ss(28.2, 29.8, t)); L[i] = l * fade; R[i] = r * fade;
}
const buf = Buffer.alloc(44 + N * 4); buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * .9) * 30000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * .9) * 30000), 46 + i * 4); }
fs.writeFileSync(new URL('./audio.wav', import.meta.url), buf); console.log('audio.wav');
