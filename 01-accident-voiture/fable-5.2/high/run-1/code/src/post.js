// Post-traitement : accumulation (flou de mouvement + anticrénelage), halo, flare anamorphique, étalonnage, grain.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function buildPost(renderer, W, H, BAR) {
  const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const rtScene = new THREE.WebGLRenderTarget(W, H, { ...opts, depthBuffer: true });
  rtScene.scissor.set(0, BAR, W, H - 2 * BAR); rtScene.scissorTest = true;
  const rtAccum = new THREE.WebGLRenderTarget(W, H, opts);
  const LEVELS = 6, down = [], up = [];
  for (let i = 0, w = W >> 1, h = H >> 1; i < LEVELS; i++, w = Math.max(2, w >> 1), h = Math.max(2, h >> 1)) {
    down.push(new THREE.WebGLRenderTarget(w, h, opts)); up.push(new THREE.WebGLRenderTarget(w, h, opts));
  }
  const stA = new THREE.WebGLRenderTarget(down[2].width, down[2].height, opts), stB = new THREE.WebGLRenderTarget(down[2].width, down[2].height, opts);

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); quad.frustumCulled = false;
  const scn = new THREE.Scene(); scn.add(quad);
  const mk = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(scn, cam); };

  const mAcc = mk(`varying vec2 vUv; uniform sampler2D t; uniform float w; void main(){ vec3 c = texture2D(t, vUv).rgb; if (isnan(c.r) || isnan(c.g) || isnan(c.b)) c = vec3(0.0); gl_FragColor = vec4(clamp(c, 0.0, 48.0) * w, 1.0); }`,
    { t: { value: null }, w: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
  const mDown = mk(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
    vec3 s(vec2 o){ vec3 c = texture2D(t, vUv + o * px).rgb; if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.75, 1.9, l); c /= (1.0 + 0.12 * l); } return c; }
    void main(){ vec3 c = s(vec2(0.0)) * 4.0 + s(vec2(-1.0,-1.0)) + s(vec2(1.0,-1.0)) + s(vec2(-1.0,1.0)) + s(vec2(1.0,1.0)); gl_FragColor = vec4(c / 8.0, 1.0); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const mUp = mk(`varying vec2 vUv; uniform sampler2D t; uniform sampler2D base; uniform vec2 px; uniform float mixv;
    void main(){ vec3 c = vec3(0.0);
      c += texture2D(t, vUv + vec2(-1.0, 0.0) * px).rgb * 2.0; c += texture2D(t, vUv + vec2(1.0, 0.0) * px).rgb * 2.0;
      c += texture2D(t, vUv + vec2(0.0, -1.0) * px).rgb * 2.0; c += texture2D(t, vUv + vec2(0.0, 1.0) * px).rgb * 2.0;
      c += texture2D(t, vUv + vec2(-1.0, -1.0) * px).rgb; c += texture2D(t, vUv + vec2(1.0, -1.0) * px).rgb;
      c += texture2D(t, vUv + vec2(-1.0, 1.0) * px).rgb; c += texture2D(t, vUv + vec2(1.0, 1.0) * px).rgb;
      c = c / 12.0; gl_FragColor = vec4(texture2D(base, vUv).rgb + c * mixv, 1.0); }`,
    { t: { value: null }, base: { value: null }, px: { value: new THREE.Vector2() }, mixv: { value: 1 } });
  const mStreak = mk(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float cut;
    void main(){ vec3 c = vec3(0.0); float ws = 0.0;
      for (int i = -8; i <= 8; i++) { float w = exp(-float(i * i) / 22.0); vec3 s = texture2D(t, vUv + vec2(float(i), 0.0) * px).rgb; s *= mix(1.0, smoothstep(0.6, 2.5, max(s.r, max(s.g, s.b))), cut); c += s * w; ws += w; }
      gl_FragColor = vec4(c / ws, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
  const mFinal = mk(`varying vec2 vUv; uniform sampler2D tScene, tBloom, tStreak; uniform float uExposure, uFade, uSeed, uBar, uBloom, uStreak; uniform vec2 uRes;
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main(){
      vec2 dc = vUv - 0.5; float r2 = dot(dc, dc);
      vec3 col; col.r = texture2D(tScene, vUv + dc * r2 * 0.008).r; col.g = texture2D(tScene, vUv).g; col.b = texture2D(tScene, vUv - dc * r2 * 0.008).b;
      col += texture2D(tBloom, vUv).rgb * uBloom + texture2D(tStreak, vUv).rgb * vec3(0.30, 0.52, 1.0) * uStreak;
      col *= uExposure;
      col *= 1.0 - 0.62 * smoothstep(0.28, 1.0, length(dc * vec2(1.0, 1.25)) * 1.5);
      col = aces(col);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col * vec3(0.90, 1.0, 1.14), col, smoothstep(0.0, 0.4, l));
      col = mix(col, col * vec3(1.07, 1.0, 0.90), smoothstep(0.45, 1.0, l));
      col = pow(col, vec3(1.0 / 2.2));
      col = col * 1.02 - 0.004;
      float n = hash(gl_FragCoord.xy + uSeed * 37.0) + hash(gl_FragCoord.yx * 1.3 + uSeed * 11.0) - 1.0;
      col += n * 0.022 * (1.0 - 0.6 * l);
      col *= uFade;
      if (gl_FragCoord.y < uBar || gl_FragCoord.y > uRes.y - uBar) col = vec3(0.0);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`, { tScene: { value: null }, tBloom: { value: null }, tStreak: { value: null }, uExposure: { value: 1 }, uFade: { value: 1 }, uSeed: { value: 0 }, uBar: { value: BAR }, uRes: { value: new THREE.Vector2(W, H) }, uBloom: { value: 0.42 }, uStreak: { value: 0.45 } });

  function beginFrame() { renderer.setRenderTarget(rtAccum); renderer.setClearColor(0x000000, 1); renderer.clear(true, false, false); }
  function accumulate(weight) { mAcc.uniforms.t.value = rtScene.texture; mAcc.uniforms.w.value = weight; pass(mAcc, rtAccum); }
  function finish(p) {
    let src = rtAccum;
    for (let i = 0; i < LEVELS; i++) {
      mDown.uniforms.t.value = src.texture; mDown.uniforms.px.value.set(1 / src.width, 1 / src.height); mDown.uniforms.first.value = i === 0 ? 1 : 0;
      renderer.setRenderTarget(down[i]); renderer.clear(); pass(mDown, down[i]); src = down[i];
    }
    let prev = down[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      mUp.uniforms.t.value = prev.texture; mUp.uniforms.base.value = down[i].texture; mUp.uniforms.px.value.set(1 / prev.width, 1 / prev.height); mUp.uniforms.mixv.value = 1.0;
      renderer.setRenderTarget(up[i]); renderer.clear(); pass(mUp, up[i]); prev = up[i];
    }
    mStreak.uniforms.t.value = down[1].texture; mStreak.uniforms.px.value.set(1.6 / stA.width, 0); mStreak.uniforms.cut.value = 1; pass(mStreak, stA);
    mStreak.uniforms.t.value = stA.texture; mStreak.uniforms.px.value.set(5.0 / stA.width, 0); mStreak.uniforms.cut.value = 0; pass(mStreak, stB);
    mStreak.uniforms.t.value = stB.texture; mStreak.uniforms.px.value.set(11.0 / stA.width, 0); pass(mStreak, stA);
    const u = mFinal.uniforms;
    u.tScene.value = rtAccum.texture; u.tBloom.value = up[0].texture; u.tStreak.value = stA.texture;
    u.uExposure.value = p.exposure; u.uFade.value = p.fade; u.uSeed.value = p.seed;
    pass(mFinal, null);
  }
  return { rtScene, beginFrame, accumulate, finish, mFinal };
}
