// Post-production : bloom, étalonnage, grain, vignette, format 2.39:1, titre, fondus.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const ASPECT = 2.39;

export function buildPost(renderer, scene, camera, W, H) {
  const Hs = Math.round(W / ASPECT / 2) * 2;
  const rt = new THREE.WebGLRenderTarget(W, Hs, { type: THREE.HalfFloatType, samples: 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(1);
  composer.setSize(W, Hs);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(W, Hs), 0.45, 0.45, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // titre dessiné par le code (canvas 2D -> texture)
  const tc = document.createElement('canvas');
  tc.width = 2048; tc.height = 512;
  const ctx = tc.getContext('2d');
  const drawTitle = () => {
    ctx.clearRect(0, 0, tc.width, tc.height);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '200 118px "Inter", "Inter Display", "Helvetica Neue", sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '34px';
    ctx.fillText('FEUX DE DÉTRESSE', tc.width / 2 + 17, tc.height / 2);
  };
  drawTitle();
  const titleTex = new THREE.CanvasTexture(tc);
  titleTex.colorSpace = THREE.NoColorSpace;

  const final = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tTitle: { value: titleTex },
      uTime: { value: 0 }, uFade: { value: 1 }, uTitle: { value: 0 }, uFlash: { value: 0 },
      uBar: { value: (H - Hs) / 2 / H }, uRes: { value: new THREE.Vector2(W, H) }, uShake: { value: new THREE.Vector2() },
      uGrain: { value: 0.045 },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse, tTitle; uniform float uTime, uFade, uTitle, uBar, uFlash, uGrain; uniform vec2 uRes, uShake;
      varying vec2 vUv;
      float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        float y = (vUv.y - uBar) / (1.0 - 2.0 * uBar);
        if (y < 0.0 || y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec2 uv = vec2(vUv.x, y);
        vec2 c = uv - 0.5;
        // aberration chromatique légère vers les bords
        vec2 off = c * dot(c, c) * 0.006;
        vec3 col;
        col.r = texture2D(tDiffuse, uv - off).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv + off).b;
        // étalonnage : ombres bleutées, hautes lumières un peu chaudes
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, col * vec3(0.92, 1.0, 1.12), 1.0 - smoothstep(0.0, 0.5, l));
        col += vec3(0.006, 0.010, 0.020) * (1.0 - l);
        col = mix(vec3(l), col, 1.06);
        // vignette
        vec2 vc = c * vec2(1.0, 1.0 / 2.39) * 2.0;
        col *= 1.0 - 0.45 * smoothstep(0.35, 1.25, length(c * vec2(1.25, 0.9)) * 1.4);
        // flash blanc à l'impact
        col += vec3(uFlash);
        // titre
        vec2 tuv = (vec2(vUv.x, vUv.y) - vec2(0.5, 0.66)) * vec2(uRes.x / uRes.y, 1.0) / vec2(1.6, 0.4) + 0.5;
        if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) col = mix(col, vec3(0.93, 0.94, 0.96), texture2D(tTitle, tuv).a * uTitle);
        // grain argentique
        float g = h12(gl_FragCoord.xy + fract(uTime * 13.17) * 1000.0) - 0.5;
        col += g * uGrain * (0.35 + 0.65 * (1.0 - l));
        col *= uFade;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }`,
  });
  composer.addPass(final);
  return { composer, renderPass, bloom, final, Hs };
}
