// Post-processing: sub-frame accumulation (motion blur / depth of field / AA), physically-based
// bloom (downsample/upsample chain), anamorphic streaks, filmic tone mapping, grade, grain, letterbox.
import * as THREE from 'three';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function rt(w, h, opts = {}) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, ...opts });
}

export class Post {
  constructor(renderer, { width = 1920, height = 1080, bar = 140 } = {}) {
    this.r = renderer;
    this.W = width; this.H = height; this.bar = bar;
    this.RW = width; this.RH = height - 2 * bar;
    this.sceneRT = new THREE.WebGLRenderTarget(this.RW, this.RH, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true });
    this.accumRT = rt(this.RW, this.RH);
    this.mips = [];
    let w = this.RW, h = this.RH;
    for (let i = 0; i < 7; i++) { w = Math.max(2, Math.floor(w / 2)); h = Math.max(2, Math.floor(h / 2)); this.mips.push(rt(w, h)); }
    this.streakA = rt(this.mips[1].width, this.mips[1].height);
    this.streakB = rt(this.mips[1].width, this.mips[1].height);

    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);

    this.accumMat = new THREE.ShaderMaterial({
      vertexShader: VS, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { tSrc: { value: null }, uW: { value: 1 } },
      fragmentShader: `uniform sampler2D tSrc; uniform float uW; varying vec2 vUv;
        void main(){ vec3 c = texture2D(tSrc, vUv).rgb; c = min(c, vec3(60000.0)); gl_FragColor = vec4(c * uW, uW); }`,
    });
    this.downMat = new THREE.ShaderMaterial({
      vertexShader: VS, depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
        vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
        vec3 karis(vec3 c){ return c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.25); }
        void main(){
          vec3 a = s(vec2(-2,2)), b = s(vec2(0,2)), c = s(vec2(2,2));
          vec3 d = s(vec2(-2,0)), e = s(vec2(0,0)), f = s(vec2(2,0));
          vec3 g = s(vec2(-2,-2)), h = s(vec2(0,-2)), i = s(vec2(2,-2));
          vec3 j = s(vec2(-1,1)), k = s(vec2(1,1)), l = s(vec2(-1,-1)), m = s(vec2(1,-1));
          vec3 o;
          if (uFirst > 0.5) {
            o = karis((a+b+d+e)*0.25)*0.125 + karis((b+c+e+f)*0.25)*0.125 + karis((d+e+g+h)*0.25)*0.125 + karis((e+f+h+i)*0.25)*0.125 + karis((j+k+l+m)*0.25)*0.5;
          } else {
            o = e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125;
          }
          gl_FragColor = vec4(o, 1.0);
        }`,
    });
    this.upMat = new THREE.ShaderMaterial({
      vertexShader: VS, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
        vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
        void main(){
          vec3 o = s(vec2(0,0))*4.0 + (s(vec2(-1,0))+s(vec2(1,0))+s(vec2(0,-1))+s(vec2(0,1)))*2.0 + s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1));
          gl_FragColor = vec4(o / 16.0 * uGain, 1.0);
        }`,
    });
    this.streakMat = new THREE.ShaderMaterial({
      vertexShader: VS, depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uStep: { value: 1 }, uThresh: { value: 0 } },
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uStep, uThresh; varying vec2 vUv;
        vec3 th(vec3 c){ if (uThresh <= 0.0) return c; float l = max(c.r, max(c.g, c.b)); return c * max(0.0, l - uThresh) / max(l, 1e-4); }
        void main(){
          vec3 acc = vec3(0); float wsum = 0.0;
          for (int i = -6; i <= 6; i++) { float fi = float(i); float w = exp(-abs(fi) * 0.45);
            acc += th(texture2D(tSrc, vUv + vec2(fi * uStep * uTexel.x, 0.0)).rgb) * w; wsum += w; }
          gl_FragColor = vec4(acc / wsum, 1.0);
        }`,
    });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: VS, depthTest: false, depthWrite: false,
      uniforms: {
        tScene: { value: this.accumRT.texture }, tBloom: { value: this.mips[0].texture }, tStreak: { value: this.streakA.texture },
        tTitle: { value: null }, uTitleA: { value: new THREE.Vector2(0, 0) },
        uExposure: { value: 1 }, uBloom: { value: 0.06 }, uStreak: { value: 0.0 }, uGrain: { value: 0.035 },
        uFrame: { value: 0 }, uVignette: { value: 0.55 }, uFade: { value: 1 }, uCA: { value: 0.006 },
        uSat: { value: 1.0 }, uContrast: { value: 1.0 }, uLift: { value: new THREE.Vector3(0.0, 0.004, 0.010) },
        uGain: { value: new THREE.Vector3(1.0, 0.98, 0.95) }, uFlashWhite: { value: 0 },
        uView: { value: new THREE.Vector4(0, bar, width, height - 2 * bar) }, uRes: { value: new THREE.Vector2(width, height) },
      },
      fragmentShader: /* glsl */`
        uniform sampler2D tScene, tBloom, tStreak, tTitle; uniform vec2 uTitleA;
        uniform float uExposure, uBloom, uStreak, uGrain, uFrame, uVignette, uFade, uCA, uSat, uContrast, uFlashWhite;
        uniform vec3 uLift, uGain; uniform vec4 uView; uniform vec2 uRes;
        varying vec2 vUv;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
        vec3 aces(vec3 c){
          const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
          const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
          c = I * c; c = RRTAndODTFit(c); c = O * c; return clamp(c, 0.0, 1.0);
        }
        vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
        void main(){
          vec2 frag = gl_FragCoord.xy;
          vec3 outc = vec3(0.0);
          if (frag.y >= uView.y && frag.y < uView.y + uView.w) {
            vec2 uv = (frag - uView.xy) / uView.zw;
            vec2 c = uv - 0.5; float r2 = dot(c, c);
            vec3 col;
            col.r = texture2D(tScene, 0.5 + c * (1.0 + uCA * r2)).r;
            col.g = texture2D(tScene, uv).g;
            col.b = texture2D(tScene, 0.5 + c * (1.0 - uCA * r2)).b;
            col += texture2D(tBloom, uv).rgb * uBloom;
            col += texture2D(tStreak, uv).rgb * vec3(0.45, 0.65, 1.0) * uStreak;
            col *= uExposure;
            float vig = 1.0 - uVignette * smoothstep(0.15, 0.95, length(c * vec2(1.0, 0.62)) * 1.35);
            col *= vig;
            col = aces(col * 1.6667);
            // grade (display referred)
            float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(l), col, uSat);
            col = (col - 0.5) * uContrast + 0.5;
            col = col * uGain + uLift * (1.0 - col);
            col = clamp(col, 0.0, 1.0);
            col = toSRGB(col);
            col = mix(col, vec3(1.0), uFlashWhite);
            // film grain, stronger in the shadows
            float g = h12(frag * 1.37 + uFrame * 17.31) + h12(frag.yx * 0.91 - uFrame * 7.7) - 1.0;
            col += g * uGrain * (1.0 - 0.6 * l);
            col *= uFade;
            outc = col;
          }
          if (uTitleA.x + uTitleA.y > 0.0) {
            vec4 t = texture2D(tTitle, frag / uRes);
            float a = clamp(t.r * uTitleA.x + t.g * uTitleA.y, 0.0, 1.0);
            outc = mix(outc, vec3(0.93, 0.92, 0.89), a);
          }
          outc += (h12(frag + fract(uFrame * 0.618) * 113.0) - 0.5) / 255.0;
          gl_FragColor = vec4(outc, 1.0);
        }`,
    });
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.qscene, this.cam);
  }

  beginAccum() {
    this.r.setRenderTarget(this.accumRT);
    this.r.setClearColor(0x000000, 0);
    this.r.clear(true, false, false);
  }
  accumulate(weight) {
    this.accumMat.uniforms.tSrc.value = this.sceneRT.texture;
    this.accumMat.uniforms.uW.value = weight;
    this.pass(this.accumMat, this.accumRT);
  }

  bloom() {
    let src = this.accumRT;
    for (let i = 0; i < this.mips.length; i++) {
      this.downMat.uniforms.tSrc.value = src.texture;
      this.downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.downMat.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.downMat, this.mips[i]);
      src = this.mips[i];
    }
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const s = this.mips[i + 1];
      this.upMat.uniforms.tSrc.value = s.texture;
      this.upMat.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      this.upMat.uniforms.uGain.value = 1.0;
      this.pass(this.upMat, this.mips[i]);
    }
  }

  streak(threshold) {
    const src = this.mips[1];
    const m = this.streakMat.uniforms;
    m.uTexel.value.set(1 / src.width, 1 / src.height);
    m.tSrc.value = src.texture; m.uStep.value = 1; m.uThresh.value = threshold;
    this.pass(this.streakMat, this.streakA);
    m.uThresh.value = 0;
    m.tSrc.value = this.streakA.texture; m.uStep.value = 5; this.pass(this.streakMat, this.streakB);
    m.tSrc.value = this.streakB.texture; m.uStep.value = 25; this.pass(this.streakMat, this.streakA);
  }

  finish(params = {}) {
    this.bloom();
    const u = this.finalMat.uniforms;
    if ((params.streak ?? 0) > 0) this.streak(params.streakThreshold ?? 2.0);
    for (const k of Object.keys(params)) {
      const key = 'u' + k[0].toUpperCase() + k.slice(1);
      if (u[key] && typeof params[k] === 'number') u[key].value = params[k];
    }
    if (params.lift) u.uLift.value.copy(params.lift);
    if (params.gain) u.uGain.value.copy(params.gain);
    if (params.titleA) u.uTitleA.value.copy(params.titleA);
    this.r.setRenderTarget(null);
    this.pass(this.finalMat, null);
  }
}
