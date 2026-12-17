// ───────────────────────────────────────────────────────────────────────────
//  film.js — le montage : horloge du récit (temps de simulation ↔ temps du film), état de la voiture, soleil,
//  lumière, et appel des plans (shots.js). Tout est une fonction pure du temps du film t (s) → images reproductibles.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, W = F.World, Q = F.Q, V = F.V, M = F.M;
  const sm = F.smoothstep, clamp = F.clamp, mix = F.mix;
  const Film = F.Film = { FPS: 30, DUR: 30 };

  // ── horloge : t (film) → τ (simulation ; τ = 0 au début du freinage) ─────────────
  const ANCH = [[12.40, 0.58], [13.60, 0.72], [15.00, 1.25], [17.60, 2.85], [18.40, 3.05], [20.00, 4.30], [22.00, 6.00], [24.80, 8.80]];
  function mono(a, t) { // interpolation monotone (Fritsch–Carlson) sur les ancres
    const n = a.length; const h = [], d = [], m = [];
    for (let i = 0; i < n - 1; i++) { h[i] = a[i + 1][0] - a[i][0]; d[i] = (a[i + 1][1] - a[i][1]) / h[i]; }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const al = m[i] / d[i], be = m[i + 1] / d[i], s = al * al + be * be; if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * al * d[i]; m[i + 1] = k * be * d[i]; } }
    let i = 0; while (i < n - 2 && t > a[i + 1][0]) i++;
    const x = (t - a[i][0]) / h[i], x2 = x * x, x3 = x2 * x;
    return (2 * x3 - 3 * x2 + 1) * a[i][1] + (x3 - 2 * x2 + x) * h[i] * m[i] + (-2 * x3 + 3 * x2) * a[i + 1][1] + (x3 - x2) * h[i] * m[i + 1];
  }
  Film.simTime = function (t) {
    if (t < 5.0) return t - 13.0;
    if (t < 7.6) return t - 13.0;
    if (t < 10.0) return t - 12.8;
    if (t < 12.4) return t - 11.82;
    if (t < 24.8) return mono(ANCH, t);
    return 8.8 + (t - 24.8);
  };

  // ── voiture sur la route avant le freinage (cinématique) ─────────────────────────
  let SB = null;
  Film.approachPose = function (tau, v0, lane) {
    if (SB === null) SB = W.nearestRoad(1.35, 0, 5).s;
    const s = SB + v0 * tau; const r = W.roadAt(s);
    const rx = -r.tz, rz = r.tx; // droite du sens de marche
    const x = r.x + rx * (-lane), z = r.z + rz * (-lane);
    const yaw = Math.atan2(-r.tz, r.tx);
    return F.Sim.placeOnGround((a, b) => W.height(a, b), x, z, yaw);
  };

  // ── état complet de la voiture à l'instant t ─────────────────────────────────────
  const WHEEL_R = 0.31;
  Film.carState = function (t) {
    const P = F.Play.data, prm = P.params;
    const tau = Film.simTime(t);
    let pose, steer = 0, crashed = tau > 0.58;
    if (tau < 0) {
      const a = Film.approachPose(tau, prm.v0, -1.6);
      // petites oscillations de caisse (suspension, route)
      const wob = 0.0045 * Math.sin(tau * 2.3) + 0.003 * Math.sin(tau * 5.1 + 1);
      const wob2 = 0.003 * Math.sin(tau * 1.7 + 2);
      const qq = Q.mul(a.q, Q.fromYawPitchRoll(0, wob, wob2));
      pose = { q: qq, p: [a.p[0], a.p[1] + 0.006 * Math.sin(tau * 3.1), a.p[2]], v: [0, 0, 0] };
      steer = 0;
    } else pose = F.Play.car(Math.min(tau, P.N * P.dt - 0.01));
    const st = F.CarState.fromPose(pose.q, pose.p, { steer });
    // roues : angle et flou de rotation
    st.spin = [0, 0, 0, 0]; st.blur = [0, 0, 0, 0];
    const wr = (i, tt) => { // vitesse angulaire de la roue i à l'instant de simulation tt
      if (tt < 0) return prm.v0 / WHEEL_R;
      if (tt < 0.10) return prm.v0 / WHEEL_R * (1 - tt / 0.10); // blocage au freinage
      if (tt < 2.9) return 0;
      const s0 = [11, -9, 7, -13][i]; return s0 * Math.exp(-(tt - 2.9) / 4.0) * (tt < 4.5 ? 1.6 : 1);
    };
    for (let i = 0; i < 4; i++) {
      // intégrale numérique grossière (spin cumulé)
      let a = 0; const n = 80; const t1 = tau, t0 = -14; for (let k = 0; k < n; k++) { const tt = t0 + (t1 - t0) * (k + 0.5) / n; a += wr(i, tt) * (t1 - t0) / n; }
      st.spin[i] = -a; st.blur[i] = Math.min(2.6, Math.abs(wr(i, tau)) / 60);
    }
    st.hidden = 0;
    if (P.wheel && tau >= P.wheel.t0) { st.hidden = 1 << (P.params.wheelIdx || 1); const wh = F.Play.wheel(tau); if (wh) { st.loose = M.fromQuatPos(wh.q, wh.p); st.looseSpin = tau * 14; st.looseBlur = 0.3; } else st.hidden = 1 << (P.params.wheelIdx || 1); }
    // feux
    const ph = (t * 1.45) % 1; const blink = sm(0.0, 0.05, ph) * (1 - sm(0.45, 0.5, ph));
    st.brake = tau > -0.14 && tau < 3.0 ? 1 : 0;
    st.hazard = tau > 3.05 ? blink : 0;
    st.head = tau < 2.95 ? 1 : (tau < 4.2 ? 0.5 + 0.5 * Math.sin(tau * 40) : 0.45);
    st.deadHead = tau > 2.95 ? 1 : 0;
    { const rp = M.transformPoint(st.model, [-2.1, 0.75, 0.0]); st.plight = { pos: [rp[0], rp[1] + 0.3, rp[2]], I: st.hazard * 2.2, col: [1.0, 0.42, 0.06] }; }
    st.dirt = 0.38 + 0.25 * sm(2.9, 6, tau);
    st.ground = pose.p[1];
    st.inside = false; st.showInterior = false;
    // verres
    const gb = (t0, t1) => sm(t0, t1, tau);
    st.glass = [gb(3.0, 3.06), gb(3.9, 3.95), gb(3.4, 3.46)];
    // dégâts : événements de contact transformés dans le repère de la voiture
    st.dmg = Film.damage(tau);
    return st;
  };

  let DMG = null;
  Film.damage = function (tau) {
    if (!DMG) {
      const P = F.Play.data; const list = [];
      for (const e of P.events) {
        if (e.kind !== 'h' && e.kind !== 'r' && e.kind !== 'rail' && e.kind !== 'w') continue;
        if (e.speed === undefined || (e.kind !== 'rail' && e.speed < 3.0)) continue;
        const pose = F.Play.car(e.t); const R = Q.toMat3(pose.q);
        const d = [e.p[0] - pose.p[0], e.p[1] - pose.p[1], e.p[2] - pose.p[2]];
        const loc = [R[0] * d[0] + R[1] * d[1] + R[2] * d[2], R[3] * d[0] + R[4] * d[1] + R[5] * d[2], R[6] * d[0] + R[7] * d[1] + R[8] * d[2]];
        const n = e.n || [0, 1, 0]; let nl = [R[0] * n[0] + R[1] * n[1] + R[2] * n[2], R[3] * n[0] + R[4] * n[1] + R[5] * n[2], R[6] * n[0] + R[7] * n[1] + R[8] * n[2]];
        const nlen = Math.hypot(...nl) || 1; nl = nl.map(v => v / nlen);
        const sp = e.speed || 8;
        list.push({ t: e.t, c: loc, u: nl, A: clamp(0.03 + 0.014 * sp, 0.05, 0.3) * (e.kind === 'r' ? 1.5 : 1), R: clamp(0.42 + 0.03 * sp, 0.5, 1.15) * (e.kind === 'r' ? 1.3 : 1), speed: sp });
      }
      list.sort((a, b) => b.speed - a.speed);
      const keep = [];
      for (const d of list) { if (keep.length >= 11) break; if (keep.every(k => Math.hypot(k.c[0] - d.c[0], k.c[1] - d.c[1], k.c[2] - d.c[2]) > 0.5)) keep.push(d); }
      DMG = keep;
    }
    const out = [];
    for (const d of DMG) { const k = sm(d.t, d.t + 0.07, tau); if (k > 0) out.push({ c: d.c, u: d.u, R: d.R, A: d.A * k }); }
    return out;
  };

  // ── soleil et ambiance ─────────────────────────────────────────────────────────────
  Film.sunEl = function (t) { // degrés
    const a = 5.1 - 0.7 * clamp(t / 22, 0, 1);
    const e = mix(a, -2.6, sm(22.4, 26.0, t));
    return e - 0.8 * sm(26.0, 30, t);
  };
  Film.exposure = function (t) {
    const day = 0.9; const dusk = 4.4 * sm(22.8, 27.2, t);
    return day * Math.pow(2, dusk * 1.0);
  };

  // ── montage : choix du plan et rendu d'une image ──────────────────────────────────────
  Film.shotAt = function (t) { for (const s of F.Shots.list) if (t >= s.t0 && t < s.t1) return s; return F.Shots.list[F.Shots.list.length - 1]; };

  Film.setup = function (R, t) {
    const el = Film.sunEl(t) * F.deg;
    R.updateSky(el);
    const dusk = sm(23.0, 27.5, t);
    R.fog = { x: mix(5e-5, 7e-5, dusk), y: 1500, z: mix(0.9, 1.0, dusk) };
    R.mist = { y0: mix(150, 190, dusk), H: 120, dens: mix(4e-4, 9e-4, dusk) };
    R.cloud = { cover: 0.0, speed: 1, alt: 4200 };
    R.exposure = Film.exposure(t);
    // post-traitement : pellicule, optique, fondus
    const fadeIn = sm(0.0, 1.0, t), fadeOut = 1 - sm(29.2, 29.95, t);
    R.pp = { bloom: 0.03 + 0.025 * dusk, streak: 0.40 - 0.1 * dusk, flare: 0.10 * (1 - sm(21.5, 23.5, t)), thr: 6.0, vignette: 0.30, sat: 1.0, contrast: 0.28, ca: 0.004,
      temp: 0.0, shadowTint: 0.6, highTint: 0.5, grain: 0.012 + 0.006 * dusk, fade: fadeIn * fadeOut,
      title: sm(27.6, 28.6, t), frame: Math.round(t * 30) };
    // plan B : le soleil passe derrière la voiture — on garde le voile mais pas au point de la dissoudre
    const kB = sm(5.0, 5.4, t) * (1 - sm(7.2, 7.6, t));
    R.pp.bloom *= 1 - 0.55 * kB; R.pp.streak *= 1 - 0.8 * kB; R.pp.flare *= 1 - 0.8 * kB;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
