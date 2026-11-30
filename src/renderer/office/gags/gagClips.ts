// The motions of the ambient gags, registered in the procedural catalogs (people

import { addProc, procClip } from '../character/catalog';
import { bump, lerp, smooth, type Clip } from '../character/clips';
import type { Pose } from '../character/pose';
import { addAnimalProc, animalProc, type AnimalPoseApi } from '../character/animal/animalCatalog';
import type { AnimalBone } from '../character/animal/AnimalRig';

export const GAG_CLIP_SECONDS = {
  chairSpin: 1.7,
  penTap: 3.6,
  penSpin: 3.4,
  coffeeWobble: 4.2,
} as const;

export const WOBBLE_START = 1.55;
export const WOBBLE_END = 2.75;

function seatedBase(pose: Pose, p: { seated: boolean; sitDrop: number }): void {
  if (p.seated) {
    pose.hips.y = -p.sitDrop;
    pose.leg('left', { flex: 1.5, knee: 1.5, out: 0 });
    pose.leg('right', { flex: 1.5, knee: 1.5, out: 0 });
  }
}

/** Both hands resting in the lap */
function lap(pose: Pose): void {
  const arm = { down: 1.05, fwd: 0.35, elbow: 1.0, pronate: 0.5 };
  pose.arm('left', arm);
  pose.arm('right', arm);
}

export function spinProgress(x: number): number {
  return smooth(x);
}

addProc(
  'gag.chairSpin',
  (pose, t, p) => {
    seatedBase(pose, p);
    lap(pose);
    // a little push off the desk first (the body sits back), a lean into the turn, a lean back to
    // rest
    const run = Math.min(1, Math.max(0, t / GAG_CLIP_SECONDS.chairSpin));
    const speed = Math.sin(Math.PI * run); // 0 at both ends, 1 in the middle
    pose.rot('spine', -0.1 * 0.6 - 0.04 * speed, 0, 0.05 * speed);
    pose.rot('chest', -0.05, 0, -0.04 * speed);
    // the head keeps looking at where it was for a moment, then comes round: it lags the turn
    pose.rot('head', 0.02 - 0.05 * speed, -0.35 * speed * Math.cos(Math.PI * run), 0.04 * speed);
    pose.hand('left', 0.3, 0.3);
    pose.hand('right', 0.3, 0.3);
  },
  GAG_CLIP_SECONDS.chairSpin,
  { oneShot: true, seatedOnly: true },
);

addProc(
  'gag.penTap',
  (pose, t, p) => {
    seatedBase(pose, p);
    pose.rot('spine', -0.04);
    pose.rot('chest', 0.02);
    // three short bursts of taps against the lip, 1 s apart
    const burst = bump(t % 1.1, 0.12, 0.8, 0.12) * bump(t, 0.4, 3.3, 0.35);
    const tap = Math.max(0, Math.sin(t * 17)) * 0.1 * burst;
    const raise = bump(t, 0, GAG_CLIP_SECONDS.penTap, 0.45);
    pose.arm('left', {
      down: lerp(1.05, 1.0, raise),
      fwd: lerp(0.35, 0.55, raise),
      twist: lerp(0, -0.9, raise),
      elbow: lerp(1.0, 1.7, raise),
      pronate: lerp(0.5, 0, raise),
    });
    pose.arm('right', {
      down: lerp(1.05, 0.8, raise),
      fwd: lerp(0.35, 0.8, raise),
      elbow: lerp(1.0, 2.25, raise) + tap,
      pronate: lerp(0.5, -0.3, raise),
      wrist: lerp(0, 0.2, raise) - tap * 0.5,
    });
    pose.hand('right', lerp(0.28, 0.6, raise), 0.5);
    pose.rot(
      'head',
      -0.1 * raise + tap * 0.15,
      0.15 * raise + Math.sin(t * 0.5) * 0.06,
      -0.1 * raise,
    );
  },
  GAG_CLIP_SECONDS.penTap,
  { oneShot: true, seatedOnly: true },
);

