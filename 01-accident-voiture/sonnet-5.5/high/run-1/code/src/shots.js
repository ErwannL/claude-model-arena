// shots.js — the camera work. Each shot is a function of film time.
export function buildShots(ctx) {
  const { THREE, W, sim, carPose, preAt, car, deer, warp } = ctx;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const easeIn = (t) => { t = clamp(t, 0, 1); return t * t; };
  const easeOut = (t) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const gy = (x, z) => W.terrainH(x, z);
  const rp = (s, d, h = 0) => { const p = W.roadPoint(s, d); return V(p.x, gy(p.x, p.z) + h, p.z); };
  const GROUND = -0.58;
  const cw = (tw, l) => { const cp = carPose(tw); return V(l[0], l[1] + GROUND, l[2]).applyQuaternion(cp.q).add(cp.p); };
  const cdir = (tw, l) => V(l[0], l[1], l[2]).applyQuaternion(carPose(tw).q);
  const shake = (t, a, f = 1) => V(Math.sin(t * 7.3 * f) * 0.6 + Math.sin(t * 13.1 * f + 1) * 0.4, Math.sin(t * 8.9 * f + 2) * 0.6 + Math.sin(t * 15.7 * f) * 0.4, Math.sin(t * 6.1 * f + 4) * 0.5 + Math.sin(t * 11.3 * f + 3) * 0.5).multiplyScalar(a);
  const aim = (pos, heading, pitch) => V(pos.x + Math.cos(pitch) * Math.cos(heading), pos.y + Math.sin(pitch), pos.z + Math.cos(pitch) * Math.sin(heading));
  const carS = (tw) => W.roadQuery(carPose(tw).p.x, carPose(tw).p.z, {}).s;
  const sDeer = 0.0;

  const shots = [];
  const add = (t0, t1, look, fn, extra = {}) => shots.push({ t0, t1, look, fn, ...extra });

  // ---- A. reveal from the meadow: from the stars down to the tiny car on the mountain road ----
  const camA = rp(-198, 80, 3.0);
  add(0, 4.7, 'night', (tf, u, tw) => {
    const pc = carPose(tw).p;
    const pos = camA.clone().add(V(mix(-1.5, 3.5, u), u * 0.5, 0));
    const hz = Math.hypot(pc.x - pos.x, pc.z - pos.z);
    const heading = Math.atan2(pc.z - pos.z, pc.x - pos.x);
    const pitchCar = Math.atan2(pc.y + 3 - pos.y, hz);
    const pitch = pitchCar + 0.05 + mix(0.5, 0.0, easeOut(clamp(u * 1.4, 0, 1)));
    return { pos, target: aim(pos, heading + mix(-0.05, 0.0, ease(u)), pitch), fov: mix(34, 27, ease(u)) };
  });
  // ---- B. head-on pass, low on the left shoulder ----
  add(4.7, 6.55, 'night', (tf, u, tw) => {
    const pos = rp(-139, -2.7, 0.5).add(shake(tf, 0.008));
    const base = V(-1, 0, 0); // look back along the road
    const rd = W.roadAt(-139);
    const heading = Math.atan2(-rd.tz, -rd.tx) - 0.1;
    return { pos, target: aim(pos, heading, 0.02), fov: mix(26, 30, u), ca: 0.002 };
  });
  // ---- C. chase: rear left quarter ----
  add(6.55, 8.5, 'night', (tf, u, tw) => {
    const cp = carPose(tw);
    const off = V(-6.4 + u * 0.8, 1.0 + u * 0.5, -3.0 - u * 0.5);
    const pos = off.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), 0)).applyQuaternion(cp.q).add(cp.p).add(shake(tf, 0.02));
    const tgt = cw(tw, [0.2, 0.9, 0]);
    return { pos, target: tgt, fov: 38, ca: 0.0015 };
  });
  // ---- D. interior, behind the driver ----
  add(8.5, 10.6, 'night', (tf, u, tw) => {
    const pos = cw(tw, [-0.33, 1.25, -0.36]).add(shake(tf, 0.004, 1.5));
    const tgt = cw(tw, [3.5, 1.2 + 0.02 * Math.sin(tf * 2), -0.12]);
    return { pos, target: tgt, fov: mix(62, 56, u), hideDriver: true };
  });
  // ---- E. headlight POV: the deer ----
  add(10.6, 12.9, 'night', (tf, u, tw) => {
    const pos = cw(tw, [1.6, 0.88, 0.0]).add(shake(tf, 0.006, 1.4));
    const dpos = deerPos(tf);
    const tgt = dpos.clone().add(V(0, 0.95, 0));
    const tgtBlend = cw(tw, [30, 0.7, 0]).lerp(tgt, ease((tf - 10.6) / 1.6));
    return { pos, target: tgtBlend, fov: mix(46, 19, easeIn(u)), headMul: 8 };
  });
  // ---- F. interior: the swerve ----
  add(12.9, 13.5, 'night', (tf, u, tw) => {
    const pos = cw(tw, [-0.33, 1.25, -0.36]).add(shake(tf, 0.02, 2.4));
    const tgt = cw(tw, [3.5, 1.15, -0.1 + u * 0.8]);
    return { pos, target: tgt, fov: 62 - u * 4, rollAbs: 0.03 + u * 0.14, ca: 0.003, hideDriver: true };
  });
  // ---- G. rail impact from the road ahead ----
  const impactP = V(-26, 93.4, 5.2);
  add(13.5, 15.25, 'night', (tf, u, tw) => {
    const pos = rp(-4, -2.6, 0.75).add(shake(tf, 0.012));
    const cpos = carPose(tw).p;
    const tgt = impactP.clone().lerp(cpos, ease(u) * 0.85).add(V(0, 0.4, 0));
    return { pos, target: tgt, fov: mix(34, 30, u), ca: 0.003 };
  });
  // ---- H. airborne, from the meadow ----
  add(15.25, 16.45, 'night', (tf, u, tw) => {
    const pos = V(-36, gy(-36, 30) + 1.3, 34).add(shake(tf, 0.008));
    const cpos = carPose(tw).p;
    return { pos, target: cpos.clone().add(V(0, 0.3, 0)), fov: mix(32, 40, u) };
  });
  // ---- I. landing, from the meadow side ----
  add(16.45, 18.0, 'night', (tf, u, tw) => {
    const pos = V(18 - u * 4, gy(18, 52) + 1.3, 52).add(shake(tf, 0.01));
    const cpos = carPose(tw).p;
    return { pos, target: cpos.clone().add(V(0, 0.4, 0)), fov: mix(30, 34, u), ca: 0.003 };
  });
  // ---- J. the roll comes toward us ----
  add(18.0, 19.8, 'night', (tf, u, tw) => {
    const pos = V(-12, gy(-12, 78) + 1.0, 78).add(shake(tf, 0.012));
    const cpos = carPose(tw).p;
    return { pos, target: cpos.clone().add(V(0, 0.2, 0)), fov: mix(28, 34, u), ca: 0.003 };
  });
  // ---- K. settle, wide ----
  add(19.8, 21.7, 'night', (tf, u, tw) => {
    const pos = V(22 - u * 3, gy(22, 56) + 1.5, 56).add(shake(tf, 0.004));
    const cpos = carPose(tw).p;
    return { pos, target: cpos.clone().add(V(0, 0.6, 0)), fov: 30 - u * 3 };
  });
  // ---- L. push-in on the wreck, headlight dying ----
  add(21.7, 23.4, 'night', (tf, u, tw) => {
    const cpos = carPose(tw).p;
    const pos = V(mix(-13, -8, ease(u)), gy(-9, 56) + mix(1.5, 0.75, ease(u)), mix(60, 55, ease(u)));
    return { pos, target: cpos.clone().add(V(0.3, 0.1, 0)), fov: mix(30, 26, ease(u)) };
  });
  // ---------- DAWN ----------
  const wreckP = () => carPose(40).p;
  // ---- M. morning, the wreck in the grass, steam rising ----
  add(23.7, 25.3, 'dawn', (tf, u, tw) => {
    const w = wreckP();
    const pos = V(mix(-27, -21, ease(u)), gy(-25, 62) + 0.5, mix(58, 55, u));
    return { pos, target: V(w.x + 0.5, w.y + 0.45, w.z), fov: mix(30, 26, u), focus: w, shadowR: 70 };
  });
  // ---- P. the star, through the broken window ----
  const starW = () => { const m = cw(40, [0.15, 1.33, -0.05]); return m.add(V(0, -0.17, 0)); };
  add(25.3, 26.7, 'dawn', (tf, u, tw) => {
    const sw = starW(); const out = cdir(40, [0, 0, -1]); out.y = 0; out.normalize();
    const pos = sw.clone().addScaledVector(out, mix(1.9, 1.35, ease(u))).add(V(0, -0.04, 0)).add(shake(tf, 0.003, 0.7));
    return { pos, target: sw.clone().add(V(0, 0.03, 0)), fov: mix(22, 15, ease(u)), focus: sw, shadowR: 12 };
  });
  // ---- N. the stag at the broken rail, looking down at the wreck ----
  add(26.7, 28.6, 'dawn', (tf, u, tw) => {
    const gp = rp(-26, 4.6, 0);
    const pos = V(mix(8, 5, ease(u)), gy(8, 60) + 1.3, mix(64, 62, u));
    const tgt = V(mix(-15, -18, u), 88.5, mix(27, 22, u));
    return { pos, target: tgt, fov: mix(23, 18, u), focus: V(-14, 84, 28), shadowR: 80 };
  });
  // ---- O. crane up, the valley wakes ----
  add(28.6, 30.1, 'dawn', (tf, u, tw) => {
    const e = ease(u);
    const pos = V(mix(-62, -48, e), mix(86, 150, e), mix(46, 40, e));
    const tgt = V(mix(120, 160, e), mix(66, 70, e), mix(-6, -16, e));
    return { pos, target: tgt, fov: mix(34, 44, e), focus: V(-20, 80, 30), shadowR: 120 };
  });

  // ---------- deer animation ----------
  function deerPos(tf) {
    // walks out of the verge onto the road, stops in the beams
    const u = clamp((tf - 10.2) / 2.2, 0, 1);
    const d = mix(-6.2, -0.9, ease(u));
    const p = rp(sDeer, d, 0);
    return p;
  }
  const rail = W.roadPoint(-26, 4.6);
  function animate(tf, tw, st) {
    deer.root.visible = true;
    const rd = W.roadAt(sDeer);
    if (tf < 14.5) {
      const p = deerPos(tf);
      deer.root.position.copy(p);
      const walking = tf < 12.4 && tf > 10.2;
      const phase = tf * 5.2;
      // faces the oncoming car, head turning toward the lights
      deer.root.rotation.set(0, -(rd.th + Math.PI) + 0.35 * (1 - ease((tf - 10.2) / 1.8)) - 0.0, 0);
      deer.pose({ walk: walking ? 1 : 0, phase, headUp: 0, headLook: 0.1 + 0.4 * ease((tf - 11.5) / 1.0), eye: tf > 10.4 ? 5.0 : 0 });
      deer.root.position.y += 0.0;
    } else if (tf < 23.7) {
      deer.root.visible = false;
    } else {
      // dawn: the stag at the broken rail, then walks away along the road
      const rdd = W.roadAt(-26);
      const g = rp(-26, 4.9, 0);
      const t0 = 26.0, tleave = 27.6;
      const walkU = clamp((tf - tleave) / 3.0, 0, 1);
      const away = walkU * 5.5;
      deer.root.position.set(g.x + rdd.tx * away - rdd.rx * 0.0, g.y, g.z + rdd.tz * away);
      // initially facing the meadow (right vector), then turns to walk along the road (+tangent)
      const faceRight = -Math.atan2(rdd.rz, rdd.rx), faceFwd = -Math.atan2(rdd.tz, rdd.tx);
      const turn = ease((tf - 27.2) / 0.9);
      deer.root.rotation.set(0, faceRight + (faceFwd - faceRight) * turn, 0);
      deer.pose({ walk: tf > tleave ? 1 : 0, phase: (tf - tleave) * 5.0, headLook: -0.35 + 0.5 * turn, headTurn: 0.0, eye: 0 });
    }
  }
  const fadeAt = (tf) => Math.min(ease(tf / 0.9), 1 - ease((tf - 29.3) / 0.8), tf < 22.9 ? 1 : (tf < 23.3 ? 1 - ease((tf - 22.9) / 0.4) : (tf < 23.7 ? 0 : ease((tf - 23.7) / 0.5))));
  return {
    at(tf) {
      if (window.film && window.film.debug) return window.film.debug;
      let s = shots.find((x) => tf >= x.t0 && tf < x.t1) || shots[shots.length - 1];
      const u = clamp((tf - s.t0) / (s.t1 - s.t0), 0, 1);
      const tw = warp(tf);
      const r = s.fn(tf, u, tw);
      r.look = s.look; r.fade = fadeAt(tf);
      return r;
    },
    animate,
    stamp(tf) {
      const f = (a, b, c, d) => ease((tf - a) / (b - a)) * (1 - ease((tf - c) / (d - c)));
      if (tf < 4) return { text: '18:47', o: 0.9 * f(0.8, 1.6, 3.0, 3.8) };
      if (tf > 23.5) return { text: '06:12', o: 0.9 * f(24.0, 24.7, 25.1, 25.7) };
      return { text: '', o: 0 };
    },
    list: shots,
  };
}
