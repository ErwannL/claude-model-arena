// story.js — le récit : chronologie, trajectoire de la voiture, cerf, silhouette, lumière, caméras, particules, traces.
// Tout est fonction pure du temps : n'importe quelle image peut être calculée seule.
import * as W from './world.js';
import { CAR, STAG, HUMAN, ARM, RACK, EMI } from './models.js';
import { keys, keysE, lerp, sat, sstep, lstep, smooth, smoother, clamp, easeOut, easeIn, easeInOut, easeOutCubic, noise1, noise2, DEG, TAU,
  add, sub, mul, norm, cross, dot, len, madd, mix3, m4, m4mul, m4mulN, m4translate, m4rotX, m4rotY, m4rotZ, m4scale, m4point, m4dir, rng, hash1 } from './math.js';

export const FPS = 30, DURATION = 30, FRAMES = FPS * DURATION;

// ================================================================ repères du monde
const V0 = 20;                         // m/s sur la route
export const T0 = 12.0;                // début de l'embardée (temps du monde)
const S_SW = W.S_BEND - 22;            // abscisse au début de l'embardée
const S_STAG = S_SW + 27, D_STAG = -0.9;
const roadPoint = (s, d = 0) => { const r = W.roadAt(s); return [r.x + r.rx * d, r.z + r.rz * d]; };
const roadYaw = s => { const r = W.roadAt(s); return Math.atan2(-r.tx, -r.tz); };
const ground = (x, z) => W.height(x, z);
const azDir = a => [Math.sin(a), 0, -Math.cos(a)];     // azimut : 0 = nord (−Z), 90° = est (+X)
const azRight = a => [Math.cos(a), 0, Math.sin(a)];

// --- trajectoire après T0 : clés (temps relatif, distance parcourue), puis points du monde
const H0 = roadYaw(S_SW);
const pathKeys = (() => {
  const K = [];
  const rd = (t, ds, d) => K.push([t, roadPoint(S_SW + ds, d)]);
  rd(-1.0, -20, 0); rd(-0.5, -10, 0); rd(0, 0, 0); rd(0.45, 8.8, 0.45); rd(0.90, 17.0, 1.35); rd(1.35, 24.5, 2.15); rd(1.80, 31.2, 3.05);
  const E = K[K.length - 1][1], Pm = K[K.length - 2][1];
  let u = [E[0] - Pm[0], E[1] - Pm[1]]; const ul = Math.hypot(u[0], u[1]); u = [u[0] / ul, u[1] / ul];
  const r = [-u[1], u[0]];
  const off = (t, a, b) => K.push([t, [E[0] + u[0] * a + r[0] * b, E[1] + u[1] * a + r[1] * b]]);
  off(2.0, 2.8, 0.15); off(2.5, 9.1, 0.6); off(3.0, 14.8, 1.4); off(3.3, 18.3, 2.0);
  off(3.8, 23.6, 3.4); off(4.3, 28.4, 5.2); off(4.8, 32.5, 7.2); off(5.3, 35.8, 9.0); off(5.6, 37.3, 9.9); off(5.75, 37.55, 10.0); off(5.9, 37.6, 10.0); off(9, 37.6, 10.0);
  return { K, E, u, r };
})();
export const EXIT = pathKeys.E;
const offP = (a, b) => [EXIT[0] + pathKeys.u[0] * a + pathKeys.r[0] * b, EXIT[1] + pathKeys.u[1] * a + pathKeys.r[1] * b];
const REST_XZ = pathKeys.K[pathKeys.K.length - 1][1];
const P_STAG = roadPoint(S_STAG, D_STAG);
const T_ROLL0 = 1.95, T_ROLL1 = 3.30, T_HIT = 5.62, T_DUMP = 5.84;

// brèche : là où la voiture franchit le bourrelet de neige (c'est lui qui la fait basculer)
const T_BANK = (() => { for (let t = 1.2; t < 3; t += 0.005) { const p = keys(pathKeys.K, t); if (W.roadSD(p[0], p[1]).d > W.BANK_D) return t; } return T_ROLL0; })();
export const BREACH = keys(pathKeys.K, T_BANK);
// après l'accident, le cerf vient se poster dans la brèche, au départ des traces
const S_BREACH = W.roadSD(BREACH[0], BREACH[1]).s;
const P_STAG2 = roadPoint(S_BREACH - 0.3, W.BANK_D - 0.45);
export const STAG2_POS = [P_STAG2[0], ground(P_STAG2[0], P_STAG2[1]) + 0.02, P_STAG2[1]];
// orientation finale : la voiture a fait demi-tour, son nez regarde ses propres traces
const YAW_REST = Math.atan2(-(P_STAG2[0] - REST_XZ[0]), -(P_STAG2[1] - REST_XZ[1])) + 0.06;
const yawKeys = (() => {
  let end = YAW_REST; while (end - H0 < 1.5) end += TAU; while (end - H0 > 1.5 + TAU) end -= TAU;
  const d = end - H0;
  return [[-1, 0], [0, 0], [0.45, -0.15], [0.90, 0.08], [1.35, 0.58], [1.80, 1.10], [2.0, 1.32], [2.5, 1.72], [3.0, 2.02], [3.3, 2.20],
    [3.8, lerp(2.2, d, 0.40)], [4.3, lerp(2.2, d, 0.68)], [4.8, lerp(2.2, d, 0.87)], [5.3, lerp(2.2, d, 0.97)], [5.6, d - 0.02], [5.9, d], [9, d]].map(k => [k[0], k[1] + H0]);
})();
// le grand sapin : juste derrière le coffre de la voiture à l'arrêt
{
  const back = [Math.sin(YAW_REST), Math.cos(YAW_REST)], right = [Math.cos(YAW_REST), -Math.sin(YAW_REST)];
  W.setHeroFir(REST_XZ[0] + back[0] * 2.32 + right[0] * 0.42, REST_XZ[1] + back[1] * 2.32 + right[1] * 0.42);
}
export const REST = [REST_XZ[0], ground(REST_XZ[0], REST_XZ[1]), REST_XZ[1]];
export const STAG_POS = [P_STAG[0], W.roadY(S_STAG), P_STAG[1]];

// --- le tableau final : axe de la caméra, soleil, place de la silhouette
const SUN_AZ = 24 * DEG;                                   // l'aube se lève dans l'axe de la vallée
const AX = 13 * DEG;                                       // axe du dernier plan (depuis la brèche, le long des traces)
const CAM_END = add(add(STAG2_POS, mul(azDir(AX), -5.7)), mul(azRight(AX), 1.75));
const FIG = (() => { const p = add(CAM_END, mul(azDir(AX + 4.6 * DEG), 47.5)); return [p[0], ground(p[0], p[2]), p[2]]; })();
const FIG_YAW = -SUN_AZ - 0.05;                            // face au soleil

// hauteur du centre de gravité au-dessus du sol pour un angle de tonneau donné (boîte qui roule)
function support(roll) {
  const c = Math.cos(roll), s = Math.sin(roll); let m = 1e9;
  for (const [x, y] of [[-0.78, -0.55], [0.78, -0.55], [-0.70, 0.85], [0.70, 0.85]]) m = Math.min(m, x * s + y * c);
  return -m;
}

