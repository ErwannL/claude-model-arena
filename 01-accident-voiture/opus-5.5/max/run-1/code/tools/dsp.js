// Small DSP toolkit for the procedural soundtrack (mono Float32Array buffers, 48 kHz).
export const SR = 48000;

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const db = (d) => Math.pow(10, d / 20);

// RBJ biquad, transposed direct form II. set() can be called at control rate.
export class Biquad {
  constructor(type = 'lp', f = 1000, q = 0.707, g = 0) { this.z1 = 0; this.z2 = 0; this.set(type, f, q, g); }
  set(type, f, q = 0.707, gainDb = 0) {
    f = clamp(f, 5, SR * 0.45);
    const w = 2 * Math.PI * f / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
    const A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'hp': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break; // 0 dB peak
      case 'peak': b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; break;
      case 'ls': { const s = 2 * Math.sqrt(A) * al;
        b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s);
        a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break; }
      case 'hs': { const s = 2 * Math.sqrt(A) * al;
        b0 = A * ((A + 1) + (A - 1) * cs + s); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s);
        a0 = (A + 1) - (A - 1) * cs + s; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s; break; }
      default: throw new Error('biquad type ' + type);
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// one-pole smoother / lowpass
export class OnePole {
  constructor(f = 10, y = 0) { this.y = y; this.setF(f); }
  setF(f) { this.k = 1 - Math.exp(-2 * Math.PI * f / SR); return this; }
  run(x) { this.y += this.k * (x - this.y); return this.y; }
}

// pink noise (Paul Kellet, refined)
export function pinkGen(R) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = R() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
    const y = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    return y * 0.11;
  };
}
// brown-ish noise (leaky integrated white)
export function brownGen(R) { let y = 0; return () => { y = 0.995 * y + (R() * 2 - 1) * 0.1; return y * 0.7; }; }

// smooth random curve: value noise in time (for gusts, wander)
export function wander(R, rate) {
  const pts = []; for (let i = 0; i < 4096; i++) pts.push(R() * 2 - 1);
  return (t) => {
    const x = t * rate, i = Math.floor(x), u = x - i, s = u * u * (3 - 2 * u);
    const a = pts[((i % 4096) + 4096) % 4096], b = pts[(((i + 1) % 4096) + 4096) % 4096];
    return a + (b - a) * s;
  };
}

// 4-point cubic read from a buffer at fractional index
export function readCubic(buf, x) {
  const i = Math.floor(x), u = x - i;
  const n = buf.length;
  const g = (k) => (k < 0 || k >= n) ? 0 : buf[k];
  const y0 = g(i - 1), y1 = g(i), y2 = g(i + 1), y3 = g(i + 2);
  const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * u + c2) * u + c1) * u + y1;
}

// modal resonator bank excited by an input: y = sum of decaying sinusoids
export class Mode {
  constructor(f, t60, gain = 1) {
    const r = Math.pow(10, -3 / (t60 * SR));
    this.c1 = 2 * r * Math.cos(2 * Math.PI * Math.min(f, SR * 0.45) / SR); this.c2 = -r * r;
    this.g = gain * Math.sin(2 * Math.PI * Math.min(f, SR * 0.45) / SR); this.y1 = 0; this.y2 = 0;
  }
  run(x) { const y = this.c1 * this.y1 + this.c2 * this.y2 + x * this.g; this.y2 = this.y1; this.y1 = y; return y; }
}

// Stereo FDN reverb (8 lines, Householder feedback, damped)
export class Reverb {
  constructor(rt60 = 2.5, damp = 5000, pre = 0.02, size = 1) {
    const L = [1123, 1291, 1453, 1601, 1777, 1949, 2113, 2297].map((l) => Math.round(l * size));
    this.lines = L.map((l) => ({ buf: new Float32Array(l), i: 0, l, g: Math.pow(10, -3 * l / (SR * rt60)), lp: new OnePole(damp) }));
    this.pre = new Float32Array(Math.max(1, Math.round(pre * SR))); this.pi = 0;
  }
  run(x) { // returns [l, r]
    const p = this.pre[this.pi]; this.pre[this.pi] = x; this.pi = (this.pi + 1) % this.pre.length;
    const o = this.lines.map((d) => d.buf[d.i]);
    let s = 0; for (const v of o) s += v; s *= 2 / o.length;
    let l = 0, r = 0;
    this.lines.forEach((d, k) => {
      const fb = d.lp.run((o[k] - s) * d.g);
      d.buf[d.i] = fb + p * 0.35; d.i = (d.i + 1) % d.l;
      if (k & 1) r += o[k]; else l += o[k];
    });
    return [l * 0.5, r * 0.5];
  }
}

// add src into dst starting at sample offset (with gain)
export function mixInto(dst, src, at, gain = 1) {
  const o = Math.round(at);
  for (let i = 0; i < src.length; i++) { const j = o + i; if (j >= 0 && j < dst.length) dst[j] += src[i] * gain; }
}

// 16-bit PCM stereo WAV
export function wavBytes(L, R) {
  const n = L.length, data = Buffer.alloc(44 + n * 4);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 4, 4); data.write('WAVE', 8);
  data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
  data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 4, 40);
  const rnd = rng(4242);
  for (let i = 0; i < n; i++) {
    const d = (rnd() - rnd()) / 32768; // TPDF dither (seeded: the file is reproducible)
    data.writeInt16LE(Math.round(clamp(L[i] + d, -1, 1) * 32767), 44 + i * 4);
    data.writeInt16LE(Math.round(clamp(R[i] + d, -1, 1) * 32767), 46 + i * 4);
  }
  return data;
}
