import type { ClipId } from './stateMap';
import type { Pose } from './pose';

export interface ClipParams {
  // Sit on the chair (thighs forward, hips lowered) instead of standing.
  seated: boolean;
  sitDrop: number;
  walkPhase: number;
  /** Hips height at rest (rig metrics), for clips that sit on the floor. Defaults to 0.5. */
  hipsY?: number;
}

export type Clip = (pose: Pose, t: number, p: ClipParams) => void;

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
export const bump = (x: number, a: number, b: number, f: number) =>
  smooth((x - a) / f) * (1 - smooth((x - (b - f)) / f));

// How far the big red button is pressed (0..1) at clip time t. Shared with the button prop.
export function buttonPress(t: number): number {
  const c = t % 1.4;
  return bump(c, 0.5, 0.95, 0.15);
}

export function pageFlipAmount(t: number): number {
  return bump(t % 2.2, 0.9, 2.0, 0.5);
}

export function base(pose: Pose, p: ClipParams): void {
  if (p.seated) {
    pose.hips.y = -p.sitDrop;
    // Knees together, thighs parallel (never spread: see AnimationPlayer's seat layer).
    pose.leg('left', { flex: 1.5, knee: 1.5, out: 0 });
    pose.leg('right', { flex: 1.5, knee: 1.5, out: 0 });
  }
  pose.arm('left', { down: 1.35 });
  pose.arm('right', { down: 1.35 });
}

export const TYPING_HIPS_FORWARD = 0.03;

export function typingPose(pose: Pose, p: ClipParams, l = 0, r = 0, amount = 1, lean = 0): void {
  // Leaning in is what brings the keys within an arm's length
  pose.rot('spine', 0.08 + lean * 0.4);
  pose.rot('chest', 0.22 + lean * 0.6);
  if (p.seated) pose.hips.z += TYPING_HIPS_FORWARD;
  for (const [side, w, s] of [
    ['left', l, 1],
    ['right', r, -1],
  ] as const) {
    pose.arm(side, {
      down: 1.389,
      fwd: 0.641 + w * 0.04 * amount,
      yaw: s * 0.263,
      twist: -0.687,
      elbow: 0.841 + w * 0.07 * amount,
      pronate: 0.6,
      wrist: w * 0.15 * amount,
    });
    // Fingers curved over the keys, not curled into a fist (the closer camera showed claws)
    pose.hand(side, 0.26 + 0.1 * w * amount, 0.3);
  }
}

const idle: Clip = (pose, t, p) => {
  base(pose, p);
  // Arms rest in the lap
  const c = t % 22;
  const stretch = bump(c, 16, 19, 0.9);
  const lean = -0.1 + 0.03 * Math.sin(t * 0.6);
  pose.rot('spine', lean * 0.6 - stretch * 0.05);
  pose.rot('chest', lean * 0.5 - stretch * 0.1);
  const arm = {
    down: lerp(1.05, -0.45, stretch),
    fwd: lerp(0.35, 0.05, stretch),
    elbow: lerp(1.0, 0.45, stretch),
    pronate: 0.5,
  };
  pose.arm('left', arm);
  pose.arm('right', arm);
  pose.rot('head', lerp(0.02, -0.1, stretch));
};

const thinking: Clip = (pose, t, p) => {
  base(pose, p);
  pose.rot('spine', -0.04);
  pose.rot('chest', 0.02);
  // Right hand at the chin; it taps in bursts.
  const burst = Math.max(0, Math.sin(t * 1.1)) > 0.35 ? 1 : 0;
  const tap = Math.sin(t * 14) * 0.05 * burst;
  pose.arm('right', { down: 0.8, fwd: 0.8, elbow: 2.25 + tap, pronate: -0.3, wrist: 0.2 });
  // Left forearm props up the right elbow.
  pose.arm('left', { down: 1.0, fwd: 0.55, twist: -0.9, elbow: 1.7 });
  pose.rot('head', -0.12, Math.sin(t * 0.5) * 0.25 + 0.15, -0.1);
  pose.rot('neck', 0, 0, -0.04);
};

