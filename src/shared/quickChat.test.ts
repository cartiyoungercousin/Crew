import { describe, expect, it } from 'vitest';
import type { AgentState } from './agent';
import {
  QUICK_BORDER,
  QUICK_FOOTER_HEIGHT,
  QUICK_INPUT_HEIGHT,
  QUICK_MAX_ROWS,
  QUICK_REPLY_HEIGHT,
  QUICK_ROW_HEIGHT,
  SCRATCH_ROW_ID,
  cycleIndex,
  fuzzyScore,
  keepSelection,
  parseQuickInput,
  searchChanged,
  placeQuickBar,
  placeReplyPanel,
  pushRecent,
  quickAgents,
  quickBarHeight,
  rankRows,
  replyPreview,
  resolveSubmit,
  rowId,
  scoreRow,
  type QuickAgent,
  type QuickRow,
} from './quickChat';
import type { Room } from './rooms';

const agent = (id: string, name: string, over: Partial<QuickAgent> = {}): QuickAgent => ({
  id,
  name,
  role: 'Builder',
  roomName: 'Crew app',
  busy: false,
  needsYou: false,
  lastActive: 0,
  color: '#f28b82',
  characterId: null,
  ...over,
});

const ids = (rows: readonly QuickRow[]) => rows.map(rowId);

describe('parseQuickInput', () => {
  it('reads a plain message', () => {
    expect(parseQuickInput('fix the tests')).toEqual({ query: null, message: 'fix the tests' });
    expect(parseQuickInput('  hello  ')).toEqual({ query: null, message: 'hello' });
  });

  it('reads @name as a search and the rest as the message', () => {
    expect(parseQuickInput('@nova fix the tests')).toEqual({
      query: 'nova',
      message: 'fix the tests',
    });
    expect(parseQuickInput('@nova')).toEqual({ query: 'nova', message: '' });
    expect(parseQuickInput('@')).toEqual({ query: '', message: '' });
    expect(parseQuickInput('@nova\nmulti\nline')).toEqual({
      query: 'nova',
      message: 'multi\nline',
    });
  });

  it('keeps an @ anywhere else as ordinary text', () => {
    expect(parseQuickInput('mail me@example.com')).toEqual({
      query: null,
      message: 'mail me@example.com',
    });
  });
});

describe('searchChanged: typing a message keeps the picked agent, typing a search starts over', () => {
  it('is false while the message grows after a pick or after the search word', () => {
    expect(searchChanged('', 'r')).toBe(false);
    expect(searchChanged('refactor', 'refactor the')).toBe(false);
    expect(searchChanged('@bolt', '@bolt fix')).toBe(false);
    expect(searchChanged('@bolt fix', '@bolt fix it')).toBe(false);
  });

  it('is true when the search itself changes', () => {
    expect(searchChanged('', '@')).toBe(true);
    expect(searchChanged('@', '@b')).toBe(true);
    expect(searchChanged('@bo', '@bol')).toBe(true);
    expect(searchChanged('@bol', '@bo')).toBe(true);
    expect(searchChanged('@bolt', '')).toBe(true);
  });
});

describe('fuzzyScore', () => {
  it('ranks whole, prefix, word start, substring, then letters in order', () => {
    const whole = fuzzyScore('nova', 'Nova');
    const prefix = fuzzyScore('nov', 'Nova');
    const word = fuzzyScore('app', 'Crew app');
    const sub = fuzzyScore('ova', 'Nova');
    const loose = fuzzyScore('nva', 'Nova');
    expect(whole).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(loose);
    expect(loose).toBeGreaterThan(0);
  });

  it('is zero when the letters are not in order, ignores case and spaces in the query', () => {
    expect(fuzzyScore('zq', 'Nova')).toBe(0);
    expect(fuzzyScore('NOVA', 'nova')).toBe(100);
    expect(fuzzyScore('cr app', 'crew app')).toBeGreaterThan(0);
    expect(fuzzyScore('', 'anything')).toBe(1);
  });
});

