// profil de la ligne de crête vue depuis un point : élévation maximale du relief par azimut
import * as W from '../src/world.js';
const [cx, cy, cz] = (process.argv[2] || '30,-2,-10').split(',').map(Number);
const a0 = +(process.argv[3] || 0), a1 = +(process.argv[4] || 120), da = +(process.argv[5] || 4);
for (let az = a0; az <= a1; az += da) {
  const a = az * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);
  let best = -90, bd = 0, by = 0;
  for (let r = 200; r < 16000; r += (r < 2000 ? 20 : 60)) {
    const px = cx + dx * r, pz = cz + dz * r;
    if (px < -5200 || px > 11500 || pz < -9000 || pz > 9000) break;   // hors du maillage lointain
    const y = W.height(px, pz);
    const el = Math.atan2(y - cy, r) * 180 / Math.PI;
    if (el > best) { best = el; bd = r; by = y; }
  }
  console.log(`az ${String(az).padStart(4)}  el ${best.toFixed(2).padStart(6)}°  à ${String(bd).padStart(6)} m  (y=${by.toFixed(0)})`);
}
