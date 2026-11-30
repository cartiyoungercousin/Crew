// The default cast (the user's rules)

import { closeSync, openSync, readdirSync, readFileSync, readSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCharacterDef, variantCount, type CharacterDef } from '@shared/character';
import { DEFAULT_OWNER_AVATAR } from '@shared/ownerAvatar';
import { DEFAULT_CAST_ORDER, assignCharacters, drawPool, type PoolCharacter } from './assign';
import { findTwins, resolveVariants, type VariantAgent } from './castVariants';
import { SHIPPED_CAST, SHIPPED_LOOKS, seeded } from './castFixture.testutil';
import { tintFor } from './variantTint';

const cast = SHIPPED_CAST;
const castBase = { roster: cast, excluded: [], favorites: [], accepted: [] };
const agents = (...chars: (string | null)[]) =>
  chars.map((characterId, i) => ({ id: `ag${i}`, characterId }));
const isAnime = (id: string) => cast.find((c) => c.id === id)?.group === 'anime';

function hireOneByOne(
  n: number,
  options: { reserved?: string[]; random?: () => number; roster?: PoolCharacter[] } = {},
): VariantAgent[] {
  const crew: VariantAgent[] = [];
  for (let i = 0; i < n; i++) {
    const id = `hire-${i}`;
    const picks = assignCharacters({
      ...castBase,
      ...(options.roster ? { roster: options.roster } : {}),
      reserved: options.reserved ?? [DEFAULT_OWNER_AVATAR],
      agents: [...crew, { id, characterId: null }],
      ...(options.random ? { random: options.random } : {}),
    });
    crew.push({ id, characterId: picks.get(id) ?? null });
  }
  return crew;
}

