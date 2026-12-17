// Night sky: twilight gradient, Milky Way (baked once into a cube map), procedural stars,
// the evening star, and the light of the meteor. Rendered in its own scene, camera at origin.
import * as THREE from 'three';
import { SKY_UNIFORMS_GLSL, SKY_FN_GLSL } from './skyglsl.js';
import { SKY_UNIFORMS } from './fog.js';

const NOISE_GLSL = /* glsl */`
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash13(i), b = hash13(i + vec3(1,0,0)), c = hash13(i + vec3(0,1,0)), d = hash13(i + vec3(1,1,0));
  float e = hash13(i + vec3(0,0,1)), g = hash13(i + vec3(1,0,1)), h = hash13(i + vec3(0,1,1)), k = hash13(i + vec3(1,1,1));
  return mix(mix(mix(a,b,f.x), mix(c,d,f.x), f.y), mix(mix(e,g,f.x), mix(h,k,f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`;

// Galactic frame: centre direction and an in-plane direction climbing toward the zenith.
const GC = new THREE.Vector3(-0.36, 0.56, -0.78).normalize();
const GUP = new THREE.Vector3(0.05, 1.0, 0.18).normalize();
const GN = new THREE.Vector3().crossVectors(GC, GUP).normalize();
const GE2 = new THREE.Vector3().crossVectors(GN, GC).normalize();

const galaxyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { uGalN: { value: GN }, uGalE1: { value: GC }, uGalE2: { value: GE2 } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    varying vec3 vDir; uniform vec3 uGalN, uGalE1, uGalE2;
    ${NOISE_GLSL}
    void main() {
      vec3 d = normalize(vDir);
      float b = asin(clamp(dot(d, uGalN), -1.0, 1.0));
      float l = atan(dot(d, uGalE2), dot(d, uGalE1));
      float band = exp(-b*b / (2.0*0.10*0.10)) + 0.35 * exp(-b*b / (2.0*0.26*0.26));
      float lon = 0.40 + 0.60 * exp(-l*l / (2.0*1.1*1.1));
      float core = exp(-l*l / (2.0*0.30*0.30) - b*b / (2.0*0.12*0.12));
      float cl = fbm(d * 6.0);
      float cl2 = fbm(d * 19.0 + 3.1);
      float clouds = clamp(0.25 + 1.3 * cl * cl2 * 1.6, 0.0, 2.0);
      float dn = fbm(d * 13.0 + 7.7);
      float lane = exp(-pow((b + 0.012 * sin(l * 4.0) - 0.004) / 0.022, 2.0));
      float dust = smoothstep(0.46, 0.72, dn) * exp(-b*b / (2.0*0.05*0.05)) * 0.7
                 + lane * smoothstep(0.38, 0.66, fbm(d * 8.0 + 1.3)) * 0.8
                 + smoothstep(0.55, 0.80, fbm(d * 30.0 + 5.0)) * exp(-b*b/(2.0*0.07*0.07)) * 0.5;
      float I = band * lon * clouds + core * 2.2 * (0.55 + 0.7 * cl);
      I *= 1.0 - 0.8 * clamp(dust, 0.0, 1.0);
      vec3 col = mix(vec3(0.60, 0.68, 1.0), vec3(1.0, 0.78, 0.52), clamp(core * 1.4 + 0.15 * lon, 0.0, 1.0));
      float hii = smoothstep(0.74, 0.86, fbm(d * 34.0 + 9.0)) * band;
      col += vec3(1.0, 0.25, 0.38) * hii * 0.7;
      // star density mask in alpha
      gl_FragColor = vec4(col * I * 0.026, clamp(band * lon * (0.6 + 0.6*cl) + core, 0.0, 1.5));
    }`,
});

export function createSky(renderer) {
  // --- bake the Milky Way into a cube map --------------------------------
  const galRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const bakeScene = new THREE.Scene();
  bakeScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), galaxyMaterial));
  const cubeCam = new THREE.CubeCamera(0.1, 100, galRT);
  cubeCam.update(renderer, bakeScene);

  const uniforms = {
    ...SKY_UNIFORMS,
    uGalaxy: { value: galRT.texture },
    uPixelAngle: { value: 0.0006 },
    uTime: { value: 0 },
    uStars: { value: 1 },
    uGalaxyGain: { value: 1 },
    uVenusDir: { value: new THREE.Vector3(-0.22, 0.13, -1).normalize() },
  };
  const skyMaterial = new THREE.ShaderMaterial({
    // drawn after the opaque world at the far plane: only uncovered pixels are shaded
    side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth,
    uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform samplerCube uGalaxy; uniform float uPixelAngle, uTime, uStars, uGalaxyGain; uniform vec3 uVenusDir;
      ${SKY_UNIFORMS_GLSL}
      ${SKY_FN_GLSL}
      vec4 hash42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
      vec3 faceDir(float f, vec2 uv) {
        if (f < 0.5) return vec3(1.0, uv.y, uv.x);
        if (f < 1.5) return vec3(-1.0, uv.y, uv.x);
        if (f < 2.5) return vec3(uv.x, 1.0, uv.y);
        if (f < 3.5) return vec3(uv.x, -1.0, uv.y);
        if (f < 4.5) return vec3(uv.x, uv.y, 1.0);
        return vec3(uv.x, uv.y, -1.0);
      }
      vec3 starTint(float t) {
        return t < 0.5 ? mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.98, 0.95), t * 2.0) : mix(vec3(1.0, 0.98, 0.95), vec3(1.0, 0.72, 0.45), (t - 0.5) * 2.0);
      }
      vec3 starLayer(vec3 d, float cells, float seed, float dens, float bright, float sizeK) {
        vec3 a = abs(d); float face; vec2 uv;
        if (a.x >= a.y && a.x >= a.z) { face = d.x > 0.0 ? 0.0 : 1.0; uv = d.zy / a.x; }
        else if (a.y >= a.z) { face = d.y > 0.0 ? 2.0 : 3.0; uv = d.xz / a.y; }
        else { face = d.z > 0.0 ? 4.0 : 5.0; uv = d.xy / a.z; }
        vec2 g = (uv * 0.5 + 0.5) * cells; vec2 gi = floor(g);
        vec2 go = step(0.5, fract(g)) * 2.0 - 1.0;   // toward the nearest neighbours
        vec3 acc = vec3(0.0);
        float sig = uPixelAngle * sizeK;
        for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
          vec2 c = gi + vec2(float(i), float(j)) * go;
          vec4 h = hash42(c + vec2(face * 173.1 + seed, seed * 3.7));
          if (h.w > dens) continue;
          vec2 suv = (c + 0.1 + 0.8 * h.xy) / cells * 2.0 - 1.0;
          vec3 sd = normalize(faceDir(face, suv));
          vec3 cr = cross(d, sd);
          float ang2 = dot(cr, cr);
          float m = h.z;
          float flux = bright * exp(-7.5 * m);
          float tw = 1.0 + 0.22 * sin(uTime * (7.0 + 13.0 * h.x) + h.y * 40.0) * (1.0 - m);
          acc += starTint(fract(h.z * 7.13 + h.x * 3.1)) * flux * tw * exp(-ang2 / (2.0 * sig * sig));
        }
        return acc;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = skyTwilight(d);
        float e = d.y;
        float ext = smoothstep(-0.005, 0.22, e);
        vec4 gal = textureCube(uGalaxy, d);
        float twilightLum = dot(skyTwilight(d), vec3(0.3, 0.6, 0.1));
        float contrast = 1.0 / (1.0 + twilightLum * 60.0);
        col += gal.rgb * uGalaxyGain * ext * contrast * (1.0 - smoothstep(0.0, 1.0, uFlash) * 0.8);
        if (uStars > 0.5 && e > -0.02) {
          vec3 s = starLayer(d, 46.0, 1.0, 0.55, 0.85, 0.9)
                 + starLayer(d, 120.0, 2.0, 0.65, 0.22, 0.8)
                 + starLayer(d, 270.0, 3.0, 0.10 + 0.55 * clamp(gal.a, 0.0, 1.0), 0.085, 0.75);
          col += s * ext * ext * contrast * (1.0 - clamp(uFlash, 0.0, 1.0) * 0.9);
          // evening star
          vec3 vc = cross(d, uVenusDir); float va = dot(vc, vc);
          col += vec3(1.0, 0.97, 0.9) * 2.6 * exp(-va / (2.0 * pow(uPixelAngle * 1.0, 2.0))) * step(0.0, dot(d, uVenusDir));
        }
        col += skyFlash(d);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const skyScene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 96, 48), skyMaterial);
  dome.frustumCulled = false;
  skyScene.add(dome);
  const skyCamera = new THREE.PerspectiveCamera(40, 16 / 9, 1, 2000);

  // --- environment map for reflections (no stars) -------------------------
  const envScene = new THREE.Scene();
  const envMat = skyMaterial.clone();
  envMat.uniforms = { ...uniforms, uStars: { value: 0 }, uFlash: { value: 0 }, uGalaxyGain: { value: 1 } };
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 64, 32), envMat));
  // a darker ground hemisphere so reflections read the horizon line
  const groundEnv = new THREE.Mesh(new THREE.SphereGeometry(400, 64, 32, 0, Math.PI * 2, Math.PI / 2 + 0.01, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.011, 0.012), side: THREE.BackSide }));
  envScene.add(groundEnv);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(envScene, 0, 0.1, 1000);
  pmrem.dispose();

  return { skyScene, skyCamera, uniforms, skyMaterial, envMap: envRT.texture, galaxyNormal: GN, galaxyCenter: GC };
}
