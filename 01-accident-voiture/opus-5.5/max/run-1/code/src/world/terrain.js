// Desert ground: a fine rectangular mesh around the action, a polar mesh out to the horizon.
import * as THREE from 'three';
import { groundHeight } from './layout.js';
import { patchMaterial } from './fog.js';

export const NEAR = { x0: -260, x1: 640, z0: -240, z1: 260 };

function axis(a0, a1, f0, f1, fine, coarse, blend) {
  const out = [a0]; let a = a0;
  while (a < a1) {
    const dIn = Math.max(f0 - a, a - f1, 0);
    const t = Math.min(1, dIn / blend);
    const s = fine + (coarse - fine) * t * t * (3 - 2 * t);
    a = Math.min(a1, a + s); out.push(a);
  }
  return out;
}

// Grid vertices + normals for the whole near field, then cut into blocks so the renderer can
// skip what the camera does not see (and sort blocks front to back).
function nearGrid() {
  const xs = axis(NEAR.x0, NEAR.x1, -80, 110, 0.75, 2.4, 70);
  const zs = axis(NEAR.z0, NEAR.z1, -70, 45, 0.75, 2.4, 60);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  let k = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j];
    let y = groundHeight(x, z);
    // skirt: pull the outermost ring down to hide seams with the far mesh
    if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) y -= 3;
    pos[k++] = x; pos[k++] = y; pos[k++] = z;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); k = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return { nx, nz, pos, nrm: g.attributes.normal.array };
}

