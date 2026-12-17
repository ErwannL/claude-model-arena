// ───────────────────────────────────────────────────────────────────────────
//  post.js — post-traitement « optique + pellicule » : bloom (pyramide), traînée anamorphique, fantômes de l'objectif,
//  exposition, courbe filmique, étalonnage, vignette, aberration chromatique, FXAA, grain, fondu et titre.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, S = F.GLSL;
  const H = S.head;
  const PS = {};

  // sous-échantillonnage 13 taps (Jimenez) ; Karis sur le premier niveau pour étouffer les points trop brillants
  PS.down = H + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uKaris;
vec3 sm(vec2 uv) { vec3 c = textureLod(uTex, uv, 0.0).rgb; return uKaris > 0.5 ? min(c, vec3(24.0)) : c; }
float kw(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec2 uv = vUV, d = uTexel;
  vec3 a = sm(uv + d * vec2(-2, 2)), b = sm(uv + d * vec2(0, 2)), c = sm(uv + d * vec2(2, 2));
  vec3 dd = sm(uv + d * vec2(-2, 0)), e = sm(uv), f = sm(uv + d * vec2(2, 0));
  vec3 g = sm(uv + d * vec2(-2, -2)), h = sm(uv + d * vec2(0, -2)), i = sm(uv + d * vec2(2, -2));
  vec3 j = sm(uv + d * vec2(-1, 1)), k = sm(uv + d * vec2(1, 1)), l = sm(uv + d * vec2(-1, -1)), m = sm(uv + d * vec2(1, -1));
  vec3 r;
  if (uKaris > 0.5) {
    vec3 g0 = (a + b + dd + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (dd + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
    r = (g0 * kw(g0) + g1 * kw(g1) + g2 * kw(g2) + g3 * kw(g3)) * 0.125 + g4 * kw(g4) * 0.5;
    r /= (kw(g0) + kw(g1) + kw(g2) + kw(g3)) * 0.125 + kw(g4) * 0.5;
  } else r = e * 0.125 + (a + c + g + i) * 0.03125 + (b + dd + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  o = vec4(r, 1.0);
}`;
  // sur-échantillonnage « tente » 3×3, additif
  PS.up = H + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uGain;
void main() {
  vec2 uv = vUV, d = uTexel;
  vec3 r = textureLod(uTex, uv + d * vec2(-1, 1), 0.0).rgb + 2.0 * textureLod(uTex, uv + d * vec2(0, 1), 0.0).rgb + textureLod(uTex, uv + d * vec2(1, 1), 0.0).rgb
    + 2.0 * textureLod(uTex, uv + d * vec2(-1, 0), 0.0).rgb + 4.0 * textureLod(uTex, uv, 0.0).rgb + 2.0 * textureLod(uTex, uv + d * vec2(1, 0), 0.0).rgb
    + textureLod(uTex, uv + d * vec2(-1, -1), 0.0).rgb + 2.0 * textureLod(uTex, uv + d * vec2(0, -1), 0.0).rgb + textureLod(uTex, uv + d * vec2(1, -1), 0.0).rgb;
  o = vec4(r * (uGain / 16.0), 1.0);
}`;
  // seuil des très hautes lumières (soleil, phares) pour les traînées et les fantômes
  PS.bright = H + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uExp, uThr;
void main() {
  vec2 d = uTexel;
  vec3 c = (textureLod(uTex, vUV + d * vec2(-1, -1), 0.0).rgb + textureLod(uTex, vUV + d * vec2(1, -1), 0.0).rgb + textureLod(uTex, vUV + d * vec2(-1, 1), 0.0).rgb + textureLod(uTex, vUV + d * vec2(1, 1), 0.0).rgb) * 0.25;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) * uExp;
  float k = max(l - uThr, 0.0) / max(l, 1e-4);
  o = vec4(min(c * k, vec3(60.0)), 1.0);
}`;
  // flou horizontal à pas variable (traînée anamorphique)
  PS.streak = H + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main() {
  vec3 r = textureLod(uTex, vUV - 2.0 * uStep, 0.0).rgb * 0.0625 + textureLod(uTex, vUV - uStep, 0.0).rgb * 0.25 + textureLod(uTex, vUV, 0.0).rgb * 0.375
    + textureLod(uTex, vUV + uStep, 0.0).rgb * 0.25 + textureLod(uTex, vUV + 2.0 * uStep, 0.0).rgb * 0.0625;
  o = vec4(r, 1.0);
}`;
  // fantômes + halo (Chapman)
  PS.ghost = H + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex;
vec3 tap(vec2 uv, vec2 dir) { // dispersion chromatique
  return vec3(textureLod(uTex, uv + dir * 0.004, 0.0).r, textureLod(uTex, uv, 0.0).g, textureLod(uTex, uv - dir * 0.004, 0.0).b);
}
void main() {
  vec2 uv = 1.0 - vUV; vec2 v = (vec2(0.5) - uv); vec3 acc = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float k = (float(i) - 0.5) * 0.42;
    vec2 p = uv + v * k;
    float w = pow(clamp(1.0 - length(vec2(0.5) - p) * 1.35, 0.0, 1.0), 2.5);
    vec3 tint = i == 0 ? vec3(1.0, 0.55, 0.25) : i == 1 ? vec3(0.4, 0.8, 1.0) : i == 2 ? vec3(1.0, 0.8, 0.5) : i == 3 ? vec3(0.5, 1.0, 0.7) : vec3(1.0, 0.5, 0.6);
    acc += tap(p, normalize(v + 1e-5)) * w * tint * (0.7 / (1.0 + float(i) * 0.3));
  }
  vec2 hv = normalize(v + 1e-5) * 0.40; vec2 hp = uv + hv;
  float hw = pow(clamp(1.0 - abs(length(vec2(0.5) - hp) - 0.22) * 6.0, 0.0, 1.0), 3.0) * 0.5;
  acc += tap(hp, normalize(v + 1e-5)) * hw * vec3(1.0, 0.85, 0.7) * 0.4;
  o = vec4(acc, 1.0);
}`;
  // composition + développement : exposition, courbe, étalonnage
  PS.comp = H + `
in vec2 vUV; out vec4 o;
uniform sampler2D uHDR, uBloom, uStreak, uGhost;
uniform vec4 uP0; // exposition, bloom, traînée, fantômes
uniform vec4 uP1; // vignette, saturation, contraste, aberration
uniform vec4 uP2; // température (± bleu/orange), teinte ombres, teinte hautes lumières, -
vec3 hable(vec3 x) { const float A = 0.22, B = 0.30, C = 0.10, D = 0.20, E = 0.01, F = 0.30; return ((x * (A * x + C * B) + D * E) / (x * (A * x + B) + D * F)) - E / F; }
void main() {
  vec2 uv = vUV; vec2 q = uv - 0.5;
  float ca = uP1.w * dot(q, q);
  vec3 col = vec3(texture(uHDR, uv + q * ca).r, texture(uHDR, uv).g, texture(uHDR, uv - q * ca).b);
  col += texture(uBloom, uv).rgb * uP0.y;
  col += texture(uStreak, uv).rgb * vec3(0.55, 0.78, 1.0) * uP0.z;
  col += texture(uGhost, uv).rgb * uP0.w;
  col *= uP0.x;
  float vg = 1.0 - uP1.x * pow(clamp(length(q * vec2(1.0, 0.9)) * 1.45, 0.0, 1.2), 2.2);
  col *= vg;
  vec3 m = hable(col * 2.0) / hable(vec3(11.2));
  float lum = dot(m, vec3(0.2126, 0.7152, 0.0722));
  m = mix(vec3(lum), m, uP1.y);
  float sh = 1.0 - smoothstep(0.0, 0.45, lum), hi = smoothstep(0.30, 0.95, lum);
  m *= mix(vec3(1.0), vec3(0.88, 1.0, 1.12), sh * uP2.y) * mix(vec3(1.0), vec3(1.07, 1.0, 0.90), hi * uP2.z);
  m *= vec3(1.0 + 0.06 * uP2.x, 1.0, 1.0 - 0.07 * uP2.x);
  vec3 s = pow(max(m, 0.0), vec3(1.0 / 2.2));
  s = mix(s, s * s * (3.0 - 2.0 * s), uP1.z);
  o = vec4(clamp(s, 0.0, 1.0), 1.0);
}`;
  // FXAA + grain + tramage + fondu + titre
  PS.fxaa = H + `
in vec2 vUV; out vec4 o;
uniform sampler2D uTex, uTitle; uniform vec2 uRcp; uniform vec4 uQ; // grain, fondu, titre alpha, image
float hh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 uv = vUV; vec2 rcp = uRcp;
  vec3 rgbNW = texture(uTex, uv + vec2(-1, -1) * rcp).rgb, rgbNE = texture(uTex, uv + vec2(1, -1) * rcp).rgb;
  vec3 rgbSW = texture(uTex, uv + vec2(-1, 1) * rcp).rgb, rgbSE = texture(uTex, uv + vec2(1, 1) * rcp).rgb, rgbM = texture(uTex, uv).rgb;
  const vec3 luma = vec3(0.299, 0.587, 0.114);
  float lNW = dot(rgbNW, luma), lNE = dot(rgbNE, luma), lSW = dot(rgbSW, luma), lSE = dot(rgbSE, luma), lM = dot(rgbM, luma);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * (0.25 / 8.0), 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = min(vec2(8.0), max(vec2(-8.0), dir * rcpDirMin)) * rcp;
  vec3 rgbA = 0.5 * (texture(uTex, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(uTex, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture(uTex, uv + dir * -0.5).rgb + texture(uTex, uv + dir * 0.5).rgb);
  float lB = dot(rgbB, luma);
  vec3 c = (lB < lMin || lB > lMax) ? rgbA : rgbB;
  // titre (blanc chaud, additif) puis grain + tramage triangulaire
  float sx = 0.34; vec2 tuv = vec2((uv.x - 0.5) / sx + 0.5, (uv.y - 0.12) / (sx * 0.2222) + 0.5);
  float ta = (tuv.x < 0.0 || tuv.x > 1.0 || tuv.y < 0.0 || tuv.y > 1.0) ? 0.0 : texture(uTitle, vec2(tuv.x, 1.0 - tuv.y)).r * uQ.z;
  c = mix(c, vec3(1.0, 0.93, 0.80), ta);
  vec2 fc = gl_FragCoord.xy + uQ.w * vec2(37.0, 17.0);
  float g1 = hh(fc) + hh(fc + 71.7) - 1.0;
  float l2 = dot(c, luma);
  c += g1 * uQ.x * (0.35 + 0.65 * (1.0 - l2) * l2 * 4.0 * 0.5 + 0.3);
  c += (hh(fc * 1.7 + 3.0) + hh(fc * 0.9 + 11.0) - 1.0) / 255.0;
  c *= uQ.y;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

  // ── titre en traits (aucune police) ──────────────────────────────────────────
  function titleCanvas(text) {
    const GL = { // glyphes : traits dans [0,w]×[0,1], y vers le bas
      C: { w: 0.92, s: [arc(0.5, 0.5, 0.48, 0.5, 45, 315)] },
      O: { w: 1.0, s: [arc(0.5, 0.5, 0.5, 0.5, 0, 360)] },
      N: { w: 0.86, s: [[[0, 1], [0, 0], [0.86, 1], [0.86, 0]]] },
      T: { w: 0.9, s: [[[0, 0], [0.9, 0]], [[0.45, 0], [0.45, 1]]] },
      R: { w: 0.86, s: [[[0, 1], [0, 0], [0.5, 0]].concat(arc(0.5, 0.275, 0.33, 0.275, 90, -90), [[0, 0.55]]), [[0.38, 0.55], [0.86, 1]]] },
      E: { w: 0.8, s: [[[0.8, 0], [0, 0], [0, 1], [0.8, 1]], [[0, 0.5], [0.62, 0.5]]] },
      '-': { w: 0.55, s: [[[0.05, 0.52], [0.5, 0.52]]] },
      J: { w: 0.7, s: [[[0.7, 0], [0.7, 0.7]].concat(arc(0.4, 0.7, 0.3, 0.3, 0, -160).slice(1))] },
      U: { w: 0.9, s: [[[0, 0], [0, 0.65]].concat(arc(0.45, 0.65, 0.45, 0.35, 180, 360).slice(1), [[0.9, 0]])] },
    };
    function arc(cx, cy, rx, ry, a0, a1) { const n = 40, out = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; out.push([cx + rx * Math.cos(a), cy - ry * Math.sin(a)]); } return out; }
    const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
    g.clearRect(0, 0, 2048, 256);
    const H = 110, gap = 40; let wsum = 0; for (const ch of text) wsum += GL[ch].w * H + gap; wsum -= gap;
    let x = (2048 - wsum) / 2; const y0 = (256 - H) / 2;
    g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const ch of text) {
      const gl = GL[ch];
      for (const st of gl.s) { g.beginPath(); st.forEach((p, i) => { const X = x + p[0] * H, Y = y0 + p[1] * H; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.stroke(); }
      x += gl.w * H + gap;
    }
    return c;
  }

  F.Post = class Post {
    constructor(R) {
      this.R = R; const glh = R.glh, gl = R.gl; this.glh = glh; this.gl = gl;
      this.pDown = glh.program('p_down', S.fsqVS, PS.down); this.pUp = glh.program('p_up', S.fsqVS, PS.up);
      this.pBright = glh.program('p_bright', S.fsqVS, PS.bright); this.pStreak = glh.program('p_streak', S.fsqVS, PS.streak);
      this.pGhost = glh.program('p_ghost', S.fsqVS, PS.ghost); this.pComp = glh.program('p_comp', S.fsqVS, PS.comp); this.pFxaa = glh.program('p_fxaa', S.fsqVS, PS.fxaa);
      this.size = [0, 0];
      this.titleTex = glh.tex2D(2048, 256, gl.R8, gl.RED, gl.UNSIGNED_BYTE, null, { filter: gl.LINEAR });
      const tc = titleCanvas('CONTRE-JOUR');
      gl.bindTexture(gl.TEXTURE_2D, this.titleTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      const ctx = tc.getContext('2d').getImageData(0, 0, 2048, 256).data; const r8 = new Uint8Array(2048 * 256); for (let i = 0; i < r8.length; i++) r8[i] = ctx[i * 4 + 3];
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 2048, 256, 0, gl.RED, gl.UNSIGNED_BYTE, r8);
      R.onResize = () => this.alloc();
      this.alloc();
    }
    free(t) { const gl = this.gl; if (!t) return; gl.deleteFramebuffer(t.fbo); t.tex.forEach(x => gl.deleteTexture(x)); }
    alloc() {
      const R = this.R, gl = this.gl, glh = this.glh; const w = R.w, h = R.h;
      if (this.size[0] === w && this.size[1] === h) return;
      if (this.bl) { this.bl.forEach(t => this.free(t)); this.free(this.bp); this.free(this.sA); this.free(this.sB); this.free(this.gh); this.free(this.ldr); }
      const hf = { colors: [{ internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }] };
      this.bl = []; let sw = w, sh = h;
      for (let i = 0; i < 6; i++) { sw = Math.max(2, (sw + 1) >> 1); sh = Math.max(2, (sh + 1) >> 1); this.bl.push(glh.target(sw, sh, hf)); }
      const qw = Math.max(2, (w + 3) >> 2), qh = Math.max(2, (h + 3) >> 2);
      this.bp = glh.target(qw, qh, hf); this.sA = glh.target(qw, qh, hf); this.sB = glh.target(qw, qh, hf); this.gh = glh.target(qw, qh, hf);
      this.ldr = glh.target(w, h, { colors: [{ internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }] });
      this.size = [w, h];
    }
    pass(prog, target) { const glh = this.glh; glh.setTargets(target); glh.use(prog); return prog.u; }
    tex(unit, t, loc) { this.glh.bindTex(unit, t); this.gl.uniform1i(loc, unit); }
    run(cam, scene, pp) {
      const R = this.R, gl = this.gl, glh = this.glh; this.alloc();
      const w = R.w, h = R.h;
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(false);
      // 1. pyramide de bloom
      let src = R.hdr.tex[0], sw = w, sh = h;
      for (let i = 0; i < this.bl.length; i++) {
        const u = this.pass(this.pDown, this.bl[i]); this.tex(0, src, u.uTex);
        gl.uniform2f(u.uTexel, 1 / sw, 1 / sh); gl.uniform1f(u.uKaris, i === 0 ? 1 : 0); glh.fsq();
        src = this.bl[i].tex[0]; sw = this.bl[i].w; sh = this.bl[i].h;
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = this.bl.length - 2; i >= 0; i--) {
        const u = this.pass(this.pUp, this.bl[i]); const s = this.bl[i + 1]; this.tex(0, s.tex[0], u.uTex);
        gl.uniform2f(u.uTexel, 1 / s.w, 1 / s.h); gl.uniform1f(u.uGain, 0.9); glh.fsq();
      }
      gl.disable(gl.BLEND);
      // 2. seuil + traînée + fantômes (soleil, phares, feux)
      if (pp.streak > 0 || pp.flare > 0) {
        let u = this.pass(this.pBright, this.bp); this.tex(0, this.bl[0].tex[0], u.uTex); gl.uniform2f(u.uTexel, 1 / this.bl[0].w, 1 / this.bl[0].h); gl.uniform1f(u.uExp, pp.exposure); gl.uniform1f(u.uThr, pp.thr); glh.fsq();
        if (pp.streak > 0) {
          let a = this.bp, b = this.sA; const qw = this.bp.w;
          for (let k = 0; k < 6; k++) {
            u = this.pass(this.pStreak, b); this.tex(0, a.tex[0], u.uTex); gl.uniform2f(u.uStep, Math.pow(2, k) * 1.5 / qw, 0); glh.fsq();
            a = b; b = (b === this.sA) ? this.sB : this.sA;
          }
          this.streakTex = a.tex[0];
        }
        if (pp.flare > 0) { u = this.pass(this.pGhost, this.gh); this.tex(0, this.bp.tex[0], u.uTex); glh.fsq(); }
      }
      // 3. composition → LDR
      let u = this.pass(this.pComp, this.ldr);
      this.tex(0, R.hdr.tex[0], u.uHDR); this.tex(1, this.bl[0].tex[0], u.uBloom); this.tex(2, pp.streak > 0 ? this.streakTex : this.bp.tex[0], u.uStreak); this.tex(3, this.gh.tex[0], u.uGhost);
      gl.uniform4f(u.uP0, pp.exposure, pp.bloom, pp.streak > 0 ? pp.streak : 0, pp.flare > 0 ? pp.flare : 0);
      gl.uniform4f(u.uP1, pp.vignette, pp.sat, pp.contrast, pp.ca);
      gl.uniform4f(u.uP2, pp.temp, pp.shadowTint, pp.highTint, 0);
      glh.fsq();
      // 4. FXAA + grain + fondu + titre → écran
      u = this.pass(this.pFxaa, null); gl.viewport(0, 0, w, h);
      this.tex(0, this.ldr.tex[0], u.uTex); this.tex(1, this.titleTex, u.uTitle);
      gl.uniform2f(u.uRcp, 1 / w, 1 / h); gl.uniform4f(u.uQ, pp.grain, pp.fade, pp.title, pp.frame || 0);
      glh.fsq();
      gl.depthMask(true);
    }
  };

  F.Renderer.prototype.post = function (cam, scene) {
    if (!this.postfx) this.postfx = new F.Post(this);
    const pp = Object.assign({ exposure: this.exposure || 1, bloom: 0.05, streak: 0.0, flare: 0.0, thr: 5.0, vignette: 0.28, sat: 1.0, contrast: 0.25, ca: 0.004, temp: 0.0, shadowTint: 0.6, highTint: 0.6, grain: 0.012, fade: 1.0, title: 0.0, frame: 0 }, this.pp || {});
    pp.exposure = this.exposure || 1;
    this.postfx.run(cam, scene, pp);
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