const reading: Clip = (pose, t, p) => {
  base(pose, p);
  // The papers are 0.37 to the left of the seat and 0.35 ahead (ActorProps moves them there)
  pose.rot('spine', 0.12, 0.1, 0);
  pose.rot('chest', 0.2, 0.1, 0);
  // eyes sweep across the page.
  pose.rot('head', 0.3, 0.1 + Math.sin(t * 1.6) * 0.15, 0);
  const flip = pageFlipAmount(t);
  pose.arm('left', {
    down: 0.99,
    fwd: 0.848,
    yaw: 0.383,
    twist: -0.145,
    elbow: 0.25,
    pronate: -0.2,
    wrist: 0.1,
  });
  pose.arm('right', {
    down: lerp(1.088, 0.9, flip),
    fwd: lerp(0.534, 0.7, flip),
    yaw: 0.274,
    twist: -0.84,
    elbow: lerp(0.667, 0.9, flip),
    pronate: 1.2,
    wrist: lerp(0.1, -0.2, flip),
  });
};

const editing: Clip = (pose, t, p) => {
  base(pose, p);
  // Fast typing: hands alternate at 12-16 Hz
  typingPose(pose, p, Math.sin(t * 25), Math.sin(t * 25 + 2.3));
  pose.rot('head', 0.05 + Math.sin(t * 5) * 0.015, Math.sin(t * 0.7) * 0.05, 0);
};

const running: Clip = (pose, t, p) => {
  base(pose, p);
  const press = buttonPress(t);
  // The button is 0.37 to the left of the seat and 0.35 ahead (ActorProps moves it there).
  pose.rot('spine', 0.12, -0.1, -0.1);
  pose.rot('chest', 0.2, -0.1, -0.08);
  pose.rot('head', 0.05 + press * 0.1, 0.25, 0);
  // Left arm reaches out to the big red button and slams it
  pose.arm('left', {
    down: 0.397 + press * 0.1,
    fwd: 0.381 + press * 0.12,
    yaw: 0.17,
    twist: -0.394,
    elbow: 0.328 - press * 0.1,
    pronate: -0.4 + press * 0.5,
    wrist: -0.2,
  });
  pose.arm('right', {
    down: 1.389,
    fwd: 0.641,
    yaw: -0.263,
    twist: -0.687,
    elbow: 0.841,
    pronate: 0.6,
  });
};

const web: Clip = (pose, t, p) => {
  base(pose, p);
  pose.rot('spine', 0.1);
  pose.rot('chest', 0.07);
  pose.rot('head', 0.22, Math.sin(t * 0.8) * 0.25, 0);
  // right hand to the chin, left hand nudges the globe
  pose.arm('right', { down: 0.8, fwd: 0.8, elbow: 2.2, pronate: -0.3, wrist: 0.2 });
  pose.arm('left', {
    down: 0.7,
    fwd: 1.05,
    elbow: 0.55,
    pronate: 0.9,
    wrist: Math.sin(t * 2) * 0.3,
  });
};

const needsApproval: Clip = (pose, t, p) => {
  base(pose, p);
  pose.hips.y += Math.abs(Math.sin(t * 4)) * 0.02;
  pose.rot('spine', -0.04);
  pose.rot('head', -0.08, 0, -0.1);
  // Right hand up and waving, left hand on the hip
  pose.arm('right', {
    down: -1.35,
    fwd: 0,
    elbow: 0.35 + Math.sin(t * 7) * 0.35,
    wrist: Math.sin(t * 7) * 0.2,
  });
  pose.arm('left', { down: 0.75, fwd: -0.1, twist: -1.3, elbow: 1.9 });
};

const error: Clip = (pose, t, p) => {
  base(pose, p);
  const sob = Math.sin(t * 9) * 0.012;
  pose.rot('spine', 0.32 + sob);
  pose.rot('chest', 0.12);
  pose.rot('head', 0.5 + sob * 2);
  pose.arm('left', { down: 0.8, fwd: 0.95, twist: -0.3, elbow: 2.35, pronate: 0.4 });
  pose.arm('right', { down: 0.8, fwd: 0.95, twist: -0.3, elbow: 2.35, pronate: 0.4 });
};

