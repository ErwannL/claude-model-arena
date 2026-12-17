// Timeline: video time (what the viewer sees) versus story time (what the
// physics runs on), the car's kinematic approach, and the rockfall.
import { zRoad, dzRoad, heightAt, smooth01 } from './world.js';
import { mulberry32 } from './noise.js';

export const FPS = 30;
export const DURATION = 30;
export const FRAMES = FPS * DURATION;

// Slow motion around the impact: story time runs at SLOW_K of real time.
const SLOW = { t0: 13.0, t1: 16.0, ramp: 0.8, k: 0.26 };

function speedFactor(t) {
  const inW = smooth01(t, SLOW.t0, SLOW.t0 + SLOW.ramp);
  const outW = 1 - smooth01(t, SLOW.t1 - SLOW.ramp, SLOW.t1);
  return 1 - (1 - SLOW.k) * inW * outW;
}

// Integrate a rate function into a lookup table (step h).
function integrateTable(fn, T, h = 1 / 1200) {
  const n = Math.ceil(T / h) + 1;
  const tab = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const t0 = (i - 1) * h;
    const t1 = i * h;
    tab[i] = tab[i - 1] + 0.5 * (fn(t0) + fn(t1)) * h;
  }
  const H = h;
  return (t) => {
    const f = Math.min(Math.max(t, 0), (n - 1) * H) / H;
    const i = Math.floor(f);
    const a = f - i;
    const j = Math.min(i + 1, n - 1);
    return tab[i] * (1 - a) + tab[j] * a;
  };
}

// Video time -> story time.
export const storyTime = integrateTable(speedFactor, DURATION + 2);

// ----- Car kinematics (story time S) ----------------------------------------
const CAR = {
  v0: 16.5,
  v1: 11.0,
  brakeA: 9.8,
  brakeB: 12.6,
  swerveA: 10.6,
  swerveB: 13.0,
  swerveD: 0,
  yaw: 0,
  // The car is placed so that it reaches this road position at this story time,
  // which is where the first rock lands on the road.
  meet: { S: 13.2, x: -24.6 },
};

const carSpeed = (S) => CAR.v0 + (CAR.v1 - CAR.v0) * smooth01(S, CAR.brakeA, CAR.brakeB);
// Distance travelled along the road since story time 0.
const carDistance = integrateTable(carSpeed, 40, 1 / 600);
CAR.x0 = CAR.meet.x - carDistance(CAR.meet.S);
export function carRoadX(S) {
  return CAR.x0 + carDistance(S);
}
export function carLateral(S) {
  return CAR.swerveD * smooth01(S, CAR.swerveA, CAR.swerveB);
}
export function carYawExtra(S) {
  return CAR.yaw * smooth01(S, CAR.swerveA, CAR.swerveB);
}

// Kinematic pose of the car's centre of mass at story time S.
// The car's local origin is at ground level; the centre of mass sits 0.8 m above it.
export const COM_HEIGHT = 0.8;
export function carPoseKinematic(S) {
  const x = carRoadX(S);
  const z = zRoad(x) + carLateral(S);
  const y = heightAt(x, z) + COM_HEIGHT;
  const yaw = -Math.atan(dzRoad(x)) + carYawExtra(S);
  return { pos: [x, y, z], yaw, speed: carSpeed(S) };
}

// Brake lights are on while the driver is braking and after the crash.
export function brakeLightOn(S) {
  return S > CAR.brakeA - 0.4 && S < 14.2 ? 1 : 0.25;
}

// ----- Rockfall ------------------------------------------------------------
// Each rock waits on the plateau until its release time (story time), then
// falls under the physics. Positions are given relative to the road.
export const ROCKS = [
  // Launched off the lip with a sideways push: it clears the cliff face and lands in the lane.
  { id: 'big', r: 1.45, density: 1900, release: 8.1, x: -21, dOff: -27.6, v: [0, 0, 5.4], spin: [0.6, 0.4, -0.7] },
  { id: 'mid', r: 0.9, density: 2000, release: 8.8, x: -9, dOff: -27.0, v: [0, 0, 4.6], spin: [-0.8, 0.6, 0.5] },
];

// Small debris: deterministic scatter from a seeded generator.
{
  const rnd = mulberry32(9091);
  for (let i = 0; i < 14; i++) {
    ROCKS.push({
      id: `d${i}`,
      r: 0.2 + rnd() * 0.28,
      density: 2300,
      release: 7.8 + rnd() * 2.8,
      x: -60 + rnd() * 44,
      dOff: -28.5 - rnd() * 2.5,
      v: [(rnd() - 0.5) * 0.8, 0, 0.6 + rnd() * 2.0],
      spin: [(rnd() - 0.5) * 6, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6],
      small: true,
    });
  }
}

export const SIM_END = 28.5;
