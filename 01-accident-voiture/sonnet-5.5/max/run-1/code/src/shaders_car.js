// ───────────────────────────────────────────────────────────────────────────
//  shaders_car.js — voiture, roues, habitacle : matériaux décidés dans le fragment shader à partir de la position
//  (repère objet au repos) ; déformation de carrosserie dans le vertex shader.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, S = F.GLSL;

  S.carVS = S.head + S.common + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN;
uniform mat4 uModel;
uniform vec4 uDmgA[12];   // xyz centre (repère objet), w rayon
uniform vec4 uDmgB[12];   // xyz direction de poussée, w amplitude actuelle (m)
uniform int uDmgN;
out vec3 vP0; out vec3 vN0; out vec3 vW; out vec3 vNW; out float vDam;
void main() {
  vec3 p = aPos, n = aN; float dam = 0.0;
  for (int i = 0; i < 12; i++) {
    if (i >= uDmgN) break;
    vec3 c = uDmgA[i].xyz; float R = uDmgA[i].w; vec3 u = uDmgB[i].xyz; float A = uDmgB[i].w;
    vec3 d = p - c; float k = exp(-dot(d, d) / (R * R));
    float nz = textureLod(uNoise, (aPos.xz * 7.0 + aPos.y * 3.0 + float(i) * 13.0) / 256.0, 0.0).r;
    float a = A * k * (0.75 + 0.5 * nz);
    vec3 ga = A * k * (-2.0 / (R * R)) * d;
    n = n - ga * dot(u, n) / (1.0 + dot(ga, u));
    p += u * a; dam += k * clamp(A / 0.12, 0.0, 1.0);
  }
  vP0 = aPos; vN0 = aN; vDam = clamp(dam, 0.0, 1.0);
  vec4 wp = uModel * vec4(p, 1.0);
  vW = wp.xyz; vNW = mat3(uModel) * normalize(n);
  gl_Position = uViewProj * wp;
}`;

  S.carFS = S.head + S.common + `
in vec3 vP0; in vec3 vN0; in vec3 vW; in vec3 vNW; in float vDam;
out vec4 oCol;
uniform int uPart;        // 0 carrosserie, 1 roue, 2 habitacle, 3 conducteur, 4 pendentif
uniform int uPass;        // 0 tout opaque (extérieur), 1 opaque sans vitres (intérieur), 2 vitres seules (mélange)
uniform vec4 uCarA;       // x feux stop, y warning (0/1), z phares, w -
uniform vec4 uCarB;       // x saleté, y angle de roue, z flou angulaire, w habitacle (1 = caméra à l'intérieur)
uniform vec4 uGlass;      // état des vitres : pare-brise, lunette, latérales (0 intact … 1 brisé)
uniform vec4 uCarC;       // x altitude du sol sous la voiture, y balancement pendentif, z phares : un seul (1) , w -
uniform vec4 uBrk;        // x phare droit mort, y .., z .., w ..
float gw(float y) { return 0.868 - 0.30 * pow(smoothstep(0.99, 1.46, y), 1.25); }
float box2(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return max(d.x, d.y); }
float ell2(vec2 p, vec2 c, vec2 h) { return length((p - c) / h) - 1.0; }
float sstep(float e, float x) { return smoothstep(-e, e, x); }

struct Mt { vec3 alb; float metal; float rough; vec3 emis; float coat; float glass; float trans; float dirty; };

