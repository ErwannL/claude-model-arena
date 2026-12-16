// Exporte les courbes utiles à la bande son (distance caméra-voiture, vitesse, événements) en temps de film.
require('./load.js')(['util.js', 'world.js', 'shaders.js', 'geom.js', 'sim.js', 'particles.js', 'film.js']);
global.RN = { AW: 1920, AH: 872 };
function roadHeading(th) { const e = 1e-3, a = roadXZ(th, -1.75), b = roadXZ(th - e, -1.75); return Math.atan2(b[1] - a[1], b[0] - a[0]); }
global.roadHeading = roadHeading;
Film.init();
const R = 120, out = { fps: R, dur: 30, dist: [], vr: [], speed: [], rate: [], height: [], shot: [], pan: [], ev: [] };
let prev = null;
for (let i = 0; i <= 30 * R; i++) {
  const T = i / R; const ts = Film.simTime(T); const st = Sim.at(ts); const cam = Film.camera(T, {});
  const d = V3.len(V3.sub(st.pos, cam.eye)); out.dist.push(+d.toFixed(2));
  const st2 = Sim.at(ts + 0.01); out.speed.push(+(V3.len(V3.sub(st2.pos, st.pos)) / 0.01).toFixed(2));
  { const f = V3.norm(V3.sub(cam.target, cam.eye)); const r = V3.norm([f[2], 0, -f[0]]); const dv = V3.norm(V3.sub(st.pos, cam.eye)); out.pan.push(+clamp(V3.dot(dv, r) * 2.2, -0.85, 0.85).toFixed(3)); }
  out.height.push(+(st.pos[1]).toFixed(1)); out.shot.push(Film.shotAt(T).name);
  out.rate.push(+(Film.rate(ts)).toFixed(3));
}
for (let i = 0; i <= 30 * R; i++) { const a = out.dist[Math.max(0, i - 1)], b = out.dist[Math.min(30 * R, i + 1)]; out.vr.push(+((b - a) / (2 / R)).toFixed(2)); }
for (const e of Sim.events) out.ev.push({ kind: e.kind, T: +Film.filmTime(e.t).toFixed(3), ts: +e.t.toFixed(3), y: e.pos ? +e.pos[1].toFixed(1) : null, imp: e.imp || e.v || e.strength || null });
out.glassT = +Film.filmTime(Sim.glassT).toFixed(3); out.tHit = +Film.filmTime(Sim.tHit).toFixed(3); out.tIce = +Film.filmTime(Sim.P.tIce).toFixed(3); out.tCloud = +Film.filmTime(Sim.tCloud).toFixed(3);
require('fs').writeFileSync(process.argv[2] || '/tmp/audio_events.json', JSON.stringify(out));
console.log('ok', out.ev.length, 'events', 'glass', out.glassT, 'hit', out.tHit, 'ice', out.tIce, 'cloud', out.tCloud);
console.log('dist@0,5,7,9,12,14:', [0, 5, 7, 9, 12, 14].map(t => out.dist[t * R]).join(' '), 'speed@0,9,13:', [0, 9, 13].map(t => out.speed[t * R]).join(' '));
