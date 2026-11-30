import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANIM_STATES,
  animStateFor,
  mayBeInDefaultPool,
  normalizePool,
  parseAnimRef,
  validateCharacterDef,
  variantCount,
  variantTints,
  CAST_VERSION,
  type CharacterDef,
} from './character';
import { VISUAL_STATES } from './agent';

const minimal = {
  schema: 1,
  id: 'tester',
  name: 'Tester',
  model: 'tester.vrm',
};

function ok(input: unknown, id?: string): CharacterDef {
  const result = validateCharacterDef(input, id);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.def;
}

function errors(input: unknown, id?: string): string[] {
  const result = validateCharacterDef(input, id);
  return result.ok ? [] : result.errors;
}

describe('parseAnimRef', () => {
  it('splits proc: and clip: refs', () => {
    expect(parseAnimRef('proc:idle.rest')).toEqual({ type: 'proc', name: 'idle.rest' });
    expect(parseAnimRef('clip:Idle_Loop')).toEqual({ type: 'clip', name: 'Idle_Loop' });
  });
  it('rejects anything else', () => {
    for (const bad of ['idle', 'proc:', 'wat:x', 'proc:a/b', '', 5, null, undefined]) {
      expect(parseAnimRef(bad)).toBeNull();
    }
  });
});

describe('animStateFor', () => {
  it('maps every app visual state onto a character animation state', () => {
    for (const visual of VISUAL_STATES) {
      expect(ANIM_STATES).toContain(animStateFor(visual));
    }
    expect(animStateFor('needs_approval')).toBe('needsApproval');
    expect(animStateFor('error')).toBe('slump');
    expect(animStateFor('blocked')).toBe('shrug');
    expect(animStateFor('done')).toBe('celebrate');
    expect(animStateFor('editing')).toBe('type');
    expect(animStateFor('whatever')).toBe('idle');
  });
});

describe('normalizePool', () => {
  it('accepts a ref, a list, and weighted entries', () => {
    const errs: string[] = [];
    expect(normalizePool(errs, 'x', 'proc:a')).toEqual([{ ref: 'proc:a', weight: 1 }]);
    expect(normalizePool(errs, 'x', ['proc:a', { ref: 'clip:B', weight: 3 }])).toEqual([
      { ref: 'proc:a', weight: 1 },
      { ref: 'clip:B', weight: 3 },
    ]);
    expect(errs).toEqual([]);
  });
  it('reports bad refs and weights with their position', () => {
    const errs: string[] = [];
    normalizePool(errs, 'animations.idle', ['nope', { ref: 'proc:ok', weight: 0 }]);
    expect(errs).toHaveLength(2);
    expect(errs[0]).toContain('animations.idle[0]');
    expect(errs[1]).toContain('animations.idle[1]');
  });
});

