import type { LegDims } from '../world/gait';
import { legIk } from '../world/gait';
import { bump, clamp, lerp, ramp, smooth } from '../world/math';
import { buttonPress01, type GestureId, type PoseId } from '../sim/vocab';
import {
  keyframes,
  newVec,
  toVec,
  type ArmSpec,
  type LegSpec,
  type Spec,
  type Vec,
} from './clipMath';

export interface ClipCtx {
  // A 0..1 knob some poses use (crouch depth...).
  amount: number;
  swing: number;
  dims: LegDims;
  /** Hips height of the standing rig (rig units) */
  hipsRest: number;
}

export type Clip = (t: number, c: ClipCtx, out: Vec) => void;

const sin = Math.sin;
const cos = Math.cos;

/** A clip from a function returning a Spec */
const spec =
  (fn: (t: number, c: ClipCtx) => Spec): Clip =>
  (t, c, out) => {
    toVec(fn(t, c), out);
  };

/** Both feet planted: squat by `depth` rig units (the knees bend, the hips drop) */
function squat(c: ClipCtx, depth: number, fx = 0): { hipsY: number; leg: LegSpec } {
  const L = c.dims.thigh + c.dims.shin;
  const a = legIk(c.dims, fx, L - depth);
  return { hipsY: -depth, leg: { flex: a.flex, knee: a.knee, foot: a.foot } };
}

const sitDrop = (c: ClipCtx): number => -(c.hipsRest - 0.105);
const armUp = (extra: ArmSpec = {}): ArmSpec => ({ down: -1.45, fwd: 0.08, elbow: 0.2, ...extra });
const armSide: ArmSpec = { down: 1.25, fwd: 0.12, elbow: 0.35 };

const stand: Clip = spec(() => ({}));

const crouch: Clip = spec((_t, c) => {
  const k = smooth(c.amount);
  const s = squat(c, 0.1 * k, -0.02);
  return {
    hips: [0, s.hipsY, -0.04 * k],
    spine: [0.34 * k, 0, 0],
    chest: [0.1 * k, 0, 0],
    head: [-0.2 * k, 0, 0],
    LL: s.leg,
    RL: s.leg,
    L: { down: 1.1 - 0.3 * k, fwd: 0.12 - 0.6 * k, elbow: 0.35 },
    R: { down: 1.1 - 0.3 * k, fwd: 0.12 - 0.6 * k, elbow: 0.35 },
  };
});

const jumpUp: Clip = spec(() => ({
  hips: [0, 0.02, 0],
  spine: [-0.08, 0, 0],
  head: [-0.18, 0, 0],
  LL: { flex: 0.55, knee: 1.0, foot: 0.3 },
  RL: { flex: 0.25, knee: 0.7, foot: 0.4 },
  L: armUp({ down: -0.9, fwd: 0.2 }),
  R: armUp({ down: -0.9, fwd: 0.2 }),
}));

const jumpDown: Clip = spec(() => ({
  hips: [0, 0.01, 0],
  spine: [0.04, 0, 0],
  head: [-0.1, 0, 0],
  LL: { flex: 0.28, knee: 0.45, foot: 0.2 },
  RL: { flex: 0.12, knee: 0.3, foot: 0.2 },
  L: { down: 0.35, fwd: 0.1, elbow: 0.5 },
  R: { down: 0.35, fwd: 0.1, elbow: 0.5 },
}));

const sitKick: Clip = spec((t, c) => {
  const a = sin(t * 5.2);
  return {
    hips: [0, sitDrop(c), 0],
    spine: [-0.1, sin(t * 0.5) * 0.06, 0],
    chest: [-0.05, 0, 0],
    head: [-0.04, sin(t * 0.37) * 0.18, 0],
    LL: { flex: 1.4 + 0.12 * a, knee: 0.55 + 0.5 * a, out: 0.08, foot: 0.1 },
    RL: { flex: 1.4 - 0.12 * a, knee: 0.55 - 0.5 * a, out: 0.08, foot: 0.1 },
    // hands on the floor behind
    L: { down: 1.0, fwd: -0.5, elbow: 0.15 },
    R: { down: 1.0, fwd: -0.5, elbow: 0.15 },
  };
});

const sitIdle: Clip = spec((t, c) => ({
  hips: [0, sitDrop(c), 0],
  spine: [-0.06, 0, 0],
  head: [0.02, sin(t * 0.3) * 0.12, 0],
  LL: { flex: 1.35, knee: 0.7, out: 0.1, foot: 0.1 },
  RL: { flex: 1.35, knee: 0.7, out: 0.1, foot: 0.1 },
  L: { down: 1.05, fwd: -0.35, elbow: 0.2 },
  R: { down: 1.05, fwd: -0.35, elbow: 0.2 },
}));

const sitType: Clip = spec((t, c) => {
  const burst = sin(t * 1.3) + sin(t * 0.47 + 1.1) > -0.35 ? 1 : 0.15;
  const l = sin(t * 23) * burst;
  const r = sin(t * 23 + 2.3) * burst;
  return {
    hips: [0, sitDrop(c), 0],
    spine: [0.16, 0, 0],
    chest: [0.08, 0, 0],
    head: [0.28 + sin(t * 4.1) * 0.02 * burst, sin(t * 0.6) * 0.1, 0],
    LL: { flex: 0.9, knee: 2.15, out: 0.62, foot: 0.2 },
    RL: { flex: 0.9, knee: 2.15, out: 0.62, foot: 0.2 },
    L: { down: 0.95, fwd: 0.82 + l * 0.05, elbow: 1.3 + l * 0.08, pronate: 1.2, wrist: l * 0.2 },
    R: { down: 0.95, fwd: 0.82 + r * 0.05, elbow: 1.3 + r * 0.08, pronate: 1.2, wrist: r * 0.2 },
  };
});

const sitRead: Clip = spec((t, c) => ({
  hips: [0, sitDrop(c), 0],
  spine: [0.2, 0, 0],
  head: [0.35, sin(t * 1.5) * 0.12, 0],
  LL: { flex: 1.1, knee: 1.3, out: 0.3, foot: 0.1 },
  RL: { flex: 1.1, knee: 1.3, out: 0.3, foot: 0.1 },
  L: { down: 0.9, fwd: 1.1, yaw: 0.4, elbow: 0.95, pronate: 1.0 },
  R: { down: 0.9, fwd: 1.1, yaw: -0.4, elbow: 0.95, pronate: 1.0 },
}));

const sitChat: Clip = spec((t, c) => {
  const talk = Math.max(0, sin(t * 2.1)) * 0.5 + Math.max(0, sin(t * 3.3 + 1)) * 0.3;
  return {
    hips: [0, sitDrop(c), 0],
    spine: [0.05, 0, 0],
    head: [0.04 + sin(t * 2.6) * 0.04 * talk, sin(t * 0.8) * 0.1, sin(t * 1.4) * 0.05],
    LL: { flex: 1.0, knee: 1.6, out: 0.42, foot: 0.1 },
    RL: { flex: 1.0, knee: 1.6, out: 0.42, foot: 0.1 },
    L: { down: 0.9, fwd: 0.9, elbow: 1.2, pronate: 0.8 },
    // the mug hand stays put; the talking hand moves
    R: {
      down: 0.85 - 0.3 * talk,
      fwd: 0.9,
      elbow: 1.5 + sin(t * 5) * 0.2 * talk,
      pronate: 0.9,
      wrist: sin(t * 5) * 0.15 * talk,
    },
  };
});

