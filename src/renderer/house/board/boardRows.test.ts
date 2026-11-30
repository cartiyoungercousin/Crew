import { describe, expect, it } from 'vitest';
import {
  RECENT_FINISH_MS,
  boardFooter,
  boardRows,
  clip,
  fitText,
  floorName,
  formatAgo,
  formatWait,
  routeHint,
  statusOf,
  visibleRows,
  whereLabel,
  type BoardAgentInput,
  type BoardPlace,
} from './boardRows';

const NOW = 1_000_000_000;
const place = (over: Partial<BoardPlace> = {}): BoardPlace => ({
  level: 0,
  x: 10,
  z: 10,
  roomName: 'Kitchen',
  roomKind: 'kitchen',
  spot: { kind: null, itemName: null, itemCategory: null, activity: null },
  walking: false,
  ...over,
});
const agent = (id: string, over: Partial<BoardAgentInput> = {}): BoardAgentInput => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  color: '#f28b82',
  visual: 'idle',
  label: '',
  taskTitle: '',
  approval: null,
  since: null,
  place: null,
  ...over,
});
const approval = (secondsAgo: number) => ({
  requestId: 'r1',
  tool: 'Edit',
  kind: 'edit' as const,
  target: '/ws/src/app.ts',
  ts: NOW - secondsAgo * 1000,
});

describe('status', () => {
  it('maps every visual state to a board status', () => {
    expect(statusOf('needs_approval', false)).toBe('waiting');
    expect(statusOf('thinking', true)).toBe('waiting');
    expect(statusOf('error', false)).toBe('error');
    expect(statusOf('blocked', false)).toBe('error');
    expect(statusOf('done', false)).toBe('finished');
    expect(statusOf('idle', false)).toBe('idle');
    for (const v of ['thinking', 'reading', 'editing', 'running', 'web', 'subagent'] as const)
      expect(statusOf(v, false), v).toBe('working');
  });
});

