// La route et le relief : fonctions pures, partagées par le décor et la chorégraphie.
import { smooth, fbm, noise2 } from './util.js';

export const ROAD_HALF = 3.0;

export const roadX = (z) => 16 * Math.sin(z * 0.017 + 0.4) + 5 * Math.sin(z * 0.043 + 1.9);
export const roadDX = (z) => 16 * 0.017 * Math.cos(z * 0.017 + 0.4) + 5 * 0.043 * Math.cos(z * 0.043 + 1.9);
export const roadY = (z) => 1.2 * Math.sin(z * 0.013 + 1.0) + 0.5 * Math.sin(z * 0.031);
export const roadYaw = (z) => Math.atan(roadDX(z));

// hauteur du terrain enneigé
export function terrainH(x, z) {
  const d = x - roadX(z), ad = Math.abs(d), base = roadY(z);
  const crash = Math.exp(-Math.pow((z - 10) / 20, 2));      // clairière plate autour du lieu de l'accident
  const w = 4.2 + (d > 0 ? 17 : 7) * crash;
  const k = smooth(w, w + 18, ad);
  const hills = (fbm(x * 0.011 + 7.3, z * 0.011 + 2.1) - 0.47) * 14
    + (noise2(x * 0.07, z * 0.07) - 0.5) * 1.2
    + smooth(8, 150, ad) * 9;
  let h = base + k * hills;
  h += 0.24 * Math.exp(-Math.pow((ad - 3.9) / 0.65, 2)) * (1 - 0.55 * crash * (d > 0 ? 1 : 0)); // bourrelet de neige
  h += (noise2(x * 0.45, z * 0.45) - 0.5) * 0.09 * smooth(3.2, 5.0, ad);
  if (ad < 3.3) h -= 0.12 * (1 - smooth(2.9, 3.3, ad));        // lit de la chaussée (caché sous le ruban)
  return h;
}

// surface où roulent / marchent les acteurs
export function surfaceH(x, z) {
  const ad = Math.abs(x - roadX(z));
  if (ad < ROAD_HALF) return roadY(z);
  return terrainH(x, z);
}
