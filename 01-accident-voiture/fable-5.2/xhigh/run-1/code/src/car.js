// La voiture : une petite citadine rouge imaginaire, modélisée à la main (profils extrudés,
// boîtes chanfreinées). Repère local : +X = avant, +Y = haut, +Z = droite, origine au sol
// entre les essieux. Une « cible de déformation » permet de la cabosser progressivement.
import * as THREE from 'three';
import { Kit, M, C, bevelBox, blob, creasedNormals } from './kit.js';
import { patch } from './sky.js';
import { smoothstep, noise2, lerp, clamp } from './util.js';

export const CAR = { wheelR: 0.30, axleF: 1.16, axleR: -1.16, track: 0.70, eye: new THREE.Vector3(-0.06, 1.165, -0.35) };

// rétrécissement en plan vers le nez / la poupe + flancs rentrants vers le haut
function shapeBody(v) {
  v.z *= 1 - 0.075 * smoothstep(0.9, 1.9, v.x) - 0.05 * smoothstep(0.9, 1.9, -v.x);
  v.z *= 1 - 0.05 * smoothstep(0.55, 0.92, v.y);
}
function shapeCabin(v) { v.z *= 1 - 0.17 * smoothstep(0.905, 1.41, v.y); v.z *= 1 - 0.05 * smoothstep(0.9, 1.9, -v.x); }

// la tôle froissée : avant enfoncé, capot plissé, toit affaissé, bosses
function crumple(v) {
  const n = (a, b) => noise2(v.x * 2.3 + a, v.z * 2.3 + v.y * 1.7 + b);
  if (v.x > 0.75) {
    const f = (v.x - 0.75) / 1.1;
    v.x -= 0.34 * f * f + 0.05 * f * n(1, 2);
    if (v.y > 0.6) v.y += 0.10 * Math.sin(Math.min(f, 1) * Math.PI) * (0.6 + 0.4 * n(5, 1));
    v.z *= 1 + 0.05 * f;
    v.y -= 0.05 * f * smoothstep(0, -0.7, v.z);       // l'angle avant gauche a pris le choc
  }
  if (v.y > 0.95) {
    const g = (v.y - 0.95) / 0.47;
    v.y -= g * (0.10 + 0.07 * n(3, 9)) * (1 + 0.5 * smoothstep(0.2, -0.7, v.z));
    v.x += 0.05 * g * n(7, 4); v.z += 0.04 * g * n(2, 8);
  }
  if (v.z < -0.5 && v.y > 0.35 && v.y < 0.93) v.z += 0.07 * Math.exp(-((v.x + 0.2) ** 2) / 0.5);
  v.x += 0.022 * n(11, 3); v.y += 0.022 * n(4, 13); v.z += 0.022 * n(9, 6);
}

function withDamage(geom) {
  const p = geom.attributes.position, m = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); crumple(v); m[i * 3] = v.x; m[i * 3 + 1] = v.y; m[i * 3 + 2] = v.z; }
  geom.morphAttributes.position = [new THREE.BufferAttribute(m, 3)];
  if (!geom.index) {
    geom.setAttribute('normal', new THREE.BufferAttribute(creasedNormals(p.array), 3));
    geom.morphAttributes.normal = [new THREE.BufferAttribute(creasedNormals(m, p.array), 3)];
  }
  return geom;
}
function smooth(geom) { if (!geom.index) geom.setAttribute('normal', new THREE.BufferAttribute(creasedNormals(geom.attributes.position.array), 3)); return geom; }
function deform(geom, fn) {
  const p = geom.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  return geom;
}
function extrude(shape, width, bevel, curveSegments = 7) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2, steps: 1, curveSegments });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  return g;
}
const poly = (pts) => { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.closePath(); return s; };

