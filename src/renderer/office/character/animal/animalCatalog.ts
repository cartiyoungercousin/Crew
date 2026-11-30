import { parseAnimRef } from '@shared/character';
import type { ClipParams } from '../clips';
import type { ClipInfo } from '../variants';
import type { AnimalBone, AnimalRig, RootPose } from './AnimalRig';
import type { LegTable } from './animalLegs';

export interface AnimalPoseApi {
  readonly species: 'pug' | 'cat';
  readonly params: ClipParams;
  readonly root: RootPose;
  readonly clock: number;
  // ground covered by one cycle of a walk and of a run, in office units (for the procedural gait
  readonly stride: { walk: number; run: number };
  readonly rump: { y: number; z: number };
  readonly core: { y: number; z: number };
  readonly size?: number;
  readonly legs?: LegTable | null;
  has(bone: AnimalBone): boolean;
  rot(bone: AnimalBone, pitch: number, yaw?: number, roll?: number): void;
  move(bone: AnimalBone, x: number, y: number, z: number): void;
}

export type AnimalPoseFn = (p: AnimalPoseApi, t: number) => void;

export interface AnimalCatalogClip {
  id: string;
  fn: AnimalPoseFn;
  duration: number;
  oneShot?: boolean;
  seatedOnly?: boolean;
  standingOnly?: boolean;
}

const REG = new Map<string, AnimalCatalogClip>();

export function addAnimalProc(
  id: string,
  fn: AnimalPoseFn,
  duration: number,
  extra: Partial<Omit<AnimalCatalogClip, 'id' | 'fn' | 'duration'>> = {},
): void {
  REG.set(id, { id, fn, duration, ...extra });
}

export function animalProc(id: string): AnimalCatalogClip | undefined {
  return REG.get(id);
}

export function animalProcIds(): string[] {
  return [...REG.keys()];
}

export function describeAnimalRef(ref: string, rig: Pick<AnimalRig, 'clips'>): ClipInfo | null {
  const parsed = parseAnimRef(ref);
  if (!parsed) return null;
  if (parsed.type === 'proc') {
    const clip = REG.get(parsed.name);
    return clip
      ? {
          duration: clip.duration,
          oneShot: !!clip.oneShot,
          seatedOnly: !!clip.seatedOnly,
          standingOnly: !!clip.standingOnly,
        }
      : null;
  }
  const clip = rig.clips.get(parsed.name);
  if (!clip) return null;
  const loop = parsed.name !== 'Jump' && parsed.name !== 'Death';
  return {
    duration: loop
      ? Math.max(clip.duration * Math.max(1, Math.ceil(5 / Math.max(0.2, clip.duration))), 4)
      : clip.duration,
    oneShot: !loop,
    seatedOnly: false,
    standingOnly: true,
  };
}

// Live-tuning overrides while posing (dev only
const TUNE = ((globalThis as { __animalTune?: Record<string, number> }).__animalTune ??= {});
const tune = (name: string, fallback: number): number => TUNE[name] ?? fallback;

export const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
// 0 -> 1 -> 0 envelope: rises over a..a+f, holds, falls over b-f..b.
export const bump = (x: number, a: number, b: number, f: number): number =>
  smooth((x - a) / f) * (1 - smooth((x - (b - f)) / f));

// All four legs straight under the animal (the rest pose; here so poses can say so after a sit).
export function stand(p: AnimalPoseApi): void {
  void p;
}

