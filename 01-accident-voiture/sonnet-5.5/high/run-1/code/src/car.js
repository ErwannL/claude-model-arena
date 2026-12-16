// car.js — a small, slightly old hatchback, built entirely from procedural geometry.
import * as THREE from 'three';
import { smoothstep, clamp, noise2, hash2 } from './world.js';

export const GROUND = -0.58; // model ground level relative to the physics origin (centre of mass)

function paintMaterial() {
  return new THREE.MeshPhysicalMaterial({ color: 0xa3220f, roughness: 0.42, metalness: 0.25, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.8 });
}
function crackTexture(seed, cx, cy) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512);
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.strokeStyle = 'rgba(235,245,255,0.85)'; g.lineWidth = 1.4;
  const X = cx * 512, Y = cy * 512;
  const rays = 18;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + rnd() * 0.3; let x = X, y = Y; g.beginPath(); g.moveTo(x, y);
    const L = 150 + rnd() * 330; let l = 0;
    while (l < L) { const st = 12 + rnd() * 26; x += Math.cos(a + (rnd() - 0.5) * 0.35) * st; y += Math.sin(a + (rnd() - 0.5) * 0.35) * st; g.lineTo(x, y); l += st; }
    g.stroke();
  }
  for (let r = 24; r < 260; r += 22 + rnd() * 20) {
    g.beginPath(); const pts = 28; for (let i = 0; i <= pts; i++) { const a = i / pts * Math.PI * 2; const rr = r * (0.9 + rnd() * 0.2); const x = X + Math.cos(a) * rr, y = Y + Math.sin(a) * rr; if (i === 0) g.moveTo(x, y); else if (rnd() < 0.7) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  g.fillStyle = 'rgba(210,225,240,0.35)'; g.beginPath(); g.arc(X, Y, 18, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeCluster() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const draw = (speed01, fuel = 0.35) => {
    const g = c.getContext('2d');
    g.fillStyle = '#120905'; g.fillRect(0, 0, 512, 256);
    const gauge = (cx, cy, r, v, ticks, label) => {
      g.strokeStyle = 'rgba(255,170,70,0.9)'; g.fillStyle = 'rgba(255,170,70,0.9)'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
      for (let i = 0; i <= ticks; i++) { const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5; g.lineWidth = i % 2 === 0 ? 4 : 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); g.lineTo(cx + Math.cos(a) * (r - (i % 2 === 0 ? 20 : 12)), cy + Math.sin(a) * (r - (i % 2 === 0 ? 20 : 12))); g.stroke(); }
      const a = Math.PI * 0.75 + v * Math.PI * 1.5; g.strokeStyle = '#ff5a2a'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14)); g.stroke();
      g.fillStyle = '#ffb060'; g.beginPath(); g.arc(cx, cy, 8, 0, 7); g.fill();
      g.font = '18px monospace'; g.fillText(label, cx - 16, cy + r * 0.62);
    };
    gauge(150, 128, 105, speed01, 12, 'km/h');
    gauge(372, 128, 80, 0.45, 6, 'tr/min');
    g.fillStyle = 'rgba(255,170,70,0.9)'; g.fillRect(300, 215, 150 * fuel, 10); g.strokeStyle = 'rgba(255,170,70,0.9)'; g.lineWidth = 2; g.strokeRect(300, 215, 150, 10);
    t.needsUpdate = true;
  };
  draw(0.4);
  return { tex: t, draw };
}