// vitres : renvoie masque (0..1) et bordure noire
float windowMask(vec3 p, vec3 n, out float frame) {
  vec3 ap = vec3(p.x, p.y, abs(p.z)); float anz = abs(n.z);
  float m = 0.0; frame = 0.0;
  // latérales
  float xf = 0.55 - (ap.y - 1.03) * 1.05, xr = -1.50 + (ap.y - 1.03) * 1.15;
  float dSide = max(max(ap.y - 1.375, 1.03 - ap.y), max(ap.x - xf, xr - ap.x));
  float bpil = step(-0.52, ap.x) * step(ap.x, -0.36);
  float side = (1.0 - smoothstep(-0.004, 0.004, dSide)) * smoothstep(0.25, 0.4, anz) * (1.0 - bpil);
  float sideFrame = smoothstep(-0.03, -0.004, dSide) * side;
  // pare-brise
  float wsOK = smoothstep(0.2, 0.3, n.x) * smoothstep(0.25, 0.4, n.y);
  float dWS = max(max(abs(p.z) - (gw(ap.y) - 0.075), 0.99 - ap.y), max(ap.x - 0.88, 0.17 - ap.x));
  float ws = (1.0 - smoothstep(-0.004, 0.004, dWS)) * wsOK;
  float wsFrame = smoothstep(-0.03, -0.004, dWS) * ws;
  // lunette arrière
  float rwOK = smoothstep(0.2, 0.3, -n.x) * smoothstep(0.1, 0.25, n.y);
  float dRW = max(max(abs(p.z) - (gw(ap.y) - 0.07), 1.02 - ap.y), max(ap.x + 1.50, -1.93 - ap.x));
  float rw = (1.0 - smoothstep(-0.004, 0.004, dRW)) * rwOK;
  float rwFrame = smoothstep(-0.03, -0.004, dRW) * rw;
  m = max(max(side, ws), rw);
  frame = max(max(sideFrame, wsFrame), rwFrame);
  return m;
}

vec3 cracks(vec3 p, float scale) {
  vec2 q = p.xy * scale + vec2(p.z * scale * 0.7, 0.0); vec2 i = floor(q), f = fract(q);
  float md = 8.0, md2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = hash22(i + g); float d = length(g + o - f);
    if (d < md) { md2 = md; md = d; } else if (d < md2) md2 = d;
  }
  float e = md2 - md; return vec3(1.0 - smoothstep(0.0, 0.07, e), md, e);
}

