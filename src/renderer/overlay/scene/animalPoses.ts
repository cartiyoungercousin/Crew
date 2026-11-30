// The animals' own standing poses for desk mode.

import { addAnimalProc, type AnimalPoseApi } from '../../office/character/animal/animalCatalog';
import type { AnimalBone } from '../../office/character/animal/AnimalRig';

export const MAX_STAND_PITCH = 0.2;

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const bump = (x: number, a: number, b: number, f: number): number =>
  smooth((x - a) / f) * (1 - smooth((x - (b - f)) / f));

function wag(p: AnimalPoseApi, t: number, rate: number, k: number): void {
  if (p.has('tail1')) {
    for (let i = 1; i <= 4; i++)
      p.rot(`tail${i}` as AnimalBone, 0, Math.sin(t * rate + i * 0.5) * 0.3 * k, 0);
  } else {
    p.rot(p.has('body') ? 'body' : 'hips', 0, Math.sin(t * rate) * 0.14 * k, 0);
  }
}

/** The core bone the body-level poses write to */
const core = (p: AnimalPoseApi): AnimalBone => (p.has('body') ? 'body' : 'hips');

const id = (ref: string): string => ref.slice('proc:'.length);

export const OVERLAY_POSES = {
  alert: 'proc:overlay.alert',
  wag: 'proc:overlay.wag',
  tilt: 'proc:overlay.tilt',
  think: 'proc:overlay.think',
  hop: 'proc:overlay.hop',
  bow: 'proc:overlay.bow',
  pawLift: 'proc:overlay.pawLift',
  shake: 'proc:overlay.shake',
  sniff: 'proc:overlay.sniff',
  held: 'proc:overlay.held',
  droop: 'proc:overlay.droop',
  press: 'proc:overlay.press',
  sigh: 'proc:overlay.sigh',
  cheer: 'proc:overlay.cheer',
  pawTap: 'proc:overlay.pawTap',
} as const;

addAnimalProc(
  id(OVERLAY_POSES.alert),
  (p, t) => {
    p.rot(
      'head',
      -0.14 + Math.sin(t * 0.9) * 0.02,
      Math.sin(t * 0.6) * 0.1,
      Math.sin(t * 0.8) * 0.06,
    );
    p.rot('neck', -0.08, 0);
    wag(p, t, 5, 0.6);
  },
  6,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.wag),
  (p, t) => {
    p.rot('head', -0.1, Math.sin(t * 1.7) * 0.12, Math.sin(t * 2.2) * 0.08);
    wag(p, t, 11, 1);
  },
  4,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.tilt),
  (p, t) => {
    const k = bump(t, 0, 1.6, 0.35);
    p.rot('head', -0.1 * k, 0.1 * Math.sin(t * 2) * k, 0.42 * k);
    p.rot('neck', 0, 0, 0.1 * k);
    wag(p, t, 8, 0.6);
  },
  1.8,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.think),
  (p, t) => {
    // Thinking while standing (pacing pauses here): a slow head tilt with a little sway
    p.rot('head', -0.04, Math.sin(t * 0.5) * 0.12, 0.34 + Math.sin(t * 0.9) * 0.05);
    p.rot('neck', 0, 0, 0.1);
    wag(p, t, 3, 0.3);
  },
  6,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.hop),
  (p, t) => {
    // Mid-hop: front legs reach forward, back legs trail, head up, tail up.
    const k = smooth(t / 0.12);
    p.rot('legFL_upper', -0.45 * k);
    p.rot('legFR_upper', -0.45 * k);
    p.rot('legBL_upper', 0.4 * k);
    p.rot('legBR_upper', 0.4 * k);
    p.rot('head', -0.18 * k, 0);
    p.root.pitch = -0.06 * k;
    wag(p, t, 14, 0.7);
  },
  1.2,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.bow),
  (p, t) => {
    // A play bow: chest down, front legs reaching forward, rump up, tail going
    const k = bump(t, 0.1, 1.3, 0.35);
    p.rot(core(p), -0.18 * k);
    p.rot('head', 0.3 * k, 0);
    p.rot('neck', 0.15 * k);
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -0.85 * k);
      p.rot(`leg${side}_lower`, 0.45 * k);
    }
    p.root.pitch = 0.17 * k;
    wag(p, t, 13, 1.1 * k);
  },
  1.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.pawLift),
  (p, t) => {
    const k = bump(t, 0.05, 1.6, 0.3);
    p.rot('legFR_upper', -0.95 * k, 0.1 * k);
    p.rot('legFR_lower', 0.75 * k);
    p.rot('head', -0.1 * k, -0.12 * k, 0.15 * k);
    wag(p, t, 9, 0.8 * k);
  },
  1.8,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.shake),
  (p, t) => {
    const k = bump(t, 0, 1.3, 0.15) * (1 - smooth((t - 0.6) / 0.7) * 0.5);
    const s = Math.sin(t * 26) * k;
    p.rot(core(p), 0, s * 0.16, s * 0.05);
    p.rot('head', 0, -s * 0.3);
    p.root.roll = s * 0.03;
    wag(p, t, 12, 0.6);
  },
  1.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.sniff),
  (p, t) => {
    p.rot('head', 0.42 + Math.sin(t * 11) * 0.05, Math.sin(t * 0.8) * 0.4, 0.05);
    p.rot('neck', 0.2);
    wag(p, t, 4, 0.4);
  },
  4,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.held),
  (p, t) => {
    // Limp, carried by the scruff: head hanging, front paws reaching a little forward, back legs
    // dangling
    p.rot('head', 0.4 + Math.sin(t * 2.4) * 0.03, 0);
    p.rot('neck', 0.2);
    p.rot('legFL_upper', -0.25);
    p.rot('legFR_upper', -0.25);
    p.rot('legBL_upper', 0.2);
    p.rot('legBR_upper', 0.2);
    if (p.has('tail1')) p.rot('tail1', 0.5);
  },
  4,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.droop),
  (p, t) => {
    // Down in the dumps (an error, a nap) without lying down: head low, tail down, a slow sigh.
    p.rot('head', 0.55 + Math.sin(t * 0.8) * 0.03, 0.1, 0.12);
    p.rot('neck', 0.3);
    if (p.has('tail1')) p.rot('tail1', 0.5);
  },
  6,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.press),
  (p, t) => {
    // Tapping the big button with a front paw, the other three planted
    const c = t % 1.4;
    const press = bump(c, 0.5, 0.95, 0.15);
    p.rot('legFR_upper', -0.35 - 0.55 * press, 0.12);
    p.rot('legFR_lower', 0.35 + 0.3 * press);
    p.rot('head', 0.22 + 0.1 * press, 0.25);
    wag(p, t, 5, 0.4);
  },
  1.4,
  { standingOnly: true },
);

