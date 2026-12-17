// BOLIDE: the soundtrack, synthesized from the same simulation and timeline as the picture.
//   node tools/audio.js [out.wav]
// Diegetic sounds are built in story time (so the slow motion slows and lowers them, like a tape),
// placed at the car / hubcap and heard from each shot's camera (distance, air, Doppler, panning).
// Music and subjective sounds (the ring in the ears, the hazard relay) live in film time.
import fs from 'node:fs';
import * as THREE from 'three';
import { simulate, Track } from '../src/car/sim.js';
import { SHOTS, storyTime, filmTime, timeRate, EVENTS, HAZARD_HZ, DURATION } from '../src/timeline.js';
import { brightness } from '../src/fx/meteor.js';
import { CAR } from '../src/car/model.js';
import { createHubcap } from '../src/fx/debris.js';
import { ROAD, ROAD_HALF } from '../src/world/layout.js';
import { SR, rng, clamp, smooth, lerp, db, Biquad, OnePole, pinkGen, brownGen, wander, readCubic, Mode, Reverb, mixInto, wavBytes } from './dsp.js';

const OUT = process.argv[2] || 'build/audio.wav';
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ------------------------------------------------------------------ world ----
const sim = simulate();
const track = new Track(sim);
const S_END = storyTime(DURATION) + 0.4;
const NS = Math.ceil(S_END * SR);       // story-time buffers
const NF = Math.round(DURATION * SR);   // film-time buffers
const CTRL = 48;                        // control period (1 ms)
const NC = Math.ceil(NS / CTRL) + 2;

// control-rate car state (story time)
const C = { v: new Float32Array(NC), wR: new Float32Array(NC), road: new Float32Array(NC), x: new Float32Array(NC), y: new Float32Array(NC), z: new Float32Array(NC), wAir: new Float32Array(NC) };
for (let k = 0; k < NC; k++) {
  const s = k * CTRL / SR;
  const st = track.sample(s), a = track.sample(s - 0.004), b = track.sample(s + 0.004);
  C.x[k] = st.p[0]; C.y[k] = st.p[1]; C.z[k] = st.p[2];
  const v = track.velocity(s); C.v[k] = Math.hypot(v[0], v[1], v[2]);
  C.wR[k] = Math.abs(((b.spin[2] - a.spin[2]) + (b.spin[3] - a.spin[3])) / 0.016);
  C.wAir[k] = Math.abs((b.spin[1] - a.spin[1]) / 0.008); // a wheel left spinning in the air
  const c = ROAD.closest(st.p[0], st.p[2], 40);
  C.road[k] = c && Math.abs(c.d) < ROAD_HALF + 0.4 && st.p[1] < 1.6 ? 1 : 0;
}
const ctl = (arr, s) => { const x = clamp(s * SR / CTRL, 0, NC - 1.001), i = Math.floor(x), u = x - i; return arr[i] * (1 - u) + arr[i + 1] * u; };

const impacts = sim.events.filter((e) => e.type === 'impact');
const dusts = sim.events.filter((e) => e.type === 'dust' || e.type === 'scrape');
const ROOF = EVENTS.headlightBreak;     // first roof impact (story)
const REST = 19.3;                       // the car is still (story)
const STALL = ROOF;                      // the engine dies with the roof impact

// hubcap: the same plan as the picture (src/main.js)
const hubT = 16.93;
const hubSt = track.sample(hubT);
const hubQ = new THREE.Quaternion(...hubSt.q);
const hubP = new THREE.Vector3(CAR.wheelX - CAR.com.x, CAR.rideY - CAR.com.y, CAR.wheelZ + 0.12 - CAR.com.z).applyQuaternion(hubQ).add(new THREE.Vector3(...hubSt.p));
const hubV = track.velocity(hubT);
const HUB = { t0: hubT, p0: [hubP.x, hubP.y, hubP.z], v0: [hubV[0] * 0.55 + 1.5, 2.6, hubV[2] * 0.55 + 1.0], flight: 0.62,
  c: [-17.2, -3.6], rad0: 3.2, rad1: 2.1, arc0: 3.6, arc1: 1.3, roll: 2.6, spin0: 18, wobble: 2.7, restYaw: 0.4 };
const hubcap = createHubcap(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), HUB);
const HT = hubcap.times; // flightEnd, rollEnd, wobEnd

