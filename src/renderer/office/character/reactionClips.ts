// The reaction motions

import {
  REACTION_SECONDS,
  type AnimalReaction,
  type ReactionKind,
  ANIMAL_FORM,
} from '@shared/animationReactions';
import { addProc } from './catalog';
import { bump, lerp, type Clip } from './clips';
import type { ExpressionTarget } from './expressions';
import type { ArmPose, Pose, Side } from './pose';

// The reactions that are layers over the current clip, not clips of their own.
export const LAYER_REACTIONS: readonly ReactionKind[] = ['footTap', 'watchCheck'];

export const isClipReaction = (kind: ReactionKind): boolean => !LAYER_REACTIONS.includes(kind);

export function reactionClipId(kind: ReactionKind, side: Side = 'right'): string {
  if (kind === 'highFive' && side === 'left') return 'react.highFiveLeft';
  return `react.${kind}`;
}

export function animalReactionRef(kind: ReactionKind): string {
  const form: AnimalReaction = ANIMAL_FORM[kind];
  return `proc:animal.react.${form}`;
}

// the face each reaction wears while it plays (eased in by the rig)
export const REACTION_FACE: Readonly<Partial<Record<ReactionKind, ExpressionTarget>>> = {
  facepalm: { sad: 0.55, relaxed: 0.1 },
  headShake: { sad: 0.3, relaxed: 0.2 },
  fistPump: { happy: 0.85 },
  phew: { relaxed: 0.75, happy: 0.2 },
  stretchYawn: { relaxed: 0.55 },
  highFive: { happy: 0.9 },
  watchCheck: { neutral: 0.7, surprised: 0.1 },
  footTap: { relaxed: 0.2, angry: 0.08 },
};

export function reactionAmount(kind: ReactionKind, t: number): number {
  const total = REACTION_SECONDS[kind];
  return bump(t, 0, total, 0.45);
}

export type FullArm = Required<ArmPose>;
const REST_SEATED: FullArm = {
  down: 1.05,
  fwd: 0.35,
  yaw: 0,
  twist: 0,
  elbow: 1.0,
  pronate: 0.5,
  wrist: 0,
};
const REST_STANDING: FullArm = {
  down: 1.35,
  fwd: 0,
  yaw: 0,
  twist: 0,
  elbow: 0.08,
  pronate: 0,
  wrist: 0,
};
const restArm = (seated: boolean): FullArm => (seated ? REST_SEATED : REST_STANDING);

// One arm eased from its resting pose (lap when seated, at the side when standing) toward `target`
// by k.
export function armTo(
  pose: Pose,
  seated: boolean,
  side: Side,
  target: Partial<ArmPose>,
  k: number,
): void {
  const rest = restArm(seated);
  const goal: FullArm = { ...rest, ...target };
  pose.arm(side, {
    down: lerp(rest.down, goal.down, k),
    fwd: lerp(rest.fwd, goal.fwd, k),
    yaw: lerp(rest.yaw, goal.yaw, k),
    twist: lerp(rest.twist, goal.twist, k),
    elbow: lerp(rest.elbow, goal.elbow, k),
    pronate: lerp(rest.pronate, goal.pronate, k),
    wrist: lerp(rest.wrist, goal.wrist, k),
  });
}

export function rest(pose: Pose, seated: boolean, sitDrop: number): void {
  if (seated) {
    pose.hips.y = -sitDrop;
    pose.leg('left', { flex: 1.5, knee: 1.5, out: 0 });
    pose.leg('right', { flex: 1.5, knee: 1.5, out: 0 });
  }
  armTo(pose, seated, 'left', {}, 0);
  armTo(pose, seated, 'right', {}, 0);
}

function add(kind: ReactionKind, id: string, fn: Clip): void {
  addProc(id, fn, REACTION_SECONDS[kind], { oneShot: true });
}

add('facepalm', 'react.facepalm', (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.1, 2.15, 0.6);
  const contact = bump(t, 0.55, 1.85, 0.35);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.5, fwd: 1.2, yaw: 0.42, elbow: 2.55, pronate: -0.55, wrist: 0.3 },
    k,
  );
  pose.hand('right', 0.12, 0.3);
  // the left hand drops a little, as if the arm went limp
  armTo(pose, p.seated, 'left', { down: p.seated ? 1.15 : 1.4, elbow: p.seated ? 0.85 : 0.05 }, k);
  pose.rot('spine', 0.08 * k);
  pose.rot('chest', 0.1 * k);
  pose.rot('head', 0.3 * k, Math.sin(t * 4.2) * 0.07 * contact, -0.05 * k);
  pose.rot('neck', 0.08 * k);
  pose.mouth = bump(t, 1.2, 2.0, 0.35) * 0.18;
});

