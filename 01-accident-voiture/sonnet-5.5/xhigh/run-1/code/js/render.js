'use strict';
/* ===== Moteur de rendu : passes, ombres, accumulation temporelle, post ===== */
const RN = {};

function frustumPlanes(m) {
  const row = i => [m[i], m[i + 4], m[i + 8], m[i + 12]];
  const r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3);
  const add = (a, b, s) => a.map((v, i) => v + s * b[i]);
  const P = [add(r3, r0, 1), add(r3, r0, -1), add(r3, r1, 1), add(r3, r1, -1), add(r3, r2, 1), add(r3, r2, -1)];
  return P.map(p => { const l = Math.hypot(p[0], p[1], p[2]); return p.map(v => v / l); });
}
function aabbVisible(pl, bmin, bmax) {
  for (const p of pl) {
    const x = p[0] > 0 ? bmax[0] : bmin[0], y = p[1] > 0 ? bmax[1] : bmin[1], z = p[2] > 0 ? bmax[2] : bmin[2];
    if (p[0] * x + p[1] * y + p[2] * z + p[3] < 0) return false;
  }
  return true;
}

RN.init = function (canvas, opts = {}) {
  initGL(canvas);
  const o = Object.assign({ aw: 1920, ah: 872, ow: 1920, oh: 1080, shadowRes: 2048, bakeSize: 1024, bakeHalf: 3072 }, opts);
  RN.o = o; RN.AW = o.aw; RN.AH = o.ah; RN.OW = o.ow; RN.OH = o.oh;
  canvas.width = o.ow; canvas.height = o.oh;
  const P = RN.P = {};
  P.sky = new Prog('sky', VS_FULL, FS_SKY);
  P.terrain = new Prog('terrain', VS_TERRAIN, FS_TERRAIN);
  P.cloud = new Prog('cloud', VS_CLOUD, FS_CLOUD);
  P.depthT = new Prog('depthT', VS_DEPTH_TERRAIN, FS_DEPTH);
  P.copy = new Prog('copy', VS_FULL, FS_COPY);
  P.down = new Prog('down', VS_FULL, FS_DOWN);
  P.up = new Prog('up', VS_FULL, FS_UP);
  P.dof = new Prog('dof', VS_FULL, FS_DOF);
  P.god = new Prog('god', VS_FULL, FS_GOD);
  P.compose = new Prog('compose', VS_FULL, FS_COMPOSE);
  RN.emptyVAO = gl.createVertexArray();
  const w = o.aw, h = o.ah;
  RN.scene = mkFBO(w, h, { depth: true });
  RN.scene2 = mkFBO(w, h, {});
  RN.sceneCD = mkFBOShared(RN.scene2.tex, RN.scene.depth, w, h);
  RN.acc = mkFBO(w, h, {});
  RN.dofF = mkFBO(w, h, {});
  RN.shadow = mkFBO(o.shadowRes, o.shadowRes, { color: false, depth: 'shadow' });
  RN.bloom = []; let bw = w, bh = h;
  for (let i = 0; i < 6; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); RN.bloom.push({ d: mkFBO(bw, bh, {}), u: mkFBO(bw, bh, {}) }); }
  RN.god = mkFBO(w >> 2, h >> 2, {});
  // relief & nuages
  const t0 = performance.now();
  RN.terrain = []; let inner = 0;
  TERRAIN_LEVELS.forEach((lv, li) => {
    const tiles = buildTerrainLevel(lv, inner, 10, false).map(t => RN.uploadTile(t));
    RN.terrain.push(tiles); inner = lv.half;
  });
  RN.cloudT = []; inner = 0;
  const CL = [{ half: 600, step: 3 }, { half: 2400, step: 12 }, { half: 9600, step: 48 }, { half: 38400, step: 192 }];
  CL.forEach((lv, li) => {
    const tiles = buildTerrainLevel(lv, inner, 10, true).map(t => { t.bmin[1] = -60; t.bmax[1] = 60; return RN.uploadTile(t); });
    tiles.forEach(t => t.oct = [5, 5, 4, 3][li]);
    RN.cloudT.push(tiles); inner = lv.half;
  });
  const t1 = performance.now();
  const bake = bakeSunVisibility(o.bakeSize, o.bakeHalf);
  RN.bakeTex = mkTex(o.bakeSize, o.bakeSize, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, { data: bake, filter: gl.LINEAR });
  RN.bakeHalf = o.bakeHalf;
  RN.timing = { tiles: t1 - t0, bake: performance.now() - t1 };
  RN.objects = [];
  RN.frameNo = 0;
};
RN.uploadTile = function (t) {
  const vbo = mkBuf(t.vb), ibo = mkBuf(t.ib, gl.ELEMENT_ARRAY_BUFFER);
  const vao = mkVAO([[0, 3, gl.FLOAT, false, 16, 0], [1, 3, gl.BYTE, true, 16, 12]], vbo, ibo);
  return { vao, count: t.ib.length, bmin: t.bmin, bmax: t.bmax };
};

