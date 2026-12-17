// ───────────────────────────────────────────────────────────────────────────
//  util.js — maths, bruit, aléatoire déterministe. Tout est calculé ici, rien n'est importé.
//  Fonctionne dans le navigateur (window.F) comme sous Node (globalThis.F).
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F = G.F || {};
  const { sin, cos, sqrt, abs, floor, min, max, PI, exp, atan2, acos } = Math;

  F.clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  F.mix = (a, b, t) => a + (b - a) * t;
  F.sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
  F.smoothstep = (a, b, x) => { const t = F.sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  F.smootherstep = (a, b, x) => { const t = F.sat((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
  F.deg = Math.PI / 180;

  // ── vecteurs 3D (tableaux) ───────────────────────────────────────────────
  const V = F.V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]),
    norm: a => { const l = sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    madd: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    dist: (a, b) => sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2),
  };

  // ── quaternions [x,y,z,w] ────────────────────────────────────────────────
  const Q = F.Q = {
    id: () => [0, 0, 0, 1],
    mul: (a, b) => [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
    norm: a => { const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1; return [a[0] / l, a[1] / l, a[2] / l, a[3] / l]; },
    axisAngle: (ax, an) => { const s = sin(an / 2), l = V.len(ax) || 1; return [ax[0] / l * s, ax[1] / l * s, ax[2] / l * s, cos(an / 2)]; },
    conj: a => [-a[0], -a[1], -a[2], a[3]],
    rot: (q, v) => { // q * v * q^-1
      const x = q[0], y = q[1], z = q[2], w = q[3];
      const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
      return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
    },
    // intègre une vitesse angulaire (monde) pendant dt
    integrate: (q, w, dt) => {
      const wl = V.len(w); if (wl < 1e-9) return q;
      const dq = Q.axisAngle(w, wl * dt);
      return Q.norm(Q.mul(dq, q));
    },
    slerp: (a, b, t) => {
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      if (d < 0) { b = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
      if (d > 0.9995) return Q.norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]);
      const th = acos(d), s = sin(th), wa = sin((1 - t) * th) / s, wb = sin(t * th) / s;
      return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
    },
    // matrice 3x3 (colonnes) → tableau de 9
    toMat3: q => {
      const x = q[0], y = q[1], z = q[2], w = q[3];
      return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
    },
    // quaternion à partir des trois axes locaux exprimés dans le monde (colonnes de la matrice de rotation)
    fromAxes: (ax, ay, az) => {
      const m00 = ax[0], m10 = ax[1], m20 = ax[2], m01 = ay[0], m11 = ay[1], m21 = ay[2], m02 = az[0], m12 = az[1], m22 = az[2];
      const tr = m00 + m11 + m22; let x, y, z, w;
      if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
      else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
      else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
      else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
      return Q.norm([x, y, z, w]);
    },
    fromYawPitchRoll: (yaw, pitch, roll) => { // yaw autour de Y, pitch autour de Z, roll autour de X (voiture : x avant, y haut, z droite)
      let q = Q.axisAngle([0, 1, 0], yaw);
      q = Q.mul(q, Q.axisAngle([0, 0, 1], pitch));
      q = Q.mul(q, Q.axisAngle([1, 0, 0], roll));
      return q;
    },
  };

  // ── matrices 4x4 (colonne-major, Float32Array / Array de 16) ───────────────
  const M = F.M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul: (a, b) => { // a * b
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    translate: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    scale: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
    fromQuatPos: (q, p, s = 1) => {
      const r = Q.toMat3(q);
      return [r[0] * s, r[1] * s, r[2] * s, 0, r[3] * s, r[4] * s, r[5] * s, 0, r[6] * s, r[7] * s, r[8] * s, 0, p[0], p[1], p[2], 1];
    },
    // projection "reversed-Z" à plan lointain infini (profondeur 1 au plan proche, 0 à l'infini)
    perspRevInf: (fovY, aspect, near, jx = 0, jy = 0) => {
      const f = 1 / Math.tan(fovY / 2);
      return [f / aspect, 0, 0, 0, 0, f, 0, 0, jx, jy, 0, -1, 0, 0, near, 0];
    },
    ortho: (l, r, b, t, n, f) => [2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1],
    lookAt: (eye, target, up = [0, 1, 0], roll = 0) => {
      const f = V.norm(V.sub(target, eye));
      let s = V.norm(V.cross(f, up));
      let u = V.cross(s, f);
      if (roll) { const c = cos(roll), sn = sin(roll); const s2 = V.add(V.mul(s, c), V.mul(u, sn)); u = V.add(V.mul(u, c), V.mul(s, -sn)); s = s2; }
      return [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -V.dot(s, eye), -V.dot(u, eye), V.dot(f, eye), 1];
    },
    invert: m => {
      const a = m, o = new Array(16);
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
        a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
        b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
        b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      det = 1 / det;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return o;
    },
    transformPoint: (m, p) => {
      const x = p[0], y = p[1], z = p[2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    },
  };

  // ── aléatoire déterministe ────────────────────────────────────────────────
  F.rng = function (seed) { // mulberry32
    let a = seed >>> 0;
    const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    r.range = (a, b) => a + (b - a) * r();
    r.gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) * 1.732; };
    return r;
  };
  F.hash1 = function (n) { n = Math.imul(n ^ (n >>> 16), 0x7feb352d); n = Math.imul(n ^ (n >>> 15), 0x846ca68b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  F.hash2 = function (x, y, s = 0) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };

  // ── bruit de gradient 2D avec dérivées (type Perlin quintique) ────────────
  const GR = []; for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI; GR.push([cos(a), sin(a)]); }
  function gradAt(ix, iy, s) { return GR[(F.hash2(ix, iy, s) * 16) | 0]; }
  // renvoie [valeur, d/dx, d/dy] dans out (valeur ≈ [-1,1])
  F.noised = function (x, y, s, out) {
    const ix = floor(x), iy = floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const dux = 30 * fx * fx * (fx * (fx - 2) + 1), duy = 30 * fy * fy * (fy * (fy - 2) + 1);
    const ga = gradAt(ix, iy, s), gb = gradAt(ix + 1, iy, s), gc = gradAt(ix, iy + 1, s), gd = gradAt(ix + 1, iy + 1, s);
    const va = ga[0] * fx + ga[1] * fy, vb = gb[0] * (fx - 1) + gb[1] * fy, vc = gc[0] * fx + gc[1] * (fy - 1), vd = gd[0] * (fx - 1) + gd[1] * (fy - 1);
    const k0 = va, k1 = vb - va, k2 = vc - va, k4 = va - vb - vc + vd;
    out[0] = (k0 + k1 * ux + k2 * uy + k4 * ux * uy) * 1.41;
    out[1] = (ga[0] + ux * (gb[0] - ga[0]) + uy * (gc[0] - ga[0]) + ux * uy * (ga[0] - gb[0] - gc[0] + gd[0]) + dux * (k1 + k4 * uy)) * 1.41;
    out[2] = (ga[1] + ux * (gb[1] - ga[1]) + uy * (gc[1] - ga[1]) + ux * uy * (ga[1] - gb[1] - gc[1] + gd[1]) + duy * (k2 + k4 * ux)) * 1.41;
    return out;
  };
  const _n = [0, 0, 0];
  F.noise2 = (x, y, s = 0) => F.noised(x, y, s, _n)[0];
  // fbm classique
  F.fbm2 = function (x, y, oct = 5, s = 0, lac = 2.02, gain = 0.5) {
    let a = 0.5, sum = 0;
    for (let i = 0; i < oct; i++) { sum += a * F.noise2(x, y, s + i); x = x * lac + 17.3; y = y * lac - 9.1; a *= gain; }
    return sum;
  };
  // fbm "érodé" : l'amplitude est atténuée là où la pente accumulée est forte (aspect ravines réalistes)
  F.fbmErode = function (x, y, oct = 6, s = 0, lac = 2.0, gain = 0.5, erosion = 1.0) {
    let a = 0.5, sum = 0, dx = 0, dy = 0, f = 1;
    for (let i = 0; i < oct; i++) {
      F.noised(x * f, y * f, s + i, _n);
      dx += _n[1] * a * f; dy += _n[2] * a * f;
      sum += a * _n[0] / (1 + erosion * (dx * dx + dy * dy));
      f *= lac; a *= gain;
    }
    return sum;
  };
  F.ridged2 = function (x, y, oct = 5, s = 0) {
    let a = 0.5, sum = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - abs(F.noise2(x, y, s + i)); n *= n; n *= w; w = F.sat(n * 2.0);
      sum += a * n; x = x * 2.03 + 11.7; y = y * 2.03 - 5.3; a *= 0.5;
    }
    return sum;
  };

  // ── courbes ──────────────────────────────────────────────────────────────
  // Catmull-Rom centripète simplifié (uniforme) sur points 3D
  F.catmull = function (p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t, o = [0, 0, 0];
    for (let i = 0; i < 3; i++) o[i] = 0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3);
    return o;
  };
  F.easeInOut = t => t * t * (3 - 2 * t);
  F.easeInOut5 = t => t * t * t * (t * (t * 6 - 15) + 10);
})(typeof globalThis !== 'undefined' ? globalThis : window);
