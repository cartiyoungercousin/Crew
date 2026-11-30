import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import {
  parseAnimRef,
  validateCharacterDef,
  variantTints,
  type CharacterDef,
} from '@shared/character';
import type { RootPose } from './animal/AnimalRig';
import { animalProc, describeAnimalRef, type AnimalPoseApi } from './animal/animalCatalog';
import { ANIMAL_QUIRKS } from './animal/animalQuirks';
import { base } from './clips';
import { Pose, POSE_BONES } from './pose';
import { QUIRK_CLIPS } from './quirkClips';
import { describeRef } from './refs';
import {
  ACCESSORY_KINDS,
  ACCESSORY_SLOT,
  PERSONALITY,
  PERSONALITY_IDS,
  effectiveTints,
  personalityOf,
  quirkSignatures,
} from './personality';
import { procClip } from './catalogAll';
import { tintFor } from './variantTint';

const CHARACTERS = resolve(import.meta.dirname, '../../../../assets/characters');
const SHIPPED = readdirSync(CHARACTERS, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

function load(id: string): CharacterDef {
  const json = JSON.parse(
    readFileSync(resolve(CHARACTERS, id, `${id}.char.json`), 'utf8'),
  ) as unknown;
  const result = validateCharacterDef(json, id);
  if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
  return result.def;
}

function glbMaterialNames(id: string): string[] {
  const buf = readFileSync(resolve(CHARACTERS, id, `${id}.glb`));
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8')) as {
    materials?: { name?: string }[];
  };
  return (json.materials ?? []).map((m) => m.name ?? '');
}

const PEOPLE = ['theo', 'maya', 'jonah', 'priya', 'gus', 'mei'];
const ANIMALS = ['pug', 'cat', 'dog'];

describe('the personality table', () => {
  it('covers exactly the characters that ship, so a new character cannot be forgotten and an old one cannot linger', () => {
    expect([...PERSONALITY_IDS].sort()).toEqual(SHIPPED);
    expect(SHIPPED).toHaveLength(15);
  });

  it('gives every one a distinct accessory kind or a distinct colour scheme (a varied roster)', () => {
    const seen = new Set<string>();
    for (const id of PERSONALITY_IDS) {
      const spec = PERSONALITY[id]!.accessory;
      const key = `${spec.kind}|${spec.colors.main}`;
      expect(seen.has(key), `${id} repeats ${key}`).toBe(false);
      seen.add(key);
    }
    // the same kind on more than two characters would read as a uniform
    const byKind = new Map<string, number>();
    for (const id of PERSONALITY_IDS) {
      const kind = PERSONALITY[id]!.accessory.kind;
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    }
    for (const [kind, n] of byKind) expect(n, kind).toBeLessThanOrEqual(2);
  });

  it('uses only accessory kinds the builder knows, worn on a bone every rig of that kind has, in plain hex colours', () => {
    for (const id of PERSONALITY_IDS) {
      const spec = PERSONALITY[id]!.accessory;
      expect(ACCESSORY_KINDS, id).toContain(spec.kind);
      expect(['head', 'neck', 'chest'], id).toContain(ACCESSORY_SLOT[spec.kind]);
      for (const color of Object.values(spec.colors)) expect(color, id).toMatch(/^#[0-9a-f]{6}$/i);
      expect(spec.colors.main, id).toBeDefined();
    }
  });

  it('puts a collar-type accessory on the animals and nothing a quadruped has no bone for', () => {
    for (const id of ANIMALS) {
      const slot = ACCESSORY_SLOT[PERSONALITY[id]!.accessory.kind];
      expect(['neck', 'head'], id).toContain(slot);
    }
    // a lanyard needs a chest: people only
    for (const id of PERSONALITY_IDS)
      if (ACCESSORY_SLOT[PERSONALITY[id]!.accessory.kind] === 'chest')
        expect(PEOPLE, id).toContain(id);
  });

  it("personalityOf is null for anyone who is not on the roster (an owner's own character)", () => {
    expect(personalityOf('my-friend-1a2b')).toBeNull();
    expect(personalityOf(null)).toBeNull();
    expect(personalityOf('theo')).toBe(PERSONALITY.theo);
  });
});

describe('quirks', () => {
  it('every character has one: a signature move for an idle pick, in the shape the Performer takes', () => {
    for (const id of PERSONALITY_IDS) {
      const [sig, extra] = quirkSignatures(id);
      expect(extra, id).toBeUndefined();
      expect(sig, id).toBeDefined();
      expect(sig!.id).toBe(`quirk.${id}`);
      expect(sig!.states).toEqual(['idle']);
      expect(sig!.weight).toBeGreaterThan(0);
      expect(sig!.weight).toBeLessThanOrEqual(2);
      expect(parseAnimRef(sig!.ref), id).not.toBeNull();
    }
    expect(quirkSignatures('someone-else')).toEqual([]);
    expect(quirkSignatures(null)).toEqual([]);
  });

  it("is new: no quirk reuses one of the character's own signature moves", () => {
    for (const id of PERSONALITY_IDS) {
      const refs = new Set(load(id).signatures.map((s) => s.ref));
      for (const sig of quirkSignatures(id)) expect(refs.has(sig.ref), id).toBe(false);
    }
  });

  it('every ref resolves for the character that has it: a procedural clip for a person, a pose for an animal', () => {
    for (const id of PERSONALITY_IDS) {
      const ref = quirkSignatures(id)[0]!.ref;
      const info = ANIMALS.includes(id)
        ? describeAnimalRef(ref, { clips: new Map() })
        : describeRef(ref, null);
      expect(info, `${id}: ${ref}`).not.toBeNull();
      // a short one-shot: 2 to 4 seconds, and an animal's only while it sits (that is where its
      // idles are)
      expect(info!.oneShot, id).toBe(true);
      expect(info!.duration, id).toBeGreaterThanOrEqual(2.4);
      expect(info!.duration, id).toBeLessThanOrEqual(4);
    }
  });

  it('is the quirk the table says, with the id the character name carries', () => {
    for (const id of PEOPLE.concat(['shibu', 'vivi', 'vita', 'victoria', 'fumiriya', 'shino'])) {
      const ref = PERSONALITY[id]!.quirk.ref;
      expect(ref, id).toContain(`quirk.${id}.`);
      expect(QUIRK_CLIPS[ref.replace('proc:', '') as keyof typeof QUIRK_CLIPS], id).toBeGreaterThan(
        0,
      );
    }
    for (const id of ANIMALS)
      expect(ANIMAL_QUIRKS[`animal.quirk.${id}` as keyof typeof ANIMAL_QUIRKS]).toBeGreaterThan(0);
  });

  it("Theo's quirk has a duck prop and nobody else's has one", () => {
    for (const id of PERSONALITY_IDS)
      expect(PERSONALITY[id]!.quirk.prop, id).toBe(id === 'theo' ? 'duck' : undefined);
  });
});

const angle = (a: Quaternion, b: Quaternion): number =>
  2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));