// ---------------------------------------------------------- 1. the engine ----
// A cross-plane V8 (firing order 1-8-4-3-6-5-7-2: banks L R R L R L L R): eight exhaust pulses per
// cycle, uneven between the banks, which gives the burble. Pulses are shaped, filtered by the pipes.
function engine() {
  const R = rng(11);
  const out = new Float32Array(NS);
  const soft = new Float32Array(NS), hard = new Float32Array(NS);
  const env = new Float32Array(NS);
  const bank = [0, 1, 1, 0, 1, 0, 0, 1];
  let ph = 0, lastK = -1;
  const lift = EVENTS.dazzle ?? 13.85;
  for (let n = 0; n < NS; n++) {
    const s = n / SR;
    if (s > STALL + 0.45) break;
    // rpm follows the rear wheels (top gear, 3.08 final drive), never below idle while running
    let rpm = Math.max(720, ctl(C.wR, s) * 3.08 * 60 / (2 * Math.PI));
    rpm = Math.min(rpm, 5200);
    if (s < 1.2) rpm = Math.max(rpm, 1700);
    const stall = smooth(STALL, STALL + 0.4, s);
    rpm *= 1 - 0.75 * stall;
    const thr = s < 13.85 ? 0.42 + 0.05 * Math.sin(s * 0.7) : 0.42 * (1 - smooth(13.85, 13.97, s));
    ph += rpm / 60 * 4 / SR;
    const k = Math.floor(ph);
    if (k !== lastK) {
      lastK = k;
      const b = bank[((k % 8) + 8) % 8];
      const over = thr < 0.08;
      let a = (0.30 + 0.70 * thr / 0.47) * (b ? 0.68 : 1.0) * (1 + (R() - 0.5) * (over ? 0.5 : 0.28));
      if (stall > 0 && R() < stall * 0.6) a *= 0.1; // dying: misfires
      a *= 1 - stall;
      // overrun pops for a second after the lift
      if (over && s > 13.9 && s < 15.2 && rpm > 1500 && R() < 0.035) a *= 3.2;
      const frac = ph - k, pos = n - frac * SR / (rpm / 60 * 4) + (b ? 0.0009 * SR : 0);
      const i = Math.floor(pos), u = pos - i;
      const h = thr / 0.47;
      if (i >= 0 && i + 1 < NS) {
        soft[i] += a * (1 - h) * (1 - u); soft[i + 1] += a * (1 - h) * u;
        hard[i] += a * h * (1 - u); hard[i + 1] += a * h * u;
        env[i] += a;
      }
    }
  }
  // pulse kernels: a pressure push then a rarefaction
  const kern = (w1, w2, neg) => {
    const n1 = Math.round(w1 * SR), n2 = Math.round(w2 * SR), K = new Float32Array(n1 + n2);
    for (let i = 0; i < n1; i++) K[i] = Math.sin(Math.PI * i / n1) ** 2;
    for (let i = 0; i < n2; i++) K[n1 + i] = -neg * Math.sin(Math.PI * i / n2);
    return K;
  };
  const K1 = kern(0.0026, 0.0045, 0.45), K2 = kern(0.0012, 0.003, 0.6);
  const conv = (x, K, y) => { for (let n = 0; n < NS; n++) { const v = x[n]; if (v === 0) continue; for (let j = 0; j < K.length && n + j < NS; j++) y[n + j] += v * K[j]; } };
  conv(soft, K1, out); conv(hard, K2, out);
  // pipes and muffler
  const p1 = new Biquad('peak', 115, 1.4, 7), p2 = new Biquad('peak', 360, 2.2, 4), p3 = new Biquad('peak', 1250, 3, -4);
  const lp = new Biquad('lp', 900, 0.7), hp = new Biquad('hp', 32, 0.7);
  const nz = new Biquad('bp', 1700, 0.8), envF = new OnePole(180);
  const RN = rng(12);
  for (let n = 0; n < NS; n++) {
    const s = n / SR;
    if ((n & 63) === 0) { const thr = s < 13.85 ? 0.42 : 0.42 * (1 - smooth(13.85, 13.97, s)); lp.set('lp', 900 + 2200 * thr, 0.7); }
    let x = out[n];
    x = p1.run(x); x = p2.run(x); x = p3.run(x); x = lp.run(x); x = hp.run(x);
    const e = envF.run(env[n] * 40);
    x += nz.run((RN() * 2 - 1) * e) * 0.12;
    out[n] = Math.tanh(x * 1.6) / 1.6;
  }
  return out;
}

// ---------------------------------------------------- 2. tyres and ground ----
function tyres() {
  const out = new Float32Array(NS);
  const R = rng(21), pink = pinkGen(rng(22)), brown = brownGen(rng(23)), RN = rng(24);
  // envelopes at control rate
  const squeal = new Float32Array(NC), plough = new Float32Array(NC);
  for (const list of sim.skid) for (const e of list) {
    const k = Math.round(e.t * SR / CTRL);
    for (let j = -10; j <= 10; j++) { const kk = k + j; if (kk < 0 || kk >= NC) continue; const w = 1 - Math.abs(j) / 11;
      if (e.road) squeal[kk] = Math.max(squeal[kk], e.a * w); else plough[kk] = Math.max(plough[kk], 0.6 * e.a * w); }
  }
  for (const e of dusts) {
    const k = Math.round(e.t * SR / CTRL);
    for (let j = -30; j <= 60; j++) { const kk = k + j; if (kk < 0 || kk >= NC) continue; const w = j < 0 ? 1 + j / 31 : Math.exp(-j / 25);
      plough[kk] = Math.max(plough[kk], (e.type === 'scrape' ? 0.5 : 1) * (0.3 + 0.7 * e.k) * w); }
  }
  // smooth the envelopes
  const sm = (a, f) => { const o = new OnePole(f * CTRL); let y = 0; for (let k = 0; k < a.length; k++) { y += (a[k] - y) * (1 - Math.exp(-2 * Math.PI * f / (SR / CTRL))); a[k] = y; } };
  sm(squeal, 25); sm(plough, 18);
  const rollBP = new Biquad('bp', 850, 0.55), rollLP = new Biquad('lp', 2600, 0.7), rumBP = new Biquad('bp', 110, 0.9);
  const sq1 = new Biquad('bp', 1100, 28), sq2 = new Biquad('bp', 2150, 30), sq3 = new Biquad('bp', 1500, 18);
  const plLo = new Biquad('bp', 260, 0.7), plHi = new Biquad('bp', 1900, 0.9), grain = new Biquad('bp', 3200, 1.5);
  const wsq = wander(rng(25), 2.3), wsq2 = wander(rng(26), 9);
  for (let n = 0; n < NS; n++) {
    const s = n / SR;
    const v = ctl(C.v, s), road = ctl(C.road, s);
    const sq = ctl(squeal, s), pl = ctl(plough, s);
    if ((n & 31) === 0) {
      const f = 1080 + 90 * wsq(s) + 40 * wsq2(s) + 160 * sq;
      sq1.set('bp', f, 28); sq2.set('bp', f * 1.97, 30); sq3.set('bp', f * 1.38 + 60 * wsq2(s + 3), 18);
    }
    const w = RN() * 2 - 1, p = pink();
    // rolling on asphalt, and the low rumble of the road texture
    const roll = Math.pow(clamp(v / 26.5, 0, 1.2), 1.6) * road * (1 - 0.6 * sq);
    let y = (rollLP.run(rollBP.run(p)) * 0.55 + rumBP.run(brown()) * 0.35) * roll;
    // squeal: stick-slip of the rubber, a whistling band with a jittery pitch
    const am = 0.75 + 0.25 * Math.sin(2 * Math.PI * (38 + 9 * wsq2(s)) * s);
    y += (sq1.run(w) * 1.0 + sq2.run(w) * 0.45 + sq3.run(w) * 0.35) * Math.pow(sq, 1.2) * am * 5.2;
    // ploughing through sand and gravel
    let g = 0; if (pl > 0.02 && R() < pl * 0.02) g = (R() * 2 - 1) * 2.5;
    y += (plLo.run(brown()) * 1.4 + plHi.run(p) * 0.5 + grain.run(g)) * pl * 0.9;
    out[n] = y;
  }
  return out;
}

