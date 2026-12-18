// shaders.js — tout le GLSL de la cinématique.

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;

// ---------------------------------------------------------------- bloc commun
const COMMON = `
uniform mat4 uVP;
uniform vec3 uCam;
uniform float uTime;
uniform vec3 uSunDir, uSunCol;
uniform vec3 uAmbSky, uAmbGround;
uniform vec3 uGlowDir, uGlowCol;
uniform vec3 uSkyZen, uSkyMid, uSkyHor, uSkyWarm;
uniform vec4 uFog;       // brume : densité, décroissance verticale, altitude de référence, lointain
uniform float uFogWarm; uniform vec3 uFill;
uniform vec4 uMist;      // nappe de vallée : densité, décroissance, altitude du sommet, —
uniform vec4 uSunLine;   // ligne d'ombre de la crête : y0, kx, kz, douceur
uniform vec3 uHLPos[2]; uniform vec3 uHLDir[2]; uniform vec3 uHLCol[2];
uniform vec4 uPLPos[4]; uniform vec3 uPLCol[4];
uniform mat4 uSunVP; uniform sampler2DShadow uSunShadow; uniform float uSunShadowOn;
uniform mat4 uHLVP; uniform sampler2DShadow uHLShadow; uniform float uHLShadowOn;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0., w=.5; for(int i=0;i<4;i++){ a+=w*vnoise(p); p=p*2.03+vec2(17.1,9.3); w*=.5; } return a; }

vec3 skyColor(vec3 rd){
  float h = max(rd.y, 0.0);
  vec3 c = mix(uSkyHor, uSkyMid, smoothstep(0.0, 0.20, h));
  c = mix(c, uSkyZen, smoothstep(0.12, 0.80, h));
  vec2 sa = normalize(uSunDir.xz);
  float az = max(dot(normalize(rd.xz + vec2(1e-5)), sa), 0.0);
  c += uSkyWarm * (pow(az, 3.0) * exp(-h * 6.5) + 0.7 * pow(az, 26.0) * exp(-h * 2.8));
  return c;
}
vec3 fogColor(vec3 rd){
  vec2 sa = normalize(uSunDir.xz);
  float az = max(dot(normalize(rd.xz + vec2(1e-5)), sa), 0.0);
  return uSkyHor + uSkyWarm * uFogWarm * (pow(az, 3.0) + 0.7 * pow(az, 26.0));
}

float fogInt(float density, float falloff, float ref, float camY, float rdY, float dist){
  float k = rdY * falloff * dist;
  float f = abs(k) < 1e-3 ? 1.0 : (1.0 - exp(-k)) / k;
  return density * exp(min(-(camY - ref) * falloff, 24.0)) * dist * f;
}
float fogAmount(vec3 P){
  vec3 rd = P - uCam; float dist = max(length(rd), 1e-3); rd /= dist;
  float od = fogInt(uFog.x, uFog.y, uFog.z, uCam.y, rd.y, dist) + fogInt(uMist.x, uMist.y, uMist.z, uCam.y, rd.y, dist);
  return 1.0 - exp(-od);
}
vec3 applyFog(vec3 col, vec3 P){
  vec3 rd = normalize(P - uCam);
  return mix(col, fogColor(rd), fogAmount(P));
}

float sunLine(vec3 P){
  float y = uSunLine.x + dot(P.xz, uSunLine.yz) + 22.0 * (vnoise(P.xz * 0.006) - 0.5) + 5.0 * (vnoise(P.xz * 0.031) - 0.5);
  return smoothstep(-uSunLine.w, uSunLine.w, P.y - y);
}
float shadowPCF(sampler2DShadow tex, vec3 sc, float texel){
  float s = 0.0;
  s += texture(tex, sc + vec3(-0.6, -0.9, 0.) * texel); s += texture(tex, sc + vec3(0.9, -0.5, 0.) * texel);
  s += texture(tex, sc + vec3(-0.9, 0.5, 0.) * texel);  s += texture(tex, sc + vec3(0.6, 0.9, 0.) * texel);
  s += texture(tex, sc);
  return s * 0.2;
}
float sunShadow(vec3 P, vec3 N){
  if (uSunShadowOn < 0.5) return 1.0;
  vec4 q = uSunVP * vec4(P + N * 0.10, 1.0);
  vec3 sc = q.xyz * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  sc.z -= 0.0005;
  float e = smoothstep(0.0, 0.06, min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y)));
  return mix(1.0, shadowPCF(uSunShadow, sc, 1.0 / 4096.0), e);
}
float hlShadow(vec3 P, vec3 N){
  if (uHLShadowOn < 0.5) return 1.0;
  vec4 q = uHLVP * vec4(P + N * 0.06, 1.0);
  if (q.w <= 0.0) return 1.0;
  vec3 sc = q.xyz / q.w * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  sc.z -= 0.00035;
  return shadowPCF(uHLShadow, sc, 1.2 / 2048.0);
}
// profil angulaire d'un phare (c = cos de l'angle à l'axe)
float beamProfile(float c){ float s = smoothstep(0.80, 0.985, c); return s * s + 0.07 * smoothstep(0.2, 0.9, c); }
vec3 headlights(vec3 P, vec3 N, float wrap){
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++){
    vec3 L = uHLPos[i] - P; float d2 = dot(L, L); float d = sqrt(d2); L /= d;
    float c = dot(-L, uHLDir[i]);
    if (c < 0.15) continue;
    float att = 1.0 / (1.0 + 0.05 * d + 0.0030 * d2);
    float nl = mix(max(dot(N, L), 0.0), 1.0, wrap);
    sum += uHLCol[i] * beamProfile(c) * att * nl;
  }
  return sum;
}
vec3 pointLights(vec3 P, vec3 N, float wrap){
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++){
    vec3 L = uPLPos[i].xyz - P; float d2 = dot(L, L); float r = uPLPos[i].w;
    if (r <= 0.0 || d2 > r * r) continue;
    float d = sqrt(d2); L /= d;
    float att = pow(1.0 - d / r, 2.0) / (1.0 + d2 * 0.6);
    sum += uPLCol[i] * att * mix(max(dot(N, L), 0.0), 1.0, wrap);
  }
  return sum;
}
// éclairage diffus complet. ao : occlusion ambiante ; wrap : enveloppement (neige, particules)
float gSunVis;
vec3 lighting(vec3 P, vec3 N, float ao, float wrap, out float sunAmt){
  float hemi = N.y * 0.5 + 0.5;
  vec3 L = mix(uAmbGround, uAmbSky, hemi) * ao;
  float g = dot(N, uGlowDir);
  L += uGlowCol * (max(g, 0.0) * 0.75 + 0.25 * (g * 0.5 + 0.5)) * ao;
  float sv = sunLine(P);
#ifndef FAR_LIGHT
  if (sv > 0.001 && dot(uSunCol, vec3(1.0)) > 0.0) sv *= sunShadow(P, N);
#endif
  gSunVis = sv;
  sunAmt = sv * mix(max(dot(N, uSunDir), 0.0), 0.6, wrap * 0.5);
  L += uSunCol * sunAmt;
#ifndef FAR_LIGHT
  vec3 hl = headlights(P, N, wrap > 0.9 ? 1.0 : wrap * 0.42);
  if (dot(hl, vec3(1.0)) > 1e-4) hl *= hlShadow(P, N);
  L += hl;
  L += pointLights(P, N, wrap);
#endif
  return L;
}
`;

