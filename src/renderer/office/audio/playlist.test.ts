import { describe, expect, it } from 'vitest';
import { ShuffleQueue, VariationPicker, pickVariation, shuffled, type Rng } from './playlist';

function seeded(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('pickVariation (no immediate repeat)', () => {
  it('never returns the previous index, for any random value', () => {
    for (const count of [2, 3, 4]) {
      for (let last = 0; last < count; last++) {
        for (let step = 0; step <= 100; step++) {
          const pick = pickVariation(count, last, () => Math.min(0.999999, step / 100));
          expect(pick).not.toBe(last);
          expect(pick).toBeGreaterThanOrEqual(0);
          expect(pick).toBeLessThan(count);
        }
      }
    }
  });

  it('can reach every other index', () => {
    const rng = seeded(7);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(pickVariation(4, 2, rng));
    expect([...seen].sort()).toEqual([0, 1, 3]);
  });

  it('handles one variation and a first pick', () => {
    expect(pickVariation(1, 0, Math.random)).toBe(0);
    expect(pickVariation(3, -1, () => 0.99)).toBe(1);
  });
});

describe('VariationPicker', () => {
  it('keeps a separate memory per event and never repeats within one', () => {
    const picker = new VariationPicker(seeded(1));
    let last = -1;
    for (let i = 0; i < 300; i++) {
      const next = picker.next('doneChime', 3);
      expect(next).not.toBe(last);
      last = next;
    }
    // Another event is not affected by doneChime's history
    expect(picker.next('hover', 3)).toBeGreaterThanOrEqual(0);
  });
});

describe('ShuffleQueue (music playlists)', () => {
  it('plays every track once per round and never the same one twice in a row, even across rounds', () => {
    const queue = new ShuffleQueue(['a', 'b', 'c'], seeded(3));
    const played: string[] = [];
    for (let i = 0; i < 60; i++) played.push(queue.next()!);
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    // rounds can straddle (a boundary pick is re-drawn), so check coverage over every 6 picks
    for (let i = 0; i + 6 <= played.length; i += 6) {
      expect(new Set(played.slice(i, i + 6)).size).toBe(3);
    }
  });

  it('avoids the track that was just playing in another playlist', () => {
    const queue = new ShuffleQueue(['a', 'b'], seeded(5));
    for (let i = 0; i < 20; i++) expect(queue.next('a')).toBe('b');
  });

  it('repeats the only track when there is just one', () => {
    const queue = new ShuffleQueue(['solo'], seeded(1));
    expect(queue.next()).toBe('solo');
    expect(queue.next()).toBe('solo');
  });

  it('copes with an empty list and with items that change', () => {
    expect(new ShuffleQueue<string>([], seeded(1)).next()).toBeUndefined();
    const queue = new ShuffleQueue(['a', 'b', 'c'], seeded(2));
    queue.next();
    queue.setItems(['b', 'c']);
    for (let i = 0; i < 10; i++) expect(['b', 'c']).toContain(queue.next());
  });

  it('shuffled() keeps all items', () => {
    expect([...shuffled([1, 2, 3, 4, 5], seeded(9))].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