RN.setCommon = function (p, cam, S) {
  p.v('uCam', cam.eye).v('uSun', SUN).v('uSunCol', S.sunCol).f('uTime', S.time).f('uHaze', S.haze);
  p.tex('uShadow', 5, RN.shadow.depth).m('uShadowVP', S.shadowVP).f('uShadowRes', RN.o.shadowRes);
  p.tex('uBake', 6, RN.bakeTex).f('uBakeHalf', RN.bakeHalf);
};

RN.mark = function (n, fb) {
  if (!RN.prof) return;
  if (!RN.syncFBO) { RN.syncFBO = mkFBO(1, 1, { fmt: 'rgba8' }); }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb ? fb.fb : null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, RN.syncFBO.fb);
  if (fb) gl.blitFramebuffer(0, 0, 1, 1, 0, 0, 1, 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, RN.syncFBO.fb); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t = performance.now(); RN.profLog.push(n + ': ' + (t - RN.profT).toFixed(0)); RN.profT = t;
};
RN.camMatrices = function (cam, jx, jy) {
  const up = [Math.sin(cam.roll || 0), Math.cos(cam.roll || 0), 0];
  // roll autour de l'axe de visée
  const fwd = V3.norm(V3.sub(cam.target, cam.eye)); const rgt = V3.norm(V3.cross(fwd, [0, 1, 0]));
  const upv0 = V3.cross(rgt, fwd); const cr = Math.cos(cam.roll || 0), sr = Math.sin(cam.roll || 0);
  const upv = V3.add(V3.scale(upv0, cr), V3.scale(rgt, sr));
  const V = M4.lookAt(cam.eye, cam.target, upv);
  const Pm = M4.persp(cam.fov, RN.AW / RN.AH, cam.near || 0.15, cam.far || 80000);
  Pm[8] += (jx || 0) * 2 / RN.AW; Pm[9] += (jy || 0) * 2 / RN.AH;
  return { V, P: Pm, VP: M4.mul(Pm, V), fwd };
};

RN.shadowMatrix = function (focus, E) {
  const eye = V3.madd(focus, SUN, 320);
  const V = M4.lookAt(eye, focus, [0, 1, 0]);
  const hy = E * 0.22 + 30;
  const Pm = M4.ortho(-E, E, -hy, hy, 1, 700);
  return M4.mul(Pm, V);
};

RN.drawTerrain = function (prog, planes, levels) {
  for (let li = 0; li < RN.terrain.length; li++) {
    if (levels && li >= levels) break;
    for (const t of RN.terrain[li]) {
      if (planes && !aabbVisible(planes, t.bmin, t.bmax)) continue;
      gl.bindVertexArray(t.vao); gl.drawElements(gl.TRIANGLES, t.count, gl.UNSIGNED_INT, 0);
    }
  }
};

// S : état de la scène (temps, ombres, objets…)
RN.scenePass = function (cam, S, jx, jy) {
  const cm = RN.camMatrices(cam, jx, jy); RN.cm = cm;
  const planes = frustumPlanes(cm.VP);
  // ---- ombres ----
  const sVP = RN.shadowMatrix(S.shadowFocus, S.shadowE); S.shadowVP = sVP;
  bindFBO(RN.shadow); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.colorMask(false, false, false, false); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2.0);
  const sp = frustumPlanes(sVP);
  RN.P.depthT.use().m('uVP', sVP); RN.drawTerrain(RN.P.depthT, sp, 2);
  gl.disable(gl.CULL_FACE);
  for (const ob of RN.objects) if (ob.shadow) ob.shadow(sVP, S, sp);
  gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true);
  // ---- scène ----
  bindFBO(RN.scene); gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  const Pt = RN.P.terrain.use(); RN.setCommon(Pt, cam, S);
  Pt.m('uVP', cm.VP).v('uCarBox', S.carBox).v('uCarFwd', S.carFwd).v('uGlow', S.glow);
  RN.drawTerrain(Pt, planes);
  gl.disable(gl.CULL_FACE); RN.mark('terrain',RN.scene);
  for (const ob of RN.objects) if (ob.draw) ob.draw(cm, cam, S, planes);
  RN.mark('objects',RN.scene);
  // ciel (là où rien n'est dessiné)
  const Ps = RN.P.sky.use(); RN.setCommon(Ps, cam, S); Ps.m('uInvVP', M4.inv(cm.VP));
  gl.depthMask(false); gl.bindVertexArray(RN.emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true);
  RN.mark('sky',RN.scene);
  // ---- nuages (par dessus, épaisseur d'après le depth) ----
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, RN.scene.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, RN.scene2.fb);
  gl.blitFramebuffer(0, 0, RN.AW, RN.AH, 0, 0, RN.AW, RN.AH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  bindFBO(RN.scene2); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const Pc = RN.P.cloud.use(); RN.setCommon(Pc, cam, S);
  Pc.m('uVP', cm.VP).m('uInvVP', M4.inv(cm.VP)).v('uRes', [RN.AW, RN.AH]).f('uCloudY', W.cloudY).tex('uDepth', 7, RN.scene.depth).v('uGlow', S.glow2).v('uGlow2', S.gsh||[0,0,1,0]);
  for (const lv of RN.cloudT) for (const t of lv) {
    if (!aabbVisible(planes, t.bmin, t.bmax)) continue;
    Pc.i('uOct', t.oct); gl.bindVertexArray(t.vao); gl.drawElements(gl.TRIANGLES, t.count, gl.UNSIGNED_INT, 0);
  }
  RN.mark('clouds',RN.scene2);
  // ---- objets transparents / particules (test de profondeur de la scène) ----
  bindFBO(RN.sceneCD); gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
  for (const ob of RN.objects) if (ob.after) ob.after(cm, cam, S);
  gl.depthMask(true); gl.disable(gl.BLEND); RN.mark('after',RN.scene2);
};

