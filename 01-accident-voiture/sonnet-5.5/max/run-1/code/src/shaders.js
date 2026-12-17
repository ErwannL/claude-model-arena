// ───────────────────────────────────────────────────────────────────────────
//  shaders.js — sources GLSL ES 3.00. Tout le décor est calculé ici, sans texture externe.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F;
  const S = F.GLSL = {};

  S.head = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
`;

  // ── bloc commun : UBO global, bruit, ciel, brume, éclairage ───────────────
  S.common = `
layout(std140) uniform G {
  mat4 uView;
  mat4 uProj;
  mat4 uViewProj;
  mat4 uInvViewProj;
  vec4 uCam;      // xyz caméra, w temps film (s)
  vec4 uSun;      // xyz direction vers le soleil, w élévation (rad)
  vec4 uSunCol;   // rgb lumière directe (E/pi), w visibilité globale du soleil
  vec4 uAmb[6];   // cube ambiant +x -x +y -y +z -z
  vec4 uFog;      // x extinction au sol, y hauteur d'échelle, z luminosité, w brume basse
  vec4 uScr;      // w h 1/w 1/h
  vec4 uMisc;     // x exposition, y graine, z saleté, w -
  vec4 uHor;      // x0 z0 1/w 1/h (carte d'horizon)
  vec4 uMist;     // x altitude du plafond de brume basse, y hauteur d'échelle, z densité, w -
  mat4 uShM[2];
  vec4 uShP[2];   // x taille(texels), y biais, z ., w .
  vec4 uPL[2];    // lampe ponctuelle : xyz position, w intensité ; rgb couleur
};
const float PI = 3.14159265359;

uniform sampler2D uNoise;    // 256x256 RGBA bruit blanc (répété)
uniform sampler2D uSkyLUT;
uniform sampler2D uHorTex;

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (i + f + 0.5) * (1.0 / 256.0)).r;
}
float vnoiseC(vec2 p, int c) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 t = texture(uNoise, (i + f + 0.5) * (1.0 / 256.0));
  return c == 0 ? t.r : c == 1 ? t.g : c == 2 ? t.b : t.a;
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; }
  return s;
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

// ── ciel (LUT : u = sqrt(az relatif/pi), v = sqrt(élévation/(pi/2))) ─────────
vec3 skyRad(vec3 rd, float lod) {
  float el = asin(clamp(rd.y, 0.0, 1.0));
  vec2 sh = normalize(uSun.xz + 1e-7), rh = normalize(rd.xz + vec2(1e-7));
  float relAz = acos(clamp(dot(sh, rh), -1.0, 1.0));
  vec2 uv = vec2(sqrt(relAz / PI), sqrt(el / 1.5707963));
  return textureLod(uSkyLUT, uv, lod).rgb;
}

// ── brume : deux couches exponentielles en hauteur (haute brume + brume basse de vallée) ──
float expOD(float dens0, float H, float y0, float dy, float dist) {
  // ∫ dens0 * exp(-(y)/H) ds le long du rayon (y0 + dy*s/dist)
  float k = dy / (dist * H);
  float a = dens0 * exp(-y0 / H);
  return abs(k * dist) < 1e-3 ? a * dist * (1.0 - 0.5 * k * dist) : a * (1.0 - exp(-k * dist)) / k;
}
vec3 fogTransmit(vec3 P, out vec3 rdOut, out float distOut) {
  vec3 d = P - uCam.xyz; float dist = max(length(d), 1e-3); vec3 rd = d / dist;
  rdOut = rd; distOut = dist;
  float od = expOD(uFog.x, uFog.y, uCam.y, d.y, dist);
  // brume basse : densité constante sous le plafond, décroissante au-dessus
  float yc = uMist.x, Hm = uMist.y;
  float odm = expOD(uMist.z, Hm, max(uCam.y, yc) - yc, max(P.y, yc) - max(uCam.y, yc), dist);
  // portion sous le plafond
  float fb = clamp((yc - min(uCam.y, P.y)) / max(abs(d.y), 1e-3), 0.0, 1.0);
  odm += uMist.z * (abs(d.y) < 1e-3 ? (uCam.y < yc ? dist : 0.0) : dist * fb);
  vec3 ext = vec3(1.0, 1.05, 1.16);
  return exp(-(od + odm) * ext);
}
vec3 applyFog(vec3 col, vec3 P) {
  vec3 rd; float dist;
  vec3 T = fogTransmit(P, rd, dist);
  vec3 fogCol = skyRad(normalize(vec3(rd.x, max(rd.y, 0.0) * 0.5 + 0.02, rd.z)), 0.0) * uFog.z;
  return col * T + fogCol * (1.0 - T);
}