const sitFish: Clip = spec((t, c) => ({
  hips: [0, sitDrop(c), 0],
  spine: [-0.05, 0, 0],
  head: [0.12, sin(t * 0.4) * 0.08, 0],
  LL: { flex: 1.3, knee: 0.35, out: 0.1, foot: 0.05 },
  RL: { flex: 1.3, knee: 0.35, out: 0.1, foot: 0.05 },
  L: { down: 0.85, fwd: 1.05, elbow: 0.85, pronate: 1.0 },
  R: { down: 0.85, fwd: 1.15, elbow: 0.75, pronate: 1.0, wrist: sin(t * 2.1) * 0.05 },
}));

const sitLean: Clip = spec((t, c) => ({
  hips: [0, sitDrop(c), 0],
  spine: [0.28, 0, 0.1 + sin(t * 1.4) * 0.015],
  chest: [0.1, 0, 0],
  neck: [0, 0, 0.18],
  head: [0.5 + sin(t * 1.4) * 0.03, 0, 0.32],
  LL: { flex: 1.35, knee: 1.9, out: 0.15, foot: 0.1 },
  RL: { flex: 1.35, knee: 1.9, out: 0.15, foot: 0.1 },
  L: { down: 0.7, fwd: 0.95, elbow: 1.5, pronate: 0.6 },
  R: { down: 0.7, fwd: 0.95, elbow: 1.5, pronate: 0.6 },
}));

const proneRead: Clip = spec((t, c) => {
  const a = sin(t * 3.6);
  return {
    hips: [0, -(c.hipsRest - 0.12), 0.02],
    rot: [1.5, 0, 0],
    spine: [-0.1, 0, 0],
    chest: [-0.25, 0, 0],
    neck: [-0.3, 0, 0],
    head: [-0.45 + sin(t * 1.6) * 0.06, sin(t * 0.9) * 0.1, 0],
    LL: { flex: -0.1, knee: 1.35 + 0.45 * a, foot: 0.4 },
    RL: { flex: -0.1, knee: 1.35 - 0.45 * a, foot: 0.4 },
    // elbows propped on the floor, hands holding the book
    L: { down: 0.6, fwd: 1.3, elbow: 1.2, pronate: 0.9 },
    R: { down: 0.6, fwd: 1.3, elbow: 1.2, pronate: 0.9 },
  };
});

const dangle: Clip = spec((t, c) => {
  const s = clamp(c.swing, -1.6, 1.6);
  return {
    hips: [0, 0.0, 0],
    spine: [0.12, 0, -0.05 * s],
    head: [0.1, 0, 0.1 * s],
    L: { down: 0.55 + 0.15 * s, fwd: 0.08 + 0.1 * s, elbow: 0.2, twist: 0 },
    R: { down: 0.55 - 0.15 * s, fwd: 0.08 - 0.1 * s, elbow: 0.2 },
    LL: { flex: 0.1 + 0.55 * s + sin(t * 3.1) * 0.04, knee: 0.14, foot: 0.7 },
    RL: { flex: 0.05 - 0.45 * s + sin(t * 3.1 + 1) * 0.04, knee: 0.18, foot: 0.7 },
  };
});

const tumble: Clip = spec((t) => {
  const a = sin(t * 17);
  return {
    hips: [0, 0.02, 0],
    spine: [0.1, 0, a * 0.1],
    head: [-0.2, a * 0.3, 0],
    L: { down: -0.3 + 0.55 * a, fwd: 0.2, elbow: 0.6 },
    R: { down: -0.3 - 0.55 * a, fwd: 0.2, elbow: 0.6 },
    LL: { flex: 0.5 + 0.35 * a, knee: 0.8, foot: 0.3 },
    RL: { flex: 0.5 - 0.35 * a, knee: 0.8, foot: 0.3 },
  };
});

const slump: Clip = spec((t, c) => {
  const sway = sin(t * 1.4) * 0.025;
  const s = squat(c, 0.03, 0);
  return {
    hips: [0, s.hipsY, -0.01],
    spine: [0.44 + sway, 0, 0],
    chest: [0.22, 0, 0],
    neck: [0.1, 0, 0],
    head: [0.5 + sway, sin(t * 0.6) * 0.1, 0],
    L: { down: 1.3, fwd: 0.22, elbow: 0.25, twist: 0.2 },
    R: { down: 1.3, fwd: 0.22, elbow: 0.25, twist: 0.2 },
    LL: s.leg,
    RL: s.leg,
  };
});

const doze: Clip = spec((t, c) => {
  const nod = 0.5 + 0.5 * sin(t * 0.9);
  const s = squat(c, 0.02 + 0.02 * nod, 0);
  return {
    hips: [0, s.hipsY, 0],
    spine: [0.12 + 0.08 * nod, 0, sin(t * 0.5) * 0.03],
    chest: [0.05, 0, 0],
    head: [0.35 + 0.35 * nod, 0, sin(t * 0.5) * 0.06],
    L: { down: 1.3, fwd: 0.1, elbow: 0.2 },
    R: { down: 1.3, fwd: 0.1, elbow: 0.2 },
    LL: s.leg,
    RL: s.leg,
  };
});

const think: Clip = spec((t) => {
  const tap = Math.max(0, sin(t * 1.1)) > 0.35 ? sin(t * 14) * 0.05 : 0;
  return {
    spine: [-0.03, 0, 0],
    head: [-0.1, sin(t * 0.5) * 0.25 + 0.15, -0.1],
    neck: [0, 0, -0.04],
    R: { down: 0.8, fwd: 0.8, elbow: 2.25 + tap, pronate: -0.3, wrist: 0.2 },
    L: { down: 1.0, fwd: 0.55, twist: -0.9, elbow: 1.7 },
  };
});

const flag: Clip = spec((t) => {
  const w = sin(t * 7);
  return {
    spine: [-0.04, 0, 0.03 * w],
    head: [-0.1, 0, -0.1],
    R: { down: -0.95, fwd: 0.0, elbow: 0.45 + 0.4 * w, wrist: 0.25 * w },
    L: { down: 0.75, fwd: -0.1, twist: -1.3, elbow: 1.9 },
  };
});

const press: Clip = spec((t, c) => {
  const p = buttonPress01(t);
  const s = squat(c, 0.025 + 0.02 * p, 0);
  return {
    hips: [0, s.hipsY, 0],
    spine: [0.16 + 0.04 * p, 0.12, -0.1],
    chest: [0.06, 0.1, -0.08],
    head: [0.12 + p * 0.12, 0.25, 0],
    L: {
      down: 0.75,
      fwd: 1.15 + p * 0.3,
      yaw: 0.3,
      elbow: 0.7 - p * 0.4,
      pronate: 1.3,
      wrist: -0.2,
    },
    R: { down: 0.95, fwd: 0.78, elbow: 1.3, pronate: 1.2 },
    LL: s.leg,
    RL: s.leg,
  };
});

const readStand: Clip = spec((t) => ({
  spine: [0.14, 0, 0],
  chest: [0.06, 0, 0],
  head: [0.34, sin(t * 1.6) * 0.14, 0],
  L: { down: 0.9, fwd: 1.1, yaw: 0.4, twist: -0.2, elbow: 0.95, pronate: 1.0, wrist: 0.1 },
  R: { down: 0.9, fwd: 1.1, yaw: -0.4, twist: -0.2, elbow: 0.95, pronate: 1.0, wrist: 0.1 },
}));

