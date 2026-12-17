// Bande-son synthétisée : tout est calculé ici (aucun échantillon). Sortie : out/audio.wav (48 kHz, 16 bits, stéréo).
// L'horloge est celle du film ; les événements de l'accident sont placés d'après la simulation (τ → t) et ralentis comme l'image.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SR = 48000, DUR = 30, N = SR * DUR;
const track = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', 'film_track.json')));
const sim = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', 'sim.json')));
const PI2 = Math.PI * 2;

// ── utilitaires ──────────────────────────────────────────────────────────────────────────
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R0 = rng(20261217);
const wn = () => R0() * 2 - 1;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const db = (x) => Math.pow(10, x / 20);
function frameAt(col, t) { const k = Math.min(track.length - 1.001, Math.max(0, t * 30)); const i = k | 0, a = k - i; return track[i][col] * (1 - a) + track[i + 1][col] * a; }
const tauArr = track.map(r => r[2]);
function tOfTau(tau) { // inverse monotone de la table τ(t)
  if (tau <= tauArr[0]) return 0; for (let i = 1; i < tauArr.length; i++) if (tauArr[i] >= tau) { const a = (tau - tauArr[i - 1]) / ((tauArr[i] - tauArr[i - 1]) || 1); return (i - 1 + a) / 30; } return DUR;
}
const rateAt = (t) => { const i = Math.min(track.length - 2, Math.max(0, Math.round(t * 30))); return Math.max(0.05, (track[i + 1][2] - track[i][2]) * 30); }; // dτ/dt
const zeros = () => new Float32Array(N);
function env(arr, fn) { for (let i = 0; i < N; i++) arr[i] = fn(i / SR); return arr; }
// filtre à variables d'état (Chamberlin) ; mode : 'lp' | 'bp' | 'hp'
function svf(x, fc, Q = 0.7, mode = 'lp') {
  const y = new Float32Array(x.length); let low = 0, band = 0; const q1 = 1 / Q; const isArr = typeof fc !== 'number';
  for (let i = 0; i < x.length; i++) {
    const f0 = isArr ? fc[i] : fc; const f = 2 * Math.sin(Math.PI * Math.min(f0, SR * 0.15) / SR);
    low += f * band; const high = x[i] - low - q1 * band; band += f * high;
    y[i] = mode === 'lp' ? low : mode === 'bp' ? band : high;
  }
  return y;
}
function onepoleLP(x, fc) { const y = new Float32Array(x.length); const a = 1 - Math.exp(-PI2 * fc / SR); let s = 0; for (let i = 0; i < x.length; i++) { s += a * (x[i] - s); y[i] = s; } return y; }
function noise() { const a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = wn(); return a; }
function mulEnv(x, e) { for (let i = 0; i < x.length; i++) x[i] *= e[i]; return x; }
// bus stéréo
const dryL = zeros(), dryR = zeros(), phyL = zeros(), phyR = zeros(), scoL = zeros(), scoR = zeros(), sendL = zeros(), sendR = zeros();
function addTo(bufL, bufR, x, g = 1, pan = 0, send = 0) { // pan −1..1
  const gl = g * Math.cos((pan + 1) * Math.PI / 4), gr = g * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < N; i++) { const v = x[i]; bufL[i] += v * gl; bufR[i] += v * gr; if (send) { sendL[i] += v * gl * send; sendR[i] += v * gr * send; } }
}
// événement ponctuel écrit dans un tampon mono (additif)
function burst(buf, t0, dur, fn) { const i0 = Math.max(0, Math.floor(t0 * SR)), i1 = Math.min(N, Math.floor((t0 + dur) * SR)); for (let i = i0; i < i1; i++) buf[i] += fn((i - i0) / SR, i); }

// ── 1. vent ──────────────────────────────────────────────────────────────────────────────
function windLayer(seed) {
  const r = rng(seed); const n = new Float32Array(N); for (let i = 0; i < N; i++) n[i] = r() * 2 - 1;
  const fc = env(zeros(), t => 260 + 300 * (0.5 + 0.5 * Math.sin(t * 0.37 + seed)) + 220 * (0.5 + 0.5 * Math.sin(t * 0.91 + 2 * seed)) * (0.5 + 0.5 * Math.sin(t * 0.13)));
  let w = svf(n, fc, 0.9, 'lp'); w = svf(w, 50, 0.7, 'hp');
  return w;
}
const windG = (t) => { // niveau de vent selon le plan
  if (t < 5) return 0.32 * sm(0, 1.2, t); if (t < 7.6) return 0.12; if (t < 10) return 0.05; if (t < 12.4) return 0.10; if (t < 17.6) return 0.07; if (t < 22) return 0.10; return 0.15;
};
{ const wl = windLayer(1), wr = windLayer(2); const g = env(zeros(), windG); mulEnv(wl, g); mulEnv(wr, g); addTo(phyL, phyR, wl, 1, -0.6, 0.08); addTo(phyL, phyR, wr, 1, 0.6, 0.08); }

