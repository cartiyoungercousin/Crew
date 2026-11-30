// Personal idle quirks for the three animals (personality.ts holds the table; the bios say why)

import { addAnimalProc, animalProc, type AnimalPoseApi } from './animalCatalog';
import type { AnimalBone } from './AnimalRig';

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const bump = (x: number, a: number, b: number, f: number): number =>
  smooth((x - a) / f) * (1 - smooth((x - (b - f)) / f));

function sitBase(p: AnimalPoseApi, t: number): void {
  animalProc('animal.sit')?.fn(p, t);
}

export const ANIMAL_QUIRKS = {
  'animal.quirk.pug': 3.6,
  'animal.quirk.cat': 3.8,
  'animal.quirk.dog': 3.4,
} as const;

addAnimalProc(
  'animal.quirk.pug',
  (p, t) => {
    sitBase(p, t);
    // the head sinks slowly, then snaps up; a quick look round, then it settles
    const sink = smooth((t - 0.2) / 1.5) * (1 - smooth((t - 1.75) / 0.1));
    const snap = bump(t, 1.7, 2.3, 0.1);
    const look = bump(t, 2.1, 3.3, 0.25);
    p.rot(
      'head',
      0.08 + 0.55 * sink - 0.3 * snap,
      Math.sin((t - 2.1) * 5) * 0.28 * look,
      0.06 * sink,
    );
    p.rot('neck', 0.22 * sink - 0.1 * snap);
    p.root.y -= 0.02 * sink;
    if (p.has('tail1')) p.rot('tail1', 0, Math.sin(t * 5) * 0.12 * look);
  },
  ANIMAL_QUIRKS['animal.quirk.pug'],
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.quirk.cat',
  (p, t) => {
    sitBase(p, t);
    // something over there: the head snaps round and holds, the tail tip flicks; then it looks away
    // on purpose
    const look = bump(t, 0.3, 2.4, 0.2);
    const away = bump(t, 2.4, 3.7, 0.4);
    const flick = bump(t, 0.8, 2.2, 0.25);
    p.rot('head', 0.05 * look - 0.2 * away, -0.72 * look + 0.15 * away, 0.05 * look);
    p.rot('neck', 0.04 * look, -0.25 * look);
    for (let i = 3; i <= 4; i++) {
      const bone = `tail${i}` as AnimalBone;
      if (p.has(bone)) p.rot(bone, 0, Math.sin(t * 9 + i) * 0.5 * flick);
    }
    if (p.has('tail1')) p.rot('tail1', 0, Math.sin(t * 4.5) * 0.12 * flick);
  },
  ANIMAL_QUIRKS['animal.quirk.cat'],
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.quirk.dog',
  (p, t) => {
    sitBase(p, t);
    // the nose goes up and sniffs the air, the head drifts toward the snacks, then a hopeful tilt
    const up = bump(t, 0.2, 2.2, 0.35);
    const sniff = bump(t, 0.5, 2.0, 0.2) * Math.sin(t * 15) * 0.05;
    const hope = bump(t, 2.2, 3.3, 0.3);
    p.rot(
      'head',
      -0.4 * up + sniff - 0.05 * hope,
      0.35 * up * Math.sin(t * 1.1) - 0.1 * hope,
      0.36 * hope,
    );
    p.rot('neck', -0.1 * up);
    if (p.has('tail1'))
      p.rot('tail1', Math.sin(t * 8) * 0.25 * (up + hope), Math.sin(t * 8) * 0.3 * (up + hope));
  },
  ANIMAL_QUIRKS['animal.quirk.dog'],
  { seatedOnly: true, oneShot: true },
);