// ------------------------------------------------------------ 3. impacts ----
function impactSounds() {
  const out = new Float32Array(NS);
  const R = rng(31);
  const hit = (t, vn, opts = {}) => {
    const len = Math.round(1.6 * SR), buf = new Float32Array(len);
    const A = clamp(vn / 7, 0.15, 1.3);
    // body thump: a falling low tone
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const s = i / SR; const f = 45 + 75 * Math.exp(-s / 0.05);
      ph += 2 * Math.PI * f / SR;
      buf[i] += Math.sin(ph) * Math.exp(-s / (0.10 + 0.025 * vn)) * 0.9 * A;
    }
    // crunch: noise burst through a few sheet-metal modes, overdriven
    const modes = []; for (let m = 0; m < 9; m++) modes.push(new Mode(180 + R() * R() * 2600, 0.08 + R() * 0.35, 0.5 + R()));
    const lowModes = [new Mode(68 + R() * 10, 0.35, 1), new Mode(97 + R() * 12, 0.3, 0.8), new Mode(142 + R() * 15, 0.25, 0.6)];
    const RN = rng(Math.floor(t * 1000));
    const dec = 0.025 + 0.012 * vn;
    for (let i = 0; i < len; i++) {
      const s = i / SR;
      const ex = (RN() * 2 - 1) * Math.exp(-s / dec) * (s < 0.002 ? s / 0.002 : 1);
      let m = 0; for (const md of modes) m += md.run(ex);
      let l = 0; for (const md of lowModes) l += md.run(ex * 0.4);
      buf[i] += Math.tanh(m * 0.9 * A) * 0.55 + l * 0.35 * A + ex * 0.25 * A;
    }
    // bits and sand falling back
    const nb = Math.round(8 + 6 * vn);
    for (let b = 0; b < nb; b++) {
      const at = Math.round((0.03 + R() * 0.45 * (0.5 + R())) * SR);
      const md = new Mode(900 + R() * 4200, 0.015 + R() * 0.04, 1); const a = (0.05 + R() * 0.12) * A * Math.exp(-at / SR / 0.3);
      for (let i = 0; i < 1500 && at + i < len; i++) buf[at + i] += md.run(i < 40 ? (RN() * 2 - 1) * a : 0);
    }
    mixInto(out, buf, t * SR, opts.gain ?? 1);
  };
  for (const e of impacts) hit(e.t, e.vn);
  // the wheel drops off the road edge
  hit(16.505, 2.0, { gain: 0.7 });
  // glass: the windscreen and the lamps give way at the roof impact
  const glass = (t, dur, count, gain) => {
    const RN = rng(Math.floor(t * 77));
    const crack = new Biquad('hp', 2200, 0.7);
    const len = Math.round((dur + 0.4) * SR), buf = new Float32Array(len);
    for (let i = 0; i < 0.012 * SR; i++) buf[i] += crack.run(RN() * 2 - 1) * (1 - i / (0.012 * SR)) * 0.8;
    for (let g = 0; g < count; g++) {
      const u = Math.pow(R(), 1.8);
      const at = Math.round(u * dur * SR);
      const a = (0.15 + R() * 0.5) * Math.exp(-u * 2.2);
      const m1 = new Mode(2600 + R() * 6500, 0.02 + R() * 0.12, 1), m2 = new Mode(4000 + R() * 7000, 0.01 + R() * 0.06, 0.7);
      for (let i = 0; i < 0.16 * SR && at + i < len; i++) { const x = i < 24 ? (RN() * 2 - 1) * a : 0; buf[at + i] += m1.run(x) + m2.run(x); }
    }
    mixInto(out, buf, t * SR, gain);
  };
  glass(ROOF + 0.004, 0.75, 220, 0.5);
  glass(18.004, 0.4, 70, 0.22);
  return out;
}