Mt bodyMat(vec3 p, vec3 n, float dirt, float dam, out float discardIt) {
  Mt m; m.metal = 0.0; m.rough = 0.30; m.coat = 1.0; m.glass = 0.0; m.emis = vec3(0.0); m.trans = 0.0; m.dirty = 0.0; discardIt = 0.0;
  vec3 ap = vec3(p.x, p.y, abs(p.z));
  m.alb = vec3(0.46, 0.011, 0.017);
  // finition : légère orange-peel + paillettes
  float flake = hash13(floor(p * 220.0));
  m.rough += 0.02 * (flake - 0.5);
  // coutures de portes
  float seam = 0.0;
  float ds = min(min(abs(ap.x - 0.60), abs(ap.x + 0.43)), min(abs(ap.x + 1.27), abs(ap.x - 1.50)));
  seam = (1.0 - smoothstep(0.0015, 0.0045, ds)) * step(0.32, ap.y) * step(ap.y, 1.30) * smoothstep(0.3, 0.6, abs(n.z));
  // capot / hayon : coutures horizontales
  float dh = abs(ap.y - 0.915 - (ap.x - 1.35) * (-0.11)) ; // ligne de capot approx.
  seam = max(seam, (1.0 - smoothstep(0.0015, 0.0045, abs(ap.x - 0.86))) * step(0.5, n.y) * 0.0);
  // poignées
  vec2 hp = vec2(ap.x, ap.y);
  float hdl = (1.0 - smoothstep(0.0, 0.008, box2(hp, vec2(0.18, 0.93), vec2(0.055, 0.011)))) + (1.0 - smoothstep(0.0, 0.008, box2(hp, vec2(-0.76, 0.93), vec2(0.055, 0.011))));
  hdl *= smoothstep(0.5, 0.8, abs(n.z));
  // vitres
  float frame; float win = windowMask(p, n, frame);
  // noir de custode, pied milieu, encadrements
  float sill = smoothstep(0.335, 0.30, ap.y) ;                        // bas de caisse
  float bump = max(smoothstep(1.80, 1.86, ap.x) , smoothstep(-1.80, -1.86, ap.x)) * smoothstep(0.52, 0.48, ap.y);
  // arcs de roue : cache plastique
  float cl = 0.0;
  for (int w = 0; w < 2; w++) { float cx = w == 0 ? 1.25 : -1.25; float rr = length(vec2(p.x - cx, p.y - 0.31)); cl = max(cl, smoothstep(0.40, 0.395, rr) * 0.0 + smoothstep(0.385, 0.40, rr) * smoothstep(0.455, 0.44, rr) * step(0.45, abs(p.z))); }
  // grille et calandre
  float frontFace = smoothstep(0.55, 0.8, n.x) * step(1.8, p.x);
  float grille = frontFace * (1.0 - smoothstep(0.0, 0.01, box2(vec2(p.z, p.y), vec2(0.0, 0.57), vec2(0.36, 0.085))));
  float intake = frontFace * (1.0 - smoothstep(0.0, 0.01, box2(vec2(p.z, p.y), vec2(0.0, 0.40), vec2(0.45, 0.06))));
  // phares
  float hlD = ell2(vec2(abs(p.z), p.y), vec2(0.60, 0.765), vec2(0.215, 0.068));
  float hl = (1.0 - smoothstep(-0.02, 0.0, hlD)) * smoothstep(1.55, 1.7, p.x) * smoothstep(0.1, 0.35, n.x + 0.5 * abs(n.z));
  // feux arrière
  float tlD = ell2(vec2(abs(p.z), p.y), vec2(0.675, 0.865), vec2(0.185, 0.082));
  float tl = (1.0 - smoothstep(-0.02, 0.0, tlD)) * smoothstep(-1.75, -1.9, p.x) * smoothstep(0.1, 0.35, -n.x + 0.5 * abs(n.z));
  float tlAmber = tl * smoothstep(0.0, -0.02, tlD + 0.5) * step(abs(p.z), 0.72) * step(p.y, 0.835) ;
  // clignotants avant, répétiteurs
  float fiD = box2(vec2(abs(p.z), p.y), vec2(0.70, 0.635), vec2(0.07, 0.022));
  float fi = (1.0 - smoothstep(0.0, 0.006, fiD)) * smoothstep(1.7, 1.8, p.x);
  float repD = ell2(vec2(p.x, p.y), vec2(1.42, 0.80), vec2(0.04, 0.012));
  float rep = (1.0 - smoothstep(-0.05, 0.0, repD)) * smoothstep(0.6, 0.9, abs(n.z));
  // plaques
  float plF = (1.0 - smoothstep(0.0, 0.006, box2(vec2(p.z, p.y), vec2(0.0, 0.405), vec2(0.26, 0.055)))) * frontFace;
  float rearFace = smoothstep(0.55, 0.8, -n.x) * step(p.x, -1.9);
  float plR = (1.0 - smoothstep(0.0, 0.006, box2(vec2(p.z, p.y), vec2(0.0, 0.68), vec2(0.26, 0.055)))) * rearFace;
  // dessous
  float under = smoothstep(-0.1, -0.5, n.y);
  // saleté sur le bas de caisse
  float duty = smoothstep(0.75, 0.22, ap.y) * (0.45 + 0.55 * fbm(p.xz * 5.0 + p.y * 3.0));
  float mud = smoothstep(0.45, 0.8, fbm(p.xz * 11.0 + p.y * 9.0)) * smoothstep(0.55, 0.25, ap.y);
  float dustAmt = clamp(dirt * (duty * 0.8 + 0.18) + 0.5 * mud * dirt, 0.0, 0.85);
  // assemblage
  vec3 paint = m.alb;
  m.alb = mix(m.alb, vec3(0.22, 0.17, 0.12), dustAmt);
  m.rough = mix(m.rough, 0.85, dustAmt);
  m.coat = 1.0 - dustAmt;
  float trim = clamp(max(max(sill, bump), max(cl, max(grille, intake))), 0.0, 1.0);
  m.alb = mix(m.alb, vec3(0.012), trim); m.rough = mix(m.rough, 0.6, trim); m.coat *= 1.0 - trim * 0.8;
  m.alb = mix(m.alb, vec3(0.04, 0.0095, 0.012), seam * 0.8);
  m.alb = mix(m.alb, vec3(0.012), hdl * 0.6);
  m.alb = mix(m.alb, vec3(0.55, 0.54, 0.50), max(plF, plR)); m.rough = mix(m.rough, 0.5, max(plF, plR)); m.coat *= 1.0 - max(plF, plR);
  // dessous
  m.alb = mix(m.alb, vec3(0.035, 0.032, 0.03) * (0.6 + fbm(p.xz * 9.0)), under); m.rough = mix(m.rough, 0.85, under); m.coat *= 1.0 - under;
  // vitres
  float wsB = uGlass.x, rwB = uGlass.y, sdB = uGlass.z;
  float brk = n.x > 0.2 ? wsB : (n.x < -0.2 ? rwB : sdB);
  float isWS = smoothstep(0.2, 0.3, n.x) * smoothstep(0.25, 0.4, n.y);
  float isRW = smoothstep(0.2, 0.3, -n.x) * smoothstep(0.1, 0.25, n.y);
  brk = mix(sdB, mix(rwB, wsB, isWS), max(isWS, isRW));
  if (win > 0.5) {
    m.glass = 1.0; m.alb = vec3(0.004); m.metal = 0.0; m.rough = 0.025; m.coat = 0.0; m.trans = 1.0; m.dirty = dirt;
    // fissures
    if (brk > 0.01) {
      vec3 cr = cracks(p, 7.0 + 14.0 * brk); float c = cr.x * smoothstep(0.0, 0.4, brk);
      float hole = step(0.82, hash12(floor(p.xy * 13.0 + p.z * 11.0))) * smoothstep(0.7, 1.0, brk);
      m.alb = mix(m.alb, vec3(0.5, 0.52, 0.53) * (0.35 + 0.65 * cr.y), clamp(c * 0.9 + brk * 0.55, 0.0, 1.0)); m.rough = mix(m.rough, 0.45, brk); m.trans = 1.0 - brk * 0.8;
      if (hole > 0.5) { discardIt = 1.0; }
    }
  }
  if (frame > 0.5) { m.alb = vec3(0.008); m.rough = 0.5; m.glass = 0.0; m.trans = 0.0; m.coat = 0.2; }
  // feux
  float hlOn = uCarA.z;
  if (hl > 0.01) {
    vec3 lens = mix(vec3(0.5), vec3(0.8, 0.85, 0.9), 0.5);
    m.alb = mix(m.alb, vec3(0.12), hl); m.rough = mix(m.rough, 0.06, hl); m.coat = 0.0;
    float side = p.z > 0.0 ? 1.0 - uBrk.x : 1.0;
    float refl = smoothstep(0.1, 0.0, length(vec2(abs(p.z) - 0.50, p.y - 0.77) * vec2(2.0, 4.0)));
    float flick = side;
    m.emis += hl * hlOn * flick * vec3(14.0, 12.5, 10.0) * (0.35 + 0.65 * refl + 0.25 * fbm(p.zy * 40.0));
  }
  if (tl > 0.01) {
    m.alb = mix(m.alb, vec3(0.30, 0.01, 0.01), tl); m.rough = mix(m.rough, 0.1, tl); m.coat = 0.0;
    m.emis += tl * uCarA.x * vec3(7.0, 0.12, 0.08) * (0.5 + 0.5 * fbm(p.zy * 30.0));
    m.emis += tl * (1.0 - tlAmber) * 0.0;
    m.emis += tlAmber * uCarA.y * vec3(14.0, 5.0, 0.2);
    m.alb = mix(m.alb, vec3(0.5, 0.2, 0.01), tlAmber * 0.7);
  }
  m.emis += fi * uCarA.y * vec3(18.0, 6.2, 0.2); m.alb = mix(m.alb, vec3(0.5, 0.22, 0.01), fi);
  m.emis += rep * uCarA.y * vec3(10.0, 3.6, 0.1); m.alb = mix(m.alb, vec3(0.5, 0.22, 0.01), rep);
  // éraflures / métal à nu / terre sur les zones endommagées
  float scr = smoothstep(0.12, 0.7, dam) * smoothstep(0.35, 0.6, fbm(p.xz * 17.0 + p.y * 13.0));
  m.alb = mix(m.alb, vec3(0.55, 0.53, 0.5), scr * 0.9); m.metal = mix(m.metal, 1.0, scr * 0.8); m.rough = mix(m.rough, 0.4, scr);
  float soil = smoothstep(0.05, 0.6, dam) * smoothstep(0.4, 0.7, fbm(p.xy * 6.0 + p.z * 4.0 + 3.0));
  m.alb = mix(m.alb, vec3(0.10, 0.075, 0.05), soil * 0.7);
  m.dirty = max(m.dirty, 0.0);
  return m;
}

