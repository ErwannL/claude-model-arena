// Shared GLSL: twilight sky gradient (used by the sky dome, the fog and the reflections).
export const SKY_UNIFORMS_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform vec3 uFlashDir;
uniform float uFlash;
uniform vec3 uFlashColor;
`;

export const SKY_FN_GLSL = /* glsl */`
vec3 skyTwilight(vec3 d) {
  float e = d.y;
  float h = max(e, 0.0);
  vec2 dxz = d.xz / max(length(d.xz), 1e-4);
  vec2 sxz = normalize(uSunDir.xz);
  float ca = dot(dxz, sxz);
  float sunSide = 0.5 + 0.5 * ca;
  vec3 zen = vec3(0.0030, 0.0058, 0.0200);
  vec3 mid = vec3(0.0085, 0.0200, 0.0560);
  vec3 hor = vec3(0.0240, 0.0400, 0.0780);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.25, h));
  c = mix(c, zen, smoothstep(0.20, 0.90, h));
  float s2 = sunSide * sunSide;
  float g1 = exp(-h / 0.040) * pow(sunSide, 7.0);
  float g2 = exp(-h / 0.120) * pow(sunSide, 4.0);
  float g3 = exp(-h / 0.360) * s2;
  c += vec3(1.00, 0.26, 0.045) * g1 * 0.85;
  c += vec3(0.60, 0.33, 0.10) * g2 * 0.20;
  c += vec3(0.045, 0.095, 0.115) * g3 * 0.28;
  // faint airglow band
  c += vec3(0.004, 0.009, 0.004) * exp(-pow((h - 0.16) / 0.07, 2.0));
  // anti-twilight side: a little purple
  c += vec3(0.020, 0.012, 0.030) * exp(-h / 0.10) * pow(1.0 - sunSide, 2.0);
  // below the horizon: dark ground haze
  float below = smoothstep(0.0, -0.015, e);
  vec3 haze = mix(hor * 0.55, vec3(0.55, 0.16, 0.04) * 0.35, pow(sunSide, 6.0));
  c = mix(c, haze, below);
  return c;
}
vec3 skyFlash(vec3 d) {
  float k = max(dot(d, uFlashDir), 0.0);
  return uFlashColor * uFlash * (0.08 + 0.30 * pow(k, 3.0) + 0.9 * pow(k, 24.0) + 3.0 * pow(k, 300.0) + 10.0 * pow(k, 3000.0));
}
`;

// Fog chunk to inject in every world material. Needs vFogWP (world position).
export const FOG_HEAD_GLSL = /* glsl */`
varying vec3 vFogWP;
uniform float uFogDensity;
uniform float uFogFalloff;
uniform float uFogBase;
uniform vec3 uFogTint;
${SKY_UNIFORMS_GLSL}
${SKY_FN_GLSL}
`;
export const FOG_APPLY_GLSL = /* glsl */`
{
  vec3 rd = vFogWP - cameraPosition;
  float dist = length(rd);
  rd /= max(dist, 1e-4);
  float b = uFogFalloff;
  float ry = (cameraPosition.y - uFogBase);
  float kk = rd.y * b * dist;
  float integ = abs(kk) > 1e-4 ? (1.0 - exp(-kk)) / kk : 1.0;
  float fa = uFogDensity * exp(-ry * b) * dist * integ;
  fa = 1.0 - exp(-max(fa, 0.0));
  vec3 fd = normalize(vec3(rd.x, max(rd.y, 0.0) * 0.5 + 0.01, rd.z));
  vec3 fc = skyTwilight(fd) * uFogTint + skyFlash(rd) * 0.35;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, fa);
}
`;
