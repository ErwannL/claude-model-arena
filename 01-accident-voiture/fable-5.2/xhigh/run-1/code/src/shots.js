// Découpage : sept plans, trente secondes. Chaque plan donne, pour un instant du film t,
// l'instant monde T (ralenti compris) et la caméra.
//
//   1. 0,0 – 4,2    grue : le pays à contre-jour, une petite voiture rouge passe sous le soleil
//   2. 4,2 – 7,4    travelling : la voiture, les cyprès qui défilent
//   3. 7,4 – 16,7   vue du conducteur : la route… puis le regard suit une montgolfière
//                   jusqu'à ce qu'elle passe devant le soleil, et revient trop tard
//   4. 16,7 – 17,35 contre-plongée au pied du talus : la barrière vole en éclats
//   5. 17,35 – 21,3 ralenti au téléobjectif : la voiture passe à son tour devant le soleil
//   6. 21,3 – 26,0  la lavande, à contre-jour : réception, tonneau, poussière, silence
//   7. 26,0 – 30,0  même cadre, fondu enchaîné vers le soir : le paysage n'a pas bougé
import * as THREE from 'three';
import { clamp, lerp, smoothstep, smootherstep, noise1, easeInOut } from './util.js';
import { heightAt, groundAt } from './terrain.js';
import { G } from './sky.js';
import { CAR } from './car.js';
import { shakeAt } from './fx.js';

export const FPS = 30, DURATION = 30;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const D2R = Math.PI / 180;

// Temps monde ↔ temps film : intègre un profil de vitesse (ralenti) entre deux instants.
function warp(t0, t1, Ta, Tb, speed) {
  const N = 400, acc = [0]; let s = 0;
  for (let i = 0; i < N; i++) { s += speed((i + 0.5) / N); acc.push(s); }
  return (t) => { const u = clamp((t - t0) / (t1 - t0), 0, 1) * N, i = Math.min(N - 1, Math.floor(u)), f = u - i; return Ta + (Tb - Ta) * (acc[i] + (acc[i + 1] - acc[i]) * f) / s; };
}