addAnimalProc(
  id(OVERLAY_POSES.sigh),
  (p, t) => {
    const k = bump(t, 0.1, 2.3, 0.6);
    const cat = p.species === 'cat';
    const breath = Math.sin(Math.max(0, t - 0.7) * 3.2) * 0.03 * k;
    p.root.y -= (cat ? 0.075 : 0.05) * k;
    // the pug's front is the heavy end
    const front = cat ? 1 : 0.5;
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -0.55 * front * k);
      p.rot(`leg${side}_lower`, 0.9 * front * k);
    }
    for (const side of ['BL', 'BR'] as const) {
      p.rot(`leg${side}_upper`, -0.5 * k);
      p.rot(`leg${side}_lower`, 0.9 * k);
    }
    p.rot('head', 0.42 * k + breath, 0.15 * k);
    p.rot('neck', 0.25 * k);
    p.rot('tail1', 0.4 * k);
  },
  2.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.cheer),
  (p, t) => {
    // Pleased: head up, the tail (or the rump) going, one front paw pumped once, the faintest
    // bounce
    const k = bump(t, 0, 1.4, 0.25);
    const pump = bump(t, 0.25, 0.85, 0.15);
    p.rot('head', -0.22 * k, Math.sin(t * 8) * 0.06 * k);
    p.rot('neck', -0.08 * k);
    p.root.y += Math.abs(Math.sin(t * 9)) * 0.016 * k;
    p.rot('legFR_upper', -0.4 * pump);
    p.rot('legFR_lower', 0.35 * pump);
    wag(p, t, 16, 1.2 * k);
  },
  1.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  id(OVERLAY_POSES.pawTap),
  (p, t) => {
    // Still waiting: a front paw taps the floor, the head turned up toward the user, a slow wag
    const k = bump(t, 0.05, 2.95, 0.35);
    const lift = 0.5 + 0.5 * Math.sin(t * 9);
    p.rot('legFR_upper', (-0.15 - 0.55 * lift) * k, 0.08 * k);
    p.rot('legFR_lower', (0.2 + 0.45 * lift) * k);
    p.rot('head', -0.1 * k, -0.1 * k, 0.12 * k);
    wag(p, t, 4, 0.4 * k);
  },
  3,
  { standingOnly: true, oneShot: true },
);