addProc(
  'gag.penSpin',
  (pose, t, p) => {
    seatedBase(pose, p);
    const raise = bump(t, 0, GAG_CLIP_SECONDS.penSpin, 0.45);
    pose.rot('spine', -0.05 - 0.03 * raise);
    pose.arm('left', { down: 1.05, fwd: 0.35, elbow: 1.0, pronate: 0.5 });
    const rock = Math.sin(t * 5.5) * 0.06 * raise;
    pose.arm('right', {
      down: lerp(1.05, 0.62, raise),
      fwd: lerp(0.35, 0.85, raise),
      elbow: lerp(1.0, 1.75, raise) + rock,
      pronate: lerp(0.5, 0.2, raise),
      wrist: rock * 1.5,
    });
    pose.hand('right', lerp(0.28, 0.5, raise), 0.55);
    // the head tips down to watch the pen, now and then looks up
    const look = bump(t, 0.4, 2.6, 0.4);
    pose.rot('head', 0.2 * look - 0.06 * (1 - look), Math.sin(t * 0.8) * 0.05, 0);
  },
  GAG_CLIP_SECONDS.penSpin,
  { oneShot: true, seatedOnly: true },
);

const sipFn: Clip = (pose, t, p) => {
  const sip = procClip('idle.sip');
  if (sip) sip.fn(pose, t, p);
  const steady = bump(t, WOBBLE_START, WOBBLE_END + 0.35, 0.22);
  const brow = bump(t, 3.0, 4.0, 0.3);
  pose.arm('left', {
    down: lerp(lerp(1.05, 0.68, steady), 0.5, brow),
    fwd: lerp(lerp(0.35, 0.98, steady), 0.55, brow),
    elbow: lerp(lerp(1.0, 1.85, steady), 2.45, brow),
    pronate: lerp(lerp(0.5, 0.15, steady), -0.2, brow),
  });
  pose.hand('left', lerp(0.28, 0.45, steady), 0.4);
  // a start (the head pulls back from the cup), then the sigh
  const start = bump(t, WOBBLE_START, WOBBLE_END, 0.18);
  pose.add('head', -0.1 * start, 0, 0);
  pose.add('chest', -0.05 * start, 0, 0);
  const whew = bump(t, 2.9, 3.9, 0.3);
  pose.add('spine', -0.06 * whew, 0, 0);
  pose.add('head', -0.1 * whew, 0, 0.06 * whew);
  pose.mouth = Math.max(pose.mouth, 0.35 * whew);
};
addProc('gag.coffeeWobble', sipFn, GAG_CLIP_SECONDS.coffeeWobble, {
  oneShot: true,
  seatedOnly: true,
  prop: 'mug',
});

export function mugWobble(t: number): { x: number; z: number } {
  const s = t - WOBBLE_START;
  if (s < 0 || s > WOBBLE_END - WOBBLE_START + 0.2) return { x: 0, z: 0 };
  const decay = Math.exp(-s * 2.6) * Math.min(1, s / 0.08);
  return { x: Math.sin(s * 19) * 0.34 * decay, z: Math.cos(s * 15.5) * 0.3 * decay };
}

const sitFn = (p: AnimalPoseApi, t: number): void => animalProc('animal.sit')?.fn(p, t);
const TAIL: readonly AnimalBone[] = ['tail1', 'tail2', 'tail3', 'tail4'];

addAnimalProc(
  'animal.gag.smug',
  (p, t) => {
    sitFn(p, t);
    const glance = Math.sin(t * 0.55);
    p.rot('head', -0.05 + Math.sin(t * 0.7) * 0.02, glance * 0.35, -0.05);
    p.rot('neck', -0.03, glance * 0.15);
    for (let i = 0; i < TAIL.length; i++) p.rot(TAIL[i]!, 0, Math.sin(t * 2.4 + i * 0.6) * 0.16, 0);
    p.root.y += Math.sin(t * 2.1) * 0.003;
  },
  6,
  {},
);

