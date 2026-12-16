// env.js — sky, terrain, forest, road, guard-rail. Everything is procedural.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainH, roadQuery, roadAt, roadPoint, fbm, noise2, hash2, rng, smoothstep, clamp, lerp, ROAD_HALF, RAIL_D, road, G } from './world.js';

// ======================= SKY =======================
export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(1, 0.1, 0) }, uSunCol: { value: new THREE.Color() }, uSunGlow: { value: 1 }, uSunDisc: { value: 0 },
      uStars: { value: 1 }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() }, uCloudAmt: { value: 0.5 },
      uMoonDir: { value: new THREE.Vector3(-0.5, 0.5, -0.6).normalize() }, uMoon: { value: 1 }, uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uZenith,uMid,uHorizon,uGround,uSunDir,uSunCol,uCloudLit,uCloudShade,uMoonDir; uniform float uSunGlow,uSunDisc,uStars,uCloudAmt,uMoon,uTime;
      float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(7.1,3.7); a*=.5;} return s; }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, y));
        col = mix(col, uZenith, smoothstep(0.12, 0.85, y));
        // below horizon: haze colour
        col = mix(col, uGround, smoothstep(0.0, -0.25, y));
        // sun glow
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * (pow(sd, 6.0) * 0.45 + pow(sd, 40.0) * 0.9 + pow(sd, 500.0) * 3.0) * uSunGlow;
        col += uSunCol * uSunDisc * smoothstep(0.99965, 0.99985, sd) * 12.0;
        // stars
        if (uStars > 0.001 && y > 0.0) {
          vec3 sp = d * 260.0; vec3 ip = floor(sp); vec3 fp = fract(sp) - 0.5;
          float r = fract(sin(dot(ip, vec3(12.9898,78.233,37.719))) * 43758.5453);
          float tw = 0.7 + 0.3 * sin(uTime * 3.0 + r * 40.0);
          float st = step(0.9935, r) * smoothstep(0.34, 0.0, length(fp)) * tw;
          col += vec3(0.8,0.88,1.0) * st * uStars * smoothstep(0.02, 0.35, y) * 1.6;
        }
        // moon
        if (uMoon > 0.001) { float md = dot(d, normalize(uMoonDir)); float disc = smoothstep(0.99935, 0.99955, md);
          vec3 mp = normalize(uMoonDir); float sh = smoothstep(0.9993, 0.99955, dot(d, normalize(uMoonDir + vec3(0.0006,0.0003,0.0))));
          col += vec3(0.85,0.9,1.0) * clamp(disc - sh*0.75, 0., 1.) * 2.2 * uMoon + vec3(0.35,0.5,0.8) * pow(max(md,0.), 300.) * 0.5 * uMoon; }
        // clouds (thin layered bands)
        if (y > 0.005) {
          vec2 cp = d.xz / (y + 0.16) * 1.15;
          float n1 = fbm(cp * vec2(0.9, 2.6) + vec2(uTime*0.004, 0.0));
          float n2 = fbm(cp * vec2(2.2, 5.0) + 11.3);
          float c = smoothstep(1.0 - uCloudAmt, 1.0 - uCloudAmt + 0.28, n1*0.75 + n2*0.35);
          c *= smoothstep(0.005, 0.12, y) * (1.0 - smoothstep(0.6, 0.95, y) * 0.7);
          // lit from the sun side
          float lit = pow(clamp(dot(normalize(vec3(d.x,0.15,d.z)), normalize(vec3(uSunDir.x,0.1,uSunDir.z))) * 0.5 + 0.5, 0., 1.), 2.2);
          vec3 cc = mix(uCloudShade, uCloudLit, clamp(lit * (0.5 + fbm(cp*vec2(4.,8.))*0.9), 0., 1.));
          col = mix(col, cc, c * 0.92);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

// ======================= TERRAIN =======================
const R = 5600, A = 4.2, NV = 420;
function gridCoord(i, c) {
  const u = -1 + 2 * i / (NV - 1);
  return c + Math.sign(u) * R * (Math.exp(A * Math.abs(u)) - 1) / (Math.exp(A) - 1);
}
const _rq = {};
export function forestMask(x, z, y, d, s) {
  let f = smoothstep(0.43, 0.56, fbm(x * 0.0045 + 7, z * 0.0045, 3, 61));
  f *= 1 - smoothstep(210, 290, y);
  // keep the meadow below the road clear around the crash site, and the road corridor
  if (d > 0) f *= 1 - (1 - smoothstep(110, 170, d)) * (1 - smoothstep(130, 260, Math.abs(s + 10)));
  f *= smoothstep(9, 18, Math.abs(d)) * (d > 0 ? smoothstep(14, 26, d) : 1);
  return f;
}
const cMeadowA = new THREE.Color(0x66763a), cMeadowB = new THREE.Color(0x8a8a45), cForest = new THREE.Color(0x24391f), cRock = new THREE.Color(0x77716a), cRockD = new THREE.Color(0x4d4a48);
const cSnow = new THREE.Color(0xe9eff6), cDirt = new THREE.Color(0x6a5a45), cGravel = new THREE.Color(0x82786b);
const _c = new THREE.Color();
function terrainTile(xs, zs, { detail, lower = 0, offset = 0, sink = null }) {
  const NX = xs.length, NZ = zs.length;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(NX * NZ * 3), col = new Float32Array(NX * NZ * 3);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const x = xs[i], z = zs[j]; let h = terrainH(x, z);
    if (sink && x > sink[0] && x < sink[1] && z > sink[2] && z < sink[3]) h -= sink[4];
    const k = (j * NX + i) * 3; pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
  }
  const idx = [];
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1; idx.push(a, c, b, b, c, d); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const nrm = geo.attributes.normal.array;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i; const x = pos[k * 3], y = pos[k * 3 + 1] + (sink && x > sink[0] && x < sink[1] && pos[k * 3 + 2] > sink[2] && pos[k * 3 + 2] < sink[3] ? sink[4] : 0), z = pos[k * 3 + 2];
    const ny = nrm[k * 3 + 1];
    roadQuery(x, z, _rq); const d = _rq.d, s = _rq.s;
    const n1 = fbm(x * 0.01, z * 0.01, 3, 91), n2 = detail ? fbm(x * 0.07, z * 0.07, 2, 93) : 0.5;
    const c = _c;
    c.copy(cMeadowA).lerp(cMeadowB, smoothstep(0.35, 0.7, n1)).multiplyScalar(0.8 + 0.4 * n2);
    const f = forestMask(x, z, y, d, s);
    c.lerp(cForest, smoothstep(0.25, 0.7, f) * 0.95);
    const rockAmt = Math.max(smoothstep(0.86, 0.68, ny), smoothstep(190, 330, y) * 0.8);
    c.lerp(cRock.clone().lerp(cRockD, smoothstep(0.35, 0.65, n2)), clamp(rockAmt, 0, 1));
    c.lerp(cSnow, smoothstep(300, 360, y + (fbm(x * 0.02, z * 0.02, 3, 95) - 0.5) * 70) * smoothstep(0.55, 0.8, ny + 0.15));
    const ad = Math.abs(d);
    if (ad < 40) {
      const shoulder = 1 - smoothstep(ROAD_HALF + 0.3, ROAD_HALF + 2.6, ad);
      const bank = (1 - smoothstep(6, 26, ad)) * (d > 0 ? 0.9 : 0.7) * (1 - smoothstep(0.88, 0.97, ny) * 0.5);
      c.lerp(cDirt, bank * (0.55 + 0.45 * n2));
      c.lerp(cGravel, shoulder);
    }
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeBoundingSphere();
  return geo;
}
const lin = (a, b, step) => { const o = []; for (let v = a; v <= b + 1e-6; v += step) o.push(v); return o; };
export function buildTerrain() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWp;
      float th(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(th(i),th(i+vec2(1,0)),f.x),mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float dist = length(vWp - cameraPosition); float near = 1.0 - smoothstep(30.0, 260.0, dist);
        float g = tn(vWp.xz * 1.7) * 0.5 + tn(vWp.xz * 5.3) * 0.3 + tn(vWp.xz * 17.0) * 0.2;
        diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * g, near); }`);
  };
  const group = new THREE.Group();
  const sinkBox = [-380, 170, -150, 170, 0.7];
  // outer ring (coarse, non-uniform), pushed down where finer tiles exist
  const xs = [], zs = [];
  for (let i = 0; i < NV; i++) { xs.push(gridCoord(i, 120)); zs.push(gridCoord(i, 60)); }
  const outer = new THREE.Mesh(terrainTile(xs, zs, { detail: false, sink: sinkBox }), mat);
  // mid tile
  const mid = new THREE.Mesh(terrainTile(lin(-370, 160, 1.9), lin(-140, 160, 1.9), { detail: true, sink: [-85, 50, -40, 90, 0.35] }), mat);
  // fine tile around the crash
  const fine = new THREE.Mesh(terrainTile(lin(-80, 45, 1.1), lin(-35, 85, 1.1), { detail: true }), mat);
  for (const m of [outer, mid, fine]) { m.receiveShadow = true; m.frustumCulled = false; group.add(m); }
  return group;
}

// ======================= FOREST =======================
function pineGeometry(variant) {
  const parts = [];
  const tiers = variant === 0 ? 5 : 4;
  const col = new THREE.Color();
  const c0 = new THREE.Color(0x14301c), c1 = new THREE.Color(0x2b5a30);
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const rad = (1 - t * 0.78) * (variant === 0 ? 1.0 : 1.25), h = 0.34 - t * 0.06;
    const g = new THREE.ConeGeometry(rad, h * (variant === 0 ? 1.0 : 0.9), 7, 1, true);
    g.translate(0, 0.16 + t * (variant === 0 ? 0.72 : 0.6) + h * 0.5, 0);
    g.rotateY(k * 0.9);
    const p = g.attributes.position; const cols = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const u = clamp((p.getY(i) - 0.16) / 1.0, 0, 1); col.copy(c0).lerp(c1, u * 0.7 + t * 0.4); cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g.toNonIndexed());
  }
  const trunk = new THREE.CylinderGeometry(0.04, 0.06, 0.3, 5); trunk.translate(0, 0.15, 0);
  { const p = trunk.attributes.position; const cols = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { cols[i * 3] = 0.12; cols[i * 3 + 1] = 0.08; cols[i * 3 + 2] = 0.05; } trunk.setAttribute('color', new THREE.BufferAttribute(cols, 3)); }
  parts.push(trunk.toNonIndexed());
  for (const p of parts) { p.deleteAttribute('uv'); }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}
export function buildForest() {
  const group = new THREE.Group();
  const geos = [pineGeometry(0), pineGeometry(1)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const r = rng(1234);
  const cells = new Map();
  const SP = 6.2, CH = 160;
  const x0 = -900, x1 = 700, z0 = -720, z1 = 420;
  const q = {}; const dummy = new THREE.Object3D();
  let total = 0;
  for (let x = x0; x < x1; x += SP) for (let z = z0; z < z1; z += SP) {
    const jx = x + (r() - 0.5) * SP * 1.1, jz = z + (r() - 0.5) * SP * 1.1;
    roadQuery(jx, jz, q);
    const y = terrainH(jx, jz);
    const f = forestMask(jx, jz, y, q.d, q.s);
    if (f < 0.35 || r() > f * 0.95) continue;
    const e = 0.9;
    const slope = Math.hypot(terrainH(jx + e, jz) - terrainH(jx - e, jz), terrainH(jx, jz + e) - terrainH(jx, jz - e)) / (2 * e);
    if (slope > 0.95) continue;
    const key = Math.floor(jx / CH) + ',' + Math.floor(jz / CH);
    if (!cells.has(key)) cells.set(key, []);
    const h = 7 + r() * 11 + f * 3;
    cells.get(key).push({ x: jx, y: y - 0.2, z: jz, h, w: h * (0.34 + r() * 0.12), v: r() < 0.35 ? 1 : 0, rot: r() * 6.28, tint: 0.75 + r() * 0.5 });
    total++;
  }
  const color = new THREE.Color();
  for (const [, list] of cells) {
    for (const v of [0, 1]) {
      const sub = list.filter((t) => t.v === v);
      if (!sub.length) continue;
      const im = new THREE.InstancedMesh(geos[v], mat, sub.length);
      sub.forEach((t, i) => {
        dummy.position.set(t.x, t.y, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.w, t.h, t.w); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); color.setRGB(t.tint, t.tint * (0.95 + 0.1 * hash2(i, v, 3)), t.tint); im.setColorAt(i, color);
      });
      im.castShadow = true; im.receiveShadow = false; im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  }
  group.userData.count = total;
  return group;
}

// rocks & boulders along the road cut and in the meadow
export function buildRocks() {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.8 + 0.4 * hash2(Math.round(p.getX(i) * 50), Math.round(p.getY(i) * 50) + Math.round(p.getZ(i) * 31), 5); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.7, p.getZ(i) * f); } geo.computeVertexNormals(); }
  const mat = new THREE.MeshStandardMaterial({ color: 0x4d4a47, roughness: 0.95, flatShading: true });
  const items = [];
  const r = rng(77);
  const q = {};
  for (let i = 0; i < 260; i++) {
    const s = -420 + r() * 700; const side = r() < 0.55 ? -1 : 1;
    const d = side < 0 ? -(6 + r() * 60) : (r() < 0.5 ? 30 + r() * 150 : 6 + r() * 14);
    const p = roadPoint(s, d);
    if (d > 0 && d < 45 && s > -90 && s < 80) continue;
    const y = terrainH(p.x, p.z);
    const sc = (side < 0 ? 0.5 : 0.3) + r() * r() * 1.6;
    items.push({ x: p.x, y: y + sc * 0.15, z: p.z, sc, rot: r() * 6 });
  }
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  items.forEach((t, i) => { dummy.position.set(t.x, t.y, t.z); dummy.rotation.set(r() * 0.5, t.rot, r() * 0.5); dummy.scale.set(t.sc * (1 + r() * 0.5), t.sc, t.sc * (1 + r() * 0.5)); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
  im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
  return im;
}

// grass tufts near the crash meadow (wind-animated in the vertex shader)
export function buildGrass(centerS, count = 26000, span = 150) {
  const g = new THREE.BufferGeometry();
  // one blade = a bent triangle strip (2 tris)
  const v = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.3, 0.55, 0.05, 0.3, 0.55, 0.05, 0, 1, 0.2]);
  const ix = [0, 1, 2, 1, 3, 2, 2, 3, 4];
  g.setAttribute('position', new THREE.BufferAttribute(v, 3)); g.setIndex(ix);
  const ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; ig.attributes.position = g.attributes.position;
  const off = new Float32Array(count * 4), tint = new Float32Array(count * 3);
  const r = rng(555);
  let n = 0;
  const p = {}; const q = {};
  while (n < count) {
    const s = centerS + (r() - 0.5) * span, d = 18 + r() * 95;
    roadPoint(s, d, p);
    const y = terrainH(p.x, p.z);
    roadQuery(p.x, p.z, q);
    const e = 0.7; const slope = Math.hypot(terrainH(p.x + e, p.z) - terrainH(p.x - e, p.z), terrainH(p.x, p.z + e) - terrainH(p.x, p.z - e)) / (2 * e);
    if (slope > 0.9) continue;
    off[n * 4] = p.x; off[n * 4 + 1] = y - 0.02; off[n * 4 + 2] = p.z; off[n * 4 + 3] = 0.5 + r() * 1.0;
    const a = r(); tint[n * 3] = 0.8 + 0.4 * a; tint[n * 3 + 1] = 0.85 + 0.3 * r(); tint[n * 3 + 2] = 0.7 + 0.5 * r();
    n++;
  }
  ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
  ig.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
  ig.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) }, uBase: { value: new THREE.Color(0x56692c) } }]),
    vertexShader: `
      attribute vec4 aOff; attribute vec3 aTint; uniform float uTime; varying vec3 vCol; varying float vY;
      #include <fog_pars_vertex>
      float hash(float n){ return fract(sin(n)*43758.5453); }
      void main(){
        float h = aOff.w; float id = aOff.x*0.37 + aOff.z*0.91;
        float ang = hash(id)*6.2831; float c = cos(ang), s = sin(ang);
        vec3 p = position; p.y *= h * 0.5; p.x *= 0.045; p.z *= h*0.2;
        float sway = sin(uTime*1.7 + aOff.x*0.31 + aOff.z*0.23) * 0.12 * p.y + sin(uTime*0.6 + aOff.x*0.05)*0.1*p.y;
        p.x += sway;
        vec3 w = vec3(c*p.x - s*p.z, p.y, s*p.x + c*p.z) + aOff.xyz;
        vCol = aTint; vY = position.y;
        vec4 mv = viewMatrix * vec4(w,1.0);
        gl_Position = projectionMatrix * mv;
        vec3 mvPosition = mv.xyz;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uBase, uSunCol, uAmb; varying vec3 vCol; varying float vY;
      #include <fog_pars_fragment>
      void main(){
        vec3 col = uBase * vCol * mix(0.35, 1.0, vY) ;
        col *= (uAmb + uSunCol);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  const m = new THREE.Mesh(ig, mat); m.frustumCulled = false;
  return m;
}

// ======================= ROAD =======================
export function buildRoad(s0 = -480, s1 = 260) {
  const step = 1.0;
  const n = Math.round((s1 - s0) / step) + 1;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2);
  const idx = [];
  for (let i = 0; i < n; i++) {
    const s = s0 + i * step;
    for (let k = 0; k < 2; k++) {
      const d = (k === 0 ? -1 : 1) * (ROAD_HALF + 0.25);
      const p = roadPoint(s, d);
      const crown = 0.035 * (1 - Math.abs(d) / (ROAD_HALF + 0.25) ** 1);
      pos[(i * 2 + k) * 3] = p.x; pos[(i * 2 + k) * 3 + 1] = p.y + 0.07 + crown * 0.6; pos[(i * 2 + k) * 3 + 2] = p.z;
      uv[(i * 2 + k) * 2] = k; uv[(i * 2 + k) * 2 + 1] = s;
    }
    if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x3b3e44, roughness: 0.5, metalness: 0.0, envMapIntensity: 1.0, specularIntensity: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.userData.wet = { value: 0.8 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = mat.userData.wet;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRUv; varying vec3 vRW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRUv = uv; vRW = (modelMatrix*vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vRUv; varying vec3 vRW; uniform float uWet;
      float rh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float rn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y); }
      float roadLine; float roadWet;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float u = vRUv.x, s = vRUv.y;
        float grain = rn(vRW.xz * 9.0) * 0.5 + rn(vRW.xz * 31.0) * 0.35 + rn(vRW.xz * 2.0) * 0.4;
        diffuseColor.rgb *= 0.65 + 0.7 * grain;
        float edge = 1.0 - smoothstep(0.0, 0.01, abs(abs(u - 0.5) - 0.425));
        float center = (1.0 - smoothstep(0.0, 0.006, abs(u - 0.5))) * step(fract(s / 12.0), 0.25);
        float worn = smoothstep(0.25, 0.7, rn(vec2(s * 0.7, u * 6.0)));
        roadLine = max(edge * 0.85, center) * (0.45 + 0.55 * worn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.75, 0.7), roadLine);
        float track = exp(-pow((u - 0.3) * 14.0, 2.0)) + exp(-pow((u - 0.7) * 14.0, 2.0));
        float pch = smoothstep(0.45, 0.62, rn(vec2(s * 0.09, u * 3.0) + 7.0));
        roadWet = clamp(uWet * (0.55 + 0.45 * pch + 0.25 * track), 0.0, 1.0);
        // patched tarmac
        diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.7, 0.75, rn(vec2(s * 0.05, u * 2.0) + 3.0));
        diffuseColor.rgb *= 1.0 - 0.18 * roadWet;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.9, 0.78, roadWet) * (1.0 - roadLine * 0.2);`);
  };
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.frustumCulled = false;
  return m;
}

// ======================= GUARD RAIL =======================
const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.75, roughness: 0.38 });
const postMat = new THREE.MeshStandardMaterial({ color: 0x6b6f73, metalness: 0.5, roughness: 0.55 });
const reflMat = new THREE.MeshStandardMaterial({ color: 0xff9a2a, emissive: 0xff7a00, emissiveIntensity: 0.55, roughness: 0.3 });
export function railSegmentMesh() {
  const g = new THREE.Group();
  // W-beam profile (extruded along local x)
  const sh = new THREE.Shape();
  const pr = [[-0.15, 0.0], [-0.1, 0.0], [-0.075, 0.05], [-0.05, 0.05], [-0.03, 0.0], [0.03, 0.0], [0.05, 0.05], [0.075, 0.05], [0.1, 0.0], [0.15, 0.0], [0.15, 0.0]];
  // simpler: sheet with two ridges
  const prof = new THREE.Shape([new THREE.Vector2(-0.16, -0.16), new THREE.Vector2(-0.06, -0.16), new THREE.Vector2(-0.03, -0.11), new THREE.Vector2(0.0, -0.16), new THREE.Vector2(0.03, -0.11), new THREE.Vector2(0.06, -0.16), new THREE.Vector2(0.16, -0.16), new THREE.Vector2(0.16, 0.16), new THREE.Vector2(0.06, 0.16), new THREE.Vector2(0.03, 0.11), new THREE.Vector2(0.0, 0.16), new THREE.Vector2(-0.03, 0.11), new THREE.Vector2(-0.06, 0.16), new THREE.Vector2(-0.16, 0.16)]);
  // build as a thin sheet instead: box + two ridge boxes
  const beam = new THREE.Mesh(new THREE.BoxGeometry(4.04, 0.32, 0.035), railMat); beam.position.set(0, 0, 0.0);
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(4.04, 0.045, 0.07), railMat); r1.position.set(0, 0.075, -0.02);
  const r2 = r1.clone(); r2.position.y = -0.075;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.09), postMat); post.position.set(-1.9, -0.28, 0.1);
  const spacer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.1), postMat); spacer.position.set(-1.9, 0, 0.055);
  [beam, r1, r2, post, spacer].forEach((m) => { m.castShadow = true; g.add(m); });
  return g;
}
export function reflectorMesh() { const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.16), reflMat); return m; }

// build a rail segment pose identical to the simulation's initial pose
export function railPose(segS) {
  const a = roadPoint(segS, RAIL_D), b = roadPoint(segS + 4, RAIL_D);
  const mid = roadPoint(segS + 2, RAIL_D);
  const th = Math.atan2(b.z - a.z, b.x - a.x);
  return { x: mid.x, y: mid.y + 0.7, z: mid.z, yaw: -th };
}
