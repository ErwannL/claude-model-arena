// deer.js — a stag, stylised, procedural.
import * as THREE from 'three';

export function buildDeer() {
  const root = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0x7b5233, roughness: 0.95 });
  const furDark = new THREE.MeshStandardMaterial({ color: 0x4d3322, roughness: 0.95 });
  const belly = new THREE.MeshStandardMaterial({ color: 0xcdb797, roughness: 0.95 });
  const horn = new THREE.MeshStandardMaterial({ color: 0xcdbf9a, roughness: 0.7 });
  const hoof = new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.6 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xbfffd0, emissive: 0xaaffcc, emissiveIntensity: 0.0, roughness: 0.2 });
  const eyes = [];

  const body = new THREE.Group(); root.add(body);
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), fur); torso.scale.set(1.55, 0.78, 0.62); torso.position.set(0, 1.1, 0); body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), fur); chest.scale.set(1.0, 1.05, 0.85); chest.position.set(0.55, 1.18, 0); body.add(chest);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), fur); rump.scale.set(1.0, 0.95, 0.85); rump.position.set(-0.6, 1.12, 0); body.add(rump);
  const bel = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), belly); bel.scale.set(1.9, 0.5, 0.78); bel.position.set(0, 0.93, 0); body.add(bel);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 6), belly); tail.position.set(-1.0, 1.28, 0); tail.rotation.z = 1.9; body.add(tail);
  // neck + head
  const neckPivot = new THREE.Group(); neckPivot.position.set(0.75, 1.3, 0); body.add(neckPivot);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.8, 10), fur); neck.position.set(0.12, 0.34, 0); neck.rotation.z = -0.5; neckPivot.add(neck);
  const mane = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), furDark); mane.scale.set(1.0, 1.2, 0.9); mane.position.set(0.1, 0.2, 0); neckPivot.add(mane);
  const headPivot = new THREE.Group(); headPivot.position.set(0.34, 0.68, 0); neckPivot.add(headPivot);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), fur); skull.scale.set(1.0, 0.9, 0.82); headPivot.add(skull);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.105, 0.34, 10), fur); snout.rotation.z = -Math.PI / 2 - 0.15; snout.position.set(0.2, -0.045, 0); headPivot.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), hoof); nose.position.set(0.38, -0.08, 0); headPivot.add(nose);
  for (const z of [0.085, -0.085]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat.clone()); e.position.set(0.1, 0.03, z * 1.08); headPivot.add(e); eyes.push(e);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 6), fur); ear.position.set(-0.07, 0.15, z * 2.0); ear.rotation.x = z > 0 ? 0.9 : -0.9; ear.rotation.z = 0.35; headPivot.add(ear);
  }
  // antlers
  const antlerGroup = new THREE.Group(); headPivot.add(antlerGroup);
  const tube = (pts, r) => { const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))); const m = new THREE.Mesh(new THREE.TubeGeometry(c, 14, r, 5, false), horn); return m; };
  for (const sgn of [1, -1]) {
    const beam = [[-0.02, 0.12, 0.05 * sgn], [-0.1, 0.34, 0.11 * sgn], [-0.2, 0.62, 0.16 * sgn], [-0.2, 0.92, 0.2 * sgn], [-0.1, 1.15, 0.22 * sgn]];
    antlerGroup.add(tube(beam, 0.017));
    const tines = [
      [[-0.1, 0.34, 0.11 * sgn], [0.0, 0.46, 0.14 * sgn], [0.1, 0.58, 0.16 * sgn]],
      [[-0.2, 0.62, 0.16 * sgn], [-0.08, 0.76, 0.2 * sgn], [0.04, 0.9, 0.23 * sgn]],
      [[-0.2, 0.92, 0.2 * sgn], [-0.3, 1.05, 0.26 * sgn], [-0.34, 1.2, 0.3 * sgn]],
      [[-0.1, 1.15, 0.22 * sgn], [-0.02, 1.26, 0.26 * sgn], [0.02, 1.34, 0.26 * sgn]],
    ];
    for (const t of tines) antlerGroup.add(tube(t, 0.012));
  }
  antlerGroup.scale.set(0.8, 0.8, 0.8); antlerGroup.position.set(0.0, 0.08, 0);
  // legs: two segments each with joint pivots
  const legs = [];
  const leg = (x, z, front) => {
    const hip = new THREE.Group(); hip.position.set(x, 1.0, z); body.add(hip);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(front ? 0.075 : 0.095, 0.05, 0.52, 8), fur); up.position.y = -0.26; hip.add(up);
    const knee = new THREE.Group(); knee.position.y = -0.52; hip.add(knee);
    const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.5, 8), furDark); lo.position.y = -0.25; knee.add(lo);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), hoof); h.position.set(0.02, -0.52, 0); knee.add(h);
    legs.push({ hip, knee, front });
    return hip;
  };
  leg(0.55, 0.17, true); leg(0.55, -0.17, true); leg(-0.62, 0.18, false); leg(-0.62, -0.18, false);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  root.scale.setScalar(1.08);
  return {
    root, eyes, neckPivot, headPivot, legs, body,
    pose({ walk = 0, phase = 0, headUp = 0.0, headTurn = 0.0, headLook = 0.0, eye = 0.0 }) {
      this.neckPivot.rotation.z = -0.15 + headUp * 0.0 + headLook;
      this.neckPivot.rotation.y = headTurn;
      this.headPivot.rotation.z = -0.25 - headLook * 0.8;
      const a = [Math.sin(phase), Math.sin(phase + Math.PI), Math.sin(phase + Math.PI), Math.sin(phase)];
      this.legs.forEach((l, i) => { const sw = a[i] * 0.55 * walk; l.hip.rotation.z = sw; l.knee.rotation.z = Math.max(0, -Math.cos(phase + (i === 1 || i === 2 ? Math.PI : 0))) * 0.7 * walk; });
      this.body.position.y = Math.abs(Math.sin(phase)) * 0.02 * walk;
      this.eyes.forEach((e) => { e.material.emissiveIntensity = eye; });
    },
  };
}