const blocked: Clip = (pose, t, p) => {
  base(pose, p);
  // Arms crossed; every ~4.5s they open into a shrug and fold back.
  const shrug = bump(t % 4.5, 2.4, 3.6, 0.35);
  pose.rot('spine', -0.05);
  pose.rot('chest', 0.0);
  pose.rot('neck', 0, 0, shrug * 0.12);
  pose.rot('head', -0.04 * shrug, 0, -0.06 + shrug * 0.16);
  pose.hips.y += shrug * 0.012;
  pose.arm('left', {
    down: lerp(0.8, 1.0, shrug),
    fwd: lerp(0.75, 0.3, shrug),
    twist: lerp(-1.25, -0.4, shrug),
    elbow: lerp(2.4, 1.5, shrug),
    pronate: shrug * 0.8,
  });
  pose.arm('right', {
    down: lerp(0.8, 1.0, shrug),
    fwd: lerp(0.55, 0.3, shrug),
    twist: lerp(-1.25, -0.4, shrug),
    elbow: lerp(2.4, 1.5, shrug),
    pronate: shrug * 0.8,
  });
};

const done: Clip = (pose, t, p) => {
  base(pose, p);
  pose.hips.y += Math.abs(Math.sin(t * 6)) * 0.035;
  pose.rot('spine', -0.08);
  pose.rot('head', -0.2, Math.sin(t * 3) * 0.2, Math.sin(t * 6) * 0.05);
  pump(pose, t);
};

function pump(pose: Pose, t: number): void {
  const w = Math.sin(t * 12) * 0.2;
  pose.arm('left', { down: -1.25 + w, fwd: 0.1, elbow: 0.5 + w });
  pose.arm('right', { down: -1.25 - w, fwd: 0.1, elbow: 0.5 - w });
}

const subagent: Clip = (pose, t, p) => {
  base(pose, p);
  pose.rot('spine', 0.04, -0.15);
  // Right arm flicks out to send the little helper off; head follows it.
  const flick = Math.sin(t * 3.2) * 0.12;
  pose.arm('right', { down: 0.25 + flick, fwd: 0.3, elbow: 0.2 + flick, pronate: 0.6 });
  pose.arm('left', { down: 0.95, fwd: 0.78, elbow: 1.3, pronate: 1.2 });
  pose.rot('head', 0.05, -0.45, 0);
};

const walk: Clip = (pose, _t, p) => {
  const s = Math.sin(p.walkPhase);
  const c = Math.cos(p.walkPhase);
  pose.hips.y = -0.012 + Math.abs(s) * 0.03 - 0.02;
  pose.rot('spine', 0.07, s * 0.12);
  pose.rot('chest', 0.02, -s * 0.1);
  pose.rot('head', 0, -s * 0.04);
  pose.leg('left', { flex: 0.6 * s, knee: 0.1 + 0.75 * Math.max(0, c) });
  pose.leg('right', { flex: -0.6 * s, knee: 0.1 + 0.75 * Math.max(0, -c) });
  pose.arm('left', { down: 1.3, fwd: -0.55 * s, elbow: 0.45 });
  pose.arm('right', { down: 1.3, fwd: 0.55 * s, elbow: 0.45 });
};

// Faster and bigger than walk: leaning in, elbows bent, arms and legs swinging wide.
const run: Clip = (pose, _t, p) => {
  const s = Math.sin(p.walkPhase);
  const c = Math.cos(p.walkPhase);
  pose.hips.y = -0.05 + Math.abs(s) * 0.06;
  pose.rot('spine', 0.2, s * 0.2);
  pose.rot('chest', 0.06, -s * 0.18);
  pose.rot('head', -0.1, -s * 0.05);
  pose.leg('left', { flex: 0.95 * s, knee: 0.2 + 1.2 * Math.max(0, c) });
  pose.leg('right', { flex: -0.95 * s, knee: 0.2 + 1.2 * Math.max(0, -c) });
  pose.arm('left', { down: 1.15, fwd: -0.95 * s, elbow: 1.2 });
  pose.arm('right', { down: 1.15, fwd: 0.95 * s, elbow: 1.2 });
};

export const CLIPS: Record<ClipId, Clip> = {
  idle,
  thinking,
  reading,
  editing,
  running,
  web,
  needs_approval: needsApproval,
  error,
  blocked,
  done,
  subagent,
  walk,
  run,
};
