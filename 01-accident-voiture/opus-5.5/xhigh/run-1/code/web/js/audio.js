// Bande-son entièrement synthétisée (Web Audio, rendu hors-ligne, déterministe).
// Vent, moteur, pneus, la musique de l'aurore (qui devient la radio de la voiture),
// le ralenti, l'impact, le silence, puis le tic-tac des feux de détresse.
import { T, filmTime, crash } from './timeline.js';
import { rng } from './util.js';

const SR = 48000, DUR = 30;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function noise(ctx, seconds, color, seed) {
  const R = rng(seed), n = Math.floor(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = R() * 2 - 1;
      if (color === 'white') d[i] = w;
      else if (color === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
  }
  return buf;
}
function auto(param, pts) {
  param.cancelScheduledValues(0);
  param.setValueAtTime(pts[0][1], Math.max(0, pts[0][0]));
  for (let i = 1; i < pts.length; i++) param.linearRampToValueAtTime(pts[i][1], Math.max(0, pts[i][0]));
}
function src(ctx, buf, t0, dest, opt = {}) {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = !!opt.loop;
  if (opt.rate) auto(s.playbackRate, opt.rate);
  s.connect(dest); s.start(Math.max(0, t0), opt.offset || 0, opt.dur);
  return s;
}
function G(ctx, v, dest) { const g = ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
function F(ctx, type, f, q, dest) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (dest) b.connect(dest); return b; }
function impulse(ctx, seconds, decay, seed) {
  const R = rng(seed), n = Math.floor(seconds * ctx.sampleRate);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate; lp = lp * 0.6 + (R() * 2 - 1) * 0.4; d[i] = lp * Math.exp(-t * decay) * (i < 40 ? i / 40 : 1); }
  }
  return b;
}
// petit « coup » percussif : bruit filtré avec enveloppe
function hit(ctx, nbuf, t, dest, { f = 800, q = 1, type = 'bandpass', gain = 0.5, dec = 0.2, att = 0.002, off = 0 } = {}) {
  const g = G(ctx, 0, dest);
  const flt = F(ctx, type, f, q, g);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + att); g.gain.setTargetAtTime(0, t + att, dec / 3);
  src(ctx, nbuf, t, flt, { offset: off, dur: att + dec * 2 + 0.05 });
}
function tone(ctx, t, dest, { f0, f1 = f0, type = 'sine', gain = 0.3, att = 0.005, dec = 0.5, glide = 0.2 }) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + glide);
  const g = G(ctx, 0, dest);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + att); g.gain.setTargetAtTime(0, t + att, dec / 3);
  o.connect(g); o.start(t); o.stop(t + att + dec * 3 + 0.1);
}

// ------------------------------------------------------------- la musique
const BEAT = 0.9;
async function renderMusic(ending = false) {
  const len = ending ? 4 : 16;
  const ctx = new OfflineAudioContext(2, SR * len, SR);
  const master = G(ctx, 1, ctx.destination);
  const rev = ctx.createConvolver(); rev.buffer = impulse(ctx, 3.5, 1.6, 9); rev.connect(G(ctx, 0.55, master));
  const pad = G(ctx, 0.05, master); pad.connect(rev);
  const padF = F(ctx, 'lowpass', 1100, 0.7, pad);
  const cel = G(ctx, 0.11, master); const celS = G(ctx, 0.9, rev); cel.connect(celS);
  const chords = ending
    ? [[0, 4, [38, 45, 50, 54, 57, 62]]]
    : [[0, 3.6, [50, 57, 60, 64, 65]], [3.6, 3.6, [46, 53, 57, 62]], [7.2, 3.6, [45, 53, 60, 65, 69]], [10.8, 4.0, [48, 55, 62, 64]]];
  for (const [t0, d, notes] of chords) for (const m of notes) for (const det of [-7, 6]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m) * Math.pow(2, det / 1200);
    const g = G(ctx, 0, padF);
    const a = ending ? 1.4 : 1.2;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.5, t0 + a); g.gain.setValueAtTime(0.5, t0 + d - 0.2); g.gain.linearRampToValueAtTime(0, t0 + d + 1.2);
    o.connect(g); o.start(t0); o.stop(t0 + d + 1.4);
  }
  const mel = ending
    ? [[0.5, 78, 3], [1.4, 74, 2.5]]
    : [[0, 69, 1], [1, 74, 1], [2, 76, 1], [3, 77, 1.5], [4.5, 76, 0.5], [5, 74, 1], [6, 69, 2], [8, 72, 1], [9, 70, 1], [10, 69, 1], [11, 65, 1.5], [12.5, 67, 0.5], [13, 69, 3], [16, 64, 2]];
  for (const [b, m, len2] of mel) {
    const t = ending ? b : b * BEAT;
    const f = mtof(m);
    [[1, 1, 1.6], [2, 0.35, 0.9], [3, 0.12, 0.5], [4.2, 0.06, 0.3]].forEach(([h, a, dec]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * h;
      const g = G(ctx, 0, cel);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.004); g.gain.setTargetAtTime(0, t + 0.004, dec * (0.6 + 0.25 * len2));
      o.connect(g); o.start(t); o.stop(t + 6);
    });
  }
  return ctx.startRendering();
}