export function sit(p: AnimalPoseApi, amount = 1): void {
  const cat = p.species === 'cat';
  const s = p.species;
  const core: AnimalBone = p.has('body') ? 'body' : 'hips';
  const lean = tune(`${s}Lean`, cat ? -0.95 : -0.85) * amount;
  p.rot(core, lean);
  // Pitching about the core bone swings the rump away: bring it back over the seat spot and onto
  // the seat
  const dy = p.rump.y - p.core.y;
  const dz = p.rump.z - p.core.z;
  const ry = p.core.y + dy * Math.cos(lean) - dz * Math.sin(lean);
  const rz = p.core.z + dy * Math.sin(lean) + dz * Math.cos(lean);
  p.root.z += -rz;
  p.root.y += (tune(`${s}Seat`, cat ? 0.07 : 0.1) - ry) * amount;
  // head and neck come back to level
  p.rot('neck', -lean * tune(`${s}Neck`, 0.55), 0);
  p.rot('head', -lean * tune(`${s}Head`, 0.4), 0);
  for (const side of ['FL', 'FR'] as const) {
    p.rot(`leg${side}_upper`, -lean, 0);
    if (p.has(`leg${side}_girdle`)) p.rot(`leg${side}_girdle`, 0);
  }
  for (const side of ['BL', 'BR'] as const) {
    p.rot(`leg${side}_upper`, tune(`${s}BackUpper`, cat ? -1.75 : -1.35) * amount);
    p.rot(`leg${side}_lower`, tune(`${s}BackLower`, cat ? 2.2 : 0.5) * amount);
    if (p.has(`leg${side}_paw`)) p.rot(`leg${side}_paw`, -0.6 * amount);
  }
}

function breathe(p: AnimalPoseApi): void {
  void p;
}

// ---- walking (for an animal whose file has no walk clip

// The distance-to-phase factors of the actor: its walk phase is distance * 8 (walking) or * 6
// (running)
const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;

function gait(p: AnimalPoseApi, run: boolean): void {
  const stride = run ? p.stride.run : p.stride.walk;
  const cycle =
    p.params.walkPhase / (run ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT) / Math.max(0.05, stride);
  const swingAmount = run ? 0.75 : 0.42;
  const kneeAmount = run ? 1.0 : 0.65;
  // diagonal pairs: front left with back right, front right with back left (a negative pitch swings
  // a leg forward)
  const legs = [
    ['FL', 0],
    ['BR', 0],
    ['FR', 0.5],
    ['BL', 0.5],
  ] as const;
  for (const [leg, offset] of legs) {
    const phase = (cycle + offset) * Math.PI * 2;
    p.rot(`leg${leg}_upper`, -swingAmount * Math.sin(phase));
    p.rot(`leg${leg}_lower`, kneeAmount * Math.max(0, Math.cos(phase)));
    if (p.has(`leg${leg}_paw`)) p.rot(`leg${leg}_paw`, -0.3 * Math.max(0, Math.cos(phase)));
  }
  const bob = Math.abs(Math.sin(cycle * Math.PI * 2));
  p.root.y += bob * (run ? 0.03 : 0.012);
  p.root.pitch = Math.sin(cycle * Math.PI * 4) * (run ? 0.05 : 0.015);
  p.rot('head', Math.sin(cycle * Math.PI * 4) * (run ? 0.1 : 0.04) + (run ? 0.05 : 0));
  for (let i = 1; i <= 4; i++)
    p.rot(`tail${i}` as AnimalBone, 0, Math.sin(cycle * Math.PI * 2 + i * 0.7) * 0.2, 0);
}

addAnimalProc('animal.gait', (p) => gait(p, false), 2, { standingOnly: true });
addAnimalProc('animal.gaitRun', (p) => gait(p, true), 1.4, { standingOnly: true });

const DUTY = { walk: 0.62, run: 0.42 } as const;