describe('the default cast', () => {
  it("the curated order is the owner's five first (the anime man, the pug, Maya, Theo, the cat), then the new people and the dog", () => {
    expect(DEFAULT_CAST_ORDER).toEqual([
      'fumiriya',
      'pug',
      'maya',
      'theo',
      'cat',
      'priya',
      'gus',
      'dog',
      'mei',
      'jonah',
    ]);
    const kind = (id: string) => cast.find((c) => c.id === id)?.group;
    expect(DEFAULT_CAST_ORDER.slice(0, 5).map(kind)).toEqual([
      'anime',
      'animals',
      'people',
      'people',
      'animals',
    ]);
    // the new cast comes after the five, never in front of them
    expect(DEFAULT_CAST_ORDER.slice(5).sort()).toEqual(['dog', 'gus', 'jonah', 'mei', 'priya']);
  });

  it('the default pool is varied: ten characters, one anime man, six people, three animals; no anime girl', () => {
    const pool = drawPool(cast, [], []);
    expect(pool.sort()).toEqual(
      ['cat', 'dog', 'fumiriya', 'gus', 'jonah', 'maya', 'mei', 'pug', 'priya', 'theo'].sort(),
    );
    for (const id of ['shino', 'shibu', 'vivi', 'victoria', 'vita']) expect(pool).not.toContain(id);
    const count = (g: string) => pool.filter((id) => cast.find((c) => c.id === id)?.group === g);
    expect([count('anime').length, count('people').length, count('animals').length]).toEqual([
      1, 6, 3,
    ]);
  });

  it('with the default owner avatar (Theo) reserved, agents still have nine different characters to draw', () => {
    expect(DEFAULT_OWNER_AVATAR).toBe('theo');
    const picks = assignCharacters({
      ...castBase,
      reserved: [DEFAULT_OWNER_AVATAR],
      agents: agents(...Array(9).fill(null)),
      random: seeded(1),
    });
    const options = [...picks.values()];
    expect(new Set(options).size).toBe(9);
    expect(options).not.toContain('theo');
    expect(options.length).toBeGreaterThanOrEqual(7);
    // the anime man and Jonah are free for the agents: neither is the user's avatar
    expect(options).toContain('fumiriya');
    expect(options).toContain('jonah');
  });

  it('the first nine hires follow the curated order whatever the dice say (Theo, the owner, is skipped)', () => {
    for (let seed = 1; seed < 30; seed++) {
      const picks = assignCharacters({
        ...castBase,
        reserved: ['theo'],
        agents: agents(...Array(9).fill(null)),
        random: seeded(seed),
      });
      expect([...picks.values()]).toEqual([
        'fumiriya',
        'pug',
        'maya',
        'cat',
        'priya',
        'gus',
        'dog',
        'mei',
        'jonah',
      ]);
    }
  });

  it('a one-at-a-time welcome gets the anime man first, then the next hires get the next in the order', () => {
    const first = assignCharacters({ ...castBase, agents: agents(null) });
    expect(first.get('ag0')).toBe('fumiriya');
    const second = assignCharacters({ ...castBase, agents: agents('fumiriya', null) });
    expect(second.get('ag1')).toBe('pug');
    const fourth = assignCharacters({
      ...castBase,
      agents: agents('fumiriya', 'pug', 'maya', null),
    });
    expect(fourth.get('ag3')).toBe('theo');
  });

  it('skips a curated character somebody already has, and the owner avatar (reserved)', () => {
    const picks = assignCharacters({ ...castBase, agents: agents('fumiriya', null, null) });
    expect([...picks.values()]).toEqual(['pug', 'maya']);
    const reserved = assignCharacters({
      ...castBase,
      reserved: ['theo'],
      agents: agents('fumiriya', 'pug', 'maya', null),
    });
    expect([...reserved.values()]).toEqual(['cat']);
  });

  it('after the curated order, draws at random without repeats while anyone is free, then reuses the least used', () => {
    // nine agents have the nine options
    for (let seed = 1; seed < 40; seed++) {
      const tenth = assignCharacters({
        ...castBase,
        reserved: ['theo'],
        agents: agents(
          'fumiriya',
          'pug',
          'maya',
          'cat',
          'priya',
          'gus',
          'dog',
          'mei',
          'jonah',
          null,
        ),
        random: seeded(seed),
      });
      expect(tenth.size).toBe(1);
      expect(drawPool(cast, [], [])).toContain([...tenth.values()][0]);
    }
  });

  it('never puts two anime characters in a row by default, even when many are opted in', () => {
    const anime = cast.map((c) => (c.group === 'anime' ? { ...c, inRandomPool: true } : c));
    for (let seed = 1; seed < 60; seed++) {
      const crew = hireOneByOne(14, { random: seeded(seed), roster: anime });
      const row = crew.map((a) => a.characterId!);
      for (let i = 1; i < row.length; i++) {
        expect(
          isAnime(row[i - 1]!) && isAnime(row[i]!),
          `seed ${seed} position ${i}: ${row.join(',')}`,
        ).toBe(false);
      }
    }
  });

  it('an anime character next to an existing anime agent is passed over for another kind', () => {
    for (let seed = 1; seed < 30; seed++) {
      const anime = cast.map((c) => (c.group === 'anime' ? { ...c, inRandomPool: true } : c));
      const picks = assignCharacters({
        ...castBase,
        roster: anime,
        castOrder: [],
        agents: agents('shino', null),
        random: seeded(seed),
      });
      expect(anime.find((c) => c.id === picks.get('ag1'))?.group).not.toBe('anime');
    }
  });

  it('the owner favourites come before the curated order, in order, and are not reordered by it', () => {
    const picks = assignCharacters({
      ...castBase,
      favorites: ['cat', 'maya'],
      agents: agents(null, null, null),
    });
    expect([...picks.values()]).toEqual(['cat', 'maya', 'fumiriya']);
  });

  it('a customised order is followed, and ids not in the pool are ignored', () => {
    const picks = assignCharacters({
      ...castBase,
      castOrder: ['shino', 'cat', 'maya'], // shino is out of the default pool
      agents: agents(null, null),
    });
    expect([...picks.values()]).toEqual(['cat', 'maya']);
  });

  it('draws only from the pool: no anime girl is ever dealt by default, whatever the dice', () => {
    for (let seed = 1; seed < 80; seed++) {
      const crew = hireOneByOne(14, { random: seeded(seed) });
      for (const a of crew)
        expect(['shino', 'shibu', 'vivi', 'victoria', 'vita'], `seed ${seed}`).not.toContain(
          a.characterId,
        );
    }
  });
});

