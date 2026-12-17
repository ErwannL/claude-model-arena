// Feux de détresse — point d'entrée. Rendu déterministe : tout dépend de t (secondes).
import * as THREE from 'three';
import { buildTerrain, buildMountains, buildRoad, polePositions, treePositions, buildHeightTexture, LAKE, ROAD, H } from './world.js';
import { buildSky, MOON_DIR, HORIZON } from './sky.js';
import { roadMaterial, snowMaterial } from './materials.js';
import { buildPost } from './post.js';
import { buildCar } from './car.js';

export const FPS = 30, DURATION = 30;

export async function init({ width = 1920, height = 1080, canvas } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(HORIZON.clone(), 0.00021);
  scene.background = null;

  const camera = new THREE.PerspectiveCamera(35, 2.39, 0.05, 14000);
  scene.add(camera);

  // ---------- ciel
  const sky = buildSky();
  scene.add(sky.group);

  // ---------- lumières
  const moon = new THREE.DirectionalLight(new THREE.Color(0.60, 0.70, 1.0), 0.30);
  moon.position.copy(MOON_DIR).multiplyScalar(200);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  const sc = moon.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 600;
  moon.shadow.bias = -0.0003; moon.shadow.normalBias = 0.05;
  scene.add(moon, moon.target);
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.22, 0.30, 0.55), new THREE.Color(0.05, 0.06, 0.10), 0.06);
  scene.add(hemi);
  const auroraLight = new THREE.DirectionalLight(new THREE.Color(0.25, 1.0, 0.55), 0.0);
  auroraLight.position.set(60, 140, -200);
  scene.add(auroraLight);

  // ---------- décor
  const sparkle = {
    uSpkMoon: { value: new THREE.Vector3().copy(MOON_DIR) }, uSpkCam: { value: new THREE.Vector3() },
    uSpkL0: { value: new THREE.Vector3(0, -100, 0) }, uSpkL1: { value: new THREE.Vector3(0, -100, 0) },
    uSpkD0: { value: new THREE.Vector3(0, 0, -1) }, uSpkD1: { value: new THREE.Vector3(0, 0, -1) }, uSpkHead: { value: 0 },
  };
  const terrain = new THREE.Mesh(buildTerrain(), snowMaterial(sparkle));
  terrain.material.envMapIntensity = 0.55;
  terrain.receiveShadow = true;
  scene.add(terrain);
  const mountains = new THREE.Mesh(buildMountains(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  scene.add(mountains);
  const road = new THREE.Mesh(buildRoad(), roadMaterial());
  road.receiveShadow = true;
  scene.add(road);

  // lac gelé
  const lakeGeo = new THREE.CircleGeometry(1, 96); lakeGeo.rotateX(-Math.PI / 2);
  const ice = new THREE.Mesh(lakeGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.13, 0.18), roughness: 0.12, metalness: 0.0, envMapIntensity: 1.0 }));
  ice.position.set(LAKE.x, LAKE.y, LAKE.z); ice.scale.set(LAKE.rx * 1.3, 1, LAKE.rx * 1.3);
  ice.receiveShadow = true;
  scene.add(ice);

  // jalons
  const poles = polePositions();
  const poleGeo = new THREE.CylinderGeometry(0.03, 0.035, 2.3, 6); poleGeo.translate(0, 1.15, 0);
  const poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.10, 0.02), roughness: 0.6 }), poles.length);
  const reflGeo = new THREE.BoxGeometry(0.075, 0.16, 0.012); reflGeo.translate(0, 2.0, 0);
  const reflMesh = new THREE.InstancedMesh(reflGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), poles.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  poles.forEach((p, i) => {
    e.set(p.lean, Math.atan2(p.side, 0) + Math.PI / 2 * 0, p.lean2);
    q.setFromEuler(e);
    m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, one);
    poleMesh.setMatrixAt(i, m4);
    // le catadioptre regarde vers la route (vers les phares qui arrivent)
    const qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.lean, 0, p.lean2));
    m4.compose(new THREE.Vector3(p.x, p.y, p.z), qq, one);
    reflMesh.setMatrixAt(i, m4);
    reflMesh.setColorAt(i, new THREE.Color(0.02, 0.02, 0.02));
  });
  poleMesh.castShadow = true;
  scene.add(poleMesh, reflMesh);

  // épicéas
  const trees = treePositions();
  const treeGeo = spruceGeometry();
  const treeMesh = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), trees.length);
  trees.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
    m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.r, t.h, t.r));
    treeMesh.setMatrixAt(i, m4);
  });
  treeMesh.castShadow = true; treeMesh.receiveShadow = true;
  scene.add(treeMesh);

  // ---------- environnement (reflets) : le ciel seul, rendu dans une cubemap
  const envScene = new THREE.Scene();
  const envSky = buildSky();
  envSky.moon.visible = false;
  envSky.stars.visible = false;
  // dans les reflets, le sol est de la neige éclairée par la lune
  envSky.uniforms.uGround.value.setRGB(0.10, 0.12, 0.17);
  envScene.add(envSky.group);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;
  const updateEnv = (t, aurora) => {
    envSky.uniforms.uTime.value = t;
    envSky.uniforms.uAurora.value = aurora;
    const old = envRT;
    envRT = pmrem.fromScene(envScene, 0, 0.1, 1000);
    scene.environment = envRT.texture;
    if (old) old.dispose();
  };

  const heightTex = buildHeightTexture();

  // ---------- la voiture
  const car = buildCar();
  car.root.traverse(o => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(car.root);

  // ---------- post
  const post = buildPost(renderer, scene, camera, width, height);

  const api = {
    THREE, renderer, scene, sparkle, car, camera, sky, moon, hemi, auroraLight, terrain, road, ice, poles, poleMesh, reflMesh, post, heightTex,
    updateEnv, width, height,
  };
  return api;
}

function spruceGeometry() {
  const parts = [];
  const tiers = 5;
  for (let k = 0; k < tiers; k++) {
    const f = k / tiers;
    const r = 1.0 * (1 - f * 0.75);
    const h = 0.42 * (1 - f * 0.35);
    const g = new THREE.ConeGeometry(r, h, 8, 1, true);
    g.translate(0, 0.12 + f * 0.78 + h / 2, 0);
    parts.push(g);
  }
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.2, 5); trunk.translate(0, 0.1, 0);
  parts.push(trunk);
  // fusion manuelle + couleurs : vert très sombre, neige sur le dessus des étages
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const idx = [];
  let off = 0;
  parts.forEach((g, gi) => {
    const p = g.attributes.position, nn = g.attributes.normal;
    g.computeBoundingBox();
    const bb = g.boundingBox;
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (off + i) * 3);
      nor.set([nn.getX(i), nn.getY(i), nn.getZ(i)], (off + i) * 3);
      const top = (p.getY(i) - bb.min.y) / (bb.max.y - bb.min.y);
      let c;
      if (gi === parts.length - 1) c = [0.05, 0.035, 0.025];
      else { const s = Math.pow(top, 1.5) * 0.9; c = [0.015 + s * 0.75, 0.03 + s * 0.76, 0.022 + s * 0.82]; }
      col.set(c, (off + i) * 3);
    }
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) idx.push(ix[i] + off);
    off += p.count;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
