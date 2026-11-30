import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { parseGlb } from '../GlbHumanRig';
import { AnimalRig } from './AnimalRig';
import {
  checkGaitOnRig,
  hasGait,
  type GaitName,
  type GaitOptions,
  type GaitReport,
} from './animalGaitCheck';

export const CHARACTERS_DIR = resolve(import.meta.dirname, '../../../../../assets/characters');

export const SHIPPED_ANIMALS = ['pug', 'dog', 'cat'] as const;
export type ShippedAnimal = (typeof SHIPPED_ANIMALS)[number];

export function loadAnimalDef(id: string): CharacterDef {
  const json = JSON.parse(
    readFileSync(resolve(CHARACTERS_DIR, id, `${id}.char.json`), 'utf8'),
  ) as unknown;
  const result = validateCharacterDef(json, id);
  if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
  return result.def;
}

export async function loadAnimalRig(id: string, size?: number): Promise<AnimalRig> {
  const buf = readFileSync(resolve(CHARACTERS_DIR, id, `${id}.glb`));
  const gltf = await parseGlb(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
  );
  return new AnimalRig(gltf, { def: loadAnimalDef(id), size });
}

// Build the animal and measure one gait; null when its file has no such clip (the dog and the cat
// have no Run)
export async function checkAnimalGait(
  id: string,
  gait: GaitName,
  options: GaitOptions = {},
): Promise<GaitReport | null> {
  const rig = await loadAnimalRig(id);
  try {
    return hasGait(rig, gait) ? checkGaitOnRig(rig, id, gait, options) : null;
  } finally {
    rig.dispose();
  }
}