describe('no identical twins in a room', () => {
  const dressed = (crew: VariantAgent[], reserved: string[] = [DEFAULT_OWNER_AVATAR]) =>
    resolveVariants({ agents: crew, reserved, variantCounts: SHIPPED_LOOKS });

  it('12 hires, one at a time: no identical (character, variant) pair, no two anime in a row, nobody is the owner', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const crew = hireOneByOne(12, { random: seeded(seed) });
      const variants = dressed(crew);
      expect(findTwins(crew, variants), `seed ${seed}`).toEqual([]);
      const ids = crew.map((a) => a.characterId!);
      for (let i = 1; i < ids.length; i++)
        expect(isAnime(ids[i - 1]!) && isAnime(ids[i]!), `seed ${seed}: ${ids.join(',')}`).toBe(
          false,
        );
      // twelve hires, nine options: the first nine are all different, and none of them is the
      // user's avatar
      expect(new Set(ids.slice(0, 9)).size, `seed ${seed}`).toBe(9);
      expect(ids.slice(0, 9)).not.toContain(DEFAULT_OWNER_AVATAR);
      // the later hires repeat a character, and wear a variant of it
      for (const a of crew.slice(9)) {
        const firstOfThem = crew.find((b) => b.characterId === a.characterId)!;
        if (firstOfThem !== a) expect(variants.get(a.id), `seed ${seed}`).not.toBe(0);
      }
    }
  });

  it('the first nine hires all wear their own, canonical look', () => {
    const crew = hireOneByOne(9, { random: seeded(5) });
    for (const v of dressed(crew).values()) expect(v).toBe(0);
  });

  it('there are 27 distinct looks before an exact repeat: the nine options wear three looks each', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const crew = hireOneByOne(27, { random: seeded(seed), reserved: [] });
      expect(findTwins(crew, dressed(crew, [])), `seed ${seed}`).toEqual([]);
    }
    // with the user's Theo reserved there are 10 characters, one look taken: 29 agents before a
    // twin
    const crew = hireOneByOne(29, { random: seeded(9) });
    expect(findTwins(crew, dressed(crew)), 'with the avatar').toEqual([]);
    // and then the first exact repeat is the least used look, not a surprise
    const more = hireOneByOne(31, { random: seeded(9) });
    expect(findTwins(more, dressed(more)).length).toBeGreaterThan(0);
  });

  it('the owner avatar is never dealt to an agent while another character is unused, and then it wears a variant', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const crew = hireOneByOne(12, { random: seeded(seed) });
      const variants = dressed(crew);
      for (const a of crew)
        if (a.characterId === DEFAULT_OWNER_AVATAR)
          expect(variants.get(a.id), `seed ${seed}`).not.toBe(0);
    }
  });

  it('another room starts again: the same cast in two rooms wears canonical looks in both', () => {
    const roomOne = hireOneByOne(9, { random: seeded(2) }).map((a) => ({ ...a, room: 'one' }));
    const roomTwo = roomOne.map((a) => ({ ...a, id: `${a.id}-b`, room: 'two' }));
    const both = [...roomOne, ...roomTwo];
    const variants = dressed(both);
    expect(findTwins(both, variants)).toEqual([]);
    for (const v of variants.values()) expect(v).toBe(0);
  });
});

const charDir = resolve(import.meta.dirname, '../../../../assets/characters');

interface Shipped {
  id: string;
  def: CharacterDef;
}

const shipped: Shipped[] = existsSync(charDir)
  ? readdirSync(charDir)
      .filter((id) => existsSync(join(charDir, id, `${id}.char.json`)))
      .map((id) => {
        const raw = JSON.parse(readFileSync(join(charDir, id, `${id}.char.json`), 'utf8'));
        const result = validateCharacterDef(raw, id);
        if (!result.ok) throw new Error(`${id}: ${result.errors.join('; ')}`);
        return { id, def: result.def };
      })
  : [];

function materialNamesOf(path: string): string[] {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(20);
    readSync(fd, head, 0, 20, 0);
    const jsonLength = head.readUInt32LE(12);
    const json = Buffer.alloc(jsonLength);
    readSync(fd, json, 0, jsonLength, 20);
    const doc = JSON.parse(json.toString('utf8')) as { materials?: { name?: string }[] };
    return (doc.materials ?? []).map((m) => m.name ?? '');
  } finally {
    closeSync(fd);
  }
}