// ================================================================ voiture
// état complet de la voiture à l'instant tw (temps du monde)
export function carAt(tw) {
  const t = tw - T0;
  let x, z, yaw, speed, spin, steer = 0, lean = 0, dive = 0, rollA = 0, hop = 0;
  if (t < 0) {
    const s = S_SW + V0 * t, r = W.roadAt(s);
    x = r.x; z = r.z; yaw = Math.atan2(-r.tx, -r.tz); speed = V0; spin = s / CAR.wheelR;
    // courbure → roulis de caisse et braquage
    const r2 = W.roadAt(s + 3), r1 = W.roadAt(s - 3);
    let dy = Math.atan2(-r2.tx, -r2.tz) - Math.atan2(-r1.tx, -r1.tz); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const kappa = dy / 6;
    steer = kappa * 2.3 * 1.1; lean = -kappa * V0 * V0 * 0.011;
    dive = -0.03 * sstep(-0.28, -0.05, t);
  } else {
    const p = keys(pathKeys.K, t); x = p[0]; z = p[1];
    yaw = keys(yawKeys, t);
    const p2 = keys(pathKeys.K, t + 0.02); speed = Math.hypot(p2[0] - x, p2[1] - z) / 0.02;
    spin = S_SW / CAR.wheelR;
    steer = keysE([[0, 0], [0.2, -0.30], [0.55, 0.42], [1.1, 0.55], [1.9, 0.5], [3.3, 0.2], [5.6, -0.15]], t);
    lean = keysE([[0, 0], [0.25, 0.05], [0.6, -0.05], [1.0, -0.085], [1.8, -0.10], [T_ROLL0, -0.12], [T_ROLL0 + 0.05, 0], [9, 0]], t);
    dive = keysE([[0, -0.03], [0.5, -0.045], [1.8, -0.03], [T_ROLL0, 0], [9, 0]], t);
    if (t > T_ROLL0 && t < T_ROLL1) {
      const u = (t - T_ROLL0) / (T_ROLL1 - T_ROLL0);
      rollA = -TAU * (0.5 - 0.5 * Math.cos(Math.PI * Math.pow(u, 0.92)));   // un tonneau complet, vers la droite
      hop = 0.55 * Math.sin(Math.PI * u) + 0.25 * Math.sin(TAU * u) * (1 - u);
    }
  }
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const fwd = [-sy, -cy], right = [cy, -sy];
  // hauteur du sol sous les quatre roues
  const wp = (lx, lz) => { const wx = x + right[0] * lx - fwd[0] * lz, wz = z + right[1] * lx - fwd[1] * lz; return ground(wx, wz); };
  const hFL = wp(-CAR.track, -CAR.axF), hFR = wp(CAR.track, -CAR.axF), hRL = wp(-CAR.track, -CAR.axR), hRR = wp(CAR.track, -CAR.axR);
  const gy = (hFL + hFR + hRL + hRR) / 4;
  let pitch = Math.atan2((hFL + hFR) / 2 - (hRL + hRR) / 2, CAR.axF - CAR.axR);
  let rollT = -Math.atan2((hFL + hRL) / 2 - (hFR + hRR) / 2, 2 * CAR.track);
  let y = gy, bounce = 0;
  const rolling = t > T_ROLL0 && t < T_ROLL1;
  if (rolling) {
    const u = (t - T_ROLL0) / (T_ROLL1 - T_ROLL0), k = sstep(0, 0.15, u) * (1 - sstep(0.85, 1, u));
    pitch = lerp(pitch, 0.10 * Math.sin(TAU * u), k); rollT = lerp(rollT, 0, k);
  }
  if (t >= T_ROLL1) {   // réception : la caisse s'écrase puis rebondit
    const u = t - T_ROLL1; bounce = -0.11 * Math.exp(-u * 4.5) * Math.cos(u * 13);
    lean += 0.07 * Math.exp(-u * 3.5) * Math.sin(u * 11); dive += 0.04 * Math.exp(-u * 4) * Math.sin(u * 9 + 1);
  }
  if (t >= T_HIT) { const u = t - T_HIT; dive += -0.05 * Math.exp(-u * 6) * Math.sin(u * 16); lean += 0.02 * Math.exp(-u * 5) * Math.sin(u * 14); }
  // petites vibrations de la route
  if (t < T_ROLL0) { const a = speed / V0; bounce += 0.006 * a * noise1(tw * 11); lean += 0.004 * a * noise1(tw * 7 + 5); dive += 0.003 * a * noise1(tw * 9 + 9); }

  // châssis (roues) puis caisse (suspension)
  let chassis;
  if (rolling) {
    const h = support(rollA) + hop;
    chassis = m4mulN(m4translate(x, gy + h, z), m4rotY(yaw), m4rotX(pitch), m4rotZ(rollA), m4translate(0, -0.55, 0));
  } else {
    chassis = m4mulN(m4translate(x, y, z), m4rotY(yaw), m4rotX(pitch), m4rotZ(rollT));
  }
  const body = rolling ? chassis : m4mulN(chassis, m4translate(0, 0.30 + bounce, 0), m4rotZ(lean), m4rotX(dive), m4translate(0, -0.30, 0));
  const wheels = [];
  for (const [sx, az, front] of [[-1, CAR.axF, 1], [1, CAR.axF, 1], [-1, CAR.axR, 0], [1, CAR.axR, 0]]) {
    let m = m4mul(chassis, m4translate(sx * CAR.track, CAR.wheelR, -az));
    if (front) m = m4mul(m, m4rotY(steer));
    m = sx < 0 ? m4mulN(m, m4rotY(Math.PI), m4rotX(spin)) : m4mul(m, m4rotX(-spin));
    wheels.push(m);
  }
  return { t, x, z, y: gy, yaw, speed, chassis, body, wheels, rolling, rollA, fwd: [fwd[0], 0, fwd[1]], right: [right[0], 0, right[1]], steer };
}
const carVel = tw => { const a = carAt(tw - 0.01), b = carAt(tw + 0.01); return [(b.x - a.x) / 0.02, 0, (b.z - a.z) / 0.02]; };

// ================================================================ bagages de la galerie
// sur le toit jusqu'au tonneau, puis en vol balistique, puis à demi enfouis dans la neige
const T_LAUNCH = T0 + T_ROLL0 + 0.22;
const DEBRIS = (() => {
  const c0 = carAt(T_LAUNCH), vel = carVel(T_LAUNCH), g = 9.81;
  const sp = Math.hypot(vel[0], vel[2]), lat = [-vel[2] / sp, 0, vel[0] / sp];          // droite du sens de marche
  const mk = (name, kv, side, vy, spin, half, restTilt) => {
    const local = [RACK[name][0], RACK.y + RACK[name][1], RACK.z];
    const p0 = m4point(c0.body, local);
    const v0 = [vel[0] * kv + lat[0] * side, vy, vel[2] * kv + lat[2] * side];
    let tl = 0, pl = p0;
    for (let t = 0.05; t < 5; t += 1 / 240) {
      const p = [p0[0] + v0[0] * t, p0[1] + v0[1] * t - 0.5 * g * t * t, p0[2] + v0[2] * t];
      if (p[1] < ground(p[0], p[2]) + half) { tl = t; pl = p; break; }
    }
    return { name, local, p0, v0, tl, pl, spin, half, restTilt, yaw0: c0.yaw };
  };
  return [
    mk('suitcase', 0.86, -1.5, 4.6, [5.2, 3.1, 1.4], 0.14, [0.10, 0.22]),
    mk('duffel', 1.04, 3.1, 5.8, [3.5, 6.0, 2.2], 0.11, [0.0, 0.0]),
    mk('skis', 0.70, -2.4, 6.6, [7.5, 2.2, 3.4], 0.03, [0.42, 0.10]),
  ];
})();
function propsAt(tw, car) {
  const out = [];
  for (const D of DEBRIS) {
    const tau = tw - T_LAUNCH;
    if (tau < 0) { out.push([D.name, m4mul(car.body, m4translate(D.local[0], D.local[1], D.local[2]))]); continue; }
    let p, rx, rz, yaw;
    if (tau < D.tl) {
      p = [D.p0[0] + D.v0[0] * tau, D.p0[1] + D.v0[1] * tau - 4.905 * tau * tau, D.p0[2] + D.v0[2] * tau];
      rx = D.spin[0] * tau; rz = D.spin[1] * tau; yaw = D.yaw0 + D.spin[2] * tau;
    } else {
      const u = tau - D.tl, k = 3.4, e = (1 - Math.exp(-k * u)) / k;
      const x = D.pl[0] + D.v0[0] * 0.45 * e, z = D.pl[2] + D.v0[2] * 0.45 * e;
      p = [x, ground(x, z) + D.half * 0.55 - 0.05 * sat(u * 3), z];
      const settle = 1 - Math.exp(-u * 9);
      const ax = D.spin[0] * D.tl, az = D.spin[1] * D.tl;
      rx = lerp(ax, Math.round(ax / Math.PI) * Math.PI + D.restTilt[0], settle);
      rz = lerp(az, Math.round(az / Math.PI) * Math.PI + D.restTilt[1], settle);
      yaw = D.yaw0 + D.spin[2] * (D.tl + 0.25 * (1 - Math.exp(-u * 4)));
    }
    out.push([D.name, m4mulN(m4translate(p[0], p[1], p[2]), m4rotY(yaw), m4rotX(rx), m4rotZ(rz))]);
  }
  return out;
}

