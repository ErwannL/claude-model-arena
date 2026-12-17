// The road: an asphalt ribbon with gravel shoulders, painted lines and tar snakes.
import * as THREE from 'three';
import { ROAD, ROAD_HALF, roadElevation, groundHeight, CRASH_S } from './layout.js';
import { patchMaterial } from './fog.js';
import { GROUND_GLSL } from './terrain.js';

export const ROAD_OUTER = 5.4; // ribbon half width incl. shoulders

export const RETRO_UNIFORMS = {
  uHeadPos: { value: new THREE.Vector3(0, -100, 0) },
  uHeadDir: { value: new THREE.Vector3(-1, 0, 0) },
  uHeadOn: { value: 0 },
};
export const RETRO_GLSL = /* glsl */`
uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uHeadOn;
float retroLight(vec3 wp) {
  vec3 L = uHeadPos - wp; float dl = length(L); L /= dl;
  vec3 V = normalize(cameraPosition - wp);
  float beam = smoothstep(0.80, 0.97, dot(-L, uHeadDir));
  float obs = pow(max(dot(L, V), 0.0), 70.0);
  return uHeadOn * beam * obs * 900.0 / (dl * dl + 4.0);
}
`;

function ribbonGeometry() {
  const pos = [], uv = [], idx = [];
  const lat = [-ROAD_OUTER, -4.7, -ROAD_HALF - 0.3, -ROAD_HALF, -2.0, 0, 2.0, ROAD_HALF, ROAD_HALF + 0.3, 4.7, ROAD_OUTER];
  const nL = lat.length;
  let s = 0, row = 0;
  while (s <= ROAD.length) {
    const p = ROAD.point(s), t = ROAD.tangent(s);
    const lx = t.z, lz = -t.x; // left of travel
    const re = roadElevation(s);
    const far = Math.abs(s - CRASH_S);
    const lift = 0.025 + Math.max(0, far - 500) * 0.0007;
    for (let k = 0; k < nL; k++) {
      const d = lat[k];
      const x = p.x + lx * d, z = p.z + lz * d;
      let y;
      if (Math.abs(d) <= ROAD_HALF) y = re - 0.012 * (d / ROAD_HALF) ** 2; // crown
      else y = groundHeight(x, z);
      pos.push(x, y + lift, z); uv.push(d, s);
    }
    if (row > 0) {
      const b0 = (row - 1) * nL, b1 = row * nL;
      for (let k = 0; k < nL - 1; k++) { idx.push(b0 + k, b1 + k, b0 + k + 1, b0 + k + 1, b1 + k, b1 + k + 1); }
    }
    row++;
    const step = far < 300 ? 0.75 : far < 1200 ? 2.5 : 8;
    if (s >= ROAD.length) break;
    s = Math.min(ROAD.length, s + step);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createRoad() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
  patchMaterial(mat, {
    key: 'road',
    uniforms: RETRO_UNIFORMS,
    vertex: (s) => s.replace('void main() {', 'varying vec2 vRUV; varying vec3 vRWP;\nvoid main() {')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vRUV = uv; vRWP = (modelMatrix * vec4(transformed,1.0)).xyz;'),
    fragment: (s) => s.replace('void main() {', 'varying vec2 vRUV; varying vec3 vRWP;\n' + GROUND_GLSL + RETRO_GLSL + `
      float lineMask; vec3 lineCol;
      vec3 roadAlbedo(vec2 ruv, vec3 wp) {
        float u = ruv.x, v = ruv.y; float au = abs(u);
        vec2 p = vec2(u, v);
        float agg = gn(p * 18.0) * 0.5 + gn(p * 55.0) * 0.5;
        vec3 asph = vec3(0.062, 0.060, 0.058) * (0.80 + 0.40 * agg);
        // sun-bleached, worn wheel tracks
        float track = exp(-pow((au - 1.75) / 0.45, 2.0));
        asph *= 1.0 + 0.22 * track * gn(vec2(u * 2.0, v * 0.2));
        asph = mix(asph, vec3(0.095, 0.092, 0.088), smoothstep(0.55, 0.8, gfbm3(p * vec2(0.4, 0.05))) * 0.5);
        // tar snakes (crack sealant): sinuous dark lines
        float ts = abs(sin(v * 0.11 + gfbm3(vec2(u * 0.3, v * 0.02)) * 9.0) * 3.2 - u * 0.9 - 0.4);
        float tar = 1.0 - smoothstep(0.03, 0.09, ts);
        tar *= step(0.45, gn(vec2(floor(v / 18.0), 3.0)));
        asph = mix(asph, vec3(0.018, 0.017, 0.016), tar * 0.9);
        // painted lines
        float dash = step(fract(v / 12.0), 0.25);
        float center = (1.0 - smoothstep(0.055, 0.075, au)) * dash;
        float edge = 1.0 - smoothstep(0.055, 0.075, abs(au - (${ROAD_HALF.toFixed(2)} - 0.25)));
        float wear = 0.65 + 0.35 * gn(p * vec2(6.0, 0.8));
        lineMask = max(center, edge) * wear;
        lineCol = center > 0.5 ? vec3(0.78, 0.55, 0.10) : vec3(0.80, 0.80, 0.76);
        vec3 c = mix(asph, lineCol, lineMask);
        // gravel shoulder blending into the desert
        vec3 gravel = vec3(0.20, 0.17, 0.145) * (0.75 + 0.5 * gn(p * 25.0));
        c = mix(c, gravel, smoothstep(${ROAD_HALF.toFixed(2)} - 0.02, ${ROAD_HALF.toFixed(2)} + 0.06, au));
        if (au > 4.3) c = mix(c, desertAlbedo(wp, 0.0, length(wp - cameraPosition)), smoothstep(4.3, ${ROAD_OUTER.toFixed(2)} - 0.05, au));
        return c;
      }
      void main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= roadAlbedo(vRUV, vRWP);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.82, 0.55, lineMask);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += lineCol * lineMask * retroLight(vRWP) * 0.6;`)
      // dry, dusty asphalt: a soft sheen, not a wet mirror
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= mix(0.35, 0.8, lineMask);'),
  });
  const mesh = new THREE.Mesh(ribbonGeometry(), mat);
  mesh.receiveShadow = true;
  mesh.name = 'road';
  return { mesh, material: mat };
}