// ── ombres : carte d'horizon (relief lointain) ───────────────────────────────
float horizonVis(vec3 P, float soft) {
  vec2 uv = (P.xz - uHor.xy) * uHor.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  float h = texture(uHorTex, uv).r;
  float e = uSun.w;
  return smoothstep(h - soft, h + soft, e);
}

// ── ombres portées : carte 0 = décor fixe (glissière, arbres…), carte 1 = voiture (haute résolution) ──────────
uniform sampler2DShadow uShadow0;
uniform sampler2DShadow uShadow1;
float shadowTap0(vec3 P, vec3 N) {
  vec4 q = uShM[0] * vec4(P + N * 0.04, 1.0);
  if (uShP[0].z < 0.5 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float d = uShP[0].x, s = 0.0;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * d; s += texture(uShadow0, vec3(q.xy + o, q.z - uShP[0].y)); }
  return s * 0.25;
}
float shadowTap1(vec3 P, vec3 N) {
  vec4 q = uShM[1] * vec4(P + N * 0.02, 1.0);
  if (uShP[1].z < 0.5 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float d = uShP[1].x, s = 0.0;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * d; s += texture(uShadow1, vec3(q.xy + o, q.z - uShP[1].y)); }
  return s * 0.25;
}
float shadowVis(vec3 P, vec3 N) { return shadowTap0(P, N) * shadowTap1(P, N); }

// lampe ponctuelle (feux de détresse) : éclairement diffus approché
vec3 plLight(vec3 P, vec3 N) {
  vec3 d = uPL[0].xyz - P; float r2 = dot(d, d);
  float nl = clamp(dot(N, d * inversesqrt(r2 + 1e-4)) * 0.7 + 0.3, 0.0, 1.0);
  return uPL[1].rgb * uPL[0].w * nl / (r2 + 1.5);
}

// ── éclairage PBR simplifié ───────────────────────────────────────────────────
vec3 ambientCube(vec3 n) {
  vec3 n2 = n * n;
  return n2.x * (n.x > 0.0 ? uAmb[0].rgb : uAmb[1].rgb) + n2.y * (n.y > 0.0 ? uAmb[2].rgb : uAmb[3].rgb) + n2.z * (n.z > 0.0 ? uAmb[4].rgb : uAmb[5].rgb);
}
float D_GGX(float NoH, float a) { float a2 = a * a; float d = NoH * NoH * (a2 - 1.0) + 1.0; return a2 / (PI * d * d + 1e-7); }
float V_SmithGGX(float NoV, float NoL, float a) { float k = a * 0.5; return 0.25 / ((NoV * (1.0 - k) + k) * (NoL * (1.0 - k) + k) + 1e-5); }
vec3 envBRDFApprox(vec3 F0, float rough, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1; float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + r.zw; return F0 * AB.x + AB.y;
}
// sunVis : 0..1 (ombre), ao : 0..1, reflect : couleur de réflexion de l'environnement (déjà évaluée) ou négative pour utiliser le ciel
vec3 shade(vec3 albedo, float metal, float rough, vec3 N, vec3 V, float sunVis, float ao, vec3 envCol) {
  vec3 L = uSun.xyz;
  float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-3);
  vec3 H = normalize(V + L); float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  vec3 F0 = mix(vec3(0.04), albedo, metal); vec3 dif = albedo * (1.0 - metal);
  float a = max(rough * rough, 0.002);
  vec3 Fr = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
  vec3 spec = D_GGX(NoH, a) * V_SmithGGX(NoV, NoL, a) * Fr * PI;
  vec3 sun = uSunCol.rgb * sunVis * NoL;
  vec3 col = (dif + spec) * sun;
  col += dif * ambientCube(N) * ao;
  col += envCol * envBRDFApprox(F0, rough, NoV) * ao;
  return col;
}
`;

  // ── LUT du ciel : diffusion simple Rayleigh + Mie + ozone (Nishita / Hillaire) ─
  S.skyLutFS = S.head + `
