// DERNIÈRE LUMIÈRE — tout est généré ici : relief, route, voiture, ciel, poussière. Aucun asset externe.
import * as THREE from 'three';

export const FPS = 30, DUR = 30, W = 1920, H = 1080, RH = 816;
const TI = 15.5; // instant de l'impact
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (u, p = 2) => 1 - Math.pow(1 - clamp(u), p);
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rnd = mulberry32(20261216);
function hash2(i, j) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j; const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v); }
function fbm(x, y, o = 4) { let s = 0, a = .5; for (let k = 0; k < o; k++) { s += a * vnoise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 3.7; a *= .5; } return s; }
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const groundH = (x, z) => { const m = sstep(12, 90, Math.abs(x)); return ((fbm(x * .004 + 3, z * .004, 4) - .45) * 9 + fbm(x * .03, z * .03, 2) * .8) * m; };

// ---------------------------------------------------------------- trajectoire de la voiture
const V0 = 30, X0 = 1.8, XI = 7.0, ZI = -2.2;
function driftX(t) { const u = clamp((t - 10.2) / 5.3); return X0 + (XI - X0) * Math.pow(u, 2.1); }
export function carState(t) {
  const s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, h: 0, wheel: 0, post: false };
  if (t < TI) {
    s.z = ZI - V0 * (TI - t); s.x = driftX(t);
    const vx = (driftX(t + .02) - driftX(t - .02)) / .04; s.yaw = Math.atan2(vx, V0);
    s.wheel = V0 / .33 * t; return s;
  }
  const tau = t - TI; s.post = true;
  s.z = ZI + 14.5 * easeOut(tau / 6.0, 2.2) + 0.0;
  s.x = XI - 3.6 * easeOut(tau / 4.5, 2);
  s.yaw = 0.08 + 2.15 * easeOut(tau / 3.6, 2);
  s.pitch = 0.22 * Math.sin(2.2 * tau) * Math.exp(-1.1 * tau);
  const R = 3 * Math.PI / 2, u = tau / 5.2;
  s.roll = R * easeOut(u, 2) + (tau > 5.2 ? 0.045 * Math.exp(-2 * (tau - 5.2)) * Math.sin(9 * (tau - 5.2)) : 0);
  const arc = (a, b, A) => (tau > a && tau < b) ? 4 * A * ((tau - a) / (b - a)) * (1 - (tau - a) / (b - a)) : 0;
  s.h = arc(0.0, 1.9, 1.7) + arc(1.9, 2.8, .55) + arc(2.8, 3.4, .16);
  s.wheel = V0 / .33 * TI + 0.6 * tau + 12 * 1.5 * (1 - Math.exp(-tau / 1.5));
  return s;
}
const _box = [];
for (const sx of [-1, 1]) for (const sy of [0, 1.5]) for (const sz of [-1, 1]) _box.push(new THREE.Vector3(sx * .95, sy, sz * 2.35));
function applyCar(group, s) {
  group.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
  group.updateMatrix(); let ymin = 0;
  if (s.post) { const e = new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'); ymin = 1e9; for (const c of _box) ymin = Math.min(ymin, c.clone().applyEuler(e).y); ymin = -ymin; } else ymin = 0;
  group.position.set(s.x, ymin + s.h, s.z);
  group.updateMatrixWorld(true);
}

// ---------------------------------------------------------------- ciel, lumière
const lin = c => { const o = srgb(c[0], c[1], c[2]); return new THREE.Vector3(o.r, o.g, o.b); };
const K = { // [début, fin] — heure dorée -> crépuscule
  zen: [[.16, .32, .62], [.03, .05, .17]], mid: [[.82, .62, .52], [.40, .24, .42]],
  hor: [[1., .70, .40], [.92, .36, .22]], sun: [[1., .60, .28], [1., .32, .14]]
};
function skyAt(t) {
  const p = Math.pow(clamp(t / DUR), 1.15);
  const g = k => lin(K[k][0]).lerp(lin(K[k][1]), p);
  const el = (9 - 11.2 * Math.pow(clamp(t / DUR), 1.1)) * Math.PI / 180;
  return { zen: g('zen'), mid: g('mid'), hor: g('hor'), sun: g('sun'), el };
}
const SUN_AZ = new THREE.Vector2(-0.33, 0.944);
function sunDir(el) { return new THREE.Vector3(Math.cos(el) * SUN_AZ.x, Math.sin(el), Math.cos(el) * SUN_AZ.y).normalize(); }

const SKY_FS = `
varying vec3 vDir; uniform vec3 uSunDir,uZen,uMid,uHor,uSunCol; uniform float uTime,uDusk;
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n2(p);p=p*2.02+7.3;a*=.5;}return s;}
void main(){
  vec3 d=normalize(vDir); float h=max(d.y,0.);
  vec3 col=mix(uHor,uMid,smoothstep(0.0,0.2,h)); col=mix(col,uZen,smoothstep(0.1,0.8,h));
  float sd=max(dot(d,uSunDir),0.);
  col+=uSunCol*(pow(sd,5.)*0.30+pow(sd,40.)*0.8);
  col+=uSunCol*smoothstep(0.99935,0.9998,sd)*30.*step(-0.02,uSunDir.y+0.03);
  vec2 cp=d.xz/(d.y+0.10)*vec2(0.55,1.5)+vec2(uTime*0.0015,0.);
  float c=fb(cp*1.2+3.1);
  float dens=smoothstep(0.50,0.78,c)*smoothstep(0.015,0.12,d.y)*(1.-0.6*smoothstep(0.45,0.95,d.y));
  float lit=pow(sd,2.)*0.9+0.15;
  vec3 ccol=mix(uMid*0.55,uSunCol*1.6,lit)*(0.8+0.4*(1.-uDusk));
  col=mix(col,ccol,dens*0.85);
  float st=step(0.9975,h21(floor(d.xz/(d.y+0.2)*260.)))*smoothstep(0.35,0.9,uDusk)*smoothstep(0.1,0.5,d.y);
  col+=vec3(.8,.85,1.)*st*0.6;
  gl_FragColor=vec4(col,1.);
}`;
const SKY_VS = `varying vec3 vDir; void main(){ vDir=(modelMatrix*vec4(position,0.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

// ---------------------------------------------------------------- textures procédurales
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (repeat) t.repeat.set(...repeat); return t;
}
function noiseFill(ctx, w, h, base, amp, n) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = rnd(); ctx.fillStyle = `rgba(${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${rnd() * amp})`; ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
}

// ---------------------------------------------------------------- état global
let renderer, scene, camera, rt, post, postScene, postCam, sky, sunLight, hemi, skyU;
let car, wheels = [], headSpots = [], beams = [], pole0, pole0Wires, wireTops = [], debris = [], dust, sparks, weed, glassMats = [], tailMat, headMat, phoneLight;
let dustU, sparkU;
const FOGD = 0.00075;

export async function init(parent) {
  renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  parent.appendChild(renderer.domElement);
  rt = new THREE.WebGLRenderTarget(W, RH, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: false });
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  // pass 2 : mip pour bloom (copie non-MSAA)
  rt2 = new THREE.WebGLRenderTarget(W, RH, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, FOGD);
  camera = new THREE.PerspectiveCamera(35, W / RH, 0.2, 7000);

  // ciel
  skyU = { uSunDir: { value: new THREE.Vector3() }, uZen: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3() }, uTime: { value: 0 }, uDusk: { value: 0 } };
  sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 40, 20), new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  // lumières
  sunLight = new THREE.DirectionalLight(0xffffff, 3); sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096); const sc = sunLight.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 700; sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.05;
  scene.add(sunLight, sunLight.target);
  hemi = new THREE.HemisphereLight(0x88a0d0, 0x6a4a30, 0.7); scene.add(hemi);

  // env map depuis le ciel
  try {
    const es = new THREE.Scene(); const em = sky.clone(); es.add(em);
    const s0 = skyAt(8); setSkyU(s0, 8); const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0, 1, 7000).texture; scene.environmentIntensity = 0.5;
  } catch (e) { console.warn('env', e); }

  buildTerrain(); buildRoad(); buildPoles(); buildCar(); buildFX(); buildWeed();

  // post
  post = new THREE.ShaderMaterial({
    uniforms: { tMain: { value: rt2.texture }, uFade: { value: 1 }, uFrame: { value: 0 }, uDusk: { value: 0 }, uShake: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
    varying vec2 vUv; uniform sampler2D tMain; uniform float uFade,uFrame,uDusk;
    vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.);}
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      float bar=0.5*816./1080.; float dy=vUv.y-0.5;
      if(abs(dy)>bar){gl_FragColor=vec4(0,0,0,1);return;}
      vec2 uv=vec2(vUv.x, dy/(2.*bar)+0.5);
      vec3 c=texture2D(tMain,uv).rgb;
      vec3 b=vec3(0.);
      for(int l=3;l<=7;l++){ b+=max(textureLod(tMain,uv,float(l)).rgb-vec3(1.1),0.)*0.12; }
      c+=b;
      c*=1.05;
      c=aces(c);
      float lum=dot(c,vec3(.299,.587,.114));
      c=mix(c,c*vec3(0.92,1.0,1.1),smoothstep(0.5,0.0,lum)*0.5);   // ombres froides
      c=mix(vec3(lum),c,1.08);
      c=pow(c,vec3(1./2.2));
      float vg=smoothstep(1.05,0.35,length((uv-0.5)*vec2(1.25,1.0)));
      c*=mix(0.55,1.,vg);
      c+=(h(uv*vec2(1920.,816.)+uFrame*1.37)-0.5)*0.045;
      c*=uFade;
      gl_FragColor=vec4(c,1.);
    }`, depthTest: false, depthWrite: false
  });
  postScene = new THREE.Scene(); postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post));
}
let rt2;

