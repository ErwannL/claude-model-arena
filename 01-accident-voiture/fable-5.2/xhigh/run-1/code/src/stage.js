// La scène vivante : décor + voiture + effets, réglables à n'importe quel instant monde T.
// setWorld(T) repose tout — pose de la voiture, tôle froissée, débris, poussière, feux —
// sans dépendre de l'image précédente.
import * as THREE from 'three';
import { buildTerrain, buildRoad, groundAt, heightAt, nearestRoad, fieldMask, SHOULDER } from './terrain.js';
import { G, patch, buildSky, buildLake, buildLights } from './sky.js';
import { buildFlora, buildLavender, buildHouses, buildBalloons, buildBirds, buildClouds } from './flora.js';
import { buildCar, CAR } from './car.js';
import { buildProps, simDebris, applyDebris, FENCE_OFF } from './props.js';
import { Puffs, Flakes, buildSkid } from './fx.js';
import { rng, clamp, lerp, smoothstep, noise1 } from './util.js';

export function buildStage(renderer, drive) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 0.0001);   // active USE_FOG ; le vrai calcul est dans sky.js
  const sky = buildSky(); scene.add(sky);
  const lake = buildLake(); scene.add(lake);
  const lights = buildLights(); scene.add(lights.group);

  const waterClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.03)];
  const terrainMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: waterClip }));
  scene.add(buildTerrain(terrainMat));
  const po = (m, k) => { m.polygonOffset = true; m.polygonOffsetFactor = -k; m.polygonOffsetUnits = -k * 2; return m; };
  scene.add(buildRoad({
    shoulder: po(patch(new THREE.MeshLambertMaterial({ color: 0x9d9078 })), 1),
    asphalt: po(patch(new THREE.MeshPhongMaterial({ color: 0x77716a, specular: 0x554838, shininess: 10 })), 2),
    line: po(patch(new THREE.MeshLambertMaterial({ color: 0xe9e3d2 })), 3),
  }));

  // ------------------------------------------------------------ repères tirés de la simulation
  const T = drive.T;
  const st = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  const fwd = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(), tmp = new THREE.Vector3();
  const axes = (q) => { fwd.set(1, 0, 0).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q); right.set(0, 0, 1).applyQuaternion(q); };
  // instant où le nez touche la glissière
  const hit = { T: T.exit - 0.12, x: 0, z: 0, dirx: 0, dirz: -1, v: 16 };
  { const rd = { d: 0, side: 0 }; let prev = null;
    for (let t = T.react; t < T.exit + 0.3; t += 1 / 480) {
      drive.state(t, st); axes(st.quat); const bx = st.pos.x + fwd.x * 1.88, bz = st.pos.z + fwd.z * 1.88;
      nearestRoad(bx, bz, rd);
      if (rd.d >= FENCE_OFF - 0.08 && rd.side > 0) { hit.T = t; hit.x = bx; hit.z = bz; hit.v = st.v; if (prev) { const l = Math.hypot(st.pos.x - prev.x, st.pos.z - prev.z) || 1; hit.dirx = (st.pos.x - prev.x) / l; hit.dirz = (st.pos.z - prev.z) / l; } break; }
      prev = st.pos.clone();
    } }
  drive.state(T.rest + 1, st); axes(st.quat);
  const rest = { pos: st.pos.clone(), quat: st.quat.clone(), fwd: fwd.clone(), right: right.clone(), up: up.clone() };
  // sens du dernier mouvement → le pin est planté un peu plus loin
  drive.state(T.rest - 0.9, st);
  const lastDir = new THREE.Vector3(rest.pos.x - st.pos.x, 0, rest.pos.z - st.pos.z); if (lastDir.length() < 0.05) lastDir.set(0, 0, -1); lastDir.normalize();
  const tree = { x: rest.pos.x - 1.5, z: rest.pos.z - 14.5, ry: 0.6 };      // un pin parasol, à l'écart
  const Tdusk = T.rest + 62;                              // une heure plus tard (dernier plan)
  const strong = drive.events.filter((e) => e.s > 2.2 && e.T > T.exit + 0.6);
  const E1 = strong[0] ? strong[0].T : T.touch;          // premier vrai choc : la réception dans le champ

  // ------------------------------------------------------------ lavande écrasée
  const crushGrid = new Map(), CG = 0.5;
  for (let t = T.exit; t < T.rest + 0.2; t += 1 / 160) {
    drive.state(t, st); axes(st.quat);
    tmp.copy(st.pos).addScaledVector(up, 0.65);
    if (tmp.y - groundAt(tmp.x, tmp.z) > 1.2) continue;
    for (const o of [-1.25, 0, 1.25]) {
      const cx = tmp.x + fwd.x * o, cz = tmp.z + fwd.z * o;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        if (i * i + j * j > 5) continue;
        const k = (Math.floor(cx / CG) + i + 4096) * 8192 + (Math.floor(cz / CG) + j + 4096);
        if (!crushGrid.has(k)) crushGrid.set(k, t);
      }
    }
  }
  const crushTime = (x, z) => crushGrid.get((Math.floor(x / CG) + 4096) * 8192 + (Math.floor(z / CG) + 4096)) ?? 1e9;

  // ------------------------------------------------------------ végétation, décor
  const exclude = [{ x: tree.x, z: tree.z, r: 9 }, { x: rest.pos.x, z: rest.pos.z, r: 10 }];
  // couloir du regard : pas d'arbre entre la route et le lac à l'approche du virage
  for (let z = 20; z <= 118; z += 14) for (let x = -20; x >= -150; x -= 14) exclude.push({ x, z, r: 11 });
  const flora = buildFlora({ exclude, heroTree: tree }); scene.add(flora.group);
  const lavender = buildLavender(crushTime, (x, z) => x > -34 && x < 52 && z > -78 && z < 14); scene.add(lavender.group);
  scene.add(buildHouses([{ x: -150, z: 250, ry: 0.4 }, { x: 150, z: 560, ry: 2.0 }, { x: -260, z: -230, ry: 1.2 }, { x: 210, z: -40, ry: 2.6, s: 0.9 }]));
  const balloons = buildBalloons(); scene.add(balloons.group);
  const birds = buildBirds(); scene.add(birds.group);
  scene.add(buildClouds());
  const props = buildProps(hit); scene.add(props.group);

  // ------------------------------------------------------------ voiture et pièces détachables
  const car = buildCar(); scene.add(car.root); scene.add(car.driver);
  const loose = [];   // { obj, parent, home, rec, T }
  const R = rng(808);
  const detach = (obj, Trel, opt = {}) => {
    drive.state(Trel, st); axes(st.quat);
    const lp = obj.position.clone(), lq = obj.quaternion.clone();
    const wp = lp.clone().applyQuaternion(st.quat).add(st.pos), wq = st.quat.clone().multiply(lq);
    // vitesse du point d'attache = différence finie de la pose
    const s2 = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }; drive.state(Trel - 1 / 120, s2);
    const wp0 = lp.clone().applyQuaternion(s2.quat).add(s2.pos);
    const vel = wp.clone().sub(wp0).multiplyScalar(120).multiplyScalar(opt.keep ?? 0.9).add(new THREE.Vector3((R() - 0.5) * 3, (opt.up ?? 2) + R() * 2, (R() - 0.5) * 3));
    const ang = new THREE.Vector3((R() - 0.5) * 14, (R() - 0.5) * 8, (R() - 0.5) * 14);
    const rec = simDebris({ pos: wp, quat: wq, vel, ang, T0: Trel, duration: 9, ...opt });
    loose.push({ obj, parent: obj.parent, lp, lq, rec, T: Trel });
  };
  // les bagages partent quand la voiture bascule ; le pare-chocs à la réception
  let Tflip = E1;
  for (let t = T.exit; t < E1; t += 1 / 120) { drive.state(t, st); axes(st.quat); if (up.y < 0.25) { Tflip = t; break; } }
  detach(car.luggage[0], Math.min(Tflip, E1 - 0.02), { radius: 0.3, thick: 0.13, flat: new THREE.Vector3(0, 1, 0), up: 0.5, keep: 0.96 });
  detach(car.luggage[1], Math.min(Tflip + 0.07, E1 - 0.01), { radius: 0.16, thick: 0.13, flat: new THREE.Vector3(0, 1, 0), up: 0.8, keep: 0.93, bounce: 0.45 });
  detach(car.bumperF, E1 + 0.01, { radius: 0.3, thick: 0.06, flat: new THREE.Vector3(0, 1, 0), up: 3.5, keep: 0.8 });

  // ------------------------------------------------------------ effets
  const puffs = new Puffs(1700), petals = new Flakes(5200), sparks = new Flakes(500, true);
  scene.add(puffs.mesh, petals.mesh, sparks.mesh);
  const DUST = [0.46, 0.39, 0.30], SMOKE = [0.62, 0.61, 0.60];
  const purple = () => { const r = R(); return r < 0.5 ? [0.36, 0.25, 0.62] : r < 0.85 ? [0.50, 0.38, 0.78] : [0.30, 0.42, 0.18]; };
  // a) fumée de pneus et traces au freinage
  const skidSamples = [];
  for (let t = T.react + 0.04; t < T.exit + 0.02; t += 1 / 200) {
    drive.state(t, st); axes(st.quat);
    const L = tmp.copy(st.pos).addScaledVector(fwd, CAR.axleR).addScaledVector(right, -CAR.track).clone(), Rr = tmp.copy(st.pos).addScaledVector(fwd, CAR.axleR).addScaledVector(right, CAR.track).clone();
    if (nearestRoad(Rr.x, Rr.z).d < SHOULDER + 0.2) skidSamples.push({ T: t, lx: L.x, ly: groundAt(L.x, L.z), lz: L.z, rx: Rr.x, ry: groundAt(Rr.x, Rr.z), rz: Rr.z, yaw: st.yaw ?? 0 });
    if (Math.round(t * 200) % 3 === 0) for (const w of [L, Rr]) puffs.add({ T: t, x: w.x, y: w.y + 0.1, z: w.z, vx: fwd.x * 3 + (R() - 0.5), vy: 0.6 + R() * 0.6, vz: fwd.z * 3 + (R() - 0.5), life: 0.6 + R() * 0.5, s0: 0.06, s1: 0.15 + R() * 0.14, color: SMOKE, rise: 0.5, wind: 0.4 });
  }
  const skid = buildSkid(skidSamples); scene.add(skid.mesh);
  // b) la glissière vole en éclats
  for (let i = 0; i < 90; i++) petals.add({ T: hit.T + R() * 0.05, x: hit.x + (R() - 0.5) * 2.2, y: groundAt(hit.x, hit.z) + 0.3 + R() * 0.7, z: hit.z + (R() - 0.5) * 2.2, vx: hit.dirx * hit.v * (0.3 + 0.8 * R()) + (R() - 0.5) * 6, vy: 1 + R() * 6, vz: hit.dirz * hit.v * (0.3 + 0.8 * R()) + (R() - 0.5) * 6, k: 1.1 + R(), size: 0.05 + R() * 0.12, color: [0.50 + 0.2 * R(), 0.38 + 0.12 * R(), 0.24], spin: 14 });
  for (let i = 0; i < 7; i++) puffs.add({ T: hit.T + R() * 0.12, x: hit.x + (R() - 0.5) * 2.4, y: groundAt(hit.x, hit.z) + 0.2 + R() * 0.5, z: hit.z + (R() - 0.5) * 2.4, vx: hit.dirx * 6 * R() + (R() - 0.5) * 3, vy: 0.5 + R() * 2, vz: hit.dirz * 6 * R() + (R() - 0.5) * 3, life: 0.9 + R() * 0.7, s0: 0.1, s1: 0.2 + R() * 0.22, color: DUST });
  // c) chaque choc au sol : poussière, terre, pétales, éclats de verre
  drive.events.forEach((e, n) => {
    const gy = groundAt(e.x, e.z), k = Math.min(e.s, 8);
    drive.state(e.T, st);
    const vx = (st.pos.x - drive.state(e.T - 0.02, { pos: tmp, quat: new THREE.Quaternion() }).pos.x) / 0.02, vz = (st.pos.z - tmp.z) / 0.02;
    const early = e.T < T.exit + 0.6 ? 0.45 : 1;     // sur la crête : juste un peu de terre
    for (let i = 0; i < (4 + k * 1.6) * early; i++) { const a = R() * 6.28, sp = 1 + R() * 3.0; puffs.add({ T: e.T + R() * 0.06, x: e.x + Math.cos(a) * 0.6, y: gy + 0.15 + R() * 0.3, z: e.z + Math.sin(a) * 0.6, vx: Math.cos(a) * sp + vx * 0.3, vy: 0.8 + R() * 2.0, vz: Math.sin(a) * sp + vz * 0.3, life: (1.3 + R() * 1.1) * (early < 1 ? 0.6 : 1), s0: 0.12, s1: (0.22 + R() * 0.3 + k * 0.02) * (early < 1 ? 0.7 : 1), color: DUST.map((c) => c * (0.85 + 0.3 * R())), rise: 0.25 }); }
    if (fieldMask(e.x, e.z) < 0.5) return;
    for (let i = 0; i < 50 + k * 36; i++) { const a = R() * 6.28, sp = 1 + R() * 5.5; petals.add({ T: e.T + R() * 0.05, x: e.x + Math.cos(a) * R() * 1.3, y: gy + 0.2 + R() * 0.5, z: e.z + Math.sin(a) * R() * 1.3, vx: Math.cos(a) * sp + vx * (0.2 + 0.5 * R()), vy: 2.5 + R() * (4 + k * 0.7), vz: Math.sin(a) * sp + vz * (0.2 + 0.5 * R()), k: 2.2 + R() * 2.2, size: 0.05 + R() * 0.07, color: purple(), spin: 8 + R() * 8, flut: 0.12 }); }
    for (let i = 0; i < 14 + k * 5; i++) { const a = R() * 6.28, sp = 1 + R() * 5; petals.add({ T: e.T + R() * 0.04, x: e.x + Math.cos(a) * R(), y: gy + 0.15, z: e.z + Math.sin(a) * R(), vx: Math.cos(a) * sp + vx * 0.4, vy: 2 + R() * 6, vz: Math.sin(a) * sp + vz * 0.4, k: 0.5 + R() * 0.5, size: 0.06 + R() * 0.12, color: [0.42 + 0.1 * R(), 0.33 + 0.08 * R(), 0.22], spin: 12 }); }
    if (n < 3 && e.s > 2.2) for (let i = 0; i < 90; i++) { const a = R() * 6.28, sp = 1 + R() * 5; sparks.add({ T: e.T + R() * 0.04, x: e.x + Math.cos(a) * R() * 0.8, y: e.y + 0.3 + R() * 0.6, z: e.z + Math.sin(a) * R() * 0.8, vx: Math.cos(a) * sp + vx * 0.6, vy: 1.5 + R() * 5.5, vz: Math.sin(a) * sp + vz * 0.6, k: 0.7 + R() * 0.6, size: 0.035 + R() * 0.05, color: [5 + 6 * R(), 4.4 + 4 * R(), 3.2 + 2 * R()], spin: 20, vanish: 0.2 + R() * 2.5 }); }
  });
  // d) sillage tant que la voiture laboure le champ
  for (let t = E1; t < T.rest; t += 1 / 36) {
    drive.state(t, st); if (st.v < 1.2) continue; axes(st.quat);
    tmp.copy(st.pos).addScaledVector(up, 0.6); const gy = groundAt(tmp.x, tmp.z); if (tmp.y - gy > 1.3) continue;
    puffs.add({ T: t, x: tmp.x + (R() - 0.5) * 1.6, y: gy + 0.2, z: tmp.z + (R() - 0.5) * 1.6, vx: (R() - 0.5) * 2, vy: 0.5 + R(), vz: (R() - 0.5) * 2, life: 1.1 + R() * 1.0, s0: 0.1, s1: 0.18 + R() * 0.24, color: DUST.map((c) => c * (0.85 + 0.3 * R())), rise: 0.2 });
    for (let i = 0; i < 7; i++) petals.add({ T: t + R() * 0.03, x: tmp.x + (R() - 0.5) * 2.4, y: gy + 0.2 + R() * 0.4, z: tmp.z + (R() - 0.5) * 2.4, vx: (R() - 0.5) * 5, vy: 1.5 + R() * 4, vz: (R() - 0.5) * 5, k: 2.4 + R() * 2, size: 0.05 + R() * 0.06, color: purple(), spin: 8 + R() * 8, flut: 0.12 });
  }
  // e) le radiateur fume : d'abord de la vapeur, puis un mince filet qui monte droit
  const nose = new THREE.Vector3(1.25, 0.86, 0.05).applyQuaternion(rest.quat).add(rest.pos);
  for (let t = T.rest - 0.25; t < T.rest + 110; t += t < T.rest + 12 ? 0.085 : 0.16) {
    const late = smoothstep(T.rest + 6, T.rest + 30, t), g = 0.86 - 0.22 * late + 0.08 * R();
    puffs.add({ T: t, x: nose.x + (R() - 0.5) * 0.4, y: nose.y, z: nose.z + (R() - 0.5) * 0.4, vx: (R() - 0.5) * 0.6, vy: 1.4 + R() * 0.8, vz: (R() - 0.5) * 0.6, k: 0.9, life: lerp(2.6, 7.5, late) + R(), s0: 0.07, s1: lerp(0.30, 0.55, late) + R() * 0.15, color: [g * 0.8, g * 0.8, g * 0.82], rise: lerp(0.9, 1.5, late), wind: 0.28 });
  }
  puffs.finish(); petals.finish(); sparks.finish();

  // ------------------------------------------------------------ environnement réfléchi
  const pmrem = new THREE.PMREMGenerator(renderer);
  const bakeEnv = () => { const es = new THREE.Scene(); const s2 = buildSky(); s2.material.uniforms.uEnv.value = 1; es.add(s2); const rt = pmrem.fromScene(es, 0, 0.1, 100); s2.geometry.dispose(); s2.material.dispose(); return rt.texture; };
  const envGold = bakeEnv(); G.uDusk.value = 1; const envDusk = bakeEnv(); G.uDusk.value = 0;
  scene.environment = envGold;

  // ------------------------------------------------------------ mise à l'instant T
  const s0 = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  const damageAt = (t) => { let d = 0; for (const e of strong) d += smoothstep(0, 0.07, t - e.T) * clamp(e.s / 9, 0.18, 0.55); return Math.min(1, d); };
  // distance parcourue par les roues (angle de rotation)
  const wheelAngle = (t) => {
    if (t < T.free) return (drive.P.v0 ?? 21) * t / CAR.wheelR;
    let a = 21 * T.free / CAR.wheelR; // intégration grossière ensuite : la vitesse décroît
    const dt = 1 / 60; for (let u = T.free; u < Math.min(t, T.exit + 2.5); u += dt) { const v = drive.state(u, s0).v, lock = u > T.react && u < T.exit ? 0.25 : 1, air = u > T.exit ? Math.exp(-(u - T.exit) * 1.4) : 1; a += (v * lock * air * dt) / CAR.wheelR; }
    return a;
  };
  let pov = false;
  function setWorld(Tw, opt = {}) {
    G.uWorldTime.value = Tw; G.uTime.value = Tw;
    const s = drive.state(Tw, st);
    car.root.position.copy(s.pos); car.root.quaternion.copy(s.quat);
    const wa = wheelAngle(Tw);
    for (const w of car.wheels) { w.spin.rotation.z = -wa; w.steer.rotation.y = w.front ? (s.steer || 0) : 0; }
    const dmg = damageAt(Tw); car.setDamage(dmg);
    // capot : saute au premier choc (ressort amorti)
    const ah = Tw - E1; car.hoodPivot.rotation.z = ah > 0 ? 0.62 * (1 - Math.exp(-ah * 9) * Math.cos(ah * 16)) : 0;
    // feux : stop au freinage, détresse une fois arrêtée
    const blinkOn = Tw > T.rest + 1.2 ? (Math.floor((Tw - T.rest) * 2.6) % 2 === 0 ? 1 : 0) : 0;
    car.setLights({ head: opt.dusk ? 0.5 : 0.03, tail: 0.32 * (s.braking || 0) * (Tw < E1 ? 1 : 0) + (opt.dusk ? 0.1 : 0.02), blink: blinkOn });
    for (const l of loose) {
      if (Tw < l.T) { if (l.obj.parent !== l.parent) l.parent.add(l.obj); l.obj.position.copy(l.lp); l.obj.quaternion.copy(l.lq); l.obj.userData.gone = false; }
      else { if (l.obj.parent !== scene) scene.add(l.obj); applyDebris(l.rec, Tw, l.obj); l.obj.userData.gone = true; l.obj.visible = true; }
    }
    if (pov !== !!opt.pov) { pov = !!opt.pov; car.setPOV(pov); }
    if (pov) {
      // le volant suit la direction ; le sachet de lavande se balance
      const wr = -(s.steer || 0) * 2.4 + 0.035 * noise1(Tw * 1.3, 8) + (opt.wheel || 0);
      car.wheelPivot.userData.rim.rotation.x = wr; car.wheelPivot.userData.hand.rotation.x = 0.42 + wr;
      car.charm.rotation.x = 0.10 * noise1(Tw * 1.1, 4) + (s.roll || 0) * 2 - 0.35 * (s.braking || 0) * 0; car.charm.rotation.z = 0.08 * noise1(Tw * 0.9, 6) + 0.5 * (s.braking || 0);
    }
    props.update(Tw); puffs.update(Tw); petals.update(Tw); sparks.update(Tw); skid.update(Tw); balloons.update(Tw);
    birds.mat.uniforms.uFlockTime.value = Tw;
    // le vol passe deux fois : au-dessus du lac au début, près du soleil le soir
    if (Tw < 40) { birds.group.position.set(-205 + 1.5 * Tw, 71 + 0.4 * Tw, 392 - 12.5 * Tw); birds.group.rotation.y = 0.12; }
    else { const a = Tw - Tdusk; birds.group.position.set(-180 - 1.0 * a, 72.5 - 0.4 * a, -88 + 10.5 * a); birds.group.rotation.y = Math.PI + 0.1; }
    // le conducteur, debout près de l'épave, au tout dernier plan
    car.driver.visible = !!opt.driver;
    if (opt.driver) { tmp.copy(rest.pos).addScaledVector(rest.right, -2.3).addScaledVector(rest.fwd, 0.9); car.driver.position.set(tmp.x, heightAt(tmp.x, tmp.z), tmp.z); car.driver.rotation.y = Math.PI; }
    scene.environment = opt.dusk > 0.5 ? envDusk : envGold;
    return s;
  }
  // dégage la lavande autour d'un point (emplacements de caméra)
  function clearAround(x, z, r) {
    const m4 = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), p = new THREE.Vector3();
    for (const mesh of lavender.group.children) {
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m4); p.setFromMatrixPosition(m4); if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) mesh.setMatrixAt(i, zero); }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  return { scene, lights, car, drive, setWorld, clearAround, rest, tree, hit, E1, Tdusk, strong, balloons, birds, stats: { ...flora.count, lavender: lavender.count, puffs: puffs.list.length, petals: petals.list.length, sparks: sparks.list.length, debris: props.debris.length } };
}
