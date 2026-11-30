import { describe, expect, it } from 'vitest';
import { newlyMerged } from './celebrations';

const review = (id: string, merged = false) => ({ id, mergedSha: merged ? `sha-${id}` : null });

describe('which merged reviews are news', () => {
  it('does not celebrate the history that arrives with the first snapshot', () => {
    const seen = new Set<string>();
    const first = newlyMerged(seen, [review('a', true), review('b'), review('c', true)], false);
    expect(first).toEqual({ count: 0, primed: true });
    expect([...seen].sort()).toEqual(['a', 'c']);
    // the same list again is still nothing
    expect(newlyMerged(seen, [review('a', true), review('b'), review('c', true)], true).count).toBe(
      0,
    );
  });

  it('celebrates a review that gets merged after that, once', () => {
    const seen = new Set<string>();
    let primed = newlyMerged(seen, [review('a', true), review('b')], false).primed;
    const next = newlyMerged(seen, [review('a', true), review('b', true)], primed);
    expect(next.count).toBe(1);
    primed = next.primed;
    expect(newlyMerged(seen, [review('a', true), review('b', true)], primed).count).toBe(0);
  });

  it('counts several merges that arrive together', () => {
    const seen = new Set<string>();
    newlyMerged(seen, [review('a'), review('b'), review('c')], false);
    expect(newlyMerged(seen, [review('a', true), review('b', true), review('c')], true).count).toBe(
      2,
    );
  });

  it('waits for a real snapshot before it is primed (an empty list may only mean it has not arrived)', () => {
    const seen = new Set<string>();
    const empty = newlyMerged(seen, [], false);
    expect(empty).toEqual({ count: 0, primed: false });
    // the history arrives: still no show for it
    expect(newlyMerged(seen, [review('old', true)], empty.primed).count).toBe(0);
  });

  it('ignores reviews that are only accepted or pending', () => {
    const seen = new Set<string>();
    newlyMerged(seen, [review('a')], false);
    expect(newlyMerged(seen, [review('a'), review('b')], true).count).toBe(0);
  });
});