describe('the shipped cast (assets/characters)', () => {
  const poolOf = (): PoolCharacter[] =>
    shipped.map(({ def }) => ({
      id: def.id,
      source: 'bundled',
      inRandomPool: def.inRandomPool,
      group: def.group,
    }));

  it('is the roster the fixtures describe: the same ids, the same groups, the same pool membership', () => {
    expect(shipped.map((s) => s.id).sort()).toEqual(cast.map((c) => c.id).sort());
    for (const c of cast) {
      const real = poolOf().find((p) => p.id === c.id)!;
      expect(real.group, c.id).toBe(c.group);
      expect(real.inRandomPool !== false, c.id).toBe(c.inRandomPool !== false);
    }
  });

  it('the people are named and present as intended; the dog is a quadruped on a chair', () => {
    const by = (id: string) => shipped.find((s) => s.id === id)!.def;
    expect(by('jonah')).toMatchObject({
      name: 'Jonah',
      presentation: 'masculine',
      group: 'people',
    });
    expect(by('priya')).toMatchObject({ name: 'Priya', presentation: 'feminine', group: 'people' });
    expect(by('gus')).toMatchObject({ name: 'Gus', presentation: 'masculine', group: 'people' });
    expect(by('mei')).toMatchObject({ name: 'Mei', presentation: 'feminine', group: 'people' });
    expect(by('dog')).toMatchObject({
      name: 'Pretzel',
      rig: 'quadruped',
      group: 'animals',
      animalSeat: 'chair',
    });
  });

  it('the default pool has at least seven options for agents with the default avatar reserved, and only masculine anime', () => {
    const pool = drawPool(poolOf(), [], []);
    expect(pool.filter((id) => id !== DEFAULT_OWNER_AVATAR).length).toBeGreaterThanOrEqual(7);
    expect(pool).toContain(DEFAULT_OWNER_AVATAR);
    for (const id of pool) {
      const def = shipped.find((s) => s.id === id)!.def;
      if (def.group === 'anime') expect(def.presentation, id).toBe('masculine');
    }
  });

  it('every character in the default pool has two colour variants whose tints match real materials in its model', () => {
    for (const { id, def } of shipped.filter((s) => s.def.inRandomPool)) {
      expect(variantCount(def), id).toBeGreaterThanOrEqual(3);
      const model = join(charDir, id, def.model);
      const names = materialNamesOf(model);
      const signatures = new Set<string>();
      for (const variant of def.variants) {
        const hits = names.filter((n) => tintFor(n, variant.tints));
        expect(
          hits.length,
          `${id}/${variant.id} matches no material of ${def.model}`,
        ).toBeGreaterThan(0);
        signatures.add(JSON.stringify(variant.tints));
      }
      expect(signatures.size, `${id} has two variants with the same tints`).toBe(
        def.variants.length,
      );
    }
  });

  it('the draw over the real files: 12 hires have no identical twins and no two anime in a row', () => {
    const roster = poolOf();
    const looks = new Map(shipped.map(({ def }) => [def.id, variantCount(def)] as const));
    for (let seed = 1; seed <= 25; seed++) {
      const random = seeded(seed);
      const crew: VariantAgent[] = [];
      for (let i = 0; i < 12; i++) {
        const id = `hire-${i}`;
        const picks = assignCharacters({
          roster,
          excluded: [],
          favorites: [],
          accepted: [],
          reserved: [DEFAULT_OWNER_AVATAR],
          agents: [...crew, { id, characterId: null }],
          random,
        });
        crew.push({ id, characterId: picks.get(id) ?? null });
      }
      const variants = resolveVariants({
        agents: crew,
        reserved: [DEFAULT_OWNER_AVATAR],
        variantCounts: looks,
      });
      expect(findTwins(crew, variants), `seed ${seed}`).toEqual([]);
      const group = (id: string) => shipped.find((s) => s.id === id)!.def.group;
      for (let i = 1; i < crew.length; i++)
        expect(
          group(crew[i - 1]!.characterId!) === 'anime' && group(crew[i]!.characterId!) === 'anime',
        ).toBe(false);
    }
  });
});
