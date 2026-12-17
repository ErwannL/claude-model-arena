// La voiture : un break des années 80, construit pièce par pièce.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { NOISE } from './glsl.js';

export const CAR = { wheelR: 0.31, axleZ: 1.35, trackX: 0.73, len: 4.7, width: 1.74 };

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function beam(p0, p1, w, d, mat) {
  const dir = p1.clone().sub(p0);
  const len = dir.length();
  const g = new RoundedBoxGeometry(w, len, d, 2, Math.min(w, d) * 0.35);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(p0).add(p1).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
  return m;
}
function quad(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a.toArray(), ...b.toArray(), ...c.toArray(), ...d.toArray()], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}
function rbox(w, h, d, r, mat, x, y, z) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat);
  m.position.set(x, y, z);
  return m;
}

export function buildCar() {
  const root = new THREE.Group();      // position / orientation dans le monde
  const body = new THREE.Group();      // carrosserie (tangage, roulis de suspension)
  root.add(body);

  // ---------------- matériaux
  const paint = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.30, 0.018, 0.016), roughness: 0.38, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.07, envMapIntensity: 1.0 });
  const chrome = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.85, 0.86, 0.88), metalness: 1.0, roughness: 0.16 });
  const black = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.012, 0.013), roughness: 0.55 });
  const rubber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.02), roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.56, 0.58), metalness: 0.85, roughness: 0.3 });
  const interior = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.03, 0.028), roughness: 0.85 });
  const fabric = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.06, 0.045, 0.035), roughness: 1.0 });
  const glass = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.015, 0.02, 0.025), roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.2, specularIntensity: 1.0, ior: 1.6 });
  const headLens = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(1.0, 0.93, 0.80), emissiveIntensity: 0, roughness: 0.1 });
  const headLensR = headLens.clone();
  const tailLens = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.25, 0.01, 0.01), emissive: new THREE.Color(1.0, 0.04, 0.02), emissiveIntensity: 0, roughness: 0.2 });
  const amber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.35, 0.15, 0.02), emissive: new THREE.Color(1.0, 0.42, 0.04), emissiveIntensity: 0, roughness: 0.2 });
  const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.7, 0.7, 0.68), roughness: 0.5 });
  const dials = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.55, 0.18) });
  const mats = { paint, chrome, black, rubber, steel, interior, fabric, glass, headLens, headLensR, tailLens, amber, plate, dials };

  // ---------------- caisse : flancs extrudés (profil latéral), bloc avant, panneaux
  const s = new THREE.Shape();
  s.moveTo(-2.25, 0.29);
  s.lineTo(-1.82, 0.27);
  s.absarc(-1.35, 0.31, 0.44, Math.PI - 0.09, 0.09, true);
  s.lineTo(0.91, 0.27);
  s.absarc(1.35, 0.31, 0.44, Math.PI - 0.09, 0.09, true);
  s.lineTo(2.33, 0.29);
  s.quadraticCurveTo(2.39, 0.30, 2.39, 0.40);
  s.lineTo(2.38, 0.89);
  s.lineTo(-0.86, 0.90);
  s.lineTo(-2.18, 0.84);
  s.quadraticCurveTo(-2.29, 0.835, -2.30, 0.76);
  s.lineTo(-2.30, 0.40);
  s.quadraticCurveTo(-2.29, 0.30, -2.25, 0.29);
  const W = CAR.width, sideT = 0.07;
  const sideGeo = new THREE.ExtrudeGeometry(s, { depth: sideT - 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 3, curveSegments: 14 });
  sideGeo.rotateY(-Math.PI / 2);
  sideGeo.computeVertexNormals();
  const sides = [];
  for (const sd of [-1, 1]) {
    const m = new THREE.Mesh(sideGeo, paint);
    // l'extrusion part de x=0 vers -x : on la place contre chaque flanc
    m.position.x = sd > 0 ? W / 2 - 0.02 : -W / 2 + sideT - 0.02;
    body.add(m); sides.push(m);
  }
  // bloc moteur entre les roues
  const fs = new THREE.Shape();
  fs.moveTo(-2.27, 0.32); fs.lineTo(-0.86, 0.32); fs.lineTo(-0.86, 0.89); fs.lineTo(-2.18, 0.83); fs.quadraticCurveTo(-2.28, 0.82, -2.29, 0.74); fs.lineTo(-2.27, 0.32);
  const fGeo = new THREE.ExtrudeGeometry(fs, { depth: 1.2, bevelEnabled: false });
  fGeo.rotateY(-Math.PI / 2); fGeo.translate(0.6, 0, 0);
  body.add(new THREE.Mesh(fGeo, paint));
  // face avant (tôle entre calandre et ailes)
  body.add(rbox(W - 0.06, 0.46, 0.06, 0.03, paint, 0, 0.58, -2.27));
  // panneau arrière (hayon, partie basse)
  body.add(rbox(W - 0.06, 0.58, 0.07, 0.03, paint, 0, 0.60, 2.35));
  // garnitures intérieures sombres des portes
  for (const sd of [-1, 1]) body.add(rbox(0.03, 0.42, 3.0, 0.01, interior, sd * (W / 2 - 0.09), 0.66, 0.75));
  const lower = sides[0];

  // passages de roue (sombres), pour ne pas voir à travers
  const wellMat = new THREE.MeshStandardMaterial({ color: 0x040404, roughness: 1 });
  for (const z of [-CAR.axleZ, CAR.axleZ]) for (const sd of [-1, 1]) body.add(rbox(0.26, 0.42, 0.92, 0.05, wellMat, sd * 0.70, 0.54, z));
  // bas du tableau de bord / pédalier (sombre)
  body.add(rbox(W - 0.2, 0.52, 0.40, 0.03, interior, 0, 0.56, -0.68));
  // plancher
  body.add(rbox(W - 0.1, 0.05, 4.3, 0.02, black, 0, 0.30, 0.05));
  // plancher du coffre (break)
  body.add(rbox(W - 0.16, 0.04, 0.9, 0.02, interior, 0, 0.62, 1.90));

  // ---------------- capot (pièce séparée : il se soulèvera après le choc)
  const hoodPivot = new THREE.Group();
  hoodPivot.position.set(0, 0.905, -0.88);
  const hood = new THREE.Mesh(new RoundedBoxGeometry(W - 0.12, 0.03, 1.32, 2, 0.012), paint);
  hood.position.set(0, -0.025, -0.66);
  hood.rotation.x = -0.045;
  hoodPivot.add(hood);
  body.add(hoodPivot);

  // ---------------- habitacle : montants, pavillon, vitres
  const cab = new THREE.Group();       // groupe déformable (toit écrasé)
  cab.position.set(0, 0.90, 0);
  body.add(cab);
  const y0 = 0, yT = 0.51; // relatif à la ceinture de caisse
  const xb = 0.735, xt = 0.675;
  const pil = (zb, zt, w, side) => beam(V(side * xb, y0, zb), V(side * xt, yT, zt), 0.07, w, paint);
  for (const sd of [-1, 1]) {
    cab.add(pil(-0.86, -0.20, 0.08, sd));   // montant A
    cab.add(pil(0.50, 0.46, 0.085, sd));    // montant B
    cab.add(pil(1.50, 1.50, 0.11, sd));     // montant C
    cab.add(pil(2.33, 2.22, 0.16, sd));     // montant D
    // joint chromé sous les vitres
    cab.add(beam(V(sd * 0.74, 0.0, -0.86), V(sd * 0.74, 0.0, 2.34), 0.02, 0.025, chrome));
  }
  const roof = new THREE.Mesh(new RoundedBoxGeometry(1.44, 0.07, 2.56, 3, 0.03), paint);
  roof.position.set(0, yT + 0.015, 1.01);
  cab.add(roof);
  const liner = rbox(1.36, 0.02, 2.40, 0.008, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.095, 0.085), roughness: 1.0 }), 0, yT - 0.03, 1.02);
  cab.add(liner);
  // barres de toit
  for (const sd of [-1, 1]) {
    cab.add(rbox(0.035, 0.03, 1.95, 0.012, black, sd * 0.56, yT + 0.09, 1.10));
    for (const z of [0.2, 1.1, 2.0]) cab.add(rbox(0.05, 0.045, 0.06, 0.01, black, sd * 0.56, yT + 0.06, z));
  }
  // vitres
  const glassParts = {};
  glassParts.wind = new THREE.Mesh(quad(V(-0.69, 0.01, -0.84), V(0.69, 0.01, -0.84), V(0.64, yT - 0.02, -0.215), V(-0.64, yT - 0.02, -0.215)), glass);
  cab.add(glassParts.wind);
  const sideWin = (z0, z1, z0t, z1t, sd) => {
    const xbI = sd * 0.715, xtI = sd * 0.66;
    return new THREE.Mesh(quad(V(xbI, 0.01, z0), V(xbI, 0.01, z1), V(xtI, yT - 0.02, z1t), V(xtI, yT - 0.02, z0t)), glass);
  };
  for (const sd of [-1, 1]) {
    const k = sd < 0 ? 'L' : 'R';
    glassParts['front' + k] = sideWin(-0.80, 0.46, -0.24, 0.42, sd);
    glassParts['rear' + k] = sideWin(0.54, 1.44, 0.50, 1.44, sd);
    glassParts['quarter' + k] = sideWin(1.56, 2.27, 1.56, 2.15, sd);
    cab.add(glassParts['front' + k], glassParts['rear' + k], glassParts['quarter' + k]);
  }
  glassParts.rear = new THREE.Mesh(quad(V(0.62, 0.03, 2.36), V(-0.62, 0.03, 2.36), V(-0.60, yT - 0.03, 2.25), V(0.60, yT - 0.03, 2.25)), glass);
  cab.add(glassParts.rear);

  // pare-brise fissuré (apparaît après le premier choc)
  const crackMat = new THREE.ShaderMaterial({
    uniforms: { uAmt: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${NOISE}
      uniform float uAmt; varying vec2 vUv;
      void main(){
        vec2 p = vUv * vec2(5.0, 2.4);
        // Voronoï : lignes de fracture
        vec2 ip = floor(p), fp = fract(p);
        float d1 = 8.0, d2 = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j));
          vec2 o = vec2(hash12(ip + g), hash12(ip + g + 7.7));
          float d = length(g + o - fp);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        float edge = 1.0 - smoothstep(0.0, 0.035, d2 - d1);
        vec2 c = vUv - vec2(0.72, 0.42);
        float rad = abs(sin(atan(c.y, c.x) * 9.0 + hash12(floor(vec2(atan(c.y, c.x) * 9.0)))*3.0));
        float radial = (1.0 - smoothstep(0.0, 0.04, rad * length(c))) * smoothstep(0.6, 0.0, length(c));
        float a = max(edge * smoothstep(0.9, 0.1, length(c)), radial) * uAmt;
        gl_FragColor = vec4(vec3(0.75, 0.8, 0.85) * a * 0.9, a * 0.8);
      }`,
  });
  const crack = new THREE.Mesh(glassParts.wind.geometry, crackMat);
  crack.renderOrder = 2;
  cab.add(crack);

  // ---------------- face avant
  body.add(rbox(1.84, 0.14, 0.17, 0.05, black, 0, 0.40, -2.33));               // pare-chocs
  body.add(rbox(1.80, 0.03, 0.02, 0.01, chrome, 0, 0.455, -2.415));             // jonc chromé
  body.add(rbox(0.66, 0.17, 0.04, 0.015, black, 0, 0.625, -2.30));              // calandre
  for (let i = 0; i < 5; i++) body.add(rbox(0.62, 0.008, 0.02, 0.003, chrome, 0, 0.56 + i * 0.033, -2.322));
  body.add(rbox(0.70, 0.205, 0.02, 0.01, chrome, 0, 0.625, -2.296));
  const heads = [];
  for (const sd of [-1, 1]) {
    body.add(rbox(0.33, 0.18, 0.03, 0.012, chrome, sd * 0.535, 0.635, -2.297));
    const hl = rbox(0.30, 0.15, 0.03, 0.01, sd < 0 ? headLens : headLensR, sd * 0.535, 0.635, -2.305);
    body.add(hl); heads.push(hl);
    body.add(rbox(0.13, 0.15, 0.06, 0.02, amber, sd * 0.79, 0.635, -2.27));    // clignotant avant
    body.add(rbox(0.04, 0.07, 0.10, 0.015, amber, sd * 0.875, 0.58, -1.95));   // répétiteur latéral
  }
  body.add(rbox(0.46, 0.11, 0.015, 0.008, plate, 0, 0.40, -2.425));

  // ---------------- arrière
  body.add(rbox(1.84, 0.14, 0.17, 0.05, black, 0, 0.42, 2.42));
  for (const sd of [-1, 1]) {
    body.add(rbox(0.17, 0.30, 0.04, 0.012, tailLens, sd * 0.73, 0.64, 2.39));
    body.add(rbox(0.17, 0.08, 0.04, 0.012, amber, sd * 0.73, 0.83, 2.385));
  }
  body.add(rbox(0.48, 0.12, 0.015, 0.008, plate, 0, 0.66, 2.395));
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 10), steel);
  exhaust.rotation.x = Math.PI / 2; exhaust.position.set(-0.45, 0.24, 2.35);
  body.add(exhaust);

  // ---------------- côtés : baguettes, joints de portes, poignées, rétroviseurs
  for (const sd of [-1, 1]) {
    body.add(rbox(0.03, 0.05, 4.1, 0.012, black, sd * 0.885, 0.55, 0.05));
    for (const z of [-0.86, 0.50, 1.50]) body.add(rbox(0.004, 0.58, 0.006, 0.002, black, sd * 0.872, 0.60, z));
    for (const z of [0.36, 1.36]) body.add(rbox(0.02, 0.025, 0.13, 0.008, chrome, sd * 0.875, 0.80, z));
    body.add(beam(V(sd * 0.80, 0.93, -0.72), V(sd * 0.92, 0.99, -0.70), 0.03, 0.03, black));
    body.add(rbox(0.08, 0.10, 0.14, 0.02, black, sd * 0.96, 1.00, -0.70));
  }

  // ---------------- roues
  const tireProfile = [];
  const tr0 = 0.20, tr1 = CAR.wheelR, tw = 0.095;
  tireProfile.push(new THREE.Vector2(tr0, -tw));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI / 2; tireProfile.push(new THREE.Vector2(tr1 - 0.035 + Math.cos(a) * 0.035, -tw + 0.035 + Math.sin(a) * 0.035)); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; tireProfile.push(new THREE.Vector2(tr1 - 0.035 + Math.cos(a) * 0.035, tw - 0.035 + Math.sin(a) * 0.035)); }
  tireProfile.push(new THREE.Vector2(tr0, tw));
  const tireGeo = new THREE.LatheGeometry(tireProfile, 32);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.17, 24); rimGeo.rotateZ(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.03, 24); capGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const steerG = new THREE.Group();
    steerG.position.set(sx * CAR.trackX, CAR.wheelR, sz * CAR.axleZ);
    const spinG = new THREE.Group();
    steerG.add(spinG);
    spinG.add(new THREE.Mesh(tireGeo, rubber));
    spinG.add(new THREE.Mesh(rimGeo, black));
    const cap = new THREE.Mesh(capGeo, steel); cap.position.x = sx * 0.085; spinG.add(cap);
    // repère visible pour lire la rotation (valve / motif d'enjoliveur)
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const nut = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.025), black);
      nut.position.set(sx * 0.1, Math.cos(a) * 0.1, Math.sin(a) * 0.1);
      nut.rotation.x = -a;
      spinG.add(nut);
    }
    root.add(steerG);
    wheels.push({ steer: steerG, spin: spinG, front: sz < 0, side: sx });
  }

  // ---------------- intérieur
  const dash = new THREE.Group();
  dash.add(rbox(1.44, 0.16, 0.42, 0.05, interior, 0, 0.86, -0.66));
  const dtop = rbox(1.44, 0.05, 0.30, 0.02, interior, 0, 0.95, -0.72); dtop.rotation.x = 0.12; dash.add(dtop);
  dash.add(rbox(0.46, 0.08, 0.18, 0.03, interior, -0.37, 0.985, -0.52)); // casquette du combiné
  body.add(dash);
  for (const dx of [-0.10, 0.10]) {
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.048, 24), dials);
    dial.position.set(-0.37 + dx, 0.925, -0.442);
    dial.rotation.y = Math.PI; dial.rotation.x = 0.35;
    dial.rotation.order = 'YXZ';
    body.add(dial);
  }
  const radio = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.035), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.9, 0.55) }));
  radio.position.set(0.04, 0.83, -0.449); radio.rotation.y = Math.PI;
  body.add(radio);
  const wheelG = new THREE.Group();
  wheelG.position.set(-0.37, 0.86, -0.36);
  wheelG.rotation.x = 1.15;
  const steerSpin = new THREE.Group();
  wheelG.add(steerSpin);
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.017, 10, 48), interior);
  swRim.rotation.x = Math.PI / 2;
  steerSpin.add(swRim);
  steerSpin.add(rbox(0.36, 0.02, 0.05, 0.008, interior, 0, 0, 0.0));
  steerSpin.add(rbox(0.05, 0.02, 0.18, 0.008, interior, 0, 0, 0.09));
  steerSpin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.06, 16), interior));
  body.add(wheelG);
  const steerPivot = steerSpin;
  body.add(beam(V(-0.37, 0.83, -0.40), V(-0.37, 0.78, -0.62), 0.06, 0.06, interior));
  // sièges
  for (const sd of [-1, 1]) {
    body.add(rbox(0.50, 0.13, 0.50, 0.05, fabric, sd * 0.37, 0.46, 0.14));
    const back = rbox(0.50, 0.62, 0.12, 0.05, fabric, sd * 0.37, 0.80, 0.44); back.rotation.x = 0.2; body.add(back);
    body.add(rbox(0.26, 0.14, 0.10, 0.04, fabric, sd * 0.37, 1.18, 0.53));
  }
  body.add(rbox(1.36, 0.13, 0.52, 0.05, fabric, 0, 0.45, 1.12));
  const rb = rbox(1.36, 0.55, 0.12, 0.05, fabric, 0, 0.76, 1.42); rb.rotation.x = 0.15; body.add(rb);
  // rétroviseur intérieur + porte-bonheur suspendu
  const mirror = rbox(0.22, 0.06, 0.03, 0.012, black, 0.02, 1.33, -0.27);
  body.add(mirror);
  body.add(beam(V(0.02, 1.405, -0.25), V(0.02, 1.34, -0.27), 0.015, 0.015, black));
  const charm = new THREE.Group();
  charm.position.set(0.04, 1.30, -0.265);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.12, 4), black);
  string.position.y = -0.06; charm.add(string);
  const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.9, 0.78, 0.45), metalness: 0.7, roughness: 0.22, emissive: new THREE.Color(0.05, 0.03, 0.01) }));
  pendant.scale.set(0.8, 1.4, 0.3); pendant.position.y = -0.135;
  charm.add(pendant);
  body.add(charm);

  // conductrice / conducteur (silhouette), bonnet de laine
  const driver = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.35, 0.22, 0.17), roughness: 0.7 });
  const coat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.05, 0.07, 0.10), roughness: 0.95 });
  const knit = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.32, 0.05, 0.04), roughness: 1.0 });
  const torso = rbox(0.42, 0.50, 0.24, 0.1, coat, -0.37, 0.80, 0.33); torso.rotation.x = 0.15; driver.add(torso);
  driver.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), skin).translateX(-0.37).translateY(1.07).translateZ(0.27));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), skin); head.scale.set(0.92, 1.12, 1.0); head.position.set(-0.37, 1.17, 0.24); driver.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.104, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), knit); hat.position.set(-0.37, 1.20, 0.25); driver.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), knit); pom.position.set(-0.37, 1.31, 0.26); driver.add(pom);
  for (const sd of [-1, 1]) driver.add(beam(V(-0.37 + sd * 0.19, 1.0, 0.32), V(-0.37 + sd * 0.16, 0.88, -0.30), 0.075, 0.075, coat));
  const hands = [];
  for (const sd of [-1, 1]) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), coat); h.scale.set(1, 0.8, 1.3); h.position.set(-0.37 + sd * 0.17, 0.89, -0.31); driver.add(h); hands.push(h); }
  body.add(driver);

  // ---------------- lumières
  const headL = new THREE.SpotLight(new THREE.Color(1.0, 0.90, 0.74), 0, 160, 0.42, 0.8, 2.0);
  const headR = new THREE.SpotLight(new THREE.Color(1.0, 0.90, 0.74), 0, 160, 0.42, 0.8, 2.0);
  headL.position.set(-0.53, 0.64, -2.36); headR.position.set(0.53, 0.64, -2.36);
  headL.target.position.set(-0.8, -0.6, -24); headR.target.position.set(0.8, -0.6, -24);
  headL.castShadow = true;
  headL.shadow.mapSize.set(1024, 1024); headL.shadow.bias = -0.0006; headL.shadow.camera.near = 0.3; headL.shadow.camera.far = 90;
  body.add(headL, headL.target, headR, headR.target);
  const tail = new THREE.PointLight(new THREE.Color(1.0, 0.05, 0.02), 0, 9, 2);
  tail.position.set(0, 0.45, 3.3);
  body.add(tail);
  const hazF = new THREE.PointLight(new THREE.Color(1.0, 0.45, 0.06), 0, 14, 2);
  const hazR = new THREE.PointLight(new THREE.Color(1.0, 0.45, 0.06), 0, 14, 2);
  hazF.position.set(0, 0.65, -2.75); hazR.position.set(0, 0.85, 2.7);
  body.add(hazF, hazR);
  const dashLight = new THREE.PointLight(new THREE.Color(1.0, 0.62, 0.32), 0.0, 1.0, 2);
  dashLight.position.set(-0.37, 0.93, -0.40);
  body.add(dashLight);

  // ---------------- faisceaux visibles dans l'air (cônes additifs)
  const beamMat = (seed) => new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 }, uTime: { value: 0 }, uSeed: { value: seed } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying float vZ; varying vec3 vN; varying vec3 vV; varying vec3 vL;
      void main(){ vZ = position.z * 30.0; vL = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${NOISE}
      uniform float uI, uTime, uSeed; varying float vZ; varying vec3 vN; varying vec3 vV; varying vec3 vL;
      void main(){
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float along = exp(-vZ * 0.12) * smoothstep(0.3, 3.0, vZ);
        float dust = 0.55 + 0.45 * vnoise(vL.xy * 1.5 + vec2(uTime * 0.7, vZ * 0.4 + uSeed));
        float a = uI * edge * along * dust * 0.035;
        gl_FragColor = vec4(vec3(1.0, 0.92, 0.80) * a, 1.0);
      }`,
  });
  const coneGeo = new THREE.ConeGeometry(1, 1, 40, 1, true);
  coneGeo.translate(0, -0.5, 0); coneGeo.rotateX(-Math.PI / 2); // apex à l'origine, ouverture vers -Z
  const mkBeam = (light, seed) => {
    const m = new THREE.Mesh(coneGeo, beamMat(seed));
    m.position.copy(light.position);
    m.lookAt(light.target.position);
    const L = 30; m.scale.set(L * Math.tan(0.30), L * Math.tan(0.30), L);
    m.renderOrder = 5;
    m.frustumCulled = false;
    body.add(m);
    return m;
  };
  // orientation du cône : on vise la cible des phares
  const beamL = mkBeam(headL, 1.0), beamR = mkBeam(headR, 2.0);

  const parts = { head, hat, pom, torso, lower, hoodPivot, hood, cab, roof, glassParts, crack, crackMat, heads, steerPivot, charm, driver, dash };
  return { root, body, wheels, mats, parts, lights: { headL, headR, tail, hazF, hazR, dashLight, beamL, beamR } };
}