uniform vec4 uAtmo; // x élévation soleil (rad), y altitude observateur (m), z E_sun, w -
in vec2 vUV; out vec4 o;
const float PI = 3.14159265359;
const float Rg = 6360e3, Ra = 6460e3;
const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float bM = 21e-6;
const vec3 bO = vec3(0.65e-6, 1.881e-6, 0.085e-6);
float raySph(vec3 ro, vec3 rd, float R) { float b = dot(ro, rd), c = dot(ro, ro) - R * R, d = b * b - c; return d < 0.0 ? -1.0 : -b + sqrt(d); }
float raySphNear(vec3 ro, vec3 rd, float R) { float b = dot(ro, rd), c = dot(ro, ro) - R * R, d = b * b - c; return d < 0.0 ? -1.0 : -b - sqrt(d); }
float phR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
float phM(float c) { const float g = 0.78; return 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + c * c)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
vec3 dens(float h) { return vec3(exp(-h / 8000.0), exp(-h / 1200.0), max(0.0, 1.0 - abs(h - 25000.0) / 15000.0)); }
void main() {
  float relAz = PI * vUV.x * vUV.x;
  float el = max(1.5707963 * vUV.y * vUV.y, 0.0015);
  vec3 S = vec3(cos(uAtmo.x), sin(uAtmo.x), 0.0);
  vec3 rd = vec3(cos(el) * cos(relAz), sin(el), cos(el) * sin(relAz));
  vec3 ro = vec3(0.0, Rg + uAtmo.y, 0.0);
  float tMax = raySph(ro, rd, Ra);
  const int NS = 40, NL = 8;
  vec3 odV = vec3(0.0); vec3 sum = vec3(0.0); // R, M
  vec3 sumR = vec3(0.0), sumM = vec3(0.0);
  float cosT = dot(rd, S);
  float t0 = 0.0;
  for (int i = 0; i < NS; i++) {
    float t1 = tMax * pow(float(i + 1) / float(NS), 2.0);
    float tm = 0.5 * (t0 + t1), ds = t1 - t0; t0 = t1;
    vec3 p = ro + rd * tm; float h = length(p) - Rg;
    vec3 d = dens(h);
    odV += d * ds;
    // optique vers le soleil
    float tl = raySph(p, S, Ra);
    float earth = raySphNear(p, S, Rg);
    if (earth > 0.0) continue;
    vec3 odL = vec3(0.0); float dl = tl / float(NL);
    for (int j = 0; j < NL; j++) { vec3 q = p + S * (dl * (float(j) + 0.5)); odL += dens(length(q) - Rg) * dl; }
    vec3 tau = bR * (odV.x + odL.x) + vec3(bM * 1.11) * (odV.y + odL.y) + bO * (odV.z + odL.z);
    vec3 att = exp(-tau);
    sumR += att * d.x * ds; sumM += att * d.y * ds;
  }
  vec3 L = uAtmo.z * (sumR * bR * phR(cosT) + sumM * bM * phM(cosT));
  o = vec4(L, 1.0);
}
`;

  S.fsqVS = S.head + `
out vec2 vUV;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }
`;
})(typeof globalThis !== 'undefined' ? globalThis : window);

// ═══ Passes de scène ═══════════════════════════════════════════════════════════
(function (G) {
  const F = G.F, S = F.GLSL;

  // ── ciel ──────────────────────────────────────────────────────────────────
  S.skyFS = S.head + S.common + `
