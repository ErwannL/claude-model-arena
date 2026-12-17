// Title card typography, drawn from a hand-built monoline geometric alphabet (no font files).
// Glyph space: x to the right, y up, baseline 0, cap height 1.

const arc = (cx, cy, r, a0, a1, n = 24) => {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * (i / n)) * Math.PI / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
};
const G = {
  A: { w: 0.72, s: [[[0, 0], [0.36, 1], [0.72, 0]], [[0.13, 0.32], [0.59, 0.32]]] },
  B: { w: 0.6, s: [[[0, 0], [0, 1], [0.32, 1], ...arc(0.32, 0.755, 0.245, 90, -90), [0, 0.51]], [[0, 0.51], [0.35, 0.51], ...arc(0.35, 0.255, 0.255, 90, -90), [0, 0]]] },
  C: { w: 0.9, s: [arc(0.5, 0.5, 0.5, 42, 318, 40)] },
  D: { w: 0.8, s: [[[0, 0], [0, 1], [0.3, 1], ...arc(0.3, 0.5, 0.5, 90, -90, 32), [0, 0]]] },
  E: { w: 0.55, s: [[[0.55, 1], [0, 1], [0, 0], [0.55, 0]], [[0, 0.5], [0.46, 0.5]]] },
  H: { w: 0.66, s: [[[0, 0], [0, 1]], [[0.66, 0], [0.66, 1]], [[0, 0.5], [0.66, 0.5]]] },
  I: { w: 0.0, s: [[[0, 0], [0, 1]]] },
  L: { w: 0.5, s: [[[0, 1], [0, 0], [0.5, 0]]] },
  M: { w: 0.84, s: [[[0, 0], [0, 1], [0.42, 0.12], [0.84, 1], [0.84, 0]]] },
  N: { w: 0.68, s: [[[0, 0], [0, 1], [0.68, 0], [0.68, 1]]] },
  O: { w: 1.0, s: [arc(0.5, 0.5, 0.5, 0, 360, 48)] },
  P: { w: 0.58, s: [[[0, 0], [0, 1], [0.33, 1], ...arc(0.33, 0.75, 0.25, 90, -90), [0, 0.5]]] },
  R: { w: 0.6, s: [[[0, 0], [0, 1], [0.33, 1], ...arc(0.33, 0.75, 0.25, 90, -90), [0, 0.5]], [[0.28, 0.5], [0.6, 0]]] },
  S: { w: 0.58, s: [[...arc(0.29, 0.75, 0.25, 25, 270, 20), ...arc(0.29, 0.25, 0.25, 90, -155, 20)]] },
  T: { w: 0.62, s: [[[0, 1], [0.62, 1]], [[0.31, 1], [0.31, 0]]] },
  U: { w: 0.64, s: [[[0, 1], [0, 0.32], ...arc(0.32, 0.32, 0.32, 180, 360), [0.64, 1]]] },
  V: { w: 0.72, s: [[[0, 1], [0.36, 0], [0.72, 1]]] },
  '1': { w: 0.3, s: [[[0.02, 0.78], [0.26, 1], [0.26, 0]]] },
  '2': { w: 0.6, s: [[...arc(0.3, 0.7, 0.29, 165, -30, 20), [0.02, 0], [0.62, 0]]] },
  '.': { w: 0.06, dot: [0.03, 0.03] },
  ' ': { w: 0.42, s: [] },
};
G['É'] = { w: G.E.w, s: [...G.E.s, [[0.22, 1.16], [0.40, 1.32]]] };
G['È'] = { w: G.E.w, s: [...G.E.s, [[0.16, 1.32], [0.34, 1.16]]] };

function measure(text, size, track) {
  let w = 0;
  for (const ch of text) { const g = G[ch] || G[' ']; w += g.w * size + track * size; }
  return w - track * size;
}

export function drawText(ctx, text, cx, baseline, size, track, lineW) {
  let x = cx - measure(text, size, track) / 2;
  ctx.lineWidth = lineW;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const ch of text) {
    const g = G[ch] || G[' '];
    if (g.dot) { ctx.beginPath(); ctx.arc(x + g.dot[0] * size, baseline - g.dot[1] * size, lineW * 0.9, 0, Math.PI * 2); ctx.fill(); }
    for (const stroke of g.s || []) {
      ctx.beginPath();
      stroke.forEach(([gx, gy], i) => { const X = x + gx * size, Y = baseline - gy * size; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
      ctx.stroke();
    }
    x += g.w * size + track * size;
  }
}

// Returns a canvas: red channel = title, green channel = the two definitions.
export function makeTitleCanvas(W = 1920, H = 1080) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = '#f00'; ctx.fillStyle = '#f00';
  drawText(ctx, 'BOLIDE', W / 2, 432, 58, 0.62, 2.6);
  ctx.strokeStyle = '#0f0'; ctx.fillStyle = '#0f0';
  drawText(ctx, '1. VÉHICULE TRÈS RAPIDE.', W / 2, 498, 15, 0.42, 1.35);
  drawText(ctx, '2. MÉTÉORE TRÈS BRILLANT.', W / 2, 530, 15, 0.42, 1.35);
  return c;
}