// ---------------------------------------------------------------- ciel
export const skyVS = HEAD + `
layout(location=0) in vec2 aP; out vec2 vUV;
void main(){ vUV = aP; gl_Position = vec4(aP, 1.0, 1.0); }`;
export const skyFS = HEAD + COMMON + `
in vec2 vUV; out vec4 o;
uniform mat4 uInvVP; uniform float uStars; uniform vec3 uSunDisc; uniform float uCirrus;
void main(){
  vec4 a = uInvVP * vec4(vUV, -1.0, 1.0), b = uInvVP * vec4(vUV, 1.0, 1.0);
  vec3 rd = normalize(b.xyz / b.w - a.xyz / a.w);
  vec3 c = skyColor(rd);
  float h = max(rd.y, 0.0);
  // étoiles
  if (uStars > 0.0 && rd.y > 0.0){
    vec3 p = rd * 190.0; vec3 ip = floor(p); vec3 fp = fract(p) - 0.5;
    float hs = hash13(ip);
    if (hs > 0.9972){
      vec3 off = (vec3(hash13(ip + 7.1), hash13(ip + 3.3), hash13(ip + 11.7)) - 0.5) * 0.5;
      float d = length(fp - off);
      float m = (hs - 0.9972) / 0.0028;
      float tw = 0.75 + 0.25 * sin(uTime * (2.0 + 5.0 * m) + m * 40.0);
      c += vec3(0.85, 0.92, 1.0) * uStars * tw * (0.25 + 1.6 * m * m) * smoothstep(0.24, 0.0, d) * smoothstep(0.03, 0.30, h);
    }
  }
  // cirrus
  if (uCirrus > 0.0 && rd.y > 0.01){
    vec2 uv = rd.xz / (rd.y + 0.16);
    float n = fbm(uv * vec2(0.55, 1.7) + vec2(3.1, uTime * 0.002)) * 0.65 + fbm(uv * vec2(1.6, 4.6) + 9.0) * 0.35;
    float m = smoothstep(0.50, 0.78, n) * smoothstep(0.02, 0.16, rd.y) * uCirrus;
    vec2 sa = normalize(uSunDir.xz);
    float az = max(dot(normalize(rd.xz), sa), 0.0);
    vec3 lit = mix(uSkyMid * 1.25 + uAmbSky * 0.25, uSkyWarm * 1.5 + uSunCol * 0.10, pow(az, 2.5) * exp(-h * 3.2));
    c = mix(c, lit, m * 0.62);
  }
  // disque solaire
  float sd = dot(rd, uSunDir);
  c += uSunDisc * (smoothstep(0.99990, 0.99996, sd) * 60.0 + pow(max(sd, 0.0), 900.0) * 6.0 + pow(max(sd, 0.0), 70.0) * 0.55);
  // brume d'horizon (mêmes lois que la géométrie)
  vec3 P = uCam + rd * uFog.w;
  c = mix(c, fogColor(rd), fogAmount(P));
  o = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- terrain
export const terrainVS = HEAD + COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aMat;
uniform vec4 uBreach;      // x, z, rayon, intensité : brèche dans le bourrelet
out vec3 vP; out vec3 vN; out vec2 vMat; out vec3 vCol;
void main(){
  vec3 p = aPos;
  float br = uBreach.w * smoothstep(uBreach.z, uBreach.z * 0.35, distance(p.xz, uBreach.xy));
  p.y -= aMat.y * br * 0.85;
  vP = p; vN = aNrm; vMat = vec2(aMat.x, aMat.y * (1.0 - br)); vCol = aCol;
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const terrainFS = lod => HEAD + `#define LOD ${lod}\n` + (lod === 2 ? '#define FAR_LIGHT\n' : '') + COMMON + `
in vec3 vP; in vec3 vN; in vec2 vMat; in vec3 vCol; out vec4 o;
const int uLod = LOD;             // 0 ruban, 1 intermédiaire, 2 lointain
uniform sampler2D uRibMask; uniform vec4 uRibRect;      // x0, z0, 1/w, 1/h
uniform vec4 uMidRect;            // x0, z0, x1, z1
uniform sampler2D uAoTex; uniform vec4 uAoRect;
uniform sampler2D uTrackTex; uniform vec4 uTrackRect;
uniform vec4 uCarBlob;            // ombre de contact : xz centre, cos/sin du lacet (voir uCarBlob2)
uniform vec4 uCarBlob2;           // demi-longueur, demi-largeur, intensité, hauteur
uniform vec4 uBlobs[4];           // autres ombres de contact (x, z, rayon, intensité)
uniform float uSparkle;
void main(){
  if (uLod == 1){
    vec2 uv = (vP.xz - uRibRect.xy) * uRibRect.zw;
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 && texture(uRibMask, uv).r > 0.5) discard;
  } else if (uLod == 2){
    float m = min(min(vP.x - uMidRect.x, uMidRect.z - vP.x), min(vP.z - uMidRect.y, uMidRect.w - vP.z));
    if (m > 21.0) discard;
  }
  vec3 V = normalize(uCam - vP);
  float dist = distance(uCam, vP);
  vec3 N = normalize(vN);
  if (uLod == 2){ vec3 fn = normalize(cross(dFdx(vP), dFdy(vP))); if (fn.y < 0.0) fn = -fn; N = normalize(mix(fn, N, 0.25)); }
  float d = vMat.x, ad = abs(d);
  float steep = 1.0 - N.y;

  // micro-relief de la neige
  float nearK = 1.0 - smoothstep(30.0, 140.0, dist);
