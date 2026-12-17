// ───────────────────────────────────────────────────────────────────────────
//  particles.js — poussière, fumée, étincelles, éclats : toutes évaluées analytiquement dans le vertex shader à partir
//  d'un tampon statique d'émissions (tiré de la simulation), donc déterministes et reproductibles à tout instant.
//  Horloge : temps de simulation τ, de sorte que les particules ralentissent avec le ralenti du film.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, S = F.GLSL, W = F.World, Q = F.Q;
  const PSTRIDE = 16;

  const VS = S.head + S.common + `
layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; layout(location=2) in vec4 a2; layout(location=3) in vec4 a3;
uniform float uTau;
out vec2 vUV; out vec4 vP; out vec3 vC; out vec2 vRD; out vec3 vVel;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float age = uTau - a2.x; float life = a2.y; float a01 = age / life; float type = a2.z; float sd = a2.w;
  if (age < 0.0 || a01 > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUV = vec2(0.0); vP = vec4(0.0); vC = vec3(0.0); vRD = vec2(0.0); vVel = vec3(0.0); return; }
  float k = max(a1.w, 1e-3);
  vec3 pos = a0.xyz + a1.xyz * ((1.0 - exp(-k * age)) / k);
  pos.y += 0.5 * a3.y * age * age;
  float R = a0.w + a3.x * age;
  if (type < 1.5) R = min(R, type < 0.5 ? 2.3 : 1.6);
  if (type < 1.5) pos += R * 0.22 * vec3(sin(sd * 12.9 + age * 1.3), 0.4 * cos(sd * 7.1 + age * 1.1), sin(sd * 3.7 + age * 0.9 + 1.0));
  vec3 right = vec3(uView[0][0], uView[1][0], uView[2][0]), up = vec3(uView[0][1], uView[1][1], uView[2][1]);
  vec3 vel = a1.xyz * exp(-k * age) + vec3(0.0, a3.y * age, 0.0);
  vec3 off;
  if (type > 1.5 && type < 2.5) { // étincelle : traînée le long de la vitesse à l'écran
    vec2 vs = vec2(dot(vel, right), dot(vel, up)); float sl = length(vs); vec2 dir = sl > 1e-3 ? vs / sl : vec2(1.0, 0.0);
    float len = R * (1.0 + min(sl * 0.05, 8.0));
    off = right * (dir.x * q.x * len - dir.y * q.y * R) + up * (dir.y * q.x * len + dir.x * q.y * R);
  } else if (type > 2.5) { // éclat : plaquette qui tourne
    float an = sd * 40.0 + age * a3.w; float c = cos(an), s = sin(an);
    off = (right * (c * q.x - s * q.y) + up * (s * q.x + c * q.y)) * R;
  } else off = (right * q.x + up * q.y) * R;
  vec3 wp = pos + off;
  gl_Position = uViewProj * vec4(wp, 1.0);
  vUV = q; vP = vec4(a01, sd, type, a3.z); vC = pos; vRD = vec2(R, 0.0); vVel = vel;
}`;

  const FS = S.head + S.common + `
in vec2 vUV; in vec4 vP; in vec3 vC; in vec2 vRD; in vec3 vVel; out vec4 o;
uniform sampler2D uDepth;
void main() {
  float a01 = vP.x, sd = vP.y, type = vP.z, opac = vP.w;
  float r2 = dot(vUV, vUV);
  vec3 toC = vC - uCam.xyz; float dC = length(toC); vec3 rd = toC / dC;
  float R = vRD.x;
  // profondeur de la scène (reversed-Z infini : d = near / z)
  float zs = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float dScene = zs <= 0.0 ? 1e9 : uMisc.w / zs;
  // distance de vue le long de l'axe z de la caméra
  float zc = -(uView * vec4(vC, 1.0)).z;
  float vis = 1.0;
  if (type < 1.5) {
    if (r2 > 1.0) discard;
    float h = sqrt(1.0 - r2);
    vec2 np = vUV * 1.6 + vec2(sd * 31.7, sd * 17.3) + vec2(a01 * 0.7, -a01 * 0.4);
    float n = vnoise(np) * 0.45 + vnoise(np * 2.3 + 5.0) * 0.30 + vnoise(np * 5.1 + 2.0) * 0.17 + vnoise(np * 11.0 + 7.0) * 0.08;
    float edge = 1.0 - sqrt(r2);
    float dens = smoothstep(0.0, 0.75, edge + (n - 0.5) * 0.95);
    dens = pow(dens, 1.15) * (0.6 + 0.8 * n);
    float soft = smoothstep(0.0, R * 0.7, dScene - (zc - R * h * 0.8));
    float fade = smoothstep(0.0, 0.06, a01) * (1.0 - smoothstep(0.45, 1.0, a01));
    float nearF = smoothstep(1.0, 4.5, zc - 0.6 * R);
    float alpha = dens * opac * fade * soft * nearF;
    if (alpha < 0.002) discard;
    // éclairage : lumière directe enveloppante + diffusion vers l'avant (contre-jour = bord doré), ambiance
    vec3 viewSun = mat3(uView) * uSun.xyz;
    vec3 nrm = normalize(vec3(vUV * (0.6 + 0.4 * n), h));
    float wrap = clamp(dot(nrm, viewSun) * 0.5 + 0.5, 0.0, 1.0);
    float cs = max(dot(rd, uSun.xyz), 0.0);
    float phase = 0.30 + 2.6 * pow(cs, 5.0) + 14.0 * pow(cs, 60.0);
    float sv = horizonVis(vC, 0.0045) * uSunCol.w * shadowVis(vC, vec3(0.0, 1.0, 0.0));
    vec3 alb = type < 0.5 ? vec3(0.34, 0.27, 0.19) * (0.8 + 0.4 * n) : vec3(0.78, 0.78, 0.8);
    vec3 col = alb * (uSunCol.rgb * sv * (0.25 + 0.75 * wrap * wrap) * phase * 1.2 + ambientCube(vec3(0.0, 1.0, 0.0)) * 0.9 + ambientCube(-rd) * 0.3);
    col += alb * plLight(vC, vec3(0.0, 1.0, 0.0)) * 0.9;
    col = applyFog(col, vC);
    o = vec4(col * alpha, alpha);
  } else if (type < 2.5) { // étincelle : cœur blanc-orangé, additif
    float x = abs(vUV.x), y = vUV.y; float g = exp(-3.0 * y * y) * smoothstep(1.0, 0.2, x);
    float fade = 1.0 - smoothstep(0.35, 1.0, a01);
    float soft = smoothstep(0.0, 0.3, dScene - zc);
    float lum = g * fade * soft * opac;
    if (lum < 0.003) discard;
    vec3 hot = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.9, 0.6), smoothstep(0.5, 1.0, g * (1.0 - a01)));
    o = vec4(hot * lum * 30.0, 0.0);
  } else { // éclat de verre / débris
    float shp = abs(vUV.x) * (0.7 + 0.6 * fract(sd * 13.0)) + abs(vUV.y + 0.2 * vUV.x) * (1.3 - 0.6 * fract(sd * 5.0));
    if (shp > 1.0) discard;
    float soft = smoothstep(0.0, 0.2, dScene - zc);
    float fade = 1.0 - smoothstep(0.7, 1.0, a01);
    float glint = pow(0.5 + 0.5 * sin(vP.y * 90.0 + a01 * 40.0), 12.0);
    float isGlass = step(0.5, fract(sd * 7.0));
    vec3 col = mix(vec3(0.05, 0.045, 0.04), uSunCol.rgb * 6.0 * glint + ambientCube(vec3(0.0, 1.0, 0.0)) * 0.4, isGlass);
    col = applyFog(col, vC);
    float alpha = fade * soft * opac;
    o = vec4(col * alpha, alpha);
  }
}`;

  F.Particles = class Particles {
    constructor(R) {
      this.R = R; const glh = R.glh, gl = R.gl; this.glh = glh; this.gl = gl;
      this.prog = glh.program('particles', VS, FS);
      this.build();
      this.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.N * PSTRIDE * 4, gl.DYNAMIC_DRAW);
      this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
      for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, PSTRIDE * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
      gl.bindVertexArray(null);
      this.tmp = new Float32Array(this.N * PSTRIDE);
      this.dtex = null; this.dfbo = null; this.size = [0, 0];
      R.onResize2 = null;
      console.log('particules :', this.N, 'émissions');
    }

    // ── tirage déterministe des émissions ───────────────────────────────────────────
    build() {
      const P = F.Play.data, rnd = F.rng(7777), list = [];
      const hf = (x, z) => W.height(x, z);
      const emit = (t0, life, type, p, v, size, grow, drag, buoy, opac, extra = 0) => list.push([p[0], p[1], p[2], size, v[0], v[1], v[2], drag, t0, life, type, rnd(), grow, buoy, opac, extra]);
      const car = (t) => F.Play.car(Math.max(0, Math.min(t, P.N * P.dt - 0.01)));
      const loc = (pose, l) => { const w = Q.rot(pose.q, l); return [pose.p[0] + w[0], pose.p[1] + w[1], pose.p[2] + w[2]]; };
      const rv = (s) => [(rnd() - 0.5) * 2 * s, (rnd() - 0.5) * 2 * s, (rnd() - 0.5) * 2 * s];
      const tEnd = (P.N - 1) * P.dt;
      // (a) fumée de pneus : freinage bloqué, avant l'impact — les roues ont leur position réelle sur la route
      for (let t = -0.14; t < 0.60; t += 1 / 90) {
        let pose;
        if (t < 0) { const a = F.Film.approachPose(t, P.params.v0, -1.6); pose = { p: a.p, q: a.q }; } else pose = car(t);
        for (const wl of [[1.25, 0, -0.735], [1.25, 0, 0.735], [-1.25, 0, -0.735], [-1.25, 0, 0.735]]) {
          const p = loc(pose, wl); p[1] = hf(p[0], p[2]) + 0.1;
          const v = [(rnd() - 0.5) * 0.8 + (pose.v ? pose.v[0] * 0.03 : 0), 0.25 + rnd() * 0.7, (rnd() - 0.5) * 0.8];
          emit(t, 1.2 + rnd() * 1.0, 1, p, v, 0.12 + rnd() * 0.1, 0.35 + rnd() * 0.3, 1.4, 0.3, 0.22 + 0.12 * rnd());
        }
      }
      // (b) étincelles : la caisse racle la glissière
      const ev = P.events;
      const tRail = (ev.find(e => e.kind === 'rail') || { t: 0.58 }).t, tBreak = P.railBreakT || 0.63;
      const rq = {};
      for (let t = tRail - 0.01; t < tBreak + 0.45; t += 1 / 240) {
        const pose = car(t); F.Sim.railQuery(pose.p[0], pose.p[2], rq);
        if (rq.pen < -1.4) continue;
        const rate = t < tBreak ? 1.0 : 0.35;
        for (let k = 0; k < 2; k++) {
          if (rnd() > rate) continue;
          const p = [rq.fx - rq.nx * 0.15, pose.p[1] + 0.25 + rnd() * 0.5, rq.fz - rq.nz * 0.15];
          const sp = 3 + rnd() * 9, ang = (rnd() - 0.5) * 1.6;
          const dir = [-pose.v[0], 0, -pose.v[2]]; const dl = Math.hypot(dir[0], dir[2]) || 1;
          const v = [dir[0] / dl * sp * 0.6 + rq.nx * (0.5 + rnd() * 3) + (rnd() - 0.5) * 3, 1.5 + rnd() * 4, dir[2] / dl * sp * 0.6 + rq.nz * (0.5 + rnd() * 3) + (rnd() - 0.5) * 3];
          emit(t, 0.35 + rnd() * 0.9, 2, p, v, 0.012 + rnd() * 0.012, 0, 0.6, -9.8, 0.9 + rnd() * 0.5);
        }
      }
      // (c) rupture : nuage de poussière et de terre arrachée à l'accotement + éclats de glissière
      { const bp = (ev.find(e => e.kind === 'railbreak') || { p: [-15, 480.6, -1.7] }).p; const g = hf(bp[0], bp[2]);
        for (let i = 0; i < 46; i++) {
          const a = rnd() * 6.28, sp = 1 + rnd() * 5;
          emit(tBreak + rnd() * 0.25, 4 + rnd() * 4, 0, [bp[0] + (rnd() - 0.5) * 3, g + 0.2, bp[2] + (rnd() - 0.5) * 3], [Math.cos(a) * sp * 0.8 - 2, 1.2 + rnd() * 3.5, Math.sin(a) * sp * 0.8], 0.45 + rnd() * 0.5, 0.45 + rnd() * 0.4, 1.5, 0.12, 0.30 + 0.15 * rnd());
        }
        for (let i = 0; i < 60; i++) { const sp = 2 + rnd() * 9; emit(tBreak + rnd() * 0.15, 1 + rnd() * 1.6, 3, [bp[0], g + 0.5 + rnd(), bp[2]], [-sp * (0.5 + rnd()) - 4, 2 + rnd() * 6, (rnd() - 0.2) * sp], 0.025 + rnd() * 0.04, 0, 0.2, -9.8, 1, 6 + rnd() * 12); }
      }
      // (d) poussière au contact du sol : tout le long de la trajectoire, proportionnelle à la vitesse
      let tPrev = -1;
      for (let t = tBreak; t < tEnd; t += 1 / 120) {
        const pose = car(t); const g = hf(pose.p[0], pose.p[2]); const clear = pose.p[1] - g;
        const sp = Math.hypot(pose.v[0], pose.v[1], pose.v[2]);
        if (clear > 1.5 || sp < 1.0) continue;
        // pas de poussière en vol : on devine le contact par la proximité du sol (le centre de la caisse < 1,5 m)
        const k = Math.min(1, sp / 18) * Math.min(1, (1.5 - clear) / 0.9);
        const nEm = Math.floor(k * 1.5 + rnd());
        for (let i = 0; i < nEm; i++) {
          const pp = [pose.p[0] + (rnd() - 0.5) * 2.4, g + 0.1, pose.p[2] + (rnd() - 0.5) * 2.4];
          const vv = [pose.v[0] * (0.1 + 0.2 * rnd()) + (rnd() - 0.5) * 3, 0.6 + rnd() * (1.5 + sp * 0.12), pose.v[2] * (0.1 + 0.2 * rnd()) + (rnd() - 0.5) * 3];
          emit(t, (2.5 + rnd() * 3.5) * (t > 5 ? 0.5 : 1), 0, pp, vv, 0.35 + rnd() * 0.5 + sp * 0.012, 0.30 + rnd() * 0.3, 1.0, 0.10, 0.15 + 0.22 * k);
        }
      }
      // (e) réception : gros panache circulaire
      const tl = (ev.find(e => e.kind === 'wheelhit' && e.t > 2.8) || { t: 2.935, p: [-56, 465, -12] });
      { const pose = car(2.93); const g = hf(pose.p[0], pose.p[2]);
        for (let i = 0; i < 90; i++) {
          const a = rnd() * 6.28, sp = 3 + rnd() * 11;
          emit(2.93 + rnd() * 0.12, 5 + rnd() * 5, 0, [pose.p[0] + Math.cos(a) * 1.0, g + 0.2, pose.p[2] + Math.sin(a) * 1.0], [Math.cos(a) * sp + pose.v[0] * 0.15, 0.8 + rnd() * 4.5, Math.sin(a) * sp + pose.v[2] * 0.15], 0.7 + rnd() * 1.0, 0.45 + rnd() * 0.5, 1.4, 0.15, 0.35 + 0.2 * rnd());
        }
        for (let i = 0; i < 90; i++) { const a = rnd() * 6.28, sp = 2 + rnd() * 12; emit(2.93 + rnd() * 0.1, 1 + rnd() * 2, 3, [pose.p[0], g + 0.3, pose.p[2]], [Math.cos(a) * sp, 2 + rnd() * 8, Math.sin(a) * sp], 0.03 + rnd() * 0.05, 0, 0.15, -9.8, 1, 5 + rnd() * 14); }
      }
      // (f) verre : pare-brise 3,0 ; côtés 3,4 ; lunette 3,9
      for (const [t0, l, n] of [[3.0, [0.7, 1.05, 0], 70], [3.4, [-0.1, 1.0, 0.7], 45], [3.4, [-0.1, 1.0, -0.7], 45], [3.9, [-1.2, 1.05, 0], 50]]) {
        const pose = car(t0);
        for (let i = 0; i < n; i++) { const sp = 1.5 + rnd() * 5; const a = Q.rot(pose.q, [(rnd() - 0.5), 0.6 + rnd(), (rnd() - 0.5) * 2]); emit(t0 + rnd() * 0.1, 1.5 + rnd() * 2.5, 3, loc(pose, l), [a[0] * sp + pose.v[0] * 0.5, a[1] * sp + pose.v[1] * 0.5, a[2] * sp + pose.v[2] * 0.5], 0.02 + rnd() * 0.03, 0, 0.3, -9.8, 1, 8 + rnd() * 20); }
      }
      // (g) fumée / vapeur du capot après l'arrêt
      for (let t = 3.4; t < 16; t += 1 / 7) {
        const pose = car(Math.min(t, tEnd)); const pp = loc(pose, [1.4, 0.55, 0.1 * (rnd() - 0.5)]);
        emit(t, 5 + rnd() * 3, 1, pp, [(rnd() - 0.5) * 0.3 - 0.25, 0.55 + rnd() * 0.5, (rnd() - 0.5) * 0.3 + 0.1], 0.12 + rnd() * 0.06, 0.28 + rnd() * 0.2, 0.5, 0.07, 0.07 + 0.06 * rnd());
      }
      this.N = list.length; this.data = new Float32Array(this.N * PSTRIDE);
      for (let i = 0; i < this.N; i++) this.data.set(list[i], i * PSTRIDE);
    }

    ensureDepth() {
      const R = this.R, gl = this.gl, w = R.w, h = R.h;
      if (this.size[0] === w && this.size[1] === h && this.dfbo) return;
      if (this.dtex) { gl.deleteTexture(this.dtex); gl.deleteFramebuffer(this.dfbo); }
      this.dtex = this.glh.tex2D(w, h, gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, null, { filter: gl.NEAREST });
      this.dfbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.dfbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.dtex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.size = [w, h];
    }

    draw(cam, tau) {
      const R = this.R, gl = this.gl, glh = this.glh; this.ensureDepth();
      // copie de la profondeur de la scène
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.hdr.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.dfbo);
      gl.blitFramebuffer(0, 0, R.w, R.h, 0, 0, R.w, R.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      glh.setTargets(R.hdr);
      // particules vivantes, triées d'arrière en avant
      const d = this.data, N = this.N, cp = cam.pos, idx = [];
      for (let i = 0; i < N; i++) { const o = i * PSTRIDE; const age = tau - d[o + 8]; if (age < 0 || age > d[o + 9]) continue; idx.push(i); }
      if (!idx.length) return;
      const dist = new Float32Array(N);
      for (const i of idx) { const o = i * PSTRIDE; const age = tau - d[o + 8], k = Math.max(d[o + 7], 1e-3), f = (1 - Math.exp(-k * age)) / k;
        const x = d[o] + d[o + 4] * f - cp[0], y = d[o + 1] + d[o + 5] * f + 0.5 * d[o + 13] * age * age - cp[1], z = d[o + 2] + d[o + 6] * f - cp[2]; dist[i] = x * x + y * y + z * z; }
      idx.sort((a, b) => dist[b] - dist[a]);
      const out = this.tmp; let j = 0;
      for (const i of idx) { out.set(d.subarray(i * PSTRIDE, i * PSTRIDE + PSTRIDE), j * PSTRIDE); j++; }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, j * PSTRIDE));
      R.bindCommon(this.prog); const u = this.prog.u;
      glh.bindTex(6, this.dtex); gl.uniform1i(u.uDepth, 6); gl.uniform1f(u.uTau, tau);
      gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, j);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      this.alive = j;
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