in vec2 vUV; out vec4 o;
uniform vec4 uCloud; // x couverture, y vitesse, z altitude, w .
float cloudDensity(vec2 p, float t) {
  vec2 q = p + vec2(t * 0.6, 0.0);
  float base = fbm(q * 0.00025 + vec2(0.0, 3.0));
  float det = fbm(q * 0.0011 + 5.0 * base);
  return clamp((base * 1.25 + det * 0.45 - 0.62 + uCloud.x) * 3.0, 0.0, 1.0);
}
void main() {
  vec2 ndc = vUV * 2.0 - 1.0;
  vec4 w = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 rd = normalize(w.xyz / w.w - uCam.xyz);
  vec3 col = skyRad(rd, 0.0);
  float cs = dot(rd, uSun.xyz);
  // disque solaire + couronne
  float ang = acos(clamp(cs, -1.0, 1.0));
  float disc = smoothstep(0.00475, 0.0040, ang);
  vec3 sunC = uSunCol.rgb;
  col += sunC * (disc * 4200.0 * (0.6 + 0.4 * smoothstep(0.0048, 0.0, ang)) + 60.0 * exp(-ang * 55.0) + 1.5 * exp(-ang * 9.0));
  // nuages (plan à altitude fixe) — éclairés par dessous
  if (rd.y > 0.003) {
    float hC = uCloud.z; float tt = (hC - uCam.y) / rd.y;
    vec2 p = uCam.xz + rd.xz * tt;
    float d = cloudDensity(p, uCam.w * 1.5 * uCloud.y);
    // densité vers le soleil (ombre propre)
    vec2 sd = normalize(uSun.xz + 1e-6) * 900.0;
    float d2 = cloudDensity(p + sd, uCam.w * 1.5 * uCloud.y);
    float lit = exp(-d2 * 1.9);
    // couleur : la base reçoit la lumière rasante du couchant (très orangée), le dessus/les ombres le bleu du ciel
    float fade = smoothstep(0.003, 0.09, rd.y);
    vec3 sunTint = uSunCol.rgb;
    float fwd = pow(max(cs, 0.0), 6.0);
    vec3 cl = ambientCube(vec3(0.0, -0.3, 0.0)) * 0.45 * (1.0 - lit) + sunTint * (0.30 * lit + 0.9 * fwd * lit) + skyRad(normalize(vec3(rd.x, 0.4, rd.z)), 3.0) * 0.5;
    float a = d * fade;
    // brume sur nuages lointains
    col = mix(col, cl, a * 0.92);
  }
  o = vec4(col, 1.0);
}`;

  // ── relief ─────────────────────────────────────────────────────────────────
  S.terrainVS = S.head + S.common + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN;
out vec3 vPos; out vec3 vN;
void main() { vPos = aPos; vN = aN; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

  S.bump = `
vec3 bumpN(vec3 N, vec3 P, float h, float strength) {
  vec3 dpdx = dFdx(P), dpdy = dFdy(P); float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - strength * grad);
}`;

  // masque de forêt — doit rester identique à F.forestMask côté JS
  S.forest = `
float forestMask(vec2 p, float alt, float slope) {
  float m1 = vnoise(p * 0.0016 + 3.0);
  float m2 = vnoise(p * 0.0075 + 8.0);
  float lim = 1150.0 + (m1 - 0.5) * 420.0;
  float f = smoothstep(lim, lim - 260.0, alt) * smoothstep(0.30, 0.18, slope);
  f *= smoothstep(0.30, 0.52, m2 + (m1 - 0.5) * 0.5);
  return f;
}`;

  S.terrainFS = S.head + S.common + S.bump + S.forest + `