#if LOD < 2
  if (nearK > 0.0){
    vec2 q = vP.xz;
    float e = 0.12;
    float n0 = fbm(q * 0.9), nx = fbm((q + vec2(e, 0.)) * 0.9), nz = fbm((q + vec2(0., e)) * 0.9);
    vec2 g = vec2(nx - n0, nz - n0) / e;
    float n1 = vnoise(q * 5.3), n1x = vnoise((q + vec2(0.05, 0.)) * 5.3), n1z = vnoise((q + vec2(0., 0.05)) * 5.3);
    g += vec2(n1x - n1, n1z - n1) / 0.05 * 0.035;
    N = normalize(N + vec3(-g.x, 0.0, -g.y) * 0.16 * nearK);
  }
#endif

  vec3 alb = vec3(0.80, 0.83, 0.90);
  float ao = 1.0, spec = 0.0;

  // traces dans la neige
  float tr = 0.0;
  if (uLod == 0){
    vec2 tuv = (vP.xz - uTrackRect.xy) * uTrackRect.zw;
    if (tuv.x > 0.001 && tuv.x < 0.999 && tuv.y > 0.001 && tuv.y < 0.999){
      float tx = 1.0 / 2048.0;
      tr = texture(uTrackTex, tuv).r;
      float tA = texture(uTrackTex, tuv + vec2(tx * 1.5, 0.)).r, tB = texture(uTrackTex, tuv + vec2(0., tx * 1.5)).r;
      vec2 tg = vec2(tA - tr, tB - tr);
      N = normalize(N + vec3(tg.x, 0.0, tg.y) * 3.2);
    }
  }

  // chaussée : neige tassée, deux ornières sombres
  if (ad < 3.6){
    float edge = smoothstep(3.45, 2.9, ad + 0.25 * (vnoise(vP.xz * 0.7) - 0.5));
    float rutN = vnoise(vP.xz * vec2(1.3, 1.3)) * 0.6 + vnoise(vP.xz * 4.7) * 0.4;
    float rut = smoothstep(0.34, 0.10, abs(ad - 0.72) + 0.22 * (rutN - 0.5));
    float bare = rut * smoothstep(0.30, 0.62, vnoise(vP.xz * 0.21 + 4.0) + 0.25 * rutN);
    vec3 packed = vec3(0.56, 0.60, 0.69) * (0.86 + 0.22 * rutN);
    vec3 road = mix(packed, vec3(0.26, 0.28, 0.33), rut * 0.75);
    road = mix(road, vec3(0.035, 0.038, 0.046), bare * 0.92);
    alb = mix(alb, road, edge);
    spec = bare * edge * 0.5;
    alb = mix(alb, vec3(0.05, 0.055, 0.065), tr * 0.75 * edge);
    N = normalize(mix(N, vec3(0., 1., 0.), 0.5 * edge));
  } else {
    alb *= 1.0 - 0.30 * tr;
    ao *= 1.0 - 0.35 * tr;
  }
  // bourrelet : neige plus grise à la base
  alb *= 1.0 - 0.10 * smoothstep(0.0, 0.3, vMat.y) * (1.0 - smoothstep(0.3, 0.6, vMat.y));

  // roche sur les pentes raides (reliefs lointains et talus)
  if (uLod > 0){
    float rk = smoothstep(0.26, 0.40, steep + 0.10 * (vnoise(vP.xz * 0.012) - 0.5) + 0.05 * (vnoise(vP.xz * 0.06) - 0.5));
    vec3 rock = mix(vec3(0.060, 0.064, 0.082), vec3(0.11, 0.105, 0.115), vnoise(vP.xz * 0.02 + vP.y * 0.02));
    alb = mix(alb, rock, rk);
    // forêt lointaine suggérée (sous la limite des arbres)
    float fr = vCol.y * (1.0 - rk);
    alb = mix(alb, vec3(0.045, 0.062, 0.070), fr * 0.80);
  }

  // occlusion des arbres (carte vue de dessus) et ombres de contact
  if (uLod < 2){
    vec2 auv = (vP.xz - uAoRect.xy) * uAoRect.zw;
    if (auv.x > 0.0 && auv.x < 1.0 && auv.y > 0.0 && auv.y < 1.0) ao *= 1.0 - 0.62 * texture(uAoTex, auv).r;
  }
  float contact = 0.0;
#if LOD == 0
  {
    vec2 r = vP.xz - uCarBlob.xy; vec2 l = vec2(r.x * uCarBlob.z - r.y * uCarBlob.w, r.x * uCarBlob.w + r.y * uCarBlob.z);
    vec2 q = abs(l) - vec2(uCarBlob2.y, uCarBlob2.x);
    float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float soft = 0.30 + uCarBlob2.w * 1.3;
    contact = uCarBlob2.z * (1.0 - smoothstep(-0.25, soft, sdf)) / (1.0 + uCarBlob2.w * 1.2);
    for (int i = 0; i < 4; i++){ float rr = uBlobs[i].z; if (rr > 0.0) contact = max(contact, uBlobs[i].w * (1.0 - smoothstep(rr * 0.2, rr, distance(vP.xz, uBlobs[i].xy)))); }
  }
#endif
  ao *= 1.0 - 0.80 * contact;

  float sunAmt;
  vec3 L = lighting(vP, N, ao, 0.22, sunAmt);
  // la neige diffuse la lumière rasante vers l'avant : elle s'embrase quand on regarde vers le soleil
  float fwdS = max(dot(-V, uSunDir), 0.0);
  L += uSunCol * gSunVis * (0.045 + 0.12 * pow(fwdS, 5.0)) * (0.35 + 0.65 * ao);
  L *= 1.0 - 0.55 * contact;
  vec3 col = alb * L;

  // reflets rasants de la neige et paillettes au soleil
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += skyColor(reflect(-V, N)) * fres * 0.10 * ao * (1.0 - spec);
  vec3 H = normalize(V + uSunDir);
  float nh = max(dot(N, H), 0.0);
  col += uSunCol * gSunVis * (pow(nh, 70.0) * 0.20 + pow(nh, 700.0) * 0.7) * (1.0 - 0.6 * tr) * (0.3 + 0.7 * ao);
