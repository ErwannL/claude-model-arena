// LE SAPIN — cinématique 3D de 30 secondes, entièrement générée par ce code.
import * as THREE from 'three';
import { clamp, smooth, lerp } from './util.js';
import { surfaceH } from './path.js';
import { FPS, DURATION, TI, TW_LAND, worldTime, carPose, carLights, firPose, stagPose, humanPose, FIR } from './timeline.js';
import { getShot, shotIndex } from './shots.js';
import { buildWorld, FOG_COLOR } from './world.js';
import { buildCar } from './car.js';
import { buildStag, buildHuman, buildFir } from './actors.js';
import { buildSnow, Particles, makeLighting, buildEmitters, buildSkids } from './fx.js';
import { buildPost } from './post.js';

const params = new URLSearchParams(location.search);
const W = +(params.get('w') || 1920), H = Math.round(W * 9 / 16), BAR = Math.round((H - W / 2.35) / 2);
const canvas = document.getElementById('c'); canvas.width = W; canvas.height = H;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, W / H, 0.12, 6000);
const prevCam = new THREE.PerspectiveCamera(35, W / H, 0.12, 6000);
const world = buildWorld(scene, renderer);
const car = buildCar(); scene.add(car.root);
const stag = buildStag(); scene.add(stag.root);
const human = buildHuman(); scene.add(human.root);
const fir = buildFir(); scene.add(fir.root);
const snow = buildSnow(+(params.get('flakes') || 46000)); scene.add(snow);
const particles = new Particles(6000); scene.add(particles.mesh);
const lit = makeLighting();
const emitters = buildEmitters(world.big);
const skids = buildSkids(); scene.add(skids.group);
const post = buildPost(renderer, W, H, BAR);
// lumière d'appoint très discrète pour détacher le sapin en vol
const rim = new THREE.PointLight(new THREE.Color(0.55, 0.7, 1.0), 0, 14, 1.4); scene.add(rim);

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function placeCamera(cam, s) {
  cam.position.copy(s.pos); cam.up.copy(_up); cam.lookAt(s.target); cam.rotateZ(s.roll);
  cam.fov = s.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}