// Bent over a small globe on the floor, flicking it with the right hand.
const globe: Clip = spec((t, c) => {
  const flick = (t % 2.4) / 2.4 < 0.18 ? sin(((t % 2.4) / 0.18) * Math.PI) : 0;
  const s = squat(c, 0.04, 0);
  return {
    hips: [0, s.hipsY, -0.01],
    spine: [0.3, 0.1, 0],
    chest: [0.14, 0, 0],
    head: [0.28, 0.2, 0],
    R: { down: 0.55, fwd: 1.05 + 0.2 * flick, elbow: 0.5 - 0.2 * flick, pronate: 0.8 },
    L: { down: 0.9, fwd: 0.5, elbow: 1.1, twist: -0.3 },
    LL: s.leg,
    RL: s.leg,
  };
});

const peek: Clip = spec((t) => ({
  spine: [0.04, 0, 0.22],
  chest: [0, 0, 0.1],
  neck: [0, 0, -0.14],
  head: [0.02, 0.15 * sin(t * 0.8), -0.28],
  R: { down: -0.25, fwd: 0.7, elbow: 0.7 },
  L: armSide,
  LL: { flex: 0.12, knee: 0.1 },
  RL: { flex: -0.1, knee: 0.2 },
}));

const keeper: Clip = spec((t, c) => {
  const b = 0.5 + 0.5 * sin(t * 6);
  const s = squat(c, 0.05 + 0.025 * b, 0);
  return {
    hips: [0, s.hipsY, 0],
    spine: [0.18, 0, 0],
    head: [-0.1, 0, 0],
    L: { down: 0.45, fwd: 0.3, elbow: 0.5 },
    R: { down: 0.45, fwd: 0.3, elbow: 0.5 },
    LL: { ...s.leg, out: 0.25 },
    RL: { ...s.leg, out: 0.25 },
  };
});

const kickReady: Clip = spec((t, c) => {
  const s = squat(c, 0.03, 0.02);
  return {
    hips: [0, s.hipsY, 0],
    spine: [0.12, 0, 0],
    head: [0.05 + sin(t * 3) * 0.02, 0, 0],
    L: { down: 0.6, fwd: -0.2, elbow: 0.4 },
    R: { down: 0.6, fwd: 0.4, elbow: 0.4 },
    LL: s.leg,
    RL: { flex: -0.35, knee: 0.55, foot: 0.4 },
  };
});

const build: Clip = spec((_t, c) => {
  const s = squat(c, 0.03, 0);
  return {
    hips: [0, s.hipsY, 0],
    spine: [0.2, 0, 0],
    head: [0.2, 0, 0],
    L: { down: 0.9, fwd: 1.0, elbow: 1.0, pronate: 1.2 },
    R: { down: 0.9, fwd: 1.0, elbow: 1.0, pronate: 1.2 },
    LL: s.leg,
    RL: s.leg,
  };
});

/** Braced, holding a friend up */
const lift: Clip = spec((_t, c) => {
  const s = squat(c, 0.07, 0);
  return {
    hips: [0, s.hipsY, 0],
    spine: [-0.05, 0, 0],
    head: [-0.3, 0, 0],
    L: armUp({ down: -1.1, fwd: 0.4 }),
    R: armUp({ down: -1.1, fwd: 0.4 }),
    LL: { ...s.leg, out: 0.2 },
    RL: { ...s.leg, out: 0.2 },
  };
});

const ride: Clip = spec((t) => ({
  hips: [0, -0.06, 0],
  spine: [0.1, 0, 0],
  head: [-0.05, sin(t * 1.2) * 0.1, 0],
  L: { down: 0.6, fwd: 1.25, elbow: 0.6, yaw: 0.3 },
  R: { down: 0.6, fwd: 1.25, elbow: 0.6, yaw: -0.3 },
  LL: { flex: 1.0, knee: 1.2, out: 0.55 },
  RL: { flex: 1.0, knee: 1.2, out: 0.55 },
}));

const carryBack: Clip = spec((_t, c) => {
  const s = squat(c, 0.06, -0.02);
  return {
    hips: [0, s.hipsY, -0.03],
    spine: [0.5, 0, 0],
    chest: [0.15, 0, 0],
    head: [-0.35, 0, 0],
    L: { down: 1.05, fwd: -0.85, elbow: 0.3 },
    R: { down: 1.05, fwd: -0.85, elbow: 0.3 },
    LL: s.leg,
    RL: s.leg,
  };
});

// Juggling: the hands trace small circles in front, out of phase.
const juggle: Clip = spec((t) => {
  const a = sin(t * 9);
  const b = cos(t * 9);
  return {
    spine: [-0.04, 0, 0],
    head: [-0.28 + 0.1 * Math.abs(a), sin(t * 3) * 0.12, 0],
    L: { down: 0.7 + 0.2 * a, fwd: 1.0 + 0.2 * b, elbow: 1.5 - 0.3 * a, pronate: 0.9 },
    R: { down: 0.7 - 0.2 * a, fwd: 1.0 - 0.2 * b, elbow: 1.5 + 0.3 * a, pronate: 0.9 },
  };
});

const rpsReady: Clip = spec((t) => ({
  spine: [0.06, 0, 0],
  head: [0.0, 0, 0],
  R: { down: 0.75, fwd: 1.0, elbow: 1.5 - 0.15 * Math.max(0, sin(t * 2)), pronate: 0.4 },
  L: { down: 1.1, fwd: 0.4, elbow: 1.4, twist: -0.4 },
}));

const foldPlane: Clip = spec((t) => ({
  spine: [0.18, 0, 0],
  head: [0.38, 0, 0],
  L: { down: 0.9, fwd: 1.1, yaw: 0.45, elbow: 1.0, pronate: 1.1, wrist: sin(t * 8) * 0.12 },
  R: { down: 0.9, fwd: 1.1, yaw: -0.45, elbow: 1.0, pronate: 1.1, wrist: -sin(t * 8) * 0.12 },
}));

const throwReady: Clip = spec(() => ({
  spine: [0, 0.2, 0],
  head: [-0.05, -0.1, 0],
  R: { down: 0.25, fwd: -0.5, elbow: 1.3, pronate: 0.3 },
  L: { down: 0.6, fwd: 0.6, elbow: 0.5 },
}));

const cheer: Clip = spec((t) => {
  const w = sin(t * 12) * 0.2;
  const hop = Math.abs(sin(t * 6)) * 0.035;
  return {
    hips: [0, hop, 0],
    spine: [-0.08, 0, 0],
    head: [-0.2, sin(t * 3) * 0.2, sin(t * 6) * 0.05],
    L: { down: -1.25 + w, fwd: 0.1, elbow: 0.5 + w },
    R: { down: -1.25 - w, fwd: 0.1, elbow: 0.5 - w },
  };
});