// Build a mesh from a list of global triangle indices; vertices are re-centred on the block.
function blockMesh(P, N, tris, mat) {
  const map = new Map();
  const loc = [];
  for (const gi of tris) { if (!map.has(gi)) { map.set(gi, loc.length); loc.push(gi); } }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const gi of loc) { const x = P[gi * 3], z = P[gi * 3 + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const pos = new Float32Array(loc.length * 3), nrm = new Float32Array(loc.length * 3);
  loc.forEach((gi, l) => {
    pos[l * 3] = P[gi * 3] - cx; pos[l * 3 + 1] = P[gi * 3 + 1]; pos[l * 3 + 2] = P[gi * 3 + 2] - cz;
    nrm[l * 3] = N[gi * 3]; nrm[l * 3 + 1] = N[gi * 3 + 1]; nrm[l * 3 + 2] = N[gi * 3 + 2];
  });
  const idx = (loc.length > 65535 ? Uint32Array : Uint16Array).from(tris, (gi) => map.get(gi));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.position.set(cx, 0, cz);
  m.matrixAutoUpdate = false; m.updateMatrix();
  return m;
}

function nearBlocks(mat) {
  const { nx, nz, pos, nrm } = nearGrid();
  const B = 40, out = [];
  for (let bj = 0; bj < nz - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    const tris = [];
    for (let j = bj; j < Math.min(bj + B, nz - 1); j++) for (let i = bi; i < Math.min(bi + B, nx - 1); i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      tris.push(a, c, b, b, c, d);
    }
    out.push(blockMesh(pos, nrm, tris, mat));
  }
  return out;
}

function farBlocks(mat) {
  const cx = 180, cz = 10, A = 1600, R0 = 90, R1 = 17000, RINGS = 230;
  const q = Math.pow(R1 / R0, 1 / (RINGS - 1));
  const nv = A * RINGS;
  const pos = new Float32Array(nv * 3);
  const inside = new Uint8Array(nv);
  let k = 0;
  for (let r = 0; r < RINGS; r++) {
    const rad = R0 * Math.pow(q, r);
    for (let a = 0; a < A; a++) {
      const th = (a / A) * Math.PI * 2;
      const x = cx + Math.cos(th) * rad, z = cz + Math.sin(th) * rad;
      let y = groundHeight(x, z);
      if (x > NEAR.x0 + 4 && x < NEAR.x1 - 4 && z > NEAR.z0 + 4 && z < NEAR.z1 - 4) y -= 6;
      inside[r * A + a] = (x > NEAR.x0 + 14 && x < NEAR.x1 - 14 && z > NEAR.z0 + 14 && z < NEAR.z1 - 14) ? 1 : 0;
      pos[k++] = x; pos[k++] = y; pos[k++] = z;
    }
  }
  const idx = new Uint32Array((RINGS - 1) * A * 6); k = 0;
  const quad = (r, a) => {
    const a1 = (a + 1) % A;
    return [r * A + a, r * A + a1, (r + 1) * A + a, (r + 1) * A + a1];
  };
  for (let r = 0; r < RINGS - 1; r++) for (let a = 0; a < A; a++) {
    const [i0, i1, i2, i3] = quad(r, a);
    // counter-clockwise seen from above (normals up)
    idx[k++] = i0; idx[k++] = i1; idx[k++] = i2; idx[k++] = i1; idx[k++] = i3; idx[k++] = i2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const nrm = g.attributes.normal.array;
  // blocks: angular sectors x ring bands (bands get longer outward)
  const SA = 50, out = [];
  const bands = [0, 30, 60, 90, 120, 150, 180, 205, RINGS - 1];
  for (let bi = 0; bi < bands.length - 1; bi++) for (let a0 = 0; a0 < A; a0 += SA) {
    const tris = [];
    for (let r = bands[bi]; r < bands[bi + 1]; r++) for (let a = a0; a < a0 + SA; a++) {
      const [i0, i1, i2, i3] = quad(r, a);
      if (inside[i0] && inside[i1] && inside[i2] && inside[i3]) continue;
      tris.push(i0, i1, i2, i1, i3, i2);
    }
    if (tris.length) out.push(blockMesh(pos, nrm, tris, mat));
  }
  return out;
}

export const GROUND_GLSL = /* glsl */`
float gh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
// value noise with its analytic gradient: (value, d/dx, d/dy)
vec3 gnd(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f), du = 6.0*f*(1.0-f);
  float a = gh(i), b = gh(i+vec2(1,0)), c = gh(i+vec2(0,1)), d = gh(i+vec2(1,1));
  float k = a - b - c + d;
  return vec3(a + (b-a)*u.x + (c-a)*u.y + k*u.x*u.y, du * vec2(b - a + k*u.y, c - a + k*u.x));
}
float gfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * gn(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; } return s; }
float gfbm3(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * gn(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; } return s * 1.143; }
vec3 desertAlbedo(vec3 wp, float slope, float camD) {
  vec2 p = wp.xz;
  float n1 = gfbm3(p * 0.012);
  float n2 = gfbm3(p * 0.09 + 4.0);
  float n3 = gn(p * 1.7);
  vec3 sand = vec3(0.50, 0.37, 0.25);
  vec3 red = vec3(0.46, 0.25, 0.14);
  vec3 crust = vec3(0.31, 0.25, 0.20);
  vec3 c = mix(sand, red, smoothstep(0.35, 0.75, n1) * 0.7);
  c = mix(c, crust, smoothstep(0.45, 0.85, n2) * 0.38);
  c *= 0.90 + 0.20 * n3;
  if (camD < 70.0) {
    // pebbles, only where they can be resolved
    float fade = 1.0 - smoothstep(35.0, 70.0, camD);
    c = mix(c, vec3(0.26, 0.21, 0.17), smoothstep(0.84, 0.90, gn(p * 15.0 + 7.0)) * 0.35 * fade);
    c = mix(c, vec3(0.60, 0.54, 0.46), smoothstep(0.88, 0.93, gn(p * 19.0 - 3.0)) * 0.22 * fade);
  }
  if (slope > 0.3) {
    // cliffs: banded sandstone
    float band = sin(wp.y * 0.21 + gfbm(p * 0.004) * 6.0) * 0.5 + 0.5;
    vec3 rock = mix(vec3(0.42, 0.18, 0.09), vec3(0.58, 0.32, 0.17), band);
    rock = mix(rock, vec3(0.30, 0.16, 0.10), smoothstep(0.6, 0.9, gn(vec2(wp.y * 0.08, p.x * 0.003 + p.y * 0.003))));
    c = mix(c, rock, smoothstep(0.35, 0.65, slope));
  }
  return c;
}
// gradient of the small-scale relief (ripples, lumps, pebbles), analytic
vec2 groundBumpGrad(vec2 p) {
  vec3 n07 = gnd(p * 0.7);
  float arg = dot(p, vec2(5.2, 7.9)) + n07.x * 6.0;
  // kept subtle: the headlights skim the ground at 2-3 degrees, where any slope shows up hugely
  vec2 g = 0.0025 * cos(arg) * (vec2(5.2, 7.9) + 6.0 * 0.7 * n07.yz);
  g += 0.003 * 3.0 * gnd(p * 3.0).yz;
  g += 0.0022 * 11.0 * gnd(p * 11.0).yz;
  return g;
}
`;

export function terrainMaterial(detail) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0 });
  return patchMaterial(mat, {
    key: 'terrain' + (detail ? 'D' : 'F'),
    vertex: (s) => s.replace('void main() {', 'varying vec3 vGWP; varying vec3 vGN;\nvoid main() {')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGWP = (modelMatrix * vec4(transformed,1.0)).xyz; vGN = normal;'),
    fragment: (s) => s.replace('void main() {', 'varying vec3 vGWP; varying vec3 vGN;\n' + GROUND_GLSL + '\nvoid main() {')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float camD = length(vGWP - cameraPosition);
        float slope = 1.0 - clamp(normalize(vGN).y, 0.0, 1.0);
        diffuseColor.rgb *= desertAlbedo(vGWP, slope, camD);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${detail ? `{
          float fadeB = 1.0 - smoothstep(25.0, 90.0, camD);
          if (fadeB > 0.0) {
            vec2 gw = groundBumpGrad(vGWP.xz);
            vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
            nW = normalize(nW - vec3(gw.x, 0.0, gw.y) * fadeB);
            normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          }
        }` : ''}`)
      // sand is matte: keep only a faint sheen under grazing headlights
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.3;'),
  });
}

export function createTerrain() {
  const group = new THREE.Group();
  const near = new THREE.Group(); near.name = 'terrainNear';
  const far = new THREE.Group(); far.name = 'terrainFar';
  const nearMat = terrainMaterial(true), farMat = terrainMaterial(false);
  for (const m of nearBlocks(nearMat)) { m.receiveShadow = true; m.castShadow = false; near.add(m); }
  for (const m of farBlocks(farMat)) { m.receiveShadow = false; m.castShadow = false; far.add(m); }
  group.add(near, far);
  return { group, near, far };
}