add('headShake', 'react.headShake', (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.05, 1.55, 0.35);
  const decay = 1 - 0.45 * Math.min(1, t / 1.6);
  const shake = Math.sin(t * 10.5) * 0.3 * k * decay;
  pose.rot('head', 0.1 * k, shake, 0);
  pose.rot('neck', 0.03 * k, shake * 0.4, 0);
  pose.rot('chest', 0.04 * k);
  // both elbows come up a touch, palms toward the ceiling: a small "oh well"
  armTo(
    pose,
    p.seated,
    'left',
    { elbow: (p.seated ? 1.0 : 0.08) + 0.3, pronate: p.seated ? 0.1 : 0.25 },
    k,
  );
  armTo(
    pose,
    p.seated,
    'right',
    { elbow: (p.seated ? 1.0 : 0.08) + 0.3, pronate: p.seated ? 0.1 : 0.25 },
    k,
  );
  pose.mouth = bump(t, 0.9, 1.5, 0.25) * 0.12;
});

add('fistPump', 'react.fistPump', (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.05, 1.35, 0.3);
  const pull = bump(t, 0.4, 0.85, 0.14);
  armTo(
    pose,
    p.seated,
    'right',
    {
      down: lerp(0.7, 0.95, pull),
      fwd: lerp(0.55, 0.85, pull),
      elbow: lerp(1.95, 1.35, pull),
      pronate: 0.3,
    },
    k,
  );
  pose.hand('right', lerp(0.3, 1, k), lerp(0.25, 0.7, k));
  pose.rot('head', -0.1 * k + 0.12 * pull, 0, 0);
  pose.rot('spine', -0.02 * k);
  pose.rot('chest', -0.03 * k + 0.02 * pull);
  if (!p.seated) pose.hips.y += pull * 0.012;
});

// ---- stretch and yawn

add('stretchYawn', 'react.stretchYawn', (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const k = bump(t, 0.25, 3.2, 0.95);
  for (const side of ['left', 'right'] as const) {
    armTo(pose, p.seated, side, { down: -1.4, fwd: -0.12, elbow: 0.25, pronate: 0.3 }, k);
    pose.hand(side, lerp(0.28, 0.55, k), lerp(0.25, 0.4, k));
  }
  pose.rot('spine', -0.1 * k);
  pose.rot('chest', -0.22 * k);
  pose.rot('head', -0.3 * k, 0, 0);
  pose.rot('neck', -0.08 * k);
  pose.mouth = bump(t, 0.95, 2.55, 0.5) * 0.85;
  pose.hips.y += k * 0.008;
});

add('phew', 'react.phew', (pose, t, p) => {
  rest(pose, p.seated, p.sitDrop);
  const lean = bump(t, 0.1, 2.3, 0.6);
  const armK = bump(t, 0.2, 1.85, 0.45);
  const wipe = bump(t, 0.5, 1.5, 0.2) * Math.sin((t - 0.5) * 7.5);
  armTo(
    pose,
    p.seated,
    'right',
    { down: 0.38, fwd: 1.2, yaw: 0.2 + wipe * 0.18, elbow: 2.35, pronate: -0.5, wrist: 0.25 },
    armK,
  );
  pose.hand('right', 0.2, 0.3);
  armTo(pose, p.seated, 'left', { down: p.seated ? 1.12 : 1.4 }, lean);
  pose.rot('spine', -0.12 * lean);
  pose.rot('chest', -0.1 * lean);
  pose.rot('head', -0.2 * lean + 0.1 * bump(t, 1.3, 2.2, 0.3), Math.sin(t * 1.6) * 0.05 * lean, 0);
  pose.mouth = bump(t, 0.25, 1.45, 0.35) * 0.4;
});

function highFive(side: Side): Clip {
  return (pose, t, p) => {
    rest(pose, p.seated, p.sitDrop);
    const k = bump(t, 0.0, 1.15, 0.3);
    const slap = bump(t, 0.38, 0.66, 0.09);
    armTo(
      pose,
      p.seated,
      side,
      { down: 1.0, fwd: 1.75 + slap * 0.18, elbow: 0.35 - slap * 0.1, pronate: 0.0 },
      k,
    );
    pose.hand(side, lerp(0.28, 0.05, k), lerp(0.25, 0.1, k));
    pose.rot('head', -0.08 * k, 0, 0);
    pose.rot('chest', -0.03 * k + 0.03 * slap);
  };
}
add('highFive', 'react.highFive', highFive('right'));
add('highFive', 'react.highFiveLeft', highFive('left'));
