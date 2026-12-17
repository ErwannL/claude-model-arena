// The valley: a mountain road that runs along a shelf above a gorge, with a
// cliff on one side and a river at the bottom of the other. Pure functions of
// (x, z), so the physics, the terrain mesh and the camera all agree.
import { makeNoise, mulberry32 } from './noise.js';

const NB = makeNoise(7741); // broad relief
const NR = makeNoise(991); // ridges
const NF = makeNoise(4242); // fine detail

export const ROAD_HALF = 3.4;
export const WATER_OFFSET = -45.2; // river surface relative to the road base level

export const smooth01 = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const S1 = smooth01;

// Road centreline (z as a function of x), its slope, and its base height.
export function zRoad(x) {
  return 14 * Math.sin((x + 60) / 230) + 3.5 * Math.sin(x / 47 + 0.6);
}
export function dzRoad(x) {
  return (14 / 230) * Math.cos((x + 60) / 230) + (3.5 / 47) * Math.cos(x / 47 + 0.6);
}
export function hRoad(x) {
  return 52 - 0.045 * x + 5 * Math.sin(x / 120 + 0.4) + 1.5 * Math.sin(x / 37);
}

// Signed offset from the road centreline: d < 0 is the cliff side, d > 0 the gorge side.
export function heightAt(x, z) {
  const d = z - zRoad(x);
  const ad = Math.abs(d);
  const base = hRoad(x);
  const gorge = S1(d, 4, 28); // drops away into the gorge
  const river = S1(d, 38, 46) * (1 - S1(d, 64, 74));
  const chan = S1(d, 40, 50) * (1 - S1(d, 62, 72)); // riverbed cut
  const cliff = S1(-d, 6, 26); // plateau rising behind the road
  const far = S1(ad, 110, 340); // mountains in the distance
  const broad = NB.fbm(x * 0.011, z * 0.011, 4);
  const fine = NF.fbm(x * 0.09, z * 0.09, 3);
  const mask = S1(ad, 5, 16) * (1 - river); // keep the road and river flat
  let y = base;
  y -= 42 * gorge + 4 * chan;
  y += 120 * cliff;
  // The plateau lip is kept smooth so that rocks roll over it; relief grows further back.
  const back = S1(-d, 28, 52);
  y += 0.12 * Math.max(0, -d - 26); // the plateau tilts gently toward its edge
  y += back * 5 * NR.ridged(x * 0.05, z * 0.05, 3); // ledges on the cliff top
  y += far * 260 * NR.ridged(x * 0.0022 + 3.1, z * 0.0022 - 1.7, 5);
  y += mask * (4.5 * fine + 6 * broad) * (1 - cliff * (0.3 + 0.7 * back));
  return y;
}

export function normalAt(x, z, e = 0.35) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx / (2 * e);
  const nz = -hz / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  return [nx / l, 1 / l, nz / l];
}

// Terrain grid: warped so that it is dense around the road and sparse far away.
export const GRID = { cx: -100, ax: 900, kx: 2.4, nx: 640, az: 900, kz: 2.5, nz: 460 };
export function gridX(i) {
  const s = (2 * i) / GRID.nx - 1;
  return GRID.cx + (GRID.ax * Math.sinh(GRID.kx * s)) / Math.sinh(GRID.kx);
}
export function gridZ(j) {
  const s = (2 * j) / GRID.nz - 1;
  return (GRID.az * Math.sinh(GRID.kz * s)) / Math.sinh(GRID.kz);
}

const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const ROCK_MID = [0.25, 0.1375, 0.08];
// How much of a surface is bare rock, from its (wide-baseline) normal: 0 on flat ground, 1 on cliffs.
export function rockAmount(n) {
  return S1(0.8 - n[1], 0, 0.2);
}

export function surfaceColor(x, z, y, n) {
  const d = z - zRoad(x);
  const ad = Math.abs(d);
  const ny = n[1];
  const broad = NB.fbm(x * 0.02 + 40, z * 0.02 - 5, 3);
  const mid = NF.fbm(x * 0.09 - 11, z * 0.09 + 23, 2);
  const olive = [0.12, 0.13, 0.035];
  const forest = [0.045, 0.085, 0.032];
  const dryGrass = [0.23, 0.17, 0.055];
  const rockC = [0.14, 0.088, 0.065];
  const scree = [0.21, 0.16, 0.115];
  const dirt = [0.25, 0.15, 0.07];
  const snow = [0.55, 0.6, 0.66];
  const wet = [0.025, 0.03, 0.026];
  let c = mix3(olive, forest, S1(broad, -0.1, 0.3));
  c = mix3(c, dryGrass, S1(mid, 0.1, 0.4) * S1(ad, 10, 60) * 0.7);
  // Rock is an even mix of red and pale sandstone. The layering is drawn per pixel
  // by the renderer: a band sampled per vertex would alias on the steep faces.
  c = mix3(c, ROCK_MID, rockAmount(n));
  c = mix3(c, scree, S1(ad, 8, 30) * S1(0.9 - ny, 0, 0.15) * 0.55);
  c = mix3(c, dirt, 1 - S1(ad, 4.6, 8.6));
  const river = S1(d, 40, 46) * (1 - S1(d, 60, 68));
  c = mix3(c, wet, river);
  c = mix3(c, snow, S1(y, 300, 330) * S1(ny, 0.55, 0.8));
  const v = 0.9 + 0.2 * NB.fbm(x * 0.05 + 3, z * 0.05 - 7, 2);
  return [c[0] * v, c[1] * v, c[2] * v];
}

// Conifers on the slopes and valley floor, away from the road and the river.
export function scatterTrees(count, seed = 2026) {
  const rnd = mulberry32(seed);
  const out = [];
  let tries = 0;
  while (out.length < count && tries < count * 40) {
    tries++;
    const x = -700 + rnd() * 1300;
    const z = zRoad(x) + (-330 + rnd() * 660);
    const d = z - zRoad(x);
    if (Math.abs(d) < 9.5) continue;
    if (d > 34 && d < 80) continue;
    const y = heightAt(x, z);
    if (y > 185) continue;
    const n = normalAt(x, z);
    if (n[1] < 0.76) continue;
    out.push({ x, y, z, s: 0.75 + rnd() * 0.75, r: rnd() * Math.PI * 2, t: rnd() });
  }
  return out;
}

// Loose boulders beside the road (visual only).
export function scatterRocks(count, seed = 77) {
  const rnd = mulberry32(seed);
  const out = [];
  let tries = 0;
  while (out.length < count && tries < count * 40) {
    tries++;
    const x = -650 + rnd() * 1200;
    const d = (rnd() * 2 - 1) * 34;
    if (Math.abs(d) < 4.8) continue;
    if (x > -48 && x < 36 && d > -9 && d < 24) continue; // keep the crash zone clear
    const z = zRoad(x) + d;
    const y = heightAt(x, z);
    out.push({ x, y, z, s: 0.25 + Math.pow(rnd(), 3) * 2.4, r: rnd() * Math.PI * 2, seed: rnd() * 1000 });
  }
  return out;
}