// ------------------------------------------------- 4. after the crash -------
function aftermath() {
  const out = new Float32Array(NS);
  const R = rng(41), RN = rng(42);
  // hot metal ticking, slowing down
  let s = REST + 0.3;
  while (s < S_END) {
    const rate = 0.9 + 3.2 * Math.exp(-(s - REST) / 3.5);
    s += -Math.log(1 - R() * 0.999) / rate;
    const a = (0.25 + R() * 0.75) * 0.12;
    const m1 = new Mode(2400 + R() * 4500, 0.02 + R() * 0.04, 1), m2 = new Mode(700 + R() * 900, 0.03, 0.6);
    const at = Math.round(s * SR);
    for (let i = 0; i < 0.12 * SR && at + i < NS; i++) { const x = i < 6 ? (RN() * 2 - 1) * a : 0; out[at + i] += m1.run(x) + m2.run(x) * 0.5; }
  }
  // radiator steam: a hiss with sputters
  const hp = new Biquad('hp', 1600, 0.7), bp = new Biquad('bp', 3800, 0.6), gur = new Biquad('bp', 420, 2.5);
  const w = wander(rng(43), 1.7), w2 = wander(rng(44), 6);
  for (let n = Math.round(18.4 * SR); n < NS; n++) {
    const t = n / SR;
    const k = smooth(18.4, 19.9, t) * (0.6 + 0.4 * w(t)) * (0.85 + 0.15 * w2(t));
    const x = RN() * 2 - 1;
    out[n] += bp.run(hp.run(x)) * k * 0.05 + gur.run(x) * Math.max(0, w2(t * 0.7) - 0.55) * 0.25;
  }
  // the wheel left spinning in the air: a soft bearing whir with a rub once per turn
  let ph = 0; const wb = new Biquad('bp', 300, 12);
  for (let n = Math.round(REST * SR); n < NS; n++) {
    const t = n / SR; const om = ctl(C.wAir, t);
    ph += om / (2 * Math.PI) / SR;
    if ((n & 63) === 0) wb.set('bp', clamp(om * 9, 80, 900), 10);
    const rub = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * ph), 8);
    out[n] += wb.run(RN() * 2 - 1) * clamp(om / 25, 0, 1) * (0.012 + 0.03 * rub);
  }
  return out;
}

// ------------------------------------------------------------- 5. hubcap ----
function hubcapSound() {
  const out = new Float32Array(NS);
  const R = rng(51), RN = rng(52);
  const modes = () => [new Mode(1650, 0.22, 1), new Mode(2930, 0.16, 0.7), new Mode(4610, 0.1, 0.5), new Mode(6870, 0.07, 0.35), new Mode(890, 0.12, 0.4)];
  const strike = (t, a, ms = modes(), damp = 1) => {
    const at = Math.round(t * SR);
    for (let i = 0; i < 0.5 * SR && at + i < NS; i++) { const x = i < 10 ? (RN() * 2 - 1) * a : 0; let y = 0; for (const m of ms) y += m.run(x); out[at + i] += y * damp; }
  };
  strike(HUB.t0, 0.5);                 // pops off the wheel
  strike(HT.flightEnd, 0.35, undefined, 0.5); // lands in the sand
  // a dull thud of the landing
  { const at = Math.round(HT.flightEnd * SR); const lp = new Biquad('lp', 300, 0.7); for (let i = 0; i < 0.08 * SR; i++) out[at + i] += lp.run(RN() * 2 - 1) * Math.exp(-i / SR / 0.02) * 0.6; }
  // rolling on its rim in the sand: a soft crunch, knocks on the rim
  const crunch = new Biquad('bp', 1300, 0.8);
  for (let n = Math.round(HT.flightEnd * SR); n < Math.round(HT.rollEnd * SR); n++) {
    const t = n / SR, u = (t - HT.flightEnd) / HUB.roll;
    const k = (1 - u) * (1 - u);
    out[n] += crunch.run(RN() * 2 - 1) * k * 0.05;
    if (R() < 0.0009 * k) strike(t, 0.06 * k, modes(), 0.6);
  }
  // Euler's disk: the contact point circles faster and faster as it settles, then stops dead
  const w0 = 7.0; let phi = 0, lastC = 0;
  const T0 = HT.rollEnd, T1 = HT.wobEnd;
  const ms = modes(); const whirr = new Biquad('bp', 1650, 6);
  for (let n = Math.round(T0 * SR); n < Math.round(T1 * SR); n++) {
    const t = n / SR, u = clamp((t - T0) / HUB.wobble, 0, 0.9995);
    const rate = w0 * Math.pow(1 - u, -0.8) / (2 * Math.PI); // contacts per second
    phi += Math.min(rate, 140) / SR;
    const tilt = 0.75 * Math.pow(1 - u, 1.6);
    let x = 0;
    if (Math.floor(phi) > lastC) { lastC = Math.floor(phi); x = (0.03 + 0.05 * (1 - tilt)) * (0.7 + 0.3 * R()); }
    let y = 0; for (const m of ms) y += m.run(x);
    out[n] += y + whirr.run(RN() * 2 - 1) * smooth(0.6, 0.98, u) * 0.03;
  }
  strike(T1, 0.09, modes(), 0.5);      // the last clack
  return out;
}

// --------------------------------------------------- 6. electrophonic hiss ---
// Witnesses of big fireballs sometimes hear a hiss or crackle at the very moment they see them:
// VLF radio waves set nearby things buzzing. Here it rises and falls with the meteor's light.
function electrophonic() {
  const out = new Float32Array(NS);
  const RN = rng(61), R = rng(62);
  const hp = new Biquad('hp', 2600, 0.7), bp = new Biquad('bp', 5200, 0.5), cr = new Biquad('hp', 1400, 0.7);
  const sz = wander(rng(63), 45);
  for (let n = Math.round(8.6 * SR); n < Math.min(NS, Math.round(21 * SR)); n++) {
    const s = n / SR;
    const b = brightness(s);
    const lvl = clamp(Math.pow(b, 0.75) * 0.04, 0, 0.15);
    let c = 0; if (R() < clamp(60 * Math.pow(b, 0.7), 0, 2500) / SR) c = (R() * 2 - 1) * (0.6 + 0.8 * clamp(b / 10, 0, 1)) * (0.12 + 0.88 * smooth(0.3, 3.0, b));
    out[n] = bp.run(hp.run(RN() * 2 - 1)) * lvl * (0.7 + 0.5 * sz(s)) + cr.run(c) * 0.35;
  }
  return out;
}