RN.accumulate = function (w, first) {
  bindFBO(RN.acc); gl.disable(gl.DEPTH_TEST);
  if (first) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  RN.P.copy.use().tex('uTex', 0, RN.scene2.tex).f('uW', w); gl.bindVertexArray(RN.emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.BLEND);
};

RN.post = function (cam, S, P) {
  RN.mark('accum',RN.acc);
  const cm = RN.cm; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(RN.emptyVAO);
  const fs = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  let src = RN.acc;
  if (P.dof && cam.fstop) {
    bindFBO(RN.dofF);
    RN.P.dof.use().tex('uTex', 0, RN.acc.tex).tex('uDepth', 1, RN.scene.depth).v('uRes', [RN.AW, RN.AH])
      .f('uNear', cam.near || 0.15).f('uFar', cam.far || 80000).f('uFocus', cam.focus).f('uFocalMm', cam.focalMm).f('uFstop', cam.fstop).f('uMaxCoc', P.maxCoc || 16);
    fs(); src = RN.dofF;
  }
  // bloom
  let prev = src; const L = RN.bloom;
  for (let i = 0; i < L.length; i++) {
    bindFBO(L[i].d);
    RN.P.down.use().tex('uTex', 0, prev.tex).v('uTexel', [1 / prev.w, 1 / prev.h]).i('uFirst', i === 0 ? 1 : 0); fs(); prev = L[i].d;
  }
  let up = L[L.length - 1].d;
  const wts = [0.20, 0.22, 0.22, 0.2, 0.18, 0.16];
  for (let i = L.length - 2; i >= 0; i--) {
    bindFBO(L[i].u);
    RN.P.up.use().tex('uTex', 0, up.tex).tex('uPrev', 1, L[i].d.tex).v('uTexel', [1 / up.w, 1 / up.h]).f('uMix', 1.0); fs(); up = L[i].u;
  }
  // rayons
  const sunClip = (() => { const p = V3.madd(cam.eye, SUN, 50000); const v = M4.mul(cm.VP, new Float32Array([p[0], p[1], p[2], 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])); return null; })();
  const sc = (() => { const p = V3.madd(cam.eye, SUN, 50000); const m = cm.VP; const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return { uv: [x / w * 0.5 + 0.5, y / w * 0.5 + 0.5], w }; })();
  RN.sunUv = sc.uv; const facing = sc.w > 0;
  bindFBO(RN.god);
  RN.P.god.use().tex('uTex', 0, src.tex).tex('uDepth', 1, RN.scene.depth).v('uSun', sc.uv).f('uDecay', 0.965); fs();
  // composition finale
  bindFBO(null, RN.OW, RN.OH); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const pc = RN.P.compose.use();
  pc.tex('uTex', 0, src.tex).tex('uBloom', 1, L[0].u.tex).tex('uGod', 2, RN.god.tex).tex('uDepth', 3, RN.scene.depth)
    .v('uOut', [RN.OW, RN.OH]).v('uAct', [RN.AW, RN.AH]).f('uExposure', P.exposure).f('uFade', P.fade).f('uFrame', RN.frameNo)
    .f('uBloomAmt', P.bloom).f('uGodAmt', P.god).f('uGrain', P.grain).f('uVig', P.vig).v('uSunUv', sc.uv).f('uFlare', facing ? P.flare : 0).f('uAspect', RN.AW / RN.AH)
    .v('uTintLo', P.tintLo).v('uTintHi', P.tintHi).f('uSat', P.sat).f('uContrast', P.contrast);
  fs();
};
