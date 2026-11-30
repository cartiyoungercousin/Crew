import { describe, expect, it } from 'vitest';
import { localToday, mergeLedger } from './beansStore';
import { row, turn } from './kit.testutil';

describe('mergeLedger', () => {
  it('keeps newest first and never lists a row twice (a broadcast and a page read can both bring it)', () => {
    const a = turn({ ts: 3000 });
    const b = turn({ ts: 2000 });
    const c = turn({ ts: 1000 });
    expect(mergeLedger([a, c], [b, a]).map((e) => e.id)).toEqual([a.id, b.id, c.id]);
  });

  it('adds a new broadcast row on top and an older page at the bottom', () => {
    const old = [turn({ ts: 100 }), turn({ ts: 90 })];
    const fresh = row('purchase', [{ label: 'Lamp', amount: -40 }], { ts: 500 });
    const older = turn({ ts: 50 });
    const merged = mergeLedger(mergeLedger(old, [fresh]), [older]);
    expect(merged.map((e) => e.ts)).toEqual([500, 100, 90, 50]);
  });

  it('returns a copy when nothing is added, so a state change is never hidden by a shared array', () => {
    const have = [turn()];
    const same = mergeLedger(have, []);
    expect(same).toEqual(have);
    expect(same).not.toBe(have);
  });
});

describe('localToday', () => {
  it('is a YYYY-MM-DD day for the machine’s zone', () => {
    expect(localToday(new Date(2026, 10, 18, 23, 59).getTime())).toBe('2026-11-18');
    expect(localToday(new Date(2026, 10, 19, 0, 1).getTime())).toBe('2026-11-19');
  });
});
