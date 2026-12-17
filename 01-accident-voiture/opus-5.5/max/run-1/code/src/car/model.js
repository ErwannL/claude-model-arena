// The car: a 1970s two-door fastback coupé, lofted from code (no external model).
// Model space: +X forward, +Y up, +Z right; y = 0 is the ground, x = 0 mid-wheelbase.
import * as THREE from 'three';
import { mergeGeometries } from '../../node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from '../world/fog.js';
import { smoothstep, clamp, lerp } from '../lib/rng.js';

export const CAR = {
  length: 4.55, width: 1.80, wheelbase: 2.62, track: 1.50,
  wheelR: 0.325, wheelX: 1.31, wheelZ: 0.75, rideY: 0.325,
  com: new THREE.Vector3(0.06, 0.52, 0), // centre of mass in model space
  mass: 1280,
  X0: -2.28, X1: 2.24,
};

// ------------------------------------------------------------ profiles -----
const ss = smoothstep;
function halfWidth(x) {
  let w = 0.893;
  w += 0.012 * Math.exp(-(((x + 1.30) / 0.45) ** 2));      // rear haunches
  w += 0.006 * Math.exp(-(((x - 1.25) / 0.40) ** 2));      // front fender
  w -= 0.05 * ss(1.55, 2.24, x) ** 1.6;                  // nose taper
  w -= 0.035 * ss(-1.75, -2.28, x) ** 1.4;               // tail taper
  // rounded ends
  const tn = clamp((x - 2.14) / 0.10, 0, 1), tt = clamp((-2.18 - x) / 0.10, 0, 1);
  w -= 0.05 * (1 - Math.sqrt(1 - tn * tn)) + 0.04 * (1 - Math.sqrt(1 - tt * tt));
  return w;
}
function shoulderY(x) {
  // fender / belt line
  let y = 0.875;
  y += 0.03 * ss(0.4, -1.2, x);                          // rising toward the rear haunch
  y -= 0.115 * ss(1.0, 2.24, x) ** 1.3;                  // hood drops to the nose
  y += 0.012 * ss(-1.9, -2.28, x);                       // ducktail
  const tn = clamp((x - 2.16) / 0.08, 0, 1);
  y -= 0.04 * (1 - Math.sqrt(1 - tn * tn));
  return y;
}
function bottomY(x) {
  let y = 0.235;
  y += 0.09 * ss(1.85, 2.24, x) + 0.08 * ss(-1.95, -2.28, x);
  return y;
}
function archY(x) {
  // side panel lower edge, raised around the wheels
  let y = bottomY(x);
  for (const xw of [CAR.wheelX, -CAR.wheelX]) {
    const R = 0.415, dx = x - xw;
    if (Math.abs(dx) < R) y = Math.max(y, CAR.rideY + Math.sqrt(R * R - dx * dx) * 0.98);
  }
  return y;
}
// greenhouse roof line (top of the glass house) at station x
function roofY(x) {
  const xw0 = 0.80, xw1 = -0.02, xr1 = -0.88, xb1 = -1.92;
  const yb = shoulderY(x) - 0.004;
  if (x >= xw1) { const t = clamp((xw0 - x) / (xw0 - xw1), 0, 1); return lerp(shoulderY(xw0), 1.285, 1 - (1 - t) ** 1.25 - 0.06 * Math.sin(Math.PI * t)); }
  if (x >= xr1) { const t = (xw1 - x) / (xw1 - xr1); return 1.285 + 0.008 * Math.sin(Math.PI * t) - 0.012 * t; }
  const t = clamp((xr1 - x) / (xr1 - xb1), 0, 1);
  return Math.max(yb, lerp(1.273, shoulderY(xb1), t ** 1.12 + 0.10 * Math.sin(Math.PI * t) * 0.0));
}

