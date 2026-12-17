// ───────────────────────────────────────────────────────────────────────────
//  carview.js — envoi de la voiture, des roues et de l'habitacle au GPU.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F, GL = F.GLSL;

  F.CarView = class CarView {
    constructor(R) {
      this.R = R; const glh = R.glh, gl = R.gl;
      const t0 = performance.now();
      this.meshes = F.Car.build();
      this.prog = glh.program('car', GL.carVS, GL.carFS);
      this.shadowProg = glh.program('carShadow', GL.carShadowVS, GL.depthFS);
      this.vaos = {};
      for (const k of ['body', 'wheel', 'interior', 'driver', 'charm']) {
        const m = this.meshes[k]; const inter = new Float32Array(m.nv * 6);
        for (let i = 0; i < m.nv; i++) { inter.set(m.pos.subarray(i * 3, i * 3 + 3), i * 6); inter.set(m.nrm.subarray(i * 3, i * 3 + 3), i * 6 + 3); }
        const vbo = glh.buffer(inter), ibo = glh.buffer(m.idx, gl.ELEMENT_ARRAY_BUFFER);
        this.vaos[k] = { vao: glh.vao(vbo, [{ loc: 0, size: 3, offset: 0 }, { loc: 1, size: 3, offset: 12 }], 24, ibo), count: m.idx.length };
      }
      this.dA = new Float32Array(48); this.dB = new Float32Array(48);
      console.log('voiture : maillages en', (performance.now() - t0).toFixed(0), 'ms,', this.meshes.body.nt, 'triangles carrosserie');
    }

    // st : { model, wheelM[4], spin[4], blur[4], hidden, dmg[], brake, hazard, head, glass[4], dirt, ground, inside, showInterior, brokenLight, charm }
    draw(st, pass = 0) {
      const R = this.R, gl = R.gl, glh = R.glh, u = this.prog.u, V = this.vaos;
      R.bindCommon(this.prog);
      gl.uniform1i(u.uPass, pass);
      gl.uniform4f(u.uCarA, st.brake || 0, st.hazard || 0, st.head === undefined ? 1 : st.head, 0);
      gl.uniform4f(u.uGlass, st.glass ? st.glass[0] : 0, st.glass ? st.glass[1] : 0, st.glass ? st.glass[2] : 0, 0);
      gl.uniform4f(u.uCarC, st.ground || 0, 0, 0, 0);
      gl.uniform4f(u.uBrk, st.deadHead || 0, 0, 0, 0);
      const n = Math.min(12, st.dmg ? st.dmg.length : 0);
      for (let i = 0; i < n; i++) {
        const d = st.dmg[i];
        this.dA.set([d.c[0], d.c[1], d.c[2], d.R], i * 4); this.dB.set([d.u[0], d.u[1], d.u[2], d.A], i * 4);
      }
      gl.uniform4fv(u.uDmgA, this.dA); gl.uniform4fv(u.uDmgB, this.dB); gl.uniform1i(u.uDmgN, n);
      const inside = st.inside ? 1 : 0;
      gl.uniform4f(u.uCarB, st.dirt || 0, 0, 0, inside);
      if (st.inside) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
      const draw = (k) => { gl.bindVertexArray(V[k].vao); gl.drawElements(gl.TRIANGLES, V[k].count, gl.UNSIGNED_INT, 0); R.stats.tris += V[k].count / 3; };
      // carrosserie
      gl.uniformMatrix4fv(u.uModel, false, st.model); gl.uniform1i(u.uPart, 0); draw('body');
      // intérieur
      if (st.showInterior) {
        gl.uniform1i(u.uDmgN, 0);
        gl.uniform1i(u.uPart, 2); draw('interior');
        gl.uniform1i(u.uPart, 3); draw('driver');
        if (st.charm) { gl.uniformMatrix4fv(u.uModel, false, st.charm); gl.uniform1i(u.uPart, 4); draw('charm'); }
      }
      // roues
      gl.uniform1i(u.uDmgN, 0); gl.uniform1i(u.uPart, 1);
      gl.enable(gl.CULL_FACE);
      for (let i = 0; i < 4; i++) {
        if (st.hidden & (1 << i)) continue;
        gl.uniformMatrix4fv(u.uModel, false, st.wheelM[i]);
        gl.uniform4f(u.uCarB, st.dirt || 0, st.spin ? st.spin[i] : 0, st.blur ? st.blur[i] : 0, inside);
        draw('wheel');
      }
      // roue détachée (corps séparé)
      if (st.loose) {
        gl.uniformMatrix4fv(u.uModel, false, st.loose); gl.uniform4f(u.uCarB, st.dirt || 0, st.looseSpin || 0, st.looseBlur || 0, inside); draw('wheel');
      }
      gl.bindVertexArray(null);
    }
  };

  F.CarView.prototype.drawShadow = function (st, lightVP) {
    const R = this.R, gl = R.gl, glh = R.glh, u = this.shadowProg.u, V = this.vaos;
    glh.use(this.shadowProg); gl.uniformMatrix4fv(u.uLightVP, false, lightVP);
    const draw = (k) => { gl.bindVertexArray(V[k].vao); gl.drawElements(gl.TRIANGLES, V[k].count, gl.UNSIGNED_INT, 0); };
    gl.uniformMatrix4fv(u.uModel, false, st.model); draw('body');
    for (let i = 0; i < 4; i++) { if (st.hidden & (1 << i)) continue; gl.uniformMatrix4fv(u.uModel, false, st.wheelM[i]); draw('wheel'); }
    if (st.loose) { gl.uniformMatrix4fv(u.uModel, false, st.loose); draw('wheel'); }
    gl.bindVertexArray(null);
  };

  // ── états de voiture ────────────────────────────────────────────────────────
  F.CarState = {
    // pose posée sur le terrain : (x,z), cap (rad, 0 = +x, π/2 = nord = −z)
    place(x, z, yaw, o = {}) {
      const W = F.World, V = F.V;
      const f = [Math.cos(yaw), 0, -Math.sin(yaw)];
      // plan moyen sous les quatre roues
      const C = F.Car; const r0 = V.norm(V.cross(f, [0, 1, 0]));
      const P = (a, b) => { const px = x + f[0] * a + r0[0] * b, pz = z + f[2] * a + r0[2] * b; return [px, W.height(px, pz), pz]; };
      const fl = P(C.AX_F, -C.TRACK), fr = P(C.AX_F, C.TRACK), rl = P(C.AX_R, -C.TRACK), rr = P(C.AX_R, C.TRACK);
      const yAvg = (fl[1] + fr[1] + rl[1] + rr[1]) / 4;
      const fwd = V.norm(V.sub(V.mul(V.add(fl, fr), 0.5), V.mul(V.add(rl, rr), 0.5)));
      const rgt = V.norm(V.sub(V.mul(V.add(fr, rr), 0.5), V.mul(V.add(fl, rl), 0.5)));
      const up = V.norm(V.cross(rgt, fwd)); // z × x = y
      const fwd2 = V.norm(V.cross(up, rgt));
      const q = F.Q.fromAxes(fwd2, up, rgt);
      return { q, p: [x, yAvg + (o.lift || 0), z], ground: yAvg };
    },
    // matrices du corps et des roues à partir d'une pose (q, p) et des angles de roue
    fromPose(q, p, o = {}) {
      const model = F.M.fromQuatPos(q, p);
      const wm = [];
      const steer = o.steer || 0;
      const C = F.Car;
      const spots = [[C.AX_F, -C.TRACK], [C.AX_F, C.TRACK], [C.AX_R, -C.TRACK], [C.AX_R, C.TRACK]];
      for (let i = 0; i < 4; i++) {
        let m = F.M.translate(spots[i][0], C.WR, spots[i][1] * (1.0));
        if (i < 2 && steer) m = F.M.mul(m, F.M.fromQuatPos(F.Q.axisAngle([0, 1, 0], steer), [0, 0, 0]));
        if (o.wheelQ && o.wheelQ[i]) m = F.M.mul(m, F.M.fromQuatPos(o.wheelQ[i], [0, 0, 0]));
        wm.push(F.M.mul(model, m));
      }
      return { model, wheelM: wm };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
