// Le metteur en scène : pour chaque instant t, place caméra, voiture, lumières et effets.
import * as THREE from 'three';
import { T, carPose, crash, simTime, filmTime, P0, D, J, V_DRIVE } from './timeline.js';
import { buildDrift, buildSpray, buildPuffs, buildContactShadow, buildTrail, makeLightUniforms } from './fx.js';
import { H, groundY, roadAt, ROAD } from './world.js';
import { MOON_DIR } from './sky.js';
import { keyframes, smoothstep, lerp, clamp, rng } from './util.js';
import { CAR } from './car.js';
import { SIM_CG } from './sim.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const HEAD = 120;
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();

export class Director {
  constructor(ctx) {
    this.ctx = ctx;
    const c = ctx;
    this.envFrame = -1;
    this.LU = makeLightUniforms();
    this.LU.uHMap.value = c.heightTex;
    this.drift = buildDrift(this.LU);
    c.scene.add(this.drift);
    this.puffs = buildPuffs(this.LU, 900);
    c.scene.add(this.puffs.mesh);
    this.shadow = buildContactShadow();
    c.scene.add(this.shadow);
    this.buildCrashFx();
    this.buildSign();
    // pose finale (au repos) pour les effets de l'après
    this.rest = carPose(29.9);
  }

  // ------------------------------------------------------------ gerbes de l'accident
  buildCrashFx() {
    const c = this.ctx, R = rng(77), spawns = [];
    const worldAt = (xi, y) => V3(P0.x + D.x * xi, y, P0.z + D.z * xi);
    // axe long de la voiture pendant l'accident (perpendiculaire à la trajectoire)
    const LX = V3(-D.z, 0, D.x).normalize().negate();
    const add = (s) => spawns.push(s);
    // 1) contacts glissants : la neige gicle en continu
    let last = -1;
    for (const [t, xi, y, Fn, vt, kind, lx] of crash.contacts) {
      if (t - last < 1 / 120 && R() > 0.5) continue;
      last = t;
      const n = Math.min(10, Math.floor(Fn / 6000 * Math.min(1, Math.abs(vt) / 3)));
      for (let i = 0; i < n; i++) {
        const along = (R() - 0.5) * 4.0;
        const p = worldAt(xi + (R() - 0.5) * 0.4, y + 0.05).addScaledVector(LX, along);
        const sp = 0.4 + R() * 0.8;
        const v = V3(D.x * vt * sp + (R() - 0.5) * 2, 1.0 + R() * 3.5 * Math.min(1, Fn / 30000), D.z * vt * sp + (R() - 0.5) * 2);
        const powder = R() < 0.3;
        add({ p: p.toArray(), v: v.toArray(), t0: t, life: powder ? 1.2 + R() * 1.6 : 1.2 + R() * 1.5, size: powder ? 0.3 + R() * 0.5 : 0.04 + R() * 0.05, type: powder ? 0 : 1, k: powder ? 2.2 : 0.7, seed: R() });
      }
    }
    // 2) impacts : explosions de poudreuse
    for (const e of crash.events) {
      if (e.v < 2) continue;
      const n = Math.floor(150 * Math.min(3, e.v / 3));
      for (let i = 0; i < n; i++) {
        const p = worldAt(e.xi + (R() - 0.5) * 0.8, e.y + 0.1).addScaledVector(LX, (R() - 0.5) * 4.4);
        const th = R() * Math.PI * 2, up = 0.45 + R() * 0.55;
        const sp = e.v * (0.35 + R() * 1.0);
        const v = V3(Math.cos(th) * sp * (1 - up) + D.x * e.v * 0.5, up * sp * 0.9, Math.sin(th) * sp * (1 - up) + D.z * e.v * 0.5);
        const powder = R() < 0.55;
        add({ p: p.toArray(), v: v.toArray(), t0: e.t + R() * 0.03, life: powder ? 2.0 + R() * 2.4 : 1.0 + R() * 2.0, size: powder ? 0.6 + R() * 1.2 : 0.03 + R() * 0.07, type: powder ? 0 : 1, k: powder ? 1.5 + R() : 0.5, seed: R() });
      }
    }
    // 3) éclats de verre au premier gros choc
    const glassT = 0.94;
    this.glassT = glassT;
    {
      const pose = carPose(filmTime(glassT));
      for (let i = 0; i < 700; i++) {
        const local = V3((R() < 0.5 ? -1 : 1) * 0.72, 1.0 + R() * 0.4, -0.8 + R() * 3.0);
        const p = local.clone().applyQuaternion(pose.quat).add(pose.pos);
        const v = V3((R() - 0.5) * 7, R() * 6, (R() - 0.5) * 7).addScaledVector(V3(D.x, 0, D.z), 5 + R() * 5);
        add({ p: p.toArray(), v: v.toArray(), t0: glassT + R() * 0.05, life: 6 + R() * 10, size: 0.012 + R() * 0.02, type: 2, k: 0.25, seed: R() });
      }
    }
    // 4) chute de la voiture : petite gerbe au décollage du bourrelet
    for (let i = 0; i < 260; i++) {
      const p = worldAt(0.6 + R() * 1.5, groundY(P0.x + D.x, P0.z + D.z) + 0.1).addScaledVector(LX, (R() - 0.5) * 4.2);
      const v = V3(D.x * 14 * R() + (R() - 0.5) * 3, 1 + R() * 3, D.z * 14 * R() + (R() - 0.5) * 3);
      const powder = R() < 0.5;
      add({ p: p.toArray(), v: v.toArray(), t0: 0.02 + R() * 0.08, life: powder ? 2 + R() * 2 : 1 + R(), size: powder ? 0.4 + R() * 0.5 : 0.04, type: powder ? 0 : 1, k: powder ? 2.0 : 0.6, seed: R() });
    }
    this.spray = buildSpray(this.LU, spawns);
    this.ctx.scene.add(this.spray);
    this.nSpawns = spawns.length;

    // trace laissée dans la neige : seulement là où la carrosserie a vraiment touché
    const pts = [];
    const cs = crash.contacts.filter(c => c[0] >= 0.86);
    let xi0 = Infinity, xi1 = -Infinity;
    for (const c of cs) { xi0 = Math.min(xi0, c[1]); xi1 = Math.max(xi1, c[1]); }
    for (let x = xi0 - 0.6; x <= xi1 + 0.6; x += 0.25) {
      let f = 0, tmin = 99;
      for (const c of cs) { const d = Math.abs(c[1] - x); if (d < 0.7) { f += c[3] * (1 - d / 0.7); tmin = Math.min(tmin, c[0]); } }
      const pp = worldAt(x, 0);
      pts.push({ x: pp.x, z: pp.z, t: tmin, w: 4.2, dx: LX.x, dz: LX.z, s: Math.min(1, f / 6e4) });
    }
    this.trail = buildTrail(pts);
    this.ctx.scene.add(this.trail.mesh);
    // traces de la glissade sur l'accotement (avant l'envol)
    const pts2 = [];
    for (let tau = -0.15; tau < 0.12; tau += 0.01) {
      const p = carPose(filmTime(Math.max(0, tau)) + Math.min(0, tau));
      pts2.push({ x: p.pos.x, z: p.pos.z, t: tau, w: 1.9, dx: LX.x, dz: LX.z });
    }
    this.trail2 = { mesh: new THREE.Group(), uT: { value: 0 } };
  }