// --------------------------------------------------------------- loft ------
function loft(sections, closed = false, extra = null) {
  const n = sections[0].length, m = sections.length;
  const pos = new Float32Array(n * m * 3), uv = new Float32Array(n * m * 2);
  let k = 0, q = 0;
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const p = sections[j][i]; pos[k++] = p.x; pos[k++] = p.y; pos[k++] = p.z;
    uv[q++] = i / (n - 1); uv[q++] = j / (m - 1);
  }
  const idx = [];
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < (closed ? n : n - 1); i++) {
    const i1 = (i + 1) % n;
    const a = j * n + i, b = j * n + i1, c = (j + 1) * n + i, d = (j + 1) * n + i1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stations(a, b, n, extraPts = []) {
  const s = [];
  for (let i = 0; i <= n; i++) s.push(lerp(a, b, i / n));
  for (const e of extraPts) s.push(e);
  return [...new Set(s.map((v) => +v.toFixed(5)))].sort((p, q) => p - q);
}

function bodySection(x) {
  const w = halfWidth(x), ysh = shoulderY(x), yb = bottomY(x), ya = archY(x);
  const r = 0.07;
  const pts = [];
  const side = (sgn) => {
    const out = [];
    // lower side, from the bottom edge up to the shoulder
    const N = 9;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = lerp(ya, ysh - r, t);
      const tuck = 1 - 0.045 * (1 - ss(yb, 0.52, y)) ** 2;     // tuck-under at the sill
      const bulge = 1 + 0.004 * Math.sin(Math.PI * ss(0.3, ysh - r, y));
      out.push(new THREE.Vector3(x, y, sgn * w * tuck * bulge));
    }
    // shoulder radius
    for (let i = 1; i <= 4; i++) {
      const a = (i / 4) * Math.PI / 2;
      out.push(new THREE.Vector3(x, ysh - r + Math.sin(a) * r, sgn * (w - r + Math.cos(a) * r)));
    }
    return out;
  };
  const left = side(-1), right = side(1);
  // crowned top surface
  const top = [];
  const NT = 9;
  for (let i = 1; i < NT; i++) {
    const t = i / NT; const z = lerp(-(w - r), w - r, t);
    const crown = 0.022 * (1 - (z / (w - r)) ** 2);
    top.push(new THREE.Vector3(x, ysh + crown, z));
  }
  pts.push(...left, ...top, ...right.reverse());
  return pts;
}

function greenhouseSection(x) {
  const yb = shoulderY(x) - 0.006, yr = roofY(x);
  const wb = halfWidth(x) - 0.085;
  const wt = 0.615 - 0.03 * ss(-0.9, -1.9, x);
  const H = Math.max(yr - yb, 0.0005);
  const pts = [];
  const N = 6, rr = Math.min(0.07, H * 0.45 + 0.0002);
  const side = (sgn) => {
    const out = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N; const y = yb + (H - rr) * t;
      out.push(new THREE.Vector3(x, y, sgn * lerp(wb, wt + rr * 0.3, t ** 0.9)));
    }
    for (let i = 1; i <= 3; i++) {
      const a = (i / 3) * Math.PI / 2;
      out.push(new THREE.Vector3(x, yb + H - rr + Math.sin(a) * rr, sgn * (wt + rr * 0.3 - rr + Math.cos(a) * rr)));
    }
    return out;
  };
  const left = side(-1), right = side(1);
  const top = [];
  for (let i = 1; i < 8; i++) {
    const t = i / 8; const z = lerp(-(wt - 0.7 * rr), wt - 0.7 * rr, t);
    top.push(new THREE.Vector3(x, yb + H + 0.018 * (1 - (z / wt) ** 2) * ss(0.0, 0.25, H), z));
  }
  return [...left, ...top, ...right.reverse()];
}

// split a lofted geometry into material groups by triangle centroid
function splitGroups(geo, classify) {
  const idx = geo.index.array, pos = geo.attributes.position, uv = geo.attributes.uv;
  const buckets = new Map();
  const c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], d = idx[t + 2];
    c.set((pos.getX(a) + pos.getX(b) + pos.getX(d)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(d)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(d)) / 3);
    const u = (uv.getX(a) + uv.getX(b) + uv.getX(d)) / 3;
    const g = classify(c, u);
    if (!buckets.has(g)) buckets.set(g, []);
    buckets.get(g).push(a, b, d);
  }
  const all = []; geo.clearGroups();
  let start = 0;
  for (const [g, arr] of [...buckets.entries()].sort((p, q) => p[0] - q[0])) {
    all.push(...arr); geo.addGroup(start, arr.length, g); start += arr.length;
  }
  geo.setIndex(all);
  return geo;
}

