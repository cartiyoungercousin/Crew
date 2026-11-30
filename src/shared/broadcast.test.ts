import { describe, expect, it } from 'vitest';
import { broadcastConfirmation, planBroadcast } from './broadcast';

const agents = [
  { id: 'a', busy: false },
  { id: 'b', busy: true },
  { id: 'c', busy: false },
  { id: 'd', busy: false },
];

describe('planBroadcast', () => {
  it('splits the selection into idle agents (they get a turn) and busy ones (they get nothing)', () => {
    expect(planBroadcast(['a', 'b', 'c'], agents)).toEqual({
      ok: true,
      idle: ['a', 'c'],
      busy: ['b'],
    });
  });

  it('keeps the selection order and ignores duplicates', () => {
    expect(planBroadcast(['d', 'a', 'd', 'a'], agents)).toEqual({
      ok: true,
      idle: ['d', 'a'],
      busy: [],
    });
  });

  it('rejects an empty selection, an unknown agent and non-string ids', () => {
    expect(planBroadcast([], agents)).toMatchObject({ ok: false });
    expect(planBroadcast(['a', 'nope'], agents)).toMatchObject({ ok: false });
    expect(planBroadcast(['a', 5], agents)).toMatchObject({ ok: false });
    expect(planBroadcast(['a', ''], agents)).toMatchObject({ ok: false });
    expect(planBroadcast('a' as unknown as string[], agents)).toMatchObject({ ok: false });
  });

  it('rejects a selection of only busy agents (nothing would start)', () => {
    expect(planBroadcast(['b'], agents)).toMatchObject({ ok: false });
  });

  it('rejects an absurdly long list', () => {
    expect(
      planBroadcast(
        Array.from({ length: 200 }, (_, i) => `x${i}`),
        agents,
      ),
    ).toMatchObject({
      ok: false,
    });
  });
});

describe('broadcastConfirmation', () => {
  it('says how many turns it will start', () => {
    expect(broadcastConfirmation(3)).toBe('This will start 3 turns (one per agent).');
    expect(broadcastConfirmation(1)).toBe('This will start 1 turn (one per agent).');
  });
});
