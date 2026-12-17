// BOLIDE — entry point. Builds the world, then either plays in real time or waits for the
// capture tool to request frames one by one. Every state is a pure function of time.
import * as THREE from 'three';
import { createSky } from './world/sky.js';
import { createTerrain } from './world/terrain.js';
import { createRoad, RETRO_UNIFORMS } from './world/road.js';
import { createVegetation, createRoadside } from './world/props.js';
import { SKY_UNIFORMS } from './world/fog.js';
import { Post } from './post/post.js';
import { createCar, CAR } from './car/model.js';
import { simulate, Track } from './car/sim.js';
import { createMeteor, METEOR } from './fx/meteor.js';
import { createDust, buildDustMesh, DUST_UNIFORMS } from './fx/dust.js';
import { createShards, createHubcap, createSkidMarks, createBeam } from './fx/debris.js';
import { SHOTS, shotAt, storyTime, filmTime, FPS, DURATION, EVENTS, hazardLevel } from './timeline.js';
import { makeTitleCanvas } from './title.js';
import { smoothstep, clamp, lerp } from './lib/rng.js';

const params = new URLSearchParams(location.search);
const W = 1920, H = 1080, BAR = 140;
const hud = document.getElementById('hud');
const say = (t) => { if (hud) hud.textContent = t; };

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.autoClear = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = true;
renderer.toneMapping = THREE.NoToneMapping;

const post = new Post(renderer, { width: W, height: H, bar: BAR });
const sky = createSky(renderer);
const scene = new THREE.Scene();
scene.environment = sky.envMap;

// ---------------------------------------------------------------- world ---
say('terrain…');
const terrain = createTerrain(); scene.add(terrain.group);
const road = createRoad(); scene.add(road.mesh);
const veg = createVegetation(); scene.add(veg.group);
const roadside = createRoadside(); scene.add(roadside.group);

const hemi = new THREE.HemisphereLight(new THREE.Color(0.32, 0.45, 0.85), new THREE.Color(0.10, 0.075, 0.06), 0.30);
scene.add(hemi);
const twilight = new THREE.DirectionalLight(new THREE.Color(1.0, 0.50, 0.42), 0.16);
{ const sd = SKY_UNIFORMS.uSunDir.value; twilight.position.set(sd.x, 0.12, sd.z).normalize().multiplyScalar(500); }
scene.add(twilight, twilight.target);

// ---------------------------------------------------------------- car -----
say('simulation…');
const car = createCar();
scene.add(car.root);
const sim = simulate();
const track = new Track(sim);
window.SIM = sim;

const meteor = createMeteor();
sky.skyScene.add(meteor.group);
scene.add(meteor.light, meteor.light.target);

// ---------------------------------------------------------------- fx ------
const rest = track.sample(DURATION);
const restQ = new THREE.Quaternion(rest.q[0], rest.q[1], rest.q[2], rest.q[3]);
const toWorld = (lx, ly, lz) => new THREE.Vector3(lx - CAR.com.x, ly - CAR.com.y, lz - CAR.com.z).applyQuaternion(restQ).add(new THREE.Vector3(...rest.p));
const steamSrc = toWorld(1.7, 0.45, 0.0);
const dust = buildDustMesh(createDust(sim), steamSrc);
dust.mesh.layers.set(1);
scene.add(dust.mesh);
const shards = createShards(track, [{ t: 16.98, n: 90 }, { t: 17.37, n: 140 }]);
scene.add(shards.mesh);
const skid = createSkidMarks(sim);
scene.add(skid.mesh);
// the hubcap leaves the front right wheel when it digs in
const hubT = 16.93;
const hubSt = track.sample(hubT);
const hubQ = new THREE.Quaternion(...hubSt.q);
const hubP = new THREE.Vector3(CAR.wheelX - CAR.com.x, CAR.rideY - CAR.com.y, CAR.wheelZ + 0.12 - CAR.com.z).applyQuaternion(hubQ).add(new THREE.Vector3(...hubSt.p));
const hubV = track.velocity(hubT);
const hubcap = createHubcap(car.hubGeometry, car.M.chrome, {
  t0: hubT, p0: [hubP.x, hubP.y, hubP.z], v0: [hubV[0] * 0.55 + 1.5, 2.6, hubV[2] * 0.55 + 1.0], flight: 0.62,
  c: [-17.2, -3.6], rad0: 3.2, rad1: 2.1, arc0: 3.6, arc1: 1.3, roll: 2.6, spin0: 18, wobble: 2.7, restYaw: 0.4,
});
scene.add(hubcap.group);
const beams = [createBeam(), createBeam()];
beams.forEach((b, i) => {
  b.mesh.position.set(CAR.X1 + 0.03, 0.565, (i ? 1 : -1) * 0.66);
  b.mesh.rotation.set(0, (i ? -1 : 1) * 0.03, -0.035);
  b.mesh.layers.set(1);
  car.body.add(b.mesh);
});