// ── 2. moteur (quatre cylindres) ─────────────────────────────────────────────────────────
const dist = new Float32Array(N), dopp = new Float32Array(N), shotId = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const t = i / SR; const d = Math.hypot(frameAt(3, t) - frameAt(6, t), frameAt(4, t) - frameAt(7, t), frameAt(5, t) - frameAt(8, t)); dist[i] = Math.max(1.5, d);
}
{ // vitesse radiale (lissée) → Doppler
  const sp = onepoleLP(dist, 6); for (let i = 1; i < N; i++) dopp[i] = (sp[i] - sp[i - 1]) * SR; dopp[0] = dopp[1];
}
const interior = (t) => t >= 7.6 && t < 10.0 ? 1 : 0;
function rpmAt(t) {
  if (t < 11.68) return 2850 + 120 * Math.sin(t * 0.7) + 55 * Math.sin(t * 2.1);
  if (t < 12.4) return mix(2850, 2450, sm(11.68, 12.4, t));
  return 2450;
}
{
  const e = zeros(), x = zeros(); let ph = 0; const harm = 22;
  const hamp = []; for (let h = 1; h <= harm; h++) hamp.push(Math.pow(h, -1.05) * (h % 2 === 0 ? 1.0 : 0.8));
  for (let i = 0; i < N; i++) {
    const t = i / SR; let f0;
    if (t < 12.4) f0 = rpmAt(t) / 30; else f0 = mix(2450 / 30, 36, sm(12.4, 14.4, t)) * (1 - 0.35 * sm(14.4, 17.6, t));
    const dsh = 1 / (1 + Math.max(-60, Math.min(60, dopp[i])) / 343);
    ph += f0 * dsh / SR; if (ph > 1) ph -= 1;
    let s = 0; for (let h = 1; h <= harm; h++) { if (f0 * h > 9000) break; s += hamp[h - 1] * Math.sin(PI2 * ph * h + 0.7 * h); }
    // impulsions d'échappement à la fréquence d'allumage
    const pulse = Math.pow(0.5 + 0.5 * Math.cos(PI2 * ph), 3);
    x[i] = s * 0.5 + pulse * (wn() * 0.45 + 0.5);
    // niveau : distance (atténuation en 1/d), disparaît à l'atterrissage
    const d = dist[i]; let g = Math.max(t < 5.2 ? 0.075 : 0.0, Math.min(1.1, 7.5 / d)) * 0.42;
    g *= (t < 12.4 ? 1 : 1 - 0.55 * sm(12.4, 13.4, t)) * (1 - sm(16.6, 17.5, t)); if (interior(t)) g = 0.45;
    e[i] = g;
  }
  mulEnv(x, e);
  // filtre : l'air absorbe les aigus avec la distance ; habitacle = très étouffé
  const fc = zeros(); for (let i = 0; i < N; i++) { const t = i / SR; fc[i] = interior(t) ? 520 : Math.max(500, Math.min(7000, 9000 * Math.exp(-dist[i] / 260))); }
  const y = svf(x, fc, 0.8, 'lp');
  addTo(phyL, phyR, y, 1.0, 0.0, 0.10);
}

