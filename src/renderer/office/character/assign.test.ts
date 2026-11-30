import { describe, expect, it } from 'vitest';
import {
  assignCharacters,
  drawPool,
  rerollCharacter,
  togglePool,
  type PoolCharacter,
} from './assign';

const roster: PoolCharacter[] = [
  { id: 'a', source: 'bundled' },
  { id: 'b', source: 'bundled' },
  { id: 'c', source: 'bundled' },
  { id: 'd', source: 'bundled', inRandomPool: false },
  { id: 'mine', source: 'user' },
];
const agents = (...chars: (string | null)[]) =>
  chars.map((characterId, i) => ({ id: `ag${i}`, characterId }));
const base = { roster, excluded: [], favorites: [], accepted: [] };

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('drawPool', () => {
  it('leaves out excluded, default-out and unaccepted drop-ins', () => {
    expect(drawPool(roster, [], [])).toEqual(['a', 'b', 'c']);
    expect(drawPool(roster, ['b'], [])).toEqual(['a', 'c']);
    expect(drawPool(roster, [], ['mine'])).toEqual(['a', 'b', 'c', 'mine']);
  });
  it('lets the owner opt a default-out character in, and still exclude it', () => {
    expect(drawPool(roster, [], [], ['d'])).toEqual(['a', 'b', 'c', 'd']);
    expect(drawPool(roster, ['d'], [], ['d'])).toEqual(['a', 'b', 'c']);
  });
});

describe('assignCharacters', () => {
  it('gives new agents distinct characters while the roster lasts', () => {
    for (let seed = 1; seed < 50; seed++) {
      const picks = assignCharacters({
        ...base,
        agents: agents(null, null, null),
        random: seeded(seed),
      });
      expect(new Set(picks.values()).size).toBe(3);
      expect([...picks.values()].sort()).toEqual(['a', 'b', 'c']);
    }
  });

  it('keeps what agents already have and avoids it for the others', () => {
    const picks = assignCharacters({ ...base, agents: agents('b', null, null), random: seeded(2) });
    expect(picks.has('ag0')).toBe(false);
    expect([...picks.values()].sort()).toEqual(['a', 'c']);
  });

  it('draws favourites first, in order', () => {
    const picks = assignCharacters({
      ...base,
      favorites: ['c', 'a'],
      agents: agents(null, null, null),
      random: seeded(3),
    });
    expect(picks.get('ag0')).toBe('c');
    expect(picks.get('ag1')).toBe('a');
    expect(picks.get('ag2')).toBe('b');
  });

  it('ignores favourites that are out of the pool', () => {
    const picks = assignCharacters({
      ...base,
      favorites: ['d'],
      agents: agents(null),
      random: seeded(4),
    });
    expect(picks.get('ag0')).not.toBe('d');
  });

  it('reuses the least-used characters once the roster runs out', () => {
    const picks = assignCharacters({
      ...base,
      agents: agents('a', 'a', 'b', null, null, null),
      random: seeded(5),
    });
    // c is unused; after that b and c are each used once and a twice: the reuse never lands on a
    const values = [...picks.values()];
    expect(values).toHaveLength(3);
    expect(values[0]).toBe('c');
    expect(values.slice(1)).not.toContain('a');
  });

  it('reuses even the only character when it is all there is', () => {
    const picks = assignCharacters({
      ...base,
      roster: [{ id: 'solo', source: 'bundled' }],
      agents: agents(null, null),
    });
    expect([...picks.values()]).toEqual(['solo', 'solo']);
  });

  it('never draws excluded characters, and does nothing with an empty pool', () => {
    for (let seed = 1; seed < 30; seed++) {
      const picks = assignCharacters({
        ...base,
        excluded: ['a', 'b'],
        agents: agents(null),
        random: seeded(seed),
      });
      expect(picks.get('ag0')).toBe('c');
    }
    expect(
      assignCharacters({ ...base, excluded: ['a', 'b', 'c'], agents: agents(null) }).size,
    ).toBe(0);
  });

  it('keeps an agent whose character was excluded later, and redraws one whose character vanished', () => {
    const kept = assignCharacters({ ...base, excluded: ['a'], agents: agents('a') });
    expect(kept.size).toBe(0);
    const redrawn = assignCharacters({ ...base, agents: agents('ghost'), random: seeded(6) });
    expect(redrawn.has('ag0')).toBe(true);
  });

  it('only draws an owner drop-in once its licence was accepted', () => {
    for (let seed = 1; seed < 30; seed++) {
      const picks = assignCharacters({
        ...base,
        agents: agents(null, null, null, null),
        random: seeded(seed),
      });
      expect([...picks.values()]).not.toContain('mine');
    }
    const picks = assignCharacters({
      ...base,
      accepted: ['mine'],
      agents: agents(null, null, null, null),
      random: seeded(1),
    });
    expect([...picks.values()].sort()).toEqual(['a', 'b', 'c', 'mine']);
  });

  it('draws everybody again on reshuffle', () => {
    const picks = assignCharacters({
      ...base,
      reshuffle: true,
      agents: agents('a', 'b'),
      random: seeded(7),
    });
    expect(picks.size).toBe(2);
  });
});

describe('rerollCharacter', () => {
  it('picks a different, unused character when there is one', () => {
    for (let seed = 1; seed < 40; seed++) {
      expect(rerollCharacter('a', ['b'], roster, [], [], [], seeded(seed))).toBe('c');
    }
  });
  it('falls back to a used one, never the current one if another exists', () => {
    expect(['b', 'c']).toContain(rerollCharacter('a', ['b', 'c'], roster, [], [], [], seeded(1)));
  });
  it('returns null with an empty pool', () => {
    expect(rerollCharacter('a', [], roster, ['a', 'b', 'c'], [], [])).toBeNull();
  });
});

describe('togglePool', () => {
  const normal: PoolCharacter = { id: 'a', source: 'bundled' };
  const out: PoolCharacter = { id: 'd', source: 'bundled', inRandomPool: false };
  it('switches a default-in character off through excluded, and back on', () => {
    expect(togglePool(normal, true, [], [])).toEqual({ excluded: ['a'], included: [] });
    expect(togglePool(normal, false, ['a', 'x'], [])).toEqual({ excluded: ['x'], included: [] });
  });
  it('switches a default-out character on through included, and back off', () => {
    expect(togglePool(out, false, [], [])).toEqual({ excluded: [], included: ['d'] });
    expect(togglePool(out, true, [], ['d', 'y'])).toEqual({ excluded: [], included: ['y'] });
  });
});
