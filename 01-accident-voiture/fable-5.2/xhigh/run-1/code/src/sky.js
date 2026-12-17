// Ciel, brume, lac et lumière. Une seule fonction GLSL (hazeColor / skyColor) est partagée
// par le dôme du ciel, la brume de tous les matériaux et le reflet du lac : c'est ce qui
// soude les lointains à l'horizon.
import * as THREE from 'three';

// Uniformes globaux, partagés par tous les matériaux « patchés ».
export const G = {
  uSunDir: { value: new THREE.Vector3(-0.9954, 0.096, 0.0).normalize() },
  uDusk: { value: 0 },            // 0 = heure dorée, 1 = crépuscule
  uFogDensity: { value: 0.00023 },
  uTime: { value: 0 },
  uWorldTime: { value: 0 },
};

export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform float uDusk;
uniform float uFogDensity;
const float FOG_K = 1.0 / 190.0;

vec3 sunTint() { return mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.30, 0.10), uDusk); }

// couleur de la brume / de l'horizon dans la direction dir
vec3 hazeColor(vec3 dir) {
  vec2 a = normalize(dir.xz + vec2(1e-5)), s = normalize(uSunDir.xz);
  float az = dot(a, s) * 0.5 + 0.5;                       // 1 vers le soleil, 0 à l'opposé
  vec3 warm = mix(vec3(1.25, 0.66, 0.30), vec3(1.05, 0.36, 0.16), uDusk);
  vec3 side = mix(vec3(0.78, 0.60, 0.56), vec3(0.46, 0.34, 0.50), uDusk);
  vec3 cool = mix(vec3(0.50, 0.50, 0.68), vec3(0.24, 0.26, 0.46), uDusk);
  vec3 c = mix(cool, side, smoothstep(0.0, 0.6, az));
  c = mix(c, warm, pow(az, 5.0));
  float d = max(dot(normalize(dir), uSunDir), 0.0);
  c += sunTint() * (pow(d, 10.0) * 0.55 + pow(d, 90.0) * 0.9) * mix(1.0, 0.55, uDusk);
  return c;
}

vec3 skyColor(vec3 dir, float disc) {
  dir = normalize(dir);
  float h = max(dir.y, 0.0);
  vec3 hz = hazeColor(dir);
  vec3 mid = mix(vec3(0.62, 0.60, 0.74), vec3(0.42, 0.34, 0.56), uDusk);
  vec3 zen = mix(vec3(0.13, 0.24, 0.50), vec3(0.05, 0.08, 0.24), uDusk);
  vec3 c = mix(hz, mid, smoothstep(0.0, 0.16, h));
  c = mix(c, zen, smoothstep(0.07, 0.75, h));
  float d = max(dot(dir, uSunDir), 0.0);
  c += sunTint() * (pow(d, 300.0) * 0.9 + pow(d, 5000.0) * 2.2);
  // disque solaire (stylisé : un peu plus gros que nature)
  c += disc * mix(vec3(1.0, 0.82, 0.52), vec3(1.0, 0.46, 0.18), uDusk) * smoothstep(0.99984, 0.99989, d) * mix(30.0, 16.0, uDusk);
  return c;
}

// quantité de brume le long d'un rayon (brume exponentielle en altitude, formule analytique)
float fogAmount(vec3 rel, float camY) {
  float t = length(rel);
  float a = FOG_K * rel.y;
  float integ = abs(a) < 1e-3 ? 1.0 : (1.0 - exp(-a)) / a;
  return 1.0 - exp(-uFogDensity * t * exp(-FOG_K * camY) * integ);
}
`;

// --- La brume de three.js est remplacée globalement par la nôtre.
THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRel;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRel;
  ${SKY_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(vFogRel), fogAmount(vFogRel, cameraPosition.y));
#endif`;

// Tout matériau à brume doit passer ici pour recevoir les uniformes globaux.
export function patch(mat, extra, key) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, G);
    if (extra) extra(shader);
  };
  mat.customProgramCacheKey = () => key || 'std';
  return mat;
}

// ---------------------------------------------------------------- dôme du ciel
export function buildSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, uEnv: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      varying vec3 vDir;
      uniform float uEnv;      // 1 : rendu de la carte d'environnement (sans disque, avec un sol)
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyColor(d, 1.0 - uEnv);
        if (d.y < 0.0) c = mix(c, mix(hazeColor(d) * 0.8, vec3(0.20, 0.15, 0.09) * (0.6 + hazeColor(d)), uEnv), smoothstep(0.0, -0.06, d.y));
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = -100;
  return m;
}