// ── 3. roulement des pneus, route, habitacle ─────────────────────────────────────────────
{
  const n = noise(); const bp = svf(n, 1100, 0.7, 'bp'); const lo = svf(noise(), 160, 0.8, 'lp');
  const g = zeros(); for (let i = 0; i < N; i++) { const t = i / SR; const v = t < 12.4 ? 1 : 0; g[i] = v * Math.min(1, 9 / dist[i]) * (interior(t) ? 0.5 : 0.30) * sm(0.2, 1, t); }
  const gl = zeros(); for (let i = 0; i < N; i++) gl[i] = g[i] * (interior(i / SR) ? 1.3 : 0.5);
  addTo(phyL, phyR, mulEnv(bp, g), 0.28, 0, 0.04); addTo(phyL, phyR, mulEnv(lo, gl), 0.5, 0, 0.0);
}
// petites aspérités de la route (claquements de joints de dalles) en vue habitacle et chase
{
  const r = rng(44), b = zeros();
  for (let t = 5.0; t < 12.0; t += 0.55 + r() * 0.5) burst(b, t, 0.12, (u) => Math.sin(PI2 * 70 * u) * Math.exp(-u * 40) * 0.5 + wn() * Math.exp(-u * 90) * 0.12);
  addTo(phyL, phyR, b, 0.5, 0, 0.05);
}

// ── 4. freinage bloqué : crissement des pneus sur le bitume ─────────────────────────────
{
  const t0 = 11.68, t1 = 12.46; const n = noise();
  const wob = (t) => 1 + 0.07 * Math.sin(t * 31) + 0.04 * Math.sin(t * 77 + 1);
  const f1 = env(zeros(), t => 1180 * wob(t)), f2 = env(zeros(), t => 1850 * wob(t * 1.1)), f3 = env(zeros(), t => 3100 * wob(t * 0.9));
  const a = svf(n, f1, 14, 'bp'), b = svf(noise(), f2, 12, 'bp'), c = svf(noise(), f3, 9, 'bp');
  const g = env(zeros(), t => sm(t0, t0 + 0.12, t) * (1 - sm(t1 - 0.04, t1, t)));
  const ab = zeros(); for (let i = 0; i < N; i++) ab[i] = (a[i] * 1.0 + b[i] * 0.7 + c[i] * 0.35) * g[i] * (0.8 + 0.2 * Math.sin(i / SR * 41));
  addTo(phyL, phyR, ab, 1.3, 0.05, 0.12);
  const rub = svf(noise(), 2800, 0.9, 'bp'); mulEnv(rub, env(zeros(), t => g[Math.floor(t * SR)] * 0.5 * (0.5 + 0.5 * Math.sin(t * 190))));
  addTo(phyL, phyR, rub, 0.5, 0, 0.05);
}

