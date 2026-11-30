import { describe, expect, it } from 'vitest';
import { findTwins, hashId, resolveVariants, type VariantAgent } from './castVariants';

const counts = (entries: Record<string, number>) => new Map(Object.entries(entries));
const row = (...chars: (string | null)[]): VariantAgent[] =>
  chars.map((characterId, i) => ({ id: `agent-${i}`, characterId }));

describe('hashId', () => {
  it('is stable and spreads ids', () => {
    expect(hashId('agent-1')).toBe(hashId('agent-1'));
    const values = new Set(Array.from({ length: 50 }, (_, i) => hashId(`agent-${i}`) % 7));
    expect(values.size).toBeGreaterThan(3);
  });
});

describe('resolveVariants', () => {
  it('gives the first agent of a character its own look, the next ones variants nobody wears', () => {
    const agents = row('theo', 'theo', 'theo');
    const out = resolveVariants({ agents, variantCounts: counts({ theo: 3 }) });
    expect(out.get('agent-0')).toBe(0);
    expect([out.get('agent-1'), out.get('agent-2')].sort()).toEqual([1, 2]);
    expect(findTwins(agents, out)).toEqual([]);
  });

  it('leaves a character that appears once in its own look, and agents with no character out', () => {
    const out = resolveVariants({
      agents: row('theo', 'maya', null, 'pug'),
      variantCounts: counts({ theo: 3, maya: 3, pug: 3 }),
    });
    expect([...out]).toEqual([
      ['agent-0', 0],
      ['agent-1', 0],
      ['agent-3', 0],
    ]);
  });

  it('is deterministic, and adding agents never changes an earlier one', () => {
    const variantCounts = counts({ theo: 3, pug: 3 });
    const base = row('theo', 'pug', 'theo', 'pug');
    const before = resolveVariants({ agents: base, variantCounts });
    expect(resolveVariants({ agents: base, variantCounts })).toEqual(before);
    const grown = [
      ...base,
      { id: 'late-1', characterId: 'theo' },
      { id: 'late-2', characterId: 'maya' },
    ];
    const after = resolveVariants({
      agents: grown,
      variantCounts: counts({ theo: 3, pug: 3, maya: 3 }),
    });
    for (const [id, v] of before) expect(after.get(id), id).toBe(v);
  });

  it('an unrelated agent never moves anyone (another character in between changes nothing)', () => {
    const variantCounts = counts({ theo: 3, maya: 3 });
    const a = resolveVariants({
      agents: [
        { id: 't1', characterId: 'theo' },
        { id: 't2', characterId: 'theo' },
      ],
      variantCounts,
    });
    const b = resolveVariants({
      agents: [
        { id: 't1', characterId: 'theo' },
        { id: 'm1', characterId: 'maya' },
        { id: 't2', characterId: 'theo' },
      ],
      variantCounts,
    });
    expect(b.get('t1')).toBe(a.get('t1'));
    expect(b.get('t2')).toBe(a.get('t2'));
  });

  it('the owner avatar takes the canonical look, so an agent with that character wears a variant', () => {
    const agents = row('jonah', 'jonah');
    const out = resolveVariants({
      agents,
      reserved: ['jonah'],
      variantCounts: counts({ jonah: 3 }),
    });
    expect(out.get('agent-0')).not.toBe(0);
    expect(out.get('agent-1')).not.toBe(0);
    expect(out.get('agent-0')).not.toBe(out.get('agent-1'));
  });

  it('looks are unique per room: the same character in another room is canonical again', () => {
    const agents: VariantAgent[] = [
      { id: 'a', characterId: 'theo', room: 'r1' },
      { id: 'b', characterId: 'theo', room: 'r2' },
      { id: 'c', characterId: 'theo', room: 'r1' },
    ];
    const out = resolveVariants({ agents, variantCounts: counts({ theo: 3 }) });
    expect(out.get('a')).toBe(0);
    expect(out.get('b')).toBe(0);
    expect(out.get('c')).not.toBe(0);
    expect(findTwins(agents, out)).toEqual([]);
  });

  it('a character with no variants cannot avoid a twin; one with two looks wraps to the least used', () => {
    const solo = resolveVariants({ agents: row('x', 'x'), variantCounts: counts({ x: 1 }) });
    expect([...solo.values()]).toEqual([0, 0]);
    const unlisted = resolveVariants({ agents: row('y', 'y'), variantCounts: new Map() });
    expect([...unlisted.values()]).toEqual([0, 0]);
    const duo = resolveVariants({
      agents: row('z', 'z', 'z', 'z', 'z'),
      variantCounts: counts({ z: 2 }),
    });
    const tally = [0, 0];
    for (const v of duo.values()) tally[v]!++;
    expect(tally.sort()).toEqual([2, 3]); // 5 agents over 2 looks: as even as it gets
  });

  it('uses every look once before any look is used twice', () => {
    const agents = Array.from({ length: 6 }, (_, i) => ({ id: `n${i * 7 + 3}`, characterId: 'k' }));
    const out = resolveVariants({ agents, variantCounts: counts({ k: 6 }) });
    expect(new Set(out.values()).size).toBe(6);
    expect(findTwins(agents, out)).toEqual([]);
    const seven = [...agents, { id: 'n99', characterId: 'k' }];
    const out7 = resolveVariants({ agents: seven, variantCounts: counts({ k: 6 }) });
    expect(findTwins(seven, out7)).toHaveLength(1);
  });
});

describe('findTwins', () => {
  it('names the agents that share a character, a variant and a room', () => {
    const agents: VariantAgent[] = [
      { id: 'a', characterId: 'theo', room: 'r' },
      { id: 'b', characterId: 'theo', room: 'r' },
      { id: 'c', characterId: 'theo', room: 's' },
    ];
    expect(
      findTwins(
        agents,
        new Map([
          ['a', 0],
          ['b', 0],
          ['c', 0],
        ]),
      ),
    ).toEqual([['a', 'b']]);
    expect(
      findTwins(
        agents,
        new Map([
          ['a', 0],
          ['b', 1],
          ['c', 0],
        ]),
      ),
    ).toEqual([]);
  });
});