describe.each([false, true])("the people's quirk clips (seated: %s)", (seated) => {
  const params = { seated, sitDrop: 0.2, walkPhase: 0 };
  const ids = Object.keys(QUIRK_CLIPS) as (keyof typeof QUIRK_CLIPS)[];

  it.each(ids)('%s writes finite numbers along its whole length', (id) => {
    const clip = procClip(id)!;
    expect(clip.oneShot).toBe(true);
    const pose = new Pose();
    for (let t = 0; t <= clip.duration + 0.0001; t += 1 / 30) {
      pose.reset();
      clip.fn(pose, t, params);
      for (const q of pose.q)
        for (const v of [q.x, q.y, q.z, q.w]) expect(Number.isFinite(v)).toBe(true);
      for (const v of [pose.hips.x, pose.hips.y, pose.hips.z, pose.mouth])
        expect(Number.isFinite(v)).toBe(true);
      expect(pose.mouth).toBeGreaterThanOrEqual(0);
      expect(pose.mouth).toBeLessThanOrEqual(1);
    }
  });

  it.each(ids)('%s eases in from the resting pose and back out to it (no snap)', (id) => {
    const clip = procClip(id)!;
    const rest = new Pose().reset();
    base(rest, params);
    for (const t of [0, clip.duration]) {
      const pose = new Pose().reset();
      clip.fn(pose, t, params);
      POSE_BONES.forEach((bone, i) => {
        expect(angle(pose.q[i]!, rest.q[i]!), `${id} ${bone} at ${t}`).toBeLessThan(0.06);
      });
    }
  });

  it.each(ids)(
    '%s stays in a believable range (no arm through the floor, no head turned right round)',
    (id) => {
      const clip = procClip(id)!;
      const rest = new Pose().reset();
      base(rest, params);
      const pose = new Pose();
      let worst = 0;
      for (let t = 0; t <= clip.duration; t += 1 / 30) {
        pose.reset();
        clip.fn(pose, t, params);
        // the legs belong to the seat layer or the standing pose: a quirk is an upper-body move
        for (const bone of [
          'leftUpperLeg',
          'rightUpperLeg',
          'leftLowerLeg',
          'rightLowerLeg',
          'leftFoot',
          'rightFoot',
        ] as const) {
          const i = POSE_BONES.indexOf(bone);
          expect(angle(pose.q[i]!, rest.q[i]!), `${id} ${bone}`).toBeLessThan(0.02);
        }
        worst = Math.max(
          worst,
          angle(pose.q[POSE_BONES.indexOf('head')]!, rest.q[POSE_BONES.indexOf('head')]!),
        );
        expect(Math.abs(pose.hips.y - rest.hips.y)).toBeLessThan(0.05);
      }
      expect(worst).toBeLessThan(1.1);
    },
  );
});

