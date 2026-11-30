export const POSE_IDS = [
  'stand',
  'crouch',
  'jump_up',
  'jump_down',
  'sit_kick', // sits on the floor, shins swinging out of phase
  'sit_type', // sits cross-legged, typing on a laptop in the lap
  'sit_read',
  'sit_idle',
  'sit_chat', // sits facing a friend, hands gesturing
  'sit_fish',
  'sit_lean',
  'prone_read', // lying on the stomach, feet kicking in the air
  'dangle', // held by the collar
  'tumble',
  'slump', // error: head down, arms hanging
  'doze', // dozing on its feet
  'think', // chin in hand
  'flag',
  'press', // slamming the big button
  'read_stand', // reading a held book
  'globe', // spinning a small globe
  'peek',
  'keeper', // goalkeeper stance
  'kick_ready',
  'build',
  'lift', // holding a friend up
  'ride', // riding piggyback
  'carry_back', // carrying a friend piggyback
  'juggle',
  'rps_ready',
  'fold_plane',
  'throw_ready',
  'cheer', // arms up, bouncing
  'arms_crossed', // blocked: arms crossed, an occasional shrug
  'flick', // sending a helper off (the parent of a subagent)
  'carry',
] as const;
export type PoseId = (typeof POSE_IDS)[number];

export type GestureMask = 'upper' | 'full' | 'torsoR' | 'headL' | 'head' | 'legs';

export interface GestureDef {
  dur: number;
  mask: GestureMask;
}

/** One-shot animations. They blend in, play, and blend out over the current pose. */
export const GESTURES = {
  wave: { dur: 2.4, mask: 'upper' },
  nod: { dur: 0.8, mask: 'upper' },
  shrug: { dur: 1.4, mask: 'upper' },
  salute: { dur: 1.3, mask: 'upper' },
  giggle: { dur: 1.1, mask: 'full' },
  startle: { dur: 0.9, mask: 'full' },
  dust_off: { dur: 1.4, mask: 'upper' },
  bow: { dur: 1.3, mask: 'full' },
  dizzy: { dur: 1.2, mask: 'full' },
  thumbs_up: { dur: 1.4, mask: 'upper' },
  clap: { dur: 1.2, mask: 'upper' },
  hi5_reach: { dur: 0.9, mask: 'upper' },
  stretch_yawn: { dur: 3.4, mask: 'full' },
  yawn: { dur: 2.6, mask: 'upper' },
  look_around: { dur: 3, mask: 'upper' },
  snap_up: { dur: 0.7, mask: 'full' },
  embarrassed: { dur: 1.5, mask: 'full' },
  laugh: { dur: 1.6, mask: 'full' },
  kick: { dur: 0.6, mask: 'full' },
  throw: { dur: 0.7, mask: 'upper' },
  catch: { dur: 0.6, mask: 'upper' },
  dive: { dur: 0.8, mask: 'full' },
  sip: { dur: 2.6, mask: 'upper' },
  knee_l: { dur: 0.42, mask: 'full' },
  knee_r: { dur: 0.42, mask: 'full' },
  rps_pump: { dur: 0.55, mask: 'upper' },
  rps_throw: { dur: 0.7, mask: 'upper' },
  stack: { dur: 0.9, mask: 'upper' },
  cast: { dur: 1, mask: 'upper' },
  reel: { dur: 1.2, mask: 'upper' },
  wobble: { dur: 1, mask: 'full' },
  tag: { dur: 0.45, mask: 'upper' },
  sit_down: { dur: 0.55, mask: 'full' },
  stand_up: { dur: 0.5, mask: 'full' },
  signature: { dur: 2, mask: 'full' },
  wipe_brow: { dur: 1.5, mask: 'upper' },
  scratch: { dur: 1.6, mask: 'upper' },
  cheer_jump: { dur: 0.7, mask: 'full' },
  point: { dur: 1.2, mask: 'upper' },
  poke_squash: { dur: 0.5, mask: 'full' },
  peek_in: { dur: 1.2, mask: 'full' },
  duck: { dur: 0.5, mask: 'full' },
  flip_page: { dur: 0.9, mask: 'upper' },
  tiptoe: { dur: 1.4, mask: 'full' },
  slump_in: { dur: 0.8, mask: 'full' },
  fold: { dur: 1.2, mask: 'upper' },
  shake_head: { dur: 1, mask: 'head' },
  // The event reactions (shared/animationReactions.ts)
  facepalm: { dur: 2.2, mask: 'torsoR' },
  fist_pump: { dur: 1.4, mask: 'torsoR' },
  foot_tap: { dur: 3, mask: 'legs' },
  watch_check: { dur: 2.6, mask: 'headL' },
  phew: { dur: 2.4, mask: 'torsoR' },
} as const satisfies Record<string, GestureDef>;
export type GestureId = keyof typeof GESTURES;

export const PROP_KINDS = [
  'ball',
  'net',
  'laptop',
  'flag',
  'plane',
  'block',
  'rod',
  'mug',
  'book',
  'globe',
  'button',
  'folder',
  'juggle',
  'thought',
  'gear',
  'hand', // rock paper scissors icon (b = 0 rock, 1 paper, 2 scissors)
  'speech',
] as const;
export type PropKind = (typeof PROP_KINDS)[number];

export type AttachSlot = 'handL' | 'handR' | 'head' | 'lap' | 'back' | 'hands' | 'feet';

export const FX_KINDS = [
  'dust',
  'confetti',
  'spark',
  'star',
  'steam',
  'zzz',
  'question',
  'exclaim',
  'sweat',
  'heart',
  'splash',
  'note',
] as const;
export type FxKind = (typeof FX_KINDS)[number];

export const gestureSeconds = (id: GestureId): number => GESTURES[id].dur;

export const PROP_SIZE: Record<PropKind, number> = {
  ball: 0.27,
  net: 1.0,
  laptop: 0.42,
  flag: 0.85,
  plane: 0.3,
  block: 0.2,
  rod: 0.95,
  mug: 0.2,
  book: 0.34,
  globe: 0.3,
  button: 0.4,
  folder: 0.3,
  juggle: 0.18,
  thought: 0.4,
  gear: 0.3,
  hand: 0.3,
  speech: 0.3,
};

export function buttonPress01(t: number): number {
  const c = ((t % 1.4) + 1.4) % 1.4;
  const smooth = (x: number) => {
    const k = Math.min(1, Math.max(0, x));
    return k * k * (3 - 2 * k);
  };
  return smooth((c - 0.5) / 0.15) * (1 - smooth((c - 0.8) / 0.15));
}