// ----------------------------------------------------------- la bande-son
export async function renderSoundtrack() {
  const music = await renderMusic(false);
  const ending = await renderMusic(true);
  const ctx = new OfflineAudioContext(2, SR * DUR, SR);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.25;
  const master = G(ctx, 0.9, null); master.connect(comp); comp.connect(ctx.destination);
  auto(master.gain, [[0, 0], [1.2, 0.9], [T.fadeOut, 0.9], [DUR - 0.05, 0]]);
  const rev = ctx.createConvolver(); rev.buffer = impulse(ctx, 3.0, 1.9, 3); rev.connect(G(ctx, 0.35, master));

  const white = noise(ctx, 6, 'white', 1), pink = noise(ctx, 8, 'pink', 2), brown = noise(ctx, 8, 'brown', 3);
  const tImp = filmTime(0.90);
  const sIn = T.shot4, sOut = T.shot5;

  // --- vent (dehors) + grondement
  {
    const g = G(ctx, 0, master);
    const bp = F(ctx, 'bandpass', 500, 0.6, g);
    src(ctx, pink, 0, bp, { loop: true });
    const R = rng(11); const pts = [];
    for (let t = 0; t <= DUR; t += 0.7) pts.push([t, 350 + R() * 500]);
    auto(bp.frequency, pts);
    auto(g.gain, [[0, 0.22], [T.shot2 - 0.01, 0.22], [T.shot2, 0.12], [T.shot3, 0.16], [sIn - 0.01, 0.18], [sIn, 0.0], [sOut - 0.01, 0.0], [sOut, 0.10], [tImp - 0.2, 0.05], [tImp, 0], [tImp + 1.2, 0], [tImp + 4, 0.20], [DUR, 0.24]]);
    const g2 = G(ctx, 0, master); const lp = F(ctx, 'lowpass', 160, 0.7, g2);
    src(ctx, brown, 0, lp, { loop: true, offset: 1 });
    auto(g2.gain, [[0, 0.20], [sIn, 0.2], [sIn, 0.32], [sOut - 0.01, 0.32], [sOut, 0.25], [tImp - 0.2, 0.3], [tImp, 0], [tImp + 1.5, 0], [tImp + 4, 0.16], [DUR, 0.16]]);
  }

  // --- moteur (4 cylindres) : dents de scie filtrées
  {
    const g = G(ctx, 0, master);
    const lp = F(ctx, 'lowpass', 500, 2.5, g);
    const f0 = 49;
    const fpts = [[0, f0], [8.2, f0 * 1.05], [8.9, f0 * 0.95], [T.shot3, f0], [T.jerk, f0], [T.jerk + 0.3, f0 * 0.82], [T.simStart, f0 * 0.9], [T.simStart + 0.4, f0 * 1.2 * 0.45], [tImp, f0 * 1.25 * 0.45]];
    for (const [mul, type, a] of [[1, 'sawtooth', 0.5], [1.007, 'sawtooth', 0.4], [0.5, 'triangle', 0.8], [2, 'square', 0.08]]) {
      const o = ctx.createOscillator(); o.type = type; const og = G(ctx, a, lp); o.connect(og);
      auto(o.frequency, fpts.map(([t, f]) => [t, f * mul]));
      o.start(0); o.stop(tImp + 0.01);
    }
    auto(lp.frequency, [[0, 180], [4.5, 260], [T.shot2, 900], [T.shot3, 600], [sIn, 260], [sOut, 220], [T.simStart + 0.3, 120]]);
    auto(g.gain, [[0, 0.0], [1, 0.02], [T.shot2 - 0.01, 0.06], [T.shot2, 0.16], [8.5, 0.24], [T.shot3 - 0.01, 0.14], [T.shot3, 0.12], [sIn - 0.01, 0.09], [sIn, 0.16], [T.jerk, 0.16], [sOut, 0.12], [tImp - 0.15, 0.10], [tImp - 0.1, 0]]);
  }
  // --- pneus / route
  {
    const g = G(ctx, 0, master); const bp = F(ctx, 'bandpass', 900, 0.5, g);
    src(ctx, pink, 0, bp, { loop: true, offset: 3 });
    auto(bp.frequency, [[0, 900], [sIn, 900], [sIn, 380], [sOut, 380], [sOut, 700]]);
    auto(g.gain, [[0, 0], [T.shot2 - 0.01, 0.01], [T.shot2, 0.10], [8.6, 0.14], [T.shot3, 0.06], [sIn, 0.07], [T.jolt, 0.07], [T.jerk, 0.12], [T.simStart, 0.14], [T.simStart + 0.1, 0]]);
  }

  // --- la musique de l'aurore, qui devient la radio, puis s'étire au ralenti
  {
    const mStart = 9.6;
    const g = G(ctx, 0, master);
    const hp = F(ctx, 'highpass', 20, 0.7, null), lp = F(ctx, 'lowpass', 18000, 0.7, null);
    const s = ctx.createBufferSource(); s.buffer = music;
    auto(s.playbackRate, [[mStart, 1], [T.simStart, 1], [T.simStart + 0.5, 0.5], [tImp, 0.47]]);
    s.connect(hp); hp.connect(lp); lp.connect(g);
    const send = G(ctx, 0, rev); lp.connect(send);
    s.start(mStart); s.stop(tImp - 0.12);
    auto(hp.frequency, [[0, 20], [sIn - 0.01, 20], [sIn, 320], [sOut - 0.01, 320], [sOut, 20]]);
    auto(lp.frequency, [[0, 18000], [sIn - 0.01, 18000], [sIn, 3200], [sOut - 0.01, 3200], [sOut, 1400], [T.simStart + 0.5, 700]]);
    auto(g.gain, [[mStart, 0], [mStart + 1.5, 0.75], [sIn - 0.01, 0.8], [sIn, 0.55], [T.jolt, 0.55], [sOut - 0.01, 0.5], [sOut, 0.55], [tImp - 0.3, 0.6], [tImp - 0.15, 0]]);
    auto(send.gain, [[0, 0.3], [sOut, 0.3], [sOut + 0.3, 1.0]]);
  }

  // --- secousse : les roues mordent la neige
  hit(ctx, brown, T.jolt, master, { type: 'lowpass', f: 400, gain: 0.7, dec: 0.25 });
  tone(ctx, T.jolt, master, { f0: 80, f1: 45, gain: 0.45, dec: 0.3 });
  for (let i = 0; i < 6; i++) hit(ctx, white, T.jolt + 0.05 + i * 0.045, master, { f: 1800 + i * 200, q: 4, gain: 0.05, dec: 0.03, off: i * 0.1 });
  // --- coup de volant, glissade
  {
    const g = G(ctx, 0, master); const bp = F(ctx, 'bandpass', 1500, 1.5, g);
    const am = G(ctx, 1, bp); src(ctx, white, T.jerk, am, { offset: 2, dur: 1.0 });
    auto(bp.frequency, [[T.jerk, 1600], [T.simStart, 700]]);
    auto(g.gain, [[T.jerk, 0], [T.jerk + 0.12, 0.30], [T.shot5, 0.26], [T.simStart, 0.18], [T.simStart + 0.15, 0]]);
    hit(ctx, brown, T.simStart + 0.02, master, { type: 'lowpass', f: 600, gain: 0.6, dec: 0.3 });
  }
  // --- ralenti : battements de cœur, souffle grave
  {
    tone(ctx, T.simStart + 0.25, master, { f0: 34, f1: 30, gain: 0.0, dec: 0.1 });
    const o = ctx.createOscillator(); o.frequency.value = 36; const g = G(ctx, 0, master); o.connect(g);
    auto(g.gain, [[T.simStart, 0], [T.simStart + 1.5, 0.22], [tImp - 0.3, 0.32], [tImp - 0.12, 0]]);
    o.start(T.simStart); o.stop(tImp);
    for (const tb of [T.simStart + 0.9, T.simStart + 2.25]) {
      tone(ctx, tb, master, { f0: 62, f1: 40, gain: 0.55, dec: 0.25, glide: 0.12 });
      tone(ctx, tb + 0.26, master, { f0: 55, f1: 36, gain: 0.38, dec: 0.3, glide: 0.12 });
    }
    const w = G(ctx, 0, master); const lp = F(ctx, 'lowpass', 260, 0.8, w);
    src(ctx, pink, T.simStart, lp, { offset: 0.5, dur: tImp - T.simStart });
    auto(w.gain, [[T.simStart, 0], [T.simStart + 0.8, 0.35], [tImp - 0.4, 0.45], [tImp - 0.15, 0]]);
  }
  // --- l'impact et les tonneaux
  const R = rng(123);
  const crashHit = (t, k, glass) => {
    tone(ctx, t, master, { f0: 70, f1: 26, gain: 0.9 * k, dec: 0.9 * k + 0.2, glide: 0.5 });
    hit(ctx, white, t, master, { f: 450, q: 0.8, gain: 0.7 * k, dec: 0.35 });
    hit(ctx, white, t + 0.01, master, { f: 1200, q: 1.2, gain: 0.45 * k, dec: 0.25, off: 1 });
    hit(ctx, brown, t, master, { type: 'lowpass', f: 900, gain: 0.9 * k, dec: 0.8 });
    const send = G(ctx, 0.5 * k, rev);
    for (const f of [178, 287, 431, 612, 893, 1210, 1655]) tone(ctx, t + R() * 0.02, send, { f0: f * (0.97 + R() * 0.06), f1: f * 0.96, gain: 0.07 * k, dec: 0.3 + R() * 0.9, glide: 0.8 });
    if (glass) {
      for (let i = 0; i < 160; i++) {
        const tt = t + 0.01 + Math.pow(R(), 2.2) * 0.9;
        const f = 2400 + R() * 6500;
        tone(ctx, tt, R() < 0.5 ? master : send, { f0: f, f1: f * (0.98 + R() * 0.04), gain: 0.05 + R() * 0.07, dec: 0.02 + R() * 0.08, att: 0.001 });
      }
      hit(ctx, white, t, master, { type: 'highpass', f: 4000, q: 0.7, gain: 0.25, dec: 0.5 });
    }
  };
  crashHit(tImp, 1.0, true);
  for (const e of crash.events) {
    if (e.v < 2 || e.t < 1.0) continue;
    crashHit(filmTime(e.t), Math.min(0.8, e.v / 10), false);
  }
  {
    // neige qui racle pendant les tonneaux
    const g = G(ctx, 0, master); const bp = F(ctx, 'bandpass', 700, 0.6, g);
    src(ctx, brown, tImp, bp, { offset: 2, dur: 3 });
    auto(g.gain, [[tImp, 0], [tImp + 0.05, 0.5], [filmTime(2.0), 0.35], [filmTime(2.9), 0.1], [filmTime(3.4), 0]]);
  }
  // grincements de tôle pendant que la voiture se balance
  for (const [tau, k] of [[3.1, 0.5], [3.7, 0.35], [4.35, 0.22]]) {
    const t = filmTime(tau);
    const g = G(ctx, 0, master); const bp = F(ctx, 'bandpass', 300, 18, g);
    src(ctx, white, t, bp, { offset: 3, dur: 0.7 });
    auto(bp.frequency, [[t, 330], [t + 0.6, 250]]);
    auto(g.gain, [[t, 0], [t + 0.1, 0.9 * k], [t + 0.5, 0.6 * k], [t + 0.65, 0]]);
  }
  // acouphène après le choc
  { const o = ctx.createOscillator(); o.frequency.value = 6150; const g = G(ctx, 0, master); o.connect(g); auto(g.gain, [[tImp, 0], [tImp + 0.08, 0.035], [tImp + 4.5, 0]]); o.start(tImp); o.stop(tImp + 4.6); }
  // vapeur qui siffle, métal qui refroidit
  {
    const g = G(ctx, 0, master); const hp = F(ctx, 'highpass', 2500, 0.7, g);
    src(ctx, pink, filmTime(2.2), hp, { offset: 4, dur: DUR - filmTime(2.2), loop: true });
    auto(g.gain, [[filmTime(2.2), 0], [filmTime(3.0), 0.05], [DUR, 0.035]]);
    for (let t = 24.3; t < DUR - 0.5; t += 0.7 + R() * 1.6) hit(ctx, white, t, master, { type: 'highpass', f: 3500, q: 1, gain: 0.05 + R() * 0.04, dec: 0.015, off: R() * 3 });
  }
  // --- feux de détresse : tic… tac… (le relais, comme un cœur qui repart)
  for (let k = 0, t = T.hazard; t < DUR; k++, t = T.hazard + k * 0.36) {
    const tic = k % 2 === 0;
    hit(ctx, white, t, master, { f: tic ? 2300 : 1750, q: 3, gain: 0.32, dec: 0.012, att: 0.0008, off: (k % 7) * 0.3 });
    tone(ctx, t, master, { f0: tic ? 1150 : 900, gain: 0.05, dec: 0.03, att: 0.001 });
    hit(ctx, white, t, rev, { f: tic ? 2300 : 1750, q: 3, gain: 0.12, dec: 0.012, att: 0.0008 });
  }
  // --- accord final, majeur : il y a quelqu'un
  {
    const g = G(ctx, 0, master); const s = ctx.createBufferSource(); s.buffer = ending; s.connect(g); s.start(27.3);
    const send = G(ctx, 0.4, rev); g.connect(send);
    auto(g.gain, [[27.3, 0], [28.3, 0.7], [DUR, 0.7]]);
  }
  return limit(await ctx.startRendering());
}

