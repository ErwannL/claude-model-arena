// Acteurs procéduraux : la voiture et le cerf, construits à partir de primitives.
import * as THREE from '../vendor/three.module.min.js';

export function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,.7)'); gr.addColorStop(0.5, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
export const GLOW = glowTexture();
export function glowSprite(color, size, op = 1) {
  const m = new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: op, fog: false });
  const s = new THREE.Sprite(m); s.scale.set(size, size, 1); return s;
}

function profile() { // silhouette latérale d'une citadine (x = avant, y = haut)
  const s = new THREE.Shape();
  s.moveTo(-2.0, 0.28); s.lineTo(2.0, 0.28); s.lineTo(2.08, 0.55); s.quadraticCurveTo(2.08, 0.78, 1.8, 0.84);
  s.lineTo(1.0, 0.95); s.quadraticCurveTo(0.55, 1.42, 0.0, 1.46); s.lineTo(-1.2, 1.46);
  s.quadraticCurveTo(-1.85, 1.4, -2.0, 0.85); s.lineTo(-2.04, 0.5); s.closePath();
  return s;
}
function glassProfile() {
  const s = new THREE.Shape();
  s.moveTo(0.92, 0.98); s.quadraticCurveTo(0.55, 1.37, 0.05, 1.39); s.lineTo(-1.15, 1.39);
  s.quadraticCurveTo(-1.68, 1.33, -1.8, 0.98); s.closePath(); return s;
}

export function buildCar() {
  const car = new THREE.Group(); // origine au sol, avant = +z
  const inner = new THREE.Group(); inner.rotation.y = -Math.PI / 2; car.add(inner);
  const paint = new THREE.MeshStandardMaterial({ color: 0xc4222d, roughness: 0.35, metalness: 0.15, emissive: 0x1c0407 });
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(profile(), { depth: 1.62, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 3, curveSegments: 10 }), paint);
  body.position.z = -0.81; inner.add(body);
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0d1118, roughness: 0.08, metalness: 0.9 });
  const glass = new THREE.Mesh(new THREE.ExtrudeGeometry(glassProfile(), { depth: 1.7, bevelEnabled: false, curveSegments: 8 }), glassMat);
  glass.position.z = -0.85; glass.position.x = 0.0; inner.add(glass);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 1.5), paint); roof.position.set(-0.55, 1.5, 0); inner.add(roof);
  const under = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.2, 1.6), new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 1 })); under.position.set(0, 0.3, 0); inner.add(under);

  const tyre = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.95 });
  const hub = new THREE.MeshStandardMaterial({ color: 0xaab0b8, roughness: 0.3, metalness: 0.9 });
  const wheels = [];
  for (const [x, z] of [[1.28, 0.84], [1.28, -0.84], [-1.2, 0.84], [-1.2, -0.84]]) {
    const w = new THREE.Group(), t = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20), tyre); t.rotation.x = Math.PI / 2;
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10), hub); h.rotation.x = Math.PI / 2;
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.27), tyre); // un rayon pour voir la rotation
    w.add(t, h, sp); const steer = new THREE.Group(); steer.position.set(x, 0.34, z); steer.add(w); inner.add(steer); wheels.push({ w, steer, front: x > 0 });
  }
  // feux
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff1cf });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xc41a10 });
  const lamps = [];
  for (const z of [-0.6, 0.6]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.34), hlMat); h.position.set(2.1, 0.7, z); inner.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.38), tlMat); t.position.set(-2.08, 0.82, z); inner.add(t);
    lamps.push({ h, t });
  }
  // projecteurs (repère de la voiture : avant = +z)
  const spots = [];
  for (const x of [-0.6, 0.6]) {
    const sp = new THREE.SpotLight(0xffe8bd, 380, 110, 0.42, 0.55, 1.1); sp.position.set(x, 0.72, 2.1);
    const tg = new THREE.Object3D(); tg.position.set(x * 0.5, 0.2, 40); car.add(sp, tg); sp.target = tg; spots.push(sp);
  }
  const tail = new THREE.PointLight(0xff2a18, 1.2, 8, 1.5); tail.position.set(0, 0.8, -2.4); car.add(tail);
  // halos
  const glows = [];
  for (const x of [-0.6, 0.6]) { const g = glowSprite(0xfff0cc, 1.9, 1); g.position.set(x, 0.72, 2.25); car.add(g); glows.push(g); }
  for (const x of [-0.6, 0.6]) { const g = glowSprite(0xff3020, 1.1, 0.55); g.position.set(x, 0.82, -2.2); car.add(g); glows.push(g); }
  // faisceaux visibles (volumétrie truquée)
  const beams = [];
  for (const x of [-0.6, 0.6]) {
    const cg = new THREE.ConeGeometry(5.2, 34, 20, 1, true); cg.rotateX(-Math.PI / 2); cg.translate(0, 0, 17);
    const cm = new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const b = new THREE.Mesh(cg, cm); b.position.set(x, 0.7, 2.2); b.rotation.x = 0.02; car.add(b); beams.push(b);
  }
  // ombre portée (pastille)
  const sc = document.createElement('canvas'); sc.width = sc.height = 64; const sg = sc.getContext('2d');
  const gr = sg.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  shadow.rotation.x = -Math.PI / 2;
  return { car, wheels, spots, beams, glows, lamps, tail, shadow, hlMat, tlMat };
}

