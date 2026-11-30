import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  parseAnimRef,
  validateCharacterDef,
  type CharacterDef,
} from '@shared/character';
import { procClip, procIds } from './catalogAll';
import type { ClipParams } from './clips';
import { DEFAULT_ANIMATIONS, resolveAnimations } from './defaults';
import { POSE_BONES, Pose } from './pose';

const seated: ClipParams = { seated: true, sitDrop: 0.21, walkPhase: 1.3 };
const standing: ClipParams = { seated: false, sitDrop: 0.21, walkPhase: 1.3 };

const root = resolve(import.meta.dirname, '../../../..');

function libraryClipNames(): Set<string> {
  const names = new Set<string>();
  for (const file of ['ual1.glb', 'ual2.glb']) {
    const buf = readFileSync(join(root, 'assets/animations', file));
    const len = buf.readUInt32LE(12);
    const json = JSON.parse(buf.toString('utf8', 20, 20 + len)) as {
      animations?: { name: string }[];
    };
    for (const a of json.animations ?? []) names.add(a.name);
  }
  return names;
}

const charDir = join(root, 'assets/characters');
const shipped: CharacterDef[] = readdirSync(charDir)
  .map((id) => {
    const raw = JSON.parse(readFileSync(join(charDir, id, `${id}.char.json`), 'utf8')) as unknown;
    const result = validateCharacterDef(raw, id);
    if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
    return result.def;
  })
  // the people and anime characters (the Pose system); the animals have their own catalog
  // (animalCatalog.test.ts)
  .filter((d) => d.rig !== 'quadruped');

describe('procedural clip catalog', () => {
  const ids = procIds();

  it('is big enough to give every state variety', () => {
    expect(ids.length).toBeGreaterThanOrEqual(60);
  });

  it('writes finite, unit-length rotations for every clip, seated and standing', () => {
    for (const id of ids) {
      const clip = procClip(id)!;
      expect(clip.duration, id).toBeGreaterThan(0);
      for (const params of [seated, standing]) {
        for (const frac of [0, 0.13, 0.5, 0.77, 1, 1.6]) {
          const pose = new Pose();
          clip.fn(pose, clip.duration * frac, params);
          for (const [i, q] of pose.q.entries()) {
            expect(Number.isFinite(q.x + q.y + q.z + q.w), `${id}@${frac} ${POSE_BONES[i]}`).toBe(
              true,
            );
            expect(q.length(), `${id}@${frac} ${POSE_BONES[i]}`).toBeCloseTo(1, 4);
          }
          expect(Number.isFinite(pose.hips.x + pose.hips.y + pose.hips.z), id).toBe(true);
          expect(pose.mouth, id).toBeGreaterThanOrEqual(0);
          expect(pose.mouth, id).toBeLessThanOrEqual(1);
          for (const side of ['left', 'right'] as const) {
            expect(pose.hands[side].curl, id).toBeGreaterThanOrEqual(0);
            expect(pose.hands[side].curl, id).toBeLessThanOrEqual(1.0001);
          }
        }
      }
    }
  });

  it('starts and ends one-shots at (almost) the same pose, so the blend back is quiet', () => {
    for (const id of ids) {
      const clip = procClip(id)!;
      if (!clip.oneShot) continue;
      const a = new Pose();
      const b = new Pose();
      clip.fn(a, 0, seated);
      clip.fn(b, clip.duration, seated);
      // compare the arms and head: they return to rest (the idle pose they blend into).
      for (const bone of ['leftUpperArm', 'rightUpperArm', 'head'] as const) {
        const q0 = a.get(bone);
        const q1 = b.get(bone);
        expect(q0.angleTo(q1), `${id} ${bone}`).toBeLessThan(0.9);
      }
    }
  });

  it('never raises one arm straight up in an idle variant (that is the needs-approval wave)', () => {
    const up = (pose: Pose, side: 'left' | 'right'): number => {
      const q = pose.get(side === 'left' ? 'leftUpperArm' : 'rightUpperArm');
      return new Vector3(side === 'left' ? 1 : -1, 0, 0).applyQuaternion(q).y;
    };
    const quiet = [
      ...DEFAULT_ANIMATIONS.idle,
      ...shipped.flatMap((d) => d.animations.idle),
      ...DEFAULT_ANIMATIONS.wave,
    ]
      .map((c) => parseAnimRef(c.ref))
      .filter((r) => r?.type === 'proc')
      .map((r) => r!.name);
    const sigIdle = shipped.flatMap((d) =>
      d.signatures.filter((s) => s.states.includes('idle')).map((s) => s.ref.slice(5)),
    );
    for (const name of new Set([...quiet, ...sigIdle])) {
      const clip = procClip(name)!;
      for (const params of [seated, standing]) {
        for (let t = 0; t <= clip.duration; t += 0.1) {
          const pose = new Pose();
          clip.fn(pose, t, params);
          const l = up(pose, 'left');
          const r = up(pose, 'right');
          const one = (hi: number, lo: number) => hi > 0.8 && lo < 0.3;
          expect(one(l, r) || one(r, l), `${name}@${t.toFixed(1)}`).toBe(false);
        }
      }
    }
  });

  it('has a clip behind every procedural ref in the default animation map', () => {
    for (const state of ANIM_STATES) {
      for (const c of DEFAULT_ANIMATIONS[state]) {
        const ref = parseAnimRef(c.ref)!;
        if (ref.type === 'proc') expect(procClip(ref.name), `${state} ${c.ref}`).toBeDefined();
      }
    }
  });
});

describe('animation maps and the shipped animation library', () => {
  const library = libraryClipNames();

  it('the library has the clips the maps use', () => {
    expect(library.size).toBeGreaterThanOrEqual(80);
    for (const need of [
      'Idle_Loop',
      'Sitting_Idle_Loop',
      'Walk_Loop',
      'Jog_Fwd_Loop',
      'Dance_Loop',
      'Yes',
      'PickUp_Table',
    ]) {
      expect(library.has(need), need).toBe(true);
    }
  });

  it('every clip: ref in the defaults and in the humanoid definitions exists in the library', () => {
    const check = (where: string, ref: string) => {
      const parsed = parseAnimRef(ref)!;
      if (parsed.type === 'clip') expect(library.has(parsed.name), `${where}: ${ref}`).toBe(true);
      else expect(procClip(parsed.name), `${where}: ${ref}`).toBeDefined();
    };
    for (const state of ANIM_STATES)
      for (const c of DEFAULT_ANIMATIONS[state]) check(`default ${state}`, c.ref);
    for (const def of shipped) {
      for (const state of ANIM_STATES)
        for (const c of def.animations[state]) check(`${def.id} ${state}`, c.ref);
      for (const sig of def.signatures) check(`${def.id} signature ${sig.id}`, sig.ref);
    }
  });

  it('every shipped signature is a one-shot, so it plays through once', () => {
    for (const def of shipped) {
      for (const sig of def.signatures) {
        expect(procClip(sig.ref.slice(5))!.oneShot, `${def.id} ${sig.id}`).toBe(true);
      }
    }
  });

  it('a definition with no animations of its own gets the shared defaults', () => {
    const resolved = resolveAnimations({});
    for (const state of ANIM_STATES) expect(resolved[state]).toBe(DEFAULT_ANIMATIONS[state]);
  });

  it('every state can always play something procedural, even with no clip library at all', () => {
    for (const state of ANIM_STATES) {
      const proc = DEFAULT_ANIMATIONS[state].filter((c) => c.ref.startsWith('proc:'));
      expect(proc.length, state).toBeGreaterThan(0);
    }
  });
});
