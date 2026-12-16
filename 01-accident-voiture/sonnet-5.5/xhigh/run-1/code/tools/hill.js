require('./load.js')(['util.js', 'world.js']);
const fs = require('fs');
const S = 900, half = +process.argv[2] || 1500; const out = Buffer.alloc(S * S * 3);
const step = 2 * half / S;
const hs = [];
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) hs.push(H(-half + i * step, -half + j * step));
for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) {
  const h = hs[j * S + i], dx = (hs[j * S + i + 1] - hs[j * S + i - 1]) / (2 * step), dz = (hs[(j + 1) * S + i] - hs[(j - 1) * S + i]) / (2 * step);
  const n = V3.norm([-dx, 1, -dz]); let l = Math.max(0.05, V3.dot(n, SUN)) ; l = Math.pow(l, 0.6);
  let r, g, b;
  if (h < 0) { r = 150; g = 170; b = 210; } else { const c = 255 * l * (0.5 + 0.5 * clamp(h / 600, 0, 1)); r = c; g = c * 0.95; b = c * 0.9; }
  // route
  const x = -half + i * step, z = -half + j * step; const th = Math.atan2(z, x), s = roadR(th) - Math.hypot(x, z);
  if (Math.abs(s) < 4) { r = 255; g = 40; b = 40; }
  const o = (j * S + i) * 3; out[o] = r; out[o + 1] = g; out[o + 2] = b;
}
fs.writeFileSync('/tmp/hill.ppm', Buffer.concat([Buffer.from(`P6\n${S} ${S}\n255\n`), out]));