// ---------------------------------------------------------------- lac
// Un plan dessiné avant tout le reste, sans test de profondeur : le terrain, coupé sous
// l'altitude 0, vient s'y découper. Le rivage est donc exact, sans scintillement.
export function buildLake() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      uniform float uTime;
      varying vec3 vW;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 rel = vW - cameraPosition;
        float dist = length(rel);
        vec3 V = -rel / dist;
        // vaguelettes : deux nappes de bruit qui glissent, atténuées avec la distance
        vec2 p = vW.xz;
        float att = 1.0 / (1.0 + dist * 0.0009);
        vec2 q1 = p * 0.045 + vec2(uTime * 0.05, uTime * 0.02), q2 = p * 0.19 - vec2(uTime * 0.07, -uTime * 0.05);
        float e = 0.35;
        vec2 g = vec2(vnoise(q1 + vec2(e, 0.0)) - vnoise(q1 - vec2(e, 0.0)), vnoise(q1 + vec2(0.0, e)) - vnoise(q1 - vec2(0.0, e))) * 0.9
               + vec2(vnoise(q2 + vec2(e, 0.0)) - vnoise(q2 - vec2(e, 0.0)), vnoise(q2 + vec2(0.0, e)) - vnoise(q2 - vec2(0.0, e))) * 0.5;
        vec3 n = normalize(vec3(-g.x * 0.16 * att, 1.0, -g.y * 0.16 * att));
        vec3 R = reflect(-V, n); R.y = abs(R.y) + 0.003;
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 deep = mix(vec3(0.030, 0.085, 0.11), vec3(0.015, 0.03, 0.06), uDusk);
        vec3 col = mix(deep, skyColor(R, 0.0), fres);
        // sillage du soleil : large reflet + paillettes
        float sd = max(dot(normalize(R), uSunDir), 0.0);
        float spark = step(0.55, vnoise(p * 0.35 + uTime * 0.6)) * step(0.5, vnoise(p * 0.11 - uTime * 0.21));
        col += sunTint() * (pow(sd, 220.0) * 3.2 + pow(sd, 1400.0) * 26.0 * (0.35 + spark));
        col = mix(col, hazeColor(rel), fogAmount(rel, cameraPosition.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
    depthTest: false, depthWrite: false, fog: false,
  });
  const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.scale.set(26000, 1, 26000); m.position.set(-5000, 0, 0);
  m.frustumCulled = false; m.renderOrder = -90;
  return m;
}

// ---------------------------------------------------------------- lumière
export function buildLights() {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  const group = new THREE.Group();
  group.add(sun, sun.target, hemi);
  const _c = new THREE.Vector3();
  // Recentre la carte d'ombres sur le sujet du plan.
  function update(focus, radius, dusk) {
    const d = G.uSunDir.value;
    sun.color.setRGB(lerpN(1.0, 1.0, dusk), lerpN(0.58, 0.34, dusk), lerpN(0.30, 0.14, dusk));
    sun.intensity = lerpN(7.6, 3.4, dusk);
    hemi.color.setRGB(lerpN(0.50, 0.28, dusk), lerpN(0.52, 0.30, dusk), lerpN(0.74, 0.58, dusk));
    hemi.groundColor.setRGB(lerpN(0.52, 0.30, dusk), lerpN(0.36, 0.20, dusk), lerpN(0.26, 0.22, dusk));
    hemi.intensity = lerpN(1.55, 1.25, dusk);
    // on aligne le centre sur la grille de texels pour éviter que l'ombre « nage »
    const texel = (2 * radius) / sun.shadow.mapSize.x;
    _c.copy(focus);
    _c.x = Math.round(_c.x / texel) * texel; _c.y = Math.round(_c.y / texel) * texel; _c.z = Math.round(_c.z / texel) * texel;
    sun.target.position.copy(_c);
    sun.position.copy(_c).addScaledVector(d, 900);
    const c = sun.shadow.camera;
    c.left = -radius; c.right = radius; c.top = radius; c.bottom = -radius; c.near = 10; c.far = 1900;
    c.updateProjectionMatrix();
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  }
  return { group, sun, hemi, update };
}
const lerpN = (a, b, t) => a + (b - a) * t;