describe('the words', () => {
  it('waits are a stopwatch, finishes are "ago"', () => {
    expect(formatWait(0)).toBe('0:00');
    expect(formatWait(42_000)).toBe('0:42');
    expect(formatWait(125_000)).toBe('2:05');
    expect(formatWait(3_700_000)).toBe('1 h');
    expect(formatAgo(10_000)).toBe('just now');
    expect(formatAgo(120_000)).toBe('2 min ago');
    expect(formatAgo(3 * 3_600_000)).toBe('3 h ago');
    expect(formatAgo(30 * 3_600_000)).toBe('yesterday');
  });

  it('clips on a word edge with an ellipsis, and leaves short text alone', () => {
    expect(clip('short', 20)).toBe('short');
    expect(clip('fix the login bug on the settings page', 22)).toBe('fix the login bug on…');
    expect(clip('a'.repeat(50), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(clip('  lots   of   space  ', 30)).toBe('lots of space');
    expect(clip('abc', 1).length).toBeLessThanOrEqual(2);
  });

  it('fits text to a measured width, ellipsis included', () => {
    const measure = (s: string) => s.length * 10;
    expect(fitText(measure, 'hello', 100)).toBe('hello');
    const fit = fitText(measure, 'hello world, this is long', 100);
    expect(measure(fit)).toBeLessThanOrEqual(100);
    expect(fit.endsWith('…')).toBe(true);
    expect(fitText(measure, 'x'.repeat(30), 5)).toBe('…');
  });
});

describe('where an agent is', () => {
  it('names the room for an office, the furniture for a table, and the floor when it is not the ground floor', () => {
    expect(
      whereLabel(
        place({
          roomName: 'Home office',
          roomKind: 'office',
          spot: { kind: 'work', itemName: 'Desk', itemCategory: 'desk', activity: null },
        }),
      ),
    ).toBe('Home office');
    expect(
      whereLabel(
        place({ spot: { kind: 'work', itemName: 'Table', itemCategory: 'table', activity: null } }),
      ),
    ).toBe('Kitchen table');
    expect(
      whereLabel(
        place({
          level: -1,
          roomName: 'Game room',
          roomKind: 'basement',
          spot: {
            kind: 'station',
            itemName: 'Pool Table',
            itemCategory: 'station',
            activity: 'pool',
          },
        }),
      ),
    ).toBe('Basement, pool table');
    expect(
      whereLabel(
        place({
          level: 2,
          roomName: 'Bedroom 1',
          roomKind: 'bedroom',
          spot: { kind: 'sleep', itemName: 'Bed', itemCategory: 'seating', activity: null },
        }),
      ),
    ).toBe('Floor 2, bed');
    expect(
      whereLabel(
        place({
          roomName: 'Garden',
          roomKind: 'yard',
          spot: {
            kind: 'station',
            itemName: 'Hoop',
            itemCategory: 'station',
            activity: 'basketball',
          },
        }),
      ),
    ).toBe('hoop');
  });

  it('says so when it is on the way, and nothing when unknown', () => {
    expect(whereLabel(place({ walking: true }))).toBe('Kitchen (on the way)');
    expect(whereLabel(null)).toBe('');
    expect(floorName(-1)).toBe('Basement');
    expect(floorName(-2)).toBe('Basement 2');
    expect(floorName(0)).toBe('Ground floor');
    expect(floorName(4)).toBe('Floor 4');
  });
});

describe('the rows', () => {
  it('say what each agent is doing in plain words, with the wait, the time and the place', () => {
    const rows = boardRows(
      [
        agent('mika', {
          visual: 'needs_approval',
          approval: approval(42),
          place: place({
            level: -1,
            roomName: 'Game room',
            roomKind: 'basement',
            spot: {
              kind: 'station',
              itemName: 'Pool Table',
              itemCategory: 'station',
              activity: 'pool',
            },
          }),
        }),
        agent('theo', {
          visual: 'done',
          taskTitle: 'fix login bug',
          since: NOW - 120_000,
          place: place({
            spot: { kind: 'work', itemName: 'Table', itemCategory: 'table', activity: null },
          }),
        }),
        agent('biscuit', {
          visual: 'running',
          label: 'Running tests',
          place: place({
            roomName: 'Home office',
            roomKind: 'office',
            spot: { kind: 'work', itemName: 'Desk', itemCategory: 'desk', activity: null },
          }),
        }),
      ],
      NOW,
    );
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.mika).toMatchObject({
      status: 'waiting',
      headline: 'waiting for you: Edit app.ts?',
      since: '0:42',
      where: 'Basement, pool table',
      level: -1,
    });
    expect(by.mika!.request).toMatchObject({
      requestId: 'r1',
      question: 'Edit app.ts?',
      target: '/ws/src/app.ts',
      danger: null,
    });
    expect(by.theo).toMatchObject({
      status: 'finished',
      headline: 'finished: fix login bug',
      since: '2 min ago',
      where: 'Kitchen table',
    });
    expect(by.biscuit).toMatchObject({
      status: 'working',
      headline: 'working: running tests',
      since: '',
      where: 'Home office',
    });
  });

  it('sort: needs you first (longest wait first), errors, recent finishes, working, idle', () => {
    const rows = boardRows(
      [
        agent('idle1', { visual: 'idle' }),
        agent('work1', { visual: 'editing', label: 'Editing a.ts' }),
        agent('done-old', { visual: 'done', since: NOW - 60_000, taskTitle: 'a' }),
        agent('done-new', { visual: 'done', since: NOW - 5_000, taskTitle: 'b' }),
        agent('err1', { visual: 'error', since: NOW - 90_000 }),
        agent('wait-short', { visual: 'needs_approval', approval: approval(10) }),
        agent('wait-long', {
          visual: 'needs_approval',
          approval: { ...approval(300), requestId: 'r2' },
        }),
      ],
      NOW,
    );
    expect(rows.map((r) => r.id)).toEqual([
      'wait-long',
      'wait-short',
      'err1',
      'done-new',
      'done-old',
      'work1',
      'idle1',
    ]);
  });

  it('a finish long ago is an idle agent; same-rank rows go by name', () => {
    const rows = boardRows(
      [
        agent('zed', { visual: 'done', since: NOW - RECENT_FINISH_MS - 1000, taskTitle: 'old' }),
        agent('amy', { visual: 'idle' }),
        agent('bob', { visual: 'thinking', label: 'Thinking' }),
        agent('cat', { visual: 'reading', label: 'Reading x' }),
      ],
      NOW,
    );
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      ['bob', 'working'],
      ['cat', 'working'],
      ['amy', 'idle'],
      ['zed', 'idle'],
    ]);
    expect(rows.find((r) => r.id === 'zed')!.headline).toBe('idle');
  });

  it('a request keeps its danger label so Allow and Deny can show it', () => {
    const rows = boardRows(
      [
        agent('mika', {
          visual: 'needs_approval',
          approval: {
            ...approval(5),
            tool: 'Bash',
            kind: 'command',
            target: 'rm -rf build',
            dangerReason: 'delete',
          },
        }),
      ],
      NOW,
    );
    expect(rows[0]!.request).toMatchObject({ danger: 'delete', target: 'rm -rf build' });
    expect(rows[0]!.headline).toMatch(/^waiting for you: Run /);
  });

  it('a request the board cannot show whole is marked for review, a short command is not', () => {
    const rowFor = (extra: Partial<NonNullable<BoardAgentInput['approval']>>) =>
      boardRows(
        [
          agent('mika', {
            visual: 'needs_approval',
            approval: {
              ...approval(5),
              tool: 'Bash',
              kind: 'command',
              target: 'npm test',
              ...extra,
            },
          }),
        ],
        NOW,
      )[0]!.request!;
    expect(rowFor({})).toMatchObject({ review: false, note: '' });
    expect(rowFor({ target: 'x'.repeat(141) }).review).toBe(true);
    expect(rowFor({ detail: 'Replace\na\n\nwith\nb' })).toMatchObject({
      review: true,
      note: 'There is more to see in the full card.',
    });
  });

  it('waiting without a request (only the visual state) still reads as waiting, with a stopwatch from when it began', () => {
    const rows = boardRows([agent('mika', { visual: 'needs_approval', since: NOW - 7_000 })], NOW);
    expect(rows[0]).toMatchObject({
      status: 'waiting',
      headline: 'waiting for you',
      since: '0:07',
      request: null,
    });
  });

  it('errors and finishes without a task read cleanly', () => {
    const rows = boardRows(
      [
        agent('a', { visual: 'error', label: 'Error', since: NOW - 30_000 }),
        agent('b', { visual: 'done', since: NOW - 4_000 }),
      ],
      NOW,
    );
    expect(rows[0]).toMatchObject({ headline: 'ran into a problem', since: 'just now' });
    expect(rows[1]!.headline).toBe('finished a task');
  });
});

