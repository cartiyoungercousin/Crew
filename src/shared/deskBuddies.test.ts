import { describe, expect, it } from 'vitest';
import { MAX_DESK_BUDDIES, pickDeskBuddies, splitSeats, type AdapterKind } from './agent';

const agent = (id: string, adapter: AdapterKind = 'mock', needs = false) => ({
  config: { id, adapter },
  needs,
});
const needs = (a: { needs: boolean }) => a.needs;
const ids = (list: readonly { config: { id: string } }[]) => list.map((a) => a.config.id);

describe('splitSeats (one room)', () => {
  it('seats twelve, the owner’s own agents before terminal sessions', () => {
    const list = [
      agent('t1', 'external'),
      ...Array.from({ length: 12 }, (_, i) => agent(`a${i}`)),
      agent('t2', 'external'),
    ];
    const { seated, overflow } = splitSeats(list);
    expect(ids(seated)).toEqual(Array.from({ length: 12 }, (_, i) => `a${i}`));
    expect(ids(overflow)).toEqual(['t1', 't2']);
  });
});

describe('pickDeskBuddies (desk mode, every room on one screen)', () => {
  it('shows everyone when there are at most ten', () => {
    const list = Array.from({ length: MAX_DESK_BUDDIES }, (_, i) => agent(`a${i}`));
    const { shown, hidden } = pickDeskBuddies(list, needs);
    expect(shown).toHaveLength(MAX_DESK_BUDDIES);
    expect(hidden).toEqual([]);
  });

  it('caps at ten with the agents that need you first, and keeps the shown ones in their order', () => {
    const list = Array.from({ length: 24 }, (_, i) => agent(`a${i}`, 'mock', i === 20 || i === 23));
    const { shown, hidden } = pickDeskBuddies(list, needs);
    expect(shown).toHaveLength(10);
    expect(hidden).toHaveLength(14);
    expect(ids(shown)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a20', 'a23']);
    expect(ids(hidden)[0]).toBe('a8');
  });

  it('puts terminal sessions after the owner’s own agents unless they need you', () => {
    const list = [
      ...Array.from({ length: 5 }, (_, i) => agent(`t${i}`, 'external')),
      agent('t-waiting', 'external', true),
      ...Array.from({ length: 8 }, (_, i) => agent(`a${i}`)),
    ];
    const { shown } = pickDeskBuddies(list, needs);
    expect(ids(shown)).toContain('t-waiting');
    expect(ids(shown).filter((id) => id.startsWith('a'))).toHaveLength(8);
    expect(ids(shown).filter((id) => /^t\d/.test(id))).toHaveLength(1);
  });

  it('a different cap works too', () => {
    const list = Array.from({ length: 5 }, (_, i) => agent(`a${i}`));
    expect(pickDeskBuddies(list, needs, 3).hidden).toHaveLength(2);
  });
});