describe('rankRows: the order of the list', () => {
  const agents = [
    agent('a', 'Atlas', { lastActive: 1000 }),
    agent('b', 'Bolt', { lastActive: 5000 }),
    agent('n', 'Nova', { lastActive: 3000 }),
    agent('q', 'Quill', { lastActive: 0, role: 'Writer', roomName: 'Blog' }),
  ];

  it('with nothing typed: recent targets first, then who spoke last, then name; scratch last', () => {
    expect(ids(rankRows(agents, null))).toEqual(['b', 'n', 'a', 'q', SCRATCH_ROW_ID]);
    expect(ids(rankRows(agents, '', ['a']))).toEqual(['a', 'b', 'n', 'q', SCRATCH_ROW_ID]);
    expect(ids(rankRows(agents, null, ['q', 'a']))).toEqual(['q', 'a', 'b', 'n', SCRATCH_ROW_ID]);
  });

  it('with a search: best match first, only what matches', () => {
    expect(ids(rankRows(agents, 'nov'))).toEqual(['n']);
    expect(ids(rankRows(agents, 'bol'))).toEqual(['b']);
    expect(ids(rankRows(agents, 'zzz'))).toEqual([]);
    // a name beats a role that merely contains the letters
    expect(ids(rankRows(agents, 'a'))[0]).toBe('a');
  });

  it('matches the role and the room, but the name counts most', () => {
    const rows = rankRows(agents, 'writer');
    expect(ids(rows)[0]).toBe('q');
    expect(ids(rankRows(agents, 'blog'))).toContain('q');
    const named = [agent('x', 'Builder', { role: 'Lead' }), agent('y', 'Zed', { role: 'Builder' })];
    expect(ids(rankRows(named, 'builder'))).toEqual(['x', 'y']);
  });

  it('ties go to the one used from the bar most recently, then the one that spoke last', () => {
    const twins = [
      agent('t1', 'Twin', { lastActive: 10 }),
      agent('t2', 'Twin', { lastActive: 20 }),
    ];
    expect(ids(rankRows(twins, 'twin'))).toEqual(['t2', 't1']);
    expect(ids(rankRows(twins, 'twin', ['t1']))).toEqual(['t1', 't2']);
  });

  it('offers the scratch chat for "scratch", "new" and "ask", and never as a better match for a name', () => {
    expect(ids(rankRows(agents, 'scratch'))).toEqual([SCRATCH_ROW_ID]);
    expect(ids(rankRows(agents, 'new'))).toContain(SCRATCH_ROW_ID);
    expect(ids(rankRows(agents, 'ask'))).toContain(SCRATCH_ROW_ID);
    expect(ids(rankRows(agents, 'atl'))).toEqual(['a']);
  });

  it('always has the scratch row, even with no agents at all', () => {
    expect(ids(rankRows([], null))).toEqual([SCRATCH_ROW_ID]);
    expect(rankRows([], 'zzz')).toEqual([]);
  });

  it('scores a row 1 for an empty search so nothing is filtered', () => {
    expect(scoreRow({ kind: 'agent', agent: agents[0]! }, '  ')).toBe(1);
  });
});

describe('moving through the list', () => {
  it('Tab cycles and wraps, Shift+Tab goes back', () => {
    expect(cycleIndex(3, 0)).toBe(1);
    expect(cycleIndex(3, 2)).toBe(0);
    expect(cycleIndex(3, 0, true)).toBe(2);
    expect(cycleIndex(0, 0)).toBe(0);
    expect(cycleIndex(1, 0)).toBe(0);
  });

  it('keeps the highlighted row through a list change when it is still there', () => {
    const rows: QuickRow[] = [
      { kind: 'agent', agent: agent('a', 'A') },
      { kind: 'agent', agent: agent('b', 'B') },
      { kind: 'scratch' },
    ];
    expect(keepSelection(rows, 'b')).toBe(1);
    expect(keepSelection(rows, SCRATCH_ROW_ID)).toBe(2);
    expect(keepSelection(rows, 'gone')).toBe(0);
    expect(keepSelection(rows, null)).toBe(0);
  });

  it('keeps recent targets newest first, without repeats, bounded', () => {
    expect(pushRecent(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecent(['a'], 'c')).toEqual(['c', 'a']);
    const long = Array.from({ length: 30 }, (_, i) => `x${i}`);
    expect(pushRecent(long, 'new')).toHaveLength(12);
  });
});

describe('resolveSubmit: what Enter does', () => {
  const rows: QuickRow[] = [
    { kind: 'agent', agent: agent('a', 'Atlas') },
    { kind: 'agent', agent: agent('b', 'Bolt') },
    { kind: 'scratch' },
  ];

  it('sends the message to the highlighted row', () => {
    const r = resolveSubmit('run the tests', rows, 1);
    expect(r).toMatchObject({ kind: 'send', message: 'run the tests' });
    expect(r.kind === 'send' && rowId(r.row)).toBe('b');
  });

  it('sends what follows @name to the highlighted row', () => {
    const r = resolveSubmit('@bo run the tests', rows, 1);
    expect(r).toMatchObject({ kind: 'send', message: 'run the tests' });
  });

  it('picks the row, and sends nothing, for @name alone', () => {
    const r = resolveSubmit('@bo', rows, 1);
    expect(r.kind).toBe('pick');
  });

  it('does nothing for an empty box or an empty list', () => {
    expect(resolveSubmit('', rows, 0).kind).toBe('none');
    expect(resolveSubmit('   ', rows, 0).kind).toBe('none');
    expect(resolveSubmit('hi', [], 0).kind).toBe('none');
  });

  it('uses the first row when the index is stale', () => {
    const r = resolveSubmit('hi', rows, 99);
    expect(r.kind === 'send' && rowId(r.row)).toBe('a');
  });

  it('sends the scratch row as a send with the scratch row', () => {
    const r = resolveSubmit('what is a monad', rows, 2);
    expect(r.kind === 'send' && r.row.kind).toBe('scratch');
  });
});

describe('quickAgents', () => {
  const state = (id: string, adapter: string, roomId: string, extra: object = {}) =>
    ({
      config: { id, name: id, role: 'r', color: '#fff', adapter, roomId, characterId: 'c1' },
      busy: false,
      visual: 'idle',
      pendingApprovals: [],
      messages: [{ id: 'm', role: 'user', text: 'x', ts: 42 }],
      ...extra,
    }) as unknown as AgentState;
  const rooms = [{ id: 'r1', name: 'Crew app' }] as Room[];

  it('lists the owner’s agents with their room, never a terminal session', () => {
    const list = quickAgents([state('a', 'mock', 'r1'), state('t', 'external', 'r1')], rooms);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'a',
      roomName: 'Crew app',
      lastActive: 42,
      characterId: 'c1',
    });
  });

  it('marks an agent that waits for the owner', () => {
    const list = quickAgents([state('a', 'mock', 'r1', { visual: 'needs_approval' })], rooms);
    expect(list[0]!.needsYou).toBe(true);
  });

  it('has an empty room name for a room that is gone', () => {
    expect(quickAgents([state('a', 'mock', 'zzz')], rooms)[0]!.roomName).toBe('');
  });
});

