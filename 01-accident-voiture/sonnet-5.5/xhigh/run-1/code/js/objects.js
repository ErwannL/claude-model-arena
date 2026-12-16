'use strict';
/* ===== Objets de la scène : voiture, rambarde ===== */
const CarObj = {
  init() {
    this.pDepth = new Prog('carDepth', VS_CAR_DEPTH, FS_DEPTH);
    this.p = new Prog('car', VS_CAR, FS_CAR);
    const body = mergeMeshes([buildCarBody(), buildEllipsoid([0.50, 0.99, 0.905], [0.075, 0.062, 0.055], 1), buildEllipsoid([0.50, 0.99, -0.905], [0.075, 0.062, 0.055], 1)]);
    const wheel = buildWheel();
    const mk = m => { const vbo = mkBuf(m.vb), ibo = mkBuf(m.ib, gl.ELEMENT_ARRAY_BUFFER); return { vao: mkVAO([[0, 3, gl.FLOAT, false, 28, 0], [1, 3, gl.FLOAT, false, 28, 12], [2, 1, gl.FLOAT, false, 28, 24]], vbo, ibo), n: m.ib.length }; };
    this.body = mk(body); this.wheel = mk(wheel);
    const wl = [[CAR.axleF, 1], [CAR.axleF, -1], [CAR.axleR, 1], [CAR.axleR, -1]];
    this.wheelPos = wl;
  },
  mats(c) { // matrices des roues à partir de l'état
    const out = [];
    for (let i = 0; i < 4; i++) {
      const w = c.wheels[i]; if (!w) { out.push(null); continue; }
      let M;
      if (w.free) M = w.free;   // roue arrachée : matrice monde
      else {
        const [x, side] = this.wheelPos[i];
        let m = M4.mul(c.M, M4.trans([x, CAR.wheelR + (w.susp || 0), side * CAR.trackHalf]));
        if (i < 2) m = M4.mul(m, M4.rotY(-(c.steer || 0)));
        m = M4.mul(m, M4.rotZ(-w.spin));
        if (side < 0) m = M4.mul(m, M4.scl([1, 1, -1]));
        M = m;
      }
      out.push(M);
    }
    return out;
  },
  shadow(sVP, S) {
    const c = S.car; if (!c) return;
    this.pDepth.use().m('uVP', sVP);
    this.pDepth.m('uModel', c.M); gl.bindVertexArray(this.body.vao); gl.drawElements(gl.TRIANGLES, this.body.n, gl.UNSIGNED_INT, 0);
    const wm = this.mats(c); gl.bindVertexArray(this.wheel.vao);
    for (const M of wm) if (M) { this.pDepth.m('uModel', M); gl.drawElements(gl.TRIANGLES, this.wheel.n, gl.UNSIGNED_INT, 0); }
  },
  draw(cm, cam, S) {
    const c = S.car; if (!c) return;
    const p = this.p.use(); RN.setCommon(p, cam, S);
    p.m('uVP', cm.VP).v('uPaint', c.paint || [0.50, 0.018, 0.016]).f('uHead', c.head).f('uTail', c.tail).f('uGlassBreak', c.glassBreak || 0).f('uWet', 0);
    const dent = new Float32Array(24), dentP = new Float32Array(24);
    (c.dents || []).slice(0, 6).forEach((d, i) => { dent.set([d[0], d[1], d[2], d[3]], i * 4); dentP[i * 4] = d[4]; });
    p.v4a('uDent', dent).v4a('uDentP', dentP);
    p.m('uModel', c.M).f('uPart', 0).f('uUseDent', c.dents && c.dents.length ? 1 : 0);
    gl.bindVertexArray(this.body.vao); gl.drawElements(gl.TRIANGLES, this.body.n, gl.UNSIGNED_INT, 0);
    p.f('uPart', 1).f('uUseDent', 0).v('uPaint', [0, c.groundY || 0, 0]);
    const wm = this.mats(c); gl.bindVertexArray(this.wheel.vao);
    for (const M of wm) if (M) { p.m('uModel', M); gl.drawElements(gl.TRIANGLES, this.wheel.n, gl.UNSIGNED_INT, 0); }
  },
};
const RailObj = {
  init() {
    this.p = new Prog('rail', VS_RAIL, FS_RAIL);
    this.pD = new Prog('railD', VS_RAIL, FS_DEPTH);
    const m = buildRails(-Math.PI, Math.PI);
    const vbo = mkBuf(m.vb), ibo = mkBuf(m.ib, gl.ELEMENT_ARRAY_BUFFER);
    this.vao = mkVAO([[0, 3, gl.FLOAT, false, 40, 0], [1, 3, gl.FLOAT, false, 40, 12], [2, 1, gl.FLOAT, false, 40, 24], [3, 2, gl.FLOAT, false, 40, 28]], vbo, ibo);
    this.n = m.ib.length;
  },
  shadow(sVP, S) {
    const b = S.rail || [0, 0, 8, 0];
    this.pD.use().m('uVP', sVP).v('uBreak', b).v('uBreak2', [0, 0, 0, 0]);
    gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_INT, 0);
  },
  draw(cm, cam, S) {
    const p = this.p.use(); RN.setCommon(p, cam, S);
    p.m('uVP', cm.VP).v('uBreak', S.rail || [0, 0, 8, 0]).v('uBreak2', [0, 0, 0, 0]);
    gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_INT, 0);
  },
};