// ================================================================ cerf
const STAG_YAW = roadYaw(S_STAG) - Math.PI / 2 - 0.42;
const STAG2_YAW = Math.atan2(-(REST[0] - STAG2_POS[0]), -(REST[2] - STAG2_POS[2])) + 1.08;     // presque de profil, la tête tournée vers le pré
function stagAt(tw, mode, look) {
  // mode 0 : sur la route, face aux phares ; 1 : dans la brèche, il regarde en contrebas
  let pos, yaw, hy, hp;
  const toward = (p, lim) => { let a = Math.atan2(-(p[0] - pos[0]), -(p[2] - pos[2])) - yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); return clamp(a, -lim, lim); };
  if (mode === 0) {
    pos = STAG_POS; yaw = STAG_YAW;
    const c = carAt(tw);
    hy = toward([c.x, 0, c.z], 1.75) * 0.9; hp = 0.03;
  } else {
    pos = STAG2_POS; yaw = STAG2_YAW;
    hy = toward(look || REST, 1.5) + 0.03 * noise1(tw * 0.5); hp = -0.10 + 0.012 * Math.sin(tw * 1.9);
  }
  return { pos, yaw, hy, hp };
}
function stagMatrices(s) {
  const M = m4mul(m4translate(s.pos[0], s.pos[1], s.pos[2]), m4rotY(s.yaw));
  const headM = m4mulN(M, m4translate(STAG.neck[0], STAG.neck[1], STAG.neck[2]), m4rotY(s.hy), m4rotX(s.hp));
  return { M, headM };
}
const stagLocal = p => [p[0] - STAG.neck[0], p[1] - STAG.neck[1], p[2] - STAG.neck[2]];
const STAG_EYES = [stagLocal([-0.082, 1.795, -1.005]), stagLocal([0.082, 1.795, -1.005])], STAG_MUZZLE = stagLocal([0, 1.64, -1.30]);