const armsCrossed: Clip = spec((t) => {
  const shrug = bump(t % 4.5, 2.4, 3.6, 0.35);
  return {
    spine: [-0.05, 0, 0],
    neck: [0, 0, shrug * 0.12],
    head: [-0.04 * shrug, 0, -0.06 + shrug * 0.16],
    hips: [0, shrug * 0.012, 0],
    L: {
      down: lerp(0.8, 1.0, shrug),
      fwd: lerp(0.75, 0.3, shrug),
      twist: lerp(-1.25, -0.4, shrug),
      elbow: lerp(2.4, 1.5, shrug),
      pronate: shrug * 0.8,
    },
    R: {
      down: lerp(0.8, 1.0, shrug),
      fwd: lerp(0.55, 0.3, shrug),
      twist: lerp(-1.25, -0.4, shrug),
      elbow: lerp(2.4, 1.5, shrug),
      pronate: shrug * 0.8,
    },
  };
});

const flick: Clip = spec((t) => {
  const f = sin(t * 3.2) * 0.12;
  return {
    spine: [0.04, -0.15, 0],
    head: [0.05, -0.45, 0],
    R: { down: 0.25 + f, fwd: 0.3, elbow: 0.2 + f, pronate: 0.6 },
    L: { down: 0.95, fwd: 0.78, elbow: 1.3, pronate: 1.2 },
  };
});

const carry: Clip = spec(() => ({
  L: { down: 0.75, fwd: 1.05, yaw: -0.42, elbow: 1.0, pronate: 1.1 },
  R: { down: 0.75, fwd: 1.05, yaw: 0.42, elbow: 1.0, pronate: 1.1 },
}));

export const POSE_CLIPS: Readonly<Record<PoseId, Clip>> = {
  stand,
  crouch,
  jump_up: jumpUp,
  jump_down: jumpDown,
  sit_kick: sitKick,
  sit_type: sitType,
  sit_read: sitRead,
  sit_idle: sitIdle,
  sit_chat: sitChat,
  sit_fish: sitFish,
  sit_lean: sitLean,
  prone_read: proneRead,
  dangle,
  tumble,
  slump,
  doze,
  think,
  flag,
  press,
  read_stand: readStand,
  globe,
  peek,
  keeper,
  kick_ready: kickReady,
  build,
  lift,
  ride,
  carry_back: carryBack,
  juggle,
  rps_ready: rpsReady,
  fold_plane: foldPlane,
  throw_ready: throwReady,
  cheer,
  arms_crossed: armsCrossed,
  flick,
  carry,
};

/** poses whose eyes are shut */
export const SLEEPY_POSES: ReadonlySet<PoseId> = new Set<PoseId>(['doze', 'sit_lean']);

const baseSquat = (
  c: ClipCtx,
  d: number,
): { hips: [number, number, number]; LL: LegSpec; RL: LegSpec } => {
  const s = squat(c, d, 0);
  return { hips: [0, s.hipsY, 0], LL: s.leg, RL: s.leg };
};

const wave: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.3, 0.4);
  return {
    spine: [0, 0.1 * s, 0],
    chest: [0, 0.12 * s, 0],
    head: [-0.04 * s, 0.4 * s, 0.05 * s],
    R: {
      down: lerp(1.25, -0.75, s),
      fwd: lerp(0.12, 0.1, s),
      elbow: lerp(0.35, 1.0 + sin(t * 10) * 0.45, s),
      wrist: sin(t * 10) * 0.15 * s,
    },
  };
});

const nod: Clip = spec((t) => ({
  head: [0.38 * sin((t / 0.8) * Math.PI), 0, 0],
  neck: [0.1 * sin((t / 0.8) * Math.PI), 0, 0],
}));

const shrug: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.3, 0.3);
  return {
    neck: [0, 0, 0.1 * s],
    head: [-0.03 * s, 0, -0.07 + 0.15 * s],
    hips: [0, 0.012 * s, 0],
    L: {
      down: lerp(1.25, 0.85, s),
      fwd: lerp(0.12, 0.5, s),
      twist: -0.2 * s,
      elbow: lerp(0.35, 1.3, s),
      pronate: -0.9 * s,
    },
    R: {
      down: lerp(1.25, 0.85, s),
      fwd: lerp(0.12, 0.5, s),
      twist: -0.2 * s,
      elbow: lerp(0.35, 1.3, s),
      pronate: -0.9 * s,
    },
  };
});

const salute: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.2, 0.25);
  return {
    head: [-0.05 * s, 0.1 * s, 0],
    R: {
      down: lerp(1.25, 0.15, s),
      fwd: lerp(0.12, 0.5, s),
      elbow: lerp(0.35, 2.4, s),
      pronate: 0.6 * s,
    },
  };
});

const giggle: Clip = spec((t, c) => {
  const s = bump(t, 0.05, 1.05, 0.2);
  const sh = sin(t * 38) * s;
  const sq = baseSquat(c, 0.015 * s);
  return {
    ...sq,
    hips: [0, sq.hips[1] + Math.abs(sin(t * 19)) * 0.012 * s, 0],
    spine: [0.14 * s, 0, 0.05 * sh],
    head: [0.1 * s, 0, 0.12 * s + 0.03 * sh],
    L: {
      down: lerp(1.25, 0.65, s),
      fwd: lerp(0.12, 0.95, s),
      elbow: lerp(0.35, 2.3, s),
      pronate: 0.4 * s,
    },
    R: {
      down: lerp(1.25, 0.7, s),
      fwd: lerp(0.12, 0.95, s),
      elbow: lerp(0.35, 2.3, s),
      pronate: 0.4 * s,
    },
  };
});

const startle: Clip = spec((t, c) => {
  const s = bump(t, 0.02, 0.85, 0.3);
  const jolt = Math.exp(-t * 7);
  const sq = baseSquat(c, 0.03 * (1 - jolt));
  return {
    ...sq,
    hips: [0, sq.hips[1] + 0.05 * jolt, -0.03 * jolt],
    spine: [-0.18 * jolt, 0, 0],
    head: [-0.3 * s, 0, 0],
    L: { down: lerp(1.25, 0.2, jolt), fwd: 0.2, elbow: 0.6 },
    R: { down: lerp(1.25, 0.2, jolt), fwd: 0.2, elbow: 0.6 },
  };
});

const dustOff: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.3, 0.25);
  const a = sin(t * 12);
  return {
    spine: [0.1 * s, 0, 0],
    head: [0.2 * s, 0, 0],
    L: {
      down: lerp(1.25, 0.8, s),
      fwd: lerp(0.12, 0.9 + 0.15 * a, s),
      elbow: lerp(0.35, 1.0, s),
      pronate: 0.8 * s,
    },
    R: {
      down: lerp(1.25, 0.8, s),
      fwd: lerp(0.12, 0.9 - 0.15 * a, s),
      elbow: lerp(0.35, 1.0, s),
      pronate: 0.8 * s,
    },
  };
});

const bow: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.2, 0.4);
  return {
    hips: [0, 0, -0.03 * s],
    spine: [0.75 * s, 0, 0],
    chest: [0.2 * s, 0, 0],
    head: [0.2 * s, 0, 0],
    L: { down: lerp(1.25, 0.8, s), fwd: lerp(0.12, 0.9, s), elbow: lerp(0.35, 1.8, s) },
    R: { down: lerp(1.25, 1.3, s), fwd: lerp(0.12, -0.6, s), elbow: lerp(0.35, 0.3, s) },
  };
});

