import { Pose } from '../../office/character/pose';
import type { GestureMask } from '../sim/vocab';
import { lerp, smooth } from '../world/math';

export type V3 = readonly [number, number, number];

export interface ArmSpec {
  down?: number;
  fwd?: number;
  yaw?: number;
  twist?: number;
  elbow?: number;
  pronate?: number;
  wrist?: number;
}
export interface LegSpec {
  flex?: number;
  knee?: number;
  out?: number;
  foot?: number;
}

/** A pose described by what differs from the relaxed standing pose */
export interface Spec {
  hips?: V3;
  // Rotation of the whole body about the hips (prone, lying, diving).
  rot?: V3;
  spine?: V3;
  chest?: V3;
  neck?: V3;
  head?: V3;
  L?: ArmSpec;
  R?: ArmSpec;
  LL?: LegSpec;
  RL?: LegSpec;
}

export const N = 40;
export type Vec = Float64Array;
export const newVec = (): Vec => new Float64Array(N);

export const IDX = {
  hips: 0,
  rot: 3,
  spine: 6,
  chest: 9,
  neck: 12,
  head: 15,
  L: 18,
  R: 25,
  LL: 32,
  RL: 36,
} as const;

/** The upper body (torso, neck, head, arms) is what an `upper` gesture or pose overrides */
export const UPPER_START = 6;
export const UPPER_END = 32;
export const LEGS_START = 32;
export const LEGS_END = 40;

export const MASK_RANGES = {
  torsoR: [
    [6, 18],
    [25, 32],
  ],
  headL: [[12, 25]],
  head: [[12, 18]],
} as const satisfies Record<string, readonly (readonly [number, number])[]>;

const ARM_ORDER = ['down', 'fwd', 'yaw', 'twist', 'elbow', 'pronate', 'wrist'] as const;
const LEG_ORDER = ['flex', 'knee', 'out', 'foot'] as const;
const REST_ARM: Required<ArmSpec> = {
  down: 1.25,
  fwd: 0.12,
  yaw: 0,
  twist: 0,
  elbow: 0.35,
  pronate: 0,
  wrist: 0,
};

function setV3(v: Vec, at: number, s: V3 | undefined): void {
  v[at] = s?.[0] ?? 0;
  v[at + 1] = s?.[1] ?? 0;
  v[at + 2] = s?.[2] ?? 0;
}
function setArm(v: Vec, at: number, a: ArmSpec | undefined): void {
  for (let i = 0; i < ARM_ORDER.length; i++) {
    const k = ARM_ORDER[i]!;
    v[at + i] = a?.[k] ?? REST_ARM[k];
  }
}
function setLeg(v: Vec, at: number, l: LegSpec | undefined): void {
  for (let i = 0; i < LEG_ORDER.length; i++) v[at + i] = l?.[LEG_ORDER[i]!] ?? 0;
}

export function toVec(s: Spec, out: Vec = newVec()): Vec {
  setV3(out, IDX.hips, s.hips);
  setV3(out, IDX.rot, s.rot);
  setV3(out, IDX.spine, s.spine);
  setV3(out, IDX.chest, s.chest);
  setV3(out, IDX.neck, s.neck);
  setV3(out, IDX.head, s.head);
  setArm(out, IDX.L, s.L);
  setArm(out, IDX.R, s.R);
  setLeg(out, IDX.LL, s.LL);
  setLeg(out, IDX.RL, s.RL);
  return out;
}

// out = a + (b - a) * k for every number.
export function mixVec(a: Vec, b: Vec, k: number, out: Vec): Vec {
  for (let i = 0; i < N; i++) out[i] = a[i]! + (b[i]! - a[i]!) * k;
  return out;
}

// Blend only the indices in [from, to) of `over` onto `base` by `k` (a masked layer).
export function layerVec(base: Vec, over: Vec, k: number, from = 0, to = N): void {
  for (let i = from; i < to; i++) base[i] = base[i]! + (over[i]! - base[i]!) * k;
}

export function addVec(base: Vec, over: Vec, k: number, from = 0, to = N): void {
  for (let i = from; i < to; i++) base[i] = base[i]! + over[i]! * k;
}

export function applyGestureMask(base: Vec, over: Vec, mask: GestureMask, w: number): void {
  if (mask === 'upper') layerVec(base, over, w, UPPER_START, UPPER_END);
  else if (mask === 'full') layerVec(base, over, w);
  else if (mask === 'legs') addVec(base, over, w, LEGS_START, LEGS_END);
  else for (const [from, to] of MASK_RANGES[mask]) layerVec(base, over, w, from, to);
}

export const copyVec = (src: Vec, dst: Vec): Vec => {
  dst.set(src);
  return dst;
};

export function applyVec(pose: Pose, v: Vec): void {
  pose.reset();
  pose.hips.set(v[0]!, v[1]!, v[2]!);
  pose.rot('hips', v[3]!, v[4]!, v[5]!);
  pose.rot('spine', v[6]!, v[7]!, v[8]!);
  pose.rot('chest', v[9]!, v[10]!, v[11]!);
  pose.rot('neck', v[12]!, v[13]!, v[14]!);
  pose.rot('head', v[15]!, v[16]!, v[17]!);
  const arm = (side: 'left' | 'right', at: number) =>
    pose.arm(side, {
      down: v[at]!,
      fwd: v[at + 1]!,
      yaw: v[at + 2]!,
      twist: v[at + 3]!,
      elbow: v[at + 4]!,
      pronate: v[at + 5]!,
      wrist: v[at + 6]!,
    });
  arm('left', IDX.L);
  arm('right', IDX.R);
  pose.leg('left', { flex: v[32]!, knee: v[33]!, out: v[34]!, foot: v[35]! });
  pose.leg('right', { flex: v[36]!, knee: v[37]!, out: v[38]!, foot: v[39]! });
}

export type Key = readonly [number, Spec];

export function keyframes(keys: readonly Key[]): (t: number, out: Vec) => void {
  const times = keys.map((k) => k[0]);
  const vecs = keys.map((k) => toVec(k[1]));
  return (t, out) => {
    if (t <= times[0]!) {
      out.set(vecs[0]!);
      return;
    }
    const last = times.length - 1;
    if (t >= times[last]!) {
      out.set(vecs[last]!);
      return;
    }
    let i = 0;
    while (i < last && t >= times[i + 1]!) i++;
    const k = smooth((t - times[i]!) / (times[i + 1]! - times[i]!));
    mixVec(vecs[i]!, vecs[i + 1]!, k, out);
  };
}

export function envelope(t: number, dur: number, fadeIn = 0.12, fadeOut = 0.16): number {
  return smooth(t / fadeIn) * smooth((dur - t) / fadeOut);
}

export { lerp, smooth };
