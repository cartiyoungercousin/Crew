import { describe, expect, it } from 'vitest';
import { buildWrapped } from './build';
import { MAX_FACTS, MAX_TILES, cardModel } from './card';
import type { WrappedInputs, WrappedStats, WrappedTurnRow } from './types';

const at = (d: number, h = 12, m = 0, month = 10) => new Date(2026, month, d, h, m).getTime();
const NOW = at(25, 15, 30);

let n = 0;
const turn = (patch: Partial<WrappedTurnRow> = {}): WrappedTurnRow => {
  n += 1;
  const endedAt = patch.endedAt ?? at(24, 10);
  return {
    agentId: 'scout',
    agentName: 'Scout',
    roomId: 'room-a',
    terminal: false,
    startedAt: endedAt - 10 * 60_000,
    endedAt,
    outcome: 'done',
    durationMs: 10 * 60_000,
    usage: { input: 20, output: 600, cacheRead: 40_000, cacheWrite: 3000 },
    files: [`f${n}.ts`],
    approvals: 0,
    testRuns: 0,
    failedTestRuns: 0,
    ...patch,
  };
};

const stats = (
  turns: WrappedTurnRow[],
  extra: Partial<WrappedInputs> = {},
  period: 'week' | 'month' | 'all' = 'week',
): WrappedStats =>
  buildWrapped(
    { turns, beansByDay: {}, achievementTimes: [], roomLevels: {}, historyFull: false, ...extra },
    period,
    { now: NOW },
  );