// roue (axe z local, rayon 0.31) — le motif angulaire est moyenné sur le flou de rotation
float wheelOpenings(vec2 q, float blur) {
  float r = length(q); float th = atan(q.y, q.x) + uCarB.y;
  float seg = 6.2831853 / 5.0; float acc = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = th + (float(i) / 7.0 - 0.5) * blur;
    float tp = mod(t + 100.0 * seg, seg) - seg * 0.5;
    vec2 pp = vec2(r * cos(tp), r * sin(tp));
    float d = length(pp - vec2(0.125, 0.0) * vec2(1.0, 1.0)) - 0.05;
    acc += 1.0 - smoothstep(-0.004, 0.004, d);
  }
  return acc / 8.0;
}
Mt wheelMat(vec3 p, vec3 n, float dirt) {
  Mt m; m.metal = 0.0; m.rough = 0.8; m.coat = 0.0; m.glass = 0.0; m.emis = vec3(0.0); m.trans = 0.0; m.dirty = 0.0;
  float r = length(p.xy), a = abs(p.z);
  float blur = uCarB.z;
  // pneu
  float isTyre = smoothstep(0.205, 0.215, r) * (1.0 - smoothstep(0.0, 1.0, (a - 0.0) * 0.0));
  float side = smoothstep(0.075, 0.095, a) * smoothstep(0.6, 0.9, abs(n.z));
  float th = atan(p.y, p.x) + uCarB.y;
  // sculpture : lamelles sur la bande de roulement, texte/stries sur le flanc
  float tread = (1.0 - side) * smoothstep(0.28, 0.30, r);
  float lam = 0.5 + 0.5 * sin(th * 46.0);
  float blurK = 1.0 / (1.0 + blur * 30.0);
  float groove = tread * mix(0.5, smoothstep(0.35, 0.65, lam) , blurK);
  float ringS = side * (0.5 + 0.5 * sin(r * 520.0)) * smoothstep(0.225, 0.26, r) * (1.0 - smoothstep(0.27, 0.29, r));
  vec3 rubber = vec3(0.017, 0.017, 0.018) * (0.7 + 0.3 * groove + 0.35 * ringS) + 0.02 * dirt;
  m.alb = rubber; m.rough = 0.88;
  // jante : alliage
  float rimMask = 1.0 - smoothstep(0.200, 0.208, r);
  float win = wheelOpenings(p.xy, blur) * smoothstep(0.205, 0.19, r) * smoothstep(0.065, 0.075, r);
  vec3 alloy = vec3(0.62, 0.63, 0.65);
  float brush = 0.5 + 0.5 * sin(r * 900.0 + th * 3.0);
  vec3 rimC = alloy * (0.85 + 0.15 * brush);
  vec3 disc = vec3(0.22, 0.12, 0.08) * (0.5 + 0.8 * fbm(p.xy * 30.0));       // disque de frein rouillé
  vec3 inner = mix(rimC, disc, win);
  float hubDark = smoothstep(0.03, 0.025, r);
  inner = mix(inner, vec3(0.03), hubDark);
  float isRim = rimMask * step(0.4, abs(n.z) + smoothstep(0.15, 0.2, r)) ;
  vec3 col = mix(m.alb, inner, rimMask);
  m.alb = col; m.metal = mix(0.0, 1.0 - win * 0.7, rimMask); m.rough = mix(0.88, mix(0.28, 0.55, win), rimMask); m.coat = 0.0;
  // poussière
  float dustAmt = clamp(dirt * (0.35 + 0.5 * fbm(p.xy * 20.0)), 0.0, 0.8);
  m.alb = mix(m.alb, vec3(0.27, 0.21, 0.15), dustAmt * 0.6); m.rough = mix(m.rough, 0.9, dustAmt * 0.6); m.metal *= 1.0 - dustAmt;
  return m;
}