function setSkyU(s, t) {
  skyU.uSunDir.value.copy(sunDir(s.el)); skyU.uZen.value.copy(s.zen); skyU.uMid.value.copy(s.mid); skyU.uHor.value.copy(s.hor); skyU.uSunCol.value.copy(s.sun);
  skyU.uTime.value = t; skyU.uDusk.value = clamp(t / DUR);
}

const clearZone=(x,z)=>(Math.abs(x-12)<9&&z>-300&&z<-190)||(x>-16&&x<-4&&z>-70&&z<30)||(x>5&&x<24&&z>-12&&z<48)||(x>-12&&x<-4&&z>-170&&z<-120)||(x>6&&x<30&&z>-40&&z<80&&false);
// ---------------------------------------------------------------- terrain
function buildTerrain() {
  const geo = new THREE.PlaneGeometry(3600, 3600, 420, 420); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const sa = srgb(.80, .58, .38), sb = srgb(.66, .40, .27), sc = srgb(.55, .47, .34), sd = srgb(.42, .40, .22), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i) - 150; pos.setZ(i, z);
    const y = groundH(x, z); pos.setY(i, y - 0.03);
    tmp.copy(sa).lerp(sb, fbm(x * .006, z * .006, 3)).lerp(sc, sstep(.5, .75, fbm(x * .02 + 9, z * .02, 3)) * .6).lerp(sd, sstep(.62, .8, fbm(x * .05 + 2, z * .05 + 6, 3)) * .55);
    const sh = .85 + .3 * fbm(x * .3, z * .3, 2); col[i * 3] = tmp.r * sh; col[i * 3 + 1] = tmp.g * sh; col[i * 3 + 2] = tmp.b * sh;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const tex = canvasTex(512, 512, (c, w, h) => noiseFill(c, w, h, '#b0b0b0', .35, 26000), [900, 900]);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 1, metalness: 0 }));
  m.receiveShadow = true; scene.add(m);

  // mesas
  const mc = [[.50, .27, .19], [.70, .42, .29], [.80, .58, .42], [.58, .32, .23], [.74, .50, .34]];
  const spots = [[-700, 1100, 150, 90], [-300, 1500, 220, 140], [420, 1250, 180, 110], [900, 1000, 200, 120], [1300, 700, 170, 100], [-1200, 800, 190, 130], [-1000, 300, 150, 80], [1250, -200, 160, 90], [-900, -500, 140, 70], [200, 2000, 300, 170], [-1500, 1500, 260, 150], [1600, 1400, 250, 160], [0, -1100, 210, 100], [700, -900, 140, 80]];
  spots.forEach(([x, z, r, hh], k) => {
    const g = new THREE.CylinderGeometry(r * .75, r, hh, 36, 14, false); const p = g.attributes.position, cc = new Float32Array(p.count * 3), t2 = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      let px = p.getX(i), py = p.getY(i), pz = p.getZ(i); const f = (py + hh / 2) / hh, a = Math.atan2(pz, px);
      const rad = Math.hypot(px, pz); const nn = 1 + .28 * (fbm(Math.cos(a) * 2 + k * 7, Math.sin(a) * 2 + py * .02, 3) - .5) * 2;
      const talus = 1 + .55 * Math.pow(1 - f, 3.5); const k2 = nn * talus;
      p.setX(i, px * k2); p.setZ(i, pz * k2);
      const band = Math.floor(f * 11 + fbm(a * 3 + k, f * 4, 2) * 2) % mc.length; const bc = mc[band]; const sh = .85 + .3 * vnoise(f * 30, a * 4 + k);
      t2.setRGB(bc[0], bc[1], bc[2], THREE.SRGBColorSpace); cc[i * 3] = t2.r * sh; cc[i * 3 + 1] = t2.g * sh; cc[i * 3 + 2] = t2.b * sh;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3)); g.computeVertexNormals();
    const me = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); me.position.set(x, hh / 2 - 10, z); scene.add(me);
  });

  // rochers, cactus, arbustes
  const rg = new THREE.IcosahedronGeometry(1, 1); { const p = rg.attributes.position; for (let i = 0; i < p.count; i++) { const k = .75 + .5 * hash2(Math.round(p.getX(i) * 50), Math.round(p.getY(i) * 50 + p.getZ(i) * 13)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .7, p.getZ(i) * k); } rg.computeVertexNormals(); }
  const rocks = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: srgb(.52, .36, .27), roughness: 1, flatShading: true }), 420);
  const sg = new THREE.IcosahedronGeometry(1, 1);
  const shrubs = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: srgb(.34, .36, .2), roughness: 1 }), 1500);
  const dm = new THREE.Object3D();
  for (let i = 0; i < 420; i++) {
    const side = rnd() < .5 ? -1 : 1, x = side * (9 + Math.pow(rnd(), 2) * 500), z = -500 + rnd() * 1300; let s = .2 + Math.pow(rnd(), 3) * 3; if (clearZone(x, z)) s = .01;
    dm.position.set(x, groundH(x, z) + s * .15, z); dm.rotation.set(rnd() * 3, rnd() * 6, 0); dm.scale.set(s * (1 + rnd()), s, s * (1 + rnd())); dm.updateMatrix(); rocks.setMatrixAt(i, dm.matrix);
  }
  for (let i = 0; i < 1500; i++) {
    const side = rnd() < .5 ? -1 : 1, x = side * (4.5 + Math.pow(rnd(), 1.6) * 600), z = -500 + rnd() * 1400; let s = .3 + rnd() * 1.1; if (clearZone(x, z)) s = .01;
    dm.position.set(x, groundH(x, z) + s * .25, z); dm.rotation.set(0, rnd() * 6, 0); dm.scale.set(s * 1.4, s * .6, s * 1.4); dm.updateMatrix(); shrubs.setMatrixAt(i, dm.matrix);
  }
  rocks.castShadow = shrubs.castShadow = true; rocks.receiveShadow = shrubs.receiveShadow = true; scene.add(rocks, shrubs);
  // cactus saguaro
  const cm = new THREE.MeshStandardMaterial({ color: srgb(.22, .36, .20), roughness: .9 }), cg = new THREE.Group();
  for (let i = 0; i < 60; i++) {
    const side = rnd() < .5 ? -1 : 1, x = side * (14 + Math.pow(rnd(), 1.5) * 260), z = -480 + rnd() * 900, s = .7 + rnd() * .8; const c = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.22, .28, 4.2, 10), cm); trunk.position.y = 2.1; const top = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 6), cm); top.position.y = 4.2; c.add(trunk, top);
    for (const sd of [-1, 1]) if (rnd() < .75) { const h = 1 + rnd() * 1.2, y0 = 1.2 + rnd() * 1.4; const a = new THREE.Mesh(new THREE.CylinderGeometry(.14, .16, .9, 8), cm); a.rotation.z = Math.PI / 2; a.position.set(sd * .55, y0, 0); const b = new THREE.Mesh(new THREE.CylinderGeometry(.13, .14, h, 8), cm); b.position.set(sd * .95, y0 + h / 2, 0); c.add(a, b); }
    c.position.set(x, groundH(x, z), z); c.scale.setScalar(s); c.rotation.y = rnd() * 6; c.traverse(o => { o.castShadow = true; }); cg.add(c);
  }
  scene.add(cg);
}

