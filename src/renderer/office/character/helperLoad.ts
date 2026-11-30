import type { Object3D } from 'three';
import type { VRMHumanBoneName, VRMHumanoid } from '@pixiv/three-vrm';
import type { GlbHumanRig } from './GlbHumanRig';
import type { VrmRig } from './VrmRig';
import { attachAccessory } from './accessories';
import { PEOPLE_HEAD_SCALE, chibifyRig, type ChibiOptions } from './chibi';
import type { CharacterRig } from './CharacterRig';
import type { ArmChain } from './reachIk';
import type { CharacterHost } from './registry';
import { MINI_SCALE, STANDARD_CHARACTER_HEIGHT } from './scale';

/** How tall a chibi helper stands (office units): a little shorter than its parent's shoulder */
export const HELPER_HEIGHT = STANDARD_CHARACTER_HEIGHT * MINI_SCALE * 1.18;

/** an animal's helper is this fraction of its parent's size (the animals are small already */
export const ANIMAL_HELPER_SIZE = 0.78;

export const BUDDY_HELPER_SIZE = 0.78;

/** The heads of the chibi helper */
const HELPER_HEADS = 2.6;
const KERCHIEF_TRIM = '#fff4ea';

export interface HelperLoadOptions {
  // The colour variant the parent wears (0 or missing = canonical).
  variant?: number;
  accent: string;
}

export function isChibiRig(rig: CharacterRig): rig is VrmRig | GlbHumanRig {
  return 'vrm' in rig && !rig.animal;
}

export function chibiOptionsFor(rigKind: string | undefined): ChibiOptions {
  return rigKind === 'universal'
    ? { heads: HELPER_HEADS, headScale: PEOPLE_HEAD_SCALE }
    : { heads: HELPER_HEADS };
}

// Put the parent's kerchief on a helper rig (a no-op for a rig without a head).
export function dressHelper(rig: CharacterRig, accent: string): void {
  const spec = {
    kind: 'neckerchief',
    colors: { main: accent, trim: KERCHIEF_TRIM },
    fit: { scale: 1.15 },
  } as const;
  // A person is dressed BEFORE the chibi shaping, on the raw bones
  if (isChibiRig(rig)) {
    attachAccessory(rig, spec, undefined, (slot) =>
      slot === 'head'
        ? rawBone(rig, 'head')
        : slot === 'neck'
          ? (rawBone(rig, 'neck') ?? rawBone(rig, 'head'))
          : (rawBone(rig, 'upperChest') ?? rawBone(rig, 'chest')),
    );
  } else attachAccessory(rig, spec);
}

let queue: Promise<void> = Promise.resolve();

function frameBreak(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 60);
    if (typeof requestAnimationFrame === 'function')
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.then(frameBreak, frameBreak);
  return run;
}

export function loadHelperRig(
  host: CharacterHost,
  characterId: string,
  options: HelperLoadOptions,
): Promise<CharacterRig | null> {
  return inTurn(() => loadOne(host, characterId, options));
}

async function loadOne(
  host: CharacterHost,
  characterId: string,
  options: HelperLoadOptions,
): Promise<CharacterRig | null> {
  const character = host.get(characterId);
  if (!character) return null;
  const animal = character.def.rig === 'quadruped';
  const buddy = character.def.rig === 'buddy';
  const loaded = await host.loadRig(characterId, {
    mini: true,
    size: animal ? ANIMAL_HELPER_SIZE : buddy ? BUDDY_HELPER_SIZE : MINI_SCALE,
    maxTextureSize: 256,
    detailTextureSize: 128,
    variant: options.variant,
  });
  if (!loaded) return null;
  const rig = loaded.rig;
  if (animal) {
    // a small copy of the animal itself (no chibi shaping: it is already round and short), in the
    // parent's kerchief
    if (!rig.animal) {
      rig.dispose();
      return null;
    }
    dressHelper(rig, options.accent);
    return rig;
  }
  if (buddy) {
    // a small copy of the buddy itself, in the parent's kerchief
    dressHelper(rig, options.accent);
    return rig;
  }
  if (!isChibiRig(rig)) {
    rig.dispose();
    return null;
  }
  dressHelper(rig, options.accent);
  chibifyRig(rig, chibiOptionsFor(character.def.rig), HELPER_HEIGHT);
  return rig;
}

export function rawBone(rig: CharacterRig, name: VRMHumanBoneName): Object3D | null {
  const humanoid = (rig as Partial<{ vrm: { humanoid: VRMHumanoid } }>).vrm?.humanoid;
  return humanoid?.getRawBoneNode(name) ?? rig.getBone(name);
}

export function armChain(rig: CharacterRig, side: 'left' | 'right'): ArmChain | null {
  const upper = rawBone(rig, `${side}UpperArm` as VRMHumanBoneName);
  const lower = rawBone(rig, `${side}LowerArm` as VRMHumanBoneName);
  const hand = rawBone(rig, `${side}Hand` as VRMHumanBoneName);
  return upper && lower && hand ? { upper, lower, hand } : null;
}