describe('validateCharacterDef', () => {
  it('fills defaults for a minimal definition', () => {
    const def = ok(minimal, 'tester');
    expect(def).toMatchObject({
      id: 'tester',
      kind: 'vrm',
      scale: 1,
      headScale: 1,
      heightOffset: 0,
      inRandomPool: false, // an anime character with no stated presentation is pick-only
      presentation: 'neutral',
      footsteps: 'soft',
      entrance: 'walk',
      handoff: { style: 'hands', hand: 'right' },
      signatures: [],
      variants: [],
    });
    // Every state is present (empty = the shared default is used)
    for (const state of ANIM_STATES) expect(def.animations[state]).toEqual([]);
  });

  it('keeps non-masculine anime characters out of the default pool (the flag cannot override it)', () => {
    const feminine = validateCharacterDef(
      { ...minimal, presentation: 'feminine', inRandomPool: true },
      'tester',
    );
    expect(feminine.ok).toBe(true);
    if (feminine.ok) {
      expect(feminine.def.inRandomPool).toBe(false);
      expect(feminine.warnings.join(' ')).toContain('inRandomPool is ignored');
    }
    // no presentation said = neutral: an anime drop-in is pick-only too
    expect(ok(minimal, 'tester').presentation).toBe('neutral');
    expect(ok(minimal, 'tester').inRandomPool).toBe(false);
    // a masculine anime character (a future Kai) joins the pool; people and animals are not limited
    // by it
    expect(ok({ ...minimal, presentation: 'masculine' }, 'tester').inRandomPool).toBe(true);
    expect(
      ok({ ...minimal, kind: 'glb', model: 'x.glb', rig: 'universal', presentation: 'feminine' })
        .inRandomPool,
    ).toBe(true);
    expect(errors({ ...minimal, presentation: 'other' })[0]).toContain('presentation');
    expect(mayBeInDefaultPool('anime', 'feminine')).toBe(false);
    expect(mayBeInDefaultPool('anime', 'neutral')).toBe(false);
    expect(mayBeInDefaultPool('anime', 'masculine')).toBe(true);
    expect(mayBeInDefaultPool('people', 'feminine')).toBe(true);
    expect(mayBeInDefaultPool('animals', 'neutral')).toBe(true);
  });

  it('requires the id to match the folder name', () => {
    expect(errors(minimal, 'other')[0]).toContain('must match its folder');
    expect(errors({ ...minimal, id: 'Bad Id' })[0]).toContain('id must be');
  });

  it('checks the model file name and kind', () => {
    expect(errors({ ...minimal, model: '../evil.vrm' })).not.toEqual([]);
    expect(errors({ ...minimal, model: 'a/b.vrm' })).not.toEqual([]);
    expect(errors({ ...minimal, model: 'x.txt' })).not.toEqual([]);
    expect(errors({ ...minimal, kind: 'glb' })[0]).toContain('.glb');
    expect(errors({ ...minimal, kind: 'glb', model: 'x.glb' })).toEqual([]);
  });

  it('range-checks numbers, colours and the bubble attach point', () => {
    expect(errors({ ...minimal, scale: 0 })[0]).toContain('scale');
    expect(errors({ ...minimal, scale: 'big' })[0]).toContain('scale');
    expect(errors({ ...minimal, accent: 'red' })[0]).toContain('accent');
    expect(errors({ ...minimal, bubbleAttach: [0, 1] })[0]).toContain('bubbleAttach');
    expect(errors({ ...minimal, bubbleAttach: [0, 99, 0] })[0]).toContain('bubbleAttach');
    expect(ok({ ...minimal, bubbleAttach: [0, 0.1, 0], accent: '#aabbcc' }).bubbleAttach).toEqual([
      0, 0.1, 0,
    ]);
  });

  it('validates animation pools, signatures, handoff and expressions', () => {
    const def = ok({
      ...minimal,
      inRandomPool: false,
      animations: {
        idle: ['proc:idle.rest', { ref: 'clip:Idle_Loop', weight: 2 }],
        bogusState: 'proc:x',
      },
      signatures: [
        { id: 'spin', label: 'Spin', ref: 'proc:sig.x.spin', states: ['celebrate'], weight: 2 },
      ],
      handoff: { style: 'head', hand: 'both' },
      expressions: { happy: 'Joy' },
    });
    expect(def.inRandomPool).toBe(false);
    expect(def.animations.idle).toHaveLength(2);
    expect(def.signatures[0]).toMatchObject({ id: 'spin', weight: 2 });
    expect(def.handoff).toEqual({ style: 'head', hand: 'both' });
    expect(def.expressions).toEqual({ happy: 'Joy' });

    expect(errors({ ...minimal, animations: { idle: ['bad'] } })[0]).toContain(
      'animations.idle[0]',
    );
    expect(errors({ ...minimal, animations: 'x' })).not.toEqual([]);
    expect(
      errors({ ...minimal, signatures: [{ id: 'a', label: 'A', ref: 'proc:x', states: [] }] }),
    ).not.toEqual([]);
    expect(
      errors({ ...minimal, signatures: [{ id: 'a', label: 'A', ref: 'proc:x', states: ['nap'] }] }),
    ).not.toEqual([]);
    expect(errors({ ...minimal, handoff: { style: 'teleport' } })).not.toEqual([]);
    expect(errors({ ...minimal, inRandomPool: 'yes' })).not.toEqual([]);
    expect(errors(42)).toEqual(['the file must contain a JSON object']);
  });

  it('reads colour variants: an id, a label and tints with a name pattern and a colour', () => {
    const def = ok({
      ...minimal,
      variants: [
        { id: 'navy', label: 'Navy coat', tints: [{ match: 'coat|jacket', color: '#1F2A44' }] },
        {
          id: 'grey',
          label: 'Grey hair',
          tints: [
            { match: '^x_hair$', color: '#C8C8CC' },
            { match: 'beard', color: '#DDDDE0' },
          ],
        },
      ],
    });
    expect(def.variants).toEqual([
      { id: 'navy', label: 'Navy coat', tints: [{ match: 'coat|jacket', color: '#1f2a44' }] },
      {
        id: 'grey',
        label: 'Grey hair',
        tints: [
          { match: '^x_hair$', color: '#c8c8cc' },
          { match: 'beard', color: '#dddde0' },
        ],
      },
    ]);
    expect(variantCount(def)).toBe(3);
    expect(variantTints(def, 0)).toBeNull();
    expect(variantTints(def, 1)).toEqual(def.variants[0]!.tints);
    expect(variantTints(def, 2)).toEqual(def.variants[1]!.tints);
    expect(variantTints(def, 3)).toBeNull(); // out of range: the canonical look
    expect(variantTints(def, -1)).toBeNull();
    expect(variantTints(null, 1)).toBeNull();
    expect(variantCount(ok(minimal))).toBe(1);
  });

  it('rejects a bad variant: a repeated id, no tints, a broken pattern or a colour that is not #rrggbb', () => {
    const tint = { match: 'hair', color: '#112233' };
    expect(errors({ ...minimal, variants: 'navy' })[0]).toContain('variants must be a list');
    expect(errors({ ...minimal, variants: [{ id: 'a', label: 'A', tints: [] }] })[0]).toContain(
      'variants[0].tints',
    );
    expect(
      errors({
        ...minimal,
        variants: [
          { id: 'a', label: 'A', tints: [tint] },
          { id: 'a', label: 'B', tints: [tint] },
        ],
      })[0],
    ).toContain('used twice');
    expect(
      errors({
        ...minimal,
        variants: [{ id: 'a', label: 'A', tints: [{ match: '(', color: '#112233' }] }],
      })[0],
    ).toContain('variants[0].tints[0].match');
    expect(
      errors({
        ...minimal,
        variants: [{ id: 'a', label: 'A', tints: [{ match: 'x', color: 'red' }] }],
      })[0],
    ).toContain('variants[0].tints[0].color');
    expect(errors({ ...minimal, variants: [{ id: 'a', tints: [tint] }] })[0]).toContain(
      'variants[0].label',
    );
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `v${i}`,
      label: `V${i}`,
      tints: [tint],
    }));
    expect(errors({ ...minimal, variants: many })[0]).toContain('at most 8');
  });

  it('warns about unknown states instead of failing', () => {
    const result = validateCharacterDef({ ...minimal, animations: { moonwalk: 'proc:x' } });
    expect(result.ok && result.warnings[0]).toContain('moonwalk');
  });
});