#if LOD < 2
  if (uSparkle > 0.0 && nearK > 0.0){
    vec2 cell = floor(vP.xz * 46.0);
    float hsp = hash12(cell);
    float tw = fract(hsp * 91.7 + dot(V, vec3(13.1, 7.7, 9.3)) * 3.0);
    float gl = step(0.985, hsp) * smoothstep(0.75, 1.0, tw);
    col += (uSunCol * gSunVis * 1.6 + headlights(vP, N, 0.3) * 1.2) * gl * uSparkle * nearK;
  }
#endif
  // chaussée mouillée : reflet des phares
#if LOD == 0
  if (spec > 0.0){
    for (int i = 0; i < 2; i++){
      vec3 Lh = normalize(uHLPos[i] - vP); vec3 Hh = normalize(V + Lh);
      float dd = distance(uHLPos[i], vP);
      col += uHLCol[i] * spec * pow(max(dot(N, Hh), 0.0), 90.0) * 2.0 / (1.0 + 0.02 * dd * dd) * beamProfile(dot(-Lh, uHLDir[i]));
    }
  }
#endif
  col = applyFog(col, vP);
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- objets éclairés (couleurs par sommet)
const LIT_FS_BODY = `
in vec3 vP; in vec3 vN; in vec3 vCol; in vec2 vMat; in float vAo; out vec4 o;
uniform vec3 uEmi[8];
uniform float uRim;
void main(){
  vec3 V = normalize(uCam - vP);
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  int ch = int(vMat.x + 0.5);
  vec3 col;
  if (ch > 0){
    col = vCol * uEmi[ch];
    float sA; col += vCol * (lighting(vP, N, vAo, 0.0, sA) + uFill) * (ch == 5 ? 0.03 : 0.4);
  } else {
    float sunAmt;
    vec3 L = lighting(vP, N, vAo, 0.0, sunAmt) + uFill * (0.55 + 0.45 * N.y) * vAo;
    col = vCol * L;
    // contre-jour : la lumière rasante accroche le poil, la laine, la neige des branches
    if (uRim > 0.0){
      float toSun = max(dot(-V, uSunDir), 0.0);
      float rim = uRim * gSunVis * pow(1.0 - max(dot(N, V), 0.0), 2.5) * toSun * toSun
                * smoothstep(-0.35, 0.25, dot(N, uSunDir)) * smoothstep(-0.55, 0.05, N.y);
      col += mix(vCol, vec3(0.75), 0.35) * uSunCol * rim;
    }
    float spec = vMat.y;
    if (spec > 0.0){
      vec3 R = reflect(-V, N);
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      col += skyColor(R) * fres * spec * vAo * (R.y < 0.0 ? 0.35 : 1.0);
      vec3 H = normalize(V + uSunDir);
      col += uSunCol * sunAmt * pow(max(dot(N, H), 0.0), 120.0) * spec * 3.0;
      for (int i = 0; i < 2; i++){
        vec3 Lh = normalize(uHLPos[i] - vP); vec3 Hh = normalize(V + Lh); float dd = distance(uHLPos[i], vP);
        col += uHLCol[i] * spec * pow(max(dot(N, Hh), 0.0), 80.0) / (1.0 + 0.03 * dd * dd) * beamProfile(dot(-Lh, uHLDir[i]));
      }
    }
  }
  col = applyFog(col, vP);
  o = vec4(col, 1.0);
}`;
export const litVS = HEAD + COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aMat;
uniform mat4 uModel; uniform float uAoBase;
out vec3 vP; out vec3 vN; out vec3 vCol; out vec2 vMat; out float vAo;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vP = w.xyz; vN = mat3(uModel) * aNrm; vCol = aCol; vMat = aMat; vAo = uAoBase;
  gl_Position = uVP * w;
}`;
export const litFS = HEAD + COMMON + LIT_FS_BODY;

// sapins instanciés : i0 = (x, y, z, hauteur), i1 = (lacet, teinte, penchant, graine)
const TREE_XFORM = `
vec3 treeXform(vec3 p, vec4 i0, vec4 i1, out mat3 R){
  float c = cos(i1.x), s = sin(i1.x);
  float lean = (i1.z - 0.5) * 0.10;
  R = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
  float wide = 0.92 + 0.30 * fract(i1.w * 7.31);
  vec3 q = vec3(p.x * wide, p.y, p.z * wide) * i0.w;
  q.x += q.y * lean; q.z += q.y * lean * 0.6;
  return R * q + i0.xyz;
}`;
export const treeVS = HEAD + COMMON + TREE_XFORM + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aMat;
layout(location=4) in vec4 aI0; layout(location=5) in vec4 aI1;
uniform vec4 uShake;      // secousse du grand sapin : xz, amplitude, —
uniform float uSnowLoad;  // 1 = branches chargées de neige
out vec3 vP; out vec3 vN; out vec3 vCol; out vec2 vMat; out float vAo;
void main(){
  mat3 R; vec3 w = treeXform(aPos, aI0, aI1, R);
  w.xz += uShake.xy * aPos.y * aPos.y * aI0.w * uShake.z;
  vP = w; vN = R * aNrm;
  // aMat.y = 1 pour les faces enneigées
  vec3 green = aCol * (0.7 + 0.6 * aI1.y);
  vec3 snow = vec3(0.80, 0.83, 0.90);
  float isSnow = (aMat.y > 0.5 && aMat.y < 1.5) ? 1.0 : 0.0;
  vCol = mix(aMat.y > 1.5 ? aCol : green, snow, isSnow * uSnowLoad);
  vMat = vec2(0.0, 0.0);
  vAo = mix(0.45, 1.0, smoothstep(0.0, 0.55, aPos.y)) ;
  gl_Position = uVP * vec4(w, 1.0);
}`;

