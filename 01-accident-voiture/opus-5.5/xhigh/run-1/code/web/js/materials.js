// Matériaux du décor : route procédurale, neige scintillante.
import * as THREE from 'three';
import { NOISE } from './glsl.js';

export function roadMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 0.35 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRoad; varying vec2 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoad;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float u = vRoad.x, s = vRoad.y, au = abs(u);
        float tr = 0.0;
        tr = max(tr, 1.0 - smoothstep(0.10, 0.30, abs(u - 2.55)));
        tr = max(tr, 1.0 - smoothstep(0.10, 0.30, abs(u - 1.05)));
        tr = max(tr, 1.0 - smoothstep(0.10, 0.30, abs(u + 1.05)));
        tr = max(tr, 1.0 - smoothstep(0.10, 0.30, abs(u + 2.55)));
        float n = fbm2(vec2(u * 1.1, s * 0.11));
        float n2 = vnoise(vec2(u * 7.0, s * 2.1));
        float n3 = vnoise(vec2(u * 31.0, s * 23.0));
        float snowAmt = n * 0.9 + 0.6 * smoothstep(2.9, 3.6, au) - tr * 0.8 + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.15;
        float snow = smoothstep(0.55, 0.72, snowAmt) * 0.9;
        float edge = 1.0 - smoothstep(0.06, 0.08, abs(au - 3.28));
        float dash = (1.0 - smoothstep(0.06, 0.08, au)) * step(fract(s / 12.0), 0.42);
        vec3 asph = vec3(0.030, 0.032, 0.036) * (0.75 + 0.5 * n2) * (0.9 + 0.2 * n3);
        vec3 col = mix(asph, vec3(0.50), (edge + dash) * 0.9);
        col = mix(col, vec3(0.58, 0.62, 0.70) * (0.92 + 0.08 * n3), snow);
        diffuseColor.rgb = col;
        float rRough = mix(mix(0.62, 0.22, tr * (1.0 - snow)), 0.8, snow);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rRough;');
  };
  return m;
}

// Neige : paillettes de givre qui s'allument sous la lune et dans les phares.
export function snowMaterial(sparkle) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, sparkle);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        uniform vec3 uSpkMoon; uniform vec3 uSpkL0; uniform vec3 uSpkL1; uniform vec3 uSpkD0; uniform vec3 uSpkD1; uniform float uSpkHead; uniform vec3 uSpkCam;
        ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sn = vnoise(vWPos.xz * 0.9) * 0.6 + vnoise(vWPos.xz * 3.7) * 0.4;
        diffuseColor.rgb *= 0.94 + 0.08 * sn;`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 cell = floor(vWPos * 30.0);
          float gs = hash13(cell);
          float dcam = length(uSpkCam - vWPos);
          if (gs > 0.975 && dcam < 40.0) {
            vec3 rn = normalize(vec3(hash13(cell + 1.3), hash13(cell + 7.1) + 0.6, hash13(cell + 3.7)) - vec3(0.5, 0.5, 0.5));
            vec3 V = normalize(uSpkCam - vWPos);
            float fade = smoothstep(40.0, 8.0, dcam);
            float spk = pow(max(dot(normalize(V + uSpkMoon), rn), 0.0), 400.0) * 0.6;
            vec3 l0 = uSpkL0 - vWPos, l1 = uSpkL1 - vWPos;
            float c0 = smoothstep(0.82, 0.95, dot(normalize(-l0), uSpkD0)) / (1.0 + dot(l0, l0) * 0.02);
            float c1 = smoothstep(0.82, 0.95, dot(normalize(-l1), uSpkD1)) / (1.0 + dot(l1, l1) * 0.02);
            spk += pow(max(dot(normalize(V + normalize(l0)), rn), 0.0), 300.0) * c0 * uSpkHead * 6.0;
            spk += pow(max(dot(normalize(V + normalize(l1)), rn), 0.0), 300.0) * c1 * uSpkHead * 6.0;
            outgoingLight += vec3(0.9, 0.95, 1.0) * spk * fade;
          }
        }
        #include <opaque_fragment>`);
  };
  return m;
}