const dizzy: Clip = spec((t, c) => {
  const s = bump(t, 0.05, 1.15, 0.2);
  const a = t * 9;
  const sq = baseSquat(c, 0.02 * s);
  return {
    ...sq,
    spine: [0.05 * s, 0, sin(a) * 0.1 * s],
    head: [sin(a + 1.5) * 0.2 * s, cos(a) * 0.3 * s, sin(a) * 0.14 * s],
    L: { down: lerp(1.25, 0.5 + sin(a) * 0.2, s), fwd: 0.1, elbow: 0.4 },
    R: { down: lerp(1.25, 0.5 - sin(a) * 0.2, s), fwd: 0.1, elbow: 0.4 },
  };
});

const thumbsUp: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.3, 0.25);
  return {
    head: [0.12 * sin(t * 6) * s, 0.15 * s, 0],
    R: {
      down: lerp(1.25, 0.4, s),
      fwd: lerp(0.12, 1.1, s),
      elbow: lerp(0.35, 0.5, s),
      wrist: -0.3 * s,
    },
  };
});

const clap: Clip = spec((t) => {
  const s = bump(t, 0.05, 1.15, 0.15);
  const k = 0.5 + 0.5 * sin(t * 20);
  return {
    head: [-0.1 * s, 0, 0],
    L: {
      down: lerp(1.25, 0.75, s),
      fwd: lerp(0.12, 1.1, s),
      yaw: lerp(0, 0.08 + 0.5 * k, s),
      elbow: lerp(0.35, 1.2, s),
      pronate: 0.9 * s,
    },
    R: {
      down: lerp(1.25, 0.75, s),
      fwd: lerp(0.12, 1.1, s),
      yaw: lerp(0, -0.08 - 0.5 * k, s),
      elbow: lerp(0.35, 1.2, s),
      pronate: 0.9 * s,
    },
  };
});

const hi5Reach: Clip = spec((t, c) => {
  const s = bump(t, 0.0, 0.9, 0.18);
  const peak = smooth((t - 0.3) / 0.15) * (1 - smooth((t - 0.5) / 0.2));
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    head: [-0.2 * s, 0.1 * s, 0],
    R: {
      down: lerp(1.25, -1.15, s),
      fwd: lerp(0.12, 0.35 + 0.3 * peak, s),
      elbow: lerp(0.35, 0.25 - 0.15 * peak, s),
    },
    L: { down: lerp(1.25, 0.2, s), fwd: lerp(0.12, 0.1, s), elbow: lerp(0.35, 0.6, s) },
  };
});

const stretchYawn: Clip = spec((t, c) => {
  const up = bump(t, 0.2, 2.0, 0.6);
  const yawn = bump(t, 1.9, 3.1, 0.35);
  const tip = up * 0.05;
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    hips: [0, tip, 0],
    spine: [-0.1 * up - 0.03 * yawn, 0, sin(t * 17) * 0.02 * up],
    chest: [-0.16 * up, 0, 0],
    head: [-0.25 * up - 0.3 * yawn, 0, -0.06 * yawn],
    LL: { flex: 0, knee: 0, foot: 0.55 * up },
    RL: { flex: 0, knee: 0, foot: 0.55 * up },
    L: { down: lerp(1.25, -1.45, up), fwd: lerp(0.12, -0.12, up), elbow: lerp(0.35, 0.25, up) },
    R: {
      down: lerp(lerp(1.25, -1.45, up), 0.6, yawn),
      fwd: lerp(lerp(0.12, -0.12, up), 0.95, yawn),
      elbow: lerp(lerp(0.35, 0.25, up), 2.3, yawn),
      pronate: 0.4 * yawn,
    },
  };
});

const yawn: Clip = spec((t) => {
  const s = bump(t, 0.4, 2.3, 0.6);
  return {
    spine: [-0.05 * s, 0, 0],
    head: [-0.3 * s, 0, -0.06 * s],
    R: {
      down: lerp(1.25, 0.55, s),
      fwd: lerp(0.12, 1.0, s),
      elbow: lerp(0.35, 2.3, s),
      pronate: 0.4 * s,
    },
  };
});

const lookAround: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.9, 0.4);
  const sweep = sin(t * 1.9) * s;
  return {
    spine: [0, sweep * 0.1, 0],
    chest: [0, sweep * 0.12, 0],
    neck: [0, sweep * 0.2, 0],
    head: [-0.04 + sin(t * 1.3) * 0.08, sweep * 0.55, 0],
  };
});

const snapUp: Clip = spec((t, c) => {
  const jolt = Math.exp(-t * 6);
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    hips: [0, 0.04 * jolt, 0],
    spine: [-0.12 * jolt, 0, 0],
    head: [-0.35 * jolt, 0, 0],
    L: { down: 0.4 + 0.8 * (1 - jolt), fwd: 0.2, elbow: 0.5 },
    R: { down: 0.4 + 0.8 * (1 - jolt), fwd: 0.2, elbow: 0.5 },
  };
});

const embarrassed: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.4, 0.3);
  return {
    spine: [0.12 * s, 0, 0.03 * s],
    head: [0.3 * s, -0.25 * s, 0.1 * s],
    neck: [0.05 * s, 0, 0],
    R: {
      down: lerp(1.25, -0.2, s),
      fwd: lerp(0.12, -0.35, s),
      elbow: lerp(0.35, 1.9 + sin(t * 9) * 0.1, s),
      wrist: sin(t * 9) * 0.1 * s,
    },
    L: {
      down: lerp(1.25, 1.35, s),
      fwd: lerp(0.12, 0.55, s),
      twist: -0.7 * s,
      elbow: lerp(0.35, 1.6, s),
    },
  };
});

const laugh: Clip = spec((t, c) => {
  const s = bump(t, 0.05, 1.55, 0.2);
  const sh = sin(t * 26) * s;
  const sq = baseSquat(c, 0.01 * s);
  return {
    ...sq,
    hips: [0, sq.hips[1] + Math.abs(sin(t * 13)) * 0.01 * s, 0],
    spine: [0.12 * s + sh * 0.025, 0, 0],
    chest: [-0.05 * s, 0, 0],
    head: [-0.35 * s, 0, 0.05 * sh],
    L: { down: lerp(1.25, 0.7, s), fwd: lerp(0.12, 0.7, s), elbow: lerp(0.35, 1.4, s) },
    R: { down: lerp(1.25, 0.7, s), fwd: lerp(0.12, 0.7, s), elbow: lerp(0.35, 1.4, s) },
  };
});

const kick: Clip = (t, c, out) => {
  const back = smooth(t / 0.2);
  const strike = smooth((t - 0.2) / 0.08);
  const follow = smooth((t - 0.28) / 0.22);
  const flex = lerp(lerp(0, -0.7, back), 1.0, strike) + 0.55 * follow;
  const knee = lerp(lerp(0.1, 1.2, back), 0.1, strike) + 0.4 * follow;
  const sq = squat(c, 0.025, 0);
  toVec(
    {
      hips: [0, sq.hipsY * (1 - follow * 0.3) + 0.01 * strike, -0.02 * back],
      spine: [0.1 * back - 0.25 * strike - 0.1 * follow, 0.15 * strike, 0],
      head: [0.1 * back, 0, 0],
      LL: sq.leg,
      RL: { flex, knee, foot: lerp(0.2, 0.7, strike) },
      L: { down: lerp(1.25, 0.5, back), fwd: lerp(0.12, -0.3, back) + 0.5 * strike, elbow: 0.4 },
      R: { down: lerp(1.25, 0.55, back), fwd: lerp(0.12, 0.6, back) - 0.9 * strike, elbow: 0.4 },
    },
    out,
  );
};