// coat clair (vernis) : lobe spéculaire supplémentaire
vec3 clearCoat(vec3 N, vec3 V, float sunVis, vec3 envCol, float amt) {
  vec3 L = uSun.xyz; float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-3);
  vec3 H = normalize(V + L); float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = 0.06 * 0.06 + 1e-4;
  float Fr = 0.04 + 0.96 * pow(1.0 - VoH, 5.0);
  vec3 spec = vec3(D_GGX(NoH, a * 4.0) * V_SmithGGX(NoV, NoL, 0.25) * Fr * PI) * uSunCol.rgb * sunVis * NoL;
  float Fv = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
  return (spec + envCol * Fv) * amt;
}

vec3 envReflect(vec3 R, float rough) {
  float lod = rough * 6.0;
  vec3 sky = skyRad(vec3(R.x, max(R.y, 0.005), R.z), lod);
  vec3 ground = (uAmb[3].rgb * 0.8 + uAmb[2].rgb * 0.2) * 0.9;
  return mix(ground, sky, smoothstep(-0.12, 0.06, R.y));
}

void main() {
  vec3 N = normalize(vNW);
  vec3 V = normalize(uCam.xyz - vW);
  bool back = !gl_FrontFacing;
  if (back) N = -N;
  float discardIt = 0.0;
  Mt m;
  float dirt = uCarB.x;
  if (uPart == 0) m = bodyMat(vP0, normalize(vN0), dirt, vDam, discardIt);
  else if (uPart == 1) m = wheelMat(vP0, normalize(vN0), dirt);
  else if (uPart == 2) { m.alb = mix(vec3(0.035, 0.032, 0.03), vec3(0.075, 0.065, 0.055), fbm(vP0.xz * 30.0 + vP0.y * 20.0)); m.metal = 0.0; m.rough = 0.7; m.emis = vec3(0.0); m.coat = 0.0; m.glass = 0.0; m.trans = 0.0; m.dirty = 0.0; }
  else if (uPart == 3) { m.alb = vec3(0.025, 0.02, 0.02); m.metal = 0.0; m.rough = 0.8; m.emis = vec3(0.0); m.coat = 0.0; m.glass = 0.0; m.trans = 0.0; m.dirty = 0.0; }
  else { m.alb = vec3(1.0, 0.45, 0.04); m.metal = 0.0; m.rough = 0.12; m.emis = vec3(0.0); m.coat = 0.0; m.glass = 0.0; m.trans = 0.0; m.dirty = 0.0; }
  if (discardIt > 0.5 && uPass != 2) { if (uPass == 1) discard; }
  bool isGlass = m.glass > 0.5;
  if (uPass == 1 && isGlass) discard;
  if (uPass == 2 && !isGlass) discard;
  // faces arrière d'un volume plein : habitacle (sombre) sauf caméra à l'intérieur
  bool inside = uCarB.w > 0.5;
  if (back && !inside) {
    if (isGlass) { m.alb = vec3(0.01); }
  }
  float sunVis = horizonVis(vW, 0.0045) * uSunCol.w;
  bool cabin = inside && (uPart == 2 || uPart == 3 || uPart == 4 || (back && uPart == 0 && !isGlass));
  if (cabin) {
    // l'habitacle : le soleil rasant entre par le pare-brise et éclaire tout ce qui est devant l'épaule du conducteur
    sunVis *= smoothstep(-0.55, 0.35, vP0.x);
    if (uPart == 0) { m.alb = vec3(0.17, 0.16, 0.145) * (0.8 + 0.4 * fbm(vP0.xz * 26.0)); m.metal = 0.0; m.rough = 0.92; m.coat = 0.0; m.emis = vec3(0.0); }
  } else sunVis *= shadowVis(vW, N);
  float ao = mix(0.35, 1.0, smoothstep(0.0, 0.55, vW.y - uCarC.x));
  ao = mix(ao, 1.0, smoothstep(-0.2, 0.6, N.y));
  if (uPart == 1) ao *= mix(1.0, smoothstep(0.1, 0.32, length(vP0.xy)) * 0.8 + 0.2, 0.6);
  vec3 R = reflect(-V, N);
  vec3 env = envReflect(R, m.rough);
  vec3 col = shade(m.alb, m.metal, m.rough, N, V, sunVis, ao, env);
  if (m.coat > 0.0) col += clearCoat(N, V, sunVis, env, m.coat);
  // verre : réflexion + saleté éclairée à contre-jour (diffusion vers l'avant)
  float alpha = 1.0;
  if (isGlass) {
    float nd = fbm(vP0.xy * 9.0 + vP0.z * 5.0);
    float streak = smoothstep(0.45, 0.8, fbm(vec2(vP0.x * 5.0, vP0.y * 40.0 + vP0.z * 2.0)));
    float dirtG = clamp(m.dirty * (0.25 + 0.75 * nd) + 0.15 * streak * m.dirty, 0.0, 1.0);
    vec3 toward = normalize(vW - uCam.xyz);
    float fw = max(dot(toward, uSun.xyz), 0.0);
    float ph = 0.12 + 5.0 * pow(fw, 9.0) + 60.0 * pow(fw, 90.0);
    vec3 scat = vec3(0.55, 0.50, 0.42) * uSunCol.rgb * sunVis * ph * dirtG * 0.55 + vec3(0.5, 0.48, 0.45) * ambientCube(N) * dirtG * 0.4;
    col += scat;
    alpha = clamp(m.trans < 0.5 ? 1.0 : 0.12 + 0.9 * dirtG + 0.5 * (1.0 - m.trans), 0.0, 1.0);
    if (!inside) alpha = 1.0;
  }
  col += m.emis;
  if (inside && !isGlass) col += m.alb * uSunCol.rgb * 0.06 * (0.4 + 0.6 * max(dot(N, uSun.xyz), 0.0)) * sunVis;
  col = applyFog(col, vW);
  oCol = vec4(col, uPass == 2 ? alpha : 1.0);
}`;

  // profondeur seule, pour les ombres portées de la voiture
  S.carShadowVS = S.head + S.common + `
layout(location=0) in vec3 aPos;
uniform mat4 uModel; uniform mat4 uLightVP;
void main() { gl_Position = uLightVP * (uModel * vec4(aPos, 1.0)); }`;
  S.depthFS = S.head + `
out vec4 o; void main() { o = vec4(0.0); }`;
})(typeof globalThis !== 'undefined' ? globalThis : window);