// ── 5. choc, glissière, vol, réception ─────────────────────────────────────────────────
function thud(buf, t0, amp, f, dec, sweep = 0.5) { burst(buf, t0, dec * 6, (u) => Math.sin(PI2 * f * (1 - sweep * (1 - Math.exp(-u * 8 / dec))) * u) * Math.exp(-u / dec) * amp); }
function noiseBurst(buf, t0, amp, dec, fc, q = 0.8, mode = 'lp') {
  const len = Math.floor(dec * 7 * SR); const x = new Float32Array(len); for (let i = 0; i < len; i++) x[i] = wn() * Math.exp(-(i / SR) / dec);
  const y = svf(x, fc, q, mode); const i0 = Math.floor(t0 * SR); for (let i = 0; i < len && i0 + i < N; i++) buf[i0 + i] += y[i] * amp;
}
function ring(buf, t0, f0, amp, dec) { const parts = [[1, 1], [2.756, 0.6], [5.404, 0.35], [8.933, 0.2], [13.34, 0.1]]; burst(buf, t0, dec * 5, (u) => { let s = 0; for (const [m, a] of parts) s += a * Math.sin(PI2 * f0 * m * u) * Math.exp(-u / (dec / (1 + 0.5 * m))); return s * amp; }); }
const tRail = 12.40, tBreak = (() => { const e = sim.events.find(e => e.kind === 'railbreak'); return tOfTau(e ? e.t : 0.629); })();
console.log('t rail', tRail.toFixed(2), 't rupture', tBreak.toFixed(2));
const ev = zeros(), grind = zeros();
// contact initial de la caisse sur la glissière
noiseBurst(ev, tRail, 0.55, 0.12, 5000, 0.9, 'bp'); thud(ev, tRail, 0.5, 90, 0.12); ring(ev, tRail + 0.01, 310, 0.18, 0.7);
// raclement prolongé : grognement métallique ralenti (modulation lente)
{
  const n = noise(); const fcg = env(zeros(), t => 700 + 500 * Math.sin(t * 9) + 300 * Math.sin(t * 23));
  const b = svf(n, fcg, 4, 'bp'); const g = env(zeros(), t => sm(tRail, tRail + 0.15, t) * (1 - sm(tBreak + 0.8, tBreak + 2.2, t)) * (0.65 + 0.35 * Math.sin(t * 17)));
  const b2 = svf(noise(), 3600, 1.5, 'bp'); const g2 = env(zeros(), t => sm(tRail, tRail + 0.05, t) * (1 - sm(tBreak, tBreak + 0.9, t)) * (0.5 + 0.5 * Math.sin(t * 61)));
  for (let i = 0; i < N; i++) grind[i] = b[i] * g[i] * 0.75 + b2[i] * g2[i] * 0.45;
}
// rupture : coup sourd, métal qui hurle puis résonne
thud(ev, tBreak, 1.0, 70, 0.28, 0.6); noiseBurst(ev, tBreak, 0.9, 0.35, 1800, 0.7, 'lp'); noiseBurst(ev, tBreak, 0.6, 0.5, 4200, 1.2, 'bp');
ring(ev, tBreak + 0.005, 205, 0.5, 1.7); ring(ev, tBreak + 0.03, 143, 0.35, 2.2);
// poteaux arrachés : claquements étirés
{ const r = rng(5); for (let k = 0; k < 7; k++) { const tt = tBreak + 0.1 + k * 0.17 + r() * 0.1; thud(ev, tt, 0.25 + r() * 0.25, 120 + r() * 140, 0.09); noiseBurst(ev, tt, 0.2, 0.08, 2600, 1, 'bp'); ring(ev, tt, 400 + r() * 600, 0.07, 0.5); } }
// étincelles : crépitement
{ const r = rng(9); for (let t = tRail; t < tBreak + 1.4; t += 0.004 + r() * 0.012) { const dens = (t < tBreak + 0.2 ? 1 : 1 - (t - tBreak - 0.2) / 1.2); if (r() < dens) burst(ev, t, 0.012, (u) => wn() * Math.exp(-u * 500) * 0.1 * r()); } }
// vol : le moteur s'emballe dans le vide (rampe) — déjà géré par la hauteur du moteur ; vent relatif
// atterrissage (τ = 2,93)
const tLand = tOfTau(2.93); console.log('t atterrissage', tLand.toFixed(2));
thud(ev, tLand, 1.4, 95, 0.55, 0.75); thud(ev, tLand + 0.02, 0.8, 46, 0.9, 0.5);
noiseBurst(ev, tLand, 1.0, 0.35, 260, 0.7, 'lp'); noiseBurst(ev, tLand, 0.75, 0.45, 2600, 0.9, 'bp'); noiseBurst(ev, tLand + 0.03, 0.3, 1.8, 3300, 0.8, 'bp');
ring(ev, tLand, 118, 0.35, 1.4); ring(ev, tLand + 0.05, 260, 0.2, 1.0);
// tonneaux : coups sourds d'après les contacts de la caisse (événements de simulation)
for (const e of sim.events) {
  if (!(e.kind === 'h' || e.kind === 'r' || e.kind === 'wheelhit') || !e.speed || e.t < 2.95) continue;
  const tt = tOfTau(e.t); const a = Math.min(1, e.speed / 14) * (e.kind === 'r' ? 1.0 : 0.7);
  if (a < 0.08) continue;
  const slow = Math.min(2.6, 1 / rateAt(tt));
  thud(ev, tt, a * 0.9, 80 + 30 * (1 - a), 0.16 * (0.6 + slow * 0.4)); noiseBurst(ev, tt, a * 0.6, 0.12 * (0.6 + slow * 0.4), 900 + 700 * a, 0.9, 'lp');
  if (e.kind !== 'wheelhit') ring(ev, tt, 180 + 120 * a, 0.12 * a, 0.6 * slow);
}
// verre : pare-brise 3,0 · latérales 3,4 · lunette 3,9
for (const [tau, amp] of [[3.0, 0.6], [3.4, 0.4], [3.9, 0.45]]) {
  const tt = tOfTau(tau); const slow = Math.min(3, 1 / rateAt(tt)); const r = rng(Math.floor(tau * 100));
  noiseBurst(ev, tt, amp, 0.05 * slow, 6500, 1.0, 'bp');
  for (let k = 0; k < 60; k++) { const kk = tt + r() * 1.2 * slow; burst(ev, kk, 0.02, (u) => Math.sin(PI2 * (2500 + r() * 5500) * u) * Math.exp(-u * 160) * amp * 0.18 * (1 - (kk - tt) / (1.3 * slow))); }
}
// roue détachée : roule puis retombe
{ const tw = tOfTau(2.856); thud(ev, tw, 0.6, 140, 0.1); ring(ev, tw, 520, 0.25, 0.6); const r = rng(77); for (let k = 0; k < 9; k++) thud(ev, tw + 0.25 + k * 0.28 * (1 + k * 0.15), 0.3 * Math.pow(0.8, k), 150 + r() * 60, 0.07); }
// dernière glissade, pluie de terre et de gravillons
{ const r = rng(31); const gr = zeros(); for (let t = tLand + 0.2; t < 25; t += 0.01 + r() * 0.06) { const d = Math.exp(-(t - tLand) / 2.2); if (r() < d) burst(gr, t, 0.02, (u) => wn() * Math.exp(-u * 160) * 0.12 * d * r()); } addTo(phyL, phyR, svf(gr, 2600, 0.8, 'hp'), 0.4, 0.2, 0.15); }
addTo(phyL, phyR, ev, 0.9, -0.05, 0.22);
addTo(phyL, phyR, grind, 0.75, -0.1, 0.18);

