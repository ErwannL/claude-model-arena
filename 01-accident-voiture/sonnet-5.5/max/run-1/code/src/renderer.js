// ───────────────────────────────────────────────────────────────────────────
//  renderer.js — orchestration du rendu HDR : ciel, relief, route, … puis post-traitement.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, GL = F.GLSL, W = F.World;
  const SUN_AZ = (() => { const l = Math.hypot(-0.94, 0.34); return [-0.94 / l, 0.34 / l]; })();
  F.SUN_AZ = SUN_AZ;

  F.Renderer = class Renderer {
    constructor(canvas, opts = {}) {
      this.canvas = canvas; this.lite = !!opts.lite;
      this.glh = new F.GL(canvas);
      this.gl = this.glh.gl;
      this.w = canvas.width; this.h = canvas.height;
      this.ubo = new F.UBO(this.gl, 176);
      this.u = this.ubo.data;
      this.sunEl = 6 * F.deg;
      this.init();
    }

    init() {
      const gl = this.gl, glh = this.glh;
      // bruit blanc 256²
      const rnd = F.rng(20261217); const nd = new Uint8Array(256 * 256 * 4);
      for (let i = 0; i < nd.length; i++) nd[i] = (rnd() * 256) | 0;
      F.noiseTex = nd;
      F.lat = (x, z, c = 0) => {
        const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
        const g = (i, j) => nd[(((j & 255) << 8) + (i & 255)) * 4 + c] / 255;
        const a = g(ix, iz), b = g(ix + 1, iz), cc = g(ix, iz + 1), d = g(ix + 1, iz + 1);
        return (a + (b - a) * fx) * (1 - fz) + (cc + (d - cc) * fx) * fz;
      };
      this.noise = glh.tex2D(256, 256, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, nd, { filter: gl.LINEAR, wrap: gl.REPEAT });
      // LUT ciel
      this.lutW = 192; this.lutH = 96;
      this.lut = glh.target(this.lutW, this.lutH, { colors: [{ internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }] });
      gl.bindTexture(gl.TEXTURE_2D, this.lut.tex[0]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.lutData = new Float32Array(this.lutW * this.lutH * 4);
      // programmes
      this.pSkyLut = glh.program('skylut', GL.fsqVS, GL.skyLutFS);
      this.pSky = glh.program('sky', GL.fsqVS, GL.skyFS);
      this.pTerrain = glh.program('terrain', GL.terrainVS, GL.terrainFS);
      this.pRoad = glh.program('road', GL.roadVS, GL.roadFS);
      this.pBlit = glh.program('blit', GL.fsqVS, GL.blitFS);
      // cibles
      this.hdr = glh.target(this.w, this.h, { colors: [{ internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }], depth: true });
      this.SH0 = 2048; this.SH1 = 1024;
      this.sh0 = glh.shadowTarget(this.SH0); this.sh1 = glh.shadowTarget(this.SH1);
      this.carView = new F.CarView(this);
      // monde
      const t0 = performance.now();
      this.buildWorld();
      console.log('monde construit en', ((performance.now() - t0) / 1000).toFixed(1), 's');
    }

    resize(w, h) {
      if (w === this.w && h === this.h && this.hdr) return;
      const gl = this.gl, old = this.hdr;
      if (old) { gl.deleteFramebuffer(old.fbo); old.tex.forEach(t => gl.deleteTexture(t)); if (old.depth) gl.deleteTexture(old.depth); }
      this.w = w; this.h = h;
      this.hdr = this.glh.target(w, h, { colors: [{ internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }], depth: true });
      if (this.onResize) this.onResize(w, h);
    }

    buildWorld() {
      const glh = this.glh, gl = this.gl;
      const foci = [];
      const road = W.road;
      if (this.lite) {
        foci.push({ x: 0, z: 0, r: 60, minSize: 16, K: 0.30 }); foci.push({ x: 0, z: 0, r: 400, minSize: 64, K: 0.5 });
        this.terrain = F.Terrain.buildAll(glh, foci, { x: -28500, z: -12000, size: 32768, minSize: 16 });
        this.roadMesh = F.Terrain.buildRoadMesh(glh);
        this.horizon = { tex: glh.tex2D(1, 1, gl.R32F, gl.RED, gl.FLOAT, new Float32Array([-0.2]), { filter: gl.NEAREST }) };
        this.horDom = { x0: -1e6, z0: -1e6, w: 2e6, h: 2e6 };
        return;
      }
      // route entière : grain 2 m ; proche du lacet : 1 m ; zone de chute : 0,5 m
      let iA = 0; while (road.S[iA] < road.sDrawStart) iA++;
      let iB = iA; while (iB < road.N - 1 && road.S[iB] < road.sDrawEnd) iB++;
      for (let i = iA; i < iB; i += 24) foci.push({ x: road.P[i][0], z: road.P[i][1], r: 26, minSize: 128, K: 0.45 });
      for (let i = Math.max(iA, road.iEntry - 330); i < Math.min(iB, road.iEntry + 260); i += 12) foci.push({ x: road.P[i][0], z: road.P[i][1], r: 24, minSize: 64, K: 0.38 });
      for (let i = Math.max(iA, road.iEntry - 150); i < Math.min(iB, road.iEntry + 120); i += 8) foci.push({ x: road.P[i][0], z: road.P[i][1], r: 20, minSize: 32, K: 0.34 });
      foci.push({ x: -45, z: 70, r: 130, minSize: 16, K: 0.30 });
      foci.push({ x: 0, z: 0, r: 50, minSize: 16, K: 0.30 });
      foci.push({ x: 0, z: 0, r: 400, minSize: 128, K: 0.5 });
      this.terrain = F.Terrain.buildAll(glh, foci, { x: -28500, z: -12000, size: 32768, minSize: 16 });
      this.roadMesh = F.Terrain.buildRoadMesh(glh);
      // carte d'horizon
      const dom = { x0: -14000, z0: -3500, w: 19000, h: 13000, tw: 768, th: 526 };
      this.horizon = F.Terrain.buildHorizon(glh, dom, SUN_AZ);
      this.horDom = dom;
      this.rail = new F.Rail(this);
      this.particles = new F.Particles(this);
    }

    // ── ciel + ambiance pour une élévation de soleil donnée ──────────────────
    updateSky(sunEl) {
      const gl = this.gl, glh = this.glh;
      this.sunEl = sunEl;
      const E = 20;
      glh.setTargets(this.lut); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      glh.use(this.pSkyLut); gl.uniform4f(this.pSkyLut.u.uAtmo, sunEl, 520, E, 0);
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo.buf);
      glh.fsq();
      gl.bindTexture(gl.TEXTURE_2D, this.lut.tex[0]); gl.generateMipmap(gl.TEXTURE_2D);
      gl.readPixels(0, 0, this.lutW, this.lutH, gl.RGBA, gl.FLOAT, this.lutData);
      F.Atmo.setLUT(this.lutData, this.lutW, this.lutH);
      const T = F.Atmo.sunTrans(sunEl, 520);
      this.sunDir = [Math.cos(sunEl) * SUN_AZ[0], Math.sin(sunEl), Math.cos(sunEl) * SUN_AZ[1]];
      const k = E / Math.PI;
      this.sunCol = [T[0] * k, T[1] * k, T[2] * k];
      this.amb = F.Atmo.ambientCube(this.sunDir, this.sunCol);
    }

    // ── remplit l'UBO global ─────────────────────────────────────────────────
    setGlobals(cam, time) {
      const u = this.u; let o = 0;
      const put = (a) => { for (let i = 0; i < a.length; i++) u[o + i] = a[i]; o += a.length; };
      put(cam.view); put(cam.proj); put(cam.viewProj); put(cam.invViewProj);
      put([cam.pos[0], cam.pos[1], cam.pos[2], time]);
      put([this.sunDir[0], this.sunDir[1], this.sunDir[2], this.sunEl]);
      const vis = F.smoothstep(-0.02, 0.0, this.sunEl); // coupe la lumière directe quand le soleil passe sous l'horizon
      put([this.sunCol[0], this.sunCol[1], this.sunCol[2], vis]);
      for (let f = 0; f < 6; f++) put([this.amb[f][0], this.amb[f][1], this.amb[f][2], 0]);
      put([this.fog.x, this.fog.y, this.fog.z, 0]);
      put([this.w, this.h, 1 / this.w, 1 / this.h]);
      put([this.exposure || 1, this.seed || 0, this.dirt || 0, 0.1]);
      const d = this.horDom; put([d.x0, d.z0, 1 / d.w, 1 / d.h]);
      put([this.mist.y0, this.mist.H, this.mist.dens, 0]);
      const sh = this.shadowInfo || {};
      put(sh.m0 || F.M.id()); put(sh.m1 || F.M.id());
      put([1 / this.SH0, sh.b0 || 0.0002, sh.on0 ? 1 : 0, 0, 1 / this.SH1, sh.b1 || 0.0001, sh.on1 ? 1 : 0, 0]);
      const pl = this.pointLight || { pos: [0, -1e4, 0], I: 0, col: [1, 0.5, 0.1] };
      put([pl.pos[0], pl.pos[1], pl.pos[2], pl.I]); put([pl.col[0], pl.col[1], pl.col[2], 0]);
      this.ubo.upload();
    }

    bindCommon(prog) {
      const gl = this.gl, glh = this.glh;
      glh.use(prog);
      const u = prog.u;
      if (u.uNoise) { glh.bindTex(0, this.noise); gl.uniform1i(u.uNoise, 0); }
      if (u.uSkyLUT) { glh.bindTex(1, this.lut.tex[0]); gl.uniform1i(u.uSkyLUT, 1); }
      if (u.uHorTex) { glh.bindTex(2, this.horizon.tex); gl.uniform1i(u.uHorTex, 2); }
      if (u.uShadow0) { glh.bindTex(3, this.sh0.depth); gl.uniform1i(u.uShadow0, 3); }
      if (u.uShadow1) { glh.bindTex(4, this.sh1.depth); gl.uniform1i(u.uShadow1, 4); }
    }

    // ── caméra → matrices ─────────────────────────────────────────────────────
    makeCamera(c, jx = 0, jy = 0) {
      const aspect = this.w / this.h;
      const view = F.M.lookAt(c.pos, c.target, [0, 1, 0], c.roll || 0);
      const proj = F.M.perspRevInf(c.fov * F.deg, aspect, c.near || 0.1, jx * 2 / this.w, jy * 2 / this.h);
      const viewProj = F.M.mul(proj, view);
      return { pos: c.pos, view, proj, viewProj, invViewProj: F.M.invert(viewProj), fov: c.fov, planes: this.frustum(viewProj) };
    }
    frustum(m) {
      const r = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]];
      const r0 = r(0), r1 = r(1), r2 = r(2), r3 = r(3);
      const add = (a, b, s) => a.map((v, i) => v + s * b[i]);
      return [add(r3, r0, 1), add(r3, r0, -1), add(r3, r1, 1), add(r3, r1, -1), add(r3, r2, -1)];
    }
    aabbVisible(planes, mn, mx) {
      for (const p of planes) {
        const x = p[0] >= 0 ? mx[0] : mn[0], y = p[1] >= 0 ? mx[1] : mn[1], z = p[2] >= 0 ? mx[2] : mn[2];
        if (p[0] * x + p[1] * y + p[2] * z + p[3] < 0) return false;
      }
      return true;
    }

    // ── cartes d'ombres : 0 = décor fixe (glissière), 1 = voiture ──────────────────────────────────────
    fitShadow(pts, margin, dist) { // boîte englobante des points dans le repère de la lumière
      const L = this.sunDir; const cen = [0, 0, 0]; for (const p of pts) { cen[0] += p[0]; cen[1] += p[1]; cen[2] += p[2]; } cen[0] /= pts.length; cen[1] /= pts.length; cen[2] /= pts.length;
      const eye = [cen[0] + L[0] * dist, cen[1] + L[1] * dist, cen[2] + L[2] * dist];
      const view = F.M.lookAt(eye, cen, [0, 1, 0]);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) { const q = F.M.transformPoint(view, p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      x0 -= margin; x1 += margin; y0 -= margin; y1 += margin;
      const n = 1, f = 2 * dist;
      const proj = [2 / (x1 - x0), 0, 0, 0, 0, 2 / (y1 - y0), 0, 0, 0, 0, -1 / (f - n), 0, -(x1 + x0) / (x1 - x0), -(y1 + y0) / (y1 - y0), -n / (f - n), 1];
      const vp = F.M.mul(proj, view);
      const bias = [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 1];
      return { vp, samp: F.M.mul(bias, vp), range: f - n, w: x1 - x0, h: y1 - y0 };
    }
    prepareShadows(scene) {
      const gl = this.gl, glh = this.glh;
      const info = this.shadowInfo = { on0: false, on1: false };
      if (this.lite || this.sunEl < -0.015 || (this.noShadow)) return;
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.clearDepth(1); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, 3.0);
      // carte 0 : glissière (toujours la même emprise)
      if (this.rail && scene.rail !== false) {
        if (!this._fit0) this._fit0 = this.fitShadow(this.rail.pts, 3.0, 250);
        const f0 = this._fit0 = this.fitShadow(this.rail.pts, 3.0, 250);
        glh.setTargets(this.sh0); gl.clear(gl.DEPTH_BUFFER_BIT);
        this.rail.drawShadow(f0.vp);
        info.m0 = f0.samp; info.on0 = true; info.b0 = 0.08 / f0.range;
      }
      // carte 1 : voiture (boule de 4,5 m autour de son centre)
      const car = scene.car;
      if (car) {
        const c = [car.model[12], car.model[13] + 0.6, car.model[14]], r = 4.2;
        const pts = []; for (const dx of [-r, r]) for (const dy of [-r, r]) for (const dz of [-r, r]) pts.push([c[0] + dx, c[1] + dy, c[2] + dz]);
        const f1 = this.fitShadow([c], r, 200);
        glh.setTargets(this.sh1); gl.clear(gl.DEPTH_BUFFER_BIT);
        this.carView.drawShadow(car, f1.vp);
        info.m1 = f1.samp; info.on1 = true; info.b1 = 0.04 / f1.range;
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // ── une passe de scène complète dans la cible HDR ─────────────────────────
    drawScene(cam, scene = {}) {
      const gl = this.gl, glh = this.glh;
      glh.setTargets(this.hdr);
      gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.clearDepth(0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);
      this.stats = { tiles: 0, tris: 0 };
      // relief
      this.bindCommon(this.pTerrain);
      gl.uniform4f(this.pTerrain.u.uDbg, this.dbg ? this.dbg[0] : 0, 0, 0, 0);
      gl.disable(gl.CULL_FACE);
      const tr = this.terrain;
      for (const t of tr.tiles) {
        if (!this.aabbVisible(cam.planes, [t.x0, t.minY, t.z0], [t.x0 + t.s, t.maxY, t.z0 + t.s])) continue;
        gl.bindVertexArray(t.vao); gl.drawElements(gl.TRIANGLES, tr.indexCount, gl.UNSIGNED_SHORT, 0);
        this.stats.tiles++; this.stats.tris += tr.indexCount / 3;
      }
      // route
      this.bindCommon(this.pRoad);
      gl.uniform1f(this.pRoad.u.uHalfW, W.HALF_W);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2);
      gl.bindVertexArray(this.roadMesh.vao); gl.drawElements(gl.TRIANGLES, this.roadMesh.count, this.roadMesh.type, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      // glissière
      if (this.rail && scene.rail !== false) this.rail.draw();
      // voiture
      const car = scene.car;
      if (car) this.carView.draw(car, car.inside ? 1 : 0);
      // ciel (là où la profondeur est restée à 0)
      this.bindCommon(this.pSky);
      gl.uniform4f(this.pSky.u.uCloud, this.cloud.cover, this.cloud.speed, this.cloud.alt, 0);
      gl.depthFunc(gl.EQUAL); gl.depthMask(false);
      glh.fsq();
      gl.depthFunc(gl.GREATER); gl.depthMask(true);
      // vitres (mélange) quand la caméra est dans l'habitacle
      if (car && car.inside) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        this.carView.draw(car, 2);
        gl.disable(gl.BLEND); gl.depthMask(true);
      }
      // particules (poussière, fumée, étincelles, éclats)
      if (this.particles && scene.tau !== undefined && scene.particles !== false) this.particles.draw(cam, scene.tau);
    }

    // ── affichage à l'écran (tonemap provisoire) ──────────────────────────────
    present(exposure = 1) {
      const gl = this.gl, glh = this.glh;
      glh.setTargets(null); gl.viewport(0, 0, this.w, this.h); gl.disable(gl.DEPTH_TEST);
      glh.use(this.pBlit); glh.bindTex(0, this.hdr.tex[0]); gl.uniform1i(this.pBlit.u.uTex, 0); gl.uniform1f(this.pBlit.u.uExposure, exposure);
      glh.fsq();
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