// title
const titleTex = new THREE.CanvasTexture(makeTitleCanvas(W, H));
titleTex.flipY = true;
post.finalMat.uniforms.tTitle.value = titleTex;

const camera = new THREE.PerspectiveCamera(35, post.RW / post.RH, 0.25, 22000);

// ------------------------------------------------------------- update -----
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const firstImpact = EVENTS.headlightBreak;
function flicker(s, a, b, seed) {
  if (s < a || s > b) return 1;
  const x = Math.sin(s * 97 + seed) * Math.sin(s * 41.3 + seed * 2) + Math.sin(s * 13.7);
  return x > 0.2 ? 1 : 0.15;
}

function update(f) {
  const s = storyTime(f);
  const shot = shotAt(f);
  const st = track.sample(s);
  // car pose
  car.root.position.set(st.p[0], st.p[1], st.p[2]);
  car.root.quaternion.set(st.q[0], st.q[1], st.q[2], st.q[3]);
  car.wheels.forEach((w, i) => {
    w.mount.position.y = w.baseY + st.comp[i] - 0.02;
    w.steer.rotation.y = w.front ? st.steer : 0;
    w.spin.rotation.z = -st.spin[i];
  });
  car.wheels[1].hub.visible = s < hubT;

  // damage
  const dmg = smoothstep(16.9, 17.45, s) * 0.6 + smoothstep(18.7, 18.95, s) * 0.4;
  car.M.U.uDamage.value = dmg;
  car.M.U.uCrush.value = smoothstep(17.33, 17.42, s) * 0.55 + smoothstep(18.8, 18.92, s) * 0.3;
  car.M.U.uBroken.value = smoothstep(16.95, 17.0, s);

  // lights
  const brake = st.brake;
  const crashed = s > firstImpact;
  const fl = flicker(s, 16.95, 18.9, 1.7);
  const headL = (crashed ? 0 : 1) * flicker(s, 16.95, 17.4, 3.1);
  const headR = crashed ? 0.75 * fl : flicker(s, 16.95, 17.4, 0.4);
  const HI = 950;
  car.headSpots[0].intensity = HI * headL;
  car.headSpots[1].intensity = HI * headR;
  car.M.headLamp.emissiveIntensity = (crashed ? 8 : 55) * Math.max(headL, headR); // one shared material: approximated
  car.headlights[0].material = headL > 0.5 ? car.M.headLamp : car.M.black;
  car.headlights[1].material = headR > 0.1 ? car.M.headLamp : car.M.black;
  const tail = crashed ? 0 : (1 + 2.2 * brake) * flicker(s, 16.95, 17.4, 5.2);
  car.M.tailLamp.emissiveIntensity = 4 * tail;
  car.rearGlow.intensity = 0.6 * tail;
  const hz = hazardLevel(s);
  car.M.ambLampF.emissiveIntensity = 110 * hz;
  car.M.ambLampR.emissiveIntensity = 110 * hz;
  car.hazardGlow.intensity = 22 * hz;
  const interior = !!shot.interior;
  car.M.gauge.emissiveIntensity = crashed ? 0 : 0.5;
  car.cabinGlow.intensity = interior ? 0.12 : 0;
  car.M.U.uGlassMode.value = interior ? 1 : 0;
  car.innerMesh.visible = interior;
  car.cabin.visible = interior;
  // driver animation
  const look = smoothstep(EVENTS.lookUp[0], EVENTS.lookUp[1], s) * (1 - smoothstep(14.3, 14.7, s));
  car.headPivot.rotation.set(0, 0.25 * look, 0.30 * look);
  car.headPivot.position.set(-0.46 + 0.16 * look, 1.05 + 0.02 * look, -0.38 + 0.03 * look);
  car.wheelRing.rotation.x = -st.steer * 12;
  const lat = (track.velocity(s + 0.05)[2] - track.velocity(s - 0.05)[2]) * 0.5;
  car.charmPivot.rotation.x = 0.13 * Math.sin(s * 2 * Math.PI * 1.25 + 0.4) * Math.exp(-((s - 7) % 50) * 0.02) + clamp(lat * 0.04, -0.4, 0.4);
  car.charmPivot.rotation.z = 0.06 * Math.sin(s * 5.1);

  // beams: visible haze (stronger in the dust after the crash)
  // no haze cones while the car tumbles (they read as a ghost box around the body), back for the aftermath
  const tumble = smoothstep(16.85, 16.95, s) * (1 - smoothstep(19.3, 19.9, s));
  const haze = (0.05 + 0.32 * smoothstep(16.9, 17.6, s) * (1 - 0.45 * smoothstep(22, 30, s))) * (1 - tumble);
  beams[0].mat.uniforms.uI.value = 0.6 * haze * headL;
  beams[1].mat.uniforms.uI.value = 0.6 * haze * headR;
  beams.forEach((b) => (b.mat.uniforms.uT.value = s));

  // retro-reflection reference: headlight midpoint & direction
  const fwd = tmpV.set(1, 0, 0).applyQuaternion(car.root.quaternion).clone();
  const hp = new THREE.Vector3(CAR.X1 - CAR.com.x, 0.565 - CAR.com.y, 0).applyQuaternion(car.root.quaternion).add(car.root.position);
  RETRO_UNIFORMS.uHeadPos.value.copy(hp);
  RETRO_UNIFORMS.uHeadDir.value.copy(fwd);
  RETRO_UNIFORMS.uHeadOn.value = crashed ? 0 : 1;
  updateReflectors(hp, fwd, crashed ? 0 : 1);

  // meteor, sky flash, its light
  const ms = meteor.update(s, camera.quaternion, THREE.MathUtils.degToRad(camera.fov) / post.RH);
  const b = ms.b;
  SKY_UNIFORMS.uFlash.value = b * 0.15;
  SKY_UNIFORMS.uFlashDir.value.copy(ms.dir);
  const sh = shot.shadow || { size: 80, ahead: 0 };
  const center = sh.center ? new THREE.Vector3(...sh.center) : car.root.position.clone().addScaledVector(fwd, sh.ahead || 0);
  meteor.light.intensity = b * 0.35;
  meteor.light.position.copy(center).addScaledVector(ms.dir, 400);
  meteor.light.target.position.copy(center);
  const sc = meteor.light.shadow.camera;
  sc.left = -sh.size / 2; sc.right = sh.size / 2; sc.top = sh.size / 2; sc.bottom = -sh.size / 2; sc.updateProjectionMatrix();
  meteor.light.castShadow = b > 0.02;
  hemi.intensity = 0.30 + b * 0.015;

  // dust
  const D = DUST_UNIFORMS;
  D.uT.value = s;
  const lampW = (i) => new THREE.Vector3(CAR.X1 - CAR.com.x, 0.565 - CAR.com.y, (i ? 1 : -1) * 0.66 - CAR.com.z).applyQuaternion(car.root.quaternion).add(car.root.position);
  D.uHeadP0.value.copy(lampW(0)); D.uHeadD0.value.copy(fwd); D.uHeadI0.value = 40 * headL;
  D.uHeadP1.value.copy(lampW(1)); D.uHeadD1.value.copy(fwd); D.uHeadI1.value = 40 * headR;
  D.uMetDir.value.copy(ms.dir); D.uMetI.value = b;
  D.uCarP.value.copy(car.root.position); D.uClear.value = shot.name === 'accident' ? 1 : 0;
  D.uHazP.value.copy(car.root.position); D.uHazI.value = hz * 3.0;
  D.uTailP.value.copy(new THREE.Vector3(CAR.X0 - 0.4 - CAR.com.x, 0.6 - CAR.com.y, 0).applyQuaternion(car.root.quaternion).add(car.root.position)); D.uTailI.value = tail * 0.4;
  skid.uniforms.uT.value = s;
  shards.update(s);
  hubcap.update(s);

  // camera
  const ctx = { s, track, car: st, lookUp: look };
  const info = shot.camera(camera, f, ctx);
  camera.near = info.near; camera.far = info.far;
  return { s, shot, info, b };
}

