import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHATS_PREFS,
  columnsFor,
  ctrlArrowMovesTiles,
  moveTile,
  moveTileTo,
  neighbor,
  nextNeedingYou,
  orderTiles,
  parseChatsPrefs,
  pruneGone,
  roomOfEntry,
  tileAgents,
  toggleCollapsed,
  togglePinned,
  type ChatsPrefs,
} from './chatsModel';

const prefs = (over: Partial<ChatsPrefs> = {}): ChatsPrefs => ({ ...DEFAULT_CHATS_PREFS, ...over });

describe('which agents get a tile', () => {
  const agents = [
    { config: { id: 'a', roomId: 'r1' } },
    { config: { id: 'b', roomId: 'r2' } },
    { config: { id: 'c' } },
  ];
  it('is everyone when the project bar says "All projects"', () => {
    expect(tileAgents(agents, 'r1', true).map((x) => x.config.id)).toEqual(['a', 'b', 'c']);
  });
  it('is only the project in view otherwise (an agent with no room belongs to none)', () => {
    expect(tileAgents(agents, 'r1', false).map((x) => x.config.id)).toEqual(['a']);
    expect(tileAgents(agents, null, false)).toHaveLength(3); // rooms not loaded yet: show all
  });
});

describe('the room a tile stands in', () => {
  const rooms = [
    { id: 'r1', folder: '/work/atlas' },
    { id: 'r2', folder: '/work/ledger' },
  ];
  it('is the agent’s own room while that room exists', () => {
    expect(roomOfEntry({ roomId: 'r2', cwd: null }, rooms)).toBe('r2');
  });
  it('is the room that holds a detected session’s folder (it has no room of its own)', () => {
    expect(roomOfEntry({ roomId: null, cwd: '/work/atlas/src' }, rooms)).toBe('r1');
    const detected = [
      { config: { id: 'term', roomId: roomOfEntry({ roomId: null, cwd: '/work/atlas' }, rooms) } },
    ];
    expect(tileAgents(detected, 'r1', false)).toHaveLength(1);
    expect(tileAgents(detected, 'r2', false)).toHaveLength(0);
  });
  it('is no room for a deleted room or a folder nobody claims', () => {
    expect(roomOfEntry({ roomId: 'gone', cwd: null }, rooms)).toBeNull();
    expect(roomOfEntry({ roomId: null, cwd: '/elsewhere' }, rooms)).toBeNull();
    expect(roomOfEntry({ roomId: null, cwd: null }, rooms)).toBeNull();
  });
});

describe('the tile order', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  it('keeps the agents own order when nothing was arranged', () => {
    expect(orderTiles(ids, prefs())).toEqual(ids);
  });
  it('follows the arranged order, with newcomers after it in their own order', () => {
    expect(orderTiles(ids, prefs({ order: ['c', 'a'] }))).toEqual(['c', 'a', 'b', 'd', 'e']);
  });
  it('puts pinned tiles first, in the arranged order', () => {
    expect(orderTiles(ids, prefs({ order: ['d', 'b', 'a'], pinned: ['b', 'd'] }))).toEqual([
      'd',
      'b',
      'a',
      'c',
      'e',
    ]);
  });
  it('ignores arranged ids that have no tile now', () => {
    expect(orderTiles(['a', 'b'], prefs({ order: ['gone', 'b', 'a'] }))).toEqual(['b', 'a']);
  });
});

describe('pinning, collapsing, moving', () => {
  it('toggles a pin and a fold', () => {
    const p = togglePinned(prefs(), 'a');
    expect(p.pinned).toEqual(['a']);
    expect(togglePinned(p, 'a').pinned).toEqual([]);
    expect(toggleCollapsed(prefs(), 'a').collapsed).toEqual(['a']);
    expect(toggleCollapsed(toggleCollapsed(prefs(), 'a'), 'a').collapsed).toEqual([]);
  });

  it('moves a tile one place and remembers the whole arrangement', () => {
    const shown = ['a', 'b', 'c'];
    const p = moveTile(prefs(), shown, 'a', 1);
    expect(p.order).toEqual(['b', 'a', 'c']);
    expect(orderTiles(shown, p)).toEqual(['b', 'a', 'c']);
    expect(moveTile(prefs(), shown, 'a', -1)).toEqual(prefs()); // already first: nothing changes
    expect(moveTile(prefs(), shown, 'c', 1)).toEqual(prefs());
  });

  it('keeps tiles that are not shown (another room) in the saved order', () => {
    const p = moveTile(prefs({ order: ['x', 'a', 'b'] }), ['a', 'b'], 'a', 1);
    expect(p.order).toEqual(['b', 'a', 'x']);
  });

  it('does not move a tile across the pin line', () => {
    const pinned = prefs({ pinned: ['a'] });
    expect(moveTile(pinned, ['a', 'b', 'c'], 'a', 1)).toBe(pinned);
    expect(moveTile(pinned, ['a', 'b', 'c'], 'b', -1)).toBe(pinned);
    expect(moveTile(pinned, ['a', 'b', 'c'], 'b', 1).order).toEqual(['a', 'c', 'b']);
  });

  it('moves a dragged tile before or after another, within its own group', () => {
    const shown = ['a', 'b', 'c', 'd'];
    expect(moveTileTo(prefs(), shown, 'd', 'b').order).toEqual(['a', 'd', 'b', 'c']);
    expect(moveTileTo(prefs(), shown, 'a', 'c', true).order).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTileTo(prefs(), shown, 'a', 'a')).toEqual(prefs());
    expect(moveTileTo(prefs({ pinned: ['a'] }), shown, 'd', 'a').order).toEqual([]); // across the line: refused
  });

  it('forgets agents that are gone, and keeps the same object when nothing was', () => {
    const p = prefs({ order: ['a', 'x'], pinned: ['x'], collapsed: ['a', 'y'] });
    expect(pruneGone(p, ['a'])).toEqual(prefs({ order: ['a'], pinned: [], collapsed: ['a'] }));
    const same = prefs({ order: ['a'] });
    expect(pruneGone(same, ['a', 'b'])).toBe(same);
  });
});

