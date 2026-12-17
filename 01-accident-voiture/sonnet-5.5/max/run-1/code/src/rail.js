// ───────────────────────────────────────────────────────────────────────────
//  rail.js — glissière de sécurité (poutre en W, poteaux, entretoises, catadioptres), déformée par la simulation.
//  Le déplacement plastique cuit (out/sim.json → rail) est lu dans une petite texture ; le vertex shader plie la poutre
//  vers l'extérieur, couche les poteaux arrachés et la poutre est coupée là où la voiture est passée.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, W = F.World, S = F.GLSL;
  const RB = W.R_BEND, RAIL_OFF = RB + W.HALF_W + W.SHOULDER - 0.10 - RB; // 4.30 m de l'axe de la chaussée
  const NPEN = 160;

  // abscisse de la simulation pour un point (x,z) : u = −x en ligne droite, R·φ dans l'arc
  function simU(x, z) { if (x > 0) return -x; return (RB + RAIL_OFF) * Math.atan2(-x, z + RB); }

  const VS = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec3 aBase; layout(location=3) in vec4 aU; // u, part, out.x, out.z
uniform sampler2D uPen; uniform mat4 uLightVP; uniform vec4 uGap;
out vec3 vW; out vec3 vN; out vec4 vU; out vec3 vL;
float penAt(float u) {
  float f = (u + 40.0) * 2.0 - 0.5; float fl = floor(f); float a = f - fl; int i0 = int(fl);
  float p0 = texelFetch(uPen, ivec2(clamp(i0, 0, ${NPEN - 1}), 0), 0).r, p1 = texelFetch(uPen, ivec2(clamp(i0 + 1, 0, ${NPEN - 1}), 0), 0).r;
  return mix(p0, p1, a);
}
void main() {
  float u = aU.x, part = aU.y; vec2 ou = aU.zw; vec3 out3 = vec3(ou.x, 0.0, ou.y); vec3 tan3 = vec3(-ou.y, 0.0, ou.x);
  vec3 p = aPos, n = aN;
  float pen = penAt(u);
  if (part < 0.5) {            // poutre : déplacée vers l'extérieur, qui pend un peu
    float k = smoothstep(0.0, 0.25, pen);
    // le bout de la langue arrachée se recourbe vers le haut et vers l'extérieur
    float tip = smoothstep(2.0, 2.6, pen);
    p += out3 * pen * 1.0 + vec3(0.0, -0.20 * k * min(pen, 1.5) + 0.10 * tip, 0.0) + out3 * 0.25 * tip;
  } else {                     // poteaux, entretoises, catadioptres : couchés autour de leur pied
    float th = clamp(atan(pen, 0.95), 0.0, 1.35);
    th *= smoothstep(0.02, 0.2, pen);
    vec3 r = aPos - aBase; float h = r.y, o = dot(r, out3), t = dot(r, tan3);
    float c = cos(th), s = sin(th);
    p = aBase + tan3 * t + out3 * (o * c + h * s) + vec3(0.0, h * c - o * s, 0.0) + out3 * pen * 0.55;
    float on = dot(aN, out3), hn = aN.y, tn = dot(aN, tan3);
    n = tan3 * tn + out3 * (on * c + hn * s) + vec3(0.0, hn * c - on * s, 0.0);
  }
  vW = p; vN = n; vU = aU; vL = vec3(u, p.y - aBase.y, pen);
  #ifdef SHADOW
  gl_Position = uLightVP * vec4(p, 1.0);
  #else
  gl_Position = uViewProj * vec4(p, 1.0);
  #endif
}`;
  const FS = `