// --------------------------------------------- spatialization per shot ------
const cam = new THREE.PerspectiveCamera(30, 2.4, 0.1, 30000);
const qInv = new THREE.Quaternion(), tmp = new THREE.Vector3();
function cameraAt(shot, f) {
  const s = storyTime(f);
  const st = track.sample(s);
  const look = smooth(EVENTS.lookUp[0], EVENTS.lookUp[1], s) * (1 - smooth(14.3, 14.7, s));
  shot.camera(cam, f, { s, track, car: st, lookUp: look });
  return cam;
}
const SOUND_RUSH = { ecart: 1, bolide: 0.25, passage: 0 };
const SHOT_SOUND = {
  ciel: { air: 1 }, passage: { air: 1 }, habitacle: { inside: true }, bolide: { air: 1 },
  ecart: { air: 1 }, accident: { air: 1 }, silence: { air: 1 }, signe: { air: 1 },
};
// story interval of each shot, with a short overlap for the crossfades
const XF = 0.012;
const shotsS = SHOTS.map((sh) => ({ sh, s0: storyTime(sh.f0), s1: storyTime(sh.f1) }));

// posFn(s) -> [x, y, z] ; returns stereo story-time buffers
function spatialize(dry, posFn, opt = {}) {
  const L = new Float32Array(NS), Rr = new Float32Array(NS);
  for (const { sh, s0, s1 } of shotsS) {
    const inside = SHOT_SOUND[sh.name].inside;
    const a = Math.max(0, Math.floor((s0 - XF) * SR)), b = Math.min(NS, Math.ceil((s1 + XF) * SR));
    // control points every 1 ms
    const nk = Math.ceil((b - a) / CTRL) + 2;
    const D = new Float32Array(nk), G = new Float32Array(nk), P = new Float32Array(nk), F = new Float32Array(nk);
    for (let k = 0; k < nk; k++) {
      const s = (a + k * CTRL) / SR;
      const c = cameraAt(sh, filmTime(s));
      const p = posFn(s); if (!p) { G[k] = 0; D[k] = 1; continue; }
      tmp.set(p[0] - c.position.x, p[1] - c.position.y, p[2] - c.position.z);
      const d = Math.max(tmp.length(), 0.8);
      qInv.copy(c.quaternion).invert(); tmp.applyQuaternion(qInv);
      D[k] = d;
      G[k] = inside ? 1.0 : Math.min(1.6, 6 / Math.max(d, 1.2));
      P[k] = inside ? 0.12 * clamp(tmp.x / d, -1, 1) : 0.75 * clamp(tmp.x / Math.hypot(tmp.x, tmp.z, 0.3), -1, 1);
      F[k] = inside ? 520 : clamp(16000 / (1 + d / 60), 1200, 16000);
    }
    const lp = new Biquad('lp', 8000, 0.6), lp2 = new Biquad('lp', 8000, 0.6);
    const boom = new Biquad('peak', 70, 1.2, inside ? 6 : 0);
    for (let n = a; n < b; n++) {
      const kx = (n - a) / CTRL, k = Math.floor(kx), u = kx - k;
      const d = D[k] * (1 - u) + D[k + 1] * u, g = G[k] * (1 - u) + G[k + 1] * u, pn = P[k] * (1 - u) + P[k + 1] * u;
      if ((n & 31) === 0) { const fc = F[k]; lp.set('lp', fc, 0.6); lp2.set('lp', fc, 0.6); }
      // propagation delay -> Doppler
      let x = opt.doppler === false ? dry[n] : readCubic(dry, n - d / 343 * SR);
      x = lp2.run(lp.run(x)); x = boom.run(x);
      x *= g * (inside ? (opt.insideGain ?? 0.5) : 1);
      // crossfade window at the cuts (equal power)
      const s = n / SR;
      const wIn = s0 <= XF ? 1 : Math.sin(Math.PI / 2 * clamp((s - (s0 - XF)) / (2 * XF), 0, 1));
      const wOut = Math.cos(Math.PI / 2 * clamp((s - (s1 - XF)) / (2 * XF), 0, 1));
      const w = wIn * wOut;
      const th = (pn + 1) * Math.PI / 4;
      L[n] += x * Math.cos(th) * w; Rr[n] += x * Math.sin(th) * w;
    }
  }
  return [L, Rr];
}