describe('the card model', () => {
  it('is null when nothing finished', () => {
    expect(cardModel(stats([]), { now: NOW })).toBeNull();
  });

  it('puts tokens spent first, with the split and the period words', () => {
    const model = cardModel(
      stats([
        turn({
          usage: { input: 1_000_000, output: 2_400_000, cacheRead: 9_000_000, cacheWrite: 0 },
        }),
      ]),
      { now: NOW },
    )!;
    expect(model.hero).toEqual({
      kind: 'tokens',
      value: '12.4M',
      label: 'tokens spent',
      note: null,
    });
    expect(model.periodLabel).toBe('This week');
    expect(model.rangeLabel).toBe('23–29 Nov 2026');
    expect(model.split?.map((p) => [p.id, p.value])).toEqual([
      ['input', '1M'],
      ['output', '2.4M'],
      ['cached', '9M'],
    ]);
    expect(model.split?.reduce((s, p) => s + p.share, 0)).toBeCloseTo(1);
  });

  it('says how many turns reported tokens when some did not', () => {
    const model = cardModel(
      stats([turn(), turn({ usage: undefined }), turn({ usage: undefined })]),
      {
        now: NOW,
      },
    )!;
    expect(model.hero.kind).toBe('tokens');
    expect(model.hero.note).toBe('Counted from 1 of 3 turns');
  });

  it('a history with no token figures at all leads with turns and says why', () => {
    const model = cardModel(
      stats([
        turn({ usage: undefined, terminal: true, roomId: null }),
        turn({ usage: undefined, terminal: true, roomId: null }),
      ]),
      { now: NOW },
    )!;
    expect(model.hero).toEqual({
      kind: 'turns',
      value: '2',
      label: 'turns finished',
      note: 'No turn in this period recorded token usage',
    });
    expect(model.split).toBeNull();
    // the hero already says the turns: no tile repeats it
    expect(model.tiles.some((t) => t.id === 'turns')).toBe(false);
    expect(model.topAgent?.caption).toBe('2 turns');
  });

  it('leaves every stat without data off: no zeros, no dashes', () => {
    const model = cardModel(stats([turn({ files: [], durationMs: 20_000 })]), { now: NOW })!;
    const ids = [...model.tiles, ...model.facts].map((t) => t.id);
    expect(ids).toEqual(['turns', 'agents']);
    for (const t of [...model.tiles, ...model.facts]) {
      expect(t.value).not.toMatch(/^0\b|^[-—]$/);
    }
    expect(model.activity).toBeNull(); // a single active day is not a chart
  });

  it('writes the tests tile as "passed of runs", or "all passed"', () => {
    const some = cardModel(stats([turn({ testRuns: 5, failedTestRuns: 2 })]), { now: NOW })!;
    expect(some.tiles.find((t) => t.id === 'tests')).toEqual({
      id: 'tests',
      value: '3',
      label: 'Test runs passed',
      note: 'of 5',
    });
    const all = cardModel(stats([turn({ testRuns: 4 })]), { now: NOW })!;
    expect(all.tiles.find((t) => t.id === 'tests')).toEqual({
      id: 'tests',
      value: '4',
      label: 'Test runs, all passed',
    });
  });

  it('keeps at most six tiles and four facts, and a rich history fills both', () => {
    const rich = stats(
      [
        turn({ endedAt: at(23, 9), testRuns: 3, failedTestRuns: 1, approvals: 4 }),
        turn({ endedAt: at(24, 9), agentId: 'pip', agentName: 'Pip', roomId: 'room-b' }),
        turn({ endedAt: at(24, 11) }),
        turn({ endedAt: at(25, 11) }),
      ],
      {
        beansByDay: { '2026-11-23': 1240 },
        roomLevels: { 'room-a': 7 },
        achievementTimes: [at(24, 9)],
      },
    );
    const model = cardModel(rich, { now: NOW, roomName: null })!;
    expect(model.tiles).toHaveLength(MAX_TILES);
    expect(model.facts.length).toBeLessThanOrEqual(MAX_FACTS);
    expect(model.facts.length).toBeGreaterThan(0);
    // the words for a screen reader carry the smaller facts too (the room's level, Beans)
    expect(model.summary).toMatch(/Also: .*Top room: Level 7/);
    const all = [...model.tiles, ...model.facts].map((t) => t.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(
      expect.arrayContaining([
        'turns',
        'time',
        'files',
        'tests',
        'agents',
        'day',
        'approvals',
        'streak',
      ]),
    );
    expect(model.tiles.find((t) => t.id === 'agents')?.label).toBe('Agents in 2 projects');
    expect(model.tiles.find((t) => t.id === 'day')?.label).toMatch(/^Busiest day · \d+ turns?$/);
    expect(model.topAgent).toMatchObject({ name: 'Scout', terminal: false });
    expect(model.activity?.bars).toHaveLength(7);
    expect(model.activity?.firstLabel).toBe('Mon');
    expect(model.activity?.bars.filter((b) => b.future)).toHaveLength(4);
  });

  it('gives the top agent a face letter, even for an odd name', () => {
    const letter = (name: string) =>
      cardModel(stats([turn({ agentName: name })]), { now: NOW })!.topAgent?.initial;
    expect(letter('scout')).toBe('S');
    expect(letter('  Pip')).toBe('P');
    expect(letter('')).toBe('?');
    expect(letter('🧠 Brain')).toBe('🧠');
  });

  it('names the project when one is picked, and puts it in the summary', () => {
    const model = cardModel(stats([turn()]), { now: NOW, roomName: 'crew-site' })!;
    expect(model.scope).toBe('crew-site');
    expect(model.summary).toContain('in crew-site');
    expect(model.summary).toContain('tokens spent');
  });

  it("exact numbers use the card's compact words, big ones included", () => {
    const model = cardModel(
      stats([
        turn({
          usage: { input: 0, output: 124_000_000, cacheRead: 12_276_000_000, cacheWrite: 0 },
          files: Array.from({ length: 1234 }, (_, i) => `x${i}`),
        }),
      ]),
      { now: NOW },
    )!;
    expect(model.hero.value).toBe('12.4B');
    expect(model.tiles.find((t) => t.id === 'files')?.value).toBe('1.2k');
  });
});
