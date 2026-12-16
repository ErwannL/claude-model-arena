// main.js — assembles the film. window.film.frame(i) renders frame i (0..899) deterministically.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as W from './world.js';
import { makeSky, buildTerrain, buildForest, buildRocks, buildGrass, buildRoad, railPose } from './env.js';
import { buildCar, GROUND } from './car.js';
import { buildDeer } from './deer.js';
import { Emitter, makeDust, makeSparks, makeShards, makeMist } from './fx.js';
import { LOOKS } from './looks.js';
import { buildShots } from './shots.js';
import { buildWarp } from './timeline.js';

const FPS = 30, DURATION = 30;
const q = new URLSearchParams(location.search);
const WIDTH = +(q.get('w') || 1920), HEIGHT = +(q.get('h') || 1080);

const state = { ready: false };
window.film = state;

async function init() {
  const sim = await (await fetch('sim.json')).json();
  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(WIDTH, HEIGHT, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, WIDTH / HEIGHT, 0.08, 20000);
  scene.add(camera);

  // ---------- world ----------
  const sky = makeSky(); scene.add(sky);
  const terrain = buildTerrain(); scene.add(terrain);
  const forest = buildForest(); scene.add(forest);
  const rocks = buildRocks(); scene.add(rocks);
  const roadMesh = buildRoad(); scene.add(roadMesh);
  const grass = buildGrass(-8, 20000); scene.add(grass);
  const grass2 = buildGrass(-200, 16000, 170); scene.add(grass2);

  // ---------- guard rail ----------
  const railPieces = [];
  function railGeometry() {
    const rail = new THREE.BoxGeometry(4.04, 0.32, 0.035);
    const r1 = new THREE.BoxGeometry(4.04, 0.045, 0.07); r1.translate(0, 0.075, -0.02);
    const r2 = new THREE.BoxGeometry(4.04, 0.045, 0.07); r2.translate(0, -0.075, -0.02);
    const post = new THREE.BoxGeometry(0.12, 0.95, 0.09); post.translate(-1.9, -0.28, 0.1);
    const sp = new THREE.BoxGeometry(0.08, 0.2, 0.1); sp.translate(-1.9, 0, 0.055);
    const col = (g, r, gg, b) => { g = g.toNonIndexed(); const n = g.attributes.position.count; const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; };
    return mergeGeometries([col(rail, 0.5, 0.52, 0.55), col(r1, 0.47, 0.5, 0.53), col(r2, 0.47, 0.5, 0.53), col(post, 0.3, 0.32, 0.34), col(sp, 0.3, 0.32, 0.34)]);
  }
  const rgeo = railGeometry();
  const rmat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.62 });
  const dummy = new THREE.Object3D();
  const RW0 = -60, RW1 = 60;
  const windowRails = [];
  for (let s = RW0; s < RW1; s += 4) { const m = new THREE.Mesh(rgeo, rmat); m.castShadow = true; const p = railPose(s); m.position.set(p.x, p.y, p.z); m.rotation.set(0, p.yaw, 0); scene.add(m); windowRails.push(m); }
  {
    const poses = [];
    for (let s = -440; s < RW0; s += 4) poses.push(railPose(s));
    for (let s = RW1; s < 240; s += 4) poses.push(railPose(s));
    const im = new THREE.InstancedMesh(rgeo, rmat, poses.length); im.castShadow = true;
    poses.forEach((p, i) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
    im.frustumCulled = false; scene.add(im);
    // orange reflectors on every 4th post
    const refl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.1, 0.16), new THREE.MeshStandardMaterial({ color: 0xff9a2a, emissive: 0xff6a00, emissiveIntensity: 0.6, roughness: 0.3 }), Math.ceil(poses.length / 4) + 40);
    let k = 0;
    for (let s = -440; s < 240; s += 16) { if (s >= RW0 && s < RW1) continue; const p = W.roadPoint(s - 1.9 + 2, W.RAIL_D - 0.0); const r = W.roadAt(s + 0.1); dummy.position.set(p.x + r.rx * 0.08, p.y + 0.88, p.z + r.rz * 0.08); dummy.rotation.set(0, -Math.atan2(r.tz, r.tx), 0); dummy.updateMatrix(); refl.setMatrixAt(k++, dummy.matrix); }
    refl.count = k; refl.frustumCulled = false; scene.add(refl);
  }

  // ---------- car, deer ----------
  const car = buildCar(); scene.add(car.root);
  // loose wheel
  const looseWheel = new THREE.Group(); {
    const tire = car.wheels[0].spin.clone(true); looseWheel.add(tire); scene.add(looseWheel); looseWheel.visible = false;
  }
  const deer = buildDeer(); scene.add(deer.root);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.6); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.0); sun.castShadow = true;
  sun.shadow.mapSize.set(3072, 3072); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);
  const moonFill = new THREE.DirectionalLight(0x8fb0ff, 0.0); scene.add(moonFill);

  // ---------- environment maps per look ----------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  const skyCopy = makeSky(); skyScene.add(skyCopy);
  function applyLookToSky(S, look) {
    const u = S.material.uniforms;
    u.uZenith.value.set(look.zenith); u.uMid.value.set(look.mid); u.uHorizon.value.set(look.horizon); u.uGround.value.set(look.fog);
    u.uSunDir.value.copy(new THREE.Vector3(...look.sunDir).normalize()); u.uSunCol.value.set(look.sunCol); u.uSunGlow.value = look.sunGlow; u.uSunDisc.value = look.sunDisc;
    u.uStars.value = look.stars; u.uCloudLit.value.set(look.cloudLit); u.uCloudShade.value.set(look.cloudShade); u.uCloudAmt.value = look.cloudAmt;
    u.uMoonDir.value.copy(new THREE.Vector3(...look.moonDir).normalize()); u.uMoon.value = look.moon;
  }
  for (const key of Object.keys(LOOKS)) { applyLookToSky(skyCopy, LOOKS[key]); LOOKS[key].env = pmrem.fromScene(skyScene, 0.02, 1, 20000).texture; }

  scene.fog = new THREE.FogExp2(0x888888, 0.001);

  // ---------- time ----------
  const warp = buildWarp(sim);
  const T = { dt: sim.postDt, t0: sim.tFree, n: sim.car.length };
  const preArr = sim.pre; // [t,x,z,psi,v,delta,yc,a] @120Hz
  const preLast = sim.preLast;
  const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpE = new THREE.Euler();

  function preAt(t) {
    const f = t * 120; const i = Math.min(preArr.length - 2, Math.max(0, Math.floor(f))); const u = Math.min(1, f - i);
    const a = preArr[i], b = preArr[i + 1];
    const L = (k) => a[k] + (b[k] - a[k]) * u;
    return { x: L(1), z: L(2), psi: L(3), v: L(4), delta: L(5), yc: L(6), a: L(7) };
  }
  // cumulative wheel rotation tables (240 Hz)
  const wheelTab = (() => {
    const n = Math.round((sim.tFree + T.n * T.dt) * 240) + 2; const tab = new Float32Array(n); let ang = 0, om = 0;
    for (let i = 0; i < n; i++) {
      const t = i / 240; tab[i] = ang;
      if (t < sim.tFree) { om = preAt(t).v / 0.3; } else om *= Math.exp(-0.9 / 240);
      ang += om / 240;
    }
    return tab;
  })();
  const wheelAngle = (t) => { const f = t * 240; const i = Math.min(wheelTab.length - 2, Math.floor(f)); return wheelTab[i] + (wheelTab[i + 1] - wheelTab[i]) * (f - i); };

  const _p = new THREE.Vector3(), _qq = new THREE.Quaternion();
  function carPose(tw) {
    if (tw < sim.tFree) {
      const s = preAt(tw);
      const rd = W.roadAt(W.roadQuery(s.x, s.z, {}).s);
      const slope = Math.atan2(W.roadAt(W.roadQuery(s.x, s.z, {}).s + 1).y - W.roadAt(W.roadQuery(s.x, s.z, {}).s - 1).y, 2);
      const yawRate = s.v / 2.45 * Math.tan(s.delta);
      const aLat = s.v * yawRate;
      const fade = Math.min(1, Math.max(0, (sim.tFree - tw) / 0.25));
      const roll = -Math.max(-0.12, Math.min(0.12, aLat * 0.0065)) * fade;
      const pitch = slope + Math.max(-0.05, Math.min(0.05, s.a * 0.0085)) * fade;
      tmpE.set(roll, -s.psi, pitch, 'YZX');
      return { p: new THREE.Vector3(s.x, s.yc + 0.58, s.z), q: new THREE.Quaternion().setFromEuler(tmpE), delta: s.delta, pre: true };
    }
    const f = (tw - T.t0) / T.dt; const i = Math.max(0, Math.min(T.n - 2, Math.floor(f))); const u = Math.min(1, Math.max(0, f - i));
    const a = sim.car[i], b = sim.car[i + 1];
    const p = new THREE.Vector3(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
    tmpQ.set(a[3], a[4], a[5], a[6]); tmpQ2.set(b[3], b[4], b[5], b[6]);
    return { p, q: new THREE.Quaternion().copy(tmpQ).slerp(tmpQ2, u), delta: 0.0, pre: false };
  }
  function tryRail(i, tw) {
    const f = (tw - T.t0) / T.dt; const k = Math.max(0, Math.min(T.n - 2, Math.floor(f))); const u = Math.min(1, Math.max(0, f - k));
    const arr = sim.rails[i]; const a = arr[k], b = arr[k + 1]; if (!a || !b) return null;
    return { p: new THREE.Vector3(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u), q: new THREE.Quaternion(a[3], a[4], a[5], a[6]).slerp(new THREE.Quaternion(b[3], b[4], b[5], b[6]), u) };
  }
  function wheelPose(tw) {
    const f = (tw - T.t0) / T.dt; const k = Math.max(0, Math.min(T.n - 2, Math.floor(f))); const u = Math.min(1, Math.max(0, f - k));
    const a = sim.wheel[k], b = sim.wheel[k + 1]; if (!a || !b) return null;
    return new THREE.Vector3(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
  }

  // ---------- particles from the simulation ----------
  const dustE = new Emitter(), steamE = new Emitter(), sparkE = new Emitter(), shardE = new Emitter(), snowE = new Emitter();
  const rr = W.rng(4242);
  const tW = sim.tFree;
  // dust from contact points: derive from the pose stream
  const localPts = [[1.95, -0.38, 0.8], [1.95, -0.38, -0.8], [-1.95, -0.38, 0.8], [-1.95, -0.38, -0.8], [1.95, 0.37, 0.8], [1.95, 0.37, -0.8], [-1.95, 0.37, 0.8], [-1.95, 0.37, -0.8], [-0.4, 0.9, 0], [0.55, 0.9, 0.68], [0.55, 0.9, -0.68], [-1.3, 0.9, 0.68], [-1.3, 0.9, -0.68], [1.22, -0.55, 0.78], [1.22, -0.55, -0.78], [-1.22, -0.55, 0.78], [-1.22, -0.55, -0.78], [0, -0.38, 0.8], [0, -0.38, -0.8]];
  {
    const v = new THREE.Vector3(), pw = new THREE.Vector3(), pw2 = new THREE.Vector3();
    for (let i = 4; i < T.n - 1; i += 2) {
      const tw = T.t0 + i * T.dt;
      const a = sim.car[i], b = sim.car[i + 1];
      const qa = new THREE.Quaternion(a[3], a[4], a[5], a[6]), qb = new THREE.Quaternion(b[3], b[4], b[5], b[6]);
      const cv = new THREE.Vector3((b[0] - a[0]) / T.dt, (b[1] - a[1]) / T.dt, (b[2] - a[2]) / T.dt);
      const wv = (() => { const dq = qb.clone().multiply(qa.clone().invert()); const ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w))); const s = Math.sqrt(1 - dq.w * dq.w) || 1; return new THREE.Vector3(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(ang / T.dt * (dq.w < 0 ? -1 : 1)); })();
      let best = null;
      for (const l of localPts) {
        pw.set(l[0], l[1], l[2]).applyQuaternion(qa); const r = pw.clone(); pw.add(new THREE.Vector3(a[0], a[1], a[2]));
        const gh = W.terrainH(pw.x, pw.z); const clr = pw.y - gh;
        if (clr > 0.25) continue;
        const pv = cv.clone().add(wv.clone().cross(r));
        const sp = Math.hypot(pv.x, pv.z) + Math.max(0, -pv.y) * 0.5;
        if (!best || sp > best.sp) best = { sp, p: pw.clone(), gh, pv };
      }
      if (best && best.sp > 2.5) {
        const cnt = Math.min(3, 1 + Math.floor(best.sp / 6));
        for (let k = 0; k < cnt; k++) {
          const sp = best.sp;
          dustE.add([best.p.x + (rr() - 0.5) * 0.6, best.gh + 0.1 + rr() * 0.2, best.p.z + (rr() - 0.5) * 0.6], [best.pv.x * 0.22 + (rr() - 0.5) * 3, 1.0 + rr() * 2.2 + Math.max(0, -best.pv.y) * 0.18, best.pv.z * 0.22 + (rr() - 0.5) * 3], tw, 2.0 + rr() * 1.6, 0.4 + Math.min(1, sp / 12) * 0.6 + rr() * 0.3, rr());
          if (sp > 6 && rr() < 0.55) {
            // little clods / sparks
          }
        }
        if (best.sp > 5 && rr() < 0.5) for (let k = 0; k < 4; k++) sparkE.add(best.p.toArray(), [best.pv.x * 0.2 + (rr() - 0.5) * 6, 2 + rr() * 4, best.pv.z * 0.2 + (rr() - 0.5) * 6], tw, 0.4 + rr() * 0.5, 0.06 + rr() * 0.05, rr());
      }
    }
  }
  // tyre smoke / dust on the road during the swerve (braking)
  for (let t = sim.P.tSw; t < sim.tFree; t += 1 / 60) { const s = preAt(t); const ca = Math.cos(s.psi), sa = Math.sin(s.psi); for (const [lx, lz] of [[-1.2, 0.7], [-1.2, -0.7], [1.2, 0.7], [1.2, -0.7]]) { const x = s.x + ca * lx - sa * lz, z = s.z + sa * lx + ca * lz; dustE.add([x, s.yc + 0.1, z], [-ca * 2 + (rr() - 0.5) * 1.5, 0.6 + rr(), -sa * 2 + (rr() - 0.5) * 1.5], t, 1.6 + rr(), 0.45 + rr() * 0.3, rr()); } }
  // the sim's own events: sparks and rail breaks
  for (const e of sim.events.sparks) for (let i = 0; i < e.n * 2; i++) sparkE.add(e.p, [e.v[0] * 0.5 + (rr() - 0.5) * 9, 1 + rr() * 6, e.v[2] * 0.5 + (rr() - 0.5) * 9], e.t + rr() * 0.05, 0.5 + rr() * 0.8, 0.07 + rr() * 0.06, rr());
  for (const e of sim.events.rail) for (let i = 0; i < 26; i++) dustE.add([e.p[0], e.p[1] - 0.2, e.p[2]], [(rr() - 0.5) * 4, 1 + rr() * 3, (rr() - 0.5) * 4], e.t, 1.5 + rr(), 0.5 + rr() * 0.6, rr());
  // glass bursts at the big impacts
  for (const e of sim.events.dents) if (e.fn > 40000) {
    const cp = new THREE.Vector3(e.l[0], e.l[1], e.l[2]); const i = Math.max(0, Math.min(T.n - 1, Math.round((e.t - T.t0) / T.dt)));
    const a = sim.car[i]; const wp = cp.applyQuaternion(new THREE.Quaternion(a[3], a[4], a[5], a[6])).add(new THREE.Vector3(a[0], a[1], a[2]));
    const cv = new THREE.Vector3((sim.car[i + 1][0] - a[0]) / T.dt, (sim.car[i + 1][1] - a[1]) / T.dt, (sim.car[i + 1][2] - a[2]) / T.dt);
    const n = e.fn > 100000 ? 70 : 28;
    for (let k = 0; k < n; k++) shardE.add([wp.x + (rr() - 0.5) * 0.8, wp.y + 0.5 + rr() * 0.4, wp.z + (rr() - 0.5) * 0.8], [cv.x * 0.5 + (rr() - 0.5) * 6, 2 + rr() * 5, cv.z * 0.5 + (rr() - 0.5) * 6], e.t, 1.4 + rr() * 1.2, 0.025 + rr() * 0.03, rr());
  }
  // steam from the wreck
  const restT = Math.min(sim.tRest, T.t0 + (T.n - 1) * T.dt) - 0.8;
  const endPose = carPose(T.t0 + (T.n - 2) * T.dt);
  const steamPos = new THREE.Vector3(1.4, 0.55, 0).applyQuaternion(endPose.q).add(endPose.p);
  for (let t = restT - 1; t < restT + 120; t += 1 / 8) steamE.add([steamPos.x + (rr() - 0.5) * 0.5, steamPos.y + (rr() - 0.5) * 0.2, steamPos.z + (rr() - 0.5) * 0.5], [(rr() - 0.5) * 0.4, 0.5 + rr() * 0.4, (rr() - 0.5) * 0.4], t, 6 + rr() * 3, 0.35 + rr() * 0.25, rr());
  for (let t = restT; t < restT + 6; t += 1 / 5) dustE.add([endPose.p.x + (rr() - 0.5) * 3, W.terrainH(endPose.p.x, endPose.p.z) + 0.3, endPose.p.z + (rr() - 0.5) * 3], [(rr() - 0.5) * 0.9, 0.4 + rr() * 0.4, (rr() - 0.5) * 0.9], t - 0.5, 4 + rr() * 2, 0.5 + rr() * 0.35, rr());
  const dustMesh = makeDust(dustE), steamMesh = makeDust(steamE, { steam: true }), sparkMesh = makeSparks(sparkE), shardMesh = makeShards(shardE);
  scene.add(dustMesh, steamMesh, sparkMesh, shardMesh);
  const mist1 = makeMist(61, 6000), mist2 = makeMist(72, 6000); mist2.material.uniforms.uAmt.value = 0.25; scene.add(mist1, mist2);
  mist1.position.set(60, 61, 200); mist2.position.set(60, 72, 200);

  // ---------- post ----------
  const rt = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(1); composer.setSize(WIDTH, HEIGHT);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(WIDTH, HEIGHT), 0.45, 0.65, 0.92);
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uVig: { value: 0.55 }, uCA: { value: 0.0016 }, uExp: { value: 1.0 }, uTint: { value: new THREE.Color(1, 1, 1) }, uDip: { value: 1.0 }, uAspect: { value: WIDTH / HEIGHT }, uSat: { value: 1.0 }, uContrast: { value: 1.0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uCA, uExp, uDip, uAspect, uSat, uContrast; uniform vec3 uTint; varying vec2 vUv;
      void main(){
        vec2 c = vUv - 0.5; float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0));
        vec2 off = c * uCA * (1.0 + r2 * 3.0);
        vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
        col *= uExp * uTint;
        float l = dot(col, vec3(0.2126,0.7152,0.0722)); col = mix(vec3(l), col, uSat);
        col = (col - 0.18) * uContrast + 0.18; col = max(col, 0.0);
        col *= 1.0 - uVig * smoothstep(0.08, 0.62, r2);
        col *= uDip;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  const stampCv = document.createElement('canvas'); stampCv.width = 640; stampCv.height = 128;
  const stampTex = new THREE.CanvasTexture(stampCv); stampTex.colorSpace = THREE.SRGBColorSpace;
  let lastStamp = null;
  const finish = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uGrain: { value: 0.035 }, uSeed: { value: 0 }, uFade: { value: 1 }, tStamp: { value: stampTex }, uStampO: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse, tStamp; uniform float uGrain, uSeed, uFade, uStampO; varying vec2 vUv;
      float h(vec2 p){ p=fract(p*vec2(443.897,441.423)+uSeed); p+=dot(p,p+19.19); return fract(p.x*p.y); }
      void main(){ vec3 col = texture2D(tDiffuse, vUv).rgb;
        vec2 su = (vUv - vec2(0.05, 0.075)) / vec2(0.3333, 0.1185); if (su.x > 0.0 && su.x < 1.0 && su.y > 0.0 && su.y < 1.0 && uStampO > 0.001) { vec4 st = texture2D(tStamp, su); col = mix(col, st.rgb, st.a * uStampO); } float g = (h(vUv*vec2(1920.0,1080.0)) + h(vUv*vec2(1920.0,1080.0)*0.5+3.1) - 1.0);
        float l = dot(col, vec3(0.33)); col += g * uGrain * (1.0 - 0.6*l); col += (h(vUv*1000.0+7.0)-0.5)/255.0; col *= uFade; gl_FragColor = vec4(col, 1.0); }`,
  });
  composer.addPass(finish);

  // ---------- shots ----------
  const ctx = { THREE, W, sim, camera, carPose, preAt, car, deer, warp, scene, terrainH: W.terrainH, roadPoint: W.roadPoint, roadAt: W.roadAt, roadQuery: W.roadQuery };
  const shots = buildShots(ctx);
  const stamp = document.getElementById('stamp');

  let currentLook = null;
  function setLook(name, force) {
    if (currentLook === name && !force) return; currentLook = name;
    const L = LOOKS[name];
    applyLookToSky(sky, L);
    scene.environment = L.env; scene.environmentIntensity = L.envInt;
    hemi.color.set(L.hemiSky); hemi.groundColor.set(L.hemiGround); hemi.intensity = L.hemiInt;
    sun.color.set(L.sunLight); sun.intensity = L.sunInt; sun.castShadow = L.shadows;
    sun.position.copy(new THREE.Vector3(...L.sunDir).normalize().multiplyScalar(300));
    moonFill.color.set(L.fillCol); moonFill.intensity = L.fillInt; moonFill.position.set(...L.fillDir);
    scene.fog.color.set(L.fog); scene.fog.density = L.fogD;
    bloom.strength = L.bloom; bloom.threshold = L.bloomThr; bloom.radius = L.bloomRad;
    renderer.toneMappingExposure = L.exposure;
    for (const m of [dustMesh, steamMesh]) { m.material.uniforms.uCol.value.set(L.dustCol); m.material.uniforms.uLight.value.set(L.dustLight); m.material.uniforms.uFogCol.value.set(L.fog); m.material.uniforms.uFogD.value = L.fogD; }
    for (const mm of [mist1, mist2]) { mm.material.uniforms.uCol.value.set(L.mistCol); mm.material.uniforms.uFogCol.value.set(L.fog); mm.material.uniforms.uFogD.value = L.fogD; mm.material.uniforms.uAmt.value = L.mistAmt * (mm === mist2 ? 0.6 : 1); }
    roadMesh.material.userData.wet.value = L.wet;
    for (const gm of [grass, grass2]) { const g = gm.material.uniforms; g.uSunCol.value.set(L.sunLight).multiplyScalar(L.sunInt * 0.22); g.uAmb.value.set(L.hemiSky).multiplyScalar(L.hemiInt * 0.75); }
    grade.uniforms.uTint.value.set(L.tint); grade.uniforms.uSat.value = L.sat; grade.uniforms.uContrast.value = L.contrast; grade.uniforms.uVig.value = L.vig;
  }

  // pendant pendulum: integrated from the car's accelerations (pre-crash), then hangs from gravity
  const pend = (() => {
    const dt = 1 / 240, n = Math.round(sim.tFree / dt) + 1; const F = new Float32Array(n), R = new Float32Array(n);
    let f = 0, fv = 0, r = 0, rv = 0; const Lp = 0.19, g = 9.81, c = 0.9;
    for (let i = 0; i < n; i++) {
      const t = i * dt; const s = preAt(t);
      const aLong = s.a, yawRate = s.v / 2.45 * Math.tan(s.delta), aRight = s.v * yawRate;
      const bump = Math.sin(t * 41) * 0.35 + Math.sin(t * 23 + 1) * 0.3;
      fv += (-(g / Lp) * f - aLong / Lp - c * fv + bump * 0.6) * dt; f += fv * dt;
      rv += (-(g / Lp) * r - aRight / Lp - c * rv + bump * 0.3) * dt; r += rv * dt;
      F[i] = Math.max(-1.3, Math.min(1.3, f)); R[i] = Math.max(-1.3, Math.min(1.3, r));
    }
    return { F, R, dt };
  })();
  function pendulum(tw) {
    if (tw < sim.tFree) { const i = Math.min(pend.F.length - 1, Math.floor(tw / pend.dt)); return { pre: true, f: pend.F[i], r: pend.R[i] }; }
    const t = tw - sim.tFree; const amp = 0.5 * Math.exp(-t * 0.25) + 0.05;
    return { pre: false, wx: Math.sin(t * 7.1) * amp * 0.6, wz: Math.sin(t * 8.3 + 1) * amp };
  }
  // ---------- per-frame ----------
  const dentsAll = sim.events.dents;
  const lampOn = (tw) => ({ L: tw < 13.28 + 0.0 ? 1 : (tw < 13.9 ? 0.0 + (Math.sin(tw * 90) > 0 ? 1 : 0.2) : 0.0), R: 1 });
  function frame(i) {
    const tf = i / FPS;
    const tw = warp(tf);
    const shot = shots.at(tf);
    setLook(shot.look);
    const L = LOOKS[shot.look];
    // car
    const twPose = shot.look === 'dawn' ? 1e9 : tw;
    const cp = carPose(twPose);
    car.root.position.copy(cp.p); car.root.quaternion.copy(cp.q);
    const pre = tw < sim.tFree;
    const ang = wheelAngle(tw);
    const sdl = pre ? preAt(tw).delta : 0.0;
    for (const w of car.wheels) { w.spin.rotation.z = -ang * (1); w.steer.rotation.y = w.id[0] === 'f' ? -sdl : 0; }
    const wo = sim.events.wheelOff;
    car.wheels[0].steer.visible = !(wo && tw >= wo.t);
    if (wo && tw >= wo.t) { const wp = wheelPose(tw); if (wp) { looseWheel.visible = true; looseWheel.position.copy(wp).y -= 0.0; looseWheel.rotation.set(0, 0.3, 0); looseWheel.children[0].rotation.z = -(tw - wo.t) * 9; looseWheel.children[0].position.set(0, 0, 0); } } else looseWheel.visible = false;
    car.applyDents(dentsAll, tw);
    // glass: cracked after the first heavy impacts, then blown out
    const crackT = dentsAll.find((d) => d.fn > 80000);
    const cracked = crackT && tw > crackT.t;
    car.crackWsMesh.visible = !!cracked; car.crackWs.opacity = cracked ? 0.9 : 0;
    car.crackRearMesh.visible = !!cracked && tw > crackT.t + 0.6; car.crackRear.opacity = 0.9;
    const blow = dentsAll.filter((d) => d.fn > 100000)[0];
    car.sideGlass.forEach((g, k) => { g.visible = !(blow && tw > blow.t + 0.02 * k); });
    // lights
    const night = shot.look === 'night';
    const lm = tw < 13.28 ? 1 : 1;
    // headlights: left one dies at the first impact, right one lives until the end shot
    const rightOn = shot.look === 'night' ? (tw < 19.3 ? 1 : (tw < 19.9 ? (Math.sin(tw * 63) * Math.sin(tw * 17) > -0.2 ? 1 : 0.15) * (1 - (tw - 19.3) / 0.6 * 0.5) : (tw < 20.5 ? 0.3 * (Math.sin(tw * 31) > 0 ? 1 : 0.2) : 0))) : 0;
    const leftOn = tw < 13.55 ? 1 : (tw < 14.9 ? (Math.sin(tw * 70) > -0.3 ? 1 : 0.1) : 0);
    const k = night ? 1 : 0;
    const HI = L.headInt * (shot.headMul || 1);
    car.lights.spotL.intensity = HI * leftOn * k; car.lights.spotR.intensity = HI * rightOn * k;
    car.lights.beams[0].material.uniforms.uK.value = L.beamK * leftOn * k; car.lights.beams[1].material.uniforms.uK.value = L.beamK * rightOn * k;
    car.lights.beams[0].visible = leftOn * k > 0; car.lights.beams[1].visible = rightOn * k > 0;
    car.lamps[0].material.emissiveIntensity = 3.2 * rightOn * k + 0.0; car.lamps[1].material.emissiveIntensity = 3.2 * leftOn * k;
    const braking = pre && tw > sim.P.tSw - 0.05;
    car.tailMat.emissiveIntensity = night ? ((braking || !pre ? 3.5 : 1.4) * (tw < 14.5 ? 1 : (tw < 20.3 ? 0.6 : 0.0))) : 0.0;
    car.lights.tail.intensity = night ? (braking ? 14 : 3.5) * (tw < 14.5 ? 1 : 0) : 0;
    car.lights.dash.intensity = night ? 0.18 * (tw < 14 ? 1 : 0.0) : 0.0;
    for (const dp of car.driverParts) dp.visible = !shot.hideDriver;
    const spd = pre ? preAt(tw).v : 0; car.cluster.draw(Math.min(1, spd / 45 + 0.0));
    // glows scale with distance so that the lights read in wide shots
    for (const g of car.glows) {
      const wp = g.getWorldPosition(new THREE.Vector3()); const dist = wp.distanceTo(camera.position);
      const on = g.userData.kind === 'headR' ? rightOn : g.userData.kind === 'headL' ? leftOn : (night ? (tw < 14.5 ? 1 : 0.5 * (tw < 20.2 ? 1 : 0)) : 0);
      const sc = Math.max(0.5, Math.min(dist * 0.028, 7)) * (g.userData.kind === 'tail' ? 0.6 : 1);
      g.scale.set(sc, sc, 1); g.material.opacity = (night ? 1 : 0) * on * (g.userData.kind === 'tail' ? 0.55 : 0.8) * Math.min(1, dist / 6);
    }
    // interior: steering wheel & pendant
    car.steerWheel.rotation.x = pre ? preAt(tw).delta * 14 : 0;
    {
      const pw = pendulum(tw);
      if (pw.pre) car.pendant.rotation.set(-pw.r, 0, pw.f);
      else { const qw = new THREE.Quaternion().setFromEuler(new THREE.Euler(pw.wx, 0, pw.wz)); car.pendant.quaternion.copy(car.root.quaternion).invert().multiply(qw); }
    }
    shots.animate(tf, tw, { cp, pre, L });
    // sun shadow camera follows the shot target
    const tgt = shot.focus || cp.p;
    sun.target.position.copy(tgt); sun.position.copy(tgt).add(new THREE.Vector3(...L.sunDir).normalize().multiplyScalar(220));
    const sc = sun.shadow.camera; const R = shot.shadowR || 55; sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 10; sc.far = 520; sc.updateProjectionMatrix();
    // camera
    camera.position.copy(shot.pos); camera.up.set(0, 1, 0);
    if (shot.roll) camera.up.set(Math.sin(shot.roll), Math.cos(shot.roll), 0);
    camera.lookAt(shot.target); camera.fov = shot.fov; camera.updateProjectionMatrix();
    if (shot.rollAbs) camera.rotateZ(shot.rollAbs);
    sky.position.copy(camera.position);
    // fx time
    for (const m of [dustMesh, steamMesh, sparkMesh, shardMesh]) m.material.uniforms.uT.value = tw;
    steamMesh.material.uniforms.uT.value = tw;
    grass.material.uniforms.uTime.value = tf; grass2.material.uniforms.uTime.value = tf;
    sky.material.uniforms.uTime.value = tf; mist1.material.uniforms.uT.value = tf; mist2.material.uniforms.uT.value = tf;
    // light the dust with the surviving headlight
    const hl = new THREE.Vector3(1.9, 0.68 + GROUND, 0.56).applyQuaternion(cp.q).add(cp.p);
    for (const m of [dustMesh, steamMesh]) { m.material.uniforms.uL0.value.set(hl.x, hl.y, hl.z, night ? rightOn * 0.16 : 0); m.material.uniforms.uLC.value.set(1, 0.85, 0.6); }
    // post parameters
    grade.uniforms.uDip.value = 1.0; grade.uniforms.uExp.value = shot.exp ?? 1.0; grade.uniforms.uCA.value = 0.0005 + (shot.ca || 0) * 0.35;
    finish.uniforms.uFade.value = shot.fade ?? 1.0; finish.uniforms.uSeed.value = (i % 97) * 0.137;
    // timestamps (DOM overlay)
    const st = shots.stamp(tf);
    if (st.text !== lastStamp) { lastStamp = st.text; const g = stampCv.getContext('2d'); g.clearRect(0, 0, 640, 128); if (st.text) { g.font = '300 56px "DejaVu Sans Mono","Liberation Mono",monospace'; g.fillStyle = 'rgb(255,236,214)'; g.textBaseline = 'middle'; try { g.letterSpacing = '12px'; } catch (e) {} g.fillText(st.text, 8, 64); } stampTex.needsUpdate = true; }
    finish.uniforms.uStampO.value = st.o;
    composer.render();
  }

  state.LOOKS = LOOKS; state.setLook = setLook; state.frame = frame; state.ready = true; state.camera = camera; state.scene = scene; state.renderer = renderer; state.shots = shots; state.warp = warp; state.carPose = carPose; state.sim = sim; state.THREE = THREE;
  document.title = 'ready';
}
init().catch((e) => { console.error(e); state.error = String(e && e.stack || e); });