// ================================================================ silhouette
// matrice d'un segment modélisé vers −Y, de p0 à p1 (dans le repère du parent)
function segM(p0, p1) {
  const Y = norm(sub(p0, p1));
  let X = cross(Y, Math.abs(Y[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1]); X = norm(X);
  const Z = cross(X, Y);
  const m = m4(); m[0] = X[0]; m[1] = X[1]; m[2] = X[2]; m[4] = Y[0]; m[5] = Y[1]; m[6] = Y[2]; m[8] = Z[0]; m[9] = Z[1]; m[10] = Z[2]; m[12] = p0[0]; m[13] = p0[1]; m[14] = p0[2];
  return m;
}
// pose : {lean, bob, handL, handR (positions des mains dans le repère du buste), poleL, poleR}
function humanParts(pos, yaw, pose) {
  const base = m4mul(m4translate(pos[0], pos[1] - 0.09, pos[2]), m4rotY(yaw));       // les bottes s'enfoncent dans la neige
  const torso = m4mulN(base, m4translate(0, HUMAN.hip + (pose.bob || 0), 0), m4rotX(pose.lean || 0), m4translate(0, -HUMAN.hip, 0));
  const parts = [['torso', torso]];
  for (const sx of [-1, 1]) {
    parts.push(['leg', m4mulN(base, m4translate(sx * HUMAN.hipX, HUMAN.hip, 0), m4rotZ(sx * 0.035), m4rotX(sx < 0 ? (pose.legL || 0) : (pose.legR || 0)))]);
    const S = [sx * HUMAN.shoulderX, HUMAN.shoulder, 0];
    let H = sx < 0 ? pose.handL : pose.handR;
    if (!H) H = [sx * 0.245, HUMAN.shoulder - 0.585, 0.03];
    const pole = norm((sx < 0 ? pose.poleL : pose.poleR) || [sx * 0.3, 0, 1]);
    // cinématique inverse à deux segments
    let d = sub(H, S), dl = len(d); const L = ARM.upper + ARM.fore;
    if (dl > L * 0.999) { d = mul(d, L * 0.999 / dl); dl = L * 0.999; H = add(S, d); }
    const h = Math.sqrt(Math.max(ARM.upper * ARM.upper - dl * dl / 4, 0));
    const dn = mul(d, 1 / dl);
    let pp = sub(pole, mul(dn, dot(pole, dn))); pp = norm(pp);
    const E = add(add(S, mul(d, 0.5)), mul(pp, h));
    parts.push(['armU', m4mul(torso, segM(S, E))]);
    parts.push(['armF', m4mul(torso, segM(E, H))]);
  }
  return parts;
}

// ================================================================ lumière
const sunDirAt = el => { const e = el * DEG; return [Math.cos(e) * Math.sin(SUN_AZ), Math.sin(e), -Math.cos(e) * Math.cos(SUN_AZ)]; };
const PAL = {
  skyZen: [[0, [0.005, 0.012, 0.045]], [0.6, [0.016, 0.042, 0.135]], [1, [0.028, 0.080, 0.250]]],
  skyMid: [[0, [0.018, 0.042, 0.115]], [0.6, [0.060, 0.120, 0.280]], [1, [0.105, 0.200, 0.430]]],
  skyHor: [[0, [0.055, 0.090, 0.180]], [0.6, [0.165, 0.175, 0.280]], [1, [0.270, 0.245, 0.320]]],
  skyWarm: [[0, [0.950, 0.360, 0.110]], [0.6, [1.250, 0.490, 0.150]], [1, [1.500, 0.640, 0.200]]],
  ambSky: [[0, [0.038, 0.072, 0.165]], [0.6, [0.090, 0.150, 0.315]], [1, [0.130, 0.215, 0.440]]],
  ambGround: [[0, [0.010, 0.018, 0.042]], [0.6, [0.050, 0.066, 0.115]], [1, [0.100, 0.120, 0.190]]],
  glowCol: [[0, [0.075, 0.050, 0.050]], [0.6, [0.200, 0.130, 0.105]], [1, [0.240, 0.160, 0.120]]],
};
function envAt(dawn, o = {}) {
  const e = {};
  for (const k in PAL) e[k] = keys(PAL[k], dawn, 'linear');
  const el = o.sunEl === undefined ? lerp(-7, 2, dawn) : o.sunEl;
  e.sunDir = sunDirAt(el);
  e.glowDir = norm([Math.sin(SUN_AZ), 0.42, -Math.cos(SUN_AZ)]);
  const sunK = o.sun || 0;
  e.sunCol = mul([2.7, 1.66, 0.88], sunK);
  e.ambGround = add(e.ambGround, mul(e.sunCol, 0.07));          // la neige renvoie le soleil par en dessous
  e.sunDisc = mul([1.0, 0.60, 0.28], o.disc === undefined ? 1 : o.disc);
  e.fog = [0.000060, 1 / 900, 0, 60000]; e.fogWarm = 0.22;
  e.fill = mul([1.0, 0.92, 0.90], keys([[0, 0.050], [0.6, 0.07], [1, 0.085]], dawn, 'linear'));
  e.mist = [0.030, 1 / 16, -235, 0];
  e.sunLine = [o.sunLine === undefined ? 5000 : o.sunLine, Math.tan(Math.max(el, 0.1) * DEG) * Math.sin(SUN_AZ), -Math.tan(Math.max(el, 0.1) * DEG) * Math.cos(SUN_AZ), o.sunSoft || 6];
  e.stars = lerp(0.95, 0, sstep(0.1, 0.75, dawn));
  e.cirrus = 0.75;
  e.exposure = keys([[0, 1.45], [0.6, 1.20], [1, 0.86]], dawn, 'linear') * (o.expK || 1);
  e.bloom = 0.55; e.bloomThresh = 1.1; e.grain = 0.016; e.vignette = 0.38;
  e.snow = [44, 1.25, 0.011, o.snow === undefined ? 0.85 : o.snow]; e.wind = [0.55, 0, 0.25]; e.snowCount = 16000;
  e.sparkle = o.sparkle || 0;
  e.grade = { lift: [0.0, 0.004, 0.012], gain: [1.0, 1.0, 1.0], sat: 1.06, contrast: 1.05 };
  return e;
}

// ================================================================ plans
// chaque plan : [début, fin] en secondes de film, et tw(u) temps du monde en fonction du temps local u
const SHOTS = [
  { name: 'paysage', t0: 0.0, t1: 4.6, tw: u => 0.4 + u, samples: 10 },
  { name: 'vitesse', t0: 4.6, t1: 8.6, tw: u => 5.0 + u, samples: 16 },
  { name: 'route', t0: 8.6, t1: 11.2, tw: u => 9.35 + u * (2.4 / 2.6), samples: 16 },
  { name: 'cerf', t0: 11.2, t1: 12.4, tw: u => 11.55 + u * 0.34, samples: 16 },
  { name: 'embardee', t0: 12.4, t1: 15.0, tw: u => 11.85 + u * 0.72, samples: 12 },
  { name: 'tonneau', t0: 15.0, t1: 18.0, tw: u => 13.72 + u * 0.59, samples: 16 },
  { name: 'glissade', t0: 18.0, t1: 19.5, tw: u => T0 + 4.22 + u * 1.05, samples: 16 },
  { name: 'sapin', t0: 19.5, t1: 21.0, tw: u => T0 + 5.72 + u, samples: 12 },
  { name: 'temoin', t0: 21.0, t1: 23.0, tw: u => 40 + u, samples: 10 },
  { name: 'aube1', t0: 23.0, t1: 26.0, tw: u => 100 + u, samples: 10 },
  { name: 'aube2', t0: 26.0, t1: 30.0, tw: u => 103 + u, samples: 10 },
];
export const shots = SHOTS;
const shotAt = tv => { for (const s of SHOTS) if (tv < s.t1) return s; return SHOTS[SHOTS.length - 1]; };
const TV_DAWN = 23.0, TW_DAWN = 100;       // début du lever du jour (film / monde)

let DEBUG = null;
export function setDebug(cam, tw, opts) { DEBUG = (cam || tw !== null || opts) ? { cam, tw, opts: opts || '' } : null; }

// caméra : tremblement organique
function shake(cam, t, amp, freq = 1) {
  const f = norm(sub(cam.target, cam.pos)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f), d = len(sub(cam.target, cam.pos));
  const ax = amp * (noise1(t * 1.3 * freq + 11) + 0.5 * noise1(t * 3.1 * freq + 3)), ay = amp * (noise1(t * 1.1 * freq + 47) + 0.5 * noise1(t * 2.7 * freq + 29));
  cam.target = add(cam.target, add(mul(r, ax * d), mul(u, ay * d)));
  cam.roll = (cam.roll || 0) + amp * 0.6 * noise1(t * 0.9 * freq + 71);
  return cam;
}
const carPoint = (c, l) => m4point(c.body, l);

function cameraFor(shot, u, tv, tw, car) {
  const D = shot.t1 - shot.t0, k = u / D;
  switch (shot.name) {
    case 'paysage': {
      // la vallée à l'heure bleue ; deux phares filent sur la route en contrebas
      const pos = [lerp(86, 91, smooth(k)), lerp(25.5, 22.5, smooth(k)), lerp(396, 376, smooth(k))];
      return shake({ pos, target: [lerp(96, 100, k), lerp(11, 8, smooth(k)), 0], fov: 40, focus: 300, aperture: 0, near: 2 }, tv, 0.0012, 0.5);
    }
    case 'vitesse': {
      // la caméra roule un peu moins vite que la voiture : elle se laisse doubler
      const rel = lerp(10.5, -9.0, smooth(k));                // avance de la caméra sur la voiture (m)
      const s = S_SW + V0 * (tw - T0) + rel, r = W.roadAt(s);
      const d = -4.55;
      const pos = [r.x + r.rx * d, W.roadY(s) + lerp(0.85, 1.25, k), r.z + r.rz * d];
      const tgt = carPoint(car, [0, 0.72, lerp(-0.5, 0.4, k)]);
      return shake({ pos, target: tgt, fov: 40, focus: len(sub(tgt, pos)), aperture: 0.014, near: 0.2 }, tv, 0.006, 2.2);
    }
    case 'route': {
      const pos = carPoint(car, [0.0, 1.16, -0.95]);
      const tgt = carPoint(car, [1.2 * car.steer * 6, 0.55, -26]);
      return shake({ pos, target: tgt, fov: lerp(56, 48, smooth(k)), focus: 30, aperture: 0.004, near: 0.12 }, tv, 0.004, 3.0);
    }
    case 'cerf': {
      const sp = STAG_POS, r = W.roadAt(S_STAG - 15);
      const pos = [r.x + r.rx * 0.9, sp[1] + 1.25, r.z + r.rz * 0.9];
      const push = lerp(0, 1.6, smooth(k));
      return shake({ pos: madd(pos, [r.tx, 0, r.tz], push), target: [sp[0], sp[1] + 1.62, sp[2]], fov: 11.5, focus: 15 - push, aperture: 0.05, near: 0.3 }, tv, 0.0012, 1.0);
    }
    case 'embardee': {
      const c = roadPoint(S_STAG + 2, 2.0), hgt = lerp(46, 40, smooth(k));
      const pos = [c[0], W.roadY(S_STAG) + hgt, c[1]];
      const a = H0 + Math.PI / 2 + lerp(-0.10, 0.10, k);        // haut de l'image = ouest (la route tourne vers le haut)
      return { pos, target: [c[0], W.roadY(S_STAG), c[1]], up: [-Math.sin(a), 0, -Math.cos(a)], fov: 34, focus: hgt, aperture: 0, near: 1, topDown: a };
    }
    case 'tonneau': {
      const p = offP(25.5, 8.4);
      const pos = [p[0], ground(p[0], p[1]) + 0.70, p[1]];
      const tgt = carPoint(car, [0, 0.7, 0]);
      return shake({ pos, target: [tgt[0], tgt[1] + 0.3, tgt[2]], fov: 38, focus: len(sub(tgt, pos)), aperture: 0.02, near: 0.2 }, tv, 0.004, 1.6);
    }
    case 'glissade': {
      // travelling latéral : la voiture glisse en marche arrière vers le grand sapin
      const p = offP(33.5, 19.5), t = tw - T0;
      const pos = [p[0], ground(p[0], p[1]) + 0.95, p[1]];
      const lead = carAt(tw + 0.10);
      const tgt = [lead.x, lead.y + 0.85, lead.z];
      const hit = t > T_HIT ? Math.exp(-(t - T_HIT) * 9) : 0;
      return shake({ pos, target: tgt, fov: 33, focus: len(sub(tgt, pos)), aperture: 0.02, near: 0.3 }, tv, 0.0035 + 0.022 * hit, 1.6 + 5 * hit);
    }
    case 'sapin': {
      // contre-plongée dans l'axe des traces : le sapin se décharge de sa neige, sur fond d'aube
      const f = W.HERO_FIR, p = offP(12.5, -3.2);
      const pos = [p[0], ground(p[0], p[1]) + 0.85, p[1]];
      const tgt = [f.x - 0.6, f.y + lerp(5.4, 4.9, smooth(k)), f.z];
      return shake({ pos, target: tgt, fov: lerp(39.5, 38, smooth(k)), focus: len(sub(tgt, pos)), aperture: 0.012, near: 0.3 }, tv, 0.0022, 1.2);
    }
    case 'temoin': {
      // depuis la voiture : là-haut, dans la brèche, le cerf regarde
      const c = carPoint(car, [-1.25, 1.02, -0.7]);
      const tgt = [STAG2_POS[0], STAG2_POS[1] + 1.72, STAG2_POS[2]];
      return shake({ pos: c, target: tgt, fov: lerp(7.6, 6.9, smooth(k)), focus: len(sub(tgt, c)), aperture: 0.07, near: 0.3 }, tv, 0.00055, 0.8);
    }
    case 'aube1': {
      // de dos, face à la vallée : le soleil sort à droite, l'ombre s'allonge vers nous
      const fwd = azDir(SUN_AZ), right = azRight(SUN_AZ), e = smooth(k);
      const dist = lerp(11.4, 9.9, e);
      const pos = add(add(FIG, mul(fwd, -dist)), add(mul(right, 4.6), [0, lerp(3.05, 2.75, e), 0]));
      const look = azDir(SUN_AZ - 9.5 * DEG);
      const tgt = add(pos, [look[0] * 100, -100 * Math.tan(lerp(6.3, 5.9, e) * DEG), look[2] * 100]);
      return shake({ pos, target: tgt, fov: 36, focus: dist, aperture: 0.012, near: 0.3 }, tv, 0.0011, 0.7);
    }
    default: {   // aube2 : le tableau — le cerf, les traces, la voiture sous le sapin, la silhouette, le soleil
      const e = smooth(k);
      const pos = add(CAM_END, [0, lerp(1.72, 2.20, e), 0]);
      const look = azDir(AX);
      const tgt = add(pos, [look[0] * 100, -100 * Math.tan(lerp(4.9, 4.4, e) * DEG), look[2] * 100]);
      return shake({ pos, target: tgt, fov: lerp(34.5, 33.5, e), focus: 46, aperture: 0.016, near: 0.3 }, tv, 0.0008, 0.6);
    }
  }
}

// ================================================================ évaluation d'un instant du film
const hlAtt = d => 1 / (1 + 0.05 * d + 0.003 * d * d);
export function evaluate(tv, frame) {
  tv = clamp(tv, 0, DURATION - 1e-4);
  // on reste dans le plan de l'image courante (pas de fuite de sous-images à travers une coupe)
  const shot = frame === undefined ? shotAt(tv) : shotAt((frame + 0.5) / FPS);
  const name = shot.name, u = tv - shot.t0, k = u / (shot.t1 - shot.t0);
  let tw = shot.tw(u);
  if (DEBUG && DEBUG.tw !== null) tw = DEBUG.tw;
  const t = tw - T0;
  const car = carAt(Math.min(tw, T0 + 8.9));
  const st = { tv, tw, frame: frame || 0, shotName: name, samples: shot.samples, shutter: 0.5 };
  const dawnShot = name === 'aube1' || name === 'aube2';

  // ---------- lumière du jour
  let dawn = 0.0, envO = {};
  const EXPK = { paysage: 1.0, vitesse: 0.95, route: 0.80, cerf: 0.52, embardee: 0.74, tonneau: 0.98, glissade: 0.95, sapin: 0.92, temoin: 0.92 };
  envO.expK = EXPK[name] || 1;
  let g = 0;
  if (name === 'temoin') { dawn = 0.30; envO.snow = 0.7; }
  if (dawnShot) {
    g = sat((tv - TV_DAWN) / (DURATION - TV_DAWN));                     // progression du lever de soleil sur les deux derniers plans
    const el = 2.05 + 4.2 * g;                                          // le disque franchit la crête (2,98°) pendant le premier
    dawn = lerp(0.62, 1.0, sstep(0.0, 0.55, g));
    envO.sun = sstep(2.25, 3.80, el); envO.sunEl = el; envO.sunLine = lerp(45, -90, sstep(0.05, 0.40, g)); envO.sunSoft = 9; envO.snow = 0.42; envO.sparkle = 1;
  }
  if (DEBUG && DEBUG.opts.includes('sunhi')) { envO.sunEl = 22; envO.sun = 1; envO.sunLine = -9999; }
  if (DEBUG && /sunel(\d+)/.test(DEBUG.opts)) { envO.sunEl = +DEBUG.opts.match(/sunel(\d+)/)[1]; envO.sun = 1; envO.sunLine = -9999; }
  if (DEBUG && DEBUG.opts.includes('day')) { dawn = 1; envO = { sun: 0.8, sunEl: 35, sunLine: -9999, snow: 0, expK: 0.8, disc: 0 }; }
  const env = st.env = envAt(dawn, envO);
  if (name === 'embardee') { env.snow[3] *= 0.6; }

  // ---------- voiture
  const dmg = t > T_ROLL0 + 0.45;
  const hlOnL = 1, hlOnR = t > T_ROLL0 + 0.5 ? 0 : 1;
  let hlK = 1;
  if (t > T_ROLL1) hlK = 0.78 + 0.22 * Math.sin(tw * 31) * Math.sin(tw * 7.3);         // faux contact
  if (name === 'temoin') hlK = 0.66 + 0.10 * noise1(tw * 9);
  if (name === 'aube1') hlK = 0.50 + 0.08 * noise1(tw * 9);
  if (name === 'aube2') hlK = 0.50 * (1 - sstep(0.95, 1.45, u)) * (u > 0.55 && u < 0.95 ? (Math.sin(tw * 58) > 0.2 ? 1 : 0.15) : 1);   // le phare s'éteint quand le jour arrive
  const braking = t > -0.30 && t < T_ROLL0;
  const blink = t > T_HIT + 0.6 ? (Math.floor(tw * 3) % 2 === 0 ? 1 : 0) : 0;            // feux de détresse
  const HLI = name === 'cerf' ? 9.0 : 6.5;
  const hlCol = [1.0, 0.84, 0.60];
  const hlDir = norm(m4dir(car.body, [0, -0.035, -1]));
  st.lights = {
    hl: [
      { pos: m4point(car.body, CAR.hl[0]), dir: hlDir, col: mul(hlCol, HLI * hlOnL * hlK) },
      { pos: m4point(car.body, CAR.hl[1]), dir: hlDir, col: mul(hlCol, HLI * hlOnR * hlK) },
    ],
    pl: [
      { pos: m4point(car.body, [0, 0.55, 2.5]), r: 6.5, col: mul([1.0, 0.05, 0.02], braking ? 1.6 : 0.45) },
      { pos: m4point(car.body, [0, 0.7, 2.3]), r: 13, col: mul([1.0, 0.42, 0.05], blink * 2.2) },
      { pos: m4point(car.body, [0, 0.7, -2.3]), r: 13, col: mul([1.0, 0.42, 0.05], blink * 2.2) },
      { pos: [0, 0, 0], r: 0, col: [0, 0, 0] },
    ],
  };
  const emi = st.emi = new Float32Array(24);
  emi.set(mul(hlCol, 9 * hlOnL * hlK), EMI.HL_L * 3); emi.set(mul(hlCol, 9 * hlOnR * hlK), EMI.HL_R * 3);
  emi.set(mul([1, 1, 1], braking ? 3.2 : 0.9), EMI.TAIL * 3); emi.set(mul([1, 1, 1], 0.05 + blink * 3.4), EMI.BLINK * 3);
  st.car = {
    visible: true, damaged: dmg, M: car.body, wheels: car.wheels,
    door: null, snow: sstep(T_DUMP + 0.25, T_DUMP + 1.0, t), snowRoll: t > T_ROLL0 + 0.80,
    blob: {
      a: [car.x, car.z, Math.cos(car.yaw), Math.sin(car.yaw)],
      b: [CAR.halfL + 0.1, CAR.halfW + 0.05, car.rolling ? 0.5 : 0.85, car.rolling ? 1.2 : 0],
    },
  };
  if (tw > 60) st.car.door = m4mulN(car.body, m4translate(-CAR.halfW, 0.235, -0.745), m4rotY(-1.12));      // portière ouverte : quelqu'un est sorti
  st.props = propsAt(tw, car);
  st.beam = { M: m4mul(car.body, m4translate(0, 0.635, -1.84)), apex: m4point(car.body, [0, 0.635, -0.2]), axis: hlDir, density: 0.045 * (hlOnL + hlOnR) * 0.5 * hlK, len: 62 };
  st.shadowCenter = [car.x, car.y, car.z]; st.shadowRadius = 115;

  // ---------- cerf
  const stagMode = (name === 'temoin' || dawnShot) ? 1 : 0;
  let look = REST;
  if (name === 'aube2') look = mix3(REST, add(STAG2_POS, mul(azDir(SUN_AZ), 60)), smoother(sstep(0.50, 0.80, k)));       // il lève la tête vers le soleil
  const sg = stagAt(tw, stagMode, look), sm = stagMatrices(sg);
  st.stag = { visible: tw > 8.5, M: sm.M, headM: sm.headM };

  // ---------- silhouette
  st.human = { visible: false };
  if (dawnShot || (DEBUG && DEBUG.opts.includes('human'))) {
    // la main monte en visière quand le soleil touche le visage
    const raise = smoother(sstep(0.20, 0.36, g));
    const breath = Math.sin(tw * 1.9);
    const handR = mix3([0.245, HUMAN.shoulder - 0.585, 0.03], [0.115, 1.685, -0.175], raise);
    st.human = { visible: true, parts: humanParts(FIG, FIG_YAW, { lean: -0.035 - 0.03 * raise, bob: 0.004 * breath, handR, poleR: [0.75, -0.35, -0.35] }) };
  }
  st.fir = { shake: [0, 0, 0, 0], snow: 1 };
  if (t > T_HIT) {
    const uu = t - T_HIT, a = Math.exp(-uu * 2.6) * Math.sin(uu * 15);
    st.fir.shake = [Math.sin(YAW_REST), Math.cos(YAW_REST), 0.0045 * a, 0];
    st.fir.snow = 1 - 0.62 * sstep(T_DUMP - 0.1, T_DUMP + 0.5, t);
  }
  st.breach = [BREACH[0], BREACH[1], 3.6, sstep(T_BANK - 0.06, T_BANK + 0.14, t)];
  st.blobs = new Float32Array(16);
  if (st.stag.visible) st.blobs.set([sg.pos[0], sg.pos[2], 0.9, 0.55], 0);
  if (st.human.visible) st.blobs.set([FIG[0], FIG[2], 0.45, 0.5], 4);
  st.trackBlobs = TRACK_BLOBS.filter(b => b[4] <= tw);

  // ---------- caméra
  st.cam = cameraFor(shot, u, tv, tw, car);
  if (DEBUG && DEBUG.cam && DEBUG.cam.length >= 6) {
    const c = DEBUG.cam; let base = [0, 0, 0];
    if (DEBUG.opts.includes('relcar')) base = [car.x, car.y, car.z];
    if (DEBUG.opts.includes('relstag')) base = sg.pos;
    if (DEBUG.opts.includes('relrest')) base = REST;
    if (DEBUG.opts.includes('relfig')) base = FIG;
    st.cam = { pos: add(base, [c[0], c[1], c[2]]), target: add(base, [c[3], c[4], c[5]]), fov: c[6] || 40, focus: 20, aperture: 0, near: 0.2 };
  }
  const cp = st.cam.pos;

  // yeux du cerf : ils renvoient la lumière des phares vers qui se tient près d'eux
  st.glows = [];
  {
    let shine = 0;
    const eyeW = STAG_EYES.map(p => m4point(sm.headM, p));
    const mid = mul(add(eyeW[0], eyeW[1]), 0.5);
    for (const [i, on] of [[0, hlOnL], [1, hlOnR]]) {
      if (!on) continue;
      const L = sub(st.lights.hl[i].pos, mid), d = len(L), Ln = mul(L, 1 / d);
      const inBeam = sstep(0.55, 0.9, dot(mul(Ln, -1), hlDir));
      const retro = Math.pow(Math.max(dot(Ln, norm(sub(cp, mid))), 0), 90);
      shine += hlK * hlAtt(d) * inBeam * retro;
    }
    const facing = sstep(0.1, 0.6, dot(norm(m4dir(sm.headM, [0, 0, -1])), norm(sub(cp, mid))));
    shine *= facing * (st.stag.visible ? 1 : 0);
    emi.set(mul([0.80, 1.0, 0.72], Math.min(shine * 60, 9)), EMI.EYE * 3);
    if (shine > 0.002) {
      const dist = len(sub(cp, mid)), I = Math.min(shine * 9, 1.6);
      for (const p of eyeW) st.glows.push({ pos: p, size: clamp(6 + 420 / (dist + 2) * (st.cam.fov < 15 ? 2.2 : 1), 5, 46), col: mul([0.72, 1.0, 0.66], I), streak: 1, occ: true });
    }
  }
  // halos des lampes
  for (const [i, on] of [[0, hlOnL], [1, hlOnR]]) {
    if (!on) continue;
    const p = st.lights.hl[i].pos, toCam = norm(sub(cp, p)), fs = dot(toCam, hlDir), facing = Math.max(fs, 0);
    const I = hlK * (0.3 * Math.max(fs + 0.15, 0) + 4.5 * Math.pow(facing, 6));
    if (I < 0.002) continue;
    const dist = len(sub(cp, p));
    const sz = clamp(60 + 2200 / (dist + 2), 36, 420);
    st.glows.push({ pos: p, size: sz * (0.5 + 0.5 * Math.pow(facing, 3)), col: mul(hlCol, I * 0.55), streak: 1 });
    if (facing > 0.3) st.glows.push({ pos: p, size: sz * 0.34, col: mul([0.55, 0.72, 1.0], I * 0.22 * facing), streak: 7 });
  }
  const backV = norm(m4dir(car.body, [0, 0, 1]));
  for (const sx of [-1, 1]) {
    const p = m4point(car.body, [sx * 0.56, 0.70, 1.86]), toCam = norm(sub(cp, p));
    const facing = Math.max(dot(toCam, backV), 0), dist = len(sub(cp, p));
    st.glows.push({ pos: p, size: clamp(30 + 900 / (dist + 2), 16, 220) * (0.4 + 0.6 * facing), col: mul([1.0, 0.07, 0.03], (braking ? 2.4 : 0.7) * (0.2 + facing)), streak: 1 });
    if (blink) for (const [lp, nrm] of [[[sx * 0.71, 0.64, -1.80], [0, 0, -1]], [[sx * 0.715, 0.70, 1.80], [0, 0, 1]]]) {
      const q = m4point(car.body, lp), f2 = Math.max(dot(norm(sub(cp, q)), norm(m4dir(car.body, [nrm[0] + sx * 0.6, 0, nrm[2]]))), 0), d2 = len(sub(cp, q));
      if (f2 > 0.05) st.glows.push({ pos: q, size: clamp(26 + 700 / (d2 + 2), 14, 160), col: mul([1.0, 0.40, 0.05], 1.5 * f2), streak: 1 });
    }
  }
  st.fade = Math.min(sstep(0, 0.9, tv), 1 - sstep(DURATION - 0.80, DURATION - 0.06, tv));
  st.letterbox = 1920 / 1080 / 2.39;
  if (dawnShot) { const c = mix3(CAM_END, REST, 0.55); st.sunShadow = { center: [c[0], REST[1], c[2]], radius: 62, depth: 330 }; st.shadowCenter = st.sunShadow.center; st.shadowRadius = 240; }
  else st.sunShadow = null;
  return st;
}

// ================================================================ particules (toutes pré-calculées, sans état)
// 16 flottants : p0.xyz, t0 | v0.xyz, durée | taille0, taille1, frottement, gravité | alpha, graine, type (0 poudre, 1 éclat), éclat
export function particles() {
  const R = rng(9001), out = [];
  const rnd = (a, b) => a + (b - a) * R(), rs = () => R() * 2 - 1;
  const emit = (p, t0, v, life, s0, s1, drag, grav, alpha, kind, spk = 0) => out.push(p[0], p[1], p[2], t0, v[0], v[1], v[2], life, s0, s1, drag, grav, alpha, R(), kind, spk);
  const flight = (vy, h) => (vy + Math.sqrt(vy * vy + 2 * 9.81 * Math.max(h, 0.01))) / 9.81;
  const puff = (p, t0, v, s1, alpha, life) => emit(p, t0, v, life, s1 * 0.16, s1, 2.0, 0.30, alpha, 0, 0);
  const chunk = (p, t0, v, size, h = 0.3) => { const sz = size * (R() < 0.12 ? 0.9 : 0.42); emit(p, t0, v, flight(v[1], h) * rnd(0.85, 1.0), sz, sz, 0.25, 9.81, 0.92, 1, 0); };

  // --- 1. sillage de poudreuse derrière les roues arrière, sur la route
  const wake = (ta, tb, ratePuff, rateFleck) => {
    const n = Math.floor((tb - ta) * (ratePuff + rateFleck) * 2);
    for (let i = 0; i < n; i++) {
      const te = rnd(ta, tb), c = carAt(te), sx = R() < 0.5 ? -1 : 1;
      const p = m4point(c.chassis, [sx * CAR.track + rs() * 0.07, 0.06, -CAR.axR + 0.22]);
      const f = c.fwd, r = c.right;
      if (R() < ratePuff / (ratePuff + rateFleck)) {
        const v = [f[0] * rnd(2, 5) + r[0] * rs() * 0.7, rnd(0.5, 1.5), f[2] * rnd(2, 5) + r[2] * rs() * 0.7];
        puff(p, te, v, rnd(0.7, 1.35), rnd(0.09, 0.15), rnd(1.3, 2.3));
      } else {
        const v = [f[0] * rnd(3, 9) + r[0] * rs() * 0.9, rnd(1.0, 4.2), f[2] * rnd(3, 9) + r[2] * rs() * 0.9];
        chunk(p, te, v, rnd(0.010, 0.026), 0.06);
      }
    }
  };
  wake(0.2, 4.7, 26, 0); wake(4.7, 9.2, 85, 230); wake(9.2, T0 - 0.3, 30, 40);

  // --- 2. freinage et embardée : les quatre roues labourent
  {
    const ta = T0 - 0.3, tb = T0 + T_BANK, n = Math.floor((tb - ta) * 240 * 4);
    for (let i = 0; i < n; i++) {
      const te = rnd(ta, tb), c = carAt(te), vel = carVel(te), w = Math.floor(R() * 4);
      const p = m4point(c.chassis, [(w & 1 ? 1 : -1) * CAR.track + rs() * 0.1, 0.06, w < 2 ? -CAR.axF : -CAR.axR]);
      const sl = sstep(0.1, 1.2, te - T0);     // de plus en plus en travers
      if (R() < 0.4) puff(p, te, [vel[0] * rnd(0.15, 0.45) + rs() * 0.8, rnd(0.7, 2.2), vel[2] * rnd(0.15, 0.45) + rs() * 0.8], rnd(0.9, 1.9) * (0.7 + 0.6 * sl), rnd(0.10, 0.19), rnd(1.4, 2.6));
      else chunk(p, te, [vel[0] * rnd(0.45, 1.0) + rs() * 2.2 * sl, rnd(0.8, 4.0), vel[2] * rnd(0.45, 1.0) + rs() * 2.2 * sl], rnd(0.012, 0.03), 0.06);
    }
  }

  // --- 3. le bourrelet explose
  {
    const tb = T0 + T_BANK, vel = carVel(tb), sp = Math.hypot(vel[0], vel[2]), d = [vel[0] / sp, vel[2] / sp], lat = [-d[1], d[0]];
    const gy = ground(BREACH[0], BREACH[1]);
    for (let i = 0; i < 1500; i++) {
      const a = rs() * 1.7, p = [BREACH[0] + lat[0] * a + d[0] * rs() * 0.5, gy + rnd(0.05, 0.6), BREACH[1] + lat[1] * a + d[1] * rs() * 0.5];
      const f = rnd(2.5, 15), l = rs() * 5.5;
      if (i < 330) puff(p, tb + rnd(0, 0.22), [d[0] * f * 0.6 + lat[0] * l * 0.6, rnd(1.0, 4.6), d[1] * f * 0.6 + lat[1] * l * 0.6], rnd(1.9, 3.5), rnd(0.18, 0.30), rnd(2.0, 3.6));
      else chunk(p, tb + rnd(0, 0.16), [d[0] * f + lat[0] * l, rnd(1.5, 8.8), d[1] * f + lat[1] * l], rnd(0.018, 0.075), 0.4);
    }
  }

  // --- 4. le tonneau : chaque appui projette de la neige
  {
    const ta = T0 + T_ROLL0, tb = T0 + T_ROLL1, burst = [0.27, 0.50, 0.76];
    const one = (te, big) => {
      const c = carAt(te), vel = carVel(te), gy = c.y;
      const p = [c.x + rs() * 1.3, gy + rnd(0.05, 0.5), c.z + rs() * 1.3];
      if (R() < 0.27) puff(p, te, [vel[0] * rnd(0.2, 0.7) + rs() * 2.4, rnd(0.8, 3.6) * big, vel[2] * rnd(0.2, 0.7) + rs() * 2.4], rnd(1.5, 3.0), rnd(0.15, 0.26), rnd(1.8, 3.2));
      else chunk(p, te, [vel[0] * rnd(0.3, 1.05) + rs() * 4.2, rnd(1.2, 6.4) * big, vel[2] * rnd(0.3, 1.05) + rs() * 4.2], rnd(0.015, 0.06), 0.3);
    };
    for (let i = 0; i < 900; i++) one(rnd(ta, tb), 0.8);
    for (const b of burst) for (let i = 0; i < 560; i++) one(lerp(ta, tb, b) + rnd(-0.03, 0.07), 1.15);
    // --- 5. réception
    for (let i = 0; i < 1000; i++) {
      const te = tb + rnd(-0.02, 0.10), c = carAt(te), vel = carVel(te), a = R() * TAU, f = rnd(1.5, 7.5);
      const p = [c.x + Math.cos(a) * rnd(0.4, 1.5), c.y + rnd(0.05, 0.4), c.z + Math.sin(a) * rnd(0.4, 1.5)];
      if (i < 260) puff(p, te, [vel[0] * 0.4 + Math.cos(a) * f * 0.6, rnd(0.8, 3.2), vel[2] * 0.4 + Math.sin(a) * f * 0.6], rnd(1.5, 2.8), rnd(0.11, 0.19), rnd(1.8, 3.0));
      else chunk(p, te, [vel[0] * 0.55 + Math.cos(a) * f, rnd(1.5, 6.0), vel[2] * 0.55 + Math.sin(a) * f], rnd(0.015, 0.055), 0.3);
    }
  }

  // --- 6. glissade dans le pré : la caisse part en marche arrière et pousse une vague de neige
  {
    const ta = T0 + T_ROLL1, tb = T0 + T_HIT;
    for (let i = 0; i < 5600; i++) {
      const te = rnd(ta, tb), c = carAt(te), vel = carVel(te), sp = Math.hypot(vel[0], vel[2]);
      if (R() > sp / 9) continue;
      const d = [vel[0] / (sp + 1e-3), vel[2] / (sp + 1e-3)], lat = [-d[1], d[0]];
      if (R() < 0.6) {
        // vague d'étrave, devant le hayon
        const a = rs() * 0.95, b = rnd(1.1, 2.1), out = Math.sign(a) * rnd(0.8, 3.6);
        const p = [c.x + d[0] * b + lat[0] * a, c.y + rnd(0.05, 0.5), c.z + d[1] * b + lat[1] * a];
        if (R() < 0.33) puff(p, te, [vel[0] * rnd(0.45, 0.95) + lat[0] * out * 0.6 + rs() * 0.6, rnd(1.0, 3.4), vel[2] * rnd(0.45, 0.95) + lat[1] * out * 0.6 + rs() * 0.6], rnd(1.3, 2.6), rnd(0.13, 0.22), rnd(1.6, 2.8));
        else chunk(p, te, [vel[0] * rnd(0.7, 1.35) + lat[0] * out + rs() * 1.2, rnd(1.4, 5.6), vel[2] * rnd(0.7, 1.35) + lat[1] * out + rs() * 1.2], rnd(0.014, 0.055), 0.3);
      } else {
        // gerbes le long des flancs
        const side = R() < 0.5 ? -1 : 1, b = rnd(-1.7, 1.6), a = side * rnd(0.8, 1.05), out = side * rnd(1.2, 4.2);
        const p = [c.x + d[0] * b + lat[0] * a, c.y + rnd(0.03, 0.3), c.z + d[1] * b + lat[1] * a];
        if (R() < 0.30) puff(p, te, [vel[0] * rnd(0.2, 0.6) + lat[0] * out * 0.5, rnd(0.6, 2.2), vel[2] * rnd(0.2, 0.6) + lat[1] * out * 0.5], rnd(1.0, 2.0), rnd(0.10, 0.17), rnd(1.5, 2.6));
        else chunk(p, te, [vel[0] * rnd(0.3, 0.9) + lat[0] * out, rnd(0.8, 3.6), vel[2] * rnd(0.3, 0.9) + lat[1] * out], rnd(0.012, 0.04), 0.25);
      }
    }
  }

  // --- 7. le sapin : choc, puis toute la neige des branches tombe d'un coup
  {
    const f = W.HERO_FIR, th = T0 + T_HIT, td = T0 + T_DUMP;
    for (let i = 0; i < 300; i++) {
      const a = R() * TAU, p = [f.x + Math.cos(a) * 0.5, f.y + rnd(0.2, 1.4), f.z + Math.sin(a) * 0.5];
      if (i < 70) puff(p, th + rnd(0, 0.08), [Math.cos(a) * rnd(0.5, 2.5), rnd(0.3, 1.6), Math.sin(a) * rnd(0.5, 2.5)], rnd(0.9, 1.8), rnd(0.14, 0.22), rnd(1.4, 2.4));
      else chunk(p, th + rnd(0, 0.06), [Math.cos(a) * rnd(1, 5), rnd(0.8, 4.0), Math.sin(a) * rnd(1, 5)], rnd(0.012, 0.04), 0.6);
    }
    const crown = () => { const yh = rnd(0.20, 0.96), rr = f.h * lerp(0.215, 0.045, (yh - 0.2) / 0.76) * Math.sqrt(rnd(0.08, 1.0)), a = R() * TAU; return [[f.x + Math.cos(a) * rr, f.y + yh * f.h, f.z + Math.sin(a) * rr], yh, a]; };
    const fall = (h, g, k) => { let t = 0; for (; t < 6; t += 0.02) { const e = (1 - Math.exp(-k * t)) / k; if (g * (t - e) / k > h) break; } return t; };
    for (let i = 0; i < 2300; i++) {
      const [p, yh, a] = crown(), t0 = td + (1 - yh) * 0.38 + rnd(0, 0.30), h = yh * f.h;
      const sz = rnd(0.008, 0.026) * (R() < 0.1 ? 2.2 : 1);
      emit(p, t0, [Math.cos(a) * rnd(0, 0.9) + rs() * 0.3, rnd(-2.2, 0.0), Math.sin(a) * rnd(0, 0.9) + rs() * 0.3], fall(h, 9.0, 0.6) * rnd(0.86, 1.0), sz, sz, 0.6, 9.0, 0.9, 1, 0);
    }
    for (let i = 0; i < 620; i++) {
      const [p, yh, a] = crown(), t0 = td + (1 - yh) * 0.38 + rnd(0, 0.40), wide = lerp(2.6, 0.7, yh);
      emit(p, t0, [Math.cos(a) * rnd(0, 1.3) + rs() * 0.4, rnd(-2.0, -0.3), Math.sin(a) * rnd(0, 1.3) + rs() * 0.4], rnd(2.2, 4.0), 0.25 * wide, rnd(0.7, 1.1) * wide, 1.1, 3.2, rnd(0.10, 0.19), 0, 0);
    }
    // poussière de diamant : elle retombe longtemps dans le faisceau du phare
    for (let i = 0; i < 700; i++) {
      const [p] = crown(), t0 = td + rnd(0.1, 1.2);
      emit([p[0] + rs() * 2, p[1] * 0.6 + f.y * 0.4 + rnd(0, 2), p[2] + rs() * 2], t0, [rs() * 0.5, rnd(-0.6, 0.1), rs() * 0.5], rnd(4, 8), 0.009, 0.012, 1.5, 0.45, 0.85, 1, 1.6);
    }
  }

  // --- 8. haleines dans le froid
  const breathe = (mouth, dir, times, strong = 1, aK = 1) => {
    for (const tb of times) for (let i = 0; i < 16; i++) {
      const v = [dir[0] * rnd(0.45, 1.15) + rs() * 0.10, rnd(0.02, 0.20), dir[2] * rnd(0.45, 1.15) + rs() * 0.10];
      emit(mouth, tb + i * 0.028, mul(v, strong), rnd(1.3, 2.0), 0.035, rnd(0.26, 0.44) * strong, 2.1, -0.10, rnd(0.13, 0.22) * aK, 0, 0);
    }
  };
  {
    for (const [tref, times] of [[40.5, [40.22, 41.55]], [101.5, [100.9, 102.5]], [105, [103.55, 105.2, 106.7]]]) {
      const sm = stagMatrices(stagAt(tref, 1, REST));
      breathe(m4point(sm.headM, STAG_MUZZLE), norm(m4dir(sm.headM, [0, -0.25, -1])), times, tref > 60 ? 0.85 : 1.25, tref > 60 ? 0.5 : 1);
    }
    const mouth = add(FIG, add(mul(azDir(SUN_AZ), 0.13), [0, 1.50, 0]));
    breathe(mouth, azDir(SUN_AZ), [100.35, 101.75, 103.3, 104.9, 106.4], 0.8, 0.6);
  }
  return new Float32Array(out);
}

// ================================================================ traces dans la neige
// rubans (x, t, z) + (u transversal, force) : sillons des roues, datés ; pastilles : cratères et pas
export function tracks() {
  const pos = [], col = [];
  const ribbon = pts => {          // pts : [x, z, t, demi-largeur, force]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], pa = pts[Math.max(i - 1, 0)], pb = pts[Math.min(i + 2, pts.length - 1)];
      const na = norm([-(b[1] - pa[1]), 0, b[0] - pa[0]]), nb = norm([-(pb[1] - a[1]), 0, pb[0] - a[0]]);
      const v = [[a[0] - na[0] * a[3], a[2], a[1] - na[2] * a[3], -1, a[4]], [a[0] + na[0] * a[3], a[2], a[1] + na[2] * a[3], 1, a[4]],
        [b[0] + nb[0] * b[3], b[2], b[1] + nb[2] * b[3], 1, b[4]], [b[0] - nb[0] * b[3], b[2], b[1] - nb[2] * b[3], -1, b[4]]];
      for (const j of [0, 1, 2, 0, 2, 3]) { pos.push(v[j][0], v[j][1], v[j][2]); col.push(v[j][3], v[j][4], 0); }
    }
  };
  const ta = T0 - 0.32, tb = T0 + T_HIT + 0.15, dt = 1 / 120;
  for (let w = 0; w < 4; w++) {
    let cur = [];
    for (let te = ta; te <= tb; te += dt) {
      const c = carAt(te);
      if (c.rolling) { if (cur.length > 1) ribbon(cur); cur = []; continue; }
      const m = c.wheels[w], x = m[12], z = m[14], vel = carVel(te), sp = Math.hypot(vel[0], vel[2]);
      if (sp < 0.15) { if (cur.length) cur.push([x, z, te, cur[cur.length - 1][3], cur[cur.length - 1][4]]); break; }
      const slip = Math.abs((vel[0] * c.fwd[2] - vel[2] * c.fwd[0]) / sp);      // 0 = roule droit, 1 = glisse en travers
      const onRoad = Math.abs(W.roadSD(x, z).d) < W.RW + 0.1;
      const force = onRoad ? 0.55 * sstep(-0.3, -0.1, te - T0) * (0.45 + 0.55 * slip) : 1.0;
      cur.push([x, z, te, 0.13 + 0.22 * slip, force]);
    }
    if (cur.length > 1) ribbon(cur);
  }
  // le ventre de la voiture racle la neige pendant la glissade
  {
    const cur = [];
    for (let te = T0 + T_ROLL1 + 0.02; te <= tb; te += dt * 2) {
      const c = carAt(te), vel = carVel(te), sp = Math.hypot(vel[0], vel[2]);
      if (sp < 0.15) break;
      const slip = Math.abs((vel[0] * c.fwd[2] - vel[2] * c.fwd[0]) / sp);
      cur.push([c.x, c.z, te, 0.75 + 1.0 * slip, 0.42]);
    }
    if (cur.length > 1) ribbon(cur);
  }
  return { pos: new Float32Array(pos), col: new Float32Array(col) };
}
// pastilles datées : [x, z, rayon, force, instant]
const TRACK_BLOBS = (() => {
  const B = [], R = rng(606);
  // appuis du tonneau et réception
  for (const [uu, r, f] of [[0.04, 1.5, 0.75], [0.27, 1.7, 0.85], [0.50, 1.9, 0.9], [0.76, 1.7, 0.85], [1.0, 2.1, 0.95]]) {
    const te = T0 + lerp(T_ROLL0, T_ROLL1, uu), c = carAt(te);
    B.push([c.x, c.z, r, f, te]);
    for (let i = 0; i < 5; i++) B.push([c.x + (R() * 2 - 1) * 1.6, c.z + (R() * 2 - 1) * 1.6, 0.4 + R() * 0.5, 0.6, te + 0.05]);
  }
  // bagages
  for (const D of DEBRIS) { const te = T_LAUNCH + D.tl; B.push([D.pl[0], D.pl[2], 0.55, 0.8, te]); B.push([D.pl[0] + D.v0[0] * 0.07, D.pl[2] + D.v0[2] * 0.07, 0.42, 0.7, te + 0.1]); }
  // la voiture à l'arrêt, le pied du sapin
  B.push([REST[0], REST[2], 1.9, 0.55, T0 + T_HIT]);
  // pas de la conductrice, de la portière jusqu'au bord du pré
  {
    const c = carAt(T0 + 8.5), door = m4point(c.body, [-CAR.halfW - 0.55, 0, -0.35]);
    const a = [door[0], door[2]], b = [FIG[0], FIG[2]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(L / 0.34);
    const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], lat = [-d[1], d[0]];
    for (let i = 0; i <= n; i++) {
      const s = i / n, bow = Math.sin(s * Math.PI) * 0.9, side = (i & 1 ? 1 : -1) * 0.10;
      B.push([a[0] + d[0] * L * s + lat[0] * (bow + side), a[1] + d[1] * L * s + lat[1] * (bow + side), 0.19, 0.9, 60]);
    }
  }
  return B;
})();
// jalons arrachés par la sortie de route
export function poleHidden(q) { return Math.hypot(q.x - BREACH[0], q.z - BREACH[1]) < 4.2 && q.side > 0; }
export const info = { BREACH, STAG2_POS, FIG, CAM_END, YAW_REST, T_BANK, DEBRIS };