// ── 6. « sous l'eau » : étouffement, acouphène, battements de cœur ───────────────────────────
function duckFc(t) { if (t < tBreak) return 20000; if (t < tBreak + 0.1) return mix(20000, 900, sm(tBreak, tBreak + 0.1, t)); if (t < 16.5) return mix(900, 2600, sm(tBreak + 0.1, 16.5, t)); return mix(2600, 20000, sm(16.5, tLand - 0.02, t)); }
function duckG(t) { if (t < tBreak) return 1; if (t < tBreak + 0.1) return mix(1, 0.5, sm(tBreak, tBreak + 0.1, t)); if (t < 16.5) return mix(0.5, 0.8, sm(tBreak + 0.4, 16.5, t)); return mix(0.8, 1, sm(16.5, tLand, t)); }
// on applique le filtre sur le bus physique, mais on laisse passer les chocs à pleine puissance (via un bus séparé : « ev » reste écrasé comme voulu)
{
  const fc = env(zeros(), duckFc), g = env(zeros(), duckG);
  const a = svf(phyL, fc, 0.7, 'lp'), b = svf(phyR, fc, 0.7, 'lp'); for (let i = 0; i < N; i++) { dryL[i] += a[i] * g[i]; dryR[i] += b[i] * g[i]; }
}
{ // acouphène
  const t0 = tBreak + 0.04; const g = env(zeros(), t => sm(t0, t0 + 0.25, t) * (1 - sm(15.5, tLand - 0.05, t)) * (0.032 + 0.006 * Math.sin(t * 2.1)));
  const x = zeros(); for (let i = 0; i < N; i++) { const t = i / SR; x[i] = (Math.sin(PI2 * 3150 * t) + 0.5 * Math.sin(PI2 * 4210 * t + 1) + 0.25 * Math.sin(PI2 * 6320 * t)) * g[i]; }
  addTo(scoL, scoR, x, 1, 0.1, 0.15);
}
{ // cœur : battement sourd à deux temps, qui ralentit
  const b = zeros(); let t = tBreak + 0.5, k = 0; while (t < tLand - 0.2) { const a = 0.30 * sm(tBreak + 0.4, tBreak + 1.5, t) * (1 - sm(tLand - 1.6, tLand - 0.2, t)); thud(b, t, a, 54, 0.11, 0.3); thud(b, t + 0.30, a * 0.65, 48, 0.10, 0.3); t += 1.15 + 0.10 * k; k++; }
  addTo(scoL, scoR, svf(b, 140, 0.7, 'lp'), 1, 0, 0.1);
}