export function footPath(c: number, e: number, duty: number): { dz: number; lift: number } {
  const x = c - Math.floor(c);
  if (x < duty) return { dz: e / 2 - e * (x / duty), lift: 0 };
  const u = (x - duty) / (1 - duty);
  // cubic Hermite from -e/2 to +e/2 with the stance's own slope at both ends (slope per unit u
  const m = (-e * (1 - duty)) / duty;
  const u2 = u * u;
  const u3 = u2 * u;
  const dz =
    (2 * u3 - 3 * u2 + 1) * (-e / 2) +
    (u3 - 2 * u2 + u) * m +
    (-2 * u3 + 3 * u2) * (e / 2) +
    (u3 - u2) * m;
  return { dz, lift: Math.sin(Math.PI * u) };
}

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function lowestAfter(
  contact: readonly { y: number; z: number }[],
  pivot: { y: number; z: number },
  turn: number,
): number {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  let lowest = Infinity;
  for (const v of contact) lowest = Math.min(lowest, (v.y - pivot.y) * c - (v.z - pivot.z) * s);
  return lowest;
}

function trot(p: AnimalPoseApi, run: boolean): void {
  const legs = p.legs;
  const size = p.size;
  if (!legs || !size) {
    gait(p, run); // a stand-in or a rig with no legs to measure: the old gait
    return;
  }
  const stride = run ? p.stride.run : p.stride.walk;
  const cycle =
    p.params.walkPhase / (run ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT) / Math.max(0.05, stride);
  const duty = run ? DUTY.run : DUTY.walk;
  const excursion = stride * duty;
  const clearance = (run ? 0.085 : 0.05) * size;
  // The body rises twice a cycle, once for each diagonal pair
  const peak = run ? duty + (1 - duty) / 2 : duty / 2;
  const rise = (run ? 0.03 : 0.012) * size * 0.5 * (1 + Math.cos(4 * Math.PI * (cycle - peak)));
  const pitch = (run ? 0.025 : 0.008) * Math.sin(4 * Math.PI * (cycle - peak));
  p.root.y += rise / size;
  p.root.pitch = pitch;
  // one floor for all four feet
  const floor = Math.min(
    ...(['FL', 'FR', 'BL', 'BR'] as const).flatMap((leg) => legs[leg].contact.map((v) => v.y)),
  );
  const pairs = [
    ['FL', 0],
    ['BR', 0],
    ['FR', 0.5],
    ['BL', 0.5],
  ] as const;
  for (const [leg, offset] of pairs) {
    const g = legs[leg];
    const bone: AnimalBone = p.has(`leg${leg}_girdle`) ? `leg${leg}_girdle` : `leg${leg}_upper`;
    if (!p.has(bone)) continue;
    const { dz, lift } = footPath(cycle + offset, excursion, duty);
    const cy = g.sole.y - g.pivot.y;
    const cz = g.sole.z - g.pivot.z;
    const reach = Math.hypot(cy, cz);
    const a = Math.atan2(cz, cy);
    const targetZ = Math.max(-0.85 * reach, Math.min(0.85 * reach, cz + dz));
    const turn = wrapAngle(Math.PI - Math.asin(targetZ / reach) - a);
    // the pivot is higher by the body's rise
    const pivotY = g.pivot.y + rise - g.pivot.z * pitch;
    // whichever part of the paw is lowest then belongs on the floor (plus the lift)
    const raise = floor + lift * clearance - (pivotY + lowestAfter(g.contact, g.pivot, turn));
    p.rot(bone, turn);
    p.move(bone, 0, raise / size, 0);
  }
  p.rot('head', Math.sin(cycle * Math.PI * 4) * (run ? 0.08 : 0.03) + (run ? 0.04 : 0));
  for (let i = 1; i <= 4; i++)
    p.rot(`tail${i}` as AnimalBone, 0, Math.sin(cycle * Math.PI * 2 + i * 0.7) * 0.2, 0);
}

addAnimalProc('animal.trot', (p) => trot(p, false), 2, { standingOnly: true });
addAnimalProc('animal.trotRun', (p) => trot(p, true), 1.4, { standingOnly: true });

addAnimalProc(
  'animal.stand',
  (p, t) => {
    stand(p);
    p.rot('head', Math.sin(t * 0.8) * 0.05, Math.sin(t * 0.5) * 0.2);
    for (let i = 1; i <= 4; i++)
      p.rot(`tail${i}` as AnimalBone, 0, Math.sin(t * 1.6 + i * 0.6) * 0.12, 0);
  },
  6,
  { standingOnly: true },
);

