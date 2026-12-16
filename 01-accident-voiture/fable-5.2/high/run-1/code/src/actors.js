// Les autres personnages : le cerf, le conducteur, le petit sapin coupé.
import * as THREE from 'three';
import { rng, lerp, clamp } from './util.js';
import { GeoBuilder } from './world.js';

const mesh = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
function limb(parent, mat, a, b, r1, r2, seg = 5) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), len = d.length();
  const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1, false);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(va).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = true; parent.add(m); return m;
}

// ---------------------------------------------------------------- le cerf
export function buildStag() {
  const root = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.26, 0.16, 0.095), roughness: 0.95, flatShading: true });
  const furDark = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.065, 0.045), roughness: 0.95, flatShading: true });
  const furLight = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.46, 0.38, 0.28), roughness: 0.95, flatShading: true });
  const bone = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.62, 0.54, 0.42), roughness: 0.7, flatShading: true });
  const black = new THREE.MeshStandardMaterial({ color: 0x050404, roughness: 0.6 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });

  const torso = new THREE.Group(); torso.position.y = 1.12; root.add(torso);
  const blob = (parent, mat, sx, sy, sz, x, y, z, ws = 9, hs = 7) => { const g = new THREE.SphereGeometry(1, ws, hs); g.scale(sx, sy, sz); return mesh(parent, g, mat, x, y, z); };
  blob(torso, fur, 0.31, 0.365, 0.82, 0, 0, 0);
  blob(torso, furDark, 0.295, 0.38, 0.36, 0, -0.03, 0.55, 8, 6);
  blob(torso, fur, 0.27, 0.29, 0.32, 0, 0.14, 0.42, 8, 6);
  blob(torso, fur, 0.30, 0.34, 0.34, 0, 0.02, -0.52, 8, 6);
  blob(torso, furLight, 0.19, 0.20, 0.10, 0, 0.05, -0.80, 6, 5);
  mesh(torso, new THREE.ConeGeometry(0.05, 0.16, 5), furLight, 0, 0.1, -0.88).rotation.x = -2.6;

  // cou + tête
  const neck = new THREE.Group(); neck.position.set(0, 0.14, 0.64); neck.rotation.order = 'YXZ'; torso.add(neck);
  const neckG = new THREE.CylinderGeometry(0.14, 0.26, 0.70, 8); neckG.translate(0, 0.27, 0); mesh(neck, neckG, furDark);
  const mane = new THREE.CylinderGeometry(0.19, 0.31, 0.46, 8); mane.translate(0, 0.10, 0.04); mesh(neck, mane, furDark);
  const head = new THREE.Group(); head.position.set(0, 0.60, 0); head.rotation.order = 'YXZ'; neck.add(head);
  const headG = new THREE.BoxGeometry(0.235, 0.24, 0.58, 1, 1, 3);
  { const p = headG.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); const k = clamp((z + 0.29) / 0.58); p.setX(i, p.getX(i) * lerp(1.0, 0.46, k * k)); p.setY(i, p.getY(i) * lerp(1.0, 0.5, k) - 0.045 * k); } headG.computeVertexNormals(); }
  mesh(head, headG, fur, 0, 0.03, 0.17);
  mesh(head, new THREE.BoxGeometry(0.115, 0.085, 0.07), black, 0, -0.012, 0.455);
  const ears = [];
  for (const sx of [1, -1]) {
    const e = new THREE.Group(); e.position.set(0.11 * sx, 0.12, -0.08); head.add(e);
    const eg = new THREE.ConeGeometry(0.065, 0.27, 4); eg.translate(0, 0.135, 0); eg.scale(1, 1, 0.45);
    mesh(e, eg, fur); e.rotation.z = -1.1 * sx; e.rotation.y = 0.35 * sx; ears.push(e);
    mesh(head, new THREE.SphereGeometry(0.03, 6, 4), eyeMat, 0.112 * sx, 0.07, 0.07).castShadow = false;
    // bois
    const pts = [[0.07 * sx, 0.13, -0.06], [0.25 * sx, 0.47, -0.24], [0.47 * sx, 0.88, -0.27], [0.50 * sx, 1.24, -0.06]];
    limb(head, bone, pts[0], pts[1], 0.036, 0.03); limb(head, bone, pts[1], pts[2], 0.03, 0.024); limb(head, bone, pts[2], pts[3], 0.024, 0.008);
    limb(head, bone, [0.10 * sx, 0.20, -0.09], [0.15 * sx, 0.40, 0.22], 0.024, 0.006, 4);
    limb(head, bone, pts[1], [0.35 * sx, 0.78, 0.05], 0.022, 0.006, 4);
    limb(head, bone, pts[2], [0.70 * sx, 1.12, -0.24], 0.02, 0.006, 4);
    limb(head, bone, [0.485 * sx, 1.04, -0.17], [0.36 * sx, 1.34, -0.30], 0.018, 0.006, 4);
    limb(head, bone, [0.36 * sx, 0.67, -0.255], [0.44 * sx, 0.96, 0.02], 0.02, 0.006, 4);
  }
  // pattes
  const legs = [];
  for (const [x, y, z, rearLeg] of [[0.15, -0.1, 0.50, 0], [-0.15, -0.1, 0.50, 0], [0.16, -0.1, -0.50, 1], [-0.16, -0.1, -0.50, 1]]) {
    const hip = new THREE.Group(); hip.position.set(x, y, z); torso.add(hip);
    const up = new THREE.CylinderGeometry(rearLeg ? 0.115 : 0.085, 0.05, 0.52, 6); up.translate(0, -0.25, 0); mesh(hip, up, fur);
    const knee = new THREE.Group(); knee.position.y = -0.5; hip.add(knee);
    const lo = new THREE.CylinderGeometry(0.043, 0.033, 0.48, 5); lo.translate(0, -0.24, 0); mesh(knee, lo, furDark);
    mesh(knee, new THREE.BoxGeometry(0.07, 0.06, 0.09), black, 0, -0.49, 0.01);
    legs.push({ hip, knee, rear: rearLeg });
  }
  const phases = [0, Math.PI, Math.PI, 0];

  function set(p, eye) {
    root.position.set(p.x, p.y, p.z); root.rotation.y = p.yaw;
    torso.position.y = 1.12 - (p.crouch || 0) + 0.02 * Math.sin(p.phase * 2) * p.amp;
    neck.rotation.set(p.neckPitch, p.neckYaw * 0.6, 0);
    head.rotation.set(-p.neckPitch + 0.22, p.neckYaw * 0.4, 0);
    ears[0].rotation.x = -p.earTwitch; ears[1].rotation.x = -p.earTwitch * 0.3;
    torso.rotation.x = 0;
    legs.forEach((l, i) => {
      let h = p.amp * 0.42 * Math.sin(p.phase + phases[i]), k = p.amp * 0.75 * Math.max(0, Math.sin(p.phase + phases[i] + 1.1));
      if (p.leap >= 0) { // bond
        const s = Math.sin(Math.PI * p.leap);
        h = (l.rear ? 0.75 : -0.7) * s; k = (l.rear ? 0.35 : 1.0) * s;
        torso.rotation.x = -0.22 * Math.sin(Math.PI * 2 * p.leap);
      }
      if (p.crouch) { h += l.rear ? -p.crouch * 3 : p.crouch * 3; k += p.crouch * 6; }
      l.hip.rotation.x = h; l.knee.rotation.x = l.rear ? k : k;
    });
    eyeMat.color.setRGB(0.9, 1.0, 0.75).multiplyScalar(eye);
  }
  return { root, head, set };
}

