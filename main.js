'use strict';
// "Dernier virage" — 30 s, rendu WebGL entièrement procédural (aucune ressource externe).
(function () {
  const PI = Math.PI, W = 1920, H = 1080, FPS = 30;

  // ---------- utilitaires ----------
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- vecteurs / matrices (colonnes) ----------
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  function mm(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  const I = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const T = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const SC = (s) => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
  const RY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
  const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
  const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
  function persp(fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2), nf = 1 / (n - f);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]);
  }
  function lookAt(e, c, up) {
    const z = V.norm(V.sub(e, c)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
  }

  // ---------- interpolation de clés (Hermite, temps non uniformes) ----------
  function sampleKeys(K, t) {
    const n = K.length;
    if (t <= K[0][0]) return K[0].slice(1);
    if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0; while (i < n - 2 && t > K[i + 1][0]) i++;
    const k0 = K[i], k1 = K[i + 1];
    const dt = k1[0] - k0[0], u = (t - k0[0]) / dt;
    const km = i > 0 ? K[i - 1] : k0, kp = i + 2 < n ? K[i + 2] : k1;
    const res = [];
    for (let j = 1; j < k0.length; j++) {
      const p0 = k0[j], p1 = k1[j];
      const m0 = i > 0 ? (p1 - km[j]) / (k1[0] - km[0]) * dt : (p1 - p0);
      const m1 = i + 2 < n ? (kp[j] - p0) / (kp[0] - k0[0]) * dt : (p1 - p0);
      const u2 = u * u, u3 = u2 * u;
      res.push((2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1);
    }
    return res;
  }

  // ---------- géographie ----------
  const cx = (z) => 16 * Math.sin(z * 0.011) + 8 * Math.sin(z * 0.029 + 0.7);
  const dcx = (z) => 16 * 0.011 * Math.cos(z * 0.011) + 8 * 0.029 * Math.cos(z * 0.029 + 0.7);
  const roadH = (z) => 0.8 * Math.sin(z * 0.02) + 0.5 * Math.sin(z * 0.057 + 1);
  function ground(x, z) {
    const d = Math.abs(x - cx(z));
    const wall = 60 * Math.pow(clamp((d - 30) / 170, 0, 1), 1.4);
    const far = smooth(30, 80, d);
    const bump = (2.2 * Math.sin(x * 0.13 + z * 0.07) + 1.4 * Math.sin(x * 0.37 - z * 0.21) + 0.6 * Math.sin(x * 0.9 + z * 0.5)) * smooth(6, 30, d);
    const rock = (14 * Math.sin(x * 0.021 + z * 0.013) + 6 * Math.sin(x * 0.09 - z * 0.07)) * far;
    return roadH(z) + wall + bump + rock;
  }
  const upN = (a, b, c) => { let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a))); if (n[1] < 0) n = [-n[0], -n[1], -n[2]]; return n; };

  // ---------- géométrie : soupe de triangles (position, normale, couleur RGBA) ----------
  class Geo {
    constructor() { this.d = []; this.n = 0; }
    v(p, n, c) {
      this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3] === undefined ? 1 : c[3]);
      this.n++;
    }
    tri(a, b, c, col, n) {
      const N = n || V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
      this.v(a, N, col); this.v(b, N, col); this.v(c, N, col);
    }
    quad(a, b, c, d, col, n) { this.tri(a, b, c, col, n); this.tri(a, c, d, col, n); }
  }
  function box(g, cx0, cy, cz, sx, sy, sz, c) {
    const x0 = cx0 - sx / 2, x1 = cx0 + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const P = (x, y, z) => [x, y, z];
    g.quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), c, [1, 0, 0]);
    g.quad(P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), P(x0, y0, z0), c, [-1, 0, 0]);
    g.quad(P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), c, [0, 1, 0]);
    g.quad(P(x0, y0, z1), P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), c, [0, -1, 0]);
    g.quad(P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), P(x0, y0, z1), c, [0, 0, 1]);
    g.quad(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), c, [0, 0, -1]);
  }
  // cylindre d'axe X, centré sur (cx0,cy,cz)
  function cylX(g, cx0, cy, cz, r, w, seg, c) {
    for (let i = 0; i < seg; i++) {
      const a0 = 2 * PI * i / seg, a1 = 2 * PI * (i + 1) / seg, am = (a0 + a1) / 2;
      const pt = (a, x) => [cx0 + x, cy + r * Math.cos(a), cz + r * Math.sin(a)];
      g.quad(pt(a0, -w / 2), pt(a0, w / 2), pt(a1, w / 2), pt(a1, -w / 2), c, [0, Math.cos(am), Math.sin(am)]);
      g.tri([cx0 - w / 2, cy, cz], pt(a1, -w / 2), pt(a0, -w / 2), c, [-1, 0, 0]);
      g.tri([cx0 + w / 2, cy, cz], pt(a0, w / 2), pt(a1, w / 2), c, [1, 0, 0]);
    }
  }
  // cône pointant vers le haut (feuillage, rochers)
  function cone(g, bx, by, bz, r, h, seg, c) {
    const ap = [bx, by + h, bz];
    for (let i = 0; i < seg; i++) {
      const a0 = 2 * PI * i / seg, a1 = 2 * PI * (i + 1) / seg, am = (a0 + a1) / 2;
      const p0 = [bx + r * Math.cos(a0), by, bz + r * Math.sin(a0)];
      const p1 = [bx + r * Math.cos(a1), by, bz + r * Math.sin(a1)];
      g.tri(ap, p0, p1, c, V.norm([Math.cos(am) * h, r, Math.sin(am) * h]));
    }
  }
  function sphereGeo(nl, nlo, c) {
    const g = new Geo();
    const P = (t, p) => [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
    for (let i = 0; i < nl; i++) for (let j = 0; j < nlo; j++) {
      const t0 = PI * i / nl, t1 = PI * (i + 1) / nl, p0 = 2 * PI * j / nlo, p1 = 2 * PI * (j + 1) / nlo;
      g.quad(P(t0, p0), P(t0, p1), P(t1, p1), P(t1, p0), c, null);
    }
    return g;
  }
  // dôme de ciel : alpha = élévation (utilisée par le shader)
  function domeGeo() {
    const g = new Geo(), R = 1400, NL = 18, NO = 36;
    const P = (t, p) => [R * Math.sin(t) * Math.cos(p), R * Math.cos(t), R * Math.sin(t) * Math.sin(p)];
    const E = (t) => [1, 1, 1, Math.max(0, Math.cos(t))];
    for (let i = 0; i < NL; i++) for (let j = 0; j < NO; j++) {
      const t0 = PI * i / NL, t1 = PI * (i + 1) / NL, p0 = 2 * PI * j / NO, p1 = 2 * PI * (j + 1) / NO;
      const A = P(t0, p0), B = P(t0, p1), C = P(t1, p1), D = P(t1, p0);
      const eA = E(t0), eB = E(t0), eC = E(t1), eD = E(t1);
      g.v(A, [0, 0, 0], eA); g.v(B, [0, 0, 0], eB); g.v(C, [0, 0, 0], eC);
      g.v(A, [0, 0, 0], eA); g.v(C, [0, 0, 0], eC); g.v(D, [0, 0, 0], eD);
    }
    return g;
  }

  // ---------- shaders ----------
  const VS = `
    attribute vec3 aP; attribute vec3 aN; attribute vec4 aC;
    uniform mat4 uM; uniform mat4 uVP; uniform vec3 uCam;
    varying vec4 vC; varying vec3 vN; varying float vD;
    void main(){
      vec4 w = uM * vec4(aP, 1.0);
      gl_Position = uVP * w;
      vN = (uM * vec4(aN, 0.0)).xyz;
      vC = aC;
      vD = length(w.xyz - uCam);
    }`;
  const FS = `
    precision highp float;
    varying vec4 vC; varying vec3 vN; varying float vD;
    uniform vec3 uL; uniform vec3 uAmb; uniform vec3 uSun; uniform vec3 uFog; uniform vec3 uTop;
    uniform float uFogN; uniform float uFogF; uniform float uUnlit; uniform float uSky; uniform float uAM; uniform float uFade;
    void main(){
      vec3 col; float alpha = vC.a * uAM;
      if (uSky > 0.5) {
        col = mix(uFog, uTop, smoothstep(0.0, 0.55, vC.a));
        alpha = uAM;
      } else if (uUnlit > 0.5) {
        col = vC.rgb;
      } else {
        vec3 n = normalize(vN);
        float d = max(dot(n, normalize(uL)), 0.0);
        col = vC.rgb * (uAmb + uSun * d);
        col = mix(col, uFog, smoothstep(uFogN, uFogF, vD));
      }
      gl_FragColor = vec4(col * uFade, alpha);
    }`;

  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, preserveDrawingBuffer: true });
  function sh(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const A = { p: gl.getAttribLocation(prog, 'aP'), n: gl.getAttribLocation(prog, 'aN'), c: gl.getAttribLocation(prog, 'aC') };
  const U = {};
  for (const k of ['uM', 'uVP', 'uCam', 'uL', 'uAmb', 'uSun', 'uFog', 'uTop', 'uFogN', 'uFogF', 'uUnlit', 'uSky', 'uAM', 'uFade']) {
    U[k] = gl.getUniformLocation(prog, k);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  function mesh(geo) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.d), gl.STATIC_DRAW);
    return { b, n: geo.n };
  }
  function setMesh(m, geo) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.d), gl.DYNAMIC_DRAW);
    m.n = geo.n;
  }
  function draw(m, model, o) {
    o = o || {};
    if (!m || m.n === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
    gl.enableVertexAttribArray(A.p); gl.vertexAttribPointer(A.p, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(A.n); gl.vertexAttribPointer(A.n, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(A.c); gl.vertexAttribPointer(A.c, 4, gl.FLOAT, false, 40, 24);
    gl.uniformMatrix4fv(U.uM, false, model || I());
    gl.uniform1f(U.uUnlit, o.unlit ? 1 : 0);
    gl.uniform1f(U.uSky, o.sky ? 1 : 0);
    gl.uniform1f(U.uAM, o.am === undefined ? 1 : o.am);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }

  // ---------- monde statique ----------
  const X0 = -330, X1 = 330, Z0 = -470, Z1 = 470, ST = 6;
  const world = new Geo();
  {
    const NX = (X1 - X0) / ST, NZ = (Z1 - Z0) / ST;
    const gh = [];
    for (let i = 0; i <= NX; i++) { const row = []; for (let j = 0; j <= NZ; j++) row.push(ground(X0 + i * ST, Z0 + j * ST)); gh.push(row); }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const x0 = X0 + i * ST, x1 = x0 + ST, z0 = Z0 + j * ST, z1 = z0 + ST;
      const p00 = [x0, gh[i][j], z0], p10 = [x1, gh[i + 1][j], z0], p01 = [x0, gh[i][j + 1], z1], p11 = [x1, gh[i + 1][j + 1], z1];
      const hm = (p00[1] + p10[1] + p01[1] + p11[1]) / 4;
      const hv = hash(x0 + 3, z0 + 3);
      let g0 = [0.20, 0.34, 0.16];
      if (hm > 12) g0 = [0.16, 0.27, 0.17];
      if (hm > 30) g0 = [0.36, 0.34, 0.32];
      const k = 0.82 + 0.3 * hv;
      const col = [g0[0] * k, g0[1] * k, g0[2] * k, 1];
      world.tri(p00, p01, p11, col, upN(p00, p01, p11));
      world.tri(p00, p11, p10, col, upN(p00, p11, p10));
    }
  }
  // route
  for (let z = Z0; z < Z1; z += 2) {
    const z2 = z + 2, xa = cx(z), xb = cx(z2), ya = roadH(z) + 0.12, yb = roadH(z2) + 0.12;
    const asph = [0.10 + 0.01 * hash(z, 1), 0.10, 0.11, 1];
    world.quad([xa - 3.6, ya, z], [xb - 3.6, yb, z2], [xb + 3.6, yb, z2], [xa + 3.6, ya, z], asph, [0, 1, 0]);
    // bandes blanches de rive
    const edge = [0.72, 0.70, 0.62, 1];
    for (const s of [-3.2, 3.2]) {
      world.quad([xa + s - 0.12, ya + 0.01, z], [xb + s - 0.12, yb + 0.01, z2], [xb + s + 0.12, yb + 0.01, z2], [xa + s + 0.12, ya + 0.01, z], edge, [0, 1, 0]);
    }
    // ligne centrale pointillée
    if (Math.floor(z / 2) % 6 < 2) {
      world.quad([xa - 0.14, ya + 0.01, z], [xb - 0.14, yb + 0.01, z2], [xb + 0.14, yb + 0.01, z2], [xa + 0.14, ya + 0.01, z], [0.8, 0.76, 0.5, 1], [0, 1, 0]);
    }
  }
  // arbres
  function pine(g, x, y, z, s, autumn) {
    const k = 0.85 + 0.3 * hash(x, z);
    const dark = autumn ? [0.62 * k, 0.34 * k, 0.12, 1] : [0.07 * k, 0.2 * k, 0.1 * k, 1];
    const dark2 = autumn ? [0.7 * k, 0.42 * k, 0.14, 1] : [0.09 * k, 0.25 * k, 0.12 * k, 1];
    box(g, x, y + 1.0 * s, z, 0.5 * s, 2 * s, 0.5 * s, [0.28, 0.19, 0.11, 1]);
    cone(g, x, y + 1.8 * s, z, 2.3 * s, 5 * s, 7, dark);
    cone(g, x, y + 3.6 * s, z, 1.6 * s, 3.6 * s, 7, dark2);
  }
  {
    const r = rng(7);
    let placed = 0, tries = 0;
    while (placed < 1100 && tries < 40000) {
      tries++;
      const x = -300 + r() * 600, z = -460 + r() * 920;
      const d = Math.abs(x - cx(z));
      if (d < 10) continue;
      const h = ground(x, z);
      if (h > 34) continue;
      if (d < 16 && r() < 0.7) continue;
      placed++;
      pine(world, x, h, z, 0.7 + r() * 0.8, r() < 0.15);
    }
    // rochers
    for (let i = 0; i < 180; i++) {
      const x = -300 + r() * 600, z = -460 + r() * 920;
      if (Math.abs(x - cx(z)) < 9) continue;
      const h = ground(x, z);
      const rr = 1.2 + r() * 2.2, g = 0.36 + r() * 0.1;
      cone(world, x, h - 0.6, z, rr, 1.4 + r() * 1.6, 5, [g, g * 0.98, g * 0.94, 1]);
    }
  }
  const worldM = mesh(world);

  // marques de dérapage (calculées à partir de la trajectoire de la voiture)
  let CAR, TRUCK;
  const CAR_KEYS = [
    // t, décalage latéral, z, lacet, soulèvement, roulis, tangage
    [0, 2.5, -150, 0, 0, 0, 0],
    [6, 2.5, -30, 0, 0, 0, 0],
    [12, 2.5, 110, 0, 0, 0, 0],
    [15.0, 2.0, 170, 0, 0, 0, 0.04],
    [16.2, -0.4, 194, 0, 0.05, 0.0, 0.06],
    [16.8, 0.9, 197, 0.25, 0.7, 0.2, 0.1],
    [17.8, 6.0, 203, 1.3, 2.2, 0.9, 0.1],
    [18.9, 9.5, 207, 2.6, 1.5, 1.9, 0.0],
    [20.3, 11.2, 209, 3.3, 0.6, 2.7, 0.0],
    [30, 11.2, 209, 3.3, 0.6, 2.7, 0.0],
  ];
  const TRUCK_KEYS = [
    // t, décalage latéral, z, tangage
    [0, -2.5, 519, 0],
    [8, -2.5, 359, 0],
    [16.2, -2.5, 195.4, 0],
    [17.5, -3.4, 193, 0.05],
    [21, -4.6, 187, 0.08],
    [30, -4.6, 187, 0.08],
  ];
  function carState(t) {
    const [off, z, spin, lift, roll, pitch] = sampleKeys(CAR_KEYS, t);
    const x = cx(z) + off;
    return { x, y: ground(x, z) + 0.12 + lift, z, yaw: Math.atan2(dcx(z), 1) + spin, roll, pitch, wheel: z / 0.42 };
  }
  function truckState(t) {
    const [off, z, pitch] = sampleKeys(TRUCK_KEYS, t);
    const x = cx(z) + off;
    return { x, y: ground(x, z) + 0.12, z, yaw: Math.atan2(dcx(z), 1) + PI, pitch };
  }
  const IMP = (() => { const c = carState(16.2); return [c.x, c.y, c.z]; })();
  const WRECK = (() => { const c = carState(30); return [c.x, c.y, c.z]; })();

  {
    const skid = new Geo();
    const dark = [0.03, 0.03, 0.035, 1];
    const w = [0.11, 0, 0];
    let prev = null;
    for (let t = 12.8; t <= 16.25; t += 0.1) {
      const c = carState(t);
      const y = roadH(c.z) + 0.14;
      const cur = [[c.x - 0.8, y, c.z], [c.x + 0.8, y, c.z]];
      if (prev) {
        for (let s = 0; s < 2; s++) {
          const a = prev[s], b = cur[s];
          skid.quad(V.sub(a, w), V.add(a, w), V.add(b, w), V.sub(b, w), dark, [0, 1, 0]);
        }
      }
      prev = cur;
    }
    window.__skid = mesh(skid);
  }
  const skidM = window.__skid; delete window.__skid;

  // ---------- voiture (repère local : avant = +z) ----------
  const carBodyG = new Geo(), carLightsG = new Geo(), wheelG = new Geo();
  {
    const RED = [0.72, 0.07, 0.06, 1], GLASS = [0.07, 0.08, 0.1, 1], BLACK = [0.04, 0.04, 0.045, 1];
    box(carBodyG, 0, 0.56, 0, 1.9, 0.72, 4.1, RED);
    box(carBodyG, 0, 1.24, -0.25, 1.62, 0.62, 2.2, GLASS);
    box(carBodyG, 0, 0.22, 2.1, 1.95, 0.28, 0.2, BLACK);
    box(carBodyG, 0, 0.22, -2.1, 1.95, 0.28, 0.2, BLACK);
    box(carLightsG, -0.6, 0.6, 2.11, 0.42, 0.18, 0.04, [1, 0.93, 0.6, 1]);
    box(carLightsG, 0.6, 0.6, 2.11, 0.42, 0.18, 0.04, [1, 0.93, 0.6, 1]);
    box(carLightsG, -0.7, 0.62, -2.11, 0.38, 0.16, 0.04, [1, 0.12, 0.06, 1]);
    box(carLightsG, 0.7, 0.62, -2.11, 0.38, 0.16, 0.04, [1, 0.12, 0.06, 1]);
    cylX(wheelG, 0, 0, 0, 0.42, 0.32, 12, BLACK);
    cylX(wheelG, 0, 0, 0, 0.24, 0.34, 10, [0.62, 0.62, 0.64, 1]);
  }
  const CAR_WHEELS = [[-0.95, 0.42, 1.4], [0.95, 0.42, 1.4], [-0.95, 0.42, -1.4], [0.95, 0.42, -1.4]];
  const carBodyM = mesh(carBodyG), carLightsM = mesh(carLightsG), wheelM = mesh(wheelG);

  // ---------- camion (repère local : avant = +z) ----------
  const truckG = new Geo(), truckHazG = new Geo(), truckWheelG = new Geo();
  {
    box(truckG, 0, 0.7, 0, 2.2, 0.35, 10.6, [0.1, 0.1, 0.1, 1]);
    box(truckG, 0, 1.55, 4.6, 2.5, 2.3, 2.4, [0.12, 0.3, 0.6, 1]);
    box(truckG, 0, 2.25, -2.0, 2.5, 2.9, 9.4, [0.9, 0.9, 0.88, 1]);
    box(truckG, 0, 2.6, -2.0, 2.52, 0.12, 9.42, [0.75, 0.75, 0.74, 1]);
    box(truckHazG, -0.9, 2.75, 5.85, 0.35, 0.35, 0.1, [1, 0.55, 0.05, 1]);
    box(truckHazG, 0.9, 2.75, 5.85, 0.35, 0.35, 0.1, [1, 0.55, 0.05, 1]);
    cylX(truckWheelG, 0, 0, 0, 0.5, 0.38, 12, [0.04, 0.04, 0.045, 1]);
    cylX(truckWheelG, 0, 0, 0, 0.26, 0.4, 10, [0.6, 0.6, 0.62, 1]);
  }
  const TRUCK_WHEELS = [[-1.15, 0.5, 3.6], [1.15, 0.5, 3.6], [-1.15, 0.5, -3.4], [1.15, 0.5, -3.4], [-1.15, 0.5, -4.8], [1.15, 0.5, -4.8]];
  const truckM = mesh(truckG), truckHazM = mesh(truckHazG), truckWheelM = mesh(truckWheelG);

  // ---------- débris (dynamiques) ----------
  const DEB = [];
  {
    const r = rng(99);
    const cols = [[0.7, 0.08, 0.06, 1], [0.07, 0.07, 0.08, 1], [0.85, 0.86, 0.8, 1], [0.92, 0.7, 0.12, 1]];
    for (let i = 0; i < 48; i++) DEB.push({ v: [(r() - 0.5) * 11, 3 + r() * 7, 4 + (r() - 0.5) * 10], s: 0.12 + r() * 0.3, c: cols[i % 4] });
  }
  function buildDebris(t) {
    const g = new Geo();
    if (t < 16.3) return g;
    const tt0 = t - 16.3;
    for (const d of DEB) {
      const tt = Math.min(tt0, 2.4);
      const x = IMP[0] + d.v[0] * tt, z = IMP[2] + d.v[2] * tt;
      let y = IMP[1] + d.v[1] * tt - 0.5 * 16 * tt * tt;
      const gy = ground(x, z) + 0.12 + d.s / 2;
      if (y < gy) y = gy;
      box(g, x, y, z, d.s, d.s * 0.6, d.s * 0.8, d.c);
    }
    return g;
  }
  const debrisM = mesh(new Geo());

  // ---------- fumée (billboards dynamiques) ----------
  const SMOKE = [];
  {
    const r = rng(42);
    for (let i = 0; i < 300; i++) SMOKE.push({
      ts: 16.8 + r() * 9, life: 6 + r() * 3.5,
      ox: (r() - 0.5) * 3, oz: (r() - 0.5) * 3,
      vx: (r() - 0.5) * 1.2, vy: 1.0 + r() * 1.1, vz: (r() - 0.5) * 1.2,
      s0: 0.9 + r() * 0.8, c: 0.3 + r() * 0.25,
    });
  }
  function buildSmoke(t, cam) {
    const g = new Geo();
    const f = V.norm(V.sub(cam.look, cam.pos));
    const Rt = V.norm(V.cross(f, [0, 1, 0]));
    const Up = V.cross(Rt, f);
    for (const p of SMOKE) {
      const age = t - p.ts;
      if (age < 0 || age > p.life) continue;
      const k = smooth(17, 26, p.ts);
      const o = V.add(V.mul(IMP, 1 - k), V.mul(WRECK, k));
      const base = [o[0] + p.ox + p.vx * age + 0.06 * age, o[1] + 1.2 + p.vy * age, o[2] + p.oz + p.vz * age + 0.02 * age];
      const s = p.s0 + age * 0.8;
      const dCam = Math.hypot(base[0] - cam.pos[0], base[1] - cam.pos[1], base[2] - cam.pos[2]);
      const a = 0.36 * Math.min(1, age / 0.8) * (1 - age / p.life) * smooth(5, 14, dCam);
      const nrm = V.norm(V.sub(cam.pos, base));
      const q = (sx, sy) => V.add(base, V.add(V.mul(Rt, sx * s), V.mul(Up, sy * s)));
      // bouffée à bord doux : centre opaque, bords transparents
      const cc = [p.c * 1.05, p.c, p.c * 0.98, a], ce = [p.c * 1.05, p.c, p.c * 0.98, 0];
      const q4 = [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)];
      for (let k = 0; k < 4; k++) {
        const a0 = q4[k], a1 = q4[(k + 1) % 4];
        g.v(base, nrm, cc); g.v(a0, nrm, ce); g.v(a1, nrm, ce);
      }
    }
    return g;
  }
  const smokeM = mesh(new Geo());

  // ---------- ciel, soleil ----------
  const domeM = mesh(domeGeo());
  const sunM = mesh(sphereGeo(16, 24, [1, 0.95, 0.8, 1]));
  const haloM = mesh(sphereGeo(12, 20, [1, 0.72, 0.4, 1]));

  // ---------- séquence ----------
  // Ciel : [t, haut(rgb), brouillard(rgb)]
  const SKY = [
    [0, 0.10, 0.12, 0.30, 0.78, 0.50, 0.38],
    [14, 0.08, 0.10, 0.26, 0.70, 0.44, 0.38],
    [20, 0.05, 0.06, 0.16, 0.36, 0.30, 0.44],
    [24, 0.14, 0.18, 0.36, 0.56, 0.46, 0.46],
    [30, 0.32, 0.52, 0.82, 0.96, 0.76, 0.58],
  ];
  // Lumière : [t, direction (vers la lumière), ambiance rgb, soleil rgb, visibilité du disque]
  const LIGHT = [
    [0, -0.45, 0.12, 0.89, 0.30, 0.27, 0.36, 0.95, 0.55, 0.32, 0],
    [14, -0.40, 0.14, 0.91, 0.30, 0.27, 0.37, 0.95, 0.52, 0.30, 0],
    [20, -0.30, 0.22, 0.93, 0.24, 0.24, 0.38, 0.55, 0.55, 0.85, 0],
    [24, 0.05, 0.30, 0.95, 0.34, 0.33, 0.42, 0.95, 0.72, 0.55, 0.2],
    [30, 0.25, 0.14, 0.96, 0.44, 0.43, 0.50, 1.0, 0.92, 0.74, 1.0],
  ];
  // Caméra
  const CAM_A_POS = [[0, -45, 90, -330], [2.75, -30, 62, -250], [5.5, -20, 50, -170]];
  const CAM_A_LOOK = [[0, -8, 4, -120], [5.5, -6, 6, -60]];
  const CAM_F_POS = [[23, -10, 6, -4], [27, -20, 12, -26], [30, -32, 22, -60]];   // relatif à l'épave
  const CAM_F_LOOK = [[23, 0, 1, 0], [30, -5, 36, 36]];                           // relatif à l'épave

  function carPos(t) { const c = carState(t); return [c.x, c.y, c.z]; }
  function cameraAt(t) {
    if (t < 5.5) return { pos: sampleKeys(CAM_A_POS, t), look: sampleKeys(CAM_A_LOOK, t) };
    if (t < 13) {
      const c = carPos(t);
      return { pos: [c[0] + 3.8, c[1] + 3.0, c[2] - 10.5], look: [c[0], c[1] + 1.0, c[2] + 6] };
    }
    if (t < 16.3) {
      const c = carPos(t);
      return { pos: [c[0] - 8.5, c[1] + 1.6, c[2] + 3.5], look: [c[0], c[1] + 0.8, c[2]] };
    }
    if (t < 17.6) {
      const shk = Math.exp(-(t - 16.3) * 5);
      return {
        pos: [IMP[0] - 13 + Math.sin(t * 83) * 0.12 * shk, IMP[1] + 6 + Math.cos(t * 71) * 0.1 * shk, IMP[2] + 9],
        look: [IMP[0] - 0.5, IMP[1] + 1, IMP[2] - 1],
      };
    }
    if (t < 23) {
      const u = t - 17.6, th = 2.2 + 0.25 * u, r = 13 - 0.4 * u, h = 4.5 + 0.25 * u;
      return { pos: [WRECK[0] + r * Math.cos(th), WRECK[1] + h, WRECK[2] + r * Math.sin(th)], look: [WRECK[0], WRECK[1] + 1.2, WRECK[2]] };
    }
    const rel = sampleKeys(CAM_F_POS, t), lk = sampleKeys(CAM_F_LOOK, t);
    return {
      pos: [WRECK[0] + rel[0], WRECK[1] + rel[1], WRECK[2] + rel[2]],
      look: [WRECK[0] + lk[0], WRECK[1] + lk[1], WRECK[2] + lk[2]],
    };
  }

  const WHEEL_IDS = CAR_WHEELS;
  function frame(f) {
    const t = f / FPS;
    const SK = sampleKeys(SKY, t), LT = sampleKeys(LIGHT, t);
    const fade = smooth(0, 1.0, t) * (1 - smooth(28.6, 30, t));
    const cam = cameraAt(t);
    const VP = mm(persp(38 * PI / 180, W / H, 0.3, 3000), lookAt(cam.pos, cam.look, [0, 1, 0]));
    const top = [SK[0], SK[1], SK[2]], fog = [SK[3], SK[4], SK[5]];
    const lightDir = V.norm([LT[0], LT[1], LT[2]]);

    gl.viewport(0, 0, W, H);
    gl.clearColor(fog[0] * fade, fog[1] * fade, fog[2] * fade, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uVP, false, VP);
    gl.uniform3f(U.uCam, cam.pos[0], cam.pos[1], cam.pos[2]);
    gl.uniform3f(U.uL, lightDir[0], lightDir[1], lightDir[2]);
    gl.uniform3f(U.uAmb, LT[3], LT[4], LT[5]);
    gl.uniform3f(U.uSun, LT[6], LT[7], LT[8]);
    gl.uniform3f(U.uFog, fog[0], fog[1], fog[2]);
    gl.uniform3f(U.uTop, top[0], top[1], top[2]);
    gl.uniform1f(U.uFogN, 110);
    gl.uniform1f(U.uFogF, 430);
    gl.uniform1f(U.uFade, fade);

    // ciel
    draw(domeM, I(), { sky: true });
    // soleil (disque + halo)
    const sunPos = V.mul(lightDir, 1200);
    const sunA = LT[9];
    if (sunA > 0.01) {
      draw(sunM, mm(T(sunPos[0], sunPos[1], sunPos[2]), SC(60)), { unlit: true, am: sunA });
      draw(haloM, mm(T(sunPos[0], sunPos[1], sunPos[2]), SC(170)), { unlit: true, am: 0.12 * sunA });
    }
    // monde
    draw(worldM, I());
    draw(skidM, I());

    // voiture
    const cs = carState(t);
    const carM = mm(mm(T(cs.x, cs.y, cs.z), mm(RY(cs.yaw), RX(cs.pitch))), RZ(cs.roll));
    draw(carBodyM, carM);
    draw(carLightsM, carM, { unlit: true });
    for (const w of WHEEL_IDS) draw(wheelM, mm(carM, mm(T(w[0], w[1], w[2]), RX(cs.wheel))));

    // camion
    const ts = truckState(t);
    const trM = mm(mm(T(ts.x, ts.y, ts.z), RY(ts.yaw)), RX(ts.pitch));
    draw(truckM, trM);
    for (const w of TRUCK_WHEELS) draw(truckWheelM, mm(trM, T(w[0], w[1], w[2])));
    if (t > 16.4 && Math.floor(t * 2) % 2 === 0) draw(truckHazM, trM, { unlit: true });

    // débris & fumée
    setMesh(debrisM, buildDebris(t));
    draw(debrisM, I());
    setMesh(smokeM, buildSmoke(t, cam));
    gl.depthMask(false);
    draw(smokeM, I());
    gl.depthMask(true);

    return canvas.toDataURL('image/png');
  }

  window.frame = frame;
  window.FRAMES = 900;
  window.ready = true;
})();