describe('stored preferences', () => {
  it('are made safe', () => {
    expect(parseChatsPrefs(null)).toEqual(DEFAULT_CHATS_PREFS);
    expect(parseChatsPrefs('x')).toEqual(DEFAULT_CHATS_PREFS);
    expect(
      parseChatsPrefs({
        layout: 'grid',
        order: ['a', 'a', 5, '', 'b'],
        pinned: 'a',
        collapsed: ['c'],
      }),
    ).toEqual({
      layout: 'grid',
      order: ['a', 'b'],
      pinned: [],
      collapsed: ['c'],
    });
    expect(parseChatsPrefs({ layout: 'spiral' }).layout).toBe('row');
  });
});

describe('Ctrl+arrows between tiles', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  it('steps left and right in a row, and stops at the ends', () => {
    expect(neighbor(ids, 'b', 'ArrowRight', 'row', 6)).toBe('c');
    expect(neighbor(ids, 'b', 'ArrowLeft', 'row', 6)).toBe('a');
    expect(neighbor(ids, 'a', 'ArrowLeft', 'row', 6)).toBeNull();
    expect(neighbor(ids, 'f', 'ArrowRight', 'row', 6)).toBeNull();
  });
  it('ignores up and down in a row', () => {
    expect(neighbor(ids, 'b', 'ArrowDown', 'row', 6)).toBeNull();
    expect(neighbor(ids, 'b', 'ArrowUp', 'row', 6)).toBeNull();
  });
  it('jumps a whole row in a grid', () => {
    expect(neighbor(ids, 'a', 'ArrowDown', 'grid', 3)).toBe('d');
    expect(neighbor(ids, 'e', 'ArrowUp', 'grid', 3)).toBe('b');
    expect(neighbor(ids, 'c', 'ArrowRight', 'grid', 3)).toBe('d'); // reads on to the next row
    expect(neighbor(ids, 'd', 'ArrowDown', 'grid', 3)).toBeNull();
  });
  it('goes to the first or last with Home and End, and starts at the first when nothing has focus', () => {
    expect(neighbor(ids, 'c', 'Home', 'row', 6)).toBe('a');
    expect(neighbor(ids, 'c', 'End', 'row', 6)).toBe('f');
    expect(neighbor(ids, null, 'ArrowRight', 'row', 6)).toBe('a');
    expect(neighbor(ids, 'zzz', 'End', 'row', 6)).toBe('f');
    expect(neighbor([], 'a', 'ArrowRight', 'row', 1)).toBeNull();
  });
  it('counts the columns that fit', () => {
    expect(columnsFor(1000, 340, 12)).toBe(2);
    expect(columnsFor(1400, 340, 12)).toBe(4);
    expect(columnsFor(200, 340, 12)).toBe(1);
  });
});

describe('Ctrl+arrow in the composer leaves word jumps alone', () => {
  const box = (value: string, start: number, end = start) => ({
    value,
    selectionStart: start,
    selectionEnd: end,
  });
  it('always moves tiles outside a text box, or in an empty one', () => {
    expect(ctrlArrowMovesTiles('ArrowLeft', null)).toBe(true);
    expect(ctrlArrowMovesTiles('ArrowRight', box('', 0))).toBe(true);
    expect(ctrlArrowMovesTiles('ArrowDown', box('', 0))).toBe(true);
  });
  it('moves tiles from the very start (left) or very end (right) of the text', () => {
    expect(ctrlArrowMovesTiles('ArrowLeft', box('hello', 0))).toBe(true);
    expect(ctrlArrowMovesTiles('ArrowLeft', box('hello', 3))).toBe(false);
    expect(ctrlArrowMovesTiles('ArrowRight', box('hello', 5))).toBe(true);
    expect(ctrlArrowMovesTiles('ArrowRight', box('hello', 2))).toBe(false);
  });
  it('keeps a selection and the vertical arrows for the text', () => {
    expect(ctrlArrowMovesTiles('ArrowLeft', box('hello', 0, 3))).toBe(false);
    expect(ctrlArrowMovesTiles('ArrowUp', box('hello', 0))).toBe(false);
  });
});

describe('the next tile that needs you', () => {
  const ids = ['a', 'b', 'c', 'd'];
  it('goes round past the current one', () => {
    expect(nextNeedingYou(ids, 'a', new Set(['c', 'a']))).toBe('c');
    expect(nextNeedingYou(ids, 'c', new Set(['c', 'a']))).toBe('a');
    expect(nextNeedingYou(ids, null, new Set(['b']))).toBe('b');
    expect(nextNeedingYou(ids, 'b', new Set(['b']))).toBe('b');
    expect(nextNeedingYou(ids, 'a', new Set())).toBeNull();
  });
});