export function buildStag() {
  const g = new THREE.Group(); // avant = +z
  const fur = new THREE.MeshStandardMaterial({ color: 0x4b3425, roughness: 0.9 });
  const light = new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 0.9 });
  const horn = new THREE.MeshStandardMaterial({ color: 0xcdbb9a, roughness: 0.8 });
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), fur); torso.scale.set(0.62, 0.7, 1.55); torso.position.set(0, 1.35, 0); g.add(torso);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), light); belly.scale.set(0.55, 0.45, 1.3); belly.position.set(0, 1.1, 0.05); g.add(belly);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), light); rump.scale.set(0.75, 0.95, 0.6); rump.position.set(0, 1.35, -0.78); g.add(rump);
  const neckPivot = new THREE.Group(); neckPivot.position.set(0, 1.55, 0.55); g.add(neckPivot);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, 0.95, 10), fur); neck.position.set(0, 0.42, 0.22); neck.rotation.x = 0.55; neckPivot.add(neck);
  const headPivot = new THREE.Group(); headPivot.position.set(0, 0.84, 0.44); neckPivot.add(headPivot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), fur); head.scale.set(0.8, 0.85, 1.25); headPivot.add(head);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.3, 8), light); snout.rotation.x = Math.PI / 2 - 0.2; snout.position.set(0, -0.06, 0.27); headPivot.add(snout);
  for (const sd of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6), fur); ear.position.set(sd * 0.2, 0.12, -0.05); ear.rotation.z = -sd * 1.1; headPivot.add(ear);
  }
  const eyes = [];
  for (const sd of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe8ff7a })); e.position.set(sd * 0.145, 0.05, 0.12); headPivot.add(e);
    const gl = glowSprite(0xe0ff70, 0.55, 0.9); gl.position.copy(e.position); headPivot.add(gl); eyes.push(e, gl);
    // bois : tige principale + 3 andouillers, récursif simple
    const ant = (len, rad, depth, ax, az) => {
      const grp = new THREE.Group(); const m = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.7, rad, len, 5), horn); m.position.y = len / 2; grp.add(m);
      grp.rotation.set(ax, 0, az);
      if (depth > 0) {
        const a = ant(len * 0.62, rad * 0.7, depth - 1, 0.55, 0.45 * sd); a.position.y = len * 0.55; grp.add(a);
        const b = ant(len * 0.7, rad * 0.7, depth - 1, -0.25, -0.2 * sd); b.position.y = len * 0.95; grp.add(b);
      }
      return grp;
    };
    const a = ant(0.62, 0.032, 2, -0.15, -sd * 0.35); a.position.set(sd * 0.1, 0.17, -0.06); headPivot.add(a);
  }
  const legs = [];
  for (const [x, z, f] of [[0.2, 0.62, 0], [-0.2, 0.62, 1], [0.2, -0.7, 1], [-0.2, -0.7, 0]]) {
    const p = new THREE.Group(); p.position.set(x, 1.1, z);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.62, 6), fur); up.position.y = -0.31;
    const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.58, 6), light); lo.position.y = -0.8;
    p.add(up, lo); g.add(p); legs.push({ p, f });
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), light); tail.position.set(0, 1.55, -1.1); tail.rotation.x = -2.6; g.add(tail);
  return { g, neckPivot, headPivot, legs, eyes };
}
