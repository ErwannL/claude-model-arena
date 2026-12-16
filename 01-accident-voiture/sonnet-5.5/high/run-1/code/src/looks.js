// looks.js — the two lighting moods of the film.
export const LOOKS = {
  night: { // blue hour: the last light, headlights on
    zenith: 0x060c20, mid: 0x1a3358, horizon: 0x5d7f9c, fog: 0x27415c, fogD: 0.0009,
    sunDir: [-1, -0.045, -0.35], sunCol: 0xff8a55, sunGlow: 0.32, sunDisc: 0,
    stars: 1.0, cloudLit: 0x6f84a6, cloudShade: 0x0e1a32, cloudAmt: 0.42,
    moonDir: [0.62, 0.44, 0.45], moon: 1.0,
    hemiSky: 0x4a6fa5, hemiGround: 0x1a2a22, hemiInt: 3.0, envInt: 1.25,
    sunLight: 0x9db8ff, sunInt: 2.4, shadows: false,
    fillCol: 0xffa070, fillInt: 0.0, fillDir: [-50, 5, -20],
    bloom: 0.55, bloomThr: 0.8, bloomRad: 0.7, exposure: 1.5,
    dustCol: 0x586a82, dustLight: 0x1c2b3e, mistCol: 0x3b5470, mistAmt: 0.5, wet: 0.85,
    tint: 0xffffff, sat: 1.05, contrast: 1.08, vig: 0.5, headInt: 30, beamK: 0.12,
  },
  dawn: { // morning after
    zenith: 0x3a6aa6, mid: 0x9ab8cf, horizon: 0xffcfa0, fog: 0xf0bf9c, fogD: 0.0016,
    sunDir: [1, 0.075, -0.12], sunCol: 0xffb067, sunGlow: 0.8, sunDisc: 1,
    stars: 0.0, cloudLit: 0xffd0a8, cloudShade: 0x8f9fc0, cloudAmt: 0.55,
    moonDir: [0.2, 0.9, 0.2], moon: 0.0,
    hemiSky: 0x9fc0e8, hemiGround: 0x4f4a38, hemiInt: 0.9, envInt: 0.85,
    sunLight: 0xffc283, sunInt: 3.4, shadows: true,
    fillCol: 0x9fc0ff, fillInt: 0.0, fillDir: [-50, 30, 20],
    bloom: 0.5, bloomThr: 0.85, bloomRad: 0.8, exposure: 1.0,
    dustCol: 0xb89a82, dustLight: 0xffd8a8, mistCol: 0xf6d6bc, mistAmt: 0.55, wet: 0.55,
    tint: 0xffffff, sat: 1.08, contrast: 1.05, vig: 0.42, headInt: 0, beamK: 0,
  },
};