export function buildCar() {
  const root = new THREE.Group();          // pose monde (donnée par la simulation)
  const car = new THREE.Group(); root.add(car);
  const morphs = [];                       // tout ce qui se cabosse
  const RED = C(0xc7281c), RED_DARK = C(0x8e1c14), BAY = C(0x17171a), DARK = C(0x141416), RUBBER = C(0x18181a), CHROME = C(0xd9d6cf);

  const paint = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.12, envMapIntensity: 0.8 }));
  const trim = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.0, flatShading: true, envMapIntensity: 0.5 }));
  const chrome = patch(new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.18, metalness: 1.0, flatShading: true, envMapIntensity: 1.3 }));
  const glass = patch(new THREE.MeshStandardMaterial({ color: 0x55667a, roughness: 0.05, metalness: 1.0, envMapIntensity: 1.0 }));
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const blinkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const mesh = (geom, mat, parent = car, dmg = true) => {
    if (dmg) { withDamage(geom); }
    const m = new THREE.Mesh(geom, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m);
    if (dmg) { m.morphTargetInfluences = [0]; morphs.push(m); }
    return m;
  };

  // ---------------- caisse
  const s = new THREE.Shape();
  s.moveTo(-1.74, 0.25); s.lineTo(-1.84, 0.42); s.lineTo(-1.85, 0.74); s.lineTo(-1.76, 0.905);
  s.lineTo(0.66, 0.915); s.lineTo(1.20, 0.865); s.lineTo(1.64, 0.775); s.lineTo(1.83, 0.66); s.lineTo(1.86, 0.42); s.lineTo(1.75, 0.25);
  s.lineTo(1.52, 0.25); s.absarc(1.16, 0.27, 0.36, 0, Math.PI, false);
  s.lineTo(-0.80, 0.25); s.absarc(-1.16, 0.27, 0.36, 0, Math.PI, false);
  s.closePath();
  {
    const g = deform(extrude(s, 1.56, 0.055), shapeBody);
    const k = new Kit();
    // sous le capot (caché tant qu'il est fermé) : baie moteur sombre
    k.add(g, null, (c, n) => (n.y > 0.75 && c.x > 0.72 && c.x < 1.58 && Math.abs(c.z) < 0.62 ? BAY : (n.y < -0.5 ? DARK : RED)), 0.02);
    mesh(k.build(), paint);
  }
  // capot : panneau séparé, articulé au pied du pare-brise
  const hoodPivot = new THREE.Group(); hoodPivot.position.set(0.70, 0.918, 0); car.add(hoodPivot);
  {
    const hs = poly([[0.0, 0.0], [0.50, -0.046], [0.94, -0.136], [0.95, -0.118], [0.50, -0.024], [0.0, 0.022]]);
    const g = extrude(hs, 1.36, 0.012, 2);
    deform(g, (v) => { v.z *= 1 - 0.075 * smoothstep(0.2, 1.2, v.x); });
    const k = new Kit().add(g, null, RED, 0.015);
    const m = mesh(smooth(k.build()), paint, hoodPivot, false);
    m.userData.hood = true;
  }
  // ---------------- pavillon
  const cs = poly([[-1.76, 0.90], [-1.61, 1.29], [-1.34, 1.405], [0.12, 1.41], [0.26, 1.37], [0.72, 0.90]]);
  {
    const g = deform(extrude(cs, 1.42, 0.06), shapeCabin);
    mesh(new Kit().add(g, null, RED, 0.02).build(), paint).userData.exterior = true;
  }
  // ---------------- vitres (panneaux posés juste devant la tôle)
  const glassParts = [];
  const sideWin = (pts, side) => {
    const g = new THREE.ExtrudeGeometry(poly(pts), { depth: 0.012, bevelEnabled: false });
    g.translate(0, 0, 0.716); deform(g, shapeCabin);
    if (side < 0) { g.scale(1, 1, -1); g.index && g.index.array.reverse(); const p = g.attributes.position; if (!g.index) for (let i = 0; i < p.count; i += 3) { const a = [p.getX(i), p.getY(i), p.getZ(i)]; p.setXYZ(i, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, a[0], a[1], a[2]); } g.computeVertexNormals(); }
    const m = mesh(g, glass); m.userData.exterior = true; glassParts.push(m);
  };
  for (const side of [1, -1]) {
    sideWin([[-0.40, 0.965], [0.57, 0.965], [0.22, 1.335], [-0.40, 1.335]], side);
    sideWin([[-1.62, 0.965], [-0.50, 0.965], [-0.50, 1.335], [-1.40, 1.335], [-1.52, 1.25]], side);
  }
  const quad = (a, b, c, d) => { // a,b bas ; c,d haut (sens trigo vu de l'extérieur)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    g.computeVertexNormals(); return g;
  };
  {
    const o = 0.012; // décollement le long de la normale
    const ws = quad([0.665 + o, 0.955 + o, 0.615], [0.665 + o, 0.955 + o, -0.615], [0.29 + o, 1.345 + o, -0.535], [0.29 + o, 1.345 + o, 0.535]);
    const m = mesh(ws, glass); m.userData.exterior = true; glassParts.push(m);
    const rw = quad([-1.745 - o, 0.975, -0.585], [-1.745 - o, 0.975, 0.585], [-1.64 - o, 1.245 + o * 0.4, 0.545], [-1.64 - o, 1.245 + o * 0.4, -0.545]);
    const m2 = mesh(rw, glass); m2.userData.exterior = true; glassParts.push(m2);
  }
  // ---------------- garnitures : bas de caisse sombre, joints, baguettes, calandre…
  {
    const k = new Kit();
    k.add(new THREE.BoxGeometry(3.3, 0.42, 1.22), M(0, 0.47, 0), DARK);                 // remplit les passages de roue
    const strip = (x0, x1, y0, y1, zz, col) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.012).toNonIndexed(); g.translate((x0 + x1) / 2, (y0 + y1) / 2, zz); deform(g, shapeBody); k.add(g, null, col); };
    for (const sd of [1, -1]) {
      strip(0.585, 0.597, 0.30, 0.90, sd * 0.782, DARK); strip(-0.467, -0.455, 0.30, 0.90, sd * 0.782, DARK);   // joints de portière
      strip(-1.70, 1.72, 0.585, 0.615, sd * 0.786, C(0x202022));                                               // baguette latérale
      strip(-0.34, -0.22, 0.80, 0.825, sd * 0.79, CHROME);                                                     // poignée
    }
    k.add(new THREE.BoxGeometry(0.03, 0.13, 0.66), M(1.862, 0.585, 0), DARK);            // calandre
    k.add(new THREE.BoxGeometry(0.014, 0.014, 0.46), M(0.668, 0.975, 0.30, 0.06, 0, 0), DARK);  // essuie-glaces, au repos
    k.add(new THREE.BoxGeometry(0.014, 0.014, 0.46), M(0.668, 0.975, -0.22, 0.06, 0, 0), DARK);
    k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), M(-1.86, 0.27, 0.42, 0, 0, Math.PI / 2), C(0x3a3a3c)); // échappement
    k.build && mesh(k.build(), trim);
  }
  {
    const k = new Kit();
    for (let i = 0; i < 3; i++) k.add(new THREE.BoxGeometry(0.012, 0.012, 0.62), M(1.88, 0.545 + i * 0.04, 0), CHROME);
    k.add(new THREE.CylinderGeometry(0.004, 0.006, 0.7, 5), M(1.05, 1.22, 0.62, 0, 0, -0.25), CHROME);          // antenne
    for (const sd of [1, -1]) {
      k.add(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 12), M(1.842, 0.60, sd * 0.535, 0, 0, Math.PI / 2), CHROME); // cerclage de phare
      // barres de toit
      k.add(new THREE.BoxGeometry(1.26, 0.022, 0.022), M(-0.62, 1.475, sd * 0.56), CHROME);
      for (const x of [-0.05, -1.19]) k.add(new THREE.BoxGeometry(0.03, 0.07, 0.03), M(x, 1.44, sd * 0.56), CHROME);
    }
    for (const x of [-0.15, -1.09]) k.add(new THREE.BoxGeometry(0.028, 0.022, 1.14), M(x, 1.475, 0), CHROME);
    const m = mesh(k.build(), chrome); m.userData.roofRack = true;
  }
  // ---------------- pare-chocs (détachables)
  const mkBumper = (x, dir) => {
    const k = new Kit();
    k.add(bevelBox(0.10, 0.115, 1.50, 0.025), M(0, 0, 0), CHROME);
    for (const sd of [1, -1]) k.add(bevelBox(0.26, 0.115, 0.10, 0.025), M(-dir * 0.10, 0, sd * 0.745, 0, sd * dir * 0.25, 0), CHROME);
    k.add(new THREE.BoxGeometry(0.014, 0.105, 0.44), M(dir * 0.056, dir > 0 ? 0 : 0.07, 0), dir > 0 ? C(0xf2f0e6) : C(0xe8c020));   // plaque
    const g = new THREE.Group(); g.position.set(x, 0.355, 0); car.add(g);
    const m = new THREE.Mesh(k.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.9, flatShading: true, envMapIntensity: 1.3 }));
    patch(m.material); m.castShadow = true; g.add(m);
    return g;
  };
  const bumperF = mkBumper(1.885, 1), bumperR = mkBumper(-1.875, -1);
  // ---------------- rétroviseurs
  const mirrors = [];
  for (const sd of [1, -1]) {
    const g = new THREE.Group(); g.position.set(0.53, 0.985, sd * 0.80); car.add(g);
    const k = new Kit();
    k.add(bevelBox(0.07, 0.10, 0.16, 0.02), M(0, 0.03, sd * 0.03), RED);
    k.add(new THREE.BoxGeometry(0.03, 0.03, 0.10), M(0.0, -0.01, -sd * 0.06), DARK);
    const m = new THREE.Mesh(smooth(k.build()), paint); m.castShadow = true; g.add(m);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.075), chrome); face.position.set(-0.037, 0.03, sd * 0.03); face.rotation.y = -Math.PI / 2; g.add(face);
    mirrors.push(g);
  }
  // ---------------- feux
  const lamp = (geom, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geom, mat); m.position.set(x, y, z); m.rotation.y = ry; car.add(m); return m; };
  for (const sd of [1, -1]) {
    const h = lamp(new THREE.CylinderGeometry(0.103, 0.103, 0.02, 12), headMat, 1.86, 0.60, sd * 0.535); h.rotation.z = Math.PI / 2;
    lamp(new THREE.BoxGeometry(0.02, 0.05, 0.13), blinkMat, 1.874, 0.47, sd * 0.56);
    lamp(new THREE.BoxGeometry(0.02, 0.105, 0.20), tailMat, -1.862, 0.70, sd * 0.50);
    lamp(new THREE.BoxGeometry(0.02, 0.105, 0.09), blinkMat, -1.862, 0.70, sd * 0.655);
    lamp(new THREE.BoxGeometry(0.05, 0.035, 0.02), blinkMat, 1.25, 0.66, sd * 0.745);   // répétiteur d'aile
  }
  // ---------------- roues
  const wheelGeo = (() => {
    const k = new Kit();
    const tire = new THREE.LatheGeometry([[0.17, -0.10], [0.27, -0.10], [0.30, -0.07], [0.30, 0.07], [0.27, 0.10], [0.17, 0.10]].map((p) => new THREE.Vector2(p[0], p[1])), 14);
    k.add(tire, M(0, 0, 0, Math.PI / 2, 0, 0), RUBBER, 0.05);
    k.add(new THREE.CylinderGeometry(0.185, 0.185, 0.17, 10), M(0, 0, 0, Math.PI / 2, 0, 0), C(0x9a9890), 0.03);
    k.add(new THREE.CylinderGeometry(0.15, 0.17, 0.03, 10), M(0, 0, 0.095, Math.PI / 2, 0, 0), CHROME, 0.02);   // enjoliveur
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; k.add(new THREE.BoxGeometry(0.05, 0.035, 0.012), M(Math.cos(a) * 0.105, Math.sin(a) * 0.105, 0.112, 0, 0, a), DARK); }
    k.add(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 6), M(0, 0, 0.115, Math.PI / 2, 0, 0), RED_DARK);
    return k.build();
  })();
  const wheelMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2, flatShading: true, envMapIntensity: 0.6 }));
  const wheels = [];
  for (const [x, sd] of [[CAR.axleF, -1], [CAR.axleF, 1], [CAR.axleR, -1], [CAR.axleR, 1]]) {
    const steer = new THREE.Group(); steer.position.set(x, CAR.wheelR, sd * CAR.track); car.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const m = new THREE.Mesh(wheelGeo, wheelMat); m.castShadow = true; if (sd < 0) m.rotation.y = Math.PI; spin.add(m);
    wheels.push({ steer, spin, front: x > 0, side: sd, mesh: m });
  }
  // ---------------- bagages sur la galerie (ils s'envoleront)
  const luggage = [];
  {
    const g = new THREE.Group(); g.position.set(-0.52, 1.62, -0.14); car.add(g);
    const k = new Kit();
    k.add(bevelBox(0.78, 0.25, 0.52, 0.03), null, C(0x8b5a2b), 0.04);
    for (const x of [-0.2, 0.2]) k.add(new THREE.BoxGeometry(0.045, 0.262, 0.532), M(x, 0, 0), C(0x4d2f17));
    k.add(new THREE.BoxGeometry(0.16, 0.03, 0.03), M(0, 0, 0.275), C(0x3a2412));
    const m = new THREE.Mesh(k.build(), patch(new THREE.MeshLambertMaterial({ vertexColors: true }))); m.castShadow = true; g.add(m);
    luggage.push(g);
    const g2 = new THREE.Group(); g2.position.set(-0.75, 1.615, 0.36); car.add(g2);
    const k2 = new Kit();
    for (let i = 0; i < 5; i++) k2.add(new THREE.CylinderGeometry(0.125, 0.125, 0.18, 9), M(-0.36 + i * 0.18, 0, 0, 0, 0, Math.PI / 2), i % 2 ? C(0xe9e2cf) : C(0x2f6f9a), 0.03);
    const m2 = new THREE.Mesh(k2.build(), m.material); m2.castShadow = true; g2.add(m2);
    luggage.push(g2);
  }

  // ---------------- habitacle (visible seulement en vue subjective)
  const interior = new THREE.Group(); car.add(interior); interior.visible = false;
  const wheelPivot = new THREE.Group();
  const charm = new THREE.Group();
  {
    const PLASTIC = C(0x35302c), PLASTIC2 = C(0x4a433c), LEATHER = C(0x4a3526), TRIMC = C(0x5a5048);
    const k = new Kit();
    k.add(bevelBox(0.44, 0.20, 1.44, 0.035), M(0.60, 0.862, 0, 0, 0, -0.10), PLASTIC, 0.04);            // planche de bord
    k.add(bevelBox(0.20, 0.07, 0.36, 0.025), M(0.50, 0.975, -0.35, 0, 0, -0.14), PLASTIC2, 0.04);       // casquette des compteurs
    k.add(bevelBox(0.10, 0.20, 0.30, 0.02), M(0.44, 0.80, 0.02), PLASTIC2);                              // console
    for (const z of [0.18, 0.38, 0.58]) k.add(new THREE.BoxGeometry(0.02, 0.012, 0.12), M(0.41, 0.93, z), C(0x15130f));   // aérateurs
    // montants de pare-brise et traverse de toit
    for (const sd of [1, -1]) {
      const a = new THREE.Vector3(0.74, 0.93, sd * 0.67), b = new THREE.Vector3(0.25, 1.40, sd * 0.585);
      const len = a.distanceTo(b), mid = a.clone().add(b).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      k.add(bevelBox(0.06, len, 0.05, 0.015), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)), TRIMC, 0.04);
      k.add(bevelBox(1.5, 0.07, 0.07, 0.02), M(-0.20, 0.945, sd * 0.70), PLASTIC2);                       // haut de portière
    }
    k.add(bevelBox(0.16, 0.06, 1.2, 0.02), M(0.20, 1.415, 0), TRIMC);
    k.add(bevelBox(0.025, 0.065, 0.24, 0.01), M(0.42, 1.335, -0.02), PLASTIC2);                           // rétroviseur intérieur
    k.add(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 5), M(0.40, 1.385, -0.02), PLASTIC);
    const m = new THREE.Mesh(k.build(), patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, flatShading: true, envMapIntensity: 0.3 })));
    m.receiveShadow = true; m.castShadow = false; interior.add(m);

    // volant
    wheelPivot.position.set(0.335, 0.875, -0.35); wheelPivot.rotation.z = 0.42;   // incliné vers le conducteur
    interior.add(wheelPivot);
    const rim = new THREE.Group(); wheelPivot.add(rim); wheelPivot.userData.rim = rim;
    const kw = new Kit();
    const tor = new THREE.TorusGeometry(0.185, 0.0155, 7, 24); kw.add(tor, M(0, 0, 0, 0, Math.PI / 2, 0), LEATHER, 0.05);
    kw.add(new THREE.CylinderGeometry(0.05, 0.06, 0.035, 10), M(0, 0, 0, 0, 0, Math.PI / 2), PLASTIC2);
    kw.add(new THREE.BoxGeometry(0.02, 0.028, 0.34), M(0.008, -0.02, 0), PLASTIC2);
    kw.add(new THREE.BoxGeometry(0.02, 0.17, 0.03), M(0.008, -0.10, 0), PLASTIC2);
    const mw = new THREE.Mesh(kw.build(), m.material); mw.receiveShadow = true; rim.add(mw);
    // la main droite, posée vers « une heure » ; elle ne tourne pas avec la jante
    const handG = new THREE.Group(); handG.rotation.x = 0.42; wheelPivot.add(handG); wheelPivot.userData.hand = handG;
    const kh = new Kit(); const SKIN = C(0xb98862), SKIN2 = C(0xa87652), SLEEVE = C(0xdcd6c6);
    const cyl = (a, b, r1, r2, col) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A); kh.add(new THREE.CylinderGeometry(r2, r1, d.length(), 7), new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, 1, 1)), col, 0.03); };
    kh.add(bevelBox(0.034, 0.072, 0.088, 0.012), M(-0.026, 0.205, 0, 0, 0, 0.55), SKIN, 0.03);            // dos de la main
    for (let i = 0; i < 4; i++) {
      const z = -0.033 + i * 0.022;
      kh.add(bevelBox(0.052, 0.017, 0.0185, 0.006), M(0.010, 0.214, z, 0, 0, -0.12), SKIN, 0.03);          // phalanges par-dessus la jante
      kh.add(bevelBox(0.017, 0.040, 0.0185, 0.006), M(0.034, 0.193, z, 0, 0, 0.1), SKIN2, 0.03);           // bouts des doigts, repliés
    }
    kh.add(bevelBox(0.02, 0.022, 0.06, 0.007), M(-0.012, 0.166, -0.05, 0.5, 0, 0), SKIN2, 0.03);          // pouce
    cyl([-0.04, 0.20, 0.0], [-0.27, 0.06, 0.10], 0.030, 0.040, SKIN);                                      // avant-bras
    cyl([-0.25, 0.07, 0.09], [-0.46, -0.05, 0.17], 0.050, 0.058, SLEEVE);                                  // manche retroussée
    const hand = new THREE.Mesh(kh.build(), patch(new THREE.MeshLambertMaterial({ vertexColors: true }))); hand.receiveShadow = true; handG.add(hand);
    // sachet de lavande pendu au rétroviseur
    charm.position.set(0.40, 1.30, -0.06); interior.add(charm);
    const kc = new Kit();
    kc.add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.14, 4), M(0, -0.07, 0), C(0x6a5a40));
    kc.add(blob(0.024, 1, 3, 0.12), M(0, -0.168, 0, 0, 0, 0, 0.85, 1.15, 0.7), C(0x7e63b4), 0.06);
    kc.add(new THREE.ConeGeometry(0.014, 0.022, 6), M(0, -0.139, 0, Math.PI, 0, 0), C(0x9a82cc));
    const mc = new THREE.Mesh(kc.build(), hand.material); charm.add(mc);
  }

  // ---------------- le conducteur, debout (dernier plan) : une silhouette, rien de plus
  const driver = new THREE.Group(); driver.visible = false;
  {
    const k = new Kit();
    k.add(new THREE.CylinderGeometry(0.13, 0.16, 0.62, 7), M(0, 1.13, 0), C(0xe8e1d0), 0.04);          // buste (chemise claire)
    k.add(new THREE.CylinderGeometry(0.075, 0.065, 0.82, 6), M(0, 0.41, 0.085), C(0x2c3848), 0.04);   // jambes
    k.add(new THREE.CylinderGeometry(0.075, 0.065, 0.82, 6), M(0, 0.41, -0.085), C(0x2c3848), 0.04);
    k.add(blob(0.105, 1, 5, 0.05), M(0, 1.60, 0), C(0xc98a62), 0.03);                                   // tête
    k.add(blob(0.108, 1, 6, 0.05), M(-0.02, 1.635, 0, 0, 0, 0, 1, 0.75, 1), C(0x2a1c14));              // cheveux
    k.add(new THREE.CylinderGeometry(0.045, 0.04, 0.58, 6), M(0, 1.10, 0.20, 0.10, 0, 0), C(0xe8e1d0)); // bras
    k.add(new THREE.CylinderGeometry(0.045, 0.04, 0.58, 6), M(0, 1.10, -0.20, -0.10, 0, 0), C(0xe8e1d0));
    const m = new THREE.Mesh(k.build(), patch(new THREE.MeshLambertMaterial({ vertexColors: true }))); m.castShadow = true; driver.add(m);
  }

  function setDamage(d) { for (const m of morphs) m.morphTargetInfluences[0] = d; glass.color.setRGB(lerp(0.09, 0.60, d * d), lerp(0.13, 0.64, d * d), lerp(0.19, 0.66, d * d)); glass.roughness = lerp(0.05, 0.7, d); glass.metalness = lerp(1.0, 0.15, d); }
  function setLights({ head = 0, tail = 0.15, blink = 0 }) {
    headMat.color.setRGB(0.62 + 9 * head, 0.60 + 8 * head, 0.50 + 6 * head);
    tailMat.color.setRGB(0.30 + 14 * tail, 0.02 + 0.5 * tail, 0.02 + 0.3 * tail);
    blinkMat.color.setRGB(0.55 + 14 * blink, 0.22 + 5.5 * blink, 0.02 + 0.4 * blink);
  }
  function setPOV(on) {
    interior.visible = on;
    car.traverse((o) => { if (o.userData.exterior || o.userData.roofRack) o.visible = !on; });
    for (const l of luggage) l.visible = !on && !l.userData.gone;
  }
  setLights({});
  return { root, car, wheels, hoodPivot, bumperF, bumperR, mirrors, luggage, interior, wheelPivot, charm, driver, setDamage, setLights, setPOV, materials: { paint, glass, chrome } };
}