addAnimalProc(
  'animal.gag.startle',
  (p, t) => {
    sitFn(p, t);
    const k = bump(t, 0, 1.0, 0.18);
    p.rot('head', -0.35 * k, 0.55 * k);
    p.rot('neck', -0.15 * k, 0.2 * k);
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -1.0 - 0.7 * k);
      p.rot(`leg${side}_lower`, 0.5 * k);
    }
    p.root.y += 0.05 * k;
    for (let i = 0; i < TAIL.length; i++)
      p.rot(TAIL[i]!, -0.35 * k, Math.sin(t * 20 + i) * 0.15 * k, 0);
  },
  1.2,
  { oneShot: true },
);

function loaf(p: AnimalPoseApi, k: number): void {
  const cat = p.species === 'cat';
  p.root.y -= (cat ? 0.07 : 0.06) * k;
  for (const side of ['FL', 'FR'] as const) {
    p.rot(`leg${side}_upper`, -1.4 * k);
    p.rot(`leg${side}_lower`, 1.8 * k);
  }
  for (const side of ['BL', 'BR'] as const) {
    p.rot(`leg${side}_upper`, -1.2 * k);
    p.rot(`leg${side}_lower`, 2.1 * k);
  }
}

// A curled nap: loafed, the head tucked down and to the side, the tail wrapped round, slow
// breathing.
addAnimalProc(
  'animal.gag.nap',
  (p, t) => {
    const k = smooth(t / 0.7);
    loaf(p, k);
    const breath = Math.sin(p.clock * 1.5);
    p.root.y += breath * 0.004 * k;
    p.rot('head', 0.5 * k + breath * 0.015, 0.6 * k, 0.28 * k);
    p.rot('neck', 0.25 * k, 0.3 * k);
    p.rot(p.has('body') ? 'body' : 'hips', 0, 0.12 * k);
    for (let i = 0; i < TAIL.length; i++) p.rot(TAIL[i]!, 0, (0.5 + i * 0.25) * k, 0);
  },
  6,
  {},
);

/** Waking with a stretch: up from the loaf onto all fours, front low and back arched, then a shake */
addAnimalProc(
  'animal.gag.napWake',
  (p, t) => {
    const down = 1 - smooth(t / 0.5);
    // the loaf easing away
    if (down > 0.001) loaf(p, down);
    const k = bump(t, 0.3, 1.9, 0.4);
    p.rot('torso', -0.4 * k);
    p.rot('hips', 0.14 * k);
    p.rot('head', 0.3 * k, Math.sin(t * 22) * 0.12 * bump(t, 1.4, 1.9, 0.1));
    p.rot('neck', 0.2 * k);
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -0.75 * k - 1.4 * down);
      p.rot(`leg${side}_lower`, 0.45 * k + 1.8 * down);
    }
    p.root.pitch = 0.16 * k;
    p.rot('tail1', -0.45 * k);
    p.rot('tail2', -0.35 * k);
  },
  2.0,
  { oneShot: true },
);

addAnimalProc(
  'animal.gag.crouch',
  (p, t) => {
    const k = smooth(t / 0.35);
    p.root.y -= 0.07 * k;
    p.root.pitch = 0.1 * k;
    p.rot('head', -0.25 * k, 0);
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, 0.35 * k);
      p.rot(`leg${side}_lower`, -0.3 * k);
    }
    for (const side of ['BL', 'BR'] as const) {
      p.rot(`leg${side}_upper`, -0.45 * k);
      p.rot(`leg${side}_lower`, 0.55 * k);
    }
    p.rot(p.has('body') ? 'body' : 'hips', 0, Math.sin(t * 24) * 0.07 * k);
    for (let i = 0; i < TAIL.length; i++) p.rot(TAIL[i]!, 0, Math.sin(t * 24 + i) * 0.2 * k, 0);
  },
  0.6,
  { oneShot: true },
);
