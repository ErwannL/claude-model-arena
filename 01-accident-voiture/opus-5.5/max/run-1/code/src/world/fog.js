// Shared uniforms and a material patcher that swaps three.js fog for our height fog,
// tinted by the twilight sky in the view direction.
import * as THREE from 'three';
import { FOG_HEAD_GLSL, FOG_APPLY_GLSL } from './skyglsl.js';
import { SUN_DIR } from './layout.js';

export const SKY_UNIFORMS = {
  uSunDir: { value: SUN_DIR.clone() },
  uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
  uFlash: { value: 0 },
  uFlashColor: { value: new THREE.Color(0.75, 1.0, 0.92) },
};
export const FOG_UNIFORMS = {
  uFogDensity: { value: 0.0007 },
  uFogFalloff: { value: 0.0075 },
  uFogBase: { value: 0.0 },
  uFogTint: { value: new THREE.Color(1, 1, 1) },
};

export function injectFog(shader) {
  Object.assign(shader.uniforms, SKY_UNIFORMS, FOG_UNIFORMS);
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', 'varying vec3 vFogWP;\nvoid main() {')
    .replace('#include <fog_vertex>', `#include <fog_vertex>
      {
        vec4 fwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fwp = instanceMatrix * fwp;
        #endif
        vFogWP = (modelMatrix * fwp).xyz;
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', FOG_HEAD_GLSL + '\nvoid main() {')
    .replace('#include <fog_fragment>', FOG_APPLY_GLSL);
}

// Patch a standard/physical material: our fog + optional extra hooks.
export function patchMaterial(mat, hooks = {}) {
  mat.fog = false;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (hooks.uniforms) Object.assign(shader.uniforms, hooks.uniforms);
    if (hooks.vertex) shader.vertexShader = hooks.vertex(shader.vertexShader);
    if (hooks.fragment) shader.fragmentShader = hooks.fragment(shader.fragmentShader);
    injectFog(shader);
    if (prev) prev(shader, renderer);
  };
  mat.customProgramCacheKey = () => (hooks.key || mat.uuid);
  return mat;
}