function capGeometry(section, flipX) {
  // flat cap from a section outline (in the YZ plane), triangulated as a shape
  const shape = new THREE.Shape(section.map((p) => new THREE.Vector2(p.z, p.y)));
  const g = new THREE.ShapeGeometry(shape, 1);
  const p = g.attributes.position; const x = section[0].x;
  for (let i = 0; i < p.count; i++) { const z = p.getX(i), y = p.getY(i); p.setXYZ(i, x, y, z); }
  if (!flipX) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
  g.computeVertexNormals();
  return g;
}

// ----------------------------------------------------------- materials -----
export function carMaterials() {
  const U = {
    uCrush: { value: 0 }, uDamage: { value: 0 }, uGlassMode: { value: 0 }, uBroken: { value: 0 },
  };
  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(0.50, 0.15, 0.010), roughness: 0.32, metalness: 0.35,
    clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 2.2,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.006, 0.008, 0.010), roughness: 0.04, metalness: 0.0, specularIntensity: 1.0,
    clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.6,
  });
  const chrome = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.85, 0.86, 0.88), roughness: 0.12, metalness: 1.0, envMapIntensity: 1.4 });
  const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.10, 0.105), roughness: 0.45, metalness: 0.6, envMapIntensity: 0.8 });
  const black = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.012, 0.013), roughness: 0.6, metalness: 0.2 });
  const rubber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.018, 0.018, 0.019), roughness: 0.85 });
  const under = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.028, 0.026), roughness: 0.9, side: THREE.DoubleSide });
  const interior = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.025, 0.020, 0.018), roughness: 0.85, side: THREE.DoubleSide });
  const interiorBack = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.030, 0.026, 0.024), roughness: 0.9, side: THREE.BackSide });
  const lamp = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0, roughness: 0.2, metalness: 0 });
  const headLamp = lamp(new THREE.Color(1.0, 0.93, 0.78));
  const tailLamp = lamp(new THREE.Color(1.0, 0.03, 0.02));
  const ambLampF = lamp(new THREE.Color(1.0, 0.38, 0.02));
  const ambLampR = lamp(new THREE.Color(1.0, 0.38, 0.02));
  const revLamp = lamp(new THREE.Color(0.9, 0.9, 0.9));
  const gauge = lamp(new THREE.Color(0.25, 0.95, 0.75));

  // damage: dents displace body vertices, crush lowers the roof
  const dentGLSL = `
    float dh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
    float dn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(mix(dh(i),dh(i+vec3(1,0,0)),f.x),mix(dh(i+vec3(0,1,0)),dh(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(dh(i+vec3(0,0,1)),dh(i+vec3(1,0,1)),f.x),mix(dh(i+vec3(0,1,1)),dh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
  const deform = (crushTop) => (s) => s
    .replace('void main() {', `uniform float uCrush; uniform float uDamage;\n${dentGLSL}\nvoid main() {`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 p0 = transformed;
        float dent = (dn(p0 * 3.1) - 0.5) * 0.10 + (dn(p0 * 7.3) - 0.5) * 0.03;
        float upper = smoothstep(0.55, 1.0, p0.y);
        transformed += normal * dent * uDamage * (0.4 + upper);
        ${crushTop ? `float belt = 0.90; float hh = max(p0.y - belt, 0.0);
        transformed.y -= hh * uCrush * (0.32 + 0.15 * dn(p0 * 4.0));
        transformed.z *= 1.0 - uCrush * 0.06 * smoothstep(belt, 1.3, p0.y);
        transformed.x += uCrush * 0.05 * hh;` : ''}
      }`);
  for (const [m, key, crush] of [[paint, 'paint', true], [glass, 'glass', true], [chrome, 'chrome', true], [black, 'black', true]]) {
    patchMaterial(m, {
      key: 'car_' + key, uniforms: U, vertex: deform(crush),
      fragment: key === 'glass' ? (s) => s.replace('void main() {', 'uniform float uGlassMode; uniform float uBroken;\nvoid main() {')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uGlassMode > 0.5) discard;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), uBroken);`) : null,
    });
  }
  for (const [m, key] of [[steel, 'steel'], [rubber, 'rubber'], [under, 'under'], [interior, 'interior'], [interiorBack, 'interiorBack'], [headLamp, 'hl'], [tailLamp, 'tl'], [ambLampF, 'alf'], [ambLampR, 'alr'], [revLamp, 'rl'], [gauge, 'gauge']]) {
    patchMaterial(m, { key: 'car_' + key });
  }
  return { U, paint, glass, chrome, steel, black, rubber, under, interior, interiorBack, headLamp, tailLamp, ambLampF, ambLampR, revLamp, gauge };
}

// --------------------------------------------------------------- wheel -----
function lathe(profile, segs = 32) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}
function wheelParts(M) {
  // lathe axis is Y; we rotate so the axle is Z
  const R = CAR.wheelR, W = 0.215;
  const tireProf = [];
  for (let i = 0; i <= 16; i++) {
    const a = -Math.PI / 2 + (i / 16) * Math.PI;
    const r = 0.205 + (R - 0.205) * (0.55 + 0.45 * Math.cos(a)) ** 0.5;
    tireProf.push([Math.max(0.2, r), Math.sin(a) * W / 2 * (0.95 + 0.05 * Math.cos(a))]);
  }
  tireProf.unshift([0.2, -W / 2]); tireProf.push([0.2, W / 2]);
  const tire = lathe(tireProf, 40);
  // tread grooves
  const tp = tire.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i); const r = Math.hypot(x, z);
    if (r > R - 0.02 && Math.abs(y) < W * 0.42) {
      const a = Math.atan2(z, x); const g = 1 - 0.012 * (Math.cos(a * 40) > 0.6 ? 1 : 0) - 0.01 * (Math.abs(Math.sin(y * 60)) > 0.85 ? 1 : 0);
      tp.setX(i, x * g); tp.setZ(i, z * g);
    }
  }
  tire.computeVertexNormals();
  const rim = lathe([[0.0, -0.06], [0.17, -0.07], [0.2, -0.095], [0.205, -0.08], [0.2, 0.06], [0.205, 0.09], [0.0, 0.09]], 32);
  // hubcap: a shallow domed disc with turbine ribs
  const hc = lathe([[0.0, 0.118], [0.05, 0.117], [0.09, 0.112], [0.13, 0.104], [0.16, 0.098], [0.178, 0.095], [0.182, 0.088], [0.0, 0.088]], 48);
  const hp = hc.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i); const r = Math.hypot(x, z);
    if (r > 0.06 && r < 0.17 && y > 0.096) { const a = Math.atan2(z, x); hp.setY(i, y + 0.006 * Math.max(0, Math.cos(a * 12 + r * 20))); }
  }
  hc.computeVertexNormals();
  const toAxle = (g) => { g.rotateX(Math.PI / 2); return g; }; // lathe Y -> -Z; outward face at -Z
  return { tire: toAxle(tire), rim: toAxle(rim), hubcap: toAxle(hc) };
}

// ----------------------------------------------------------------- car -----
export function createCar() {
  const M = carMaterials();
  const root = new THREE.Group(); root.name = 'car';
  const body = new THREE.Group();
  body.position.copy(CAR.com).multiplyScalar(-1);
  root.add(body);

  // lower body
  const xs = stations(CAR.X0, CAR.X1, 120, [-CAR.wheelX - 0.415, -CAR.wheelX + 0.415, CAR.wheelX - 0.415, CAR.wheelX + 0.415, 0.80, -1.92]);
  const secs = xs.map(bodySection);
  const lower = loft(secs);
  {
    // drop the top surface where the greenhouse sits: it would be the cabin's lid seen from inside
    const ix = lower.index.array, P = lower.attributes.position, keep = [];
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t], b = ix[t + 1], d = ix[t + 2];
      const cx = (P.getX(a) + P.getX(b) + P.getX(d)) / 3, cy = (P.getY(a) + P.getY(b) + P.getY(d)) / 3, cz = (P.getZ(a) + P.getZ(b) + P.getZ(d)) / 3;
      const inCabin = cx > -1.88 && cx < 0.77 && cy > shoulderY(cx) - 0.01 && Math.abs(cz) < halfWidth(cx) - 0.075;
      if (!inCabin) keep.push(a, b, d);
    }
    lower.setIndex(keep);
  }
  splitGroups(lower, (c, u) => 0);
  const capF = capGeometry(secs[secs.length - 1], false);
  const capR = capGeometry(secs[0], true);
  const bodyMesh = new THREE.Mesh(mergeGeometries([lower, capF, capR], false), M.paint);
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  body.add(bodyMesh);

  // greenhouse: glass + painted roof and pillars + rubber seals
  const gxs = stations(-1.92, 0.80, 110, [-0.02, -0.88, -0.50, -0.56, -1.22, -1.30, 0.74, 0.70, -1.86, -1.80, 0.02, -0.92]);
  const gsecs = gxs.map(greenhouseSection);
  const gh = loft(gsecs);
  const nG = gsecs[0].length;
  splitGroups(gh, (c, u) => {
    const x = c.x;
    const ui = u * (nG - 1);            // index across the section
    const sideL = ui < 7.2, sideR = ui > nG - 1 - 7.2;
    const sidePart = sideL || sideR;
    const cornerBand = (ui > 6.2 && ui < 10.2) || (ui > nG - 1 - 10.2 && ui < nG - 1 - 6.2);
    // band limits sit on section lines: a limit inside a quad would split it into saw teeth
    const pillarBand = (ui > 6.2 && ui < 9.0) || (ui > nG - 1 - 9.0 && ui < nG - 1 - 6.2);
    if (!sidePart) {
      // top: windshield, roof, backlight
      if (x > 0.02) return pillarBand ? 0 : (x > 0.74 || x < 0.06 ? 3 : 1);            // windshield + seals
      if (x > -0.92) return 0;                                                          // roof
      return cornerBand ? 0 : (x < -1.80 || x > -0.96 ? 3 : 1);                         // backlight
    }
    // sides
    const y = c.y;
    if (x > 0.70 || x < -1.86) return 0;
    if (cornerBand) return 0;                                   // drip rail / pillars along the roof
    if (x < -1.22) return 0;                                    // fastback C pillar
    if (x > -0.56 && x < -0.50) return 0;                       // B pillar
    if (y < shoulderY(x) + 0.03) return 2;                      // chrome sill trim
    return 1;                                                   // side glass
  });
  const ghMesh = new THREE.Mesh(gh, [M.paint, M.glass, M.chrome, M.black]);
  ghMesh.castShadow = true; ghMesh.receiveShadow = true;
  body.add(ghMesh);

  // interior shell, seen only from inside: door cards and headliner are the back faces of the
  // body and of the opaque parts of the greenhouse (the glass stays open)
  const innerMat = M.interiorBack;
  const ghIdx = gh.index.array, keepIdx = [];
  for (const g of gh.groups) if (g.materialIndex === 0 || g.materialIndex === 3) for (let i = g.start; i < g.start + g.count; i++) keepIdx.push(ghIdx[i]);
  const ghInner = new THREE.BufferGeometry();
  ghInner.setAttribute('position', gh.attributes.position); ghInner.setAttribute('normal', gh.attributes.normal);
  ghInner.setIndex(keepIdx);
  const bodyInner = new THREE.BufferGeometry();
  bodyInner.setAttribute('position', lower.attributes.position); bodyInner.setAttribute('normal', lower.attributes.normal);
  bodyInner.setIndex(Array.from(lower.index.array));
  const innerMesh = new THREE.Group(); innerMesh.name = 'interiorShell';
  innerMesh.add(new THREE.Mesh(ghInner, innerMat), new THREE.Mesh(bodyInner, innerMat));
  innerMesh.children.forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
  innerMesh.visible = false;
  body.add(innerMesh);

  // floor pan
  const floor = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.05, 1.30), M.under);
  floor.position.set(-0.05, 0.26, 0); floor.receiveShadow = true; floor.castShadow = true;
  body.add(floor);
  // wheel wells: half cylinders over each wheel (axis along the axle), closed on the inboard side
  for (const xw of [CAR.wheelX, -CAR.wheelX]) for (const sz of [-1, 1]) {
    const well = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.40, 20, 1, true, Math.PI / 2, Math.PI), M.under);
    well.rotation.x = Math.PI / 2;
    well.position.set(xw, CAR.rideY, sz * 0.69);
    body.add(well);
    const lid = new THREE.Mesh(new THREE.CircleGeometry(0.41, 20, 0, Math.PI), M.under);
    lid.position.set(xw, CAR.rideY, sz * 0.49);
    body.add(lid);
  }

  // ---- nose: grille, headlights, indicators, bumper
  const xf = CAR.X1;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.17, 1.30), M.black);
  grille.position.set(xf - 0.005, 0.56, 0); body.add(grille);
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 1.0), M.chrome);
    bar.position.set(xf + 0.018, 0.505 + i * 0.035, 0); body.add(bar);
  }
  const headlights = [];
  for (const sz of [-1, 1]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.016, 8, 32), M.chrome);
    bezel.rotation.y = Math.PI / 2; bezel.position.set(xf + 0.012, 0.565, sz * 0.66); body.add(bezel);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.095, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.6), M.headLamp);
    lens.rotation.z = -Math.PI / 2; lens.position.set(xf - 0.02, 0.565, sz * 0.66); body.add(lens);
    headlights.push(lens);
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.16), M.ambLampF);
    ind.position.set(xf + 0.035, 0.40, sz * 0.62); body.add(ind);
  }
  const bumperProf = (x0, front) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24; const z = lerp(-0.93, 0.93, t);
      const curl = (Math.abs(z) / 0.93) ** 4;
      pts.push(new THREE.Vector3(x0 + (front ? 1 : -1) * (0.06 - 0.22 * curl), 0, z));
    }
    return new THREE.CatmullRomCurve3(pts);
  };
  for (const [x0, front, y] of [[xf, true, 0.43], [CAR.X0, false, 0.45]]) {
    const tube = new THREE.TubeGeometry(bumperProf(x0, front), 48, 0.045, 8, false);
    tube.scale(1, 1.3, 1); tube.translate(0, y, 0);
    const bm = new THREE.Mesh(tube, M.chrome); bm.castShadow = true; body.add(bm);
  }

  // ---- tail: lamps, indicators, reverse, plate
  const xr = CAR.X0;
  const tailLights = [], ambRear = [];
  for (const sz of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.10, 0.42), M.tailLamp);
    tl.position.set(xr - 0.012, 0.72, sz * 0.52); body.add(tl); tailLights.push(tl);
    const am = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.10, 0.13), M.ambLampR);
    am.position.set(xr - 0.012, 0.72, sz * 0.80 - sz * 0.0); body.add(am); ambRear.push(am);
    const surround = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, 0.62), M.chrome);
    surround.position.set(xr - 0.003, 0.72, sz * 0.585); body.add(surround);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.32), new THREE.MeshStandardMaterial({ color: 0x9a9a8a, roughness: 0.5 }));
  plate.position.set(xr - 0.02, 0.56, 0); body.add(plate);

  // ---- side details: mirrors, handles, exhaust
  for (const sz of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 6), M.chrome);
    arm.position.set(0.62, 0.93, sz * 0.86); body.add(arm);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 10), M.chrome);
    head.scale.set(1.3, 0.8, 0.8); head.position.set(0.60, 0.98, sz * 0.875); body.add(head);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.018, 0.02), M.chrome);
    handle.position.set(-0.45, 0.83, sz * (halfWidth(-0.45) + 0.004)); body.add(handle);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.012, 0.01), M.chrome);
    trim.position.set(0.1, 0.45, sz * (0.905)); body.add(trim);
  }
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.2, 10, 1, true), M.chrome);
  exhaust.rotation.z = Math.PI / 2; exhaust.position.set(xr + 0.02, 0.24, 0.55); body.add(exhaust);

  // ---- interior (used for the cabin shot)
  const cabin = new THREE.Group(); cabin.name = 'cabin';
  // dashboard: a padded slab under the windshield, with a hooded binnacle in front of the driver
  const dashShape = new THREE.Shape();
  dashShape.moveTo(0.30, 0.70); dashShape.lineTo(0.30, 0.86);
  dashShape.quadraticCurveTo(0.31, 0.925, 0.40, 0.93); dashShape.lineTo(0.82, 0.90); dashShape.lineTo(0.82, 0.70); dashShape.lineTo(0.30, 0.70);
  const dashGeo = new THREE.ExtrudeGeometry(dashShape, { depth: 1.44, bevelEnabled: false, curveSegments: 6 });
  dashGeo.translate(0, 0, -0.72);
  const dash = new THREE.Mesh(dashGeo, M.interior); cabin.add(dash);
  const hoodGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.42, 16, 1, true, -Math.PI / 2, Math.PI);
  hoodGeo.rotateX(Math.PI / 2); hoodGeo.rotateY(Math.PI / 2);
  const hood = new THREE.Mesh(hoodGeo, M.interior); hood.scale.set(1, 0.55, 1); hood.position.set(0.40, 0.905, -0.38); cabin.add(hood);
  const gauges = [];
  for (const dz of [-0.47, -0.29]) {
    const g = new THREE.Mesh(new THREE.CircleGeometry(0.046, 24), M.gauge);
    g.rotation.y = -Math.PI / 2; g.position.set(0.305, 0.875, dz); cabin.add(g); gauges.push(g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.005, 6, 24), M.chrome);
    ring.rotation.y = -Math.PI / 2; ring.position.set(0.303, 0.875, dz); cabin.add(ring);
    const needle = new THREE.Mesh(new THREE.PlaneGeometry(0.004, 0.036), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.35, 0.1) }));
    needle.rotation.set(0, -Math.PI / 2, dz < -0.4 ? 0.9 : -0.5); needle.position.set(0.300, 0.875, dz); cabin.add(needle);
  }
  const radio = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.022), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.30, 0.13, 0.03) }));
  radio.rotation.y = -Math.PI / 2; radio.position.set(0.30, 0.80, 0.05); cabin.add(radio);
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 8, 40), M.interior);
  wheelRing.position.set(0.20, 0.86, -0.38); wheelRing.rotation.y = Math.PI / 2; wheelRing.rotation.x = 0; wheelRing.rotation.z = 0.0;
  const wheelPivot = new THREE.Group(); wheelPivot.position.set(0.20, 0.86, -0.38); wheelPivot.rotation.z = -0.42;
  wheelRing.position.set(0, 0, 0); wheelPivot.add(wheelRing);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.014, 0.012), M.interior); wheelRing.add(spoke);
  const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.19, 0.012), M.interior); spoke2.position.y = -0.095; wheelRing.add(spoke2);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.3, 8), M.interior);
  col.rotation.z = Math.PI / 2 - 0.42; col.position.set(0.33, 0.80, -0.38); cabin.add(col);
  cabin.add(wheelPivot);
  for (const sz of [-0.38, 0.38]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), M.interior); seat.position.set(-0.45, 0.45, sz); cabin.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.62, 0.48), M.interior); back.position.set(-0.74, 0.78, sz); back.rotation.z = 0.22; cabin.add(back);
  }
  const mirrorGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.20, 16); mirrorGeo.rotateX(Math.PI / 2);
  const mirror = new THREE.Mesh(mirrorGeo, M.black); mirror.scale.set(0.6, 1, 1);
  mirror.position.set(0.14, 1.175, 0); cabin.add(mirror);
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6), M.black);
  stalk.position.set(0.15, 1.235, 0); stalk.rotation.z = -0.3; cabin.add(stalk);
  // charm hanging from the mirror: a little brass star
  const charmPivot = new THREE.Group(); charmPivot.position.set(0.14, 1.15, 0.0);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.11, 4), M.black); string.position.y = -0.055; charmPivot.add(string);
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2; const r = i % 2 ? 0.012 : 0.03; const px = Math.cos(a) * r, py = Math.sin(a) * r; i ? starShape.lineTo(px, py) : starShape.moveTo(px, py); }
  const charm = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.005, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 }),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.80, 0.64, 0.34), metalness: 0.75, roughness: 0.35 }));
  charm.position.y = -0.135; charm.rotation.y = Math.PI / 2; charmPivot.add(charm);
  cabin.add(charmPivot);
  // driver: head, hair, neck, shoulders, arms
  const driver = new THREE.Group(); driver.name = 'driver';
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.22, 0.12, 0.08), roughness: 0.6 });
  const glove = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.045, 0.025, 0.015), roughness: 0.55 });
  const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.035, 0.045), roughness: 0.9 });
  const hair = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.009, 0.008), roughness: 0.7 });
  const headPivot = new THREE.Group(); headPivot.position.set(-0.46, 1.05, -0.38);
  const headM = new THREE.Mesh(new THREE.SphereGeometry(0.098, 24, 16), skin); headM.scale.set(1.12, 1.2, 0.95); headM.position.set(0.0, 0.10, 0); headPivot.add(headM);
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.104, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hair); hairM.scale.set(1.14, 1.18, 1.0); hairM.position.set(-0.012, 0.115, 0); hairM.rotation.z = 0.35; headPivot.add(hairM);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 10), skin); neck.position.set(-0.01, -0.01, 0); headPivot.add(neck);
  driver.add(headPivot);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 4, 12), cloth); torso.scale.set(0.75, 1, 1.15); torso.position.set(-0.52, 0.80, -0.38); torso.rotation.z = 0.2; driver.add(torso);
  for (const sz of [-1, 1]) {
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.26, 4, 8), cloth);
    upper.position.set(-0.36, 0.86, -0.38 + sz * 0.19); upper.rotation.z = -1.0; driver.add(upper);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.24, 4, 8), cloth);
    fore.position.set(-0.08, 0.82, -0.38 + sz * 0.17); fore.rotation.z = -1.35; fore.rotation.x = sz * 0.2; driver.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), glove); hand.scale.set(1.0, 1.25, 0.8); hand.position.set(0.17, 0.86, -0.38 + sz * 0.16); driver.add(hand);
  }
  cabin.add(driver);
  cabin.visible = true;
  body.add(cabin);

  // ---- wheels
  const parts = wheelParts(M);
  const wheels = [];
  for (const [xw, sz, front] of [[CAR.wheelX, -1, true], [CAR.wheelX, 1, true], [-CAR.wheelX, -1, false], [-CAR.wheelX, 1, false]]) {
    const mount = new THREE.Group(); mount.position.set(xw, CAR.rideY, sz * CAR.wheelZ); // suspension moves this in y
    const steer = new THREE.Group(); mount.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const flip = sz < 0 ? 1 : -1; // outward face toward +-Z
    const tire = new THREE.Mesh(parts.tire, M.rubber); tire.scale.z = flip; tire.castShadow = true;
    const rim = new THREE.Mesh(parts.rim, M.steel); rim.scale.z = flip;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 20), M.under); drum.rotation.x = Math.PI / 2; drum.position.z = -flip * 0.07;
    spin.add(drum);
    const hub = new THREE.Mesh(parts.hubcap, M.chrome); hub.scale.z = flip; hub.castShadow = true;
    spin.add(tire, rim, hub);
    body.add(mount);
    wheels.push({ mount, steer, spin, hub, front, side: sz, baseY: CAR.rideY, x: xw });
  }

  // ---- lights
  const headSpots = [];
  for (const sz of [-1, 1]) {
    const sp = new THREE.SpotLight(new THREE.Color(1.0, 0.90, 0.74), 0, 160, THREE.MathUtils.degToRad(24), 0.55, 1.6);
    sp.position.set(xf + 0.05, 0.565, sz * 0.66);
    sp.target.position.set(xf + 20, 0.565 - 1.0, sz * 0.66 + sz * 0.6);
    body.add(sp, sp.target);
    headSpots.push(sp);
  }
  headSpots[0].castShadow = true;
  headSpots[0].shadow.mapSize.set(1024, 1024);
  headSpots[0].shadow.camera.near = 0.3; headSpots[0].shadow.camera.far = 120;
  headSpots[0].shadow.bias = -0.0004;
  const rearGlow = new THREE.PointLight(new THREE.Color(1.0, 0.05, 0.03), 0, 9, 2);
  rearGlow.position.set(xr - 0.9, 0.55, 0); body.add(rearGlow);
  const hazardGlow = new THREE.PointLight(new THREE.Color(1.0, 0.42, 0.05), 0, 26, 1.4);
  hazardGlow.position.set(0, 0.6, 0); body.add(hazardGlow);
  const cabinGlow = new THREE.PointLight(new THREE.Color(0.30, 0.95, 0.80), 0, 1.6, 2);
  cabinGlow.position.set(0.24, 0.93, -0.3); body.add(cabinGlow);

  return { root, body, M, wheels, headlights, tailLights, ambRear, headSpots, rearGlow, hazardGlow, cabinGlow,
    cabin, driver, headPivot, charmPivot, wheelPivot, wheelRing, innerMesh, gauges, ghMesh, bodyMesh, hubGeometry: parts.hubcap };
}
