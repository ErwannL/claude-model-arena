// Procedural props: the car, the driver, birds and rocks. Every shape is built
// from primitives and seeded noise in code.
import * as THREE from 'three';
import { mulberry32, makeNoise } from './noise.js';

const shadowed = (mesh) => {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

// ---- car ------------------------------------------------------------------
// Local frame: x forward, y up, z to the right. Origin at ground level, centred.
export function buildCar() {
  const root = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc2171f,
    roughness: 0.32,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0f14, roughness: 0.04, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.02, envMapIntensity: 1.8 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.6, metalness: 0.1 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.28, metalness: 1 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xfff0d0, emissiveIntensity: 3.5, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x6a0a0a, emissive: 0xff1010, emissiveIntensity: 1.2, roughness: 0.2 });
  const tailMatR = tailMat.clone();

  // Lower body: a side profile with a flat roof line, extruded across the width.
  const lower = new THREE.Shape();
  lower.moveTo(-2.1, 0.3);
  lower.lineTo(-2.12, 0.8);
  lower.quadraticCurveTo(-2.12, 1.02, -1.92, 1.06);
  lower.lineTo(1.3, 1.06);
  lower.quadraticCurveTo(1.62, 1.04, 1.9, 0.96);
  lower.quadraticCurveTo(2.1, 0.92, 2.12, 0.78);
  lower.lineTo(2.12, 0.36);
  lower.quadraticCurveTo(2.1, 0.27, 1.98, 0.27);
  lower.lineTo(-2.0, 0.27);
  lower.quadraticCurveTo(-2.09, 0.27, -2.1, 0.3);
  const bodyGeo = new THREE.ExtrudeGeometry(lower, { depth: 1.3, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 4, curveSegments: 12 });
  bodyGeo.translate(0, 0, -0.65);
  root.add(shadowed(new THREE.Mesh(bodyGeo, paint)));

  // Glass greenhouse, slightly proud of the body.
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.62, 1.0);
  cabin.quadraticCurveTo(-1.42, 1.3, -1.1, 1.36);
  cabin.lineTo(0.18, 1.37);
  cabin.quadraticCurveTo(0.66, 1.34, 0.95, 1.1);
  cabin.lineTo(1.3, 1.02);
  cabin.lineTo(-1.62, 1.0);
  const glassGeo = new THREE.ExtrudeGeometry(cabin, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 10 });
  glassGeo.translate(0, 0, -0.8);
  root.add(shadowed(new THREE.Mesh(glassGeo, glass)));

  // Roof panel in paint, laid over the top of the greenhouse.
  const roof = new THREE.Shape();
  roof.moveTo(-1.42, 1.3);
  roof.quadraticCurveTo(-1.2, 1.44, -0.9, 1.46);
  roof.lineTo(0.18, 1.47);
  roof.quadraticCurveTo(0.6, 1.46, 0.92, 1.24);
  roof.lineTo(0.98, 1.12);
  roof.lineTo(0.8, 1.13);
  roof.lineTo(0.55, 1.33);
  roof.lineTo(0.1, 1.35);
  roof.lineTo(-0.9, 1.34);
  roof.lineTo(-1.2, 1.2);
  roof.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roof, { depth: 1.66, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 8 });
  roofGeo.translate(0, 0, -0.83);
  root.add(shadowed(new THREE.Mesh(roofGeo, paint)));

  // Wheel wells, bumpers, grille, mirrors, lamps.
  const addBox = (w, h, d, x, y, z, mat, ry = 0) => {
    const m = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    root.add(m);
    return m;
  };
  addBox(4.1, 0.16, 1.5, 0, 0.2, 0, trim);
  addBox(0.24, 0.2, 1.42, 2.13, 0.42, 0, trim); // front bumper
  addBox(0.24, 0.2, 1.42, -2.14, 0.42, 0, trim); // rear bumper
  addBox(0.05, 0.22, 0.98, 2.14, 0.6, 0, trim); // grille
  addBox(0.06, 0.12, 0.42, 2.13, 0.95, 0.56, headMat);
  addBox(0.06, 0.12, 0.42, 2.13, 0.95, -0.56, headMat);
  addBox(0.06, 0.13, 0.48, -2.14, 0.93, 0.6, tailMat);
  addBox(0.06, 0.13, 0.48, -2.14, 0.93, -0.6, tailMatR);
  addBox(0.16, 0.14, 0.1, 0.88, 1.04, 0.9, paint); // mirrors
  addBox(0.16, 0.14, 0.1, 0.88, 1.04, -0.9, paint);

  // Wheels. The tyre axis runs along z; the wheel group spins about it.
  const wheels = [];
  const tyreGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 32);
  tyreGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.28, 24);
  rimGeo.rotateX(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.07, 0.36, 0.3);
  for (const [x, z] of [[1.35, 0.8], [1.35, -0.8], [-1.35, 0.8], [-1.35, -0.8]]) {
    const w = new THREE.Group();
    w.add(shadowed(new THREE.Mesh(tyreGeo, tire)));
    w.add(new THREE.Mesh(rimGeo, rimMat));
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(spokeGeo, rimMat);
      s.rotation.z = (i / 5) * Math.PI * 2;
      w.add(s);
    }
    w.position.set(x, 0.34, z);
    root.add(w);
    wheels.push(w);
  }
  return { root, wheels, brakeMats: [tailMat, tailMatR], headMat, paint };
}

// ---- driver ---------------------------------------------------------------
// A figure in a bright jacket, built from capsules. Origin at the feet, facing +z.
export function buildFigure() {
  const root = new THREE.Group();
  const jacket = new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x1d2638, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0x5a4032, roughness: 0.8 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 0.9 });
  const capsule = (r, l, mat) => shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 12), mat));

  const torso = capsule(0.2, 0.5, jacket);
  torso.position.y = 1.2;
  root.add(torso);
  const head = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), skin));
  head.position.y = 1.7;
  root.add(head);
  const hairMesh = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair));
  hairMesh.position.set(0, 1.72, -0.01);
  root.add(hairMesh);

  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0, 0.92, side * 0.12);
    const leg = capsule(0.09, 0.6, pants);
    leg.position.y = -0.35;
    hip.add(leg);
    root.add(hip);
    legs.push(hip);
    const arm = new THREE.Group();
    arm.position.set(0, 1.48, side * 0.27);
    const a = capsule(0.065, 0.5, jacket);
    a.position.y = -0.3;
    arm.add(a);
    root.add(arm);
    legs.push(arm);
  }
  return { root, legs, head };
}

// ---- birds ----------------------------------------------------------------
export function buildBird(scale = 1) {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.9, side: THREE.DoubleSide });
  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0, 0);
    const geo = new THREE.BoxGeometry(0.9, 0.03, 0.22);
    geo.translate(side * 0.45, 0, 0);
    const w = new THREE.Mesh(geo, mat);
    pivot.add(w);
    root.add(pivot);
    wings.push(pivot);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.5), mat);
  root.add(body);
  root.scale.setScalar(scale);
  return { root, wings };
}

// ---- rocks ----------------------------------------------------------------
const rockNoise = makeNoise(31337);
export function rockGeometry(seed = 1, detail = 3, roughness = 0.22) {
  const rnd = mulberry32(seed * 7919 + 13);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const ox = rnd() * 100;
  const oy = rnd() * 100;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = rockNoise.fbm(v.x * 1.7 + ox, v.y * 1.7 + v.z * 1.3 + oy, 3);
    const s = 1 + roughness * n + 0.05 * (rnd() - 0.5);
    v.multiplyScalar(s);
    v.y *= 0.82; // slightly squashed
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