const throwG: Clip = spec((t) => {
  const wind = smooth(t / 0.22);
  const whip = smooth((t - 0.22) / 0.14);
  const follow = smooth((t - 0.36) / 0.3);
  return {
    spine: [0.05 * whip, 0.25 * wind - 0.55 * whip, 0],
    head: [0, -0.1 * wind + 0.2 * whip, 0],
    R: {
      down: lerp(lerp(1.25, 0.2, wind), 0.7, whip) + 0.3 * follow,
      fwd: lerp(lerp(0.12, -0.5, wind), 1.4, whip) - 0.4 * follow,
      elbow: lerp(lerp(0.35, 1.4, wind), 0.2, whip),
    },
  };
});

const catchG: Clip = spec((t) => {
  const open = smooth(t / 0.18);
  const close = smooth((t - 0.2) / 0.15);
  return {
    spine: [0.04 * open, 0, 0],
    head: [0.06 * open, 0, 0],
    L: {
      down: lerp(1.25, 0.7, open),
      fwd: lerp(0.12, 1.15, open),
      yaw: lerp(0, 0.5 - 0.35 * close, open),
      elbow: lerp(0.35, 0.7 + 0.5 * close, open),
      pronate: 0.9 * open,
    },
    R: {
      down: lerp(1.25, 0.7, open),
      fwd: lerp(0.12, 1.15, open),
      yaw: lerp(0, -0.5 + 0.35 * close, open),
      elbow: lerp(0.35, 0.7 + 0.5 * close, open),
      pronate: 0.9 * open,
    },
  };
});

// A goalkeeper's dive: the body pitches forward, arms stretched toward the ball.
const dive: Clip = spec((t) => {
  const s = smooth(t / 0.25) * (1 - smooth((t - 0.55) / 0.25));
  return {
    hips: [0, 0.03 * s, 0],
    rot: [1.15 * s, 0, 0],
    spine: [-0.15 * s, 0, 0],
    head: [-0.5 * s, 0, 0],
    L: armUp({ down: lerp(1.25, -1.2, s), fwd: lerp(0.12, 0.5, s), elbow: 0.15 }),
    R: armUp({ down: lerp(1.25, -1.2, s), fwd: lerp(0.12, 0.5, s), elbow: 0.15 }),
    LL: { flex: 0.2 * s, knee: 0.3 * s },
    RL: { flex: -0.2 * s, knee: 0.5 * s },
  };
});

const sip: Clip = spec((t) => {
  const lift = smooth((t - 0.2) / 0.5) * (1 - smooth((t - 1.9) / 0.5));
  const tilt = bump(t, 0.9, 1.6, 0.25);
  return {
    head: [-0.2 * tilt, 0, 0.06 * tilt],
    spine: [-0.04 * tilt, 0, 0],
    R: {
      down: lerp(1.25, 0.55, lift),
      fwd: lerp(0.12, 1.0, lift),
      elbow: lerp(0.35, 2.35, lift),
      pronate: 0.6 * lift,
      wrist: -0.3 * tilt,
    },
  };
});

const knee =
  (side: 'L' | 'R'): Clip =>
  (t, c, out) => {
    const up = bump(t, 0.05, 0.4, 0.14);
    const sq = squat(c, 0.01, 0);
    const lift: LegSpec = { flex: 1.35 * up, knee: 1.6 * up, foot: 0.3 * up };
    const spec: Spec = {
      hips: [0, sq.hipsY + 0.02 * up, 0],
      spine: [-0.08 * up, 0, side === 'L' ? 0.05 * up : -0.05 * up],
      head: [-0.12 * up, 0, 0],
      LL: side === 'L' ? lift : sq.leg,
      RL: side === 'R' ? lift : sq.leg,
      L: { down: 0.55, fwd: 0.2, elbow: 0.5 },
      R: { down: 0.55, fwd: 0.2, elbow: 0.5 },
    };
    toVec(spec, out);
  };

const rpsPump: Clip = spec((t) => {
  const p = sin((t / 0.55) * Math.PI);
  return {
    R: { down: 0.75 - 0.9 * p, fwd: 1.0, elbow: 1.5 - 0.35 * p, pronate: 0.4 },
    spine: [0.04, 0, 0],
  };
});

const rpsThrow: Clip = spec((t) => {
  const s = smooth(t / 0.15) * (1 - smooth((t - 0.5) / 0.2));
  return {
    spine: [0.06 * s, 0, 0],
    R: {
      down: lerp(0.75, 0.55, s),
      fwd: lerp(1.0, 1.35, s),
      elbow: lerp(1.5, 0.5, s),
      pronate: 0.4,
    },
  };
});

const stackG: Clip = spec((t) => {
  const reach = smooth(t / 0.28);
  const lifted = smooth((t - 0.28) / 0.3);
  const place = smooth((t - 0.58) / 0.22);
  const L = lerp(lerp(1.25, 0.6, reach), 0.35, lifted);
  return {
    spine: [lerp(0.4 * reach, 0.1, lifted) - 0.05 * place, 0, 0],
    head: [lerp(0.35 * reach, 0.1, lifted), 0, 0],
    L: {
      down: L,
      fwd: lerp(lerp(0.12, 0.3, reach), 1.2, lifted),
      elbow: lerp(lerp(0.35, 1.3, reach), 0.9, lifted),
      pronate: 1.0,
    },
    R: {
      down: L,
      fwd: lerp(lerp(0.12, 0.3, reach), 1.2, lifted),
      elbow: lerp(lerp(0.35, 1.3, reach), 0.9, lifted),
      pronate: 1.0,
    },
  };
});

const castG: Clip = spec((t) => {
  const back = smooth(t / 0.3);
  const fwd = smooth((t - 0.3) / 0.15);
  return {
    spine: [-0.1 * back + 0.14 * fwd, 0, 0],
    R: {
      down: lerp(lerp(0.85, 0.2, back), 0.9, fwd),
      fwd: lerp(lerp(1.15, -0.2, back), 1.3, fwd),
      elbow: lerp(lerp(0.75, 1.4, back), 0.5, fwd),
    },
    L: { down: 0.85, fwd: 1.05, elbow: 0.85, pronate: 1.0 },
  };
});

const reel: Clip = spec((t) => {
  const crank = t * 12;
  const strain = bump(t, 0.05, 1.1, 0.2);
  return {
    spine: [-0.1 * strain, 0, sin(t * 14) * 0.03 * strain],
    head: [-0.1 * strain, 0, 0],
    R: { down: 0.85, fwd: 1.05 + cos(crank) * 0.2, elbow: 0.9 + sin(crank) * 0.4, pronate: 1.0 },
    L: { down: 0.8, fwd: 1.1, elbow: 0.8, pronate: 1.0 },
  };
});

const wobble: Clip = spec((t, c) => {
  const amp = Math.exp(-t * 1.4);
  const w = sin(t * 14) * amp;
  const sq = baseSquat(c, 0.03 * (0.5 + 0.5 * amp));
  return {
    ...sq,
    spine: [0.04, 0, 0.16 * w],
    head: [-0.1, 0, -0.1 * w],
    L: { down: 0.3 + 0.7 * w, fwd: 0.2, elbow: 0.5 },
    R: { down: 0.3 - 0.7 * w, fwd: 0.2, elbow: 0.5 },
  };
});