describe('the window', () => {
  it('is the input and the footer alone for an empty list, and grows by whole rows up to the cap', () => {
    expect(quickBarHeight(0)).toBe(QUICK_BORDER + QUICK_INPUT_HEIGHT + QUICK_FOOTER_HEIGHT);
    expect(quickBarHeight(2)).toBe(
      QUICK_BORDER + QUICK_INPUT_HEIGHT + 2 * QUICK_ROW_HEIGHT + 8 + QUICK_FOOTER_HEIGHT,
    );
    expect(quickBarHeight(50)).toBe(quickBarHeight(QUICK_MAX_ROWS));
    expect(quickBarHeight(-3)).toBe(quickBarHeight(0));
  });

  it('opens centred and a fifth of the way down, wholly inside the work area', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    const bar = placeQuickBar(area, quickBarHeight(4));
    expect(bar.x + bar.width / 2).toBe(960);
    expect(bar.y).toBe(208);
    const small = placeQuickBar({ x: 100, y: 50, width: 700, height: 500 }, quickBarHeight(6));
    expect(small.x).toBeGreaterThanOrEqual(100);
    expect(small.x + small.width).toBeLessThanOrEqual(800);
    expect(small.y + small.height).toBeLessThanOrEqual(550);
    expect(small.y).toBeGreaterThanOrEqual(58);
  });

  it('puts the reply panel in the bottom-right corner, clear of the edges', () => {
    const area = { x: 1920, y: 0, width: 1920, height: 1040 };
    const panel = placeReplyPanel(area);
    expect(panel.x + panel.width).toBe(1920 + 1920 - 16);
    expect(panel.y + panel.height).toBe(1040 - 16);
    expect(panel.height).toBe(QUICK_REPLY_HEIGHT);
  });
});

describe('replyPreview', () => {
  it('flattens markdown into a short plain line', () => {
    expect(replyPreview('## Done\n\n- **Fixed** the `bug`\n- Added a [test](http://x)')).toBe(
      'Done Fixed the bug Added a test',
    );
  });

  it('drops code fences', () => {
    expect(replyPreview('Run:\n```bash\nnpm test\n```')).toBe('Run: npm test');
  });

  it('cuts a long reply at a word with an ellipsis', () => {
    const long = 'word '.repeat(100);
    const out = replyPreview(long, 60);
    expect(out.length).toBeLessThanOrEqual(60);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it('leaves a short reply alone and handles nothing', () => {
    expect(replyPreview('All set.')).toBe('All set.');
    expect(replyPreview('')).toBe('');
  });
});
