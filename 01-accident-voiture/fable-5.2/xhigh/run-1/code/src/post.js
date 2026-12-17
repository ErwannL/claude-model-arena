// Chaîne d'image : accumulation de sous-images (flou de mouvement réel), halo, rayons du
// soleil, puis « développement » : exposition, courbe filmique, étalonnage, vignette, grain,
// bandes 2,39:1, fondu et titre.
import * as THREE from 'three';

const FS_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsMat(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}

export class Post {
  constructor(renderer, W, H) {
    this.r = renderer; this.W = W; this.H = H;
    const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    this.rtAccum = new THREE.WebGLRenderTarget(W, H, hf);
    this.mips = [];
    let w = W, h = H;
    for (let i = 0; i < 6; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); this.mips.push(new THREE.WebGLRenderTarget(w, h, hf)); }
    this.rtRays = new THREE.WebGLRenderTarget(W >> 1, H >> 1, hf);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);

    this.mAdd = fsMat(/* glsl */`uniform sampler2D t; uniform float w; varying vec2 vUv;
      void main(){ gl_FragColor = vec4(min(texture2D(t, vUv).rgb, vec3(120.0)) * w, 1.0); }`,
      { t: { value: null }, w: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
    this.mPre = fsMat(/* glsl */`uniform sampler2D t; uniform vec2 px; uniform float thr; varying vec2 vUv;
      vec3 pre(vec2 uv){ vec3 c = min(texture2D(t, uv).rgb, vec3(40.0)); float l = max(c.r, max(c.g, c.b)); float k = max(l - thr, 0.0); return c * (k / max(l, 1e-4)) ; }
      void main(){ vec3 c = pre(vUv + px * vec2(-1, -1)) + pre(vUv + px * vec2(1, -1)) + pre(vUv + px * vec2(-1, 1)) + pre(vUv + px * vec2(1, 1)); gl_FragColor = vec4(c * 0.25, 1.0); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() }, thr: { value: 1.0 } });
    this.mDown = fsMat(/* glsl */`uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
      void main(){ vec3 c = texture2D(t, vUv).rgb * 4.0;
        c += texture2D(t, vUv + px * vec2(-1, -1)).rgb + texture2D(t, vUv + px * vec2(1, -1)).rgb + texture2D(t, vUv + px * vec2(-1, 1)).rgb + texture2D(t, vUv + px * vec2(1, 1)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.mUp = fsMat(/* glsl */`uniform sampler2D t; uniform vec2 px; uniform float w; varying vec2 vUv;
      void main(){ vec3 c = texture2D(t, vUv + px * vec2(-2, 0)).rgb + texture2D(t, vUv + px * vec2(2, 0)).rgb + texture2D(t, vUv + px * vec2(0, -2)).rgb + texture2D(t, vUv + px * vec2(0, 2)).rgb;
        c += 2.0 * (texture2D(t, vUv + px * vec2(-1, -1)).rgb + texture2D(t, vUv + px * vec2(1, -1)).rgb + texture2D(t, vUv + px * vec2(-1, 1)).rgb + texture2D(t, vUv + px * vec2(1, 1)).rgb);
        gl_FragColor = vec4(c / 12.0 * w, 1.0); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
    // rayons : flou radial des hautes lumières depuis la position du soleil à l'écran
    this.mRays = fsMat(/* glsl */`uniform sampler2D t; uniform vec2 sun; uniform float amt; uniform float aspect; varying vec2 vUv;
      void main(){ vec2 d = (sun - vUv); vec3 acc = vec3(0.0); float wsum = 0.0;
        for (int i = 0; i < 40; i++) { float f = float(i) / 40.0; float w = 1.0 - f; acc += texture2D(t, vUv + d * f * 0.9).rgb * w; wsum += w; }
        vec2 q = (vUv - sun) * vec2(aspect, 1.0);
        gl_FragColor = vec4(acc / wsum * amt * exp(-dot(q, q) * 1.6), 1.0); }`,
      { t: { value: null }, sun: { value: new THREE.Vector2(0.5, 0.5) }, amt: { value: 0 }, aspect: { value: W / H } });

    this.u = {
      tScene: { value: this.rtAccum.texture }, tBloom: { value: this.mips[0].texture }, tRays: { value: this.rtRays.texture }, tTitle: { value: null },
      uBloom: { value: 0.5 }, uExposure: { value: 1.0 }, uFade: { value: 1.0 }, uTitle: { value: 0.0 }, uSeed: { value: 0 }, uRes: { value: new THREE.Vector2(W, H) },
      uBars: { value: 1.0 }, uSat: { value: 1.0 }, uContrast: { value: 1.0 }, uVignette: { value: 1.0 }, uGrain: { value: 1.0 }, uWhite: { value: 0.0 }, uCool: { value: 0.0 },
    };
    this.mFinal = fsMat(/* glsl */`
      uniform sampler2D tScene, tBloom, tRays, tTitle;
      uniform float uBloom, uExposure, uFade, uTitle, uSeed, uBars, uSat, uContrast, uVignette, uGrain, uWhite, uCool;
      uniform vec2 uRes;
      varying vec2 vUv;
      vec3 aces(vec3 x) { // courbe filmique (ajustement de Narkowicz)
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main() {
        vec2 uv = vUv, c2 = uv - 0.5;
        // légère aberration chromatique vers les bords
        float ca = dot(c2, c2) * 0.0035;
        vec3 c = vec3(texture2D(tScene, uv + c2 * ca).r, texture2D(tScene, uv).g, texture2D(tScene, uv - c2 * ca).b);
        c += texture2D(tBloom, uv).rgb * uBloom + texture2D(tRays, uv).rgb;
        c *= uExposure;
        float vig = 1.0 - uVignette * smoothstep(0.25, 1.05, length(c2 * vec2(1.0, 0.82)) * 1.25) * 0.62;
        c *= vig;
        c += uWhite;                                       // éblouissement
        c = aces(c * 0.82);
        // étalonnage : ombres froides, hautes lumières chaudes, contraste doux
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c = mix(c, c * vec3(0.93, 0.99, 1.08), (1.0 - smoothstep(0.0, 0.45, l)) * 0.5);
        c = mix(c, c * vec3(1.06, 1.0, 0.92), smoothstep(0.45, 1.0, l) * 0.6);
        c = mix(c, vec3(l) * vec3(0.80, 0.92, 1.15), uCool);
        c = (c - 0.5) * uContrast + 0.5;
        c = clamp(c, 0.0, 1.0);
        c = pow(c, vec3(1.0 / 2.2));
        float g = hash(gl_FragCoord.xy + uSeed * 17.13) + hash(gl_FragCoord.yx * 1.31 + uSeed * 5.7) - 1.0;
        c += g * 0.028 * uGrain * (1.0 - 0.5 * l);
        // titre
        vec4 tt = texture2D(tTitle, uv);
        c *= uFade;
        c = mix(c, tt.rgb * vec3(1.0, 0.95, 0.86), tt.a * uTitle);
        // bandes 2,39:1
        float bar = (1.0 - (uRes.x / 2.39) / uRes.y) * 0.5;
        c *= mix(1.0, step(bar, uv.y) * step(uv.y, 1.0 - bar), uBars);
        gl_FragColor = vec4(c, 1.0);
      }`, this.u);
  }

  _pass(mat, target, clear = true) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    if (clear) { this.r.setClearColor(0x000000, 1); this.r.clear(true, false, false); }
    this.r.render(this.qscene, this.cam);
  }

  // K sous-images : setState(k) met le monde à l'instant voulu puis renvoie { scene, camera }.
  render(K, setState, look = {}) {
    const r = this.r;
    r.autoClear = false;
    let last = null;
    for (let k = 0; k < K; k++) {
      last = setState(k, K);
      r.setRenderTarget(this.rtScene);
      r.setClearColor(0x000000, 1); r.clear(true, true, true);
      r.render(last.scene, last.camera);
      this.mAdd.uniforms.t.value = this.rtScene.texture; this.mAdd.uniforms.w.value = 1 / K;
      this._pass(this.mAdd, this.rtAccum, k === 0);
    }
    // halo
    const m = this.mips;
    this.mPre.uniforms.t.value = this.rtAccum.texture; this.mPre.uniforms.px.value.set(0.5 / this.W, 0.5 / this.H);
    this.mPre.uniforms.thr.value = look.bloomThreshold ?? 1.1;
    this._pass(this.mPre, m[0]);
    for (let i = 1; i < m.length; i++) {
      this.mDown.uniforms.t.value = m[i - 1].texture; this.mDown.uniforms.px.value.set(0.5 / m[i - 1].width, 0.5 / m[i - 1].height);
      this._pass(this.mDown, m[i]);
    }
    // rayons (pris sur un niveau déjà adouci)
    const sun = look.sunScreen;
    this.mRays.uniforms.t.value = m[1].texture;
    this.mRays.uniforms.amt.value = sun ? (look.rays ?? 0.5) * sun.z : 0;
    if (sun) this.mRays.uniforms.sun.value.set(sun.x, sun.y);
    this._pass(this.mRays, this.rtRays);
    for (let i = m.length - 2; i >= 0; i--) {
      this.mUp.uniforms.t.value = m[i + 1].texture; this.mUp.uniforms.px.value.set(0.5 / m[i + 1].width, 0.5 / m[i + 1].height);
      this.mUp.uniforms.w.value = i === 0 ? 1.0 : 1.15;
      this._pass(this.mUp, m[i], false);
    }
    const u = this.u;
    u.uBloom.value = look.bloom ?? 0.09; u.uExposure.value = look.exposure ?? 1; u.uFade.value = look.fade ?? 1; u.uTitle.value = look.title ?? 0;
    u.uSeed.value = look.seed ?? 0; u.uBars.value = look.bars ?? 1; u.uSat.value = look.sat ?? 1.08; u.uContrast.value = look.contrast ?? 1.06;
    u.uVignette.value = look.vignette ?? 1; u.uGrain.value = look.grain ?? 1; u.uWhite.value = look.white ?? 0; u.uCool.value = look.cool ?? 0;
    this._pass(this.mFinal, null);
    r.autoClear = true;
    return last;
  }
}

// Titre dessiné au trait, lettre par lettre : aucune police n'est chargée.
export function makeTitleTexture(W, H, text = "L'HEURE DORÉE") {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const u = H * 0.029;                 // hauteur de capitale
  const sp = u * 0.95;                 // interlettrage
  g.lineWidth = Math.max(1.5, u * 0.085); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#fff';
  // chaque glyphe : largeur (en unités de u) + tracé dans le repère [0,w]×[0,1], y vers le haut
  const L = (pts) => (x, y) => { g.beginPath(); pts.forEach((p, i) => { const X = x + p[0] * u, Y = y - p[1] * u; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.stroke(); };
  const glyphs = {
    L: [0.52, (x, y) => L([[0, 1], [0, 0], [0.52, 0]])(x, y)],
    "'": [0.1, (x, y) => L([[0.08, 1.02], [0.0, 0.74]])(x, y)],
    H: [0.66, (x, y) => { L([[0, 0], [0, 1]])(x, y); L([[0.66, 0], [0.66, 1]])(x, y); L([[0, 0.5], [0.66, 0.5]])(x, y); }],
    E: [0.52, (x, y) => { L([[0.52, 1], [0, 1], [0, 0], [0.52, 0]])(x, y); L([[0, 0.5], [0.44, 0.5]])(x, y); }],
    'É': [0.52, (x, y) => { L([[0.52, 1], [0, 1], [0, 0], [0.52, 0]])(x, y); L([[0, 0.5], [0.44, 0.5]])(x, y); L([[0.2, 1.16], [0.4, 1.34]])(x, y); }],
    U: [0.66, (x, y) => { g.beginPath(); g.moveTo(x, y - u); g.lineTo(x, y - 0.33 * u); g.arc(x + 0.33 * u, y - 0.33 * u, 0.33 * u, Math.PI, 0, true); g.lineTo(x + 0.66 * u, y - u); g.stroke(); }],
    R: [0.6, (x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - u); g.lineTo(x + 0.3 * u, y - u); g.arc(x + 0.3 * u, y - 0.74 * u, 0.26 * u, -Math.PI / 2, Math.PI / 2, false); g.lineTo(x, y - 0.48 * u); g.stroke(); L([[0.28, 0.48], [0.6, 0]])(x, y); }],
    D: [0.66, (x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - u); g.lineTo(x + 0.16 * u, y - u); g.arc(x + 0.16 * u, y - 0.5 * u, 0.5 * u, -Math.PI / 2, Math.PI / 2, false); g.lineTo(x, y); g.stroke(); }],
    O: [1.0, (x, y) => { g.beginPath(); g.arc(x + 0.5 * u, y - 0.5 * u, 0.5 * u, 0, Math.PI * 2); g.stroke(); }],
    ' ': [0.5, () => {}],
  };
  let total = 0;
  for (const ch of text) total += glyphs[ch][0] * u + sp;
  total -= sp;
  let x = (W - total) / 2; const y = H * 0.775 + u * 0.5;   // tiers inférieur de l'image
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = u * 0.5;
  for (const ch of text) { glyphs[ch][1](x, y); x += glyphs[ch][0] * u + sp; }
  const t = new THREE.CanvasTexture(cv);
  t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  return t;
}