in vec3 vW; in vec3 vN; in vec4 vU; in vec3 vL; out vec4 o;
uniform vec4 uGap;
void main() {
  float u = vU.x, part = vU.y;
  if (part < 0.5 && uGap.x > 0.5) { // coupure franche de la poutre, bords irréguliers
    float j = vnoise(vec2(u * 7.0, vW.y * 11.0)) * 0.12;
    if (u > uGap.y + j && u < uGap.z - j * 0.6) discard;
  }
  vec3 toCam = uCam.xyz - vW; float dist = length(toCam); vec3 V = toCam / dist;
  vec3 N = normalize(vN); if (dot(N, V) < 0.0 && part < 0.5) N = -N;
  float h = vL.y;
  float dirt = fbm(vW.xz * 1.7 + vW.y * 3.0);
  vec3 alb; float metal, rough; float ao = mix(0.45, 1.0, smoothstep(0.0, 0.5, h));
  if (part < 0.5) { // acier galvanisé, un peu terni, traces de rouille en bas et peinture rouge arrachée sur la zone d'impact
    float zone = smoothstep(14.5, 16.0, u) * (1.0 - smoothstep(23.0, 24.0, u));
    alb = vec3(0.60, 0.62, 0.64) * (0.62 + 0.45 * dirt); metal = 0.88; rough = 0.34 + 0.3 * dirt;
    float rust = smoothstep(0.55, 0.9, vnoise(vec2(u * 1.3, h * 6.0) + 4.0)) * smoothstep(0.55, 0.25, h);
    alb = mix(alb, vec3(0.30, 0.15, 0.07), rust * 0.55);
    float scr = zone * smoothstep(0.55, 0.78, vnoise(vec2(u * 6.0, vW.y * 28.0))) * step(0.1, vL.z);
    alb = mix(alb, vec3(0.30, 0.025, 0.02), scr * 0.85); rough = mix(rough, 0.45, scr);
    float scratch = zone * smoothstep(0.82, 0.95, vnoise(vec2(u * 30.0, vW.y * 90.0))) * 0.5;
    alb = mix(alb, vec3(0.9), scratch);
  } else if (part < 1.5) { alb = vec3(0.34, 0.35, 0.36) * (0.6 + 0.5 * dirt); metal = 0.7; rough = 0.55 + 0.2 * dirt; alb = mix(alb, vec3(0.25, 0.13, 0.07), smoothstep(0.5, 0.9, dirt) * 0.5); }
  else if (part < 2.5) { alb = vec3(0.08, 0.075, 0.07); metal = 0.0; rough = 0.8; }
  else { alb = vec3(0.85, 0.42, 0.04); metal = 0.0; rough = 0.25; }
  float sv = horizonVis(vW, 0.0045) * uSunCol.w * shadowVis(vW, N);
  vec3 R = reflect(-V, N);
  vec3 env = mix(ambientCube(vec3(0.0, -1.0, 0.0)) * 0.9, skyRad(vec3(R.x, max(R.y, 0.0), R.z), 0.5 + rough * 4.5), smoothstep(-0.12, 0.08, R.y));
  vec3 col = shade(alb, metal, rough, N, V, sv, ao, env);
  if (part > 2.5) col += alb * 0.6 * pow(max(dot(N, uSun.xyz), 0.0), 2.0) * uSunCol.rgb * sv; // catadioptre : renvoie la lumière
  col = applyFog(col, vW);
  o = vec4(col, 1.0);
}`;
  const DFS = S.head + `out vec4 o; void main() { o = vec4(0.0); }`;

  // ── géométrie ────────────────────────────────────────────────────────────────
  function build() {
    const SB = W.nearestRoad(1.35, 0, 5).s;
    const sA = SB - 130, sB = SB + 40;
    const ds = 0.25, n = Math.round((sB - sA) / ds) + 1;
    const path = [];
    for (let i = 0; i < n; i++) {
      const s = sA + i * ds, c = W.roadAt(s);
      const lx = c.tz, lz = -c.tx; // gauche du sens de marche = extérieur du virage
      const x = c.x + lx * RAIL_OFF, z = c.z + lz * RAIL_OFF;
      path.push({ x, z, ox: lx, oz: lz, y: W.height(x, z), u: simU(x, z), s });
    }
    // lissage de la hauteur au sol (la glissière suit le terrain sans suivre le bruit)
    for (let k = 0; k < 6; k++) for (let i = 1; i < n - 1; i++) path[i].ys = (path[i - 1].y + 2 * path[i].y + path[i + 1].y) / 4; // eslint-disable-line
    for (const p of path) p.y = p.ys !== undefined ? p.ys : p.y;
    const V = [], I = [];
    const push = (px, py, pz, nx, ny, nz, bx, by, bz, u, part, ox, oz) => { V.push(px, py, pz, nx, ny, nz, bx, by, bz, u, part, ox, oz); return V.length / 13 - 1; };
    // poutre en W : profil dans le plan (vers la chaussée, hauteur)
    const J = 20, y0 = 0.45, hB = 0.31;
    const prof = []; for (let j = 0; j <= J; j++) { const t = j / J; prof.push([-(0.043 * (1 - Math.cos(4 * Math.PI * t))), y0 + hB * t]); }
    const rows = [];
    for (let i = 0; i < n; i++) {
      const p = path[i]; const row = [];
      for (let j = 0; j <= J; j++) {
        const d = prof[j][0]; // < 0 : vers la route
        const dn = (j === 0 ? prof[1][0] - prof[0][0] : j === J ? prof[J][0] - prof[J - 1][0] : (prof[j + 1][0] - prof[j - 1][0]) / 2);
        const dy = (j === 0 ? prof[1][1] - prof[0][1] : j === J ? prof[J][1] - prof[J - 1][1] : (prof[j + 1][1] - prof[j - 1][1]) / 2);
        // normale du profil, dans le plan (extérieur, haut) : tangente (dn, dy) tournée de +90° → (−dy, dn) ; vers la route pour un profil montant
        let nxo = -dy, ny = dn; const nl = Math.hypot(nxo, ny); nxo /= nl; ny /= nl;
        row.push(push(p.x + p.ox * d, p.y + prof[j][1], p.z + p.oz * d, p.ox * nxo, ny, p.oz * nxo, p.x, p.y, p.z, p.u, 0, p.ox, p.oz));
      }
      rows.push(row);
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < J; j++) { const a = rows[i][j], b = rows[i + 1][j], c = rows[i][j + 1], d = rows[i + 1][j + 1]; I.push(a, b, c, c, b, d); }
    // poteaux (tous les 2 m) : boîtes + entretoise + catadioptre un sur deux
    const box = (cx, cy, cz, hx, hy, hz, p, part, k) => { // boîte alignée sur (tangente, hauteur, extérieur) — hx le long du rail, hz vers l'extérieur
      const tx = -p.oz, tz = p.ox; // tangente
      const axes = [[tx, 0, tz, hx], [0, 1, 0, hy], [p.ox, 0, p.oz, hz]];
      const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
      for (const [ax, sg] of faces) {
        const A = axes[ax], B = axes[(ax + 1) % 3], C = axes[(ax + 2) % 3];
        const nrm = [A[0] * sg, A[1] * sg, A[2] * sg];
        const ids = [];
        for (const [sb, sc] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ids.push(push(cx + A[0] * A[3] * sg + B[0] * B[3] * sb + C[0] * C[3] * sc, cy + A[1] * A[3] * sg + B[1] * B[3] * sb + C[1] * C[3] * sc, cz + A[2] * A[3] * sg + B[2] * B[3] * sb + C[2] * C[3] * sc,
            nrm[0], nrm[1], nrm[2], p.x, p.y, p.z, p.u, part, p.ox, p.oz));
        }
        if (sg > 0) I.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]); else I.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
        // orientation vérifiée plus bas par le tri de la normale
      }
    };
    let pk = 0;
    for (let i = 0; i < n; i += 8) { // 8 × 0.25 m = 2 m
      const p = path[i]; if (p.s > sB - 2) break;
      const bx = p.x + p.ox * 0.17, bz = p.z + p.oz * 0.17;
      box(bx, p.y + 0.30, bz, 0.03, 0.70, 0.052, { ...p, x: p.x, z: p.z }, 1, pk);
      box(p.x + p.ox * 0.08, p.y + 0.60, p.z + p.oz * 0.08, 0.04, 0.15, 0.05, p, 2, pk);
      if (pk % 2 === 0) box(p.x - p.ox * 0.05, p.y + 0.80, p.z - p.oz * 0.05, 0.05, 0.035, 0.012, p, 3, pk);
      pk++;
    }
    // bornes pour l'ombre
    const pts = []; for (let i = 0; i < n; i += 8) { const p = path[i]; pts.push([p.x, p.y, p.z], [p.x, p.y + 1.0, p.z]); }
    return { V: new Float32Array(V), I: new Uint32Array(I), path, pts };
  }

  F.Rail = class Rail {
    constructor(R) {
      this.R = R; const glh = R.glh, gl = R.gl;
      const b = build(); this.geo = b; this.pts = b.pts;
      // les faces des boîtes : on corrige l'orientation d'après la normale
      const V = b.V, I = b.I;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 13, c = I[t + 1] * 13, d = I[t + 2] * 13;
        const e1 = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]], e2 = [V[d] - V[a], V[d + 1] - V[a + 1], V[d + 2] - V[a + 2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        if (V[a + 10] > 0.5 && nx * V[a + 3] + ny * V[a + 4] + nz * V[a + 5] < 0) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
      }
      const vbo = glh.buffer(V), ibo = glh.buffer(I, gl.ELEMENT_ARRAY_BUFFER);
      this.count = I.length;
      this.vao = glh.vao(vbo, [{ loc: 0, size: 3, offset: 0 }, { loc: 1, size: 3, offset: 12 }, { loc: 2, size: 3, offset: 24 }, { loc: 3, size: 4, offset: 36 }], 52, ibo);
      this.prog = glh.program('rail', S.head + S.common + VS, S.head + S.common + FS);
      this.progS = glh.program('railShadow', S.head + S.common + '#define SHADOW\n' + VS, DFS);
      this.pen = new Float32Array(NPEN);
      this.penTex = glh.tex2D(NPEN, 1, gl.R32F, gl.RED, gl.FLOAT, this.pen, { filter: gl.NEAREST });
      this.gap = [0, 0, 0];
      console.log('glissière :', (I.length / 3 / 1000).toFixed(1), 'k triangles');
    }
    // déplacement de la glissière à l'instant de simulation tau
    update(tau) {
      const P = F.Play.data, r = P.rail, gl = this.R.gl;
      this.pen.fill(0);
      const f = tau >= 0 ? F.Play.railAt(Math.min(tau, (r.frames.length - 1) * r.dt - 0.01)) : null;
      let broken = false;
      if (f) for (let b = 0; b < r.n; b++) { const bin = Math.round((r.u0 + 40) / 0.5) + b; if (bin >= 0 && bin < NPEN) this.pen[bin] = f[b]; }
      if (tau >= (P.railBreakT || 0.63) + 0.05) broken = true;
      // la coupure : là où la pénétration retombe brutalement (fin de la « langue »)
      let uCut = 22.75; { const fin = r.frames[r.frames.length - 1]; for (let b = r.n - 2; b > 0; b--) if (fin[b] > 1.5 && fin[b + 1] < 0.3) { uCut = r.u0 + 0.5 * (b + 1); break; } }
      this.gap = [broken ? 1 : 0, uCut - 0.28, uCut + 0.42];
      gl.bindTexture(gl.TEXTURE_2D, this.penTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NPEN, 1, gl.RED, gl.FLOAT, this.pen);
    }
    draw() {
      const R = this.R, gl = R.gl, glh = R.glh, u = this.prog.u;
      R.bindCommon(this.prog);
      glh.bindTex(5, this.penTex); gl.uniform1i(u.uPen, 5); gl.uniform4f(u.uGap, this.gap[0], this.gap[1], this.gap[2], 0);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); R.stats.tris += this.count / 3;
    }
    drawShadow(lightVP) {
      const R = this.R, gl = R.gl, glh = R.glh, u = this.progS.u;
      glh.use(this.progS);
      glh.bindTex(5, this.penTex); gl.uniform1i(u.uPen, 5); gl.uniformMatrix4fv(u.uLightVP, false, lightVP);
      gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
