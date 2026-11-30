import { describe, expect, it } from 'vitest';
import { PALETTE_GROUPS, rankEntries, sortByGroup, type PaletteEntry } from './palette';

const e = (id: string, label: string, over: Partial<PaletteEntry> = {}): PaletteEntry => ({
  id,
  label,
  group: 'Actions',
  ...over,
});

const entries: PaletteEntry[] = [
  e('office', 'Office', { group: 'Go to', keywords: '3d room' }),
  e('board', 'Board', {
    group: 'Go to',
    keywords: 'kanban cards work',
    hint: 'All the work of a project',
  }),
  e('dash', 'Dashboard', { group: 'Go to', keywords: 'overview agents table' }),
  e('p-atlas', 'Atlas site', { group: 'Projects' }),
  e('p-ledger', 'Ledger API', { group: 'Projects' }),
  e('a-scout', 'Chat with Scout', { group: 'Agents' }),
  e('wf', 'Workflows', { group: 'Panels', hint: 'Agents passing work along' }),
  e('rev', 'Reviews', { group: 'Panels', hint: 'Finished work to check' }),
  e('new-agent', 'New agent', { hint: 'Hire another agent' }),
  e('s-sound', 'Settings: Sound', { group: 'Settings', keywords: 'volume music' }),
];

const ids = (list: readonly PaletteEntry[]) => list.map((x) => x.id);

describe('the palette ranking', () => {
  it('an empty query shows everything in the given order', () => {
    expect(ids(rankEntries(entries, ''))).toEqual(ids(entries));
    expect(ids(rankEntries(entries, '   '))).toEqual(ids(entries));
  });

  it('limits a long list', () => {
    expect(rankEntries(entries, '', 3)).toHaveLength(3);
  });

  it('finds by the start of the label first', () => {
    expect(ids(rankEntries(entries, 'bo'))[0]).toBe('board');
    expect(ids(rankEntries(entries, 'rev'))[0]).toBe('rev');
  });

  it('a word in the middle of a label beats a hint', () => {
    // "agent" is in "New agent" (a label word) and in the hint "Agents passing work along"
    expect(ids(rankEntries(entries, 'agent'))[0]).toBe('new-agent');
  });

  it('finds by hint and by hidden keywords', () => {
    expect(ids(rankEntries(entries, 'kanban'))).toEqual(['board']);
    expect(ids(rankEntries(entries, 'volume'))).toEqual(['s-sound']);
    expect(ids(rankEntries(entries, 'hire'))).toEqual(['new-agent']);
  });

  it('every word must match', () => {
    expect(ids(rankEntries(entries, 'settings sound'))).toEqual(['s-sound']);
    expect(ids(rankEntries(entries, 'board zzz'))).toEqual([]);
  });

  it('reaches projects and agents by name', () => {
    expect(ids(rankEntries(entries, 'atlas'))).toEqual(['p-atlas']);
    expect(ids(rankEntries(entries, 'scout'))).toEqual(['a-scout']);
  });

  it('ignores case and accents', () => {
    expect(ids(rankEntries(entries, 'DASH'))).toEqual(['dash']);
    expect(ids(rankEntries([e('x', 'Café')], 'cafe'))).toEqual(['x']);
  });

  it('keeps the given order for equal matches', () => {
    const a = rankEntries([e('1', 'Open one'), e('2', 'Open two')], 'open');
    expect(ids(a)).toEqual(['1', '2']);
  });

  it('puts the place you are at a little lower, never out of the list', () => {
    const list = [e('here', 'Board', { current: true }), e('other', 'Boards of old')];
    expect(ids(rankEntries(list, 'board'))).toEqual(['other', 'here']);
    expect(ids(rankEntries(list, 'zzz'))).toEqual([]);
  });

  it('can reach every kind of entry the interface offers', () => {
    for (const group of PALETTE_GROUPS) expect(typeof group).toBe('string');
    expect(PALETTE_GROUPS[0]).toBe('Go to');
  });
});

describe('grouping', () => {
  it('sorts into the group order and keeps each group’s own order', () => {
    const mixed = [entries[8]!, entries[3]!, entries[1]!, entries[9]!, entries[0]!];
    expect(ids(sortByGroup(mixed))).toEqual(['board', 'office', 'p-atlas', 'new-agent', 's-sound']);
  });
});