// ------------------------------------------------------------ ambience -------
// film time: wind (with the wires singing near the poles), crickets that fall silent at the crash
// and come back one by one.
function ambience(L, Rr) {
  const pinkL = pinkGen(rng(71)), pinkR = pinkGen(rng(72)), pinkW = pinkGen(rng(73));
  const gust = wander(rng(74), 0.22), gust2 = wander(rng(75), 0.9);
  const lpL = new Biquad('lp', 700, 0.6), lpR = new Biquad('lp', 700, 0.6), hpL = new Biquad('hp', 70, 0.7), hpR = new Biquad('hp', 70, 0.7);
  const wire1 = new Biquad('bp', 520, 70), wire2 = new Biquad('bp', 1046, 80), wire3 = new Biquad('bp', 780, 70);
  const cab = new Biquad('lp', 380, 0.7), cabRum = new Biquad('bp', 60, 1.2);
  const brown = brownGen(rng(76));
  const shotGain = (f) => {
    const sh = SHOTS.find((s) => f >= s.f0 && f < s.f1) || SHOTS[SHOTS.length - 1];
    return { ciel: [1.0, 0.25, 1], passage: [0.75, 1.0, 1], habitacle: [0.12, 0, 0], bolide: [0.85, 0.35, 0.6], ecart: [0.7, 0.2, 0.4],
      accident: [0.55, 0.15, 0], silence: [0.42, 0.25, 1], signe: [0.6, 0.35, 1] }[sh.name];
  };
  const gW = new OnePole(30), gWire = new OnePole(30), gCab = new OnePole(30);
  const pinkW2 = pinkGen(rng(78)), rushLP = new Biquad('lp', 420, 0.8), gust3 = wander(rng(79), 3.1);
  // camera speed per 10 ms (zero across the cuts)
  const camV = new Float32Array(Math.ceil(DURATION * 100) + 2);
  for (const sh of SHOTS) {
    const k = SOUND_RUSH[sh.name] || 0; if (!k) continue;
    for (let i = Math.ceil(sh.f0 * 100); i < Math.floor(sh.f1 * 100); i++) {
      const f = i / 100, a = cameraAt(sh, Math.max(sh.f0, f - 0.02)).position.clone(), b = cameraAt(sh, Math.min(sh.f1 - 1e-4, f + 0.02)).position.clone();
      camV[i] = k * clamp(a.distanceTo(b) / 0.04, 0, 40);
    }
  }
  const rushS = new OnePole(8);
  const rush = (f) => { const v = rushS.run(camV[Math.min(camV.length - 1, Math.floor(f * 100))]); return Math.pow(v / 26, 2) * 0.35 * (0.75 + 0.25 * gust3(f)); };
  for (let n = 0; n < NF; n++) {
    const f = n / SR;
    const [gw, gwi] = shotGain(f);
    const inside = f >= 7.0 && f < 10.2;
    const slow = 1 - 0.75 * smooth(16.5, 17.0, f) * (1 - smooth(19.3, 19.8, f));
    const g = 0.55 + 0.45 * gust(f) + 0.1 * gust2(f);
    const W = gW.run(gw * slow) * g * g;
    if ((n & 63) === 0) { const fc = 380 + 520 * g; lpL.set('lp', fc, 0.6); lpR.set('lp', fc * 1.06, 0.6); }
    let l = hpL.run(lpL.run(pinkL())) * W * 0.5, r = hpR.run(lpR.run(pinkR())) * W * 0.5;
    const pw = pinkW();
    const wi = gWire.run(gwi * slow) * smooth(0.55, 1.0, g) * (wire1.run(pw) + 0.5 * wire2.run(pw) + 0.35 * wire3.run(pw)) * 0.9;
    l += wi * 0.8; r += wi * 0.6;
    // inside the cabin: air roar on the body and road rumble
    const ci = gCab.run(inside ? 1 : 0);
    if (ci > 0.001) { const c = cab.run(pw) * 0.11 + cabRum.run(brown()) * 0.1; l += c * ci; r += c * ci; }
    // the microphone moving through the air (tracking shots)
    const ru = rush(f);
    if (ru > 0.001) { const x = rushLP.run(pinkW2()) * ru; l += x; r += x * 0.9; }
    L[n] += l; Rr[n] += r;
  }
  // crickets
  const R = rng(77);
  const crickets = [];
  for (let i = 0; i < 7; i++) crickets.push({ f: 4150 + R() * 700, per: 0.5 + R() * 0.35, n: 3 + Math.floor(R() * 2), pan: R() * 1.6 - 0.8, g: 0.004 + R() * 0.006,
    ph: R(), back: [23.2, 24.1, 25.0, 25.9, 26.8, 27.5, 28.2][i] + R() * 0.3 });
  for (const c of crickets) {
    const th = (c.pan + 1) * Math.PI / 4, gl = Math.cos(th), gr = Math.sin(th);
    for (let n = 0; n < NF; n++) {
      const f = n / SR;
      // present before the car arrives and in the wide night shots; they stop at the crash
      let on = f < 7.0 ? 1 : (f < 10.2 ? 0 : (f < 16.2 ? 0.55 : 0));
      on *= f < 4.0 ? 1 : (f < 7 ? 0.7 : 1);
      if (f > 21.6) on = smooth(c.back, c.back + 1.2, f) * (f > 25.4 ? 0.6 : 1);
      if (on <= 0) continue;
      const t = f / c.per + c.ph, cyc = t - Math.floor(t);
      const tc = cyc * c.per; // seconds into the chirp
      const pulse = Math.floor(tc / 0.042);
      if (pulse >= c.n) continue;
      const tp = tc - pulse * 0.042;
      if (tp > 0.026) continue;
      const e = Math.sin(Math.PI * tp / 0.026) ** 2;
      const x = Math.sin(2 * Math.PI * c.f * f) * e * c.g * on * (1 + 0.15 * Math.sin(2 * Math.PI * c.f * 3 * f));
      L[n] += x * gl; Rr[n] += x * gr;
    }
  }
}