// ---------------------------------------------------------------- le conducteur
export function buildHuman() {
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g);
  const coat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.30, 0.20, 0.045), roughness: 0.85, flatShading: true });
  const trousers = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.04, 0.07), roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.36, 0.27), roughness: 0.8 });
  const red = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.04, 0.03), roughness: 0.9, flatShading: true });
  const white = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.8, 0.8), roughness: 0.9 });
  for (const x of [0.09, -0.09]) mesh(g, new THREE.BoxGeometry(0.13, 0.84, 0.15), trousers, x, 0.42, 0);
  mesh(g, new THREE.CylinderGeometry(0.19, 0.27, 0.74, 8), coat, 0, 1.15, 0);
  for (const sx of [1, -1]) { const a = mesh(g, new THREE.CylinderGeometry(0.06, 0.05, 0.62, 6), coat, 0.27 * sx, 1.14, 0); a.rotation.z = 0.12 * sx; }
  const head = new THREE.Group(); head.position.y = 1.5; g.add(head);
  mesh(head, new THREE.CylinderGeometry(0.145, 0.15, 0.09, 8), red, 0, 0.0, 0);
  mesh(head, new THREE.SphereGeometry(0.115, 8, 6), skin, 0, 0.14, 0);
  mesh(head, new THREE.SphereGeometry(0.122, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 0.17, -0.005);
  mesh(head, new THREE.SphereGeometry(0.045, 6, 4), white, 0, 0.31, 0);
  function set(p) {
    root.visible = !!p.visible; if (!p.visible) return;
    root.position.set(p.x, p.y, p.z); root.rotation.y = p.yaw; g.scale.y = p.scaleY; head.rotation.y = p.head;
  }
  return { root, head, set };
}

// ---------------------------------------------------------------- le petit sapin
export function buildFir() {
  const R = rng(404), b = new GeoBuilder();
  const green = new THREE.Color(0.05, 0.16, 0.075), frost = new THREE.Color(0.55, 0.66, 0.72);
  const T = (y) => new THREE.Matrix4().makeTranslation(0, y, 0);
  b.add(new THREE.CylinderGeometry(0.035, 0.05, 0.45, 5), new THREE.Color(0.16, 0.10, 0.06), T(-0.9));
  const tiers = 6, glints = [];
  let y = -0.80;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1), r = lerp(0.52, 0.13, f), h = lerp(0.60, 0.46, f);
    const rot = new THREE.Matrix4().makeRotationY(R() * 6.28);
    const cg = new THREE.ConeGeometry(r, h, 8, 1, false);
    { const p = cg.attributes.position; const offs = new Map();
      for (let k = 0; k < p.count; k++) { if (p.getY(k) > -h / 2 + 1e-4) continue; const x = p.getX(k), z = p.getZ(k); if (Math.abs(x) + Math.abs(z) < 1e-4) continue;
        const key = Math.round(Math.atan2(z, x) * 100); if (!offs.has(key)) offs.set(key, [0.85 + 0.35 * R(), (R() - 0.5) * 0.12]); const o = offs.get(key); p.setXYZ(k, x * o[0], p.getY(k) + o[1], z * o[0]); } }
    b.add(cg, green.clone().multiplyScalar(0.8 + 0.5 * R()), T(y + h / 2).multiply(rot));
    const sg = new THREE.ConeGeometry(r * 0.6, h * 0.5, 8, 1, true);
    b.add(sg, frost, T(y + h - h * 0.25 + 0.035).multiply(rot));
    for (let k = 0; k < 11; k++) { const a = R() * 6.283, t = 0.15 + 0.8 * R(); glints.push(new THREE.Vector3(Math.cos(a) * r * t * 0.95, y + h * (1 - t) + 0.02, Math.sin(a) * r * t * 0.95)); }
    y += h * 0.56;
  }
  const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.castShadow = true; m.receiveShadow = true;
  const root = new THREE.Group(); root.add(m);
  return { root, glints };
}