// limiteur à anticipation (crête max -1 dBFS) appliqué au mixage final
function limit(buf, ceil = 0.89, look = 0.004, rel = 0.12) {
  const n = buf.length, sr = buf.sampleRate, L = Math.round(look * sr);
  const ch = []; for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c));
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; for (const d of ch) m = Math.max(m, Math.abs(d[i])); need[i] = m > ceil ? ceil / m : 1; }
  // minimum glissant sur la fenêtre d'anticipation, puis relâchement exponentiel
  const mn = new Float32Array(n), g = new Float32Array(n); const k = Math.exp(-1 / (rel * sr));
  for (let i = 0; i < n; i++) { let m = 1; for (let j = i; j < Math.min(n, i + L); j++) if (need[j] < m) m = need[j]; mn[i] = m; }
  let cur = 1, acc = 0;
  for (let i = 0; i < n; i++) {
    acc += mn[i] - (i >= L ? mn[i - L] : 1);
    const a = (acc + L) / L;          // moyenne glissante (attaque douce, toujours sous la crête)
    cur = a < cur ? a : a + (cur - a) * k;
    g[i] = cur;
  }
  for (const d of ch) for (let i = 0; i < n; i++) d[i] *= g[i];
  return buf;
}

export function wavBytes(buf) {
  const n = buf.length, ch = buf.numberOfChannels;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Uint8Array(out.buffer);
}

// lecture en temps réel : renvoie une horloge (secondes depuis le début)
export async function playAudio() {
  const buf = await renderSoundtrack();
  const ac = new AudioContext({ sampleRate: SR });
  const s = ac.createBufferSource(); s.buffer = buf; s.connect(ac.destination);
  const t0 = ac.currentTime + 0.1; s.start(t0);
  return () => Math.max(0, ac.currentTime - t0);
}
