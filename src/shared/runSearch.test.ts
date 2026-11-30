import { describe, expect, it } from 'vitest';
import type { TurnSummary } from './runRecord';
import {
  DEFAULT_RUN_LIMIT,
  MAX_RUN_LIMIT,
  dayLabel,
  dayStart,
  filterRuns,
  groupRunsByDay,
  matchesRun,
  parseRunQuery,
  presetFrom,
  searchTerms,
  type SearchableRun,
} from './runSearch';

const HOUR = 3_600_000;
const NOW = new Date(2026, 10, 18, 15, 0, 0).getTime(); // 18 Nov 2026, 15:00 local

function row(over: Partial<SearchableRun> & { id: string }): SearchableRun {
  const { id, ...rest } = over;
  const base: TurnSummary = {
    agentId: 'a1',
    turnId: id,
    agentName: 'Scout',
    roomId: 'room-1',
    terminal: false,
    title: `Turn ${id}`,
    startedAt: NOW - HOUR,
    endedAt: NOW - HOUR + 5000,
    outcome: 'done',
    durationMs: 5000,
    toolCount: 3,
    failedCount: 0,
    helperCount: 0,
    fileCount: 0,
    files: [],
  };
  return { ...base, ...rest };
}

describe('searchTerms', () => {
  it('lower-cases, splits on spaces, normalises slashes and caps the count and length', () => {
    expect(searchTerms('  Fix  src\\Auth.ts ')).toEqual(['fix', 'src/auth.ts']);
    expect(searchTerms(undefined)).toEqual([]);
    expect(searchTerms('   ')).toEqual([]);
    expect(searchTerms('a b c d e f g h i j')).toHaveLength(8);
    expect(searchTerms('x'.repeat(500))[0]).toHaveLength(60);
  });
});

describe('matchesRun and filterRuns', () => {
  const rows: SearchableRun[] = [
    row({
      id: 't1',
      title: 'Fix the login bug',
      startedAt: NOW - 5 * HOUR,
      files: ['src/auth.ts'],
      searchText: 'fix the login bug\nsrc/auth.ts\nread\nedit\nnpm test',
    }),
    row({
      id: 't2',
      title: 'Write the release notes',
      agentId: 'a2',
      agentName: 'Mika',
      roomId: 'room-2',
      startedAt: NOW - 2 * HOUR,
      outcome: 'error',
      searchText: 'write the release notes\nchangelog.md\nwrite\nwebfetch',
    }),
    row({
      id: 't3',
      title: 'Add a dark mode',
      startedAt: NOW - 26 * HOUR,
      outcome: 'stopped',
      failedCount: 2,
      searchText: 'add a dark mode\nsrc/theme/dark.css\nedit\nbash',
    }),
    row({
      id: 't4',
      title: 'Still going',
      outcome: 'running',
      startedAt: NOW - 600_000,
      searchText: 'still going',
    }),
    row({
      id: 't5',
      title: 'Said no',
      outcome: 'denied',
      startedAt: NOW - 3 * HOUR,
      searchText: 'said no\nbash\ngit push',
    }),
  ];
  const ids = (q: Parameters<typeof filterRuns>[1]) => filterRuns(rows, q).map((r) => r.turnId);

  it('returns everything, newest first, for an empty query', () => {
    expect(ids({})).toEqual(['t4', 't2', 't5', 't1', 't3']);
  });

  it('finds words in the prompt, in tool names and in file paths, all words required', () => {
    expect(ids({ text: 'login' })).toEqual(['t1']);
    expect(ids({ text: 'webfetch' })).toEqual(['t2']); // a tool name
    expect(ids({ text: 'src/auth.ts' })).toEqual(['t1']); // a file path
    expect(ids({ text: 'src\\theme\\dark.css' })).toEqual(['t3']);
    expect(ids({ text: 'npm test' })).toEqual(['t1']); // a command
    expect(ids({ text: 'EDIT' })).toEqual(['t1', 't3']); // any case
    expect(ids({ text: 'edit login' })).toEqual(['t1']);
    expect(ids({ text: 'nothing like this' })).toEqual([]);
  });

  it('falls back to the title, files and agent name when there is no stored search text', () => {
    const bare = row({
      id: 'x',
      title: 'Rename the helper',
      files: ['src/util.ts'],
      agentName: 'Pip',
    });
    expect(matchesRun(bare, { text: 'rename' })).toBe(true);
    expect(matchesRun(bare, { text: 'util.ts' })).toBe(true);
    expect(matchesRun(bare, { text: 'pip' })).toBe(true);
    expect(matchesRun(bare, { text: 'other' })).toBe(false);
  });

  it('filters by agent, by room and by outcome', () => {
    expect(ids({ agentId: 'a2' })).toEqual(['t2']);
    expect(ids({ roomId: 'room-2' })).toEqual(['t2']);
    expect(ids({ outcome: 'done' })).toEqual(['t1']);
    expect(ids({ outcome: 'failed' })).toEqual(['t2']);
    expect(ids({ outcome: 'stopped' })).toEqual(['t5', 't3']); // a denial counts as stopped
    expect(ids({ outcome: 'running' })).toEqual(['t4']);
    expect(ids({ outcome: 'any' })).toHaveLength(5);
  });

  it('finds turns that had failed steps, or ended in an error', () => {
    expect(ids({ withFailures: true })).toEqual(['t2', 't3']);
  });

  it('filters by date', () => {
    expect(ids({ from: NOW - 4 * HOUR })).toEqual(['t4', 't2', 't5']);
    expect(ids({ to: NOW - 4 * HOUR })).toEqual(['t1', 't3']);
    expect(ids({ from: NOW - 6 * HOUR, to: NOW - 4 * HOUR })).toEqual(['t1']);
  });

  it('combines every part', () => {
    expect(ids({ text: 'edit', outcome: 'stopped', agentId: 'a1' })).toEqual(['t3']);
    expect(ids({ text: 'edit', outcome: 'failed' })).toEqual([]);
  });

  it('caps the number of rows', () => {
    const many = Array.from({ length: 450 }, (_, i) =>
      row({ id: `m${i}`, startedAt: NOW - i * 1000 }),
    );
    expect(filterRuns(many, {})).toHaveLength(DEFAULT_RUN_LIMIT);
    expect(filterRuns(many, { limit: 1000 })).toHaveLength(MAX_RUN_LIMIT);
    expect(filterRuns(many, { limit: 5 })).toHaveLength(5);
    expect(filterRuns(many, { limit: -3 })).toHaveLength(1);
  });
});

