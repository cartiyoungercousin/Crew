import { lerp, smooth } from './math';

export interface LegDims {
  thigh: number;
  /** Knee to ankle */
  shin: number;
  ankle: number;
}

export interface LegAngles {
  flex: number;
  knee: number;
  /** Ankle pitch (rad, positive points the toes down) */
  foot: number;
}

export interface GaitFrame {
  // Hips height above the straight-leg standing height (<= 0 when the knees are bent; > 0 in a
  // flight phase)
  hipsY: number;
  left: LegAngles;
  right: LegAngles;
  armSwing: number;
  run: number;
  stride: number;
  leftFoot: { x: number; lift: number; ground: boolean };
  rightFoot: { x: number; lift: number; ground: boolean };
  flight: boolean;
}

export interface GaitParams {
  stride: number;
  duty: number;
  crouch: number;
  lift: number;
  flightRise: number;
  run: number;
}

const leg = (d: LegDims): number => d.thigh + d.shin;

export function gaitParams(dims: LegDims, v: number): GaitParams {
  const L = leg(dims);
  const vl = Math.max(0, v) / L;
  const run = smooth((vl - 3.4) / (6.2 - 3.4));
  const amp = smooth(vl / 0.9); // the stride shrinks to nothing as the mini stops
  const stride = Math.max(0.05 * L, Math.min(4.4 * L, L * (0.9 + 0.38 * vl) * amp));
  return {
    stride,
    duty: lerp(0.62, 0.36, run),
    crouch: lerp(0.955, 0.87, run),
    lift: L * lerp(0.2, 0.5, run) * Math.max(0.15, amp),
    flightRise: L * 0.13 * run,
    run,
  };
}

/** How fast the cycle advances (cycles per second) for ground speed `v` */
export function cycleRate(dims: LegDims, v: number): number {
  return v / gaitParams(dims, v).stride;
}

/** Two-bone IK in the sagittal plane: the ankle is `fx` ahead of the hip and `drop` below it */
export function legIk(dims: LegDims, fx: number, drop: number, clampReach = true): LegAngles {
  const t = dims.thigh;
  const s = dims.shin;
  let d = Math.hypot(fx, drop);
  if (clampReach) d = Math.min(t + s - 1e-4, Math.max(Math.abs(t - s) + 1e-4, d));
  const cosKnee = (t * t + s * s - d * d) / (2 * t * s);
  const knee = Math.PI - Math.acos(Math.min(1, Math.max(-1, cosKnee)));
  const a0 = Math.atan2(fx, drop);
  const cosHip = (t * t + d * d - s * s) / (2 * t * d);
  const flex = a0 + Math.acos(Math.min(1, Math.max(-1, cosHip)));
  return { flex, knee, foot: flex - knee };
}

interface FootPath {
  x: number;
  lift: number;
  ground: boolean;
  u: number;
}

function footPath(phase: number, p: GaitParams): FootPath {
  const ph = phase - Math.floor(phase);
  const half = p.stride * p.duty * 0.5;
  if (ph < p.duty) {
    const u = ph / p.duty;
    return { x: half * (1 - 2 * u), lift: 0, ground: true, u };
  }
  const u = (ph - p.duty) / (1 - p.duty);
  const e = smooth(u);
  // The foot rises early and lands late: a slightly skewed arc.
  const arc = Math.sin(Math.PI * Math.pow(u, 0.8));
  return { x: -half + 2 * half * e, lift: p.lift * arc, ground: false, u };
}

export function gaitFrame(dims: LegDims, phase: number, v: number): GaitFrame {
  const p = gaitParams(dims, v);
  const L = leg(dims);
  const l = footPath(phase, p);
  const r = footPath(phase + 0.5, p);

  // Hip joint height above the ankle plane: crouched a little, and never higher than the planted
  // leg can reach
  let drop = L * p.crouch;
  for (const f of [l, r]) {
    if (!f.ground) continue;
    const reach = L * 0.985;
    drop = Math.min(drop, Math.sqrt(Math.max(0.05, reach * reach - f.x * f.x)));
  }
  // Run: both feet in the air at once lifts the body.
  const flight = !l.ground && !r.ground;
  let rise = 0;
  if (flight && p.flightRise > 0) {
    const ph = phase - Math.floor(phase);
    const into = ph < 0.5 ? ph - p.duty : ph - 0.5 - p.duty;
    const span = Math.max(0.001, 0.5 - p.duty);
    rise = p.flightRise * Math.sin(Math.PI * Math.min(1, Math.max(0, into / span)));
  }
  const hip = drop + rise;

  const angles = (f: FootPath): LegAngles => {
    const a = legIk(dims, f.x, hip - f.lift);
    // Heel strike at the end of the swing and toe-off at the end of the stance
    const heel = f.ground ? 0 : -0.25 * smooth((f.u - 0.7) / 0.3);
    const toe = f.ground ? 0.42 * smooth((f.u - 0.72) / 0.28) : 0.3 * (1 - smooth(f.u / 0.5));
    return { flex: a.flex, knee: a.knee, foot: a.foot + heel + toe };
  };

  const half = Math.max(0.001, p.stride * p.duty * 0.5);
  return {
    hipsY: hip - L,
    left: angles(l),
    right: angles(r),
    armSwing: Math.max(-1, Math.min(1, -l.x / half)),
    run: p.run,
    stride: p.stride,
    leftFoot: { x: l.x, lift: l.lift, ground: l.ground },
    rightFoot: { x: r.x, lift: r.lift, ground: r.ground },
    flight,
  };
}