// sapins lointains : tout l'éclairage est fait au sommet (ils sont des milliers, de quelques pixels)
export const treeLoVS = HEAD + '#define FAR_LIGHT\n' + COMMON + TREE_XFORM + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aMat;
layout(location=4) in vec4 aI0; layout(location=5) in vec4 aI1;
out vec3 vColor;
void main(){
  mat3 R; vec3 w = treeXform(aPos, aI0, aI1, R);
  vec3 N = R * aNrm;
  vec3 green = aCol * (0.7 + 0.6 * aI1.y);
  float isSnow = (aMat.y > 0.5 && aMat.y < 1.5) ? 1.0 : 0.0;
  vec3 alb = mix(aMat.y > 1.5 ? aCol : green, vec3(0.80, 0.83, 0.90), isSnow);
  float ao = mix(0.45, 1.0, smoothstep(0.0, 0.55, aPos.y));
  float sA; vec3 L = lighting(w, N, ao, 0.0, sA);
  vColor = applyFog(alb * L, w);
  gl_Position = uVP * vec4(w, 1.0);
}`;
export const treeLoFS = HEAD + `in vec3 vColor; out vec4 o; void main(){ o = vec4(vColor, 1.0); }`;

// ---------------------------------------------------------------- profondeur seule (cartes d'ombre)
export const depthVS = HEAD + `
layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform mat4 uModel;
void main(){ gl_Position = uVP * uModel * vec4(aPos, 1.0); }`;
export const depthTreeVS = HEAD + TREE_XFORM + `
layout(location=0) in vec3 aPos; layout(location=4) in vec4 aI0; layout(location=5) in vec4 aI1; uniform mat4 uVP;
void main(){ mat3 R; gl_Position = uVP * vec4(treeXform(aPos, aI0, aI1, R), 1.0); }`;
export const depthFS = HEAD + `void main(){}`;

// ---------------------------------------------------------------- cartes vues de dessus (masques)
export const topVS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=2) in vec3 aCol; uniform vec4 uRect; out float vV;
void main(){ vV = aCol.x; vec2 uv = (aPos.xz - uRect.xy) * uRect.zw; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
export const topFS = HEAD + `in float vV; out vec4 o; void main(){ o = vec4(vV); }`;
// pastilles : i0 = (x, z, rayon, intensité)
export const blobVS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=4) in vec4 aI0; uniform vec4 uRect; out vec2 vL; out float vK;
void main(){ vL = aPos.xz; vK = aI0.w; vec2 w = aI0.xy + aPos.xz * aI0.z; vec2 uv = (w - uRect.xy) * uRect.zw; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
export const blobFS = HEAD + `in vec2 vL; in float vK; out vec4 o; void main(){ float r = length(vL); float a = smoothstep(1.0, 0.15, r); o = vec4(vK * a * a); }`;
// traces : aPos = (x, t, z) ; aCol = (u transversal, force, —)
export const trackVS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=2) in vec3 aCol; uniform vec4 uRect; uniform float uTime; out vec3 vA;
void main(){ vA = vec3(aCol.xy, aPos.y); vec2 uv = (aPos.xz - uRect.xy) * uRect.zw; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
export const trackFS = HEAD + `
in vec3 vA; out vec4 o; uniform float uTime;
void main(){ if (vA.z > uTime) discard; float u = abs(vA.x); float p = smoothstep(1.0, 0.25, u); o = vec4(vA.y * p); }`;

// ---------------------------------------------------------------- particules (instanciées, sans état)
// i0 = (p0.xyz, t0) ; i1 = (v0.xyz, durée) ; i2 = (taille0, taille1, frottement, gravité) ; i3 = (alpha, graine, type, éclat)
const PARTICLE_POS = `
vec3 ppos(vec4 i0, vec4 i1, vec4 i2, float t){
  float tau = max(t - i0.w, 0.0), k = max(i2.z, 1e-3);
  float e = (1.0 - exp(-k * tau)) / k;
  vec3 p = i0.xyz + i1.xyz * e;
  p.y -= i2.w * (tau - e) / k;
  // lente dérive turbulente
  float s = i3seed;
  p.xz += 0.25 * vec2(sin(tau * 0.9 + s * 40.0), cos(tau * 0.7 + s * 23.0)) * min(tau, 2.0);
  return p;
}`;
export const partVS = HEAD + COMMON + `
layout(location=0) in vec3 aPos;
layout(location=4) in vec4 aI0; layout(location=5) in vec4 aI1; layout(location=6) in vec4 aI2; layout(location=7) in vec4 aI3;
uniform mat4 uVPa, uVPb; uniform float uTimeA, uTimeB; uniform vec2 uRes; uniform float uPxScale;
out vec2 vL; out vec4 vColA; out float vDepth; out float vSeed; out float vKind; out float vHalf;
float i3seed;
` + PARTICLE_POS + `
void main(){
  i3seed = aI3.y;
  float tau = uTime - aI0.w, life = aI1.w;
  if (tau < 0.0 || tau > life){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float u = tau / life;
  vec3 pa = ppos(aI0, aI1, aI2, uTimeA), pb = ppos(aI0, aI1, aI2, uTimeB), pc = ppos(aI0, aI1, aI2, uTime);
  vec4 ca = uVPa * vec4(pa, 1.0), cb = uVPb * vec4(pb, 1.0), cc = uVP * vec4(pc, 1.0);
  if (cc.w < 0.05){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float size = mix(aI2.x, aI2.y, 1.0 - (1.0 - u) * (1.0 - u));
  float rpx = max(size * uPxScale / cc.w, 0.35);                       // rayon en pixels
  vec2 sa = ca.xy / max(ca.w, 0.05) * uRes * 0.5, sb = cb.xy / max(cb.w, 0.05) * uRes * 0.5, sc = cc.xy / cc.w * uRes * 0.5;
  vec2 dir = sb - sa; float len = length(dir);
  dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
  len = min(len, 400.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 px = sc + dir * aPos.x * (rpx + len * 0.5) + nrm * aPos.y * rpx;
  vHalf = len * 0.5 / rpx;
  vL = vec2(aPos.x * (1.0 + vHalf), aPos.y);
  float kind = aI3.z;
  float fade = kind < 0.5 ? smoothstep(0.0, 0.06, u) * pow(1.0 - u, 1.4) : smoothstep(0.0, 0.03, u) * (1.0 - smoothstep(0.75, 1.0, u));
  float alpha = aI3.x * fade;
  if (kind < 0.5) alpha *= (2.0 * rpx / (2.0 * rpx + len))               // conservation de l'énergie de la traînée
                         * clamp(1.35 - rpx / (0.26 * uRes.y), 0.0, 1.0);  // une bouffée qui remplit l'écran s'efface
  float sunAmt;
  vec3 L = lighting(pc, vec3(0.0, 1.0, 0.0), 1.0, kind < 0.5 ? 0.5 : 1.0, sunAmt);
  vec3 col = vec3(0.86, 0.89, 0.95) * L * (1.0 + aI3.w);
  col += uSunCol * sunAmt * aI3.w * 2.0;
  // à contre-jour la poudreuse s'allume : devant la lueur de l'aube, puis devant le soleil
  vec3 vd = normalize(pc - uCam);
  float az = max(dot(normalize(vd.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.0);
  col += vec3(0.86, 0.89, 0.95) * ((uSkyWarm * 0.52 + uSkyHor * 1.3) * (pow(az, 4.0) * exp(-max(vd.y, 0.0) * 3.0))
       + uSunCol * gSunVis * (0.8 * pow(max(dot(vd, uSunDir), 0.0), 8.0))) * (kind < 0.5 ? 1.0 : 0.6);
  col = applyFog(col, pc);
  vColA = vec4(col, alpha);
  vDepth = cc.w; vSeed = aI3.y; vKind = kind;
  gl_Position = vec4(px / (uRes * 0.5), cc.z / cc.w, 1.0);
}`;
export const partFS = HEAD + `
in vec2 vL; in vec4 vColA; in float vDepth; in float vSeed; in float vKind; in float vHalf; out vec4 o;
uniform sampler2D uDepthTex; uniform vec2 uNearFar;
float lin(float z){ float n = uNearFar.x, f = uNearFar.y; return 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n)); }
void main(){
  // capsule : la traînée est un segment, ses bouts sont arrondis
  float a;
  if (vKind < 0.5){                                           // poudreuse : gaussienne molle
    float dx = max(abs(vL.x) - vHalf, 0.0);
    float rr = length(vec2(dx, vL.y));
    a = exp(-rr * rr * 3.2) - 0.04;
  } else {                                                    // flocon / éclat : part du temps où le disque couvre le point
    float c = sqrt(max(1.0 - vL.y * vL.y, 0.0));
    float m = max(min(vHalf, c), 1e-3);
    a = clamp((vHalf + c - abs(vL.x)) / (2.0 * m), 0.0, 1.0) * min(1.0, c / max(vHalf, 1e-3)) * smoothstep(1.0, 0.8, abs(vL.y));
  }
  if (a <= 0.0) discard;
  float sceneZ = lin(texelFetch(uDepthTex, ivec2(gl_FragCoord.xy), 0).r);
  float soft = vKind < 0.5 ? clamp((sceneZ - vDepth) / 0.9, 0.0, 1.0) : step(vDepth, sceneZ);
  float near = smoothstep(0.15, 0.9, vDepth);
  a *= vColA.a * soft * near;
  o = vec4(vColA.rgb * a, a);
}`;

// chute de neige : volume torique autour de la caméra. i0 = (graine xyz dans [0,1], phase)
export const snowVS = HEAD + COMMON + `
layout(location=0) in vec3 aPos; layout(location=4) in vec4 aI0;
uniform mat4 uVPa, uVPb; uniform vec3 uCamA, uCamB; uniform float uTimeA, uTimeB; uniform vec2 uRes; uniform float uPxScale;
uniform vec4 uSnow;      // taille de boîte, vitesse de chute, taille des flocons, alpha
uniform vec3 uWind;
uniform vec2 uLens;      // rayon de l'ouverture, distance de mise au point
out vec2 vL; out vec4 vColA; out float vDepth; out float vSeed; out float vKind; out float vHalf;
vec3 flake(float t, vec3 cam){
  float B = uSnow.x;
  vec3 v = uWind + vec3(0.0, -uSnow.y * (0.7 + 0.6 * aI0.w), 0.0);
  vec3 p = aI0.xyz * B + v * t;
  p.xz += 0.18 * vec2(sin(t * 1.7 + aI0.w * 50.0), cos(t * 1.3 + aI0.w * 31.0));
  return mod(p - cam + 0.5 * B, B) - 0.5 * B + cam;
}
void main(){
  vec3 pc = flake(uTime, uCam);
  vec3 vel = uWind + vec3(0.0, -uSnow.y * (0.7 + 0.6 * aI0.w), 0.0);
  vec3 pa = pc + vel * (uTimeA - uTime), pb = pc + vel * (uTimeB - uTime);
  vec4 ca = uVPa * vec4(pa, 1.0), cb = uVPb * vec4(pb, 1.0), cc = uVP * vec4(pc, 1.0);
  if (cc.w < 0.12 || ca.w < 0.05 || cb.w < 0.05){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float rpx = max(uSnow.z * (0.6 + 0.8 * fract(aI0.w * 13.7)) * uPxScale / cc.w, 0.5);
  float coc = uLens.x * uPxScale * abs(1.0 / cc.w - 1.0 / max(uLens.y, 0.1));     // cercle de confusion, en pixels
  float r0 = rpx; rpx = sqrt(rpx * rpx + coc * coc);
  float defocus = (r0 * r0) / (rpx * rpx);
  if (defocus < 0.004){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sa = ca.xy / ca.w * uRes * 0.5, sb = cb.xy / cb.w * uRes * 0.5, sc = cc.xy / cc.w * uRes * 0.5;
  vec2 dir = sb - sa; float len = length(dir);
  dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
  len = min(len, 500.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 px = sc + dir * aPos.x * (rpx + len * 0.5) + nrm * aPos.y * rpx;
  vHalf = len * 0.5 / rpx;
  vL = vec2(aPos.x * (1.0 + vHalf), aPos.y);
  float dist = distance(pc, uCam);
  float fade = smoothstep(uSnow.x * 0.5, uSnow.x * 0.36, dist);
  float alpha = uSnow.w * fade * defocus * min(1.0, (uSnow.z * uPxScale / cc.w) / 0.5);
  float sunAmt;
  vec3 L = lighting(pc, vec3(0.0, 1.0, 0.0), 1.0, 1.0, sunAmt);
  vec3 col = vec3(0.9, 0.92, 0.97) * (L + uSunCol * sunAmt * 3.0);
  vec3 vd = normalize(pc - uCam);
  float az = max(dot(normalize(vd.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.0);
  col += vec3(0.9, 0.92, 0.97) * (uSkyWarm * 0.36 + uSkyHor * 0.9) * (pow(az, 4.0) * exp(-max(vd.y, 0.0) * 3.0));
  col = applyFog(col, pc);
  vColA = vec4(col, alpha); vDepth = cc.w; vSeed = aI0.w; vKind = 1.0;
  gl_Position = vec4(px / (uRes * 0.5), cc.z / cc.w, 1.0);
}`;

// ---------------------------------------------------------------- faisceaux volumétriques des phares
export const beamVS = HEAD + `
layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform mat4 uModel; out vec3 vP;
void main(){ vec4 w = uModel * vec4(aPos, 1.0); vP = w.xyz; gl_Position = uVP * w; }`;
export const beamFS = HEAD + COMMON + `
in vec3 vP; out vec4 o;
uniform sampler2D uDepthTex; uniform mat4 uInvVP; uniform vec2 uRes; uniform float uBeamDensity; uniform float uBeamLen; uniform float uSeed;
uniform vec3 uApex, uAxis;
float lampScatter(vec3 X, vec3 V){
  float sum = 0.0;
  for (int i = 0; i < 2; i++){
    vec3 L = X - uHLPos[i]; float d2 = dot(L, L); float d = sqrt(d2); L /= d;
    float c = dot(L, uHLDir[i]);
    float prof = smoothstep(0.90, 0.992, c); prof = prof * prof + 0.04 * smoothstep(0.75, 0.95, c);
    float att = 1.0 / (0.6 + 0.9 * d + 0.10 * d2) * smoothstep(uBeamLen, uBeamLen * 0.35, d);
    float cosT = dot(L, V);                     // V = vers la caméra ; 1 = on regarde la lampe en face
    float g = 0.55; float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5) * 0.25 + 0.35;
    sum += prof * att * ph * dot(uHLCol[i], vec3(0.333));
  }
  return sum;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float z = texelFetch(uDepthTex, ivec2(gl_FragCoord.xy), 0).r;
  vec4 w = uInvVP * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vec3 S = w.xyz / w.w;
  vec3 rd = S - uCam; float tScene = length(rd); rd /= tScene;
  // intervalle du rayon dans le cône englobant (sommet uApex, axe uAxis)
  const float cosA = 0.927;       // demi-angle ≈ 22°
  vec3 co = uCam - uApex;
  float vd = dot(rd, uAxis), cd = dot(co, uAxis), c2 = cosA * cosA;
  float A = vd * vd - c2, B = 2.0 * (vd * cd - c2 * dot(rd, co)), C = cd * cd - c2 * dot(co, co);
  float t0 = 0.0, t1 = tScene;
  float disc = B * B - 4.0 * A * C;
  if (disc < 0.0){ if (!(C > 0.0 && cd > 0.0)) discard; }
  else {
    float sq = sqrt(disc); float ra = (-B - sq) / (2.0 * A), rb = (-B + sq) / (2.0 * A);
    float lo = min(ra, rb), hi = max(ra, rb);
    if (A < 0.0){ if (dot(co + rd * (0.5 * (lo + hi)), uAxis) < 0.0) discard; t0 = max(t0, lo); t1 = min(t1, hi); }
    else {
      if (vd > 0.0){ if (dot(co + rd * (hi + 1.0), uAxis) < 0.0) discard; t0 = max(t0, hi); }
      else { if (dot(co + rd * (lo - 1.0), uAxis) < 0.0) discard; t1 = min(t1, lo); }
    }
  }
  // limite de portée le long de l'axe
  if (abs(vd) > 1e-4){ float tl = (uBeamLen - cd) / vd; if (vd > 0.0) t1 = min(t1, tl); else t0 = max(t0, tl); }
  if (t1 <= t0) discard;
  const int NS = 10;
  float jit = hash12(gl_FragCoord.xy + uSeed * 61.7);
  float dt = (t1 - t0) / float(NS), acc = 0.0;
  for (int i = 0; i < NS; i++){
    float t = t0 + (float(i) + jit) * dt;
    vec3 X = uCam + rd * t;
    float sc = lampScatter(X, -rd);
    if (sc > 1e-5 && uHLShadowOn > 0.5){
      vec4 q = uHLVP * vec4(X, 1.0);
      if (q.w > 0.0){ vec3 s3 = q.xyz / q.w * 0.5 + 0.5; if (s3.x > 0.0 && s3.x < 1.0 && s3.y > 0.0 && s3.y < 1.0 && s3.z < 1.0) sc *= texture(uHLShadow, vec3(s3.xy, s3.z - 0.0004)); }
    }
    // la brume s'épaissit au ras du sol
    acc += sc * dt;
  }
  if (!(acc >= 0.0 && acc < 1e4)) discard;
  vec3 tint = normalize(uHLCol[0] + uHLCol[1] + 1e-5) * 1.732;
  vec3 col = tint * acc * uBeamDensity;
  col *= 1.0 - fogAmount(uCam + rd * t0) * 0.7;
  o = vec4(col, 0.0);
}`;

// ---------------------------------------------------------------- halos (lampes, soleil)
// i0 = (pos, taille px) ; i1 = (couleur, allongement) ; i2 = (occlusion 0/1 testée, —)
export const glowVS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=4) in vec4 aI0; layout(location=5) in vec4 aI1; layout(location=6) in vec4 aI2;
uniform mat4 uVP; uniform vec2 uRes; uniform sampler2D uDepthTex; uniform vec2 uNearFar; uniform float uGlowScale;
out vec2 vL; out vec3 vCol; out float vStreak;
void main(){
  vec4 c = uVP * vec4(aI0.xyz, 1.0);
  if (c.w < 0.05){ gl_Position = vec4(2.0); return; }
  vec2 ndc = c.xy / c.w; float zn = c.z / c.w * 0.5 + 0.5;
  float vis = 1.0;
  if (aI2.x > 0.5){
    vis = 0.0;
    for (int i = 0; i < 5; i++){
      vec2 off = (i == 0 ? vec2(0.) : vec2(cos(float(i) * 1.5708), sin(float(i) * 1.5708))) * 2.5 / uRes;
      vec2 uv = ndc * 0.5 + 0.5 + off;
      float z = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? 1.0 : texture(uDepthTex, uv).r;
      vis += step(zn - 0.00002, z) * 0.2;
    }
  }
  float sz = aI0.w * uGlowScale;
  vec2 px = aPos.xy * vec2(sz * aI1.w, sz);
  vL = aPos.xy; vCol = aI1.rgb * vis; vStreak = aI1.w;
  gl_Position = vec4(ndc + px / (uRes * 0.5), 0.0, 1.0);
}`;
export const glowFS = HEAD + `
in vec2 vL; in vec3 vCol; in float vStreak; out vec4 o;
void main(){
  float r = length(vL);
  float a;
  if (vStreak > 1.5){ float y = abs(vL.y), x = abs(vL.x); a = exp(-y * y * 30.0) * pow(max(1.0 - x, 0.0), 2.2) * 0.6; }
  else { a = pow(max(1.0 - r, 0.0), 3.0) * 0.5 + exp(-r * r * 60.0) * 1.2; }
  o = vec4(vCol * a, 0.0);
}`;

// ---------------------------------------------------------------- post-traitement
export const quadVS = HEAD + `layout(location=0) in vec2 aP; out vec2 vUV; void main(){ vUV = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }`;
export const copyFS = HEAD + `in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform float uK; void main(){ o = texture(uTex, vUV) * uK; }`;
// une sous-image ne doit jamais empoisonner la somme : ni NaN, ni infini, ni luciole
export const accumFS = HEAD + `in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform float uK;
void main(){
  vec3 c = texture(uTex, vUV).rgb;
  if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0)) c = max(c, vec3(0.0));
  if (!(c.r < 1e6 && c.g < 1e6 && c.b < 1e6)) c = vec3(0.0);
  o = vec4(min(c, vec3(400.0)) * uK, 1.0);
}`;
export const brightFS = HEAD + `in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThresh;
void main(){
  vec3 c = vec3(0.0);
  c += texture(uTex, vUV + uTexel * vec2(-1., -1.)).rgb; c += texture(uTex, vUV + uTexel * vec2(1., -1.)).rgb;
  c += texture(uTex, vUV + uTexel * vec2(-1., 1.)).rgb;  c += texture(uTex, vUV + uTexel * vec2(1., 1.)).rgb;
  c *= 0.25; c = min(c, vec3(60.0));
  float l = max(c.r, max(c.g, c.b));
  float k = max(l - uThresh, 0.0); k = k * k / (k + 0.6);
  o = vec4(c * (k / max(l, 1e-4)), 1.0);
}`;
export const downFS = HEAD + `in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel;
void main(){
  vec3 c = texture(uTex, vUV).rgb * 4.0;
  c += texture(uTex, vUV + uTexel * vec2(-1., -1.)).rgb; c += texture(uTex, vUV + uTexel * vec2(1., -1.)).rgb;
  c += texture(uTex, vUV + uTexel * vec2(-1., 1.)).rgb;  c += texture(uTex, vUV + uTexel * vec2(1., 1.)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;
export const upFS = HEAD + `in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform sampler2D uAdd; uniform vec2 uTexel; uniform float uK;
void main(){
  vec3 c = vec3(0.0);
  c += texture(uTex, vUV + uTexel * vec2(-1., 0.)).rgb * 2.0; c += texture(uTex, vUV + uTexel * vec2(1., 0.)).rgb * 2.0;
  c += texture(uTex, vUV + uTexel * vec2(0., -1.)).rgb * 2.0; c += texture(uTex, vUV + uTexel * vec2(0., 1.)).rgb * 2.0;
  c += texture(uTex, vUV + uTexel * vec2(-1., -1.)).rgb; c += texture(uTex, vUV + uTexel * vec2(1., -1.)).rgb;
  c += texture(uTex, vUV + uTexel * vec2(-1., 1.)).rgb;  c += texture(uTex, vUV + uTexel * vec2(1., 1.)).rgb;
  c += texture(uTex, vUV).rgb * 4.0;
  o = vec4(c / 16.0 * uK + texture(uAdd, vUV).rgb, 1.0);
}`;
export const finalFS = HEAD + `
in vec2 vUV; out vec4 o;
uniform sampler2D uTex, uBloom; uniform vec2 uRes; uniform float uExposure, uBloomK, uFrame, uFade, uLetterbox, uGrain, uVignette, uWhite;
uniform vec3 uLift, uGain; uniform float uSat, uContrast;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x){ const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
void main(){
  vec2 uv = vUV; vec2 c = uv - 0.5;
  // légère aberration chromatique vers les bords
  float r2 = dot(c, c);
  vec2 ca = c * r2 * 0.0045;
  vec3 col = vec3(texture(uTex, uv + ca).r, texture(uTex, uv).g, texture(uTex, uv - ca).b);
  vec3 bl = vec3(texture(uBloom, uv + ca).r, texture(uBloom, uv).g, texture(uBloom, uv - ca).b);
  col += bl * uBloomK;
  col *= uExposure;
  col *= 1.0 - uVignette * smoothstep(0.18, 0.85, r2 * 1.25);
  col = aces(col * 0.9);
  // étalonnage : lift / gain, contraste, saturation
  col = col * uGain + uLift * (1.0 - col);
  col = mix(vec3(0.5), col, uContrast);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  col = mix(col, vec3(1.0), uWhite);
  col = max(col, 0.0);
  col = pow(col, vec3(1.0 / 2.2));
  // grain argentique
  float g = hash12(gl_FragCoord.xy + vec2(uFrame * 37.0, uFrame * 91.0)) + hash12(gl_FragCoord.xy * 1.7 + vec2(uFrame * 13.0, 7.0)) - 1.0;
  col += g * uGrain * (0.6 + 0.8 * (1.0 - l));
  col *= uFade;
  // bandes du format large
  float bar = (1.0 - uLetterbox) * 0.5;
  if (uv.y < bar || uv.y > 1.0 - bar) col = vec3(0.0);
  o = vec4(col, 1.0);
}`;
