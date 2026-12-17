// ───────────────────────────────────────────────────────────────────────────
//  playback.js — relit la simulation cuite (out/sim.json) : pose de la voiture à tout instant, roue détachée, glissière.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, Q = F.Q;
  const P = F.Play = {
    data: null,
    async load(url = 'out/sim.json') { const r = await fetch(url); P.data = await r.json(); return P.data; },
    // pose de l'origine de la voiture (contact roues) à l'instant de simulation t (s)
    car(t) {
      const d = P.data; const k = Math.max(0, Math.min(d.N - 1.001, t / d.dt)); const i = k | 0, a = k - i;
      const p0 = d.pos[i], p1 = d.pos[i + 1], q0 = d.quat[i], q1 = d.quat[i + 1];
      return { p: [p0[0] + (p1[0] - p0[0]) * a, p0[1] + (p1[1] - p0[1]) * a, p0[2] + (p1[2] - p0[2]) * a], q: Q.slerp(q0, q1, a),
        v: [d.vel[i][0] + (d.vel[i + 1][0] - d.vel[i][0]) * a, d.vel[i][1] + (d.vel[i + 1][1] - d.vel[i][1]) * a, d.vel[i][2] + (d.vel[i + 1][2] - d.vel[i][2]) * a] };
    },
    wheel(t) {
      const d = P.data; if (!d.wheel || t < d.wheel.t0) return null;
      const w = d.wheel; const k = (t - w.t0) / w.dt; const n = w.pos.length; if (n < 2) return null;
      const kk = Math.min(n - 1.001, k); const i = kk | 0, a = kk - i;
      const p0 = w.pos[i], p1 = w.pos[i + 1];
      return { p: [p0[0] + (p1[0] - p0[0]) * a, p0[1] + (p1[1] - p0[1]) * a, p0[2] + (p1[2] - p0[2]) * a], q: Q.slerp(w.quat[i], w.quat[i + 1], a) };
    },
    // déplacement plastique de la glissière à t pour la case b (0..n-1)
    railAt(t) {
      const r = P.data.rail; const k = Math.max(0, Math.min(r.frames.length - 1.001, t / r.dt)); const i = k | 0, a = k - i;
      const f0 = r.frames[i], f1 = r.frames[i + 1], out = new Float32Array(r.n);
      for (let b = 0; b < r.n; b++) out[b] = f0[b] + (f1[b] - f0[b]) * a;
      return out;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
