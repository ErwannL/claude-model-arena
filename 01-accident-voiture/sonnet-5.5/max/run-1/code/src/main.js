// main.js — assemble le film ; expose window.film pour le pilotage (images fixes, rendu image par image)
(function (G) {
  const F = G.F;
  const canvas = document.getElementById('c');
  const params = new URLSearchParams(location.search);

  function readFlipped(R, w, h) {
    const gl = R.gl; const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return out;
  }
  function toPNG(out, w, h) {
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    c2.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.buffer), w, h), 0, 0);
    return c2.toDataURL('image/png');
  }
  function setSize(R, w, h) {
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    R.resize(w, h);
  }

  async function boot() {
    try {
      await F.Play.load();
      const R = F.R = new F.Renderer(canvas, { lite: params.has('lite') });
      const film = F.film = G.film = {
        R,
        // ── image du film à l'instant t (s) ───────────────────────────────────
        render(o) {
          const w = o.w, h = o.h, t = o.t;
          setSize(R, w, h);
          F.Film.setup(R, t);
          if (o.exp) R.exposure = +o.exp;
          const st = F.Film.carState(t);
          const shot = o.shot ? F.Shots.list.find(s => s.name === o.shot) : F.Film.shotAt(t);
          const c = shot.cam(t, st);
          if (o.cam) { const a = o.cam.split(',').map(Number); c.pos = [a[0], a[1], a[2]]; c.target = [a[3], a[4], a[5]]; c.fov = a[6]; }
          st.inside = !!shot.inside; st.showInterior = !!shot.inside;
          if (shot.inside) { // le porte-bonheur oscille
            const th1 = 0.14 * Math.sin(5.6 * t) + 0.05 * Math.sin(9.1 * t + 1), th2 = 0.09 * Math.sin(4.3 * t + 2);
            const pend = F.M.fromQuatPos(F.Q.mul(F.Q.axisAngle([0, 0, 1], th1), F.Q.axisAngle([1, 0, 0], th2)), [0, 0, 0]);
            st.charm = F.M.mul(st.model, F.M.mul(F.M.translate(0.30, 1.325, 0), pend));
          }
          const cam = R.makeCamera({ pos: c.pos, target: c.target, fov: c.fov, roll: c.roll || 0 });
          R.dbg = o.debug ? o.debug.split(',').map(Number) : null;
          const tau = F.Film.simTime(t);
          const scene = { car: st, t, tau, shot, c, cam, particles: o.particles !== '0', rail: o.rail !== '0' };
          if (R.rail) R.rail.update(tau);
          R.noShadow = !!o.noshadow;
          R.prepareShadows(scene);
          R.pointLight = st.plight || null;
          R.setGlobals(cam, t);
          R.drawScene(cam, scene);
          if (R.post) R.post(cam, scene); else R.present(R.exposure);
          return scene;
        },
        frame(o) { film.render(o); const w = o.w, h = o.h; return toPNG(readFlipped(R, w, h), w, h); },
        // rendu final : envoie l'image brute RGBA au serveur
        async capture(n, o) {
          film.render(o); const w = o.w, h = o.h; R.gl.finish();
          const px = readFlipped(R, w, h);
          const r = await fetch('/sink/frame/' + n, { method: 'POST', body: px });
          return r.ok;
        },
        // vue de débogage
        async still(o) {
          const w = o.w, h = o.h;
          setSize(R, w, h);
          const c = (o.cam || '0,500,60,-100,480,0,45').split(',').map(Number);
          const sunEl = (o.sun !== undefined ? +o.sun : 6) * F.deg;
          R.updateSky(sunEl);
          R.fog = { x: 5e-5, y: 1500, z: 0.9 }; R.mist = { y0: 150, H: 120, dens: 4e-4 }; R.cloud = { cover: 0.0, speed: 1, alt: 4200 };
          if (o.agl) { c[1] += F.World.height(c[0], c[2]); c[4] += F.World.height(c[3], c[5]); }
          const cam = R.makeCamera({ pos: [c[0], c[1], c[2]], target: [c[3], c[4], c[5]], fov: c[6], roll: 0 });
          R.dbg = o.debug ? o.debug.split(',').map(Number) : null;
          R.setGlobals(cam, o.t || 0);
          const scene = {};
          if (o.simt !== undefined) {
            const t = +o.simt; const pose = F.Play.car(t);
            const cs = (o.cs || '').split(',').map(Number);
            const st = F.CarState.fromPose(pose.q, pose.p, {});
            Object.assign(st, { brake: cs[0] || 0, hazard: cs[1] || 0, head: 1, dirt: 0.4, glass: [0, 0, 0], inside: false, showInterior: true, ground: pose.p[1], hidden: 0, spin: [0, 0, 0, 0], blur: [0, 0, 0, 0], dmg: [] });
            const wh = F.Play.wheel(t); if (wh) { st.hidden = 2; st.loose = F.M.fromQuatPos(wh.q, wh.p); }
            scene.car = st;
            if (o.follow) { const f = o.follow.split(',').map(Number); const tp = [pose.p[0], pose.p[1] + 0.8, pose.p[2]]; cam.pos = [tp[0] + f[0], tp[1] + f[1], tp[2] + f[2]]; const c2 = R.makeCamera({ pos: cam.pos, target: tp, fov: f[3] || 40, roll: 0 }); Object.assign(cam, c2); R.setGlobals(cam, o.t || 0); }
          } else if (o.car) {
            const a = o.car.split(',').map(Number); const pl = F.CarState.place(a[0], a[1], a[2] * F.deg);
            const cs = (o.cs || '').split(',').map(Number);
            const st = F.CarState.fromPose(pl.q, pl.p, { steer: (cs[8] || 0) * F.deg });
            Object.assign(st, { brake: cs[0] || 0, hazard: cs[1] || 0, head: cs[2] === undefined || isNaN(cs[2]) ? 1 : cs[2], dirt: cs[3] === undefined || isNaN(cs[3]) ? 0.4 : cs[3],
              glass: [cs[4] || 0, cs[5] || 0, cs[6] || 0], inside: !!cs[7], showInterior: true, ground: pl.ground, hidden: 0, spin: [0, 0, 0, 0], blur: [0, 0, 0, 0], dmg: [] });
            if (o.dmg) for (const s of o.dmg.split(';')) { const v = s.split(',').map(Number); st.dmg.push({ c: [v[0], v[1], v[2]], R: v[3], u: [v[4], v[5], v[6]], A: v[7] }); }
            scene.car = st;
          }
          const t0 = performance.now();
          R.drawScene(cam, scene);
          R.glh.gl.finish();
          const t1 = performance.now();
          R.present(o.exposure || 0.8);
          console.log(`still ${w}x${h}: scène ${(t1 - t0).toFixed(0)} ms, tuiles ${R.stats.tiles}, tris ${(R.stats.tris / 1e3).toFixed(0)}k`);
          return toPNG(readFlipped(R, w, h), w, h);
        }
      };
      G.__ready = true;
    } catch (e) { console.log('ERREUR boot: ' + e.message + '\n' + e.stack); G.__error = e.message + '\n' + e.stack; }
  }
  boot();
})(window);