describe('parseRunQuery', () => {
  it('keeps only what it understands and clips it', () => {
    expect(
      parseRunQuery({
        text: 'x'.repeat(1000),
        agentId: 'a1',
        roomId: '',
        outcome: 'failed',
        withFailures: true,
        from: 5,
        to: 'soon',
        limit: 10,
        evil: 'DROP TABLE',
      }),
    ).toEqual({
      text: 'x'.repeat(300),
      agentId: 'a1',
      outcome: 'failed',
      withFailures: true,
      from: 5,
      limit: 10,
    });
    expect(parseRunQuery(null)).toEqual({});
    expect(parseRunQuery('nope')).toEqual({});
    expect(parseRunQuery({ outcome: 'weird' })).toEqual({});
    expect(parseRunQuery({ from: Number.NaN })).toEqual({});
  });
});

describe('dates', () => {
  it('gives the start of a preset window in local days', () => {
    expect(presetFrom('any', NOW)).toBeUndefined();
    expect(presetFrom('today', NOW)).toBe(dayStart(NOW));
    expect(NOW - presetFrom('week', NOW)!).toBeGreaterThanOrEqual(6 * 24 * HOUR);
    expect(NOW - presetFrom('month', NOW)!).toBeGreaterThanOrEqual(29 * 24 * HOUR);
  });

  it('labels a day the way people say it', () => {
    expect(dayLabel(NOW - HOUR, NOW)).toBe('Today');
    expect(dayLabel(NOW - 24 * HOUR, NOW)).toBe('Yesterday');
    expect(dayLabel(NOW - 3 * 24 * HOUR, NOW)).toBe('Sunday'); // 15 Nov 2026 is a Sunday
    expect(dayLabel(new Date(2026, 9, 2, 10).getTime(), NOW)).toBe('2 Oct');
    expect(dayLabel(new Date(2025, 11, 25, 10).getTime(), NOW)).toBe('25 Dec 2025');
  });

  it('groups newest-first rows by day', () => {
    const groups = groupRunsByDay(
      [
        { startedAt: NOW - HOUR },
        { startedAt: NOW - 2 * HOUR },
        { startedAt: NOW - 25 * HOUR },
        { startedAt: NOW - 26 * HOUR },
        { startedAt: NOW - 10 * 24 * HOUR },
      ],
      NOW,
    );
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 2],
      ['8 Nov', 1],
    ]);
    expect(groupRunsByDay([], NOW)).toEqual([]);
  });
});