addAnimalProc(
  'animal.sit',
  (p, t) => {
    sit(p);
    breathe(p);
    p.rot('head', Math.sin(t * 0.7) * 0.04 + 0.1, Math.sin(t * 0.45) * 0.18);
    for (let i = 1; i <= 4; i++)
      p.rot(`tail${i}` as AnimalBone, 0, Math.sin(t * 1.4 + i * 0.7) * 0.18, 0);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.sitLook',
  (p, t) => {
    sit(p);
    const k = bump(t, 0.4, 4.6, 0.8);
    p.rot('head', 0.06, Math.sin(t * 0.9) * 0.55 * k);
    p.rot('neck', 0, Math.sin(t * 0.9) * 0.2 * k);
  },
  5.4,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.sitGroom',
  (p, t) => {
    sit(p);
    const k = bump(t, 0.3, 3.4, 0.5);
    const lick = Math.sin(t * 9) * 0.06 * k;
    p.rot('head', 0.6 * k + lick, 0.25 * k);
    p.rot('neck', 0.35 * k, 0.1 * k);
    p.rot('legFL_upper', -1.0 + (1.0 - 1.0) * k - 0.9 * k);
    p.rot('legFL_lower', 1.4 * k);
  },
  3.8,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.sitYawn',
  (p, t) => {
    sit(p);
    const k = bump(t, 0, 2.4, 0.6);
    p.rot('head', -0.5 * k, 0);
    p.rot('neck', -0.25 * k, 0);
  },
  2.6,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.sitStretch',
  (p, t) => {
    // front legs forward, rear end up: a downward-dog stretch, then back to sitting
    const k = bump(t, 0.2, 2.6, 0.6);
    sit(p, 1 - k);
    p.rot(p.has('body') ? 'body' : 'hips', 0.35 * k);
    p.root.y += 0.04 * k;
    p.rot('legFL_upper', -0.5 * k);
    p.rot('legFR_upper', -0.5 * k);
    p.rot('head', -0.2 * k);
  },
  3,
  { seatedOnly: true, oneShot: true },
);

function paws(p: AnimalPoseApi, t: number, rate: number, reach = 1): void {
  const cat = p.species === 'cat';
  sit(p, 1);
  for (const [side, phase] of [
    ['FL', 0],
    ['FR', 2.4],
  ] as const) {
    const tap = Math.max(0, Math.sin(t * rate + phase)) * 0.12;
    p.rot(
      `leg${side}_upper`,
      (cat ? -1.15 : -1.2) * reach + 0.9 + tap,
      side === 'FL' ? -0.05 : 0.05,
    );
    p.rot(`leg${side}_lower`, (cat ? 0.9 : 0.8) * reach - tap * 1.2);
  }
}

addAnimalProc(
  'animal.type',
  (p, t) => {
    paws(p, t, 15);
    p.rot('head', 0.35 + Math.sin(t * 1.3) * 0.03, Math.sin(t * 0.6) * 0.08);
    p.rot('neck', 0.15, 0);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.typeSlow',
  (p, t) => {
    paws(p, t, 6);
    p.rot('head', 0.42, Math.sin(t * 0.5) * 0.12);
    p.rot('neck', 0.2, 0);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.typeScroll',
  (p, t) => {
    paws(p, t, 3.4, 0.85);
    p.rot('head', 0.28 + Math.sin(t * 3.4) * 0.05, 0);
  },
  5,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.read',
  (p, t) => {
    paws(p, t, 0.001, 1);
    const scan = Math.sin(t * 1.1);
    p.rot('head', 0.52, scan * 0.22);
    p.rot('neck', 0.28, scan * 0.1);
    // one paw slides along the line
    p.rot('legFR_upper', -1.2 + 0.9 + Math.max(0, Math.sin(t * 1.1 + 1)) * 0.1);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.readLean',
  (p, t) => {
    paws(p, t, 0.001, 1);
    p.rot('head', 0.7, 0);
    p.rot('neck', 0.35, 0);
    p.root.pitch = 0.1 + Math.sin(t * 0.8) * 0.01;
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.think',
  (p, t) => {
    // a head tilt, slow, with a little sway
    sit(p);
    p.rot('head', -0.06, Math.sin(t * 0.5) * 0.12, 0.45 + Math.sin(t * 0.9) * 0.05);
    p.rot('neck', 0, 0, 0.12);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.thinkLookUp',
  (p, t) => {
    sit(p);
    const k = bump(t, 0.3, 4.2, 0.7);
    p.rot('head', -0.5 * k, 0.3 * Math.sin(t * 0.7) * k, 0.15 * k);
    p.rot('neck', -0.2 * k);
  },
  4.6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.thinkSniff',
  (p, t) => {
    sit(p);
    p.rot('head', -0.25 + Math.sin(t * 11) * 0.05, Math.sin(t * 0.8) * 0.4, 0.1);
  },
  4,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.runCommand',
  (p, t) => {
    // a paw slams the big button
    sit(p);
    const c = t % 1.4;
    const press = bump(c, 0.5, 0.95, 0.15);
    p.rot('legFR_upper', -1.0 + 0.9 - press * 0.1, 0.18);
    p.rot('legFR_upper', -0.25 - 0.55 + press * 0.55);
    p.rot('legFR_lower', 0.5 + press * 0.3);
    p.rot('head', 0.25 + press * 0.1, 0.3);
  },
  5,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.runFocus',
  (p, t) => {
    paws(p, t, 20, 0.9);
    p.rot('head', 0.4 + Math.sin(t * 20) * 0.015, 0);
  },
  4,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.web',
  (p, t) => {
    // standing at the globe: front paw up on it, head turning with the spin
    stand(p);
    p.rot('legFR_upper', -0.9 + Math.sin(t * 2) * 0.05);
    p.rot('legFR_lower', 0.5);
    p.rot('head', 0.2, Math.sin(t * 0.7) * 0.4);
    p.root.pitch = -0.08;
  },
  5,
  { standingOnly: true },
);

// Sitting tall with one paw up in the air (the pug) / a quick bounce (the cat).
addAnimalProc(
  'animal.raisePaw',
  (p, t) => {
    sit(p);
    const wave = Math.sin(t * 7) * 0.2;
    p.rot('legFR_upper', -1.0 + 0.0 - 1.3 - 0.5 + wave * 0.3, 0.1, 0.3);
    p.rot('legFR_lower', 1.0);
    p.rot('head', -0.2, 0.0, -0.1);
    p.root.y += 0.01;
  },
  3,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.approvalBounce',
  (p, t) => {
    // up on the front paws, bouncing and looking at the viewer
    sit(p, 0.55);
    const hop = Math.abs(Math.sin(t * 6.5));
    p.root.y += hop * 0.1;
    p.rot('head', -0.2, 0);
    p.rot('legFL_upper', -0.9 - hop * 0.2);
    p.rot('legFR_upper', -0.9 - hop * 0.2);
  },
  3,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.approvalStand',
  (p, t) => {
    stand(p);
    const hop = Math.abs(Math.sin(t * 6));
    p.root.y += hop * 0.09;
    p.rot('head', -0.25 + Math.sin(t * 6) * 0.05, 0);
    p.rot('legFR_upper', -0.8 - hop * 0.4);
    p.rot('legFR_lower', 0.6);
  },
  3,
  { standingOnly: true },
);

addAnimalProc(
  'animal.hop',
  (p, t) => {
    // a happy hop, then a little wiggle
    stand(p);
    const k = bump(t, 0, 2.6, 0.2);
    const hop = Math.abs(Math.sin(t * 5)) * k;
    p.root.y += hop * 0.22;
    p.root.pitch = -0.15 * hop;
    p.rot('head', -0.2 * hop, Math.sin(t * 9) * 0.1);
    p.rot('legFL_upper', -0.5 * hop);
    p.rot('legFR_upper', -0.5 * hop);
    p.rot('legBL_upper', 0.4 * hop);
    p.rot('legBR_upper', 0.4 * hop);
    for (let i = 1; i <= 4; i++) p.rot(`tail${i}` as AnimalBone, 0, Math.sin(t * 14 + i) * 0.4, 0);
  },
  2.8,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.archStretch',
  (p, t) => {
    // the cat's celebration: a long stretch with the front low and the back arched, then a shake
    stand(p);
    const k = bump(t, 0.2, 2.8, 0.5);
    p.rot('torso', -0.45 * k);
    p.rot('hips', 0.15 * k);
    p.rot('head', 0.35 * k, 0);
    p.rot('neck', 0.25 * k);
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -0.8 * k);
      p.rot(`leg${side}_lower`, 0.5 * k);
    }
    p.root.pitch = 0.18 * k;
    p.rot('tail1', -0.5 * k);
    p.rot('tail2', -0.4 * k);
  },
  3.2,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.spin',
  (p, t) => {
    // chasing its own tail, once around
    stand(p);
    const k = bump(t, 0, 2.2, 0.2);
    p.rot('head', 0, 0.8 * k);
    p.rot('neck', 0, 0.6 * k);
    p.rot(p.has('body') ? 'body' : 'hips', 0, Math.sin(t * 6) * 0.3 * k);
  },
  2.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.sitCheer',
  (p, t) => {
    sit(p);
    const hop = Math.abs(Math.sin(t * 5.5));
    p.root.y += hop * 0.07;
    p.rot('legFL_upper', -1.2 - hop * 0.5);
    p.rot('legFR_upper', -1.2 - hop * 0.5);
    p.rot('head', -0.35, Math.sin(t * 5) * 0.12);
  },
  2.6,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.slump',
  (p, t) => {
    // lying flat with the chin on the paws (the "slump-lie" for an error)
    const k = smooth(t / 0.6);
    const cat = p.species === 'cat';
    p.root.y -= (cat ? 0.12 : 0.1) * k;
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -1.3 * k);
      p.rot(`leg${side}_lower`, 1.6 * k);
    }
    for (const side of ['BL', 'BR'] as const) {
      p.rot(`leg${side}_upper`, -1.1 * k);
      p.rot(`leg${side}_lower`, 2.0 * k);
    }
    p.rot('head', 0.55 * k + Math.sin(t * 0.9) * 0.03, 0.2 * k);
    p.rot('neck', 0.35 * k);
    p.rot('tail1', 0.3 * k);
  },
  6,
  {},
);

addAnimalProc(
  'animal.slumpRoll',
  (p, t) => {
    // flopping onto its side
    const k = smooth(t / 0.7);
    p.root.roll = 1.2 * k;
    p.root.y -= 0.12 * k;
    p.rot('legFL_upper', -0.6 * k);
    p.rot('legFR_upper', -0.4 * k);
    p.rot('head', 0.2 * k, 0.2 * k);
  },
  6,
  {},
);

addAnimalProc(
  'animal.shrug',
  (p, t) => {
    sit(p);
    p.rot('head', -0.05, 0, 0.5 * Math.sin(t * 1.4 + 0.4) + 0.2);
    p.rot('legFL_upper', -1.0 - 0.15);
    p.rot('legFR_upper', -1.0 - 0.15);
  },
  4,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.subagent',
  (p, t) => {
    // a short bark / mew: head up and a hop, twice
    sit(p);
    const c = t % 1.3;
    const bark = bump(c, 0.2, 0.55, 0.12);
    p.rot('head', -0.55 * bark - 0.05, 0);
    p.root.y += bark * 0.04;
  },
  4,
  { seatedOnly: true },
);

addAnimalProc(
  'animal.pickUp',
  (p, t) => {
    // head down to grab the folder in its mouth, then up
    stand(p);
    const k = bump(t, 0, 1.3, 0.5);
    p.rot('head', 0.9 * k);
    p.rot('neck', 0.45 * k);
    p.rot(p.has('shoulders') ? 'shoulders' : 'torso', 0.25 * k);
  },
  1.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.carry',
  (p, t) => {
    // chin up, jaw closed round the folder
    stand(p);
    p.rot('head', -0.15 + Math.sin(t * 2) * 0.02, 0);
    p.rot('neck', -0.1);
  },
  3,
  { standingOnly: true },
);

addAnimalProc(
  'animal.handOver',
  (p, t) => {
    const k = bump(t, 0, 1.2, 0.35);
    stand(p);
    p.rot('head', 0.35 * k, 0);
    p.rot('neck', 0.15 * k);
  },
  1.3,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.receive',
  (p, t) => {
    stand(p);
    const nod = Math.max(0, Math.sin(t * 7)) * bump(t, 0, 1.4, 0.2);
    p.rot('head', -0.1 + nod * 0.3);
  },
  1.4,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.wave',
  (p, t) => {
    // sitting up and waving a paw hello
    sit(p);
    const wave = Math.sin(t * 8);
    p.rot('legFR_upper', -2.3 + wave * 0.12, 0.2, 0.35);
    p.rot('legFR_lower', 0.9);
    p.rot('head', -0.15, 0, -0.15);
  },
  2.2,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'animal.waveStand',
  (p, t) => {
    stand(p);
    const wave = Math.sin(t * 8);
    p.root.pitch = -0.25;
    p.rot('legFR_upper', -1.2 + wave * 0.15);
    p.rot('legFR_lower', 0.8);
    p.rot('head', -0.15, 0, -0.12);
  },
  2.2,
  { standingOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.pug.snort',
  (p, t) => {
    // a big snort-sneeze: the head dips, snaps up and shakes
    sit(p);
    const dip = bump(t, 0.2, 0.9, 0.3);
    const snap = bump(t, 0.75, 1.1, 0.1);
    const shake = bump(t, 1.0, 2.2, 0.2) * Math.sin(t * 28) * 0.18;
    p.rot('head', 0.35 * dip - 0.4 * snap, shake);
    p.rot('neck', 0.15 * dip - 0.2 * snap);
    p.root.y += snap * 0.02;
  },
  2.8,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.pug.wiggle',
  (p, t) => {
    // a full-body butt wiggle (and the curly tail with it)
    sit(p, 0.6);
    const k = bump(t, 0, 2.6, 0.3);
    p.rot(
      p.has('body') ? 'body' : 'hips',
      0,
      Math.sin(t * 11) * 0.22 * k,
      Math.sin(t * 11) * 0.12 * k,
    );
    p.rot('head', -0.15, -Math.sin(t * 11) * 0.12 * k);
    p.root.roll = Math.sin(t * 11) * 0.05 * k;
  },
  2.8,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.pug.beg',
  (p, t) => {
    // sitting up tall, both paws curled in front, big eyes up
    sit(p, 1.2);
    const k = bump(t, 0, 3.2, 0.5);
    p.rot('legFL_upper', -1.3 * k);
    p.rot('legFR_upper', -1.3 * k);
    p.rot('legFL_lower', 1.5 * k);
    p.rot('legFR_lower', 1.5 * k);
    p.rot('head', -0.3 * k, 0, 0.18 * Math.sin(t * 2) * k);
  },
  3.4,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.cat.knockPen',
  (p, t) => {
    // looks at the pencil, taps it, watches it fall, looks at you
    sit(p);
    const look = bump(t, 0, 3.2, 0.3);
    const swat = bump(t, 0.9, 1.5, 0.15);
    p.rot('legFR_upper', -1.0 - 1.0 * swat, 0.3 * swat);
    p.rot('legFR_lower', 0.9 * swat);
    p.rot(
      'head',
      0.35 * look - 0.3 * bump(t, 2.0, 3.2, 0.3),
      -0.6 * look + 0.7 * bump(t, 1.9, 3.2, 0.3),
    );
  },
  3.4,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.cat.loaf',
  (p, t) => {
    // tucks everything in and loafs, eyes half shut
    const k = smooth(t / 0.7);
    const cat = p.species === 'cat';
    p.root.y -= (cat ? 0.06 : 0.05) * k;
    for (const side of ['FL', 'FR'] as const) {
      p.rot(`leg${side}_upper`, -1.4 * k);
      p.rot(`leg${side}_lower`, 1.8 * k);
    }
    for (const side of ['BL', 'BR'] as const) {
      p.rot(`leg${side}_upper`, -1.2 * k);
      p.rot(`leg${side}_lower`, 2.1 * k);
    }
    p.rot('head', 0.12 * k + Math.sin(t * 0.8) * 0.02, 0, 0.12 * k);
    p.rot('tail1', 0.4 * k);
  },
  6,
  { seatedOnly: true },
);

addAnimalProc(
  'sig.cat.groomPaw',
  (p, t) => {
    sit(p);
    const k = bump(t, 0.2, 3.6, 0.5);
    p.rot('legFL_upper', -2.0 * k);
    p.rot('legFL_lower', 2.0 * k);
    p.rot('head', 0.55 * k + Math.sin(t * 8) * 0.05 * k, 0.45 * k);
    p.rot('neck', 0.3 * k);
  },
  3.8,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.dog.tiltHead',
  (p, t) => {
    // hears something: the head tips one way, then the other, ears up
    sit(p);
    const k = bump(t, 0, 3.2, 0.4);
    const side = Math.sin(t * 1.9);
    p.rot('head', -0.12 * k, 0.08 * side * k, (0.38 + 0.1 * side) * k * Math.sign(side || 1));
    p.rot('neck', 0.05 * k);
    if (p.has('tail1')) p.rot('tail1', Math.sin(t * 7) * 0.25 * k, Math.sin(t * 7) * 0.3 * k);
  },
  3.4,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.dog.offerPaw',
  (p, t) => {
    // sits tall and offers a paw to shake
    sit(p, 1.1);
    const k = bump(t, 0, 3.4, 0.45);
    const offer = bump(t, 0.6, 2.8, 0.35);
    p.rot('legFR_upper', -1.9 * offer);
    p.rot('legFR_lower', 0.8 * offer + Math.sin(t * 6) * 0.15 * offer);
    p.rot('head', -0.22 * k, -0.15 * offer, 0.08 * k);
    if (p.has('tail1')) p.rot('tail1', Math.sin(t * 8) * 0.3 * k, Math.sin(t * 8) * 0.35 * k);
  },
  3.6,
  { seatedOnly: true, oneShot: true },
);

addAnimalProc(
  'sig.dog.shakeOff',
  (p, t) => {
    // a quick full-body shake from the nose to the tail, as if it had just come in from the rain
    sit(p, 0.7);
    const k = bump(t, 0, 2.4, 0.2) * (1 - smooth((t - 1.1) / 1.2) * 0.6);
    const shake = Math.sin(t * 24) * k;
    p.rot(p.has('body') ? 'body' : 'hips', 0, shake * 0.2, shake * 0.1);
    p.rot('head', -0.1 * k, -shake * 0.28);
    p.root.roll = shake * 0.04;
    if (p.has('tail1')) p.rot('tail1', 0, shake * 0.35);
  },
  2.6,
  { seatedOnly: true, oneShot: true },
);