export function buildCar() {
  const root = new THREE.Group();           // physics frame (origin = centre of mass)
  const model = new THREE.Group(); model.position.y = GROUND; root.add(model);
  const paint = paintMaterial();
  const black = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.7, metalness: 0.1 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.18, metalness: 1.0 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111112, roughness: 0.92 });
  const deform = []; // {geo, base}
  const track = (mesh) => { mesh.geometry = mesh.geometry.clone(); deform.push({ geo: mesh.geometry, base: mesh.geometry.attributes.position.array.slice() }); return mesh; };

  // ---- lower body ----
  const sh = new THREE.Shape();
  sh.moveTo(-1.92, 0.24); sh.lineTo(-1.60, 0.24);
  sh.absarc(-1.22, 0.30, 0.38, Math.PI + 0.158, -0.158, true);
  sh.lineTo(0.86, 0.24);
  sh.absarc(1.22, 0.30, 0.38, Math.PI + 0.158, -0.158, true);
  sh.lineTo(1.94, 0.24); sh.lineTo(1.99, 0.50); sh.lineTo(1.94, 0.80); sh.lineTo(1.50, 0.93); sh.lineTo(0.78, 0.98);
  sh.lineTo(-1.45, 0.98); sh.lineTo(-1.84, 0.97); sh.lineTo(-1.96, 0.78); sh.lineTo(-1.92, 0.24);
  const bevel = 0.09;
  const bodyGeo = new THREE.ExtrudeGeometry(sh, { depth: 1.56 - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 14 });
  bodyGeo.translate(0, 0, -(1.56 - 2 * bevel) / 2);
  bodyGeo.computeVertexNormals();
  const body = track(new THREE.Mesh(bodyGeo, paint)); body.castShadow = true; model.add(body);

  // ---- greenhouse ----
  const gh = new THREE.Shape();
  gh.moveTo(-1.50, 0.92); gh.lineTo(-1.24, 1.38); gh.quadraticCurveTo(-1.18, 1.47, -1.0, 1.47); gh.lineTo(0.10, 1.47); gh.quadraticCurveTo(0.22, 1.46, 0.30, 1.40); gh.lineTo(0.86, 0.92); gh.lineTo(-1.50, 0.92);
  const gb = 0.06;
  const ghGeo = new THREE.ExtrudeGeometry(gh, { depth: 1.42 - 2 * gb, bevelEnabled: true, bevelThickness: gb, bevelSize: gb, bevelOffset: -gb, bevelSegments: 3, curveSegments: 10 });
  ghGeo.translate(0, 0, -(1.42 - 2 * gb) / 2); ghGeo.computeVertexNormals();
  const cabin = track(new THREE.Mesh(ghGeo, paint)); cabin.castShadow = true; model.add(cabin);

  // ---- glass ----
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b141c, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.42, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
  const glassParts = [];
  const side = (pts, z) => {
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(s); g.translate(0, 0, z);
    const m = track(new THREE.Mesh(g, glassMat)); model.add(m); glassParts.push(m); return m;
  };
  const doorWin = [[-0.30, 1.02], [0.70, 1.02], [0.12, 1.405], [-0.30, 1.405]];
  const rearWin = [[-1.40, 1.02], [-0.44, 1.02], [-0.44, 1.405], [-1.20, 1.405]];
  const sideGlass = [];
  for (const z of [0.715, -0.715]) { sideGlass.push(side(doorWin, z)); sideGlass.push(side(rearWin, z)); }
  const quad = (a, b, c, d) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); g.computeVertexNormals(); return g; };
  const windshield = track(new THREE.Mesh(quad([0.69, 1.03, -0.62], [0.69, 1.03, 0.62], [0.21, 1.40, 0.60], [0.21, 1.40, -0.60]), glassMat)); windshield.position.x += 0.012; model.add(windshield);
  const rearGlass = track(new THREE.Mesh(quad([-1.43, 1.03, 0.60], [-1.43, 1.03, -0.60], [-1.27, 1.38, -0.58], [-1.27, 1.38, 0.58]), glassMat)); rearGlass.position.x -= 0.012; model.add(rearGlass);
  // cracked overlay textures
  const crackWs = new THREE.MeshBasicMaterial({ map: crackTexture(7, 0.42, 0.55), transparent: true, depthWrite: false, opacity: 0.0, side: THREE.DoubleSide });
  const crackWsMesh = new THREE.Mesh(windshield.geometry, crackWs); crackWsMesh.position.copy(windshield.position); crackWsMesh.position.x += 0.003; model.add(crackWsMesh); crackWsMesh.visible = false;
  const crackRear = new THREE.MeshBasicMaterial({ map: crackTexture(19, 0.6, 0.4), transparent: true, depthWrite: false, opacity: 0.0, side: THREE.DoubleSide });
  const crackRearMesh = new THREE.Mesh(rearGlass.geometry, crackRear); crackRearMesh.position.copy(rearGlass.position); crackRearMesh.position.x -= 0.003; model.add(crackRearMesh); crackRearMesh.visible = false;
  // UVs for the windshield overlay were set by `quad`

  // ---- trim: bumpers, grille, lights, plates, mirrors ----
  const bumperF = track(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.66, 2, 1, 6), chrome)); bumperF.position.set(2.00, 0.36, 0); model.add(bumperF);
  const bumperR = track(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.66, 2, 1, 6), chrome)); bumperR.position.set(-1.99, 0.36, 0); model.add(bumperR);
  const grille = track(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.62, 1, 1, 4), black)); grille.position.set(1.985, 0.56, 0); model.add(grille);
  const stripe = track(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, 0.9), chrome)); stripe.position.set(1.99, 0.69, 0); model.add(stripe);
  // seams (doors, hood, hatch)
  for (const z of [0.79, -0.79]) for (const x of [-0.42, 0.74]) { const m = track(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.56, 0.012), black)); m.position.set(x, 0.66, z); model.add(m); }
  for (const z of [0.795, -0.795]) { const h = track(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), chrome)); h.position.set(0.30, 0.90, z); model.add(h); }
  const hoodSeam = track(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 1.3), black)); hoodSeam.position.set(0.80, 0.985, 0); model.add(hoodSeam);
  // headlights
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffe8b0, emissiveIntensity: 2.5, roughness: 0.2 });
  const lamps = [];
  for (const z of [0.56, -0.56]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.022, 8, 20), chrome); rim.rotation.y = Math.PI / 2; rim.position.set(1.965, 0.68, z); model.add(rim);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), lampMat.clone()); lens.rotation.z = -Math.PI / 2; lens.scale.set(0.6, 1, 1); lens.position.set(1.95, 0.68, z); model.add(lens); lamps.push(lens);
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.12), new THREE.MeshStandardMaterial({ color: 0xff9a20, emissive: 0xff7000, emissiveIntensity: 0.0 })); ind.position.set(1.965, 0.52, z * 1.28); model.add(ind);
  }
  // tail lights
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff1010, emissiveIntensity: 1.2, roughness: 0.3 });
  const tails = [];
  for (const z of [0.66, -0.66]) { const t = track(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.17, 0.22), tailMat)); t.position.set(-1.975, 0.74, z); model.add(t); tails.push(t); }
  // plates
  const plate = (x, rot) => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#e8e4d0'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#1b3f9c'; g.fillRect(0, 0, 22, 64); g.fillStyle = '#111'; g.font = 'bold 40px monospace'; g.fillText('KB-318-QL', 30, 46); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = track(new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.13), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }))); m.position.set(x, 0.43, 0); m.rotation.y = rot; model.add(m); return m; };
  plate(2.054, Math.PI / 2); plate(-2.054, -Math.PI / 2);
  for (const z of [0.86, -0.86]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.12), black); arm.position.set(0.62, 1.04, z * 0.96); model.add(arm); const mir = track(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.16), paint)); mir.position.set(0.58, 1.07, z * 1.03); model.add(mir); }
  // wheel arches (dark liners)
  for (const x of [-1.22, 1.22]) for (const z of [0.55, -0.55]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.385, 0.385, 0.42, 20, 1, true, 0, Math.PI * 2), black); l.rotation.x = Math.PI / 2; l.position.set(x, 0.30, z); l.material = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, side: THREE.BackSide }); model.add(l); }
  // underbody
  const under = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.1, 1.3), black); under.position.set(0, 0.26, 0); model.add(under);

  // ---- wheels ----
  const wheels = [];
  const tireGeo = (() => { const pts = [[0.19, -0.088], [0.265, -0.088], [0.298, -0.06], [0.308, 0], [0.298, 0.06], [0.265, 0.088], [0.19, 0.088]].map(([r, y]) => new THREE.Vector2(r, y)); const g = new THREE.LatheGeometry(pts, 26); g.rotateX(Math.PI / 2); return g; })();
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.3, metalness: 0.9 });
  const spokeMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.5 });
  const wheelDefs = [['fR', 1.22, 0.70], ['fL', 1.22, -0.70], ['rR', -1.22, 0.70], ['rL', -1.22, -0.70]];
  for (const [id, x, z] of wheelDefs) {
    const steer = new THREE.Group(); steer.position.set(x, 0.30, z);
    const spin = new THREE.Group(); steer.add(spin);
    const tire = new THREE.Mesh(tireGeo, rubber); tire.castShadow = true; spin.add(tire);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.17, 18), rimMat); disc.rotation.x = Math.PI / 2; spin.add(disc);
    const outerSign = z > 0 ? 1 : -1;
    for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.02), spokeMat); sp.rotation.z = i * Math.PI * 2 / 5; sp.position.z = 0.09 * outerSign; spin.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12), chrome); hub.rotation.x = Math.PI / 2; hub.position.z = 0.095 * outerSign; spin.add(hub);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 16), black); drum.rotation.x = Math.PI / 2; drum.position.z = -0.095 * outerSign; spin.add(drum);
    model.add(steer);
    wheels.push({ id, steer, spin, x, z });
  }

  // ---- interior ----
  const interior = new THREE.Group(); model.add(interior);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x25272c, roughness: 0.95 });
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x17161a, roughness: 0.7 });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 1.36), dashMat); dash.position.set(0.52, 0.99, 0); interior.add(dash);
  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 1.38), dashMat); dashTop.position.set(0.5, 1.1, 0); dashTop.rotation.z = 0.12; interior.add(dashTop);
  const cluster = makeCluster();
  const clusterMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshStandardMaterial({ map: cluster.tex, emissive: 0xffffff, emissiveMap: cluster.tex, emissiveIntensity: 1.5, roughness: 0.4 }));
  clusterMesh.position.set(0.26, 1.07, -0.36); clusterMesh.rotation.y = -Math.PI / 2; clusterMesh.rotation.z = 0.0; clusterMesh.rotation.x = 0; clusterMesh.rotation.order = 'YXZ'; clusterMesh.rotateX(-0.4); interior.add(clusterMesh);
  const radio = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.2), new THREE.MeshStandardMaterial({ color: 0xff8a2a, emissive: 0xff7a1a, emissiveIntensity: 0.9 })); radio.position.set(0.26, 1.0, 0.1); interior.add(radio);
  // steering wheel
  const steerWheel = new THREE.Group(); steerWheel.position.set(0.3, 1.1, -0.36); steerWheel.rotation.z = -0.35; interior.add(steerWheel);
  const rimW = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 8, 28), new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.6 })); rimW.rotation.y = Math.PI / 2; steerWheel.add(rimW);
  for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.19, 0.016), dashMat); sp.rotation.x = i * Math.PI * 2 / 3 + 0.3; sp.position.set(0, 0, 0); const pivot = new THREE.Group(); pivot.rotation.x = i * Math.PI * 2 / 3 + Math.PI; sp.position.y = 0.095; pivot.add(sp); steerWheel.add(pivot); sp.rotation.x = 0; }
  // seats
  for (const z of [-0.36, 0.36]) {
    const drv = z < 0;
    const sb = new THREE.Mesh(new THREE.BoxGeometry(0.12, drv ? 0.62 : 0.5, 0.44), cloth); sb.position.set(-0.58, drv ? 1.0 : 0.94, z); sb.rotation.z = 0.16; interior.add(sb);
    if (drv) { const hr = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.22), cloth); hr.position.set(-0.64, 1.37, z); interior.add(hr); }
    const sc = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.46), cloth); sc.position.set(-0.30, 0.55, z); interior.add(sc);
  }
  const rearBench = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 1.3), cloth); rearBench.position.set(-1.2, 0.9, 0); rearBench.rotation.z = 0.2; interior.add(rearBench);
  // driver
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a6a58, roughness: 0.8 }), coat = new THREE.MeshStandardMaterial({ color: 0x1d2a3a, roughness: 0.9 }), hair = new THREE.MeshStandardMaterial({ color: 0x15100d, roughness: 1 });
  const driver = new THREE.Group(); driver.position.set(-0.46, 0.0, -0.36); interior.add(driver);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 4, 10), coat); torso.position.set(0, 0.95, 0); torso.scale.set(0.8, 1, 1.25); torso.rotation.z = -0.12; driver.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), skin); neck.position.set(0.03, 1.22, 0); driver.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skin); head.scale.set(0.95, 1.08, 0.9); head.position.set(0.04, 1.34, 0); driver.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair); cap.scale.set(0.98, 1.08, 0.95); cap.position.set(0.035, 1.345, 0); cap.rotation.z = 0.15; driver.add(cap);
  const armGeo = new THREE.CapsuleGeometry(0.045, 0.34, 4, 8);
  const arms = [];
  for (const sgn of [1, -1]) { const a = new THREE.Mesh(armGeo, coat); a.position.set(0.2, 1.06, sgn * 0.17); a.rotation.z = -1.15; a.rotation.x = sgn * 0.15; driver.add(a); arms.push(a); }
  // pendant: brass star on a thread, hangs from the mirror
  const mirrorStem = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.2), dashMat); mirrorStem.position.set(0.16, 1.40, -0.1); interior.add(mirrorStem);
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.055, 0.2), black); mirror.position.set(0.15, 1.38, -0.05); interior.add(mirror);
  const pendant = new THREE.Group(); pendant.position.set(0.15, 1.34, -0.05); interior.add(pendant);
  const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.16, 4), new THREE.MeshBasicMaterial({ color: 0xe6dcc8 })); thread.position.y = -0.08; pendant.add(thread);
  const starShape = new THREE.Shape(); { const n = 5, ro = 0.052, ri = 0.022; for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n + Math.PI / 2, r = i % 2 === 0 ? ro : ri; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (i === 0) starShape.moveTo(px, py); else starShape.lineTo(px, py); } starShape.closePath(); }
  const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  const star = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xe0b050, roughness: 0.22, metalness: 1.0, emissive: 0x6a4a10, emissiveIntensity: 0.35 })); star.position.set(0, -0.19, -0.006); pendant.add(star);
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 1 });
  const liner = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.025, 1.3), linerMat); liner.position.set(-0.55, 1.425, 0); interior.add(liner);
  for (const z of [0.64, -0.64]) {
    const ap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 0.07), linerMat); ap.position.set(0.5, 1.2, z); ap.rotation.z = 0.62; interior.add(ap);
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.06), linerMat); bp.position.set(-0.44, 1.2, z * 1.1); interior.add(bp);
  }
  const header = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 1.3), linerMat); header.position.set(0.17, 1.42, 0); interior.add(header);
  interior.traverse((o) => { if (o.isMesh) o.castShadow = false; });

  // ---- lights ----
  const lights = {};
  const spotL = new THREE.SpotLight(0xfff0d6, 1, 150, 0.46, 0.75, 1.4), spotR = new THREE.SpotLight(0xfff0d6, 1, 150, 0.46, 0.75, 1.4);
  spotL.position.set(1.9, 0.68 + GROUND * 0 , -0.56); spotR.position.set(1.9, 0.68, 0.56);
  const tgtL = new THREE.Object3D(), tgtR = new THREE.Object3D();
  tgtL.position.set(30, 0.0, -1.2); tgtR.position.set(30, 0.0, 1.2);
  model.add(spotL, spotR, tgtL, tgtR); spotL.target = tgtL; spotR.target = tgtR;
  lights.spotL = spotL; lights.spotR = spotR;
  const tailLight = new THREE.PointLight(0xff1a10, 0, 9, 1.8); tailLight.position.set(-3.1, 0.6, 0); model.add(tailLight); lights.tail = tailLight;
  const dashLight = new THREE.PointLight(0xff9a40, 0, 2.2, 2.0); dashLight.position.set(0.1, 1.15, -0.2); interior.add(dashLight); lights.dash = dashLight;
  // light shafts (fake volumetrics)
  const beamMat = (k) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uK: { value: k }, uCol: { value: new THREE.Color(1.0, 0.9, 0.7) }, uLen: { value: 70 }, uFog: { value: 1.0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vA; varying float vD; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vA = -position.y; vD = length(mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uK, uLen, uFog; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; varying float vA; varying float vD;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float ax = clamp(1.0 - vA/uLen, 0.0, 1.0);
        float a = pow(f, 1.6) * uK * uFog * (0.12 + ax*ax*0.9) * smoothstep(0.0, 0.07, ax) * smoothstep(0.0, 0.05, 1.0-ax) * smoothstep(1.5, 22.0, vD); gl_FragColor = vec4(uCol*a, a); }`,
  });
  const beams = [];
  for (const z of [-0.56, 0.56]) {
    const len = 70, rad = Math.tan(0.28) * len;
    const geo = new THREE.ConeGeometry(rad, len, 20, 1, true); geo.translate(0, -len / 2, 0); // apex at origin, opening toward -y
    const m = new THREE.Mesh(geo, beamMat(0.09)); m.rotation.z = -Math.PI / 2 + 0.04; // -y -> +x
    m.position.set(1.95, 0.68, z); m.renderOrder = 5; m.frustumCulled = false; model.add(m); beams.push(m);
  }
  lights.beams = beams;

  // soft glows around the lights (read at any distance)
  const glowTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const glows = [];
  const mkGlow = (x, y, z, color, kind) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); sp.position.set(x, y, z); sp.userData.kind = kind; sp.renderOrder = 7; model.add(sp); glows.push(sp); return sp; };
  mkGlow(2.05, 0.68, 0.56, 0xfff0d0, 'headR'); mkGlow(2.05, 0.68, -0.56, 0xfff0d0, 'headL'); mkGlow(-2.05, 0.74, 0.66, 0xff2a1a, 'tail'); mkGlow(-2.05, 0.74, -0.66, 0xff2a1a, 'tail');
  // ---- API ----
  const _v = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  const dentCenter = new THREE.Vector3(0.1, 0.8, 0);
  function applyDents(dents, tw) {
    const act = dents.filter((d) => d.t <= tw);
    for (const e of deform) {
      const p = e.geo.attributes.position; const b = e.base;
      if (!act.length) { if (e.dirty) { p.array.set(b); p.needsUpdate = true; e.dirty = false; } continue; }
      for (let i = 0; i < p.count; i++) {
        let x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
        let dx = 0, dy = 0, dz = 0;
        for (const d of act) {
          const age = clamp((tw - d.t) / 0.1, 0, 1);
          const R = 0.55 + clamp(d.fn / 160000, 0, 1) * 0.55;
          const cx = d.l[0], cy = d.l[1] - GROUND, cz = d.l[2];
          const ddx = x - cx, ddy = y - cy, ddz = z - cz; const r2 = (ddx * ddx + ddy * ddy + ddz * ddz) / (R * R);
          if (r2 > 4) continue;
          const w = Math.exp(-r2 * 1.5);
          const n = 0.55 + 0.9 * noise2(x * 6.1 + d.t * 3, y * 6.1 + z * 5.3, 11);
          const depth = clamp(d.fn / 200000, 0.05, 0.75) * 0.5 * w * n * age;
          let ix = dentCenter.x - cx, iy = dentCenter.y - cy, iz = dentCenter.z - cz; const il = Math.hypot(ix, iy, iz); ix /= il; iy /= il; iz /= il;
          dx += ix * depth; dy += iy * depth; dz += iz * depth;
          // rippling creases
          const rip = (noise2(x * 14, z * 14 + y * 9, 4) - 0.5) * 0.06 * w * age; dy += rip; dz += rip * 0.5;
        }
        const l = Math.hypot(dx, dy, dz); const mx = 0.5; if (l > mx) { const k = mx / l; dx *= k; dy *= k; dz *= k; }
        p.array[i * 3] = x + dx; p.array[i * 3 + 1] = y + dy; p.array[i * 3 + 2] = z + dz;
      }
      p.needsUpdate = true; e.dirty = true; e.geo.computeVertexNormals();
    }
  }
  return { glows, driverParts: [torso, neck, head, cap], root, model, wheels, lights, lamps, tails, applyDents, cluster, interior, pendant, steerWheel, driver, glassMat, crackWsMesh, crackRearMesh, crackWs, crackRear, sideGlass, windshield, rearGlass, paint, lampMat, tailMat, body, cabin };
}