describe('the footer and the way there', () => {
  it('footer: Beans today and what happened since the owner got home', () => {
    expect(boardFooter({ beansToday: 120, finishedSince: 3, reviewsWaiting: 1 })).toBe(
      'Beans today +120 · 3 finished since you got home · 1 review waiting',
    );
    expect(boardFooter({ beansToday: 0, finishedSince: 0, reviewsWaiting: 0 })).toBe(
      'Beans today 0 · Nothing new since you got home',
    );
    expect(boardFooter({ beansToday: 5, finishedSince: 1, reviewsWaiting: 2 })).toContain(
      '2 reviews waiting',
    );
  });

  it('a route hint says follow the line on this floor, or which way to the other one', () => {
    expect(
      routeHint({
        name: 'Mika',
        where: 'Home office',
        fromLevel: 0,
        toLevel: 0,
        firstConnector: null,
      }),
    ).toBe('Mika: follow the line to the home office');
    expect(
      routeHint({ name: 'Mika', where: '', fromLevel: 0, toLevel: 0, firstConnector: null }),
    ).toBe('Follow the line to Mika');
    expect(
      routeHint({
        name: 'Mika',
        where: 'Basement, pool table',
        fromLevel: 0,
        toLevel: -1,
        firstConnector: 'stairs',
      }),
    ).toBe('Basement, take the stairs');
    expect(
      routeHint({ name: 'Mika', where: '', fromLevel: 0, toLevel: 5, firstConnector: 'elevator' }),
    ).toBe('Floor 5, take the elevator');
    expect(
      routeHint({ name: 'Mika', where: '', fromLevel: 2, toLevel: 0, firstConnector: 'stairs' }),
    ).toBe('Ground floor, take the stairs');
  });
});

describe('agents that are out', () => {
  it('say where they are out, and read after the ones at home of the same kind', () => {
    const rows = boardRows(
      [
        agent('zed', { out: 'cafe' }),
        agent('amy', { place: place() }),
        agent('bob', { out: 'walk' }),
      ],
      NOW,
    );
    expect(rows.map((r) => r.name)).toEqual(['Amy', 'Bob', 'Zed']);
    expect(rows.find((r) => r.id === 'zed')?.where).toBe('Out · café');
    expect(rows.find((r) => r.id === 'bob')?.where).toBe('Out · walk');
    expect(rows.find((r) => r.id === 'amy')?.out).toBeNull();
    expect(rows.find((r) => r.id === 'bob')?.out).toBe('walk');
  });

  it('keeps the request and Allow / Deny data for an agent that is out (a race: it is on its way home)', () => {
    const rows = boardRows(
      [agent('rex', { visual: 'needs_approval', approval: approval(30), out: 'cafe' })],
      NOW,
    );
    expect(rows[0]?.status).toBe('waiting');
    expect(rows[0]?.request?.requestId).toBe('r1');
    expect(rows[0]?.where).toBe('Out · café (coming home)');
  });
});

describe('visibleRows', () => {
  it('shows six at most and counts the rest', () => {
    const many = Array.from({ length: 9 }, (_, i) => agent(`a${i}`));
    const rows = boardRows(many, NOW);
    const { shown, more } = visibleRows(rows);
    expect(shown).toHaveLength(6);
    expect(more).toBe(3);
    expect(visibleRows(rows.slice(0, 4))).toEqual({ shown: rows.slice(0, 4), more: 0 });
  });
});
