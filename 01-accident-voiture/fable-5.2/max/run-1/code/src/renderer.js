// renderer.js — passes de rendu : ombres, scène HDR, volumes, accumulation (flou de bougé, profondeur de champ), post-traitement.
import { Program, Mesh, ATTR, target, texture, bind, drawFullscreen, createGL } from './gl.js';
import * as S from './shaders.js';
import * as W from './world.js';
import * as MD from './models.js';
import { MB } from './geom.js';
import { m4, m4mul, m4mulN, m4perspective, m4ortho, m4lookAt, m4invert, m4translate, m4rotY, m4rotZ, m4rotX, m4scale, m4point, m4dir, m4trs,
  norm, sub, add, mul, cross, dot, len, madd, rng, TAU, sat, clamp, DEG } from './math.js';

const TRACK_RECT = { x0: -30, z0: -62, w: 132, h: 132 };      // zone des traces : de l'embardée au pré
export const trackRect = TRACK_RECT;

export class Renderer {
  constructor(canvas, story, { width = 1920, height = 1080, log = console.log } = {}) {
    this.canvas = canvas; this.story = story; this.W = width; this.H = height; this.log = log;
    this.opts = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('opts')) || '';
    canvas.width = width; canvas.height = height;
    const gl = this.gl = createGL(canvas);
    const t0 = performance.now();
    this._programs();
    this._targets();
    this._world();
    this._models();
    this._fx();
    this.log(`init ${(performance.now() - t0).toFixed(0)} ms`);
  }

  _programs() {
    const gl = this.gl, P = (n, vs, fs) => new Program(gl, n, vs, fs, ATTR);
    this.p = {
      sky: P('sky', S.skyVS, S.skyFS), terrain: [0, 1, 2].map(l => P('terrain' + l, S.terrainVS, S.terrainFS(l))), lit: P('lit', S.litVS, S.litFS), tree: P('tree', S.treeVS, S.litFS), treeLo: P('treeLo', S.treeLoVS, S.treeLoFS),
      depth: P('depth', S.depthVS, S.depthFS), depthTree: P('depthTree', S.depthTreeVS, S.depthFS),
      top: P('top', S.topVS, S.topFS), blob: P('blob', S.blobVS, S.blobFS), track: P('track', S.trackVS, S.trackFS),
      part: P('part', S.partVS, S.partFS), snow: P('snow', S.snowVS, S.partFS), beam: P('beam', S.beamVS, S.beamFS), glow: P('glow', S.glowVS, S.glowFS),
      copy: P('copy', S.quadVS, S.copyFS), accum: P('accum', S.quadVS, S.accumFS), bright: P('bright', S.quadVS, S.brightFS), down: P('down', S.quadVS, S.downFS), up: P('up', S.quadVS, S.upFS), final: P('final', S.quadVS, S.finalFS),
    };
  }

  _targets() {
    const gl = this.gl, Wd = this.W, Ht = this.H;
    this.hdr = target(gl, Wd, Ht, { depth: true, internal: gl.RGBA16F });
    this.hdrT = target(gl, Wd, Ht, { colorTex: this.hdr.color });
    this.accum = target(gl, Wd, Ht, { internal: gl.RGBA32F, filter: gl.LINEAR });
    this.bloom = [];
    let w = Wd >> 1, h = Ht >> 1;
    for (let i = 0; i < 6; i++) { this.bloom.push({ a: target(gl, w, h), b: target(gl, w, h) }); w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); }
    this.sunSM = target(gl, 4096, 4096, { color: false, depth: true, depthCompare: true });
    this.hlSM = target(gl, 2048, 2048, { color: false, depth: true, depthCompare: true });
    this.trackT = target(gl, 2048, 2048, { internal: gl.R16F, filter: gl.LINEAR });
  }

  _world() {
    const gl = this.gl;
    const T = W.buildTerrain();
    this.log(`terrain ${T.ms.toFixed(0)} ms — ruban ${T.ribbon.pos.length / 3}, mid ${T.mid.pos.length / 3}, far ${T.far.pos.length / 3} sommets`);
    // teinte de forêt lointaine dans col.y (niveaux intermédiaire et lointain)
    for (const g of [T.mid, T.far]) {
      const n = g.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const x = g.pos[i * 3], y = g.pos[i * 3 + 1], z = g.pos[i * 3 + 2], q = W.roadSD(x, z);
        g.col[i * 3 + 1] = W.forestDensity(x, z, q.d, q.s, y);
      }
    }
    this.ribbon = new Mesh(gl, T.ribbon); this.mid = new Mesh(gl, T.mid); this.far = new Mesh(gl, T.far);
    this.MID = T.MID;
    // masque de découpe du ruban (vue de dessus)
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const rp = T.ribbon.pos;
    for (let i = 0; i < rp.length; i += 3) { x0 = Math.min(x0, rp[i]); x1 = Math.max(x1, rp[i]); z0 = Math.min(z0, rp[i + 2]); z1 = Math.max(z1, rp[i + 2]); }
    x0 -= 4; z0 -= 4; x1 += 4; z1 += 4;
    this.ribRect = [x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)];
    const mw = Math.min(4096, Math.ceil((x1 - x0) / 0.75)), mh = Math.min(4096, Math.ceil((z1 - z0) / 0.75));
    this.ribMask = target(gl, mw, mh, { internal: gl.R8, filter: gl.LINEAR });
    bind(gl, this.ribMask); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.p.top.use().set({ uRect: this.ribRect }); this.ribbon.draw();

    // forêt
    const t1 = performance.now();
    const trees = W.buildTrees();
    this.trees = trees; this.nNear = trees.near.length / 8; this.nFar = trees.far.length / 8;
    this.log(`arbres ${(performance.now() - t1).toFixed(0)} ms — proches ${this.nNear}, lointains ${this.nFar}`);
    this.firHi = new Mesh(gl, MD.buildFir(1)); this.firLo = new Mesh(gl, MD.buildFir(0)); this.firMi = new Mesh(gl, MD.buildFirMicro());
    this.firHero = new Mesh(gl, MD.buildFir(2)); this.firSh = new Mesh(gl, MD.buildFir(0)); this.firShHi = new Mesh(gl, MD.buildFir(1));
    this.bufHi = new Float32Array(this.nNear * 8); this.bufLo = new Float32Array((this.nNear + this.nFar) * 8); this.bufMi = new Float32Array((this.nNear + this.nFar) * 8);
    this.sortKey = new Float32Array(this.nNear + this.nFar); this.sortIdx = new Uint32Array(this.nNear + this.nFar);
    this.bufSh = new Float32Array(this.nNear * 8); this.bufShHi = new Float32Array(this.nNear * 8);
    this.firHi.setInstances(this.bufHi, 8, true); this.firLo.setInstances(this.bufLo, 8, true); this.firMi.setInstances(this.bufMi, 8, true);
    this.firSh.setInstances(this.bufSh, 8, true); this.firShHi.setInstances(this.bufShHi, 8, true);
    this.firHi.instances = this.firLo.instances = this.firMi.instances = this.firSh.instances = this.firShHi.instances = 0;
    const hf = W.HERO_FIR;
    this.firHero.setInstances(new Float32Array([hf.x, hf.y - 0.3, hf.z, hf.h, 1.3, 1.0, 0.5, 0.0]), 8);

    // carte d'occlusion des arbres
    const A = { x0: -440, z0: -540, w: 980, h: 1380 };
    this.aoRect = [A.x0, A.z0, 1 / A.w, 1 / A.h];
    this.aoT = target(gl, 1024, 1440, { internal: gl.R8, filter: gl.LINEAR });
    const blobs = new Float32Array((this.nNear + 1) * 4);
    for (let i = 0; i < this.nNear; i++) { const h = trees.near[i * 8 + 3]; blobs.set([trees.near[i * 8], trees.near[i * 8 + 2], h * 0.42, 0.55], i * 4); }
    blobs.set([hf.x, hf.z, hf.h * 0.42, 0.7], this.nNear * 4);
    this.disc = new Mesh(gl, MD.buildDisc()); this.disc.setInstances(blobs, 4);
    bind(gl, this.aoT); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.p.blob.use().set({ uRect: this.aoRect }); this.disc.draw(); gl.disable(gl.BLEND);

    // jalons (un seul maillage)
    const pole = MD.buildPole(), pb = new MB();
    const src = { pos: Array.from(pole.pos), nrm: Array.from(pole.nrm), col: Array.from(pole.col), mat: Array.from(pole.mat) };
    this.poles = W.buildPoles();
    for (const q of this.poles) {
      if (this.story.poleHidden && this.story.poleHidden(q)) continue;
      pb.push(m4mul(m4translate(q.x, q.y, q.z), m4rotZ((q.side) * 0.04))); pb.merge(src); pb.pop();
    }
    this.polesMesh = new Mesh(gl, pb.data());
  }

  _models() {
    const gl = this.gl;
    this.car = new Mesh(gl, MD.buildCar(false)); this.carDmg = new Mesh(gl, MD.buildCar(true));
    this.wheel = new Mesh(gl, MD.buildWheel());
    this.named = { suitcase: new Mesh(gl, MD.buildSuitcase()), duffel: new Mesh(gl, MD.buildDuffel()), skis: new Mesh(gl, MD.buildSkis()) };
    this.door = new Mesh(gl, MD.buildDoor()); this.doorHole = new Mesh(gl, MD.buildDoorHole()); this.carSnow = new Mesh(gl, MD.buildCarSnow()); this.carSnowRoll = new Mesh(gl, MD.buildCarSnowRoll());
    const st = MD.buildStag(); this.stagBody = new Mesh(gl, st.body); this.stagHead = new Mesh(gl, st.head);
    const hu = MD.buildHuman(); for (const k in hu) this.named[k] = new Mesh(gl, hu[k]);
    this.beamCone = new Mesh(gl, MD.buildBeamCone(70, 0.44));
    this.quad = new Mesh(gl, MD.buildQuad());
  }

  _fx() {
    const gl = this.gl, st = this.story;
    // particules sans état (toutes pré-calculées par l'histoire)
    this.partMesh = new Mesh(gl, MD.buildQuad());
    const pd = st.particles ? st.particles() : new Float32Array(0);
    this.partMesh.setInstances(pd.length ? pd : new Float32Array(16), 16); this.partMesh.instances = pd.length / 16;
    this.log(`particules ${this.partMesh.instances}`);
    // chute de neige
    const R = rng(4242), NS = 22000, sd = new Float32Array(NS * 4);
    for (let i = 0; i < NS * 4; i++) sd[i] = R();
    this.snowMesh = new Mesh(gl, MD.buildQuad()); this.snowMesh.setInstances(sd, 4);
    // halos
    this.glowMesh = new Mesh(gl, MD.buildQuad()); this.glowBuf = new Float32Array(32 * 12); this.glowMesh.setInstances(this.glowBuf, 12, true);
    // traces
    const tr = st.tracks ? st.tracks() : null;
    this.trackMesh = tr && tr.pos.length ? new Mesh(gl, tr) : null;
  }

  // ------------------------------------------------------------------ caméra
  camera(c, jx = 0, jy = 0, lx = 0, ly = 0) {
    const aspect = this.W / this.H, fovy = c.fov * DEG;
    let up = c.up || [0, 1, 0];
    const f = norm(sub(c.target, c.pos));
    if (c.roll) { const r = norm(cross(f, up)), u = cross(r, f); up = add(mul(u, Math.cos(c.roll)), mul(r, Math.sin(c.roll))); }
    let V = m4lookAt(c.pos, c.target, up);
    const near = c.near || 0.3, far = c.far || 60000;
    let P = m4perspective(fovy, aspect, near, far);
    if (lx || ly) {
      const F = c.focus || 10, sh = m4(); sh[8] = -lx / F; sh[9] = -ly / F;
      V = m4mulN(sh, m4translate(-lx, -ly, 0), V);
    }
    if (jx || jy) { const J = m4(); J[12] = 2 * jx / this.W; J[13] = 2 * jy / this.H; P = m4mul(J, P); }
    const VP = m4mul(P, V);
    return { V, P, VP, invVP: m4invert(VP), near, far, pos: c.pos, fwd: f, pxScale: this.H / (2 * Math.tan(fovy / 2)) };
  }

  // ------------------------------------------------------------------ uniformes communs
  common(st, cam) {
    const e = st.env, hl = st.lights.hl, pl = st.lights.pl;
    const u = {
      uVP: cam.VP, uCam: cam.pos, uTime: st.tw,
      uSunDir: e.sunDir, uSunCol: e.sunCol, uAmbSky: e.ambSky, uAmbGround: e.ambGround, uGlowDir: e.glowDir, uGlowCol: e.glowCol,
      uSkyZen: e.skyZen, uSkyMid: e.skyMid, uSkyHor: e.skyHor, uSkyWarm: e.skyWarm,
      uFog: e.fog, uMist: e.mist, uSunLine: e.sunLine, uFogWarm: e.fogWarm, uFill: [0, 0, 0],
      uHLPos: [...hl[0].pos, ...hl[1].pos], uHLDir: [...hl[0].dir, ...hl[1].dir], uHLCol: [...hl[0].col, ...hl[1].col],
      uPLPos: new Float32Array(16), uPLCol: new Float32Array(12),
      uSunVP: this.sunVP || m4(), uSunShadow: this.sunSM.depth, uSunShadowOn: this.sunShadowOn ? 1 : 0,
      uHLVP: this.hlVP || m4(), uHLShadow: this.hlSM.depth, uHLShadowOn: this.hlShadowOn ? 1 : 0,
    };
    pl.slice(0, 4).forEach((l, i) => { u.uPLPos.set([...l.pos, l.r], i * 4); u.uPLCol.set(l.col, i * 3); });
    return u;
  }

  // ------------------------------------------------------------------ tri des arbres visibles
  cullTrees(st, cam0) {
    const VP = cam0.VP, cp = cam0.pos, near = this.trees.near, far = this.trees.far;
    const hiPx = this.H * 0.085;   // hauteur projetée au-delà de laquelle on passe au modèle détaillé
    const miPx = this.H * 0.030;   // en deçà : deux cônes suffisent
    const key = this.sortKey, idx = this.sortIdx; let n = 0;
    const nN = near.length / 8;
    const test = (arr, i, code) => {
      const x = arr[i], y = arr[i + 1], z = arr[i + 2], h = arr[i + 3];
      const cx = VP[0] * x + VP[4] * (y + h * 0.5) + VP[8] * z + VP[12], cy = VP[1] * x + VP[5] * (y + h * 0.5) + VP[9] * z + VP[13], cw = VP[3] * x + VP[7] * (y + h * 0.5) + VP[11] * z + VP[15];
      const r = h * 0.75 * cam0.pxScale / (this.H * 0.5);     // rayon englobant en unités clip (approx.)
      if (cw < -h) return;
      const m = Math.max(cw, 0.1) * 1.06 + r;
      if (cx < -m || cx > m || cy < -m * this.visFrac || cy > m * this.visFrac) return;
      const px = h * cam0.pxScale / Math.max(cw, 0.1);
      if (px < 1.2) return;
      key[n] = cw; idx[n] = code; n++;
    };
    for (let i = 0; i < near.length; i += 8) test(near, i, i / 8);
    for (let i = 0; i < far.length; i += 8) test(far, i, nN + i / 8);
    const order = new Uint32Array(n); for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => key[a] - key[b]);
    let nh = 0, nl = 0, nm = 0;
    for (let k = 0; k < n; k++) {
      const j = order[k], code = idx[j], isNear = code < nN, arr = isNear ? near : far, i = (isNear ? code : code - nN) * 8;
      const px = arr[i + 3] * cam0.pxScale / Math.max(key[j], 0.1);
      const row = arr.subarray(i, i + 8);
      if (isNear && px > hiPx) { this.bufHi.set(row, nh * 8); nh++; }
      else if (px > miPx) { this.bufLo.set(row, nl * 8); nl++; }
      else { this.bufMi.set(row, nm * 8); nm++; }
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.firHi.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bufHi, 0, nh * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.firLo.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bufLo, 0, nl * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.firMi.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bufMi, 0, nm * 8);
    this.firHi.instances = nh; this.firLo.instances = nl; this.firMi.instances = nm;
    // arbres projetant des ombres : autour d'un centre
    const sc = st.shadowCenter, R2 = st.shadowRadius * st.shadowRadius;
    let ns = 0, nsh = 0;
    if (sc) for (let i = 0; i < near.length; i += 8) {
      const dx = near[i] - sc[0], dz = near[i + 2] - sc[2];
      if (dx * dx + dz * dz > R2) continue;
      const h = near[i + 3], d = Math.hypot(near[i] - cp[0], near[i + 1] - cp[1], near[i + 2] - cp[2]);
      if (h * cam0.pxScale / Math.max(d, 0.1) > hiPx) { this.bufShHi.set(near.subarray(i, i + 8), nsh * 8); nsh++; }
      else { this.bufSh.set(near.subarray(i, i + 8), ns * 8); ns++; }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.firSh.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bufSh, 0, ns * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.firShHi.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bufShHi, 0, nsh * 8);
    this.firSh.instances = ns; this.firShHi.instances = nsh;
  }

  // ------------------------------------------------------------------ objets animés
  // liste {mesh, M, ao} des objets opaques dynamiques
  objects(st) {
    const o = [], c = st.car;
    if (c.visible) {
      o.push({ mesh: c.damaged ? this.carDmg : this.car, M: c.M, ao: 1, emi: true });
      for (const w of c.wheels) o.push({ mesh: this.wheel, M: w, ao: 0.55 });
      if (c.door) { o.push({ mesh: this.door, M: c.door, ao: 1 }); o.push({ mesh: this.doorHole, M: c.M, ao: 1 }); }
      if (c.snow > 0.01) o.push({ mesh: this.carSnow, M: m4mul(c.M, m4scale(1, c.snow, 1)), ao: 1 });
      if (c.snowRoll) o.push({ mesh: this.carSnowRoll, M: c.M, ao: 1 });
    }
    const s = st.stag;
    if (s.visible) { o.push({ mesh: this.stagBody, M: s.M, ao: 1, rim: 1.0 }); o.push({ mesh: this.stagHead, M: s.headM, ao: 1, emi: true, rim: 1.0 }); }
    const h = st.human;
    if (h && h.visible) for (const [name, M] of h.parts) o.push({ mesh: this.named[name], M, ao: 1, rim: 0.8 });
    // objets nommés (bagages sur le toit, en vol, puis dans la neige)
    for (const [name, M] of (st.props || [])) o.push({ mesh: this.named[name], M, ao: 1, rim: 0.4 });
    return o;
  }

  // ------------------------------------------------------------------ cartes d'ombre
  shadowPass(tgt, VP, st, objs, withCar) {
    const gl = this.gl;
    bind(gl, tgt); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2.0);
    const pt = this.p.depthTree.use().set({ uVP: VP });
    this.firSh.draw(); this.firShHi.draw();
    gl.bindVertexArray(this.firHero.vao); this.firHero.draw(1);
    const pd = this.p.depth.use().set({ uVP: VP, uModel: m4() });
    this.polesMesh.draw();
    for (const o of objs) { if (!withCar && o.car) continue; pd.set({ uModel: o.M }); o.mesh.draw(); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // ------------------------------------------------------------------ une sous-image
  renderSample(st, cam, camA, camB, tA, tB, sampleIdx, flat) {
    const gl = this.gl, p = this.p, e = st.env;
    const objs = this.objects(st);
    const prof = this.opts.includes('prof'); let pt0 = performance.now();
    const tick = name => { if (!prof) return; gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)); const t = performance.now(); this.profT = this.profT || {}; this.profT[name] = (this.profT[name] || 0) + t - pt0; pt0 = t; };
    // --- ombre des phares (par sous-image : la source se déplace)
    const hlOn = (st.lights.hl[0].col[0] + st.lights.hl[1].col[0]) > 0.001 && st.hlShadow !== false;
    this.hlShadowOn = hlOn;
    if (hlOn) {
      const a = st.lights.hl[0], b = st.lights.hl[1];
      const pos = mul(add(a.pos, b.pos), 0.5), dir = norm(add(a.dir, b.dir));
      const V = m4lookAt(pos, add(pos, dir), [0, 1, 0]);
      this.hlVP = m4mul(m4perspective(104 * DEG, 1, 0.7, 140), V);
      this.shadowPass(this.hlSM, this.hlVP, st, objs.filter(o => !o.isCar), false);
    }
    tick('ombre phares');
    const U = this.common(st, cam);

    // --- scène opaque
    bind(gl, this.hdr);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, this.sciY, this.W, this.sciH);      // rien à calculer sous les bandes noires
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const cb = st.car.blob;
    const tU = {
      uRibMask: this.ribMask.color, uRibRect: this.ribRect, uMidRect: [this.MID.x0, this.MID.z0, this.MID.x1, this.MID.z1],
      uAoTex: this.aoT.color, uAoRect: this.aoRect, uTrackTex: this.trackT.color, uTrackRect: [TRACK_RECT.x0, TRACK_RECT.z0, 1 / TRACK_RECT.w, 1 / TRACK_RECT.h],
      uBreach: st.breach || [0, 0, 1, 0], uCarBlob: cb ? cb.a : [0, 0, 1, 0], uCarBlob2: cb ? cb.b : [1, 1, 0, 0],
      uBlobs: st.blobs || new Float32Array(16), uSparkle: e.sparkle || 0,
    };
    p.terrain[0].use().set(U).set(tU); this.ribbon.draw();
    if (st.drawMid !== false && !this.opts.includes('nomid')) { p.terrain[1].use().set(U).set(tU); this.mid.draw(); }
    if (st.drawFar !== false && !this.opts.includes('nofar')) { p.terrain[2].use().set(U).set(tU); this.far.draw(); }
    tick('terrain');

    const ptr = p.tree.use().set(U).set({ uShake: [0, 0, 0, 0], uSnowLoad: 1, uEmi: new Float32Array(24), uRim: 0.6 });
    this.firHi.draw();
    ptr.set({ uShake: st.fir.shake, uSnowLoad: st.fir.snow }); this.firHero.draw(1);
    p.treeLo.use().set(U); if (!this.opts.includes('nolo')) this.firLo.draw(); if (!this.opts.includes('nomi')) this.firMi.draw();
    tick('arbres');

    const pl = p.lit.use().set(U).set({ uModel: m4(), uAoBase: 1, uEmi: st.emi, uFill: e.fill, uRim: 0 });
    this.polesMesh.draw();
    for (const o of objs) { pl.set({ uModel: o.M, uAoBase: o.ao === undefined ? 1 : o.ao, uRim: o.rim || 0 }); o.mesh.draw(); }

    // ciel en dernier (là où rien n'a été dessiné)
    gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    p.sky.use().set(U).set({ uInvVP: cam.invVP, uStars: e.stars, uSunDisc: e.sunDisc, uCirrus: e.cirrus });
    drawFullscreen(gl);
    tick('objets+ciel');

    // --- volumes et transparences (profondeur lue comme texture)
    bind(gl, this.hdrT); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    const res = [this.W, this.H], nf = [cam.near, cam.far];
    if (st.beam && st.beam.density > 0.0001 && !this.opts.includes('nobeam')) {
      gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      p.beam.use().set(U).set({ uModel: st.beam.M, uDepthTex: this.hdr.depth, uInvVP: cam.invVP, uRes: res, uBeamDensity: st.beam.density, uBeamLen: st.beam.len, uSeed: sampleIdx + st.frame * 0.37, uApex: st.beam.apex, uAxis: st.beam.axis });
      this.beamCone.draw();
      gl.disable(gl.CULL_FACE);
    }
    tick('faisceau');
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const tp = { uVPa: camA.VP, uVPb: camB.VP, uTimeA: tA, uTimeB: tB, uRes: res, uPxScale: cam.pxScale, uDepthTex: this.hdr.depth, uNearFar: nf };
    if (this.partMesh.instances > 0 && !this.opts.includes('nopart')) { p.part.use().set(U).set(tp); this.partMesh.draw(); }
    if (e.snow && e.snow[3] > 0.001 && !this.opts.includes('nosnow')) {
      const fl = flat || { cam, camA, camB };
      p.snow.use().set(U).set(tp).set({ uSnow: e.snow, uWind: e.wind || [0.5, 0, 0.2], uCamA: camA.pos, uCamB: camB.pos,
        uVP: fl.cam.VP, uVPa: fl.camA.VP, uVPb: fl.camB.VP, uLens: [flat ? (st.cam.aperture || 0) : 0, st.cam.focus || 10] });
      this.snowMesh.draw(Math.min(22000, Math.floor(e.snowCount || 14000)));
    }
    // halos
    const gls = st.glows || [];
    if (gls.length && !this.opts.includes('noglow')) {
      gl.blendFunc(gl.ONE, gl.ONE);
      const gb = this.glowBuf; let n = 0;
      for (const g of gls) { if (n >= 32) break; gb.set([g.pos[0], g.pos[1], g.pos[2], g.size, g.col[0], g.col[1], g.col[2], g.streak || 1, g.occ === false ? 0 : 1, 0, 0, 0], n * 12); n++; }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glowMesh.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, gb, 0, n * 12);
      p.glow.use().set({ uVP: cam.VP, uRes: res, uDepthTex: this.hdr.depth, uNearFar: nf, uGlowScale: this.H / 1080 });
      this.glowMesh.draw(n);
    }
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    tick('particules+neige+halos');
  }

  // ------------------------------------------------------------------ une image complète
  // opts : {samples, final:true}
  renderFrame(frame, opts = {}) {
    const gl = this.gl, story = this.story, fps = story.FPS;
    const tc = (frame + 0.5) / fps;
    const st0 = story.evaluate(tc, frame);
    const shutter = st0.shutter === undefined ? 0.5 : st0.shutter;
    const cam0 = this.camera(st0.cam);
    // nombre de sous-images : celui du plan, augmenté quand le décor file vite (pas plus de ~4,5 px entre deux copies)
    let N = opts.samples || st0.samples || 8;
    if (!opts.samples && shutter > 0) {
      const cO = this.camera(story.evaluate(tc - shutter / (2 * fps), frame).cam), cC = this.camera(story.evaluate(tc + shutter / (2 * fps), frame).cam);
      const px = (c, p) => { const w = c.VP[3] * p[0] + c.VP[7] * p[1] + c.VP[11] * p[2] + c.VP[15]; return [(c.VP[0] * p[0] + c.VP[4] * p[1] + c.VP[8] * p[2] + c.VP[12]) / w * this.W / 2, (c.VP[1] * p[0] + c.VP[5] * p[1] + c.VP[9] * p[2] + c.VP[13]) / w * this.H / 2, w]; };
      const f = cam0.fwd, r = norm(cross(f, Math.abs(f[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0])), u = cross(r, f), th = Math.tan(st0.cam.fov * DEG / 2), asp = this.W / this.H;
      let dmax = 0;
      for (const d of [4, 12, 50]) for (const [ax, ay] of [[0, 0], [-0.7, -0.25], [0.7, -0.25], [-0.7, 0.25], [0.7, 0.25]]) {
        const P = add(st0.cam.pos, mul(add(f, add(mul(r, ax * th * asp), mul(u, ay * th))), d));
        const a = px(cO, P), b = px(cC, P);
        if (a[2] > 0.1 && b[2] > 0.1) dmax = Math.max(dmax, Math.hypot(a[0] - b[0], a[1] - b[1]));
      }
      N = Math.min(40, Math.max(N, Math.ceil(dmax * (1080 / this.H) / 4.5)));
    }
    this.lastN = N;
    // zone utile de l'image (format 2,39:1 dans le 16:9) : on ne dessine que là
    const lb = st0.letterbox === undefined ? 1 : st0.letterbox;
    this.sciH = Math.min(this.H, Math.ceil(this.H * lb) + 16); this.sciY = Math.floor((this.H - this.sciH) / 2);
    this.visFrac = Math.min(1, lb + 0.04);
    this.cullTrees(st0, cam0);

    // traces dans la neige (une fois par image)
    bind(gl, this.trackT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    const tRect = [TRACK_RECT.x0, TRACK_RECT.z0, 1 / TRACK_RECT.w, 1 / TRACK_RECT.h];
    if (this.trackMesh) { this.p.track.use().set({ uRect: tRect, uTime: st0.tw }); this.trackMesh.draw(); }
    if (st0.trackBlobs && st0.trackBlobs.length) {
      if (!this.tbMesh) { this.tbMesh = new Mesh(gl, MD.buildDisc()); this.tbBuf = new Float32Array(256 * 4); this.tbMesh.setInstances(this.tbBuf, 4, true); }
      const n = Math.min(256, st0.trackBlobs.length); for (let i = 0; i < n; i++) this.tbBuf.set(st0.trackBlobs[i], i * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.tbMesh.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.tbBuf, 0, n * 4);
      this.p.blob.use().set({ uRect: tRect }); this.tbMesh.draw(n);
    }
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);

    // ombre du soleil (une fois par image)
    this.sunShadowOn = false;
    if (st0.env.sunCol[0] + st0.env.sunCol[1] > 0.001 && st0.sunShadow) {
      const c = st0.sunShadow.center, R = st0.sunShadow.radius, d = st0.env.sunDir;
      const eye = madd(c, d, 600), V = m4lookAt(eye, c, [0, 1, 0]), dz = st0.sunShadow.depth || 330;
      this.sunVP = m4mul(m4ortho(-R, R, -R, R, 600 - dz, 600 + dz), V);
      this.shadowPass(this.sunSM, this.sunVP, st0, this.objects(st0), true);
      this.sunShadowOn = true;
    }

    // accumulation
    bind(gl, this.accum); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const R = rng(977), perm = []; for (let i = 0; i < N; i++) perm.push(i);
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const h = shutter / (2 * N * fps);
    for (let j = 0; j < N; j++) {
      const tv = (frame + 0.5 + ((j + 0.5) / N - 0.5) * shutter) / fps;
      const st = N === 1 ? st0 : story.evaluate(tv, frame);
      const sA = story.evaluate(tv - h, frame), sB = story.evaluate(tv + h, frame);
      // gigue sous-pixel (suite R2) et échantillon d'objectif (spirale de Vogel)
      const k = perm[j];
      const jx = N === 1 ? 0 : ((0.7548776662 * (k + 1)) % 1) - 0.5, jy = N === 1 ? 0 : ((0.5698402909 * (k + 1)) % 1) - 0.5;
      const ap = st.cam.aperture || 0, rr = Math.sqrt((j + 0.5) / N) * ap, th = j * 2.39996323;
      const lx = rr * Math.cos(th), ly = rr * Math.sin(th);
      const cam = this.camera(st.cam, jx, jy, lx, ly), camA = this.camera(sA.cam, jx, jy, lx, ly), camB = this.camera(sB.cam, jx, jy, lx, ly);
      const flat = ap > 0 ? { cam: this.camera(st.cam, jx, jy), camA: this.camera(sA.cam, jx, jy), camB: this.camera(sB.cam, jx, jy) } : null;
      this.renderSample(st, cam, camA, camB, sA.tw, sB.tw, j, flat);
      bind(gl, this.accum); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, this.sciY, this.W, this.sciH);
      this.p.accum.use().set({ uTex: this.hdr.color, uK: 1 / N }); drawFullscreen(gl); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    }
    this.post(st0, frame);
    if (this.profT) { this.log('profil ms/échantillon : ' + Object.entries(this.profT).map(([k, v]) => `${k} ${(v / N).toFixed(0)}`).join(' | ') + ` | arbres hi ${this.firHi.instances} lo ${this.firLo.instances} micro ${this.firMi.instances} ombre ${this.firSh.instances}+${this.firShHi.instances}`); this.profT = null; }
    return st0;
  }

  post(st, frame) {
    const gl = this.gl, p = this.p, e = st.env, B = this.bloom;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    bind(gl, B[0].a); p.bright.use().set({ uTex: this.accum.color, uTexel: [0.5 / this.W, 0.5 / this.H], uThresh: e.bloomThresh === undefined ? 1.0 : e.bloomThresh }); drawFullscreen(gl);
    for (let i = 1; i < B.length; i++) { bind(gl, B[i].a); p.down.use().set({ uTex: B[i - 1].a.color, uTexel: [1 / B[i - 1].a.w, 1 / B[i - 1].a.h] }); drawFullscreen(gl); }
    // remontée : b[i] = flou(b[i+1]) * k + a[i]
    let src = B[B.length - 1].a;
    for (let i = B.length - 2; i >= 0; i--) {
      bind(gl, B[i].b); p.up.use().set({ uTex: src.color, uAdd: B[i].a.color, uTexel: [1 / src.w, 1 / src.h], uK: 1.0 }); drawFullscreen(gl); src = B[i].b;
    }
    bind(gl, null, this.W, this.H);
    const g = e.grade || {};
    p.final.use().set({
      uTex: this.accum.color, uBloom: src.color, uRes: [this.W, this.H], uExposure: e.exposure, uBloomK: (e.bloom === undefined ? 0.5 : e.bloom) / B.length,
      uFrame: frame, uFade: st.fade === undefined ? 1 : st.fade, uLetterbox: st.letterbox === undefined ? 1 : st.letterbox, uGrain: e.grain === undefined ? 0.035 : e.grain,
      uVignette: e.vignette === undefined ? 0.35 : e.vignette, uWhite: st.white || 0,
      uLift: g.lift || [0, 0, 0], uGain: g.gain || [1, 1, 1], uSat: g.sat === undefined ? 1 : g.sat, uContrast: g.contrast === undefined ? 1 : g.contrast,
    });
    drawFullscreen(gl);
  }
}
