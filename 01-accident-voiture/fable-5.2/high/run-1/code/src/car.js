// La voiture : une petite citadine rouge, entièrement construite en code.
import * as THREE from 'three';
import { rng, lerp } from './util.js';

const HEAD_COLOR = new THREE.Color(1.0, 0.80, 0.52);

function extrudeProfile(pts, width, bevel) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1, curveSegments: 4 });
  g.translate(0, 0, -width / 2); g.rotateY(Math.PI / 2);
  return g;
}
function sidePanel(pts, x) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ShapeGeometry(shape); g.rotateY(Math.PI / 2); g.translate(x, 0, 0);
  return g;
}
function quad(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals(); return g;
}

export function buildBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uCol: { value: HEAD_COLOR.clone() }, uInt: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vA = uv.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; varying float vA; uniform vec3 uCol; uniform float uInt;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float e = pow(f, 2.6);
        float along = pow(1.0 - vA, 1.7) * smoothstep(0.0, 0.02, vA);
        gl_FragColor = vec4(uCol * e * along * uInt, 1.0); }`,
  });
}

export function buildCar() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  body.rotation.order = 'YXZ';
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.045, 0.03), roughness: 0.42, metalness: 0.15, envMapIntensity: 1.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.75 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.9 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xa8adb5, roughness: 0.22, metalness: 0.85, envMapIntensity: 2.2 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x030507, roughness: 0.08, metalness: 0.6, envMapIntensity: 2.4, emissive: new THREE.Color(1.0, 0.62, 0.28), emissiveIntensity: 0.04, side: THREE.DoubleSide });
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  // caisse
  const P = [[-1.76, 0.36], [-1.83, 0.50], [-1.81, 0.80], [-1.74, 0.86], [0.60, 0.88], [1.55, 0.78], [1.78, 0.68], [1.83, 0.52], [1.76, 0.36]];
  for (const zc of [1.12, -1.12]) for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; P.push([zc + 0.39 * Math.cos(a), 0.36 + 0.39 * Math.sin(a)]); }
  const lowerGeo = extrudeProfile(P, 1.52, 0.04);
  const lower = add(body, lowerGeo, paint);
  // version froissée de l'avant
  const orig = lowerGeo.attributes.position.array.slice(), crushed = orig.slice(), R = rng(9);
  const jit = new Map();
  for (let i = 0; i < orig.length; i += 3) {
    const x = orig[i], y = orig[i + 1], z = orig[i + 2];
    if (z > 1.0) {
      const w = (z - 1.0) / 0.83, key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
      if (!jit.has(key)) jit.set(key, [(R() - 0.5) * 0.07, (R() - 0.5) * 0.06]);
      const j = jit.get(key);
      crushed[i + 2] = z - 0.26 * w * w - 0.05 * w * (1 - Math.abs(x) / 0.8);
      crushed[i + 1] = y + (y > 0.6 ? 0.10 * Math.sin(w * Math.PI) : 0) + j[1] * w;
      crushed[i] = x * (1 + 0.04 * w) + j[0] * w;
    }
  }
  // habitacle
  add(body, extrudeProfile([[-1.72, 0.84], [-1.46, 1.37], [-0.02, 1.41], [0.66, 0.86]], 1.36, 0.03), paint);
  const WX = 0.716;
  const winRear = [[-1.36, 0.93], [-1.22, 1.29], [-0.62, 1.31], [-0.62, 0.93]];
  const winFront = [[-0.52, 0.93], [-0.52, 1.31], [-0.08, 1.32], [0.36, 0.93]];
  add(body, sidePanel(winRear, WX), glass); add(body, sidePanel(winRear, -WX), glass); add(body, sidePanel(winFront, -WX), glass);
  add(body, quad([0.60, 0.947, 0.607], [-0.60, 0.947, 0.607], [-0.54, 1.357, 0.102], [0.54, 1.357, 0.102]), glass);   // pare-brise
  add(body, quad([-0.58, 0.965, -1.696], [0.58, 0.965, -1.696], [0.52, 1.325, -1.521], [-0.52, 1.325, -1.521]), glass); // lunette
  // portière conducteur (à gauche, +x)
  const aperture = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  const apLow = add(body, quad([0.803, 0.42, 0.45], [0.803, 0.42, -0.5], [0.803, 0.86, -0.5], [0.803, 0.86, 0.45]), aperture);
  const apUp = add(body, sidePanel([[-0.56, 0.88], [-0.56, 1.33], [-0.07, 1.34], [0.42, 0.88]], WX - 0.002), aperture);
  apLow.castShadow = apUp.castShadow = false;
  const door = new THREE.Group(); door.position.set(0.80, 0, 0.50); body.add(door);
  add(door, new THREE.BoxGeometry(0.03, 0.47, 1.03), paint, 0.022, 0.635, -0.525);
  add(door, sidePanel(winFront, 0).translate(WX - 0.80 + 0.002, 0, -0.50), glass);
  add(door, new THREE.BoxGeometry(0.03, 0.03, 0.10), chrome, 0.045, 0.80, -0.92);
  // seuils, pare-chocs
  add(body, new THREE.BoxGeometry(1.5, 0.06, 2.2), dark, 0, 0.33, 0);
  const front = new THREE.Group(), rear = new THREE.Group(); body.add(front, rear);
  add(front, new THREE.BoxGeometry(1.64, 0.13, 0.11), chrome, 0, 0.43, 1.85);
  add(front, new THREE.BoxGeometry(0.72, 0.13, 0.03), dark, 0, 0.615, 1.842);
  add(rear, new THREE.BoxGeometry(1.64, 0.13, 0.11), chrome, 0, 0.43, -1.86);
  // phares
  const headMat = [new THREE.MeshBasicMaterial({ color: 0xffffff }), new THREE.MeshBasicMaterial({ color: 0xffffff })];
  const beamMat = [buildBeamMaterial(), buildBeamMaterial()];
  const beamGeo = new THREE.CylinderGeometry(2.6, 0.09, 16, 28, 1, true); beamGeo.translate(0, 8, 0); beamGeo.rotateX(Math.PI / 2);
  const beams = [];
  [0.54, -0.54].forEach((x, i) => {
    const m = add(front, new THREE.CircleGeometry(0.105, 14), headMat[i], x, 0.615, 1.848); m.castShadow = false;
    add(front, new THREE.RingGeometry(0.105, 0.128, 14), chrome, x, 0.615, 1.847).castShadow = false;
    const b = new THREE.Mesh(beamGeo, beamMat[i]); b.position.set(x, 0.615, 1.86); b.rotation.x = 0.03; b.frustumCulled = false; b.renderOrder = 5;
    front.add(b); beams.push(b);
  });
  const indMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const plateMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.24, 0.18) });
  for (const x of [0.71, -0.71]) {
    add(front, new THREE.BoxGeometry(0.11, 0.06, 0.03), indMat, x, 0.50, 1.872).castShadow = false;
    add(rear, new THREE.BoxGeometry(0.09, 0.12, 0.03), indMat, x * 1.02, 0.70, -1.868).castShadow = false;
    add(rear, new THREE.BoxGeometry(0.24, 0.12, 0.03), tailMat, x * 0.77, 0.70, -1.872).castShadow = false;
    add(body, new THREE.BoxGeometry(0.07, 0.10, 0.13), paint, x * 1.13, 0.96, 0.40);
  }
  add(rear, new THREE.BoxGeometry(0.44, 0.11, 0.02), plateMat, 0, 0.56, -1.872).castShadow = false;
  // galerie de toit
  for (const z of [-0.22, -1.18]) {
    add(body, new THREE.BoxGeometry(1.34, 0.03, 0.05), dark, 0, 1.465, z);
    for (const x of [0.62, -0.62]) add(body, new THREE.BoxGeometry(0.04, 0.07, 0.05), dark, x, 1.43, z);
  }
  const straps = new THREE.Group(); body.add(straps);
  const strapGeo = new THREE.TorusGeometry(0.40, 0.012, 4, 14, Math.PI);
  for (const z of [-0.22, -1.18]) { const s = add(straps, strapGeo, dark, 0, 1.47, z); s.scale.set(1, z < -1 ? 0.62 : 0.95, 1); }
  // roues
  const wheels = [];
  const tyreGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.2, 16); tyreGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.212, 12); hubGeo.rotateZ(Math.PI / 2);
  for (const [x, z] of [[0.70, 1.12], [-0.70, 1.12], [0.70, -1.12], [-0.70, -1.12]]) {
    const steer = new THREE.Group(); steer.position.set(x, 0.31, z); body.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    add(spin, tyreGeo, rubber); add(spin, hubGeo, chrome); add(spin, new THREE.BoxGeometry(0.218, 0.035, 0.34), dark); add(spin, new THREE.BoxGeometry(0.218, 0.34, 0.035), dark); add(spin, new THREE.CylinderGeometry(0.06, 0.06, 0.225, 8).rotateZ(Math.PI / 2), dark);
    wheels.push({ steer, spin, front: z > 0 });
  }
  // lumières
  const spot = new THREE.SpotLight(HEAD_COLOR, 0, 130, 0.52, 0.8, 1.6);
  spot.position.set(0, 0.68, 1.95); spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024); spot.shadow.camera.near = 0.6; spot.shadow.camera.far = 110; spot.shadow.bias = -0.0015; spot.shadow.normalBias = 0.04;
  const spotTarget = new THREE.Object3D(); spotTarget.position.set(0, 0.42, 14);
  body.add(spot, spotTarget); spot.target = spotTarget;
  const tailLight = new THREE.PointLight(new THREE.Color(1.0, 0.06, 0.03), 0, 16, 1.8); tailLight.position.set(0, 0.5, -2.9); body.add(tailLight);
  const hazF = new THREE.PointLight(new THREE.Color(1.0, 0.42, 0.06), 0, 50, 1.12); hazF.position.set(0.5, 0.9, 2.3); body.add(hazF);
  const hazR = new THREE.PointLight(new THREE.Color(1.0, 0.42, 0.06), 0, 50, 1.12); hazR.position.set(-0.5, 0.75, -2.45); body.add(hazR);
  const cabin = new THREE.PointLight(new THREE.Color(1.0, 0.66, 0.34), 0, 7, 1.6); cabin.position.set(0.5, 1.15, -0.1); body.add(cabin);

  let crushedNow = -1;
  function set(p, L) {
    root.position.set(p.x, p.y, p.z);
    body.rotation.set(p.pitch, p.yaw, p.roll);
    body.position.y = -0.02 * Math.abs(p.pitch) * 10;
    for (const w of wheels) { w.spin.rotation.x = p.spin; if (w.front) w.steer.rotation.y = p.steer * 0.55; }
    if (p.crush !== crushedNow) {
      crushedNow = p.crush;
      lowerGeo.attributes.position.array.set(p.crush ? crushed : orig); lowerGeo.attributes.position.needsUpdate = true; lowerGeo.computeVertexNormals();
      front.position.set(0, p.crush ? 0.03 : 0, p.crush ? -0.26 : 0); front.rotation.set(p.crush ? -0.10 : 0, p.crush ? 0.05 : 0, p.crush ? 0.04 : 0);
      straps.visible = !p.crush;
    }
    headMat[0].color.copy(HEAD_COLOR).multiplyScalar(0.02 + 20 * L.headL);
    headMat[1].color.copy(HEAD_COLOR).multiplyScalar(0.02 + 20 * L.headR);
    beamMat[0].uniforms.uInt.value = 0.55 * L.headL; beamMat[1].uniforms.uInt.value = 0.55 * L.headR;
    beams[0].visible = L.headL > 0.01; beams[1].visible = L.headR > 0.01;
    const hs = L.headL + L.headR;
    spot.intensity = 80 * hs * (p.crush ? 0.45 : 1);
    spot.position.x = hs > 0 ? 0.54 * (L.headL - L.headR) / hs : 0;
    spotTarget.position.x = spot.position.x * 0.6;
    tailMat.color.setRGB(1.0, 0.05, 0.02).multiplyScalar(0.25 + 5.5 * L.tail);
    tailLight.intensity = 0.35 + 4.2 * L.brake;
    indMat.color.setRGB(1.0, 0.36, 0.04).multiplyScalar(0.05 + 12 * L.haz);
    hazF.intensity = 4.6 * L.haz; hazR.intensity = 4.6 * L.haz;
    cabin.intensity = 1.3 * L.interior;
    glass.emissiveIntensity = 0.008 + 0.085 * L.interior;
    aperture.color.setRGB(1.0, 0.60, 0.26).multiplyScalar(0.01 + 0.38 * L.interior);
    apLow.visible = apUp.visible = L.door < -0.01;
    door.rotation.y = L.door;
  }
  return { root, body, front, set, spot, hazF, hazR, tailLight, HEAD_COLOR };
}