// ── 7. partition : montée de tension, puis l'heure bleue ───────────────────────────────────
function sawVoice(f, tA, tB, lpA, lpB, gain, aTime, rTime, detune = 0.003) {
  const x = zeros(); let p1 = 0, p2 = 0, p3 = 0;
  for (let i = Math.floor(tA * SR); i < Math.min(N, Math.floor(tB * SR)); i++) {
    const t = i / SR; p1 += f / SR; p2 += f * (1 + detune) / SR; p3 += f * (1 - detune) / SR; const saw = (a) => (a % 1) * 2 - 1;
    const e = sm(tA, tA + aTime, t) * (1 - sm(tB - rTime, tB, t)); x[i] = (saw(p1) + saw(p2) + saw(p3)) * e * gain / 3;
  }
  const fc = env(zeros(), t => mix(lpA, lpB, sm(tA, tB, t))); return svf(x, fc, 1.1, 'lp');
}
{ // tension : Ré1 + La1 + Ré2, filtre qui s'ouvre jusqu'à la rupture, coupe nette
  const tA = 6.2, tB = tBreak - 0.0;
  for (const [f, g] of [[36.71, 0.22], [55.0, 0.18], [73.42, 0.15], [110.0, 0.07]]) addTo(scoL, scoR, sawVoice(f, tA, tB, 90, 1400, g, 3.5, 0.02), 1, f > 60 ? 0.3 : -0.1, 0.1);
  // scintillement aigu pendant l'éblouissement (battements entre deux sinus)
  const sh = zeros(); for (let i = 0; i < N; i++) { const t = i / SR; const e = sm(8.0, 12.0, t) * (1 - sm(tBreak - 0.05, tBreak, t)) * 0.022; sh[i] = (Math.sin(PI2 * 2093 * t) + Math.sin(PI2 * 2103.5 * t) + 0.6 * Math.sin(PI2 * 3136 * t)) * e; }
  addTo(scoL, scoR, sh, 1, 0, 0.25);
}
{ // heure bleue : nappe Ré mineur (add9), très lente
  const tA = 21.0, tB = 29.95;
  const chord = [[146.83, -0.5], [174.61, 0.4], [220.0, -0.2], [329.63, 0.5], [293.66, 0.1]];
  for (const [f, pan] of chord) addTo(scoL, scoR, sawVoice(f, tA, tB, 380, 1500, 0.10, 4.5, 1.2, 0.0045), 1, pan, 0.35);
  addTo(scoL, scoR, sawVoice(73.42, tA - 1, tB, 140, 420, 0.16, 4.0, 1.2, 0.003), 1, 0, 0.1);
  // motif de cloches (harmonica de verre) : Ré – Fa – La – Ré
  const bells = zeros();
  for (const [t, f, a] of [[24.9, 587.33, 0.9], [25.95, 698.46, 0.8], [27.0, 440.0, 0.85], [28.25, 587.33, 1.0]]) ring(bells, t, f, 0.05 * a, 3.0);
  addTo(scoL, scoR, bells, 1, 0.15, 0.55);
}

// ── 8. clignotants de détresse : tic-tac du relais, d'après l'image ───────────────────────
{
  const c = zeros();
  for (let k = 0; k < 60; k++) {
    for (const [off, f1, f2] of [[0.0, 2300, 1100], [0.5, 1650, 800]]) {
      const t = (k + off) / 1.45; if (t < 18.4 || t > 29.9) continue;
      const g = 0.55 * (0.45 + 0.55 * sm(21, 25, t));
      burst(c, t, 0.05, (u) => (Math.sin(PI2 * f1 * u) * Math.exp(-u * 700) * 0.7 + Math.sin(PI2 * f2 * u) * Math.exp(-u * 260) * 0.55 + wn() * Math.exp(-u * 1500) * 0.4) * g);
    }
  }
  addTo(dryL, dryR, c, 0.16, 0.0, 0.5);
}

