import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANIM_STATES, parseAnimRef, validateCharacterDef } from '@shared/character';
import { animalProc } from './animal/animalCatalog';
import { procClip } from './catalogAll';
import { NEW_CAST_SIGNATURES } from './newCastSignatures';

const charDir = resolve(import.meta.dirname, '../../../../assets/characters');

describe('the new cast signature lists', () => {
  const ids = Object.keys(NEW_CAST_SIGNATURES) as (keyof typeof NEW_CAST_SIGNATURES)[];

  it('every person has three moves and the dog three, with unique ids and real states', () => {
    for (const id of ids) {
      const moves = NEW_CAST_SIGNATURES[id];
      expect(moves.length, id).toBe(3);
      expect(new Set(moves.map((m) => m.id)).size, id).toBe(moves.length);
      for (const move of moves) {
        expect(move.label.length, `${id} ${move.id}`).toBeGreaterThan(5);
        expect(move.weight, `${id} ${move.id}`).toBeGreaterThan(0);
        expect(move.states.length).toBeGreaterThan(0);
        for (const state of move.states) expect(ANIM_STATES).toContain(state);
        expect(parseAnimRef(move.ref)?.name.startsWith(`sig.${id}.`), move.ref).toBe(true);
      }
      // each one has a celebrate move or an idle-state one: the same spread the other characters
      // have
      expect(
        moves.some((m) => m.states.includes('celebrate')),
        id,
      ).toBe(true);
    }
  });

  it('every ref is a registered one-shot procedural clip (people: the pose catalog, the dog: the animal catalog)', () => {
    for (const id of ids) {
      for (const move of NEW_CAST_SIGNATURES[id]) {
        const name = parseAnimRef(move.ref)!.name;
        if (id === 'dog') {
          const clip = animalProc(name);
          expect(clip, move.ref).toBeDefined();
          expect(clip!.oneShot, move.ref).toBe(true);
          expect(clip!.seatedOnly, move.ref).toBe(true);
        } else {
          const clip = procClip(name);
          expect(clip, move.ref).toBeDefined();
          expect(clip!.oneShot, move.ref).toBe(true);
        }
      }
    }
  });

  it('the shipped files carry exactly these lists (once the files exist)', () => {
    for (const id of ids) {
      const file = join(charDir, id, `${id}.char.json`);
      if (!existsSync(file)) continue;
      const result = validateCharacterDef(JSON.parse(readFileSync(file, 'utf8')), id);
      expect(result.ok, id).toBe(true);
      if (result.ok) expect(result.def.signatures, id).toEqual(NEW_CAST_SIGNATURES[id]);
    }
  });
});