export function buildShots(stage) {
  const { drive, rest, hit, E1, Tdusk } = stage;
  const T = drive.T;
  const st = { pos: V(0, 0, 0), quat: new THREE.Quaternion() };
  const carAt = (Tw) => { const s = drive.state(Tw, st); return { pos: s.pos.clone(), quat: s.quat.clone(), s }; };
  const local = (c, x, y, z) => V(x, y, z).applyQuaternion(c.quat).add(c.pos);
  const sun = V(-0.9954, 0.096, 0).normalize();           // soleil de l'heure dorée (plein ouest)
  const hand = (t, amp, seed = 0, f = 0.7) => V(noise1(t * f, seed + 1), noise1(t * f, seed + 2), noise1(t * f, seed + 3)).multiplyScalar(amp);

  // découpage
  const C1 = 4.2, C2 = 7.4, C3 = 16.7, C4 = 17.35, C5 = 21.3, C6 = 26.0, XF = 0.5;

  // --- plan 3 : la montgolfière passe devant le soleil, vue du siège conducteur, à T = 14,7 s
  const Th = 14.7, eyeOf = (c) => local(c, CAR.eye.x, CAR.eye.y, CAR.eye.z);
  { const e = eyeOf(carAt(Th)); stage.balloons.setHero(e.addScaledVector(sun, 150 / Math.hypot(sun.x, sun.z)).add(V(0, -11.5, 0)), Th); }
  const _b = V(0, 0, 0), _qi = new THREE.Quaternion();
  const gazeTo = (c, Tw) => { const d = stage.balloons.heroAt(Tw, _b).sub(eyeOf(c)).applyQuaternion(_qi.copy(c.quat).invert()); return { yaw: Math.atan2(-d.z, d.x) / D2R, pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) / D2R }; };
  // --- plan 4 : au pied du talus, la voiture nous passe au-dessus
  const cam4 = V(hit.x + hit.dirx * 12.5 + 3.0, 0, hit.z + hit.dirz * 12.5); cam4.y = heightAt(cam4.x, cam4.z) + 0.6;
  const fenceTop = V(hit.x, groundAt(hit.x, hit.z) + 0.6, hit.z);
  // --- plan 5 : la caméra est placée pour que la voiture croise le disque solaire
  const Tsun = T.exit + 0.34;
  const cSun = carAt(Tsun), pSun = local(cSun, 0, 0.75, 0);
  const D5 = 44, cam5 = pSun.clone().addScaledVector(sun, -D5);
  { const g = heightAt(cam5.x, cam5.z) + 0.5; if (cam5.y < g) cam5.y = g; }
  const T5a = hit.T + 0.08, T5b = E1 - 0.04;
  // très lent quand la voiture est devant le soleil, puis la chute reprend de la vitesse
  const world5 = warp(C4, C5, T5a, T5b, (u) => lerp(1.0, 0.2, smoothstep(0.0, 0.09, u)) + 0.85 * Math.pow(smoothstep(0.5, 1.0, u), 1.4));
  // --- plans 6 et 7 : de profil, à contre-jour ; le même cadre sert au fondu vers le soir
  const T6a = E1 - 0.22;
  const land = carAt(E1).pos.clone().add(V(0, 0.6, 0)), restC = rest.pos.clone().add(V(0, 0.7, 0));
  const cam6 = V(rest.pos.x + 15, 0, rest.pos.z + 3.5); cam6.y = heightAt(cam6.x, cam6.z) + 1.9;
  const mid6 = land.clone().lerp(restC, 0.55);
  const aim6 = (Tw) => mid6.clone().lerp(carAt(Tw - 0.1).pos.add(V(0, 0.7, 0)), 0.32);
  const aimEnd = aim6(T.rest + 5);

  stage.clearAround(cam4.x, cam4.z, 1.8); stage.clearAround(cam5.x, cam5.z, 2.5); stage.clearAround(cam6.x, cam6.z, 5.0);

  const shots = [
    { // 1 — grue, contre-jour
      name: 'pays', t0: 0, t1: C1, K: 3, radius: 260,
      world: (t) => t,
      cam: (t, Tw) => {
        const c = carAt(Tw), u = t / C1, e = smoothstep(0, 1, u);
        const pos = V(lerp(92, 87, e), lerp(62.5, 65.0, e), lerp(324, 314, e));
        const look = V(0, lerp(58.6, 58.0, e), lerp(338, 292, u));
        return { pos, look, hfov: 50, near: 2, focus: c.pos, look2: { exposure: 0.86, rays: 0.4, bloom: 0.08 } };
      },
    },
    { // 2 — travelling
      name: 'travelling', t0: C1, t1: C2, K: 7, radius: 46,
      world: (t) => t,
      cam: (t, Tw) => {
        const c = carAt(Tw), u = (t - C1) / (C2 - C1), e = easeInOut(u);
        const pos = local(c, lerp(7.2, 3.6, e), lerp(0.72, 1.15, e), lerp(-3.0, -5.4, e)).add(hand(t, 0.05, 20, 1.6));
        pos.y = Math.max(pos.y, groundAt(pos.x, pos.z) + 0.35);
        const look = local(c, lerp(0.6, 0.1, e), 0.78, 0).add(hand(t, 0.04, 30, 1.3));
        return { pos, look, hfov: lerp(40, 34, e), near: 0.4, focus: c.pos, look2: { exposure: 1.0 } };
      },
    },
    { // 3 — vue du conducteur
      name: 'regard', t0: C2, t1: C3, K: (t) => (t > 15.5 && t < 15.85 ? 20 : 8), radius: 85, pov: true,
      world: (t) => t,
      cam: (t, Tw) => {
        const c = carAt(Tw), g = gazeTo(c, Tw);
        // le regard : la route, un coup d'œil entre les cyprès, la route… puis il suit la montgolfière
        const glance = smootherstep(9.1, 9.7, t) * (1 - smootherstep(10.45, 11.05, t));
        const w = smootherstep(11.9, 13.2, t), back = smootherstep(15.56, 15.76, t);
        let yaw = 2.0 * noise1(t * 0.6, 40) + 24 * glance, pitch = -5.5 + 0.5 * noise1(t * 0.9, 41) + 2.0 * glance;
        yaw = lerp(yaw, g.yaw - 2.0 + 0.8 * noise1(t * 0.5, 44), w); pitch = lerp(pitch, g.pitch - 3.4, w);
        yaw = lerp(yaw, t > 15.76 ? -4 * Math.exp(-(t - 15.76) * 8) : 0, back); pitch = lerp(pitch, -6.0, back);
        // coup de frein : la tête plonge, tout tremble
        const brk = smoothstep(T.react, T.react + 0.12, Tw);
        pitch += -2.2 * brk + 0.9 * brk * noise1(t * 23, 47); yaw += 0.8 * brk * noise1(t * 19, 48);
        const gz = w * (1 - back);
        const roll = 2.4 * gz + 0.4 * noise1(t * 0.7, 42);
        const eye = local(c, CAR.eye.x + 0.02 * gz + 0.07 * brk, CAR.eye.y + 0.006 * noise1(t * 2.1, 43) - 0.015 * brk, CAR.eye.z - 0.05 * gz);
        const q = c.quat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw * D2R, pitch * D2R, 'YZX')));
        // caméra : -Z regarde vers +X local de la voiture
        q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0))).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -roll * D2R)));
        const hfov = lerp(lerp(72, 47, smoothstep(12.4, 15.0, t)), 76, back);
        const eclipse = Math.exp(-(((t - Th) / 0.33) ** 2));
        const dazzle = smoothstep(13.0, 14.1, t) * (1 - back);
        const flare = smoothstep(14.95, 15.4, t) * (1 - back);
        return { pos: eye, quat: q, hfov, near: 0.1, focus: local(c, 25, 0, 0), wheel: 0.9 * smoothstep(15.9, 16.15, t),
          look2: { exposure: lerp(1.0, 0.9, dazzle) + 0.12 * flare, white: 0.04 * dazzle * (1 - eclipse) + 0.07 * flare, bloom: lerp(0.09, 0.13, dazzle) + 0.06 * flare, rays: lerp(0.55, 0.8, dazzle) } };
      },
    },
    { // 4 — au pied du talus
      name: 'virage', t0: C3, t1: C4, K: 8, radius: 44,
      world: (t) => t,
      cam: (t, Tw) => {
        const c = carAt(Tw);
        const sh = smoothstep(hit.T - 0.02, hit.T + 0.05, Tw);
        const pos = cam4.clone().add(hand(t, 0.02, 50, 2)).add(hand(t * 9, 0.05 * sh, 55, 1));
        const f = smoothstep(hit.T - 0.12, C4, Tw);
        const look = fenceTop.clone().add(V(0, -0.8, 0)).lerp(local(c, 0.3, 0.5, 0), 0.85 * f);
        return { pos, look, hfov: 46, near: 0.25, focus: fenceTop, look2: { exposure: 0.98 } };
      },
    },
    { // 5 — ralenti devant le soleil
      name: 'soleil', t0: C4, t1: C5, K: 5, radius: 50, env: 0.42,
      world: world5,
      cam: (t, Tw) => {
        const c = carAt(Tw), center = local(c, 0, 0.7, 0), u = (t - C4) / (C5 - C4);
        // on vise entre le soleil et la voiture : elle traverse le cadre, le soleil reste… puis on la suit
        const follow = smoothstep(0.5, 1.0, u);
        const aim = pSun.clone().add(V(0, 0.1, 1.6)).lerp(center, 0.22 + 0.66 * follow);
        return { pos: cam5.clone().add(hand(t, 0.02, 60, 0.5)), look: aim, hfov: lerp(19.5, 17.5, u), near: 1, focus: center,
          look2: { exposure: 0.66, bloom: 0.06, rays: 0.3, bloomThreshold: 1.4 } };
      },
    },
    { // 6 — la lavande, de profil, à contre-jour
      name: 'lavande', t0: C5, t1: C6, K: 6, radius: 48, env: 0.75,
      world: (t) => T6a + (t - C5),
      cam: (t, Tw) => {
        const c = carAt(Tw), center = local(c, 0, 0.6, 0);
        const k = shakeAt(Tw, drive.events, 0.012);
        const pos = cam6.clone().add(hand(t, 0.03, 70, 0.9)).add(hand(t * 14, k, 75, 1));
        return { pos, look: aim6(Tw), hfov: 41, near: 0.3, focus: center, look2: { exposure: 0.8, bloom: 0.08, rays: 0.42 } };
      },
    },
    { // 7 — le soir : même cadre, puis la caméra recule doucement
      name: 'soir', t0: C6, t1: DURATION + 0.01, K: 3, radius: 60, dusk: 0.62, driver: true,
      world: (t) => Tdusk + (t - C6),
      cam: (t) => {
        const e = smoothstep(C6 - XF, DURATION + 0.4, t);
        const pos = cam6.clone().add(hand(t, 0.03, 70, 0.9)).add(V(5.5 * e, 1.1 * e, 0.6 * e));
        const look = aimEnd.clone().add(V(0, 0.9 * e, 0.8 * e));
        return { pos, look, hfov: lerp(41, 44, e), near: 0.3, focus: rest.pos, look2: { exposure: 0.9, bloom: 0.1, rays: 0.45 } };
      },
    },
  ];

  const shotAt = (t) => shots.find((s) => t >= s.t0 && t < s.t1) || shots[shots.length - 1];
  // fondu enchaîné du plan 6 au plan 7
  const mixAt = (t) => (t > C6 - XF && t < C6 + XF ? { a: shots[5], b: shots[6], u: smoothstep(C6 - XF, C6 + XF, t) } : null);
  // fondu d'ouverture, fondu final ; le titre reste un instant sur le noir
  const fadeAt = (t) => smoothstep(0.0, 1.2, t) * (1 - smoothstep(29.0, 29.6, t));
  const titleAt = (t) => smoothstep(27.2, 28.4, t) * (1 - smoothstep(29.55, 29.97, t));
  return { shots, shotAt, mixAt, fadeAt, titleAt, cams: { cam4, cam5, cam6 }, cuts: [C1, C2, C3, C4, C5, C6] };
}