const charDir = resolve(import.meta.dirname, '../../assets/characters');
const shipped = readdirSync(charDir).map((id) => {
  const raw = JSON.parse(readFileSync(join(charDir, id, `${id}.char.json`), 'utf8')) as unknown;
  return { id, raw, result: validateCharacterDef(raw, id) };
});

describe('shipped character definitions', () => {
  it('there are fifteen: six anime, six people and three animals, ten of them in the random pool', () => {
    expect(CAST_VERSION).toBe(3);
    expect(shipped.map((s) => s.id).sort()).toEqual([
      'cat',
      'dog',
      'fumiriya',
      'gus',
      'jonah',
      'maya',
      'mei',
      'priya',
      'pug',
      'shibu',
      'shino',
      'theo',
      'victoria',
      'vita',
      'vivi',
    ]);
  });

  for (const s of shipped) {
    describe(s.id, () => {
      it('is valid', () => {
        expect(s.result.ok && s.result.warnings).toEqual([]);
        expect(s.result.ok).toBe(true);
      });

      it('maps every app state, and has a model file next to it', () => {
        const def = (s.result as { def: CharacterDef }).def;
        for (const state of ANIM_STATES)
          expect(def.animations[state].length, state).toBeGreaterThan(0);
        expect(readdirSync(join(charDir, s.id))).toContain(def.model);
      });

      it('has at least two signature moves, each tied to states it can fire in', () => {
        const def = (s.result as { def: CharacterDef }).def;
        expect(def.signatures.length).toBeGreaterThanOrEqual(2);
        for (const sig of def.signatures) {
          expect(sig.ref.startsWith('proc:sig.')).toBe(true);
          expect(sig.states.length).toBeGreaterThan(0);
        }
        expect(def.handoff).toEqual({
          style: def.rig === 'quadruped' ? 'mouth' : 'hands',
          hand: 'right',
        });
      });
    });
  }

  it('every bio and signature label reads as an adult coworker (no school or student framing)', () => {
    // whole words only (so "kidding" is fine but "kid" is not)
    const SCHOOL =
      /(^|[^a-z])(student|school|schoolgirl|schoolboy|council|classmate|homework|teacher|uniform|club|gym class|recess|senpai|kid|child|girl|boy)([^a-z]|$)/i;
    for (const s of shipped) {
      const def = (s.result as { def: CharacterDef }).def;
      expect(def.tagline.length, s.id).toBeGreaterThan(10);
      expect(def.tagline, s.id).not.toMatch(SCHOOL);
      expect(def.bio, s.id).not.toMatch(SCHOOL);
      for (const sig of def.signatures) expect(sig.label, `${s.id} ${sig.id}`).not.toMatch(SCHOOL);
    }
  });

  it('the default random pool is ten: one anime man, six people, three animals (every VRoid anime girl is pick-only)', () => {
    const inPool = shipped
      .map((s) => (s.result as { def: CharacterDef }).def)
      .filter((def) => def.inRandomPool);
    expect(inPool.map((d) => d.id).sort()).toEqual([
      'cat',
      'dog',
      'fumiriya',
      'gus',
      'jonah',
      'maya',
      'mei',
      'priya',
      'pug',
      'theo',
    ]);
    const byGroup = (group: string) => inPool.filter((d) => d.group === group).length;
    expect([byGroup('anime'), byGroup('people'), byGroup('animals')]).toEqual([1, 6, 3]);
    // men and women among the people, and the only anime in the pool is a man
    const people = inPool.filter((d) => d.group === 'people').map((d) => d.presentation);
    expect(people.filter((p) => p === 'masculine').length).toBeGreaterThanOrEqual(3);
    expect(people.filter((p) => p === 'feminine').length).toBeGreaterThanOrEqual(3);
    for (const id of ['shino', 'shibu', 'vivi', 'victoria', 'vita']) {
      const def = (shipped.find((s) => s.id === id)!.result as { def: CharacterDef }).def;
      expect(def.inRandomPool, id).toBe(false);
      expect(def.presentation, id).toBe('feminine');
    }
  });

  it('no anime character that is not masculine is in the default pool, whatever its file says', () => {
    for (const s of shipped) {
      const def = (s.result as { def: CharacterDef }).def;
      if (def.group === 'anime' && def.presentation !== 'masculine') {
        expect(def.inRandomPool, s.id).toBe(false);
      }
      expect(def.inRandomPool && def.group === 'anime' ? def.presentation : 'masculine', s.id).toBe(
        'masculine',
      );
    }
  });

  it('every character has a group, a rig and an adult bio that fit together', () => {
    for (const s of shipped) {
      const def = (s.result as { def: CharacterDef }).def;
      expect(def.bio.length, s.id).toBeGreaterThan(60);
      expect(def.bio.length, s.id).toBeLessThanOrEqual(320);
      if (def.kind === 'vrm') expect([def.rig, def.group], s.id).toEqual(['vrm', 'anime']);
      else if (def.rig === 'universal') expect(def.group, s.id).toBe('people');
      else expect([def.rig, def.group], s.id).toEqual(['quadruped', 'animals']);
      expect(def.model.endsWith(def.kind === 'vrm' ? '.vrm' : '.glb'), s.id).toBe(true);
    }
  });

  it('the animals say where they sit at the desk (the pug on the chair, the cat on the desk)', () => {
    const defOf = (id: string) =>
      (shipped.find((s) => s.id === id)!.result as { def: CharacterDef }).def;
    expect(defOf('pug').animalSeat).toBe('chair');
    expect(defOf('cat').animalSeat).toBe('desk');
    expect(defOf('dog').animalSeat).toBe('chair');
  });
});

describe('portrait override (the round face portrait framing)', () => {
  it('is absent by default and parsed when given', () => {
    expect(ok(minimal).portrait).toBeUndefined();
    expect(
      ok({ ...minimal, portrait: { up: 0.02, distance: 2.4, fov: 30, yaw: -15 } }).portrait,
    ).toEqual({
      up: 0.02,
      distance: 2.4,
      fov: 30,
      yaw: -15,
    });
    expect(ok({ ...minimal, portrait: { distance: 2.3 } }).portrait).toEqual({ distance: 2.3 });
    expect(ok({ ...minimal, portrait: {} }).portrait).toBeUndefined();
  });

  it('rejects a value outside its limits, a non-number and a non-object, naming the field', () => {
    for (const bad of [{ distance: 0 }, { fov: 90 }, { yaw: 200 }, { up: 'high' }, { up: 3 }]) {
      const field = Object.keys(bad)[0]!;
      expect(errors({ ...minimal, portrait: bad }).join(' '), JSON.stringify(bad)).toContain(
        `portrait.${field}`,
      );
    }
    expect(errors({ ...minimal, portrait: 'close' }).join(' ')).toContain(
      'portrait must be an object',
    );
  });
});
