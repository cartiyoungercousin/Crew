import { describe, expect, it } from 'vitest';
import {
  isNight,
  nextIdle,
  ownerKeepsOfficeAwake,
  type IdleContext,
  type IdleKind,
} from './ownerIdle';

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(hour: number, anyBusy: boolean, picks = 400, seed = 7): Map<IdleKind, number> {
  const random = seeded(seed);
  const counts = new Map<IdleKind, number>();
  let previous: IdleKind | null = null;
  for (let i = 0; i < picks; i++) {
    const ctx: IdleContext = { hour, anyBusy, previous, random };
    const choice = nextIdle(ctx);
    counts.set(choice.kind, (counts.get(choice.kind) ?? 0) + 1);
    previous = choice.kind;
  }
  return counts;
}

describe('the avatar idle scheduler', () => {
  it('night is 22:00 to 05:59', () => {
    expect([22, 23, 0, 3, 5].every(isNight)).toBe(true);
    expect([6, 12, 21].some(isNight)).toBe(false);
  });

  it('by day it mostly reads, and flips, sips, stretches; it never dozes', () => {
    const counts = run(14, false);
    expect(counts.get('doze') ?? 0).toBe(0);
    const read = counts.get('read') ?? 0;
    expect(read).toBeGreaterThan(400 * 0.3);
    for (const kind of ['flip', 'sip', 'stretch'] as const)
      expect(counts.get(kind) ?? 0).toBeGreaterThan(0);
  });

  it('only glances at the agents when one of them is busy', () => {
    expect(run(14, false).get('glance') ?? 0).toBe(0);
    expect(run(14, true).get('glance') ?? 0).toBeGreaterThan(0);
  });

  it('at night it dozes most of the time', () => {
    const counts = run(23, true);
    expect(counts.get('doze') ?? 0).toBeGreaterThan(400 * 0.5);
  });

  it('never repeats a one-off twice in a row', () => {
    const random = seeded(3);
    let previous: IdleKind | null = null;
    for (let i = 0; i < 500; i++) {
      const { kind } = nextIdle({ hour: 13, anyBusy: true, previous, random });
      if (previous && previous !== 'read' && previous !== 'doze') expect(kind).not.toBe(previous);
      previous = kind;
    }
  });

  it('is deterministic for a seed, and every choice has a positive length', () => {
    const a = nextIdle({ hour: 10, anyBusy: true, previous: null, random: seeded(99) });
    const b = nextIdle({ hour: 10, anyBusy: true, previous: null, random: seeded(99) });
    expect(a).toEqual(b);
    expect(a.seconds).toBeGreaterThan(0);
  });
});

describe('ownerKeepsOfficeAwake', () => {
  const calm = { busy: false, lounging: true, bubbleShown: false, bubbleKind: '', carryAmount: 0 };

  it('lets the office go calm while the avatar reads or dozes with its Zzz bubble up', () => {
    expect(ownerKeepsOfficeAwake(calm)).toBe(false);
    expect(ownerKeepsOfficeAwake({ ...calm, bubbleShown: true, bubbleKind: 'doze' })).toBe(false);
  });

  it('keeps it awake for a walk, a carried folder or a spoken bubble', () => {
    expect(ownerKeepsOfficeAwake({ ...calm, busy: true })).toBe(true);
    expect(ownerKeepsOfficeAwake({ ...calm, lounging: false })).toBe(true);
    expect(ownerKeepsOfficeAwake({ ...calm, carryAmount: 0.5 })).toBe(true);
    expect(ownerKeepsOfficeAwake({ ...calm, bubbleShown: true, bubbleKind: '' })).toBe(true);
  });
});
