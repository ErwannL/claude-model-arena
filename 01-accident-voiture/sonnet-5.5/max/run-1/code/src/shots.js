// ───────────────────────────────────────────────────────────────────────────
//  shots.js — la mise en scène : un plan = une fenêtre de temps + une fonction caméra.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, W = F.World, Q = F.Q, V = F.V, M = F.M;
  const sm = F.smoothstep, clamp = F.clamp, mix = F.mix;
  const S = F.Shots = {};
  const gh = (x, z) => W.height(x, z);
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // tremblement de caméra « à l'épaule » : bruit lisse déterministe
  const shake = (t, amp, f = 1) => [Math.sin(t * 7.3 * f + 1) * 0.5 + Math.sin(t * 13.1 * f + 4) * 0.3, Math.sin(t * 6.1 * f + 2) * 0.5 + Math.sin(t * 11.7 * f) * 0.3, Math.sin(t * 5.3 * f + 5) * 0.5].map(v => v * amp);
  const carLocal = (st, p) => M.transformPoint(st.model, p);
  const carPos = (st) => [st.model[12], st.model[13], st.model[14]];

  // pas de focus automatique ici : le flou de profondeur est ajouté en post à partir de c.focus
  const road = 480.38;
  S.list = [
    // A — plan d'établissement : on domine le versant ; la route serpente, la voiture n'est qu'un point rouge qui file vers le soleil
    { name: 'A', t0: 0, t1: 5.0, cam(t, st) {
      const u = t / 5.0; const cp = carPos(st);
      const pos = [mix(432, 352, u), 0, mix(-46, -30, u)]; pos[1] = gh(pos[0], pos[2]) + 13;
      const tgt = [cp[0] - 38, cp[1] + 1, cp[2] + 2];
      return { pos, target: tgt, fov: mix(29, 17, sm(0, 1, u)), roll: 0, focus: 150 };
    } },
    // B — travelling arrière, très bas : la voiture passe devant le soleil
    { name: 'B', t0: 5.0, t1: 7.6, cam(t, st) {
      const u = (t - 5.0) / 2.6; const cp = carPos(st);
      const f = V.norm([st.model[0], 0, st.model[2]]); const r = [-f[2], 0, f[0]];
      const back = mix(6.2, 5.2, u), side = mix(-0.4, 3.4, sm(0, 1, u)), h = mix(0.75, 1.0, u);
      const p0 = [cp[0] - f[0] * back + r[0] * side, 0, cp[2] - f[2] * back + r[2] * side]; p0[1] = gh(p0[0], p0[2]) + h;
      const s = shake(t, 0.012);
      const tgt = [cp[0] + f[0] * 2.5 + s[0], cp[1] + 1.05 + s[1], cp[2] + f[2] * 2.5 + s[2]];
      return { pos: p0, target: tgt, fov: 34, roll: 0.008 * Math.sin(t * 3), focus: back + 2 };
    } },
    // C — habitacle : par-dessus l'épaule, pare-brise sale, éblouissement
    { name: 'C', t0: 7.6, t1: 10.0, inside: true, cam(t, st) {
      const u = (t - 7.6) / 2.4;
      const s = shake(t, 0.005, 1.6);
      const lp = [-0.62 + 0.04 * u, 1.17 + s[1], 0.16 + s[2] * 0.5], lt = [1.8, 1.27 + 0.03 * Math.sin(t * 1.3) + 0.03 * u, -0.34 + 0.10 * u];
      return { pos: carLocal(st, lp), target: carLocal(st, lt), fov: mix(52, 44, u), roll: 0.004 * Math.sin(t * 2.1), focus: 1.2 };
    } },
    // D — le virage : de l'intérieur du coude, on regarde la voiture refuser de tourner
    { name: 'D', t0: 10.0, t1: 12.4, cam(t, st) {
      const u = (t - 10.0) / 2.4; const cp = carPos(st);
      const pos = [mix(9, 3, u), 0, -12.5]; pos[1] = gh(pos[0], pos[2]) + 1.4;
      return { pos, target: [cp[0] - 1.5, cp[1] + 0.8, cp[2]], fov: mix(32, 27, u), roll: 0, focus: 20 };
    } },
    // E1 — la glissière cède : ralenti extrême, depuis l'intérieur du virage
    { name: 'E1', t0: 12.4, t1: 14.6, cam(t, st) {
      const u = (t - 12.4) / 2.2; const cp = carPos(st);
      const pos = [mix(-3, -8, u), 0, mix(-7, -8.5, u)]; pos[1] = gh(pos[0], pos[2]) + 1.5;
      return { pos, target: [cp[0] - 2.0, cp[1] + 0.6, cp[2] + 0.5], fov: mix(38, 30, u), roll: 0.015, focus: 14 };
    } },
    // E2 — l'envol : on suit la voiture de haut, un peu en arrière et sur le côté, comme un drone retardé de 1,3 s ; elle part vers le soleil
    { name: 'E2', t0: 14.6, t1: 17.4, cam(t, st) {
      const u = (t - 14.6) / 2.8; const cp = carPos(st);
      const lag = F.Film.carState(Math.max(t - 1.5, 12.0)); const lp = carPos(lag);
      const pos = [lp[0] + 6.5 - 3 * u, Math.max(lp[1] + 4.2 + 2.0 * u, road + 2.5), lp[2] + 6.0 + 2 * u];
      return { pos, target: [cp[0] - 1.0, cp[1] + 0.2, cp[2]], fov: mix(34, 30, u), roll: 0.02 * Math.sin(t * 1.7), focus: 15 };
    } },
    // E3 — réception, tonneaux, arrêt : travelling latéral rapproché sur le replat, la poussière monte dans le contre-jour
    { name: 'E3', t0: 17.4, t1: 21.6, cam(t, st) {
      const u = (t - 17.4) / 4.2; const cp = carPos(st);
      const pos = [mix(-44, -63, sm(0, 1, u)), 0, mix(8, 3, u)]; pos[1] = gh(pos[0], pos[2]) + 1.25;
      return { pos, target: [cp[0], cp[1] + 0.9, cp[2]], fov: mix(34, 30, u), roll: 0.012, focus: 22 };
    } },
    // F1 — l'épave à contre-jour : le soleil rasant la découpe, la vapeur monte du capot ; la lumière commence à tomber
    { name: 'F1', t0: 21.6, t1: 24.8, cam(t, st) {
      const u = (t - 21.6) / 3.2; const cp = carPos(st);
      const pos = [cp[0] + mix(13, 10, u), 0, cp[2] + mix(-4, -2, u)]; pos[1] = gh(pos[0], pos[2]) + 0.5;
      const s = shake(t, 0.006, 0.8);
      return { pos, target: [cp[0] + s[0], cp[1] + 0.55 + s[1], cp[2] + s[2]], fov: mix(30, 24, u), roll: 0.006, focus: 12 };
    } },
    // F2 — heure bleue : feux de détresse, vus de l'arrière de l'épave, au ras du sol
    { name: 'F2', t0: 24.8, t1: 27.0, cam(t, st) {
      const u = (t - 24.8) / 2.2; const cp = carPos(st);
      const f = V.norm([st.model[0], 0, st.model[2]]); const r = [-f[2], 0, f[0]];
      const pos = [cp[0] - f[0] * mix(6.0, 4.6, u) + r[0] * mix(2.6, 1.4, u), 0, cp[2] - f[2] * mix(6.0, 4.6, u) + r[2] * mix(2.6, 1.4, u)]; pos[1] = gh(pos[0], pos[2]) + 0.5;
      return { pos, target: [cp[0] - f[0] * 1.2, cp[1] + 0.55, cp[2] - f[2] * 1.2], fov: 36, roll: 0, focus: 6 };
    } },
    // G — plan final : depuis la chaussée, derrière la glissière rompue ; la caméra monte et révèle, tout en bas, le point orange qui clignote
    { name: 'G', t0: 27.0, t1: 30.01, cam(t, st) {
      const u = clamp((t - 27.0) / 3.0, 0, 1);
      const pos = [mix(-11, -15, u), road + mix(1.6, 5.6, sm(0.05, 0.95, u)), mix(0.8, -0.4, u)];
      const az = -14.6 * F.deg, pit = -(8.0 + 2.0 * u) * F.deg;
      const d = [-Math.cos(az) * Math.cos(pit), Math.sin(pit), Math.sin(az) * Math.cos(pit)];
      return { pos, target: [pos[0] + d[0] * 60, pos[1] + d[1] * 60, pos[2] + d[2] * 60], fov: mix(46, 42, u), roll: 0, focus: 90 };
    } },
  ];
})(typeof globalThis !== 'undefined' ? globalThis : window);