const tagG: Clip = spec((t) => {
  const s = bump(t, 0.0, 0.45, 0.14);
  return {
    spine: [0.1 * s, 0, 0],
    R: { down: lerp(1.25, 0.35, s), fwd: lerp(0.12, 1.3, s), elbow: lerp(0.35, 0.2, s) },
  };
});

const sitDownG: Clip = (t, c, out) => {
  const k = smooth(t / 0.5);
  const squatK = Math.sin(Math.min(1, t / 0.5) * Math.PI) * 0.4;
  toVec(
    {
      hips: [0, lerp(0, sitDrop(c), k), -0.02 * squatK],
      spine: [0.3 * squatK - 0.1 * k, 0, 0],
      head: [-0.1 * squatK, 0, 0],
      LL: { flex: lerp(0, 1.4, k), knee: lerp(0, 0.7, k) + 1.3 * squatK, foot: 0.1 * k },
      RL: { flex: lerp(0, 1.4, k), knee: lerp(0, 0.7, k) + 1.3 * squatK, foot: 0.1 * k },
      L: { down: lerp(1.25, 1.0, k), fwd: lerp(0.12, -0.5, k) + 0.6 * squatK, elbow: 0.3 },
      R: { down: lerp(1.25, 1.0, k), fwd: lerp(0.12, -0.5, k) + 0.6 * squatK, elbow: 0.3 },
    },
    out,
  );
};

const standUpG: Clip = (t, c, out) => {
  const k = 1 - smooth(t / 0.42);
  const squatK = Math.sin(Math.min(1, t / 0.42) * Math.PI) * 0.45;
  toVec(
    {
      hips: [0, lerp(0, sitDrop(c), k), -0.03 * squatK],
      spine: [0.4 * squatK - 0.1 * k, 0, 0],
      head: [-0.15 * squatK, 0, 0],
      LL: {
        flex: lerp(0, 1.4, k) + 0.5 * squatK,
        knee: lerp(0, 0.7, k) + 1.3 * squatK,
        foot: 0.1 * k,
      },
      RL: {
        flex: lerp(0, 1.4, k) + 0.5 * squatK,
        knee: lerp(0, 0.7, k) + 1.3 * squatK,
        foot: 0.1 * k,
      },
      L: { down: lerp(1.25, 1.0, k), fwd: lerp(0.12, -0.5, k) + 0.8 * squatK, elbow: 0.3 },
      R: { down: lerp(1.25, 1.0, k), fwd: lerp(0.12, -0.5, k) + 0.8 * squatK, elbow: 0.3 },
    },
    out,
  );
};

const signature: Clip = spec((t, c) => {
  const s = ramp(t, 0, 0.2);
  const bounce = Math.abs(sin(t * 7)) * 0.06 * s;
  const w = sin(t * 13) * 0.12 * s;
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    hips: [0, bounce, 0],
    spine: [-0.1 * s, 0, 0],
    head: [-0.25 * s, sin(t * 3.5) * 0.3 * s, sin(t * 7) * 0.05 * s],
    L: { down: lerp(1.25, -1.1 + w, s), fwd: 0.12, elbow: lerp(0.35, 0.3, s) },
    R: { down: lerp(1.25, -1.1 - w, s), fwd: 0.12, elbow: lerp(0.35, 0.3, s) },
    LL: { flex: bounce * 4, knee: bounce * 7, foot: 0.3 * s },
    RL: { flex: bounce * 4, knee: bounce * 7, foot: 0.3 * s },
  };
});

const wipeBrow: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.4, 0.3);
  const sweep = sin(t * 8) * 0.25 * s;
  return {
    head: [0.15 * s, 0, 0],
    spine: [0.05 * s, 0, 0],
    R: { down: lerp(1.25, 0.1, s), fwd: lerp(0.12, 0.4, s), elbow: lerp(0.35, 2.3 + sweep, s) },
  };
});

const scratch: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.5, 0.3);
  const w = sin(t * 14) * s;
  return {
    head: [0.05 * s, 0.1 * s, 0.1 * s],
    R: {
      down: lerp(1.25, -0.5, s),
      fwd: lerp(0.12, 0.25, s),
      elbow: lerp(0.35, 2.05 + w * 0.15, s),
      wrist: w * 0.2,
    },
  };
});

const cheerJump: Clip = spec((t, c) => {
  const k = sin((t / 0.7) * Math.PI);
  const s = bump(t, 0.0, 0.7, 0.12);
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    hips: [0, 0.1 * k, 0],
    spine: [-0.1 * s, 0, 0],
    head: [-0.25 * s, 0, 0],
    L: { down: lerp(1.25, -1.2, s), fwd: 0.1, elbow: 0.4 },
    R: { down: lerp(1.25, -1.2, s), fwd: 0.1, elbow: 0.4 },
    LL: { flex: 0.5 * k, knee: 0.8 * k, foot: 0.3 * k },
    RL: { flex: 0.35 * k, knee: 0.6 * k, foot: 0.3 * k },
  };
});

const point: Clip = spec((t) => {
  const s = bump(t, 0.1, 1.1, 0.25);
  return {
    head: [-0.05 * s, 0.2 * s, 0],
    R: { down: lerp(1.25, 0.3, s), fwd: lerp(0.12, 1.2, s), elbow: lerp(0.35, 0.15, s) },
  };
});

const pokeSquash: Clip = spec((t, c) => {
  const k = sin(smooth(t / 0.5) * Math.PI);
  const sq = baseSquat(c, 0.09 * k);
  return {
    ...sq,
    spine: [0.2 * k, 0, 0],
    head: [-0.15 * k, 0, 0],
    L: { down: lerp(1.25, 0.8, k), fwd: lerp(0.12, 0.6, k), elbow: lerp(0.35, 1.2, k) },
    R: { down: lerp(1.25, 0.8, k), fwd: lerp(0.12, 0.6, k), elbow: lerp(0.35, 1.2, k) },
  };
});

const peekKeys = keyframes([
  [0, { spine: [0.04, 0, 0.0] }],
  [0.35, { spine: [0.04, 0, 0.18], R: { down: -0.4, fwd: 0.7, elbow: 0.7 } }],
  [
    0.8,
    { spine: [0.04, 0, 0.22], head: [0.0, 0.2, -0.3], R: { down: -0.3, fwd: 0.75, elbow: 0.7 } },
  ],
  [
    1.2,
    { spine: [0.04, 0, 0.22], head: [0.0, -0.2, -0.3], R: { down: -0.3, fwd: 0.75, elbow: 0.7 } },
  ],
]);
const peekIn: Clip = (t, _c, out) => peekKeys(t, out);

const duck: Clip = spec((t, c) => {
  const k = smooth(t / 0.18);
  const sq = baseSquat(c, 0.1 * k);
  return { ...sq, spine: [0.3 * k, 0, 0], head: [0.25 * k, 0, 0] };
});

const flipPage: Clip = spec((t) => {
  const s = bump(t, 0.05, 0.85, 0.2);
  return {
    R: {
      down: lerp(0.9, 0.55, s),
      fwd: 1.1,
      yaw: lerp(-0.4, -0.65, s),
      elbow: lerp(0.95, 0.6, s),
      pronate: 1.0,
    },
  };
});