// --------------------------------------------------------------- music -------
function music(L, Rr) {
  const rev = new Reverb(5.5, 3800, 0.03, 1.3);
  const dryL = new Float32Array(NF), dryR = new Float32Array(NF), send = new Float32Array(NF);
  const voices = [];
  // [freq, start, peak, attack, release-start, release, pan, detune]
  const D2 = 73.42, A2 = 110, D3 = 146.83, Fs3 = 185.0, A3 = 220, E4 = 329.63, D5 = 587.33, A5 = 880, E6 = 1318.5;
  // the night: a low open fifth, barely there
  voices.push([D2, 0.0, 0.010, 3.0, 15.8, 1.0, -0.2, 0.15], [A2, 1.5, 0.006, 3.0, 15.8, 1.0, 0.25, 0.2]);
  // wonder: glassy partials rise with the meteor
  voices.push([D5, 9.2, 0.0035, 2.5, 13.7, 0.5, -0.5, 0.4], [A5, 10.0, 0.0028, 2.5, 13.7, 0.5, 0.5, 0.5], [E6, 11.0, 0.0018, 2.0, 13.7, 0.4, 0.1, 0.6]);
  // aftermath and life: a warm D major (add9), slowly
  voices.push([D2, 25.9, 0.012, 2.5, 29.0, 1.0, 0, 0.12], [A2, 26.1, 0.008, 2.5, 29.0, 1.0, -0.3, 0.15], [D3, 26.4, 0.006, 2.5, 29.0, 1.0, 0.3, 0.2],
    [Fs3, 26.8, 0.005, 2.8, 29.0, 1.0, -0.4, 0.25], [A3, 27.1, 0.004, 2.8, 29.0, 1.0, 0.4, 0.3], [E4, 27.6, 0.0022, 2.5, 29.0, 1.0, 0, 0.35]);
  for (const [fr, st, pk, at, rs, rl, pan, det] of voices) {
    const th = (pan + 1) * Math.PI / 4, gl = Math.cos(th), gr = Math.sin(th);
    let p1 = fr % 1, p2 = 0.3, p3 = 0.6;
    for (let n = Math.round(st * SR); n < NF; n++) {
      const f = n / SR;
      const env = smooth(st, st + at, f) * (1 - smooth(rs, rs + rl, f));
      if (f > rs + rl) break;
      p1 += fr / SR; p2 += (fr + det) / SR; p3 += (fr * 2.002) / SR;
      const sw = 0.8 + 0.2 * Math.sin(2 * Math.PI * 0.13 * f + fr);
      const x = (Math.sin(2 * Math.PI * p1) + Math.sin(2 * Math.PI * p2) * 0.8 + Math.sin(2 * Math.PI * p3) * 0.18) * env * pk * sw;
      dryL[n] += x * gl; dryR[n] += x * gr; send[n] += x;
    }
  }
  // the dazzle: a high cluster that bursts in with the flare and fades
  {
    const f0 = 13.85; const fr = [1174.7, 1244.5, 1661.2];
    for (let n = Math.round(f0 * SR); n < Math.round((f0 + 2.6) * SR); n++) {
      const f = n / SR, e = smooth(f0, f0 + 0.05, f) * Math.exp(-(f - f0) / 0.9);
      let x = 0; fr.forEach((q, i) => { x += Math.sin(2 * Math.PI * q * f + i) * (1 - i * 0.25); });
      x *= e * 0.004; dryL[n] += x; dryR[n] += x; send[n] += x * 2;
    }
  }
  // the slow motion: everything sinks; a swell drawn in toward the burst, then the boom
  const burstF = filmTime(17.08);
  {
    const pink = pinkGen(rng(81)), bp = new Biquad('bp', 200, 0.8);
    for (let n = Math.round(16.5 * SR); n < Math.round((burstF + 0.02) * SR); n++) {
      const f = n / SR, u = smooth(16.6, burstF, f);
      if ((n & 63) === 0) bp.set('bp', 120 + 1800 * u * u, 0.9);
      const x = bp.run(pink()) * u * u * 0.22 + Math.sin(2 * Math.PI * 36.7 * f) * u * 0.05;
      dryL[n] += x; dryR[n] += x; send[n] += x * 0.6;
    }
    // boom
    const lp = new Biquad('lp', 160, 0.7), RN = rng(82);
    let ph = 0;
    for (let n = Math.round(burstF * SR); n < Math.round((burstF + 4.5) * SR); n++) {
      const t = n / SR - burstF;
      const fr = 26 + 20 * Math.exp(-t / 0.25);
      ph += 2 * Math.PI * fr / SR;
      const x = Math.sin(ph) * Math.exp(-t / 1.0) * 0.24 * smooth(0, 0.01, t) + lp.run(RN() * 2 - 1) * Math.exp(-t / 0.5) * 0.35;
      dryL[n] += x; dryR[n] += x; send[n] += x * 0.5;
    }
  }
  // the ring in the ears after the roof impact
  {
    const roofF = filmTime(ROOF);
    for (let n = Math.round(roofF * SR); n < Math.round(25.0 * SR); n++) {
      const f = n / SR;
      const e = smooth(roofF, roofF + 0.4, f) * (1 - smooth(21.0, 25.0, f));
      const x = (Math.sin(2 * Math.PI * 3940 * f) + 0.7 * Math.sin(2 * Math.PI * 3987 * f)) * e * 0.0045;
      dryL[n] += x; dryR[n] += x * 0.9;
    }
  }
  // the hazard relay: tick ... tock. He's alive.
  {
    const RN = rng(83);
    const click = (f, a, hi) => {
      const ms = hi ? [new Mode(2650, 0.03, 1), new Mode(5300, 0.02, 0.6), new Mode(1180, 0.04, 0.5)] : [new Mode(1900, 0.035, 1), new Mode(640, 0.05, 0.7), new Mode(3900, 0.02, 0.4)];
      const at = Math.round(f * SR);
      for (let i = 0; i < 0.15 * SR && at + i < NF; i++) {
        const x = i < 14 ? (RN() * 2 - 1) * a : 0; let y = 0; for (const m of ms) y += m.run(x);
        dryL[at + i] += y * 0.9; dryR[at + i] += y; send[at + i] += y * 0.25;
      }
    };
    for (let k = 0; ; k++) {
      const sOn = EVENTS.hazards + k / HAZARD_HZ, sOff = sOn + 0.52 / HAZARD_HZ;
      const fOn = filmTime(sOn), fOff = filmTime(sOff);
      if (fOn > DURATION) break;
      const g = 0.11 * (1 - 0.35 * smooth(27, 29.5, fOn));
      click(fOn, g, true); if (fOff < DURATION) click(fOff, g * 0.75, false);
    }
  }
  for (let n = 0; n < NF; n++) {
    const [rl, rr] = rev.run(send[n]);
    L[n] += dryL[n] + rl * 0.55; Rr[n] += dryR[n] + rr * 0.55;
  }
}

