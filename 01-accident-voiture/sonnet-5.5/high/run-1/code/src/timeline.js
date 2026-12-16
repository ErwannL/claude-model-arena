// timeline.js — film time -> world time. The crash is slowed down in beats.
// rate(tw) = film seconds per ... we define world speed (world seconds per film second) as a function of world time.
export const RATE = [[0, 1], [12.9, 1], [13.2, 0.5], [13.7, 0.5], [14.2, 1.0], [15.1, 1.0], [15.25, 0.5], [15.75, 0.45], [16.1, 0.9], [17.1, 0.8], [17.35, 0.5], [17.8, 0.6], [18.3, 1.0], [19.2, 1.0], [60, 1.0]];
const rateAt = (tw) => { for (let i = 0; i < RATE.length - 1; i++) { const [a, ra] = RATE[i], [b, rb] = RATE[i + 1]; if (tw <= b) return ra + (rb - ra) * (tw - a) / (b - a); } return RATE[RATE.length - 1][1]; };
export function buildTables() {
  const dt = 1 / 960; const tf = [0], tw = [0]; let f = 0, w = 0;
  while (w < 200) { const r = rateAt(w + dt / 2 * 0.0); w += dt * 0 + dt; f += dt / rateAt(w); tf.push(f); tw.push(w); if (f > 40) break; }
  return { tf, tw, dt };
}
export function buildWarp() {
  const { tf, tw } = buildTables();
  const fn = (t) => {
    if (t >= tf[tf.length - 1]) return tw[tw.length - 1];
    let lo = 0, hi = tf.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tf[m] <= t) lo = m; else hi = m; }
    return tw[lo] + (tw[hi] - tw[lo]) * (t - tf[lo]) / (tf[hi] - tf[lo]);
  };
  fn.inv = (w) => { let lo = 0, hi = tw.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tw[m] <= w) lo = m; else hi = m; } return tf[lo] + (tf[hi] - tf[lo]) * (w - tw[lo]) / (tw[hi] - tw[lo]); };
  return fn;
}
