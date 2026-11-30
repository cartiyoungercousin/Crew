import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  parseAnimRef,
  validateCharacterDef,
  type CharacterDef,
} from '@shared/character';
import type { RootPose } from './AnimalRig';
import { animalProc, animalProcIds, type AnimalPoseApi } from './animalCatalog';
import './animalReactions';

const root = resolve(import.meta.dirname, '../../../../../assets/characters');
const SPECIES = ['pug', 'cat'] as const;
/** Every animal character that ships (their files are checked against the catalog and their model) */
const ANIMALS = ['pug', 'cat', 'dog'] as const;

function load(id: string): CharacterDef {
  const json = JSON.parse(readFileSync(resolve(root, id, `${id}.char.json`), 'utf8')) as unknown;
  const result = validateCharacterDef(json, id);
  if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
  return result.def;
}

function glbClipNames(file: string): string[] {
  const buf = readFileSync(file);
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8')) as {
    animations?: { name?: string }[];
  };
  return (json.animations ?? []).map((a) => a.name ?? '');
}

describe.each(ANIMALS)('%s (definition against the catalog and the model)', (id) => {
  const def = load(id);
  const clips = glbClipNames(resolve(root, id, `${id}.glb`));

  it('is a quadruped glb character in the Animals group with a seat and a handoff in its mouth', () => {
    expect(def.kind).toBe('glb');
    expect(def.rig).toBe('quadruped');
    expect(def.group).toBe('animals');
    expect(def.handoff.style).toBe('mouth');
    expect(['chair', 'desk']).toContain(def.animalSeat);
    expect(def.bio.length).toBeGreaterThan(40);
    expect(def.inRandomPool).toBe(true);
  });

  it('has two or more signature moves', () => {
    expect(def.signatures.length).toBeGreaterThanOrEqual(2);
  });

  it('covers every animation state (animals have no humanoid default to fall back on)', () => {
    for (const state of ANIM_STATES) expect(def.animations[state].length, state).toBeGreaterThan(0);
  });

  it('every ref is a catalog pose or a clip that is in the model', () => {
    const refs = [
      ...Object.values(def.animations).flatMap((pool) => pool.map((c) => c.ref)),
      ...def.signatures.map((s) => s.ref),
    ];
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) {
      const parsed = parseAnimRef(ref);
      expect(parsed, ref).not.toBeNull();
      if (parsed!.type === 'proc') expect(animalProc(parsed!.name), ref).toBeDefined();
      else expect(clips, ref).toContain(parsed!.name);
    }
  });

  it('the model has the clips the buddy mini and the walk rely on', () => {
    for (const name of ['Idle', 'Walk']) expect(clips).toContain(name);
  });
});

function stubApi(species: 'pug' | 'cat'): AnimalPoseApi & { written: number[] } {
  const written: number[] = [];
  const rootPose: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  return {
    species,
    params: { seated: false, sitDrop: 0, walkPhase: 6 },
    stride: { walk: 0.6, run: 1 },
    root: rootPose,
    clock: 3.3,
    rump: { y: 0.4, z: -0.3 },
    core: { y: 0.45, z: 0 },
    written,
    has: () => true,
    rot: (_bone, pitch, yaw = 0, roll = 0) => void written.push(pitch, yaw, roll),
    move: (_bone, x, y, z) => void written.push(x, y, z),
  };
}

describe('the animal catalog', () => {
  const ids = animalProcIds();

  it('has the poses the characters and the desk buddies use', () => {
    for (const id of [
      'animal.stand',
      'animal.sit',
      'animal.type',
      'animal.think',
      'animal.runCommand',
      'animal.hop',
      'animal.gait', // the procedural gait of an animal whose file has no walk clip
      'animal.gaitRun',
      'animal.trot',
      'animal.trotRun',
      'animal.slump',
      'animal.carry',
      'animal.waveStand',
      'animal.raisePaw',
      'sig.pug.wiggle',
      'sig.cat.knockPen',
      'sig.cat.loaf',
      'sig.dog.tiltHead',
      'sig.dog.offerPaw',
      'sig.dog.shakeOff',
    ])
      expect(ids, id).toContain(id);
  });

  it.each(ids)('%s writes only finite numbers, over its whole length, for both animals', (id) => {
    const clip = animalProc(id)!;
    expect(clip.duration).toBeGreaterThan(0);
    for (const species of SPECIES) {
      const api = stubApi(species);
      for (let t = 0; t <= clip.duration + 0.5; t += clip.duration / 12) {
        clip.fn(api, t);
        for (const v of Object.values(api.root))
          expect(Number.isFinite(v), `${species} ${id} root`).toBe(true);
      }
      expect(api.written.every(Number.isFinite), `${species} ${id}`).toBe(true);
      // a pose never throws a bone around by more than about two full turns
      expect(Math.max(...api.written.map(Math.abs), 0), `${species} ${id}`).toBeLessThan(7);
    }
  });
});