// ---------------------------------------------------------------- render -----
log('engine'); const eng = engine();
log('tyres'); const tyr = tyres();
log('impacts'); const imp = impactSounds();
log('aftermath'); const aft = aftermath();
log('hubcap'); const hub = hubcapSound();
log('electrophonic'); const elec = electrophonic();

// the car bus (engine, tyres, impacts, after) heard from each camera
const carBus = new Float32Array(NS);
for (let n = 0; n < NS; n++) carBus[n] = eng[n] * 0.55 + tyr[n] * 0.5 + imp[n] * 0.9 + aft[n] * 1.4;
const carPos = (s) => [ctl(C.x, s), ctl(C.y, s), ctl(C.z, s)];
log('spatialize car'); const [cL, cR] = spatialize(carBus, carPos, { insideGain: 0.33 });
const hubPos = (s) => { if (s < HUB.t0) return null; hubcap.update(s); const p = hubcap.group.position; return [p.x, p.y, p.z]; };
log('spatialize hubcap'); const [hL, hR] = spatialize(hub, hubPos);

// story-time world mix (the electrophonic buzz is around the listener)
const wL = new Float32Array(NS), wR = new Float32Array(NS);
for (let n = 0; n < NS; n++) { wL[n] = cL[n] + hL[n] * 0.8 + elec[n] * 0.9; wR[n] = cR[n] + hR[n] * 0.8 + elec[n] * 0.8; }

// varispeed: story time -> film time (the slow motion lowers and stretches the world)
log('varispeed');
const L = new Float32Array(NF), Rr = new Float32Array(NF);
const slowLP = [new Biquad('lp', 18000, 0.6), new Biquad('lp', 18000, 0.6)];
for (let n = 0; n < NF; n++) {
  const f = n / SR, s = storyTime(f) * SR;
  if ((n & 63) === 0) { const r = timeRate(f); const fc = lerp(900, 18000, Math.pow((r - 0.22) / 0.78, 2)); slowLP[0].set('lp', fc, 0.6); slowLP[1].set('lp', fc, 0.6); }
  L[n] = slowLP[0].run(readCubic(wL, s)); Rr[n] = slowLP[1].run(readCubic(wR, s));
}
// stems for analysis: STEMS=1 node tools/audio.js writes build/stem_*.wav as well
if (process.env.STEMS) {
  const wr = (name, l, r) => fs.writeFileSync(`build/stem_${name}.wav`, wavBytes(l, r));
  const vs = (bl, br) => { const l = new Float32Array(NF), r = new Float32Array(NF); for (let n = 0; n < NF; n++) { const s = storyTime(n / SR) * SR; l[n] = readCubic(bl, s); r[n] = readCubic(br, s); } return [l, r]; };
  const mono = (buf, g) => { const o = new Float32Array(NS); for (let n = 0; n < NS; n++) o[n] = buf[n] * g; return o; };
  wr('engine', ...vs(...spatialize(mono(eng, 0.55), carPos, { insideGain: 0.33 })));
  wr('tyres', ...vs(...spatialize(mono(tyr, 0.5), carPos, { insideGain: 0.33 })));
  wr('impacts', ...vs(...spatialize(mono(imp, 0.9), carPos)));
  wr('after', ...vs(...spatialize(mono(aft, 1.4), carPos)));
  wr('hubcap', ...vs(hL, hR));
  wr('elec', ...vs(mono(elec, 0.9), mono(elec, 0.8)));
  { const l = new Float32Array(NF), r = new Float32Array(NF); ambience(l, r); wr('amb', l, r); }
  { const l = new Float32Array(NF), r = new Float32Array(NF); music(l, r); wr('music', l, r); }
}
log('ambience'); ambience(L, Rr);
log('music'); music(L, Rr);

// master: fades, high-pass, a little warmth, then a look-ahead peak limiter at -1 dBFS
log('master');
const MASTER = db(+3.5), CEIL = db(-1.2), LA = Math.round(0.004 * SR);
const hp = [new Biquad('hp', 24, 0.7), new Biquad('hp', 24, 0.7)];
const need = new Float32Array(NF);
for (let n = 0; n < NF; n++) {
  const f = n / SR;
  const fade = smooth(0, 1.8, f) * (1 - smooth(EVENTS.fadeOut[0], EVENTS.fadeOut[1] - 0.05, f));
  L[n] = hp[0].run(L[n]) * fade * MASTER; Rr[n] = hp[1].run(Rr[n]) * fade * MASTER;
  const pk = Math.max(Math.abs(L[n]), Math.abs(Rr[n]));
  need[n] = pk > CEIL ? CEIL / pk : 1;
}
// gain = running minimum over the look-ahead window, released slowly
const gainArr = new Float32Array(NF);
{ let g = 1; const rel = 1 - Math.exp(-1 / (0.12 * SR));
  for (let n = 0; n < NF; n++) {
    let m = 1; for (let j = 0; j <= LA && n + j < NF; j += 4) m = Math.min(m, need[n + j]);
    g = m < g ? m : g + (m - g) * rel; gainArr[n] = g; } }
{ const sm = new OnePole(400, 1); for (let n = 0; n < NF; n++) { const g = Math.min(gainArr[n], sm.run(gainArr[n])); L[n] *= g; Rr[n] *= g; } }
let peak = 0, sum = 0; for (let n = 0; n < NF; n++) { peak = Math.max(peak, Math.abs(L[n]), Math.abs(Rr[n])); sum += L[n] * L[n] + Rr[n] * Rr[n]; }
log(`peak ${peak.toFixed(3)}  rms ${(10 * Math.log10(sum / (2 * NF) + 1e-12)).toFixed(1)} dBFS`);
fs.mkdirSync(OUT.split('/').slice(0, -1).join('/') || '.', { recursive: true });
fs.writeFileSync(OUT, wavBytes(L, Rr));
log('wrote', OUT);