in vec3 vPos; in vec3 vN; out vec4 o;
uniform vec4 uDbg;
void main() {
  vec3 P = vPos; vec3 N0 = normalize(vN);
  vec3 toCam = uCam.xyz - P; float dist = length(toCam); vec3 V = toCam / dist;
  float fw = length(fwidth(P.xz));               // empreinte du pixel au sol
  float lodHi = smoothstep(2.2, 0.3, fw * 6.0);  // fondu des détails fins
  float lodVh = smoothstep(0.35, 0.05, fw * 6.0);
  float slope0 = 1.0 - N0.y;
  vec2 xz = P.xz;
  float m1 = fbm(xz * 0.0011 + 3.0);
  float m2 = vnoise(xz * 0.0075 + 8.0);
  float m3 = vnoise(xz * 0.03 + 1.0);
  float m4 = vnoise(xz * 0.17 + 5.0);
  float m5 = mix(0.5, vnoise(xz * 1.3 + 2.0), lodHi);
  float m6 = mix(0.5, vnoise(xz * 7.0 + 9.0), lodHi * lodHi);
  float m7 = mix(0.5, vnoise(xz * 31.0 + 4.0), lodVh);
  float alt = P.y;
  // repère de paroi : horizontale le long des courbes de niveau, hauteur
  vec2 T2 = normalize(vec2(-N0.z, N0.x) + 1e-5);
  vec2 rp = vec2(dot(xz, T2), P.y);
  float steep = smoothstep(0.22, 0.60, slope0);
  float rockness = smoothstep(0.17, 0.34, slope0 + (m2 - 0.5) * 0.14) + smoothstep(1250.0, 1750.0, alt + (m1 - 0.5) * 500.0);
  rockness = clamp(rockness, 0.0, 1.0);
  // relief de détail : prairie (bosses, touffes) ou paroi (strates, marches, fissures)
  float strat = vnoise(vec2(rp.y * 1.3, rp.x * 0.04));
  float ledge = smoothstep(0.30, 0.70, fract(rp.y * 0.55 + strat * 1.3));
  float crack = smoothstep(0.05, 0.0, abs(vnoise(vec2(rp.x * 0.55, rp.y * 0.12 + 3.0)) - 0.5));
  float rn1 = vnoise(rp * 2.7), rn2 = mix(0.5, vnoise(rp * 9.0), lodHi), rn3 = mix(0.5, vnoise(rp * 37.0), lodVh);
  float rh = ledge * 0.22 + (rn1 - 0.5) * 0.12 + (rn2 - 0.5) * 0.05 + (rn3 - 0.5) * 0.012 - crack * 0.14;
  float gh = (m3 * 1.4 + m4 * 0.45 + (m5 - 0.5) * 0.14 * lodHi + (m6 - 0.5) * 0.035 * lodHi + (m7 - 0.5) * 0.008 * lodVh);
  float hh = mix(gh, rh, steep * rockness);
  vec3 N = bumpN(N0, P, hh, 1.0 * (0.5 + 0.5 * lodHi));
  float slope = 1.0 - N.y;
  // zones
  float forest = forestMask(xz, alt, slope0) * (1.0 - rockness);
  float snow = smoothstep(1900.0, 2250.0, alt + (m1 - 0.5) * 450.0 + (m4 - 0.5) * 60.0) * smoothstep(0.42, 0.2, slope0);
  // prairie : vert vif / herbe sèche dorée
  vec3 gLush = vec3(0.055, 0.105, 0.024), gDry = vec3(0.17, 0.135, 0.048), gDark = vec3(0.035, 0.062, 0.018);
  float dry = smoothstep(0.35, 0.65, m3 * 0.6 + m2 * 0.5 + (m1 - 0.5) * 0.6);
  vec3 meadow = mix(gLush, gDry, dry);
  meadow = mix(meadow, gDark, smoothstep(0.50, 0.9, m4) * 0.55);
  meadow *= 0.72 + 0.62 * m5 + 0.30 * (m6 - 0.5) * lodHi + 0.5 * (m7 - 0.5) * lodVh;
  // touffes plus sombres (ombres entre les brins) et sentiers de bétail le long des courbes de niveau
  float tuft = smoothstep(0.55, 0.9, vnoise(xz * 3.1 + 1.0));
  meadow *= 1.0 - 0.28 * tuft * lodHi;
  float terr = smoothstep(0.42, 0.5, vnoise(vec2(P.y * 0.9 + m3 * 3.0, dot(xz, T2) * 0.02))) * smoothstep(0.05, 0.25, slope0);
  meadow = mix(meadow, vec3(0.12, 0.095, 0.06), terr * 0.35);
  // fleurs (points clairs à l'échelle d'un mètre)
  vec2 fc = floor(xz * 1.7); float fh = hash12(fc);
  float flower = step(0.965, fh) * lodHi * smoothstep(0.38, 0.28, length(fract(xz * 1.7) - 0.5)) * (1.0 - rockness);
  meadow = mix(meadow, mix(vec3(0.5, 0.45, 0.05), vec3(0.55, 0.5, 0.55), step(0.5, hash12(fc + 7.0))), flower * 0.8);
  // forêt : couronnes sombres + litière
  float crown = vnoise(xz * 0.21 + 2.0) * 0.6 + vnoise(xz * 0.55) * 0.4;
  vec3 forestC = mix(vec3(0.014, 0.024, 0.011), vec3(0.04, 0.052, 0.02), smoothstep(0.35, 0.8, crown)) * (0.7 + 0.6 * m4);
  // roche : strates, ocres, lichens, coulées sombres
  vec3 rockA = vec3(0.075, 0.068, 0.062), rockB = vec3(0.19, 0.165, 0.14), rockC = vec3(0.12, 0.085, 0.062);
  float rmix = strat * 0.5 + rn1 * 0.35 + m4 * 0.25;
  vec3 rock = mix(rockA, rockB, smoothstep(0.25, 0.8, rmix));
  rock = mix(rock, rockC, smoothstep(0.5, 0.85, vnoise(rp * vec2(0.08, 0.3) + 4.0)) * 0.6);
  float lich = smoothstep(0.72, 0.86, vnoise(rp * 1.7 + 5.0)) * (0.5 + 0.5 * rn2);
  rock = mix(rock, vec3(0.30, 0.20, 0.07), lich * 0.5);
  float streakD = smoothstep(0.4, 0.8, vnoise(vec2(rp.x * 2.2, rp.y * 0.05 + 8.0)));
  rock *= 1.0 - 0.35 * streakD * steep - 0.45 * crack;
  rock *= 0.75 + 0.5 * (rn2 * lodHi + 0.5 * (1.0 - lodHi)) + 0.25 * (ledge - 0.5);
  vec3 alb = mix(meadow, forestC, forest);
  alb = mix(alb, rock, rockness);
  alb = mix(alb, vec3(0.78, 0.8, 0.84) * (0.9 + 0.2 * m5), snow);
  float rough = mix(0.88, 0.82, rockness); rough = mix(rough, 0.55, snow);
  float grassW = (1.0 - rockness) * (1.0 - forest * 0.7) * (1.0 - snow);
  // ombre : horizon (relief) + carte d'ombres (voiture, glissière, arbres) ; AO simple par cavité
  float sv = (uDbg.x > 0.5 ? 1.0 : horizonVis(P, 0.0045)) * uSunCol.w * shadowVis(P, N0);
  float ao = 0.55 + 0.45 * smoothstep(0.1, 0.6, m3 + (1.0 - slope) * 0.2) + forest * (crown - 0.55) * 0.5;
  ao *= mix(1.0, 0.65 + 0.35 * (rn1 * 0.5 + ledge * 0.5), rockness * steep) * (1.0 - 0.18 * tuft * lodHi);
  ao = clamp(ao, 0.2, 1.0);
  vec3 env = skyRad(reflect(-V, N), 4.0);
  vec3 col = shade(alb, 0.0, rough, N, V, sv, ao, env * 0.5) + alb * plLight(P, N);
  // translucidité de l'herbe à contre-jour
  float back = pow(clamp(dot(V, -uSun.xyz) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  col += alb * uSunCol.rgb * sv * back * grassW * 0.55 * (0.4 + 0.6 * m5);
  col = applyFog(col, P);
  o = vec4(col, 1.0);
}`;

  // ── route : bitume, lignes, gravier ───────────────────────────────────────
  S.roadVS = S.head + S.common + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV;
out vec3 vPos; out vec3 vN; out vec2 vUV;
void main() { vPos = aPos; vN = aN; vUV = aUV; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

  S.roadFS = S.head + S.common + S.bump + `
in vec3 vPos; in vec3 vN; in vec2 vUV; out vec4 o;
uniform float uHalfW;
void main() {
  vec3 P = vPos; vec3 N0 = normalize(vN);
  vec3 toCam = uCam.xyz - P; float dist = length(toCam); vec3 V = toCam / dist;
  float fw = length(fwidth(P.xz)); float lodHi = smoothstep(0.02, 0.0015, fw);   // détail du grain visible seulement de près
  float off = vUV.x, s = vUV.y;
  // bitume : taches à grande échelle, grain, gravillons clairs
  float n1 = fbm(P.xz * 0.21), n2 = vnoise(P.xz * 1.7), n3 = vnoise(P.xz * 23.0), n4 = vnoise(P.xz * 90.0), n5 = vnoise(P.xz * 310.0);
  float grain = mix(0.5, n3 * 0.5 + n4 * 0.5, lodHi);
  vec3 asph = vec3(0.040, 0.039, 0.042) * (0.80 + 0.40 * n1) * (0.94 + 0.12 * n2) * (0.82 + 0.36 * grain);
  asph += vec3(0.07, 0.065, 0.06) * smoothstep(0.80, 1.0, n5) * lodHi * 0.7;   // gravillons clairs
  // traces de roues : bandes polies (plus brillantes sous un soleil rasant), dépôt de gomme
  float lane = abs(abs(off) - 1.05); float track = smoothstep(0.65, 0.2, lane) * (1.0 - smoothstep(0.0, 1.0, abs(abs(off) - 1.05) - 0.4));
  float center = smoothstep(0.55, 0.0, abs(abs(off) - 0.0)); // huile au centre de la voie
  asph *= 1.0 - 0.18 * track;
  // rustines, fissures, bandes de ressuage
  float patchA = smoothstep(0.60, 0.64, vnoise(P.xz * 0.05 + 31.0));
  asph = mix(asph, asph * 0.62, patchA);
  float tar = smoothstep(0.012, 0.0, abs(vnoise(vec2(P.x * 0.31, s * 0.07 + 7.0)) - 0.5)) * 0.8;
  float crack = smoothstep(0.018, 0.0, abs(vnoise(P.xz * 0.9 + 3.0) - 0.5)) * smoothstep(0.35, 0.65, vnoise(P.xz * 0.11));
  asph *= 1.0 - 0.55 * crack - 0.25 * tar;
  float rough = 0.58 - 0.16 * track - 0.14 * patchA + 0.05 * (n1 - 0.5);
  // accotement : gravillon puis herbe
  float edge = uHalfW - 0.1;
  float onAsph = smoothstep(edge + 0.06, edge - 0.06, abs(off));
  vec3 grav = mix(vec3(0.15, 0.135, 0.11), vec3(0.075, 0.07, 0.062), n2) * (0.85 + 0.3 * grain);
  float grass = smoothstep(uHalfW + 0.9, uHalfW + 1.5, abs(off));
  vec3 gr = mix(vec3(0.05, 0.085, 0.02), vec3(0.14, 0.12, 0.045), n2) * (0.8 + 0.6 * n3);
  grav = mix(grav, gr, grass);
  vec3 alb = mix(grav, asph, onAsph);
  rough = mix(0.93, rough, onAsph);
  // marquages (blanc légèrement jauni, usés, peu rugueux)
  float wearM = smoothstep(0.15, 0.7, vnoise(P.xz * 2.5 + 9.0) * 0.55 + vnoise(P.xz * 0.2) * 0.45 + 0.1);
  float eLine = smoothstep(0.09, 0.065, abs(abs(off) - (uHalfW - 0.38)));
  float dash = step(fract(s / 13.0), 3.0 / 13.0);
  float cLine = smoothstep(0.085, 0.06, abs(off)) * dash;
  float line = max(eLine, cLine) * wearM;
  alb = mix(alb, vec3(0.60, 0.58, 0.50), line * 0.92);
  rough = mix(rough, 0.42, line);
  // micro-relief : très faible, et seulement de près
  float mh = (n4 - 0.5) * 0.0004 + (n3 - 0.5) * 0.0010 + (n5 - 0.5) * 0.0001;
  vec3 N = bumpN(N0, P, mh * lodHi, 1.0);
  float sv = horizonVis(P, 0.0045) * uSunCol.w * shadowVis(P, N0);
  vec3 env = skyRad(reflect(-V, N), 1.0 + rough * 3.0);
  vec3 col = shade(alb, 0.0, rough, N, V, sv, 1.0, env) + alb * plLight(P, N);
  col = applyFog(col, P);
  o = vec4(col, 1.0);
}`;

  // ── affichage / tonemap provisoire ─────────────────────────────────────────
  S.blitFS = S.head + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform float uExposure;
vec3 aces(vec3 x) { const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
void main() { vec3 c = texture(uTex, vUV).rgb * uExposure; c = aces(c); c = pow(c, vec3(1.0 / 2.2)); o = vec4(c, 1.0); }`;
})(typeof globalThis !== 'undefined' ? globalThis : window);