const tiptoe: Clip = spec((t, c) => {
  const s = bump(t, 0.1, 1.3, 0.3);
  const sq = baseSquat(c, 0);
  return {
    ...sq,
    hips: [0, 0.035 * s, 0],
    spine: [0.1 * s, 0, 0],
    head: [-0.15 * s, 0.1 * sin(t * 2.4), 0],
    LL: { flex: 0.05, knee: 0.05, foot: 0.6 * s },
    RL: { flex: 0.05, knee: 0.05, foot: 0.6 * s },
    L: { down: lerp(1.25, 0.9, s), fwd: lerp(0.12, 0.5, s), elbow: lerp(0.35, 0.9, s) },
    R: { down: lerp(1.25, 0.9, s), fwd: lerp(0.12, 0.5, s), elbow: lerp(0.35, 0.9, s) },
  };
});

const slumpIn: Clip = spec((t, c) => {
  const s = smooth(t / 0.5) * (1 - smooth((t - 0.6) / 0.2) * 0);
  const sq = baseSquat(c, 0.03 * s);
  return {
    ...sq,
    spine: [0.42 * s, 0, 0],
    chest: [0.2 * s, 0, 0],
    head: [0.5 * s, 0, 0],
    L: { down: lerp(1.25, 1.3, s), fwd: lerp(0.12, 0.22, s), elbow: 0.25 },
    R: { down: lerp(1.25, 1.3, s), fwd: lerp(0.12, 0.22, s), elbow: 0.25 },
  };
});

const fold: Clip = spec((t) => {
  const s = bump(t, 0.05, 1.15, 0.2);
  return {
    head: [0.3 * s, 0, 0],
    L: {
      down: lerp(1.25, 0.9, s),
      fwd: lerp(0.12, 1.1, s),
      yaw: 0.45 * s,
      elbow: lerp(0.35, 1.0, s),
      pronate: 1.1 * s,
    },
    R: {
      down: lerp(1.25, 0.9, s),
      fwd: lerp(0.12, 1.1, s),
      yaw: -0.45 * s,
      elbow: lerp(0.35, 1.0, s),
      pronate: 1.1 * s,
    },
  };
});

const shakeHead: Clip = spec((t) => {
  const s = bump(t, 0.05, 0.95, 0.15);
  return { head: [0.04 * s, sin(t * 16) * 0.35 * s, 0] };
});

// ---- event reactions (shared/animationReactions.ts)

const facepalm: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.1, 0.4);
  const hold = bump(t, 0.45, 1.8, 0.25);
  const no = sin(t * 7.5) * 0.09 * hold;
  return {
    spine: [0.1 * s, 0, 0],
    chest: [0.05 * s - 0.012 * sin(t * 2.6) * hold, 0, 0],
    neck: [0.08 * s, 0, 0],
    head: [0.32 * s, no, 0.05 * s],
    R: {
      down: lerp(1.25, 1.0, s),
      fwd: lerp(0.12, 1.0, s),
      yaw: 0.2 * s,
      elbow: lerp(0.35, 2.2, s),
      pronate: 0.35 * s,
      wrist: -0.2 * s,
    },
  };
});

const fistPump: Clip = spec((t) => {
  const s = bump(t, 0.05, 1.3, 0.22);
  const pull = bump(t, 0.4, 0.78, 0.14);
  return {
    spine: [-0.04 * s + 0.03 * pull, 0, 0],
    head: [-0.1 * s + 0.12 * pull, 0.06 * s, 0.03 * s],
    R: {
      down: lerp(1.25, lerp(1.0, 1.35, pull), s),
      fwd: lerp(0.12, 0.4, s),
      yaw: -0.4 * s,
      elbow: lerp(0.35, lerp(1.8, 2.3, pull), s),
      pronate: 0.5 * s,
    },
  };
});

const footTap: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.9, 0.35);
  const beat = Math.max(0, sin(t * Math.PI * 2 * 2.1 - Math.PI / 2));
  const tap = beat * beat * s;
  return {
    RL: { flex: 0.2 * tap, knee: 0.55 * tap, foot: -0.42 * tap },
  };
});

/** A glance at the watch (still waiting) */
const watchCheck: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.5, 0.4);
  const wrist = smooth((t - 0.5) / 0.3) * (1 - smooth((t - 1.2) / 0.3)) + smooth((t - 1.65) / 0.3);
  const w = Math.min(1, wrist);
  return {
    neck: [0.1 * s * w, -0.04 * s * w, 0],
    head: [lerp(-0.06, 0.34, w) * s, lerp(0.18, 0.12, w) * s, 0.05 * s],
    L: {
      down: lerp(1.25, 1.2, s),
      fwd: lerp(0.12, 0.5, s),
      yaw: -0.8 * s,
      elbow: lerp(0.35, 1.8, s),
      pronate: 0.5 * s,
      wrist: (-0.25 + sin(t * 9) * 0.04 * w) * s,
    },
  };
});

const phew: Clip = spec((t) => {
  const s = bump(t, 0.1, 2.3, 0.4);
  const lean = smooth((t - 0.1) / 0.45) * (1 - smooth((t - 1.55) / 0.5));
  const breath = bump(t, 0.7, 1.7, 0.3);
  const wipe = bump(t, 0.45, 1.5, 0.3);
  const sweep = sin(t * 8) * 0.22 * wipe;
  return {
    spine: [-0.1 * lean + 0.04 * breath, 0, 0],
    chest: [-0.1 * lean + 0.03 * breath, 0, 0],
    neck: [-0.05 * lean, 0, 0],
    head: [-0.22 * lean + 0.2 * breath, 0.05 * s, 0],
    R: {
      down: lerp(1.25, 1.0, wipe),
      fwd: lerp(0.12, 1.0, wipe),
      yaw: 0.2 * wipe,
      elbow: lerp(0.35, 2.2 + sweep, wipe),
      pronate: 0.3 * wipe,
    },
  };
});

export const GESTURE_CLIPS: Readonly<Record<GestureId, Clip>> = {
  wave,
  nod,
  shrug,
  salute,
  giggle,
  startle,
  dust_off: dustOff,
  bow,
  dizzy,
  thumbs_up: thumbsUp,
  clap,
  hi5_reach: hi5Reach,
  stretch_yawn: stretchYawn,
  yawn,
  look_around: lookAround,
  snap_up: snapUp,
  embarrassed,
  laugh,
  kick,
  throw: throwG,
  catch: catchG,
  dive,
  sip,
  knee_l: knee('L'),
  knee_r: knee('R'),
  rps_pump: rpsPump,
  rps_throw: rpsThrow,
  stack: stackG,
  cast: castG,
  reel,
  wobble,
  tag: tagG,
  sit_down: sitDownG,
  stand_up: standUpG,
  signature,
  wipe_brow: wipeBrow,
  scratch,
  cheer_jump: cheerJump,
  point,
  poke_squash: pokeSquash,
  peek_in: peekIn,
  duck,
  flip_page: flipPage,
  tiptoe,
  slump_in: slumpIn,
  fold,
  shake_head: shakeHead,
  facepalm,
  fist_pump: fistPump,
  foot_tap: footTap,
  watch_check: watchCheck,
  phew,
};

export function samplePose(id: PoseId, t: number, ctx: ClipCtx): Vec {
  const v = newVec();
  POSE_CLIPS[id](t, ctx, v);
  return v;
}

export function sampleGesture(id: GestureId, t: number, ctx: ClipCtx): Vec {
  const v = newVec();
  GESTURE_CLIPS[id](t, ctx, v);
  return v;
}