// reflectors on the delineator posts light up when the beams sweep across them
const reflColor = new THREE.Color();
function updateReflectors(hp, fwd, on) {
  const posts = roadside.posts;
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    const dx = p.x - hp.x, dy = p.y + 0.92 - hp.y, dz = p.z - hp.z;
    const d = Math.hypot(dx, dy, dz);
    const c = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d;
    const beam = smoothstep(0.80, 0.97, c);
    // observation angle term: camera close to the lamps
    const cx = camera.position.x - p.x, cy = camera.position.y - p.y - 0.92, cz = camera.position.z - p.z;
    const cl = Math.hypot(cx, cy, cz);
    const obs = Math.max(0, (-dx * cx - dy * cy - dz * cz) / (d * cl));
    const k = on * beam * Math.pow(obs, 40) * 3500 / (d * d + 4);
    reflColor.setRGB(k * 1.0, k * 0.92, k * 0.85);
    roadside.reflIM.setColorAt(i, reflColor);
  }
  roadside.reflIM.instanceColor.needsUpdate = true;
}

// ------------------------------------------------------------- render -----
function renderView(cam, s, jx, jy) {
  cam.aspect = post.RW / post.RH;
  cam.updateProjectionMatrix();
  cam.setViewOffset(post.RW, post.RH, jx, jy, post.RW, post.RH);
  cam.updateMatrixWorld();
  const sc = sky.skyCamera;
  sc.position.set(0, 0, 0);
  sc.quaternion.copy(cam.quaternion);
  sc.updateMatrixWorld();
  sc.projectionMatrix.copy(cam.projectionMatrix);
  sc.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
  sky.uniforms.uPixelAngle.value = THREE.MathUtils.degToRad(cam.fov) / post.RH;
  sky.uniforms.uTime.value = s;
  renderer.setRenderTarget(post.sceneRT);
  renderer.setClearColor(0x000000, 1);
  renderer.clear(true, true, true);
  // 1. opaque world (casts the shadows)  2. sky where nothing was drawn  3. glows, dust, beams
  cam.layers.set(0);
  renderer.shadowMap.autoUpdate = true;
  renderer.render(scene, cam);
  renderer.render(sky.skyScene, sc);
  cam.layers.set(1);
  renderer.shadowMap.autoUpdate = false;
  renderer.render(scene, cam);
  renderer.shadowMap.autoUpdate = true;
  cam.layers.set(0);
}

