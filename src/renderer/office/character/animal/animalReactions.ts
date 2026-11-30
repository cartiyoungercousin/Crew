// The animal forms of the event reactions (src/shared/animationReactions.ts `ANIMAL_FORM`)

import type { AnimalBone } from './AnimalRig';
import { addAnimalProc, bump, sit, stand, type AnimalPoseApi } from './animalCatalog';

/** The resting posture for the animal's state: sitting up at the desk, or standing on four legs */
function seatBase(p: AnimalPoseApi, amount = 1): void {
  if (p.params.seated) sit(p, amount);
  else stand(p);
}

const core = (p: AnimalPoseApi): AnimalBone => (p.has('body') ? 'body' : 'hips');

function tail(p: AnimalPoseApi, t: number, rate: number, amp: number): void {
  for (let i = 1; i <= 4; i++)
    p.rot(`tail${i}` as AnimalBone, 0, Math.sin(t * rate + i * 0.7) * amp, 0);
}

addAnimalProc(
  'animal.react.tailWag',
  (p, t) => {
    seatBase(p);
    const k = bump(t, 0.05, 1.35, 0.25);
    p.rot('head', -0.12 * k + Math.sin(t * 8) * 0.04 * k, Math.sin(t * 5) * 0.12 * k);
    p.rot('neck', -0.05 * k);
    tail(p, t, 17, 0.5 * k);
    p.root.y += Math.abs(Math.sin(t * 8)) * 0.012 * k;
    p.root.roll = Math.sin(t * 8.5) * 0.02 * k;
  },
  1.4,
  { oneShot: true },
);

/** A play-bow: the front stretched out low, the rump up, a wagging tail, then back up */
addAnimalProc(
  'animal.react.playBow',
  (p, t) => {
    const k = bump(t, 0.25, 2.15, 0.6);
    // (a seated animal only leans into it
    seatBase(p, p.params.seated ? 1 - 0.6 * k : 1 - k);
    p.rot(core(p), (p.params.seated ? 0.22 : 0.35) * k);
    p.root.y += 0.03 * k;
    p.rot('legFL_upper', -0.5 * k);
    p.rot('legFR_upper', -0.5 * k);
    p.rot('head', -0.2 * k + Math.sin(t * 6) * 0.03 * k);
    tail(p, t, 15, 0.38 * k);
  },
  2.4,
  { oneShot: true },
);

addAnimalProc(
  'animal.react.sighFlop',
  (p, t) => {
    const k = bump(t, 0.15, 2.6, 0.65);
    seatBase(p, 1 - 0.2 * k);
    const sigh = bump(t, 0.7, 1.9, 0.4);
    p.root.y -= 0.015 * k;
    p.rot('head', 0.45 * k + 0.05 * sigh, 0.12 * k);
    p.rot('neck', 0.3 * k);
    p.rot('legFL_upper', -0.35 * k);
    p.rot('legFR_upper', -0.35 * k);
    p.rot('torso', 0.06 * sigh - 0.03 * k);
    p.rot('tail1', -0.9 * k); // the tail sags
  },
  2.8,
  { oneShot: true },
);

addAnimalProc(
  'animal.react.headTilt',
  (p, t) => {
    seatBase(p);
    const k = bump(t, 0.1, 1.7, 0.4);
    p.rot('head', -0.05 * k, Math.sin(t * 2.4) * 0.12 * k, (0.46 + Math.sin(t * 3.1) * 0.06) * k);
    p.rot('neck', 0, 0, 0.12 * k);
  },
  1.8,
  { oneShot: true },
);

addAnimalProc(
  'animal.react.pawTap',
  (p, t) => {
    seatBase(p);
    const k = bump(t, 0.1, 2.9, 0.5);
    const tap = Math.max(0, Math.sin(t * 9.5)) * 0.2;
    p.rot('legFR_upper', (p.params.seated ? -0.3 : -0.9) * k + tap * k, 0.05 * k);
    p.rot('legFR_lower', (0.9 - tap * 1.4) * k);
    p.rot('head', 0.04 * k, 0.3 * k * Math.sin(t * 0.9 + 0.5));
  },
  3,
  { oneShot: true },
);