function update(t, dtSub) {
  const tw = worldTime(t), twPrev = worldTime(t - dtSub);
  const shot = getShot(t);
  // voiture
  const cp = carPose(tw), L = carLights(t, tw);
  car.set(cp, L); car.root.updateMatrixWorld(true);
  car.body.getWorldQuaternion(_q);
  lit.headDir.set(0, -0.03, 1).applyQuaternion(_q).normalize();
  [0.54, -0.54].forEach((x, i) => { car.front.localToWorld(lit.headPos[i].set(x, 0.615, 1.86)); });
  lit.headCol[0].set(1.0, 0.80, 0.52).multiplyScalar(3.2 * L.headL); lit.headCol[1].set(1.0, 0.80, 0.52).multiplyScalar(3.2 * L.headR);
  car.hazF.getWorldPosition(lit.hazPos[0]); car.hazR.getWorldPosition(lit.hazPos[1]);
  lit.hazCol.set(1.0, 0.42, 0.06).multiplyScalar(0.9 * L.haz);
  car.tailLight.getWorldPosition(lit.tailPos); lit.tailCol.set(1.0, 0.06, 0.03).multiplyScalar(0.05 + 0.7 * L.brake);
  // sapin
  const fp = firPose(tw); fir.root.position.copy(fp.pos); fir.root.quaternion.copy(fp.quat); fir.root.updateMatrixWorld(true);
  rim.position.set(fp.pos.x - 1.5, fp.pos.y + 2.5, fp.pos.z + 3.5);
  rim.intensity = 5.0 * smooth(TI, TI + 0.25, tw) * (1 - smooth(21, 23, t)) + 2.0 * smooth(25, 26, t);
  // cerf
  const sp = stagPose(t, tw);
  const hl = lit.at(sp.x, sp.y + 1.8, sp.z);
  stag.set(sp, clamp((hl[0] - lit.amb.x) * 3.0, 0, 14)); stag.root.updateMatrixWorld(true);
  // conducteur
  const hp = humanPose(t); human.set(hp); human.root.updateMatrixWorld(true);
  // grand pin
  const dti = tw - TI;
  world.big.group.rotation.z = dti > 0 ? 0.014 * Math.exp(-1.7 * dti) * Math.sin(17 * dti) : 0;
  world.big.group.rotation.x = dti > 0 ? 0.008 * Math.exp(-1.7 * dti) * Math.sin(15 * dti + 1) : 0;
  const shed = smooth(0.05, 2.8, dti);
  world.big.snowMat.opacity = 1 - 0.7 * shed; world.big.caps.scale.setScalar(1 - 0.06 * shed);
  skids.set(tw);
  // caméra
  placeCamera(camera, shot);
  const tp = t - dtSub;
  placeCamera(prevCam, (tp >= 0 && shotIndex(tp) === shot.idx) ? getShot(tp) : shot);
  // neige
  const su = snow.material.uniforms;
  su.uTime.value = tw; su.uDt.value = Math.max(1e-4, tw - twPrev); su.uBox.value.copy(shot.snowBox); su.uCenter.value.copy(shot.snowCenter);
  su.uPrevView.value.copy(prevCam.matrixWorldInverse); su.uPxScale.value = (H / 2) / Math.tan(shot.fov * Math.PI / 360);
  su.uHeadPos.value[0].copy(lit.headPos[0]); su.uHeadPos.value[1].copy(lit.headPos[1]); su.uHeadDir.value.copy(lit.headDir);
  su.uHeadCol.value[0].copy(lit.headCol[0]); su.uHeadCol.value[1].copy(lit.headCol[1]);
  su.uHazPos.value[0].copy(lit.hazPos[0]); su.uHazPos.value[1].copy(lit.hazPos[1]); su.uHazCol.value.copy(lit.hazCol);
  su.uTailPos.value.copy(lit.tailPos); su.uTailCol.value.copy(lit.tailCol); su.uFog.value = shot.fog; su.uFocus.value = shot.focus || shot.pos.distanceTo(shot.target);
  // particules
  const ctx = { nose: car.front.localToWorld(new THREE.Vector3(0, 0.80, 1.55)) };
  ctx.stagNose = stag.head.localToWorld(new THREE.Vector3(0, -0.03, 0.46));
  ctx.stagDir = new THREE.Vector3(0, -0.25, 1).applyQuaternion(stag.head.getWorldQuaternion(_q)).normalize();
  if (hp.visible && t > 21.9) { ctx.humanMouth = human.head.localToWorld(new THREE.Vector3(0, 0.1, 0.12)); ctx.humanDir = new THREE.Vector3(0, -0.1, 1).applyQuaternion(human.head.getWorldQuaternion(_q)).normalize(); }
  if (tw >= TW_LAND - 0.02) { ctx.firGlints = fir.glints.map((g) => fir.root.localToWorld(g.clone())); ctx.firGlintAlpha = smooth(TW_LAND, TW_LAND + 0.6, tw); }
  particles.begin(); emitters.update(particles, tw, t, lit, ctx); particles.end();
  particles.mat.uniforms.uFog.value = shot.fog;
  // atmosphère, ombres
  scene.fog.density = shot.fog;
  world.setShadow(shot.shadowFocus, shot.shadowSize);
  return shot;
}

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

function renderFrame(f, subOverride) {
  const tf = f / FPS + 1e-6, shot0 = getShot(tf), N = subOverride || shot0.sub, shutter = 0.5 / FPS;
  post.beginFrame();
  let shot = shot0;
  for (let k = 0; k < N; k++) {
    const t = tf + (k + 0.5) / N * shutter;
    shot = update(t, shutter / N);
    camera.setViewOffset(W, H, halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5, W, H);
    renderer.setRenderTarget(post.rtScene); renderer.setClearColor(FOG_COLOR, 1); renderer.clear();
    renderer.render(scene, camera);
    post.accumulate(1 / N);
  }
  camera.clearViewOffset();
  post.finish({ exposure: 1.15 * shot.exposure, fade: shot.fade, seed: f });
  return shot.idx;
}
window.renderFrame = renderFrame;
window.cine = { FPS, DURATION, frames: FPS * DURATION, W, H, trees: world.treeCount };

// lecture en direct (aperçu) si la page n'est pas pilotée par le script de capture
if (!params.has('capture')) {
  const t0 = performance.now();
  const loop = () => { const t = ((performance.now() - t0) / 1000) % DURATION; renderFrame(Math.floor(t * FPS), 1); requestAnimationFrame(loop); };
  loop();
}
window.cineReady = true;