const GOLD = Math.PI * (3 - Math.sqrt(5));
function gradeFor(f, b, shot) {
  const g = { ...shot.grade };
  const fadeIn = smoothstep(EVENTS.fadeIn[0], EVENTS.fadeIn[1], f);
  const fadeOut = 1 - smoothstep(EVENTS.fadeOut[0], EVENTS.fadeOut[1], f);
  g.fade = fadeIn * fadeOut;
  // the burst: a white-out on the film itself
  g.flashWhite = clamp((b - 6) / 30, 0, 0.32);
  g.titleA = new THREE.Vector2(smoothstep(EVENTS.titleIn, EVENTS.titleIn + 0.9, f), smoothstep(EVENTS.defIn, EVENTS.defIn + 0.9, f));
  return g;
}

async function renderFrame(fi, opts = {}) {
  const N = Math.max(1, opts.sub || 1);
  const f = fi / FPS;
  const shot = shotAt(f);
  post.beginAccum();
  let last = null;
  for (let k = 0; k < N; k++) {
    const shutter = 0.5;
    const ff = clamp(f + ((k + 0.5) / N - 0.5) * shutter / FPS * (N > 1 ? 1 : 0), shot.f0, shot.f1 - 1e-4);
    last = update(ff);
    // sub-pixel jitter + thin-lens depth of field
    let jx = 0, jy = 0;
    if (N > 1) {
      const r = Math.sqrt((k + 0.5) / N), a = k * GOLD;
      jx = (((k * 0.618034) % 1) - 0.5) * 0.9; jy = (((k * 0.754877) % 1) - 0.5) * 0.9;
      const ap = (last.info.aperture || 0) * (opts.dof ?? 1);
      if (ap > 0) {
        const ox = Math.cos(a) * r * ap, oy = Math.sin(a) * r * ap;
        camera.translateX(ox); camera.translateY(oy);
        const focal = (post.RH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        jx += -ox / last.info.focus * focal; jy += oy / last.info.focus * focal;
      }
    }
    renderView(camera, last.s, jx, jy);
    post.accumulate(1 / N);
  }
  const g = gradeFor(f, last.b, shot);
  g.frame = fi;
  post.finish(g);
  return { shot: shot.name, s: last.s };
}

// ------------------------------------------------------------- driver -----
window.BOLIDE = { renderFrame, FPS, DURATION, frames: DURATION * FPS, ready: true, storyTime, filmTime, SHOTS, sim,
  dbg: { scene, renderer, terrain, road, veg, roadside, car, dust, shards, skid, hubcap, meteor, sky, post, beams, camera } };
say('prêt');
if (params.has('frame')) {
  // preview a single frame: ?frame=123&sub=4
  renderFrame(+params.get('frame'), { sub: +(params.get('sub') || 1) });
} else if (params.has('play')) {
  const t0 = performance.now() - (+(params.get('t') || 0)) * 1000;
  const loop = () => {
    const f = ((performance.now() - t0) / 1000) % DURATION;
    renderFrame(Math.floor(f * FPS), { sub: 1 });
    say(`${f.toFixed(2)} s — ${shotAt(f).name}`);
    requestAnimationFrame(loop);
  };
  loop();
}