// ---------------------------------------------------------------- route
function buildRoad() {
  const roadTex = canvasTex(512, 2048, (c, w, h) => {
    noiseFill(c, w, h, '#3a3836', .5, 60000);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(20,20,20,${.15 + rnd() * .2})`; c.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 120, 6 + rnd() * 30); }
    c.strokeStyle = 'rgba(10,10,10,.6)'; c.lineWidth = 1.2; for (let i = 0; i < 26; i++) { let x = rnd() * w, y = rnd() * h; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 10; k++) { x += (rnd() - .5) * 26; y += 10 + rnd() * 24; c.lineTo(x, y); } c.stroke(); }
    // usure des roues
    for (const cx of [.22, .78]) { const g = c.createLinearGradient((cx - .09) * w, 0, (cx + .09) * w, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.5, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect((cx - .09) * w, 0, .18 * w, h); }
    // lignes : ligne médiane pointillée jaune pâle + rives blanches usées
    c.fillStyle = 'rgba(214,190,110,.85)'; c.fillRect(w / 2 - 4, 0, 8, 192);
    c.fillStyle = 'rgba(205,200,190,.75)'; c.fillRect(.045 * w, 0, 8, h); c.fillRect(.955 * w - 8, 0, 8, h);
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(58,56,54,${.4 + rnd() * .5})`; c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3); }
  });
  const L = 2600, geo = new THREE.PlaneGeometry(7.6, L, 1, 1); geo.rotateX(-Math.PI / 2); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * L / 32);
  const road = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: roadTex, roughness: .85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); road.position.set(0, .02, 600); road.receiveShadow = true; scene.add(road);
  const gt = canvasTex(512, 512, (c, w, h) => { noiseFill(c, w, h, '#8a7a66', .5, 40000); for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(${90 + rnd() * 70},${80 + rnd() * 60},${70 + rnd() * 50},.9)`; c.beginPath(); c.arc(rnd() * w, rnd() * h, .8 + rnd() * 2, 0, 7); c.fill(); } }, [1, 1]);
  for (const sx of [-1, 1]) {
    const g = new THREE.PlaneGeometry(3.6, L, 1, 1); g.rotateX(-Math.PI / 2); const u2 = g.attributes.uv; for (let i = 0; i < u2.count; i++) { u2.setX(i, u2.getX(i) * 3.6 / 6); u2.setY(i, u2.getY(i) * L / 6); }
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: gt, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.position.set(sx * 5.4, .01, 600); m.receiveShadow = true; scene.add(m);
  }
}

// ---------------------------------------------------------------- poteaux
const POLE_X = 8, SPAN = 50;
function buildPoles() {
  const wood = new THREE.MeshStandardMaterial({ color: srgb(.30, .21, .15), roughness: 1 }), ins = new THREE.MeshStandardMaterial({ color: srgb(.25, .45, .4), roughness: .3 });
  const mk = (broken) => {
    const g = new THREE.Group(), len = broken ? 8.2 : 9, base = broken ? 0 : 0;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.13, .19, len, 8), wood); p.position.y = len / 2; p.castShadow = p.receiveShadow = true; g.add(p);
    const ay = len - .6; const arm = new THREE.Mesh(new THREE.BoxGeometry(2.3, .13, .13), wood); arm.position.y = ay; arm.castShadow = true; g.add(arm);
    for (const xo of [-.9, 0, .9]) { const i = new THREE.Mesh(new THREE.CylinderGeometry(.04, .06, .2, 6), ins); i.position.set(xo, ay + .17, 0); g.add(i); }
    const br = new THREE.Mesh(new THREE.BoxGeometry(.06, .5, .06), wood); br.position.set(.55, ay - .3, 0); br.rotation.z = .6; g.add(br);
    return g;
  };
  const att = broken => (broken ? 8.2 : 9) - .6 + .2;
  const idx = []; for (let z = -550; z <= 1100; z += SPAN) idx.push(z);
  const statics = [];
  const addWire = (arr, a, b, sag) => { const n = 12; for (let i = 0; i < n; i++) { const s0 = i / n, s1 = (i + 1) / n; const f = s => new THREE.Vector3(lerp(a.x, b.x, s), lerp(a.y, b.y, s) - sag * 4 * s * (1 - s), lerp(a.z, b.z, s)); const p0 = f(s0), p1 = f(s1); arr.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z); } };
  for (const z of idx) {
    if (z === 0) { // poteau qui cassera
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(.19, .22, .8, 8), wood); stump.position.set(POLE_X, .4, 0); stump.castShadow = true; scene.add(stump);
      pole0 = mk(true); pole0.position.set(POLE_X, .8, 0); scene.add(pole0);
    } else { const g = mk(false); g.position.set(POLE_X, 0, z); scene.add(g); }
  }
  const wireMat = new THREE.LineBasicMaterial({ color: srgb(.1, .09, .09) });
  const arr = [];
  for (let i = 0; i < idx.length - 1; i++) {
    const z0 = idx[i], z1 = idx[i + 1]; if (z0 === 0 || z1 === 0) continue;
    for (const xo of [-.9, 0, .9]) addWire(arr, new THREE.Vector3(POLE_X + xo, att(false), z0), new THREE.Vector3(POLE_X + xo, att(false), z1), .7);
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); scene.add(new THREE.LineSegments(wg, wireMat));
  // fils dynamiques de part et d'autre du poteau 0
  pole0Wires = new THREE.LineSegments(new THREE.BufferGeometry(), wireMat); pole0Wires.frustumCulled = false;
  pole0Wires.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3 * 12 * 2 * 3), 3)); scene.add(pole0Wires);
  pole0._att = att(true); pole0._addWire = addWire;
}
const _tw = new THREE.Vector3();
function updatePole(t) {
  const tau = t - TI; let th = 0;
  if (tau > 0.04) { const u = clamp((tau - .04) / 2.8); th = (Math.PI / 2 - .03) * u * u * (u < 1 ? 1 : 1); }
  pole0.rotation.z = th; pole0.position.y = lerp(.8, .22, sstep(.9, 1.55, th)); pole0.position.x = POLE_X + (tau > 0 ? .25 * sstep(0, 1, th) : 0);
  const arr = []; pole0.updateMatrixWorld(true);
  const sagF = 1 - .5 * (th / 1.55);
  for (const xo of [-.9, 0, .9]) {
    _tw.set(xo, pole0._att - .8 + .2 - 0.0, 0); const top = pole0.localToWorld(_tw.clone());
    pole0._addWire(arr, new THREE.Vector3(POLE_X + xo, 8.6, -SPAN), top, .7 * sagF);
    pole0._addWire(arr, top, new THREE.Vector3(POLE_X + xo, 8.6, SPAN), .7 * sagF);
  }
  const p = pole0Wires.geometry.attributes.position; p.array.set(arr); p.needsUpdate = true;
}

// ---------------------------------------------------------------- voiture
function buildCar() {
  car = new THREE.Group(); scene.add(car);
  const paint = new THREE.MeshStandardMaterial({ color: srgb(.74, .16, .08), roughness: .38, metalness: .25 });
  const dark = new THREE.MeshStandardMaterial({ color: srgb(.05, .05, .055), roughness: .8 });
  const chrome = new THREE.MeshStandardMaterial({ color: srgb(.65, .66, .68), roughness: .25, metalness: .9 });
  const add = (m, parent = car) => { m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const pts = [[-2.3, .30], [2.3, .30], [2.32, .62], [2.12, .80], [1.12, .90], [-1.5, .90], [-2.28, .88], [-2.32, .62]];
  const sh = new THREE.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]));
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 1.7, bevelEnabled: true, bevelThickness: .07, bevelSize: .07, bevelSegments: 3, curveSegments: 1 });
  bg.rotateY(-Math.PI / 2); bg.translate(.85, 0, 0); add(new THREE.Mesh(bg, paint));
  // toit + montants
  add(new THREE.Mesh(new THREE.BoxGeometry(1.84, .07, 1.75), paint)).position.set(0, 1.4, -.1);
  const pil = (z0, y0, z1, y1, x, w = .07) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, Math.hypot(z1 - z0, y1 - y0), w), paint); m.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2); m.rotation.x = Math.atan2(z1 - z0, y1 - y0); return add(m); };
  for (const sx of [-.88, .88]) { pil(1.12, .9, .76, 1.4, sx); pil(-1.5, .9, -.95, 1.4, sx); const b = new THREE.Mesh(new THREE.BoxGeometry(.07, .5, .09), paint); b.position.set(sx, 1.15, -.18); add(b); }
  // vitres
  const gm = new THREE.MeshStandardMaterial({ color: srgb(.05, .08, .09), roughness: .05, metalness: .1, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false }); glassMats.push(gm);
  for (const sx of [-.88, .88]) { const s = new THREE.Shape(); [[1.0, .92], [.77, 1.38], [-.93, 1.38], [-1.42, .92]].forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); const g = new THREE.ShapeGeometry(s); g.rotateY(-Math.PI / 2); const m = new THREE.Mesh(g, gm); m.position.x = sx; m.renderOrder = 2; car.add(m); }
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.7, .56), gm); ws.position.set(0, 1.15 + 0.0, .94); ws.rotation.x = -.65; ws.renderOrder = 2; car.add(ws);
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(1.7, .62), gm); rw.position.set(0, 1.14, -1.25); rw.rotation.x = -2.29; rw.renderOrder = 2; car.add(rw);
  // intérieur
  for (const sx of [-.4, .4]) { add(new THREE.Mesh(new THREE.BoxGeometry(.5, .6, .14), dark)).position.set(sx, 1.1, -.45); add(new THREE.Mesh(new THREE.BoxGeometry(.2, .16, .1), dark)).position.set(sx, 1.46 - .1, -.5); }
  add(new THREE.Mesh(new THREE.BoxGeometry(1.7, .14, .35), dark)).position.set(0, 1.0, .72);
  const sw = add(new THREE.Mesh(new THREE.TorusGeometry(.16, .02, 6, 16), dark)); sw.position.set(-.4, 1.12, .5); sw.rotation.x = -1.0;
  const torso = add(new THREE.Mesh(new THREE.BoxGeometry(.38, .5, .22), new THREE.MeshStandardMaterial({ color: srgb(.12, .13, .2), roughness: 1 }))); torso.position.set(-.4, 1.08, -.22);
  const head = add(new THREE.Mesh(new THREE.SphereGeometry(.11, 12, 8), new THREE.MeshStandardMaterial({ color: srgb(.55, .4, .32), roughness: .8 }))); head.position.set(-.4, 1.4, -.12);
  const phone = new THREE.Mesh(new THREE.PlaneGeometry(.14, .08), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 3.0, 4.0), toneMapped: false })); phone.position.set(-.38, 1.0, .1); phone.rotation.x = -1.2; car.add(phone);
  phoneLight = new THREE.PointLight(0x8fb8ff, 1.6, 2.2, 1.6); phoneLight.position.set(-.38, 1.1, .12); car.add(phoneLight);
  // pare-chocs, phares, feux
  for (const z of [2.36, -2.36]) add(new THREE.Mesh(new THREE.BoxGeometry(1.92, .16, .12), chrome)).position.set(0, .45, z);
  headMat = new THREE.MeshStandardMaterial({ color: srgb(1, .95, .8), emissive: srgb(1, .92, .7), emissiveIntensity: 5 });
  tailMat = new THREE.MeshStandardMaterial({ color: srgb(.6, .02, .02), emissive: srgb(1, .05, .03), emissiveIntensity: 2.5 });
  for (const sx of [-.62, .62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(.3, .17, .06), headMat); hl.position.set(sx, .7, 2.34); car.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(.34, .14, .06), tailMat); tl.position.set(sx, .7, -2.36); car.add(tl);
    const sp = new THREE.SpotLight(0xfff0d0, 1, 90, .38, .7, 2); sp.position.set(sx, .7, 2.3); const tg = new THREE.Object3D(); tg.position.set(sx, -.2, 30); car.add(sp, tg); sp.target = tg; headSpots.push(sp);
    // faisceau visible
    const L = 30, cg = new THREE.ConeGeometry(5.5, L, 20, 1, true); cg.translate(0, -L / 2, 0); cg.rotateX(-Math.PI / 2);
    const bm = new THREE.ShaderMaterial({ uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: 'varying float vT; varying vec3 vN; varying vec3 vV; void main(){ vT=position.z/30.; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying float vT; varying vec3 vN; varying vec3 vV; uniform float uI; void main(){ float f=pow(abs(dot(normalize(vN),normalize(vV))),1.4); float a=pow(1.-vT,2.2)*smoothstep(0.,.03,vT)*f*uI; gl_FragColor=vec4(vec3(1.,.85,.6)*a,a);}' });
    const bmesh = new THREE.Mesh(cg, bm); bmesh.position.set(sx, .7, 2.3); bmesh.renderOrder = 3; car.add(bmesh); beams.push(bmesh);
  }
  // roues
  const tire = new THREE.MeshStandardMaterial({ color: srgb(.04, .04, .04), roughness: .95 }), rim = new THREE.MeshStandardMaterial({ color: srgb(.55, .56, .58), roughness: .4, metalness: .8 });
  for (const sx of [-.84, .84]) for (const z of [-1.42, 1.42]) {
    const w = new THREE.Group(); const t = new THREE.Mesh(new THREE.CylinderGeometry(.33, .33, .24, 20), tire); t.rotation.z = Math.PI / 2; t.castShadow = true;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, .245, 16), rim); r.rotation.z = Math.PI / 2; w.add(t, r);
    for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(.26, .34, .035), dark); sp.rotation.x = k * Math.PI / 3; sp.position.x = Math.sign(sx) * .06; w.add(sp); }
    w.position.set(sx, .33, z); car.add(w); wheels.push(w);
  }
  // débris
  const dm = [paint, chrome, gm, dark, paint, paint];
  for (let i = 0; i < 46; i++) {
    const s = .08 + rnd() * .35; const m = new THREE.Mesh(new THREE.BoxGeometry(s * (1 + rnd() * 2), s * .3, s * (1 + rnd())), dm[i % dm.length]); m.castShadow = true;
    m.userData = { v: new THREE.Vector3((rnd() - .35) * 9, 3 + rnd() * 9, 4 + rnd() * 14), w: new THREE.Vector3(rnd() * 8, rnd() * 8, rnd() * 8), r0: new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6), d: rnd() * .25 };
    m.visible = false; scene.add(m); debris.push(m);
  }
}
const _v = new THREE.Vector3();
function updateCar(t) {
  const s = carState(t); applyCar(car, s);
  for (const w of wheels) w.rotation.x = s.wheel;
  // phares : le gauche s'éteint, le droit vacille puis tient
  const tau = t - TI;
  let l = 1, r = 1; if (tau > 0) { l = 0; r = tau < .4 ? .2 : (tau < 5.5 ? (hash2(Math.floor(t * 12), 3) > .45 ? 1 : .12) : 1); if (tau > 5.5 && tau < 6.2) r = hash2(Math.floor(t * 14), 5) > .5 ? 1 : .1; }
  const dusk = clamp(t / DUR);
  headMat.emissiveIntensity = 5 * Math.max(l, r);
  const hi = lerp(90, 650, sstep(.2, 1, dusk)); headSpots[0].intensity = hi * l; headSpots[1].intensity = hi * r;
  const beamK = lerp(.05, .55, sstep(.25, 1, dusk));
  beams[0].material.uniforms.uI.value = beamK * l; beams[1].material.uniforms.uI.value = beamK * r;
  tailMat.emissiveIntensity = tau > 0 ? (tau < 3 ? 0 : 1.2) : 2.5;
  phoneLight.intensity = tau > 0 ? 0 : 1.6; phoneLight.parent.children.forEach(o => { if (o.geometry && o.geometry.type === 'PlaneGeometry' && o.material.type === 'MeshBasicMaterial') o.visible = tau <= 0 || tau < 1.5; });
  // débris
  for (const d of debris) {
    if (tau < 0) { d.visible = false; continue; } d.visible = true; const u = d.userData;
    const g = 9.0, t0 = tau * .8;
    let y0 = 0.9, x0 = POLE_X - .3 + d.userData.d * 0, z0 = -.5;
    let px = x0 + u.v.x * t0 * .5, pz = z0 + u.v.z * t0 * .45, py = y0 + u.v.y * t0 - .5 * g * t0 * t0;
    if (py < .06) { // atterrit puis glisse un peu
      const tg = (u.v.y + Math.sqrt(u.v.y * u.v.y + 2 * g * (y0 - .06))) / g; const e = Math.min(t0, tg + .9);
      const sl = easeOut((t0 - tg) / 1.2, 2) * .5; px = x0 + u.v.x * (tg + sl) * .5; pz = z0 + u.v.z * (tg + sl) * .45; py = .06;
      d.rotation.set(u.r0.x + u.w.x * tg, u.r0.y + u.w.y * tg, u.r0.z + u.w.z * tg);
    } else d.rotation.set(u.r0.x + u.w.x * t0, u.r0.y + u.w.y * t0, u.r0.z + u.w.z * t0);
    d.position.set(px, py, pz);
  }
}

// ---------------------------------------------------------------- poussière + étincelles
const PVS = `
attribute float aBirth,aLife,aSize,aSeed; attribute vec3 aVel; uniform float uTime,uScale,uAdd; uniform vec3 uWind;
varying float vA; varying float vSeed; varying float vLight; varying float vDist;
void main(){
  float age=uTime-aBirth; float t=age/aLife;
  if(age<0.||t>1.){ gl_Position=vec4(2.,2.,2.,0.); gl_PointSize=0.; vA=0.; return; }
  vec3 p=position+aVel*(1.-exp(-age*.8))/.8+uWind*age*age*.12+vec3(0.,.35*age*(1.-t),0.)*(1.-uAdd);
  if(uAdd>.5){ p=position+aVel*age+vec3(0.,-4.5*age*age,0.); p.y=max(p.y,.03); }
  vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
  float sz=aSize*(uAdd>.5?1.:(.35+1.5*sqrt(t)));
  gl_PointSize=min(sz*uScale/-mv.z,900.);
  vA=uAdd>.5?(1.-t)*smoothstep(0.,.04,t):pow(1.-t,1.4)*smoothstep(0.,.07,t); vSeed=aSeed; vDist=-mv.z;
  vec3 vd=normalize(p-cameraPosition); vLight=max(dot(vd,normalize(vec3(uWind.z*0.,0.,0.)+vec3(-.31,.15,.94))),0.);
}`;
const PFS = `
varying float vA; varying float vSeed; varying float vLight; varying float vDist; uniform vec3 uCol,uSunCol,uFog; uniform float uAdd,uAmb,uSunK,uFogD,uAlpha;
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
void main(){
  if(vA<=0.) discard;
  vec2 q=gl_PointCoord-.5; float r=length(q)*2.;
  if(uAdd>.5){ float a=smoothstep(1.,0.,r); gl_FragColor=vec4(vec3(1.,.55,.2)*a*vA*6.,a*vA); return; }
  float ang=vSeed*6.28; mat2 R=mat2(cos(ang),-sin(ang),sin(ang),cos(ang)); vec2 p=R*q*3.+vSeed*10.;
  float n=n2(p)*.6+n2(p*2.1)*.3+n2(p*4.3)*.1;
  float a=smoothstep(1.,.15,r)*(.35+.9*n)*vA*uAlpha;
  vec3 c=uCol*(uAmb+uSunCol*uSunK*(.35+3.2*pow(vLight,3.)));
  float f=1.-exp(-uFogD*uFogD*vDist*vDist); c=mix(c,uFog,f*.8);
  gl_FragColor=vec4(c,clamp(a,0.,1.));
}`;
function mkPoints(list, add) {
  const n = list.length, pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), b = new Float32Array(n), l = new Float32Array(n), s = new Float32Array(n), sd = new Float32Array(n);
  list.forEach((p, i) => { pos.set(p.p, i * 3); vel.set(p.v, i * 3); b[i] = p.b; l[i] = p.l; s[i] = p.s; sd[i] = p.sd; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3)); g.setAttribute('aBirth', new THREE.BufferAttribute(b, 1)); g.setAttribute('aLife', new THREE.BufferAttribute(l, 1)); g.setAttribute('aSize', new THREE.BufferAttribute(s, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const u = { uTime: { value: 0 }, uScale: { value: 1 }, uAdd: { value: add ? 1 : 0 }, uWind: { value: new THREE.Vector3(-1.4, 0, .5) }, uCol: { value: new THREE.Vector3(.72, .56, .40) }, uSunCol: { value: new THREE.Vector3(1, .6, .3) }, uFog: { value: new THREE.Vector3(.8, .5, .35) }, uAmb: { value: .5 }, uSunK: { value: 1 }, uFogD: { value: FOGD }, uAlpha: { value: 1 } };
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts); return { pts, u };
}
function buildFX() {
  const D = [], S = [], R = mulberry32(777), rr = (a, b) => a + (b - a) * R();
  const loc = (t, ox, oy, oz) => { const s = carState(t); const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ')); const v = new THREE.Vector3(ox, oy, oz).applyMatrix4(m); return new THREE.Vector3(s.x + v.x, 0 + v.y + (s.post ? 0 : 0), s.z + v.z); };
  // gravier soulevé par les roues côté accotement
  for (let t = 12.4; t < TI; t += 1 / 42) { const k = sstep(12.4, 14.5, t); for (const [ox, oz] of [[.85, -1.42], [.85, 1.42]]) { const p = loc(t, ox, .1, oz); p.y = .1; D.push({ p: [p.x, p.y, p.z], v: [rr(-1, 3.5), rr(.4, 1.8), rr(-6, -2)], b: t, l: rr(1.6, 3.2), s: rr(1.2, 3.2) * (.6 + k), sd: R() }); } }
  // impact : explosion de poussière
  for (let i = 0; i < 220; i++) { const a = R() * 6.28, sp = rr(1, 9); D.push({ p: [POLE_X - .5 + rr(-.6, .6), rr(.1, 1.2), -.2 + rr(-1, 1)], v: [Math.cos(a) * sp * .8, rr(.2, 3.5), Math.sin(a) * sp + 4], b: TI + R() * .25, l: rr(2.5, 6.5), s: rr(1.8, 4.5), sd: R() }); }
  // voiture qui roule/glisse
  for (let t = TI; t < 22; t += 1 / 36) { const k = 1 - sstep(16, 22, t); const n = Math.round(1 + 4 * k); for (let i = 0; i < n; i++) { const p = loc(t, rr(-.9, .9), 0, rr(-2, 2)); const sp = rr(.5, 3.5), a = R() * 6.28; D.push({ p: [p.x, .1, p.z], v: [Math.cos(a) * sp, rr(.4, 2.8), Math.sin(a) * sp + 2.5 * k], b: t, l: rr(3, 7), s: rr(2, 5) * (.6 + .6 * k), sd: R() }); } }
  dust = mkPoints(D, false); dustU = dust.u;
  // étincelles
  for (let t = TI; t < 19.2; t += 1 / 60) { const k = 1 - sstep(15.5, 19.2, t); if (R() > .15 + .7 * k) continue; const p = loc(t, rr(-.9, .9), 0, rr(-2, 2)); const a = R() * 6.28; for (let j = 0; j < 3; j++) S.push({ p: [t < TI + .35 ? POLE_X - .6 : p.x, .4 + R() * .6, t < TI + .35 ? -.2 : p.z], v: [Math.cos(a) * rr(1, 6), rr(1, 5), Math.sin(a) * rr(1, 6) + 3], b: t, l: rr(.5, 1.4), s: rr(.06, .16), sd: R() }); }
  sparks = mkPoints(S, true); sparkU = sparks.u;
}
function buildWeed() {
  const g = new THREE.IcosahedronGeometry(.7, 1); weed = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: srgb(.34, .22, .12), wireframe: true })); scene.add(weed);
}
function updateWeed(t) {
  const u = t - 19; weed.visible = u > 0 && u < 10; weed.position.set(-12 + u * 2.4, .72 + Math.abs(Math.sin(u * 2.6)) * .35, -5 + u * .25); weed.rotation.set(u * 1.1, u * 0.3, -u * 3.4 );
}

// ---------------------------------------------------------------- caméra
const cs = (t) => carState(t);
const cp = (t, dy = 0.8) => { const s = cs(t); return new THREE.Vector3(s.x, s.y + dy, s.z); };
function shot(t) {
  const P = new THREE.Vector3(), T = new THREE.Vector3(); let fov = 35, shake = .0006;
  if (t < 6) { // A — approche, téléobjectif
    P.set(13 - .25 * t, 1.5, -250 + .8 * t); T.copy(cp(t, .9)); fov = 17 + 3.5 * (t / 6);
  } else if (t < 10.4) { // B — travelling latéral côté conducteur
    const u = (t - 6) / 4.4; const c = cp(t, .9); P.set(c.x - 8.2 + 1.2 * u, .85 + .15 * u, c.z + 3.2 - 6.2 * u); T.set(c.x, c.y + .1, c.z + .2 + 0.9 * u); fov = 30 - 6 * u;
  } else if (t < 13.2) { // C — plan bas, face à la voiture
    const u = (t - 10.4) / 2.8; const c = cp(t, .7); P.set(.2 + .4 * u, .42, c.z + lerp(24, 9, u)); T.set(c.x - .2, c.y - .05, c.z); fov = 26;
  } else if (t < 15.42) { // D — derrière le poteau, la voiture arrive
    const u = (t - 13.2) / 2.22; P.set(10.8 - .5 * u, .5 + .2 * u, 15 - 1.6 * u); const c = cp(t, .65); T.copy(c); T.lerp(new THREE.Vector3(POLE_X, 1.4, 0), sstep(0.75, 1, u) * .5); fov = 22 + 6 * u;
  } else if (t < 18.6) { // E — l'impact et le tonneau, pris côté route
    const u = (t - 15.42) / 3.2; const c = cp(t, .8); P.set(-15 + 2 * u, 1.0 + .5 * u, -7 + 7 * u); const T0 = new THREE.Vector3(c.x, c.y + .3, c.z); T.copy(T0); fov = 30 - 4 * u; shake = .0006 + .02 * Math.exp(-(t - TI) * 3.5);
  } else if (t < 24) { // F — la poussière contre la lumière
    const u = (t - 18.6) / 5.4; P.set(-2.2 + 1.2 * u, .8 + .2 * u, -24 + 6 * u); T.set(3.2, 1.2 + .3 * u, 12); fov = 27 - 4 * u;
  } else { // G — grue vers le haut, la route continue
    const u = (t - 24) / 6; const e = u * u * (3 - 2 * u); P.set(lerp(-2.5, -26, e), lerp(1.2, 36, e), lerp(-24, -90, e)); T.set(lerp(3.6, 0, e), lerp(1.2, 7, e), lerp(12, 260, e)); fov = lerp(26, 38, e);
  }
  const f = t * 6.3; P.x += (Math.sin(f * 1.7) + Math.sin(f * .73 + 2)) * shake * 20 * (t < 6 ? 2 : 1) * .3; P.y += Math.sin(f * 1.3 + 1) * shake * 8;
  return { P, T, fov, shake };
}

// ---------------------------------------------------------------- rendu d'une image
export function renderFrame(i) {
  const t = i / FPS;
  const sk = skyAt(t); setSkyU(sk, t);
  const S = sunDir(sk.el); const dusk = clamp(t / DUR);
  const fog = sk.hor.clone().multiplyScalar(.8).add(sk.mid.clone().multiplyScalar(.12)); scene.fog.color.setRGB(fog.x, fog.y, fog.z);
  const sunI = 4.2 * clamp((Math.sin(sk.el) + .03) / .2, 0, 1);
  sunLight.color.setRGB(sk.sun.x, sk.sun.y, sk.sun.z); sunLight.intensity = sunI;
  hemi.color.setRGB(lerp(.45, .12, dusk) * 1.2, lerp(.55, .14, dusk) * 1.2, lerp(.8, .35, dusk) * 1.3); hemi.groundColor.setRGB(.5, .28, .16); hemi.intensity = lerp(.9, .35, dusk);
  scene.environmentIntensity = lerp(.55, .25, dusk);

  updateCar(t); updatePole(t); updateWeed(t);
  const sh = shot(t);
  camera.position.copy(sh.P); camera.up.set(0, 1, 0); camera.lookAt(sh.T); camera.rotateZ(Math.sin(t * 2.1) * sh.shake * 2 + (hash2(i, 9) - .5) * sh.shake * 1.5); camera.rotateX((hash2(i, 4) - .5) * sh.shake * 1.2);
  camera.fov = sh.fov; camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  // ombre centrée sur ce qu'on regarde
  const c = sh.T.clone(); sunLight.target.position.copy(c); sunLight.position.copy(c).addScaledVector(S, 250); sunLight.target.updateMatrixWorld();
  sunLight.shadow.camera.left = -70; sunLight.shadow.camera.right = 70; sunLight.shadow.camera.top = 45; sunLight.shadow.camera.bottom = -45; sunLight.shadow.camera.updateProjectionMatrix();
  // particules
  const sc = H0() * .5 * camera.projectionMatrix.elements[5];
  const dl = sunI / 4.2;
  for (const u of [dustU, sparkU]) { u.uTime.value = t; u.uScale.value = sc; }
  dustU.uSunCol.value.set(sk.sun.x, sk.sun.y, sk.sun.z); dustU.uSunK.value = dl * 1.1; dustU.uAmb.value = lerp(.55, .22, dusk); dustU.uFog.value.set(fog.x, fog.y, fog.z);
  dustU.uAlpha.value = 0.4;

  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
  // copie vers rt2 (mipmaps pour le bloom)
  post.uniforms.tMain.value = rt.texture; // temp : on copie via un quad simple
  copyToMip();
  renderer.setRenderTarget(null);
  post.uniforms.tMain.value = rt2.texture; post.uniforms.uFrame.value = i;
  post.uniforms.uFade.value = Math.min(sstep(0, 1.1, t), 1 - sstep(28.9, 29.95, t));
  renderer.setViewport(0, 0, W, H); renderer.clear(); renderer.render(postScene, postCam);
}
const H0 = () => RH;
let copyMat, copyScene;
function copyToMip() {
  if (!copyMat) { copyMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){gl_FragColor=texture2D(t,vUv);}', depthTest: false, depthWrite: false }); copyScene = new THREE.Scene(); copyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMat)); }
  copyMat.uniforms.t.value = rt.texture; renderer.setRenderTarget(rt2); renderer.render(copyScene, postCam);
}