function stubApi(species: 'pug' | 'cat'): AnimalPoseApi & { written: number[] } {
  const written: number[] = [];
  const rootPose: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  return {
    species,
    params: { seated: true, sitDrop: 0, walkPhase: 0 },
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

describe.each(['pug', 'cat'] as const)("the animals' quirk poses (%s skeleton)", (species) => {
  it.each(Object.keys(ANIMAL_QUIRKS))(
    '%s writes finite numbers over its whole length and moves the body only a little',
    (id) => {
      const clip = animalProc(id)!;
      expect(clip.oneShot).toBe(true);
      expect(clip.seatedOnly).toBe(true);
      for (let t = 0; t <= clip.duration + 0.0001; t += 1 / 30) {
        const api = stubApi(species);
        clip.fn(api, t);
        expect(api.written.length).toBeGreaterThan(0);
        for (const v of api.written) expect(Number.isFinite(v)).toBe(true);
        for (const v of Object.values(api.root)) expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(api.root.y)).toBeLessThan(0.2);
      }
    },
  );
});

describe('palettes', () => {
  it('only the six people carry one (the anime and the animals keep their own looks)', () => {
    for (const id of PERSONALITY_IDS)
      expect(PERSONALITY[id]!.palette !== undefined, id).toBe(PEOPLE.includes(id));
  });

  it.each(PEOPLE)(
    '%s: every tint names a material that is in the model, with a plain hex colour',
    (id) => {
      const materials = glbMaterialNames(id);
      for (const tint of PERSONALITY[id]!.palette!) {
        expect(tint.color).toMatch(/^#[0-9a-f]{6}$/i);
        expect(
          materials.some((name) => new RegExp(tint.match, 'i').test(name)),
          `${id}: ${tint.match}`,
        ).toBe(true);
      }
    },
  );

  it.each(PEOPLE)(
    '%s: the palette changes the look, and the colour variants never land on the same colour (no twins)',
    (id) => {
      const def = load(id);
      const materials = glbMaterialNames(id);
      const palette = PERSONALITY[id]!.palette!;
      // the canonical look is the palette
      expect(effectiveTints(def, 0)).toEqual(palette);
      for (let v = 1; v <= def.variants.length; v++) {
        const tints = effectiveTints(def, v)!;
        // a variant's own tints come first, so they win where they name the same material; the
        // palette fills in the rest
        expect(tints.slice(0, variantTints(def, v)!.length)).toEqual(variantTints(def, v));
        expect(tints.length).toBe(variantTints(def, v)!.length + palette.length);
        let differs = 0;
        for (const name of materials) {
          const own = tintFor(name, variantTints(def, v) ?? []);
          const canonical = tintFor(name, palette);
          if (!own) continue;
          if (canonical)
            expect(own.color.toLowerCase(), `${id} variant ${v} ${name}`).not.toBe(
              canonical.color.toLowerCase(),
            );
          differs++;
        }
        expect(differs, `${id} variant ${v} should still change something`).toBeGreaterThan(0);
      }
    },
  );

  it.each(PEOPLE)(
    '%s: no two people share a cardigan, top or hoodie colour (a varied cast)',
    (id) => {
      const colors = new Map<string, string>();
      for (const other of PEOPLE) {
        const main = PERSONALITY[other]!.palette![0]!.color.toLowerCase();
        expect(colors.has(main) && colors.get(main) !== other, `${other} repeats ${main}`).toBe(
          false,
        );
        colors.set(main, other);
      }
      void id;
    },
  );

  it('characters without a palette or variants have nothing to apply', () => {
    expect(effectiveTints(load('pug'), 0)).toBeNull();
    expect(effectiveTints(undefined, 0)).toBeNull();
    expect(effectiveTints({ id: 'x', variants: [] }, 3)).toBeNull();
  });
});