  // ------------------------------------------- panneau « virage dangereux » (dessiné par le code)
  buildSign() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.strokeStyle = '#c4161c'; g.lineWidth = 26; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(128, 24); g.lineTo(236, 214); g.lineTo(20, 214); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#111'; g.lineWidth = 15; g.lineCap = 'round';
    g.beginPath(); g.moveTo(110, 190); g.bezierCurveTo(112, 140, 150, 140, 142, 100); g.lineTo(130, 85); g.stroke();
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(112, 70); g.lineTo(150, 72); g.lineTo(128, 104); g.closePath(); g.fill();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const grp = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.5, roughness: 0.4, emissive: new THREE.Color(1, 1, 1), emissiveMap: tex, emissiveIntensity: 0 }));
    plate.position.y = 2.0;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6, alphaMap: tex, transparent: true, alphaTest: 0.5 }));
    back.rotation.y = Math.PI; back.position.y = 2.0; back.position.z = -0.01;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 8), new THREE.MeshStandardMaterial({ color: 0x666a70, metalness: 0.7, roughness: 0.4 }));
    post.position.y = 1.0;
    // un peu de neige collée en haut du panneau
    grp.add(plate, back, post);
    const x = ROAD.half + 1.4, z = 58;
    grp.position.set(x, H(x, z) - 0.1, z);
    grp.rotation.y = 0.0; // face aux voitures qui arrivent (vers +Z)
    grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.ctx.scene.add(grp);
    this.signMat = plate.material;
    this.signPos = grp.position.clone().add(V3(0, 2, 0));
  }

  // --------------------------------------------------------------------- caméra
  camera(t, pose) {
    const car = this.ctx.car;
    const C = { pos: V3(0, 0, 0), look: V3(0, 0, 0), fov: 30, roll: 0, shake: 0 };
    const chassis = (lx, ly, lz) => {
      // repère de la voiture sans roulis ni tangage (cap seul)
      const h = pose.phase === 'drive' ? pose.heading : 0;
      const q = new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), -h);
      return V3(lx, ly, lz).applyQuaternion(q).add(pose.pos);
    };
    if (t < T.shot2) {
      // 1 — l'immensité : téléobjectif, la route vers le sud, la lune, des phares minuscules
      const u = t / T.shot2;
      C.pos.set(-6.5, lerp(2.3, 2.0, u), lerp(30, 34, u));
      const tgt = V3(0.5, 300 * Math.tan(lerp(0.085, 0.062, smoothstep(0.0, 0.9, u))) + 1.0, 330);
      C.look.copy(tgt);
      C.fov = lerp(11.0, 10.2, u);
    } else if (t < T.shot3) {
      // 2 — travelling latéral, au ras de la neige, les jalons défilent
      const u = (t - T.shot2) / (T.shot3 - T.shot2);
      C.pos.copy(chassis(lerp(4.6, 3.9, u), lerp(0.55, 0.85, u), lerp(-9.0, 1.2, u)));
      C.pos.y = Math.max(C.pos.y, H(C.pos.x, C.pos.z) + 0.5);
      C.look.copy(chassis(lerp(0.2, 0.0, u), lerp(0.75, 0.95, u), lerp(-1.0, 0.8, u)));
      C.fov = lerp(26, 30, u);
      C.shake = 0.004;
    } else if (t < T.shot4) {
      // 3 — derrière la voiture, la caméra s'élève et découvre l'aurore
      const u = (t - T.shot3) / (T.shot4 - T.shot3);
      const e = smoothstep(0.1, 1.0, u);
      C.pos.copy(chassis(lerp(1.2, 0.2, e), lerp(1.3, 7.5, e), lerp(7.5, 15.0, e)));
      const lookCar = chassis(0, 0.8, -2);
      const lookSky = chassis(8, 95, -170);
      C.look.copy(lookCar).lerp(lookSky, smoothstep(0.15, 0.95, u));
      C.fov = lerp(34, 46, e);
      C.shake = 0.003;
    } else if (t < T.shot5) {
      // 4 — subjectif : le regard monte vers le ciel… et redescend trop tard
      const eye = V3(-0.37, 1.17, 0.20);
      car.root.updateMatrixWorld(true);
      C.pos.copy(eye).applyMatrix4(car.body.matrixWorld);
      const yawK = keyframes([[13.0, 0], [13.6, -0.02], [14.5, -0.42], [15.6, -0.50], [16.25, -0.46], [16.6, -0.02], [17.0, 0.02], [17.36, 0.1]]);
      const pitK = keyframes([[13.0, -0.04], [13.6, -0.03], [14.5, 0.27], [15.6, 0.31], [16.25, 0.28], [16.6, -0.05], [17.36, -0.05]]);
      let yaw = yawK(t), pit = pitK(t);
      // micro-mouvements de tête
      yaw += 0.01 * Math.sin(t * 1.7) + 0.006 * Math.sin(t * 3.1);
      pit += 0.008 * Math.sin(t * 1.3 + 1);
      const dir = V3(-Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit));
      dir.applyQuaternion(pose.quat);
      C.look.copy(C.pos).add(dir);
      C.fov = 40;
      C.shake = t > T.jolt ? 0.03 * Math.exp(-(t - T.jolt) * 3) : 0.002;
      C.roll = pose.bodyRoll * 0.8;
    } else if (t < 24.2) {
      // 5 — l'accident, depuis le champ, en contrebas
      const u = (t - T.shot5) / (24.2 - T.shot5);
      C.pos.set(lerp(20.5, 19.0, u), 0, lerp(-27.0, -31.0, u));
      C.pos.y = H(C.pos.x, C.pos.z) + 1.1;
      // la cible suit le centre de gravité de la voiture, avec retard
      const pc = carPose(t - 0.12).pos.clone().add(V3(0, 0.6, 0));
      C.look.copy(pc).lerp(V3(7, -1.5, -38), 0.25);
      C.fov = lerp(31, 29, u);
      C.shake = this.impactShake(t) * 0.5 + 0.002;
    } else {
      // 6 — après : le silence, puis la grue qui s'élève
      const u = (t - 24.2) / (T.end - 24.2);
      const e = smoothstep(0.12, 1.0, u);
      const rp = this.rest.pos;
      const p0 = V3(rp.x + 5.0, 0, rp.z + 5.5), p1 = V3(rp.x + 28, 0, rp.z + 38);
      C.pos.copy(p0).lerp(p1, e);
      C.pos.y = lerp(H(p0.x, p0.z) + 0.75, rp.y + 11, Math.pow(e, 1.25));
      const l0 = V3(rp.x - 1.0, rp.y + 0.4, rp.z), l1 = V3(rp.x - 30, rp.y + 12, rp.z - 160);
      C.look.copy(l0).lerp(l1, smoothstep(0.25, 1.0, u));
      C.fov = lerp(36, 42, e);
    }
    return C;
  }

  impactShake(t) {
    let s = 0;
    for (const e of crash.events) {
      if (e.v < 3) continue;
      const ft = filmTime(e.t);
      const d = t - ft;
      if (d >= 0 && d < 1.0) s += e.v * 0.012 * Math.exp(-d * 5);
    }
    return s;
  }

  // ------------------------------------------------------------------- rendu
  render(t, dbg) {
    const c = this.ctx, cam = c.camera, car = c.car;
    const pose = carPose(t);
    const tau = pose.tau;
    this.applyCar(t, pose);

    // ---- caméra
    const C = dbg ? { pos: V3(...dbg.cam), look: V3(...dbg.at), fov: dbg.fov || 35, roll: 0, shake: 0 } : this.camera(t, pose);
    cam.position.copy(C.pos);
    if (C.shake) {
      const k = C.shake;
      cam.position.x += k * (Math.sin(t * 37.1) + 0.5 * Math.sin(t * 91.3));
      cam.position.y += k * (Math.sin(t * 41.7 + 1) + 0.5 * Math.sin(t * 77.9));
    }
    cam.up.set(0, 1, 0);
    cam.lookAt(C.look);
    if (C.roll) cam.rotateZ(C.roll);
    cam.fov = C.fov; cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    // la silhouette de la conductrice disparaît en vue subjective (on garde les bras)
    const pov = !dbg && t >= T.shot4 && t < T.shot5;
    car.parts.head.visible = car.parts.hat.visible = car.parts.pom.visible = car.parts.torso.visible = !pov;

    // ---- ciel et aurore
    const aur = keyframes([[0, 0.10], [5, 0.16], [9, 0.25], [11.5, 0.8], [13.2, 1.0], [15, 1.15], [17.4, 1.0], [24, 0.95], [30, 1.0]])(t);
    c.sky.group.position.copy(cam.position);
    c.sky.uniforms.uTime.value = 20 + t * 1.6;
    c.sky.uniforms.uAurora.value = aur;
    c.sky.uniforms.uScale.value = c.height / 1080;
    c.auroraLight.intensity = 0.05 * aur;
    const ef = Math.floor(t * 6);
    if (ef !== this.envFrame) { c.updateEnv(20 + t * 1.6, aur); this.envFrame = ef; }

    // ---- lune : ombres autour de ce qui est filmé
    const focus = (t >= T.shot5) ? V3(8, -1, -36) : (t < T.shot2 ? pose.pos.clone().add(V3(0, 0, -20)) : pose.pos);
    c.moon.target.position.copy(focus);
    c.moon.position.copy(focus).addScaledVector(MOON_DIR, 200);
    const sc = c.moon.shadow.camera;
    const ext = t < T.shot2 ? 60 : (t >= 24.2 ? lerp(18, 60, smoothstep(24.5, 29, t)) : 30);
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix();

    // ---- lumières des particules / paillettes
    const L = car.lights;
    car.root.updateMatrixWorld(true);
    const hp0 = V3().setFromMatrixPosition(L.headL.matrixWorld), hp1 = V3().setFromMatrixPosition(L.headR.matrixWorld);
    const hd0 = V3().setFromMatrixPosition(L.headL.target.matrixWorld).sub(hp0).normalize();
    const hd1 = V3().setFromMatrixPosition(L.headR.target.matrixWorld).sub(hp1).normalize();
    const LU = this.LU;
    LU.uHeadPos.value[0].copy(hp0); LU.uHeadPos.value[1].copy(hp1);
    LU.uHeadDir.value[0].copy(hd0); LU.uHeadDir.value[1].copy(hd1);
    LU.uHeadI.value[0] = L.headL.intensity / HEAD * 1.6; LU.uHeadI.value[1] = L.headR.intensity / HEAD * 1.6;
    LU.uHazPos.value.setFromMatrixPosition(L.hazF.matrixWorld); LU.uHazI.value = (L.hazF.intensity + L.hazR.intensity) / 40 * 0.6;
    LU.uTailPos.value.setFromMatrixPosition(L.tail.matrixWorld); LU.uTailI.value = L.tail.intensity * 0.12;
    LU.uCam.value.copy(cam.position);
    LU.uScale.value = c.height / 1080;
    c.sparkle.uSpkCam.value.copy(cam.position);
    c.sparkle.uSpkL0.value.copy(hp0); c.sparkle.uSpkL1.value.copy(hp1);
    c.sparkle.uSpkD0.value.copy(hd0); c.sparkle.uSpkD1.value.copy(hd1);
    c.sparkle.uSpkHead.value = (L.headL.intensity + L.headR.intensity) / (2 * HEAD);

    // ---- neige qui court
    this.drift.material.uniforms.uT.value = t;
    this.drift.material.uniforms.uI.value = t < T.shot2 ? 0.0 : 1.0;
    // ---- gerbes (temps de simulation)
    this.spray.material.uniforms.uT.value = tau;
    this.spray.material.uniforms.uRealT.value = t;
    this.spray.visible = tau > -0.01;
    this.trail.uT.value = tau;
    this.trail2.uT.value = pose.phase === 'drive' ? -10 : (pose.phase === 'spin' ? (t - T.simStart) : tau);
    // ---- bouffées : pot d'échappement, puis vapeur du moteur
    this.puffs.set(this.puffList(t, pose));
    // ---- ombre de contact
    this.updateShadow(pose);
    // ---- catadioptres des jalons
    this.updateReflectors(hp0, hd0, cam.position, (L.headL.intensity + L.headR.intensity) / (2 * HEAD));
    // panneau : rétro-réfléchissant
    {
      const dvec = this.signPos.clone().sub(hp1); const dist = dvec.length();
      const cone = smoothstep(0.80, 0.95, dvec.normalize().dot(hd1));
      this.signMat.emissiveIntensity = cone * 60 / (dist * dist + 20) * (L.headR.intensity / HEAD);
    }

    // ---- post-production
    const f = c.post.final.uniforms;
    f.uTime.value = this.grainT ?? t;   // grain figé pendant les sous-images du flou de mouvement
    f.uFade.value = smoothstep(0.0, 1.2, t) * (1 - smoothstep(T.fadeOut, T.end - 0.05, t));
    f.uTitle.value = smoothstep(T.titleIn, T.titleIn + 1.0, t) * (1 - smoothstep(T.fadeOut + 0.2, T.end - 0.1, t));
    const impactFlash = (() => { const d = t - filmTime(0.9); return d >= 0 && d < 0.25 ? 0.10 * Math.exp(-d * 18) : 0; })();
    f.uFlash.value = impactFlash;
    c.post.bloom.strength = t >= T.shot4 && t < T.shot5 ? 0.5 : 0.45;
    c.renderer.toneMappingExposure = keyframes([[0, 1.0], [T.shot2 - 0.01, 1.0], [T.shot2, 1.1], [T.shot4 - 0.01, 1.1], [T.shot4, 1.3], [T.shot5 - 0.01, 1.3], [T.shot5, 1.1], [30, 1.15]])(t);

    if (this.hide) for (const k of this.hide) { const o = { spray: this.spray, drift: this.drift, puffs: this.puffs.mesh, trail: this.trail.mesh, trail2: this.trail2.mesh, beamL: car.lights.beamL, beamR: car.lights.beamR, shadow: this.shadow }[k]; if (o) o.visible = false; }
    c.post.composer.render();
  }

  // ---------------------------------------------------------------- voiture
  applyCar(t, pose) {
    const car = this.ctx.car, L = car.lights, M = car.mats, P = car.parts;
    car.root.position.copy(pose.pos);
    car.root.quaternion.copy(pose.quat);
    car.body.rotation.set(pose.bodyPitch || 0, 0, pose.bodyRoll || 0);
    car.body.position.y = pose.phase === 'drive' ? 0.01 * Math.sin(t * 6.1) : 0;
    const tau = pose.tau;
    // roues : rotation, braquage
    const dist = t < T.jerk ? V_DRIVE * t : V_DRIVE * T.jerk + 19 * (t - T.jerk);
    car.wheels.forEach((w, i) => {
      let ang;
      if (t < T.jerk) ang = dist / CAR.wheelR;
      else {
        // roues libres : décélèrent lentement ; l'une tourne encore après l'accident
        const dt = Math.max(0, t - T.jerk);
        const w0 = V_DRIVE / CAR.wheelR;
        const decay = [1.3, 0.9, 1.6, 0.6][i];
        ang = V_DRIVE * T.jerk / CAR.wheelR + w0 * (1 - Math.exp(-decay * dt)) / decay;
        if (i === 3 && tau > 2.0) ang += 3.2 * (tau - 2.0) * Math.exp(-(tau - 2.0) * 0.12);
      }
      w.spin.rotation.x = -ang;
      const steer = t < T.jerk ? -0.02 * Math.sin(t * 0.9) : (t < T.simStart ? 0.42 * smoothstep(T.jerk, T.jerk + 0.15, t) : 0.42);
      w.steer.rotation.y = w.front ? steer : 0;
    });
    // volant
    const swA = t < T.jerk ? -0.05 * Math.sin(t * 0.9) - 0.03 * smoothstep(14.5, 16.8, t) : 2.6 * smoothstep(T.jerk, T.jerk + 0.18, t);
    P.steerPivot.rotation.y = swA;
    // porte-bonheur : balancement, puis flottement pendant la chute libre
    {
      const free = smoothstep(0.08, 0.3, tau) * (1 - smoothstep(0.85, 0.9, tau));
      const sw = 0.12 * Math.sin(t * 2.6) * Math.exp(-((t - 13) % 9) * 0.02) + (t > T.jolt && t < T.simStart ? 0.5 * Math.sin((t - T.jolt) * 14) : 0);
      P.charm.rotation.z = sw * (1 - free) + free * (0.9 + 0.6 * Math.sin(tau * 3));
      P.charm.rotation.x = 0.08 * Math.sin(t * 1.9) * (1 - free) + free * (-1.6 + 0.4 * Math.sin(tau * 2.1));
    }

    // phares, feux
    const flick = (k) => 0.75 + 0.25 * Math.sin(t * 173 + k) * Math.sin(t * 61 + 2 * k);
    let hl = 1, hr = 1;
    if (tau > 0.9) {
      // le phare gauche meurt au premier choc, le droit clignote pendant les tonneaux
      hl = tau < 0.96 ? flick(1) * 0.6 : 0;
      hr = tau < 2.6 ? (Math.sin(t * 90) > -0.2 ? 1 : 0.15) * flick(3) : 0.6;
    }
    L.headL.intensity = HEAD * hl; L.headR.intensity = HEAD * hr;
    L.beamL.material.uniforms.uI.value = hl; L.beamR.material.uniforms.uI.value = hr;
    L.beamL.material.uniforms.uTime.value = L.beamR.material.uniforms.uTime.value = t;
    M.headLens.emissiveIntensity = 7 * hl; M.headLensR.emissiveIntensity = 7 * hr;
    const tail = tau < 0.95 ? 1 : 0;
    M.tailLens.emissiveIntensity = 1.6 * tail + (t > T.jerk && t < T.simStart + 0.2 ? 2.5 : 0); // freins
    L.tail.intensity = (2.2 * tail) * (t > T.jerk && tau < 0.95 ? 2.0 : 1.0);
    L.dashLight.intensity = 0;
    // feux de détresse : le signe de vie
    let haz = 0;
    if (t > T.hazard) {
      const ph = ((t - T.hazard) % 0.72) / 0.72;
      haz = ph < 0.5 ? smoothstep(0, 0.06, ph) : 1 - smoothstep(0.5, 0.56, ph);
    }
    this.hazard = haz;
    M.amber.emissiveIntensity = 9 * haz;
    L.hazF.intensity = 22 * haz; L.hazR.intensity = 22 * haz;

    // dégâts
    const hit = tau >= this.glassT;
    P.crackMat.uniforms.uAmt.value = smoothstep(0.9, 0.95, tau);
    for (const k of ['frontR', 'rearR', 'quarterR']) P.glassParts[k].visible = !hit;
    P.glassParts.rear.visible = tau < 1.93;
    const crush = smoothstep(1.2, 1.3, tau);
    P.cab.scale.y = 1 - 0.13 * crush;
    P.cab.rotation.z = 0.06 * crush;
    P.cab.position.x = -0.03 * crush;
    P.hoodPivot.rotation.x = -0.12 * smoothstep(1.9, 1.95, tau);
    P.hood.rotation.z = 0.05 * smoothstep(1.9, 1.95, tau);
    // conducteur secoué
    P.driver.position.x = tau > 0.9 && tau < 3 ? 0.04 * Math.sin(tau * 20) * Math.exp(-(tau - 0.9)) : 0;
  }

  puffList(t, pose) {
    const list = [];
    const car = this.ctx.car;
    // pot d'échappement : bouffées émises le long du trajet (déterministes)
    if (t < T.simStart + 0.3) {
      const rate = 26;
      const life = 1.6;
      for (let k = Math.floor((t - life) * rate); k <= Math.floor(t * rate); k++) {
        const te = k / rate;
        if (te > T.simStart || te < 0) continue;
        const age = t - te;
        if (age < 0 || age > life) continue;
        const pe = carPose(te);
        const ex = V3(-0.45, 0.24, 2.48).applyQuaternion(pe.quat).add(pe.pos);
        const h = Math.sin(k * 12.9898) * 43758.5453; const r = h - Math.floor(h);
        ex.x += 1.4 * age + 0.3 * Math.sin(k); ex.y += 0.35 * age + 0.1 * r; ex.z += 0.4 * age;
        list.push({ p: ex.toArray(), size: 0.18 + 0.9 * age, alpha: 0.30 * (1 - age / life) ** 2, tint: 0.8, seed: r });
      }
    }
    // vapeur du moteur après l'accident
    const tau = pose.tau;
    if (tau > 2.2) {
      const rate = 14, life = 3.4;
      const rest = this.rest;
      for (let k = Math.floor((tau - life) * rate); k <= Math.floor(tau * rate); k++) {
        const te = k / rate;
        if (te < 2.2) continue;
        const age = tau - te;
        if (age < 0 || age > life) continue;
        const h = Math.sin(k * 78.233) * 43758.5453; const r = h - Math.floor(h);
        const src = V3(0.2 * (r - 0.5), 0.75, -1.6 + 0.3 * r).applyQuaternion(rest.quat).add(rest.pos);
        src.x += 0.9 * age + 0.2 * Math.sin(k * 1.7); src.y += 0.55 * age; src.z += 0.25 * age;
        const fadeIn = smoothstep(2.2, 3.0, tau);
        list.push({ p: src.toArray(), size: 0.25 + 0.7 * age, alpha: 0.22 * fadeIn * (1 - age / life) ** 1.5, tint: 1.0, seed: r });
      }
    }
    return list;
  }

  updateShadow(pose) {
    const car = this.ctx.car, s = this.shadow;
    const x = pose.pos.x, z = pose.pos.z;
    const cg = V3(0, SIM_CG, 0).applyQuaternion(pose.quat).add(pose.pos);
    const gy = groundY(cg.x, cg.z);
    const hAbove = cg.y - gy - 0.5;
    s.position.set(cg.x, gy + 0.03, cg.z);
    const fwd = V3(0, 0, 1).applyQuaternion(pose.quat); fwd.y = 0; fwd.normalize();
    s.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0);
    const e = 0.4;
    const nx = (groundY(cg.x + e, cg.z) - groundY(cg.x - e, cg.z)) / (2 * e), nz = (groundY(cg.x, cg.z + e) - groundY(cg.x, cg.z - e)) / (2 * e);
    s.rotation.x = 0; // terrain quasi plat sous la voiture, la pente est gérée par le décalage
    s.material.uniforms.uA.value = 0.75 * (1 - smoothstep(0.0, 1.6, hAbove));
    s.visible = s.material.uniforms.uA.value > 0.01;
  }

  updateReflectors(hp, hd, camPos, I) {
    const c = this.ctx, poles = c.poles, mesh = c.reflMesh;
    const col = new THREE.Color();
    // rétro-réflexion : brillant si la caméra est proche de l'axe des phares
    const camToCar = camPos.distanceTo(hp);
    const retro = 1 / (1 + camToCar * camToCar * 0.02);
    for (let i = 0; i < poles.length; i++) {
      const p = poles[i];
      tmpV.set(p.x, p.y + 2.0, p.z).sub(hp);
      const d = tmpV.length();
      const cone = smoothstep(0.86, 0.97, tmpV.normalize().dot(hd));
      const b = I * cone * (1200 / (d * d + 40)) * (0.15 + 3.0 * retro);
      col.setRGB(0.03 + b * 1.0, 0.03 + b * 0.95, 0.03 + b * 0.85);
      mesh.setColorAt(i, col);
    }
    mesh.instanceColor.needsUpdate = true;
  }
}
