import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  validateCharacterDef,
  type AnimState,
  type CharacterDef,
} from '@shared/character';
import { ClipLibrary } from './clipLibrary';
import { DEFAULT_ANIMATIONS, resolveAnimations } from './defaults';
import { describeRef } from './refs';
import './catalogAll';

const root = resolve(import.meta.dirname, '../../../../assets');

async function loadAnim(id: string): Promise<GLTF | null> {
  const buf = readFileSync(join(root, 'animations', `${id.split('/').pop()}.glb`));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(ab, '');
}

const library = new ClipLibrary({ loadGltf: loadAnim });

/** States a character is only ever seated for, and states it is only ever standing (or walking) for */
const SEATED_STATES: readonly AnimState[] = [
  'sit',
  'type',
  'read',
  'think',
  'runCommand',
  'slump',
  'shrug',
  'subagentSend',
];
const STANDING_STATES: readonly AnimState[] = [
  'walk',
  'run',
  'standUp',
  'web',
  'needsApproval',
  'celebrate',
  'pickUp',
  'carry',
  'handOver',
  'receive',
  'entrance',
  'exit',
];

function roster(): CharacterDef[] {
  const out: CharacterDef[] = [];
  for (const id of readdirSync(join(root, 'characters'))) {
    const json: unknown = JSON.parse(
      readFileSync(join(root, 'characters', id, `${id}.char.json`), 'utf8'),
    );
    const checked = validateCharacterDef(json, id);
    if (!checked.ok) throw new Error(`${id}: ${checked.errors.join('; ')}`);
    out.push(checked.def);
  }
  return out;
}

const humanoids = roster().filter((d) => d.rig !== 'quadruped');
const animals = roster().filter((d) => d.rig === 'quadruped');

type Pools = Readonly<Record<AnimState, readonly { ref: string }[]>>;

function deadEntries(pools: Pools): [AnimState, string, string][] {
  const dead: [AnimState, string, string][] = [];
  for (const state of ANIM_STATES) {
    for (const { ref } of pools[state]) {
      const info = describeRef(ref, library);
      if (!info) {
        dead.push([state, ref, 'does not resolve']);
        continue;
      }
      const standingOnly = info.standingOnly === true;
      if (standingOnly && SEATED_STATES.includes(state))
        dead.push([state, ref, 'standing-only in a seated state']);
      if (info.seatedOnly && STANDING_STATES.includes(state))
        dead.push([state, ref, 'chair-only in a standing state']);
    }
  }
  return dead;
}

describe('the humanoid pools and the recorded clips', () => {
  it('the check itself catches each kind of dead entry (it is not vacuous)', async () => {
    await library.load();
    const bad = {
      ...DEFAULT_ANIMATIONS,
      type: [{ ref: 'clip:Idle_Loop' }],
      celebrate: [{ ref: 'clip:Sitting_Idle_Loop' }],
      read: [{ ref: 'clip:No_Such_Clip' }],
    } as Pools;
    const found = deadEntries(bad).map(([state, ref]) => `${state} ${ref}`);
    expect(found).toEqual([
      'type clip:Idle_Loop',
      'read clip:No_Such_Clip',
      'celebrate clip:Sitting_Idle_Loop',
    ]);
  });

  it('the shared defaults resolve and have no dead entry', async () => {
    await library.load();
    expect(deadEntries(DEFAULT_ANIMATIONS)).toEqual([]);
  });

  for (const def of humanoids) {
    it(`${def.id}: every clip in every pool exists, and nothing in a pool can never play`, async () => {
      await library.load();
      const pools = resolveAnimations(def.animations);
      expect(deadEntries(pools), def.id).toEqual([]);
    });

    it(`${def.id}: every state can play something while seated (the seated states) and while standing (the standing ones)`, async () => {
      await library.load();
      const pools = resolveAnimations(def.animations);
      const playable = (state: AnimState, seated: boolean) =>
        pools[state].some((c) => {
          const info = describeRef(c.ref, library);
          if (!info) return false;
          if (info.seatedOnly && !seated) return false;
          if (info.standingOnly && seated) return false;
          return true;
        });
      for (const state of SEATED_STATES)
        expect(playable(state, true), `${def.id} ${state} seated`).toBe(true);
      for (const state of STANDING_STATES)
        expect(playable(state, false), `${def.id} ${state} standing`).toBe(true);
      expect(playable('idle', true)).toBe(true);
      expect(playable('idle', false)).toBe(true);
    });
  }

  it('the recorded clips added by the animation-depth pass are in the humanoid pools (and only theirs)', async () => {
    await library.load();
    for (const def of humanoids) {
      const refs = (state: AnimState) => def.animations[state].map((c) => c.ref);
      expect(refs('idle'), def.id).toContain('clip:Idle_No_Loop');
      expect(refs('web'), def.id).toContain('clip:Interact');
      expect(refs('celebrate'), def.id).toContain('clip:Yes');
    }
    // and each of those weights stays modest: a variant, never the main motion
    for (const def of humanoids) {
      for (const [state, ref] of [
        ['idle', 'clip:Idle_No_Loop'],
        ['web', 'clip:Interact'],
        ['celebrate', 'clip:Yes'],
      ] as const) {
        const weight = def.animations[state].find((c) => c.ref === ref)!.weight;
        const total = def.animations[state].reduce((sum, c) => sum + c.weight, 0);
        expect(weight / total, `${def.id} ${state} ${ref}`).toBeLessThan(0.45);
      }
    }
  });

  it('the animals never name a humanoid recorded clip (they play their own file)', async () => {
    await library.load();
    for (const def of animals) {
      for (const state of ANIM_STATES) {
        for (const { ref } of def.animations[state]) {
          if (!ref.startsWith('clip:')) continue;
          expect(library.has(ref.slice(5)), `${def.id} ${state} ${ref}`).toBe(false);
        }
      }
    }
  });
});