// ── 9. ambiance : cloches de vaches, oiseaux, grillons ─────────────────────────────────────
{
  const bell = zeros(); const r = rng(12);
  for (const t of [0.7, 1.15, 2.6, 3.1, 3.55, 4.4]) { const f = 520 + r() * 60; burst(bell, t, 0.7, (u) => (Math.sin(PI2 * f * u + 2 * Math.sin(PI2 * f * 1.6 * u) * Math.exp(-u * 8)) * 0.6 + Math.sin(PI2 * f * 2.43 * u) * 0.25) * Math.exp(-u * 7) * 0.5); }
  addTo(dryL, dryR, svf(bell, 3500, 0.7, 'lp'), 0.05, -0.7, 0.5);
  const birds = zeros();
  for (const [t, f] of [[1.9, 3800], [2.05, 4100], [2.22, 3650], [4.05, 4300], [4.17, 3900]]) burst(birds, t, 0.12, (u) => Math.sin(PI2 * (f + 1200 * Math.sin(u * 40) * 0.2 + u * 2500) * u) * Math.exp(-u * 24) * Math.min(1, u * 300) * 0.5);
  addTo(dryL, dryR, birds, 0.05, 0.6, 0.5);
  // grillons (crépuscule) : trains d'impulsions sinusoïdales
  const cr = zeros();
  for (const [f, rate, ph0, pan] of [[4420, 31, 0.0, -0.4], [4150, 27, 0.3, 0.5], [4650, 34, 0.6, 0.1], [3980, 25, 0.1, -0.7]]) {
    const x = zeros(); for (let i = 0; i < N; i++) { const t = i / SR; const gate = Math.max(0, Math.sin(PI2 * (0.9 + 0.13 * f / 4000) * t + ph0 * 6)) ; const pulse = Math.pow(Math.max(0, Math.sin(PI2 * rate * t)), 3); x[i] = Math.sin(PI2 * f * t) * pulse * Math.pow(gate, 0.5) * 0.5; }
    mulEnv(x, env(zeros(), t => sm(20.5, 24, t) * (1 - sm(29.3, 29.95, t)) * 0.05)); addTo(dryL, dryR, x, 1, pan, 0.3);
  }
}

// ── 10. réverbération (Schroeder) + master ────────────────────────────────────────────────
function reverb(inp, delays, fb, apd) {
  const out = zeros();
  for (const d of delays) { const buf = new Float32Array(d); let ip = 0, lp = 0; for (let i = 0; i < N; i++) { const y = buf[ip]; lp += 0.35 * (y - lp); buf[ip] = inp[i] + lp * fb; ip = (ip + 1) % d; out[i] += y * 0.25; } }
  let cur = out; for (const d of apd) { const buf = new Float32Array(d); let ip = 0; const o = zeros(); for (let i = 0; i < N; i++) { const bv = buf[ip]; const x = cur[i] + bv * 0.5; buf[ip] = x; o[i] = bv - 0.5 * x; ip = (ip + 1) % d; } cur = o; }
  return cur;
}
const sc = SR / 44100;
const rvL = reverb(sendL, [1687, 1601, 2053, 2251].map(d => Math.round(d * sc * 1.15)), 0.86, [225, 556].map(d => Math.round(d * sc)));
const rvR = reverb(sendR, [1789, 1693, 2111, 2347].map(d => Math.round(d * sc * 1.15)), 0.86, [241, 593].map(d => Math.round(d * sc)));
const outL = new Float32Array(N), outR = new Float32Array(N);
for (let i = 0; i < N; i++) { const t = i / SR; const wet = 0.32 + 0.25 * sm(21, 26, t); outL[i] = dryL[i] + scoL[i] + rvL[i] * wet * 1.3; outR[i] = dryR[i] + scoR[i] + rvR[i] * wet * 1.3; }
// master : passe-haut doux, saturation douce, fondu d'entrée/sortie (identique au fondu de l'image), normalisation
const hpL = svf(outL, 28, 0.7, 'hp'), hpR = svf(outR, 28, 0.7, 'hp');
let peak = 0; for (let i = 0; i < N; i++) { const t = i / SR; const f = sm(0, 0.8, t) * (1 - sm(29.2, 29.95, t)); hpL[i] = Math.tanh(hpL[i] * 1.1) * f; hpR[i] = Math.tanh(hpR[i] * 1.1) * f; peak = Math.max(peak, Math.abs(hpL[i]), Math.abs(hpR[i])); }
const norm = 0.89 / peak; console.log('crête avant normalisation', peak.toFixed(3));
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) { pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(hpL[i] * norm * 32767))), i * 4); pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(hpR[i] * norm * 32767))), i * 4 + 2); }
const hdr = Buffer.alloc(44); hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVEfmt ', 8); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22);
hdr.writeUInt32LE(SR, 24); hdr.writeUInt32LE(SR * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(path.join(ROOT, 'out', 'audio.wav'), Buffer.concat([hdr, pcm]));
// niveaux par demi-seconde (dBFS)
const lv = []; for (let k = 0; k < 60; k++) { let s = 0; for (let i = k * SR / 2; i < (k + 1) * SR / 2; i++) s += (hpL[i] * norm) ** 2 + (hpR[i] * norm) ** 2; lv.push((10 * Math.log10(s / SR + 1e-12)).toFixed(0)); }
console.log('niveaux RMS (dBFS) par 0,5 s :', lv.join(' '));
