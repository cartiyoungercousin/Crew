import { describe, expect, it } from 'vitest';
import { buildBundle, buildWrapped, turnTime } from './build';
import { dayKeyOf, dayNumberOf, localMidnight, longestRun, periodBounds } from './periods';
import type { WrappedInputs, WrappedTurnRow } from './types';

// November 2026, local time. The 23rd is a Monday, so the week of "now" is Mon 23 to Sun 29.
const at = (d: number, h = 12, m = 0, month = 10) => new Date(2026, month, d, h, m).getTime();
const NOW = at(25, 15, 30);

const u = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});

let n = 0;
const turn = (patch: Partial<WrappedTurnRow> = {}): WrappedTurnRow => {
  n += 1;
  const endedAt = patch.endedAt ?? at(25, 10);
  return {
    agentId: 'scout',
    agentName: 'Scout',
    roomId: 'room-a',
    terminal: false,
    startedAt: endedAt - 5 * 60_000,
    endedAt,
    outcome: 'done',
    durationMs: 5 * 60_000,
    usage: u(10, 500, 8000, 2000),
    files: [`src/file${n}.ts`],
    approvals: 0,
    testRuns: 0,
    failedTestRuns: 0,
    ...patch,
  };
};

const inputs = (turns: WrappedTurnRow[], extra: Partial<WrappedInputs> = {}): WrappedInputs => ({
  turns,
  beansByDay: {},
  achievementTimes: [],
  roomLevels: {},
  historyFull: false,
  ...extra,
});

describe('period boundaries are local midnights', () => {
  it('the week starts on Monday by default and covers seven days', () => {
    const { from, to } = periodBounds('week', NOW);
    expect(from).toBe(at(23, 0));
    expect(to).toBe(at(30, 0));
  });

  it('a Sunday-first week starts on the Sunday before', () => {
    expect(periodBounds('week', NOW, 0).from).toBe(at(22, 0));
    expect(periodBounds('week', at(22, 9), 0).from).toBe(at(22, 0));
    expect(periodBounds('week', at(22, 9), 1).from).toBe(at(16, 0)); // ...but the end of a Monday-first week
  });

  it('the month runs from the 1st to the 1st', () => {
    expect(periodBounds('month', NOW)).toEqual({ from: at(1, 0), to: at(1, 0, 0, 11) });
    // December rolls the year
    const dec = new Date(2026, 11, 31, 23, 59).getTime();
    expect(periodBounds('month', dec).to).toBe(new Date(2027, 0, 1).getTime());
  });

  it('All time ends at the end of today', () => {
    expect(periodBounds('all', NOW).to).toBe(at(26, 0));
  });

  it('holds across the days the clocks change (a day of 23 or 25 hours moves nothing)', () => {
    for (const day of [
      new Date(2026, 2, 8),
      new Date(2026, 2, 29),
      new Date(2026, 9, 25),
      new Date(2026, 10, 1),
    ]) {
      for (let k = 0; k < 8; k++) {
        const now = new Date(day.getFullYear(), day.getMonth(), day.getDate() + k, 13, 0).getTime();
        const week = periodBounds('week', now);
        expect(new Date(week.from).getHours()).toBe(0);
        expect(new Date(week.from).getDay()).toBe(1);
        expect(new Date(week.to).getHours()).toBe(0);
        expect(dayNumberOf(week.to) - dayNumberOf(week.from)).toBe(7);
        expect(week.from).toBeLessThanOrEqual(now);
        expect(week.to).toBeGreaterThan(now);
        const month = periodBounds('month', now);
        expect(new Date(month.from).getDate()).toBe(1);
        expect(new Date(month.to).getDate()).toBe(1);
      }
    }
  });

  it('a turn that ended a minute before midnight is in the week; one a minute after the week ended is not', () => {
    const stats = buildWrapped(
      inputs([
        turn({ endedAt: at(29, 23, 59) }), // Sunday evening: in
        turn({ endedAt: at(30, 0, 0) }), // next Monday 00:00: out
        turn({ endedAt: at(22, 23, 59) }), // the Sunday before: out
        turn({ endedAt: at(23, 0, 0) }), // this Monday 00:00: in
      ]),
      'week',
      { now: NOW },
    );
    expect(stats.turns).toBe(2);
  });

  it('a turn belongs to the day it ENDED on', () => {
    const stats = buildWrapped(
      inputs([turn({ startedAt: at(22, 23, 50), endedAt: at(23, 0, 10) })]),
      'week',
      { now: NOW },
    );
    expect(stats.turns).toBe(1);
    expect(stats.activity.find((d) => d.day === '2026-11-23')?.turns).toBe(1);
  });

  it('longestRun counts consecutive day numbers', () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun([5])).toBe(1);
    expect(longestRun([1, 2, 3, 7, 8])).toBe(3);
    expect(longestRun([3, 1, 2, 2, 2])).toBe(3);
  });
});

describe('an empty history', () => {
  it('has no turns and nothing to put on a card', () => {
    const b = buildBundle(inputs([]), { now: NOW });
    expect(b.allTokens).toBe(0);
    expect(b.feats).toMatchObject({ streakDays: 0, approvals: 0, agents: 0, days: 0 });
    for (const stats of [b.week, b.month, b.all]) {
      expect(stats.turns).toBe(0);
      expect(stats.tokens).toBeNull();
      expect(stats.topAgent).toBeNull();
      expect(stats.tests).toBeNull();
      expect(stats.beans).toBeNull();
      expect(stats.activity).toEqual([]);
    }
    expect(b.generatedAt).toBe(NOW);
  });

  it('turns that are still running do not count yet', () => {
    const stats = buildWrapped(inputs([turn({ outcome: 'running', endedAt: undefined })]), 'week', {
      now: NOW,
    });
    expect(stats.turns).toBe(0);
  });
});

describe('what a period adds up', () => {
  const rows = [
    turn({
      agentId: 'scout',
      endedAt: at(23, 9),
      usage: u(100, 900, 9000, 1000),
      approvals: 2,
      testRuns: 2,
      failedTestRuns: 1,
      files: ['a.ts', 'b.ts'],
    }),
    turn({
      agentId: 'scout',
      endedAt: at(23, 10),
      usage: u(50, 450, 4000, 500),
      approvals: 1,
      testRuns: 1,
      files: ['a.ts', 'c.ts'],
    }),
    turn({
      agentId: 'pip',
      agentName: 'Pip',
      roomId: 'room-b',
      endedAt: at(24, 14),
      usage: u(10, 90, 900, 100),
      durationMs: 120_000,
      files: ['a.ts'],
    }),
  ];

  it('totals tokens with input, output and cache apart', () => {
    const s = buildWrapped(inputs(rows), 'week', { now: NOW });
    expect(s.tokens).toEqual({
      total: 1000 + 900 + 9000 + 100 + 500 + 450 + 4000 + 50 + 100 + 90 + 900 + 10,
      input: 100 + 1000 + 50 + 500 + 10 + 100,
      output: 900 + 450 + 90,
      cacheRead: 9000 + 4000 + 900,
      measured: 3,
      turns: 3,
    });
  });

  it('counts turns, agent time, agents, projects, approvals and tests', () => {
    const s = buildWrapped(inputs(rows), 'week', { now: NOW });
    expect(s.turns).toBe(3);
    expect(s.agentMs).toBe(5 * 60_000 * 2 + 120_000);
    expect(s.agents).toBe(2);
    expect(s.projects).toBe(2);
    expect(s.approvals).toBe(3);
    expect(s.tests).toEqual({ runs: 3, passed: 2, failed: 1 });
  });

  it('counts a changed file once per project, however many turns touched it', () => {
    const s = buildWrapped(inputs(rows), 'week', { now: NOW });
    // room-a: a, b, c; room-b: a
    expect(s.files).toBe(4);
  });

  it('finds the busiest day, the busiest hour, the streak and the top agent', () => {
    const more = [
      ...rows,
      turn({ agentId: 'scout', endedAt: at(25, 11), startedAt: at(25, 10, 50) }),
      turn({ agentId: 'scout', endedAt: at(26, 11), startedAt: at(26, 10, 40) }),
    ];
    const s = buildWrapped(inputs(more), 'week', { now: NOW });
    expect(s.busiestDay).toEqual({ day: '2026-11-23', turns: 2 });
    // 9:55, 9:55 (the two default turns start five minutes before they end at 9 and 10)... counted
    // by start hour
    expect(s.busiestHour?.turns).toBeGreaterThanOrEqual(2);
    expect(s.streakDays).toBe(4);
    expect(s.daysActive).toBe(4);
    expect(s.topAgent).toMatchObject({
      agentId: 'scout',
      name: 'Scout',
      turns: 4,
      terminal: false,
    });
  });

  it('a single active day has no busiest day and no streak', () => {
    const s = buildWrapped(inputs([turn(), turn()]), 'week', { now: NOW });
    expect(s.busiestDay).toBeNull();
    expect(s.streakDays).toBe(0);
    expect(s.daysActive).toBe(1);
  });

  it('breaks a tie for the top agent by tokens, then by name', () => {
    const s = buildWrapped(
      inputs([
        turn({ agentId: 'a', agentName: 'Zed', usage: u(1, 1) }),
        turn({ agentId: 'b', agentName: 'Amy', usage: u(100, 100) }),
      ]),
      'week',
      { now: NOW },
    );
    expect(s.topAgent?.name).toBe('Amy');
    const t = buildWrapped(
      inputs([turn({ agentId: 'a', agentName: 'Zed' }), turn({ agentId: 'b', agentName: 'Amy' })]),
      'week',
      { now: NOW },
    );
    expect(t.topAgent?.name).toBe('Amy');
  });

  it('an agent that was renamed shows its newest name', () => {
    const s = buildWrapped(
      inputs([
        turn({ agentName: 'Old', endedAt: at(23, 9) }),
        turn({ agentName: 'New', endedAt: at(24, 9) }),
      ]),
      'week',
      { now: NOW },
    );
    expect(s.topAgent?.name).toBe('New');
  });

  it('a room filter keeps that room only, and drops the Beans that are not about a room', () => {
    const all = buildWrapped(
      inputs(rows, {
        beansByDay: { '2026-11-23': 30 },
        roomLevels: { 'room-a': 4, 'room-b': 1 },
        achievementTimes: [at(23, 9)],
      }),
      'week',
      { now: NOW },
    );
    expect(all.beans).toBe(30);
    expect(all.achievements).toBe(1);
    expect(all.roomLevel).toBe(4);
    const only = buildWrapped(
      inputs(rows, {
        beansByDay: { '2026-11-23': 30 },
        roomLevels: { 'room-a': 4, 'room-b': 1 },
        achievementTimes: [at(23, 9)],
      }),
      'week',
      { now: NOW, roomId: 'room-b' },
    );
    expect(only.turns).toBe(1);
    expect(only.agents).toBe(1);
    expect(only.beans).toBeNull();
    expect(only.achievements).toBeNull();
    expect(only.roomLevel).toBeNull(); // room-b is Level 1: the plain room is not a stat
    expect(only.roomId).toBe('room-b');
  });
});

describe('terminal sessions and turns that reported no tokens', () => {
  it('count as turns, add no tokens and leave the token total off when nothing reported', () => {
    const s = buildWrapped(
      inputs([
        turn({
          terminal: true,
          roomId: null,
          agentId: 'ext-1',
          agentName: 'Terminal . api',
          usage: undefined,
        }),
        turn({
          terminal: true,
          roomId: null,
          agentId: 'ext-1',
          agentName: 'Terminal . api',
          usage: undefined,
        }),
      ]),
      'week',
      { now: NOW },
    );
    expect(s.turns).toBe(2);
    expect(s.tokens).toBeNull();
    expect(s.projects).toBe(0);
    expect(s.topAgent).toMatchObject({ terminal: true, tokens: null });
  });

  it('a mix keeps the measured total and says how many turns reported', () => {
    const s = buildWrapped(
      inputs([turn(), turn({ usage: undefined }), turn({ usage: undefined })]),
      'week',
      { now: NOW },
    );
    expect(s.tokens?.measured).toBe(1);
    expect(s.tokens?.turns).toBe(3);
    expect(s.tokens?.total).toBe(10 + 500 + 8000 + 2000);
  });

  it("a very large total stays exact (the formatting is the card's job)", () => {
    const s = buildWrapped(
      inputs([turn({ usage: u(0, 400_000_000, 12_000_000_000, 0) })]),
      'week',
      { now: NOW },
    );
    expect(s.tokens?.total).toBe(12_400_000_000);
  });
});

describe('month and All time', () => {
  const rows = [
    turn({ endedAt: at(2, 10) }),
    turn({ endedAt: at(20, 10) }),
    turn({ endedAt: at(30, 10, 0, 9) }), // 30 October
  ];

  it('the month holds this month only', () => {
    const s = buildWrapped(inputs(rows), 'month', { now: NOW });
    expect(s.turns).toBe(2);
    expect(s.from).toBe(at(1, 0));
    expect(s.to).toBe(at(1, 0, 0, 11));
    expect(s.activity).toHaveLength(30);
    expect(s.activity.filter((d) => d.future)).toHaveLength(5); // 26 to 30 November
  });

  it('All time starts on the first recorded day and ends today', () => {
    const s = buildWrapped(inputs(rows), 'all', { now: NOW });
    expect(s.turns).toBe(3);
    expect(dayKeyOf(s.from)).toBe('2026-10-30');
    expect(s.to).toBe(at(26, 0));
    expect(s.activity.at(0)?.day).toBe('2026-10-30');
    expect(s.activity.at(-1)?.day).toBe('2026-11-25');
    expect(s.activity.some((d) => d.future)).toBe(false);
  });

  it('a long history keeps the newest 62 days on the chart', () => {
    const long = [turn({ endedAt: new Date(2026, 5, 1, 10).getTime() }), turn()];
    const s = buildWrapped(inputs(long), 'all', { now: NOW });
    expect(s.activity).toHaveLength(62);
    expect(s.activity.at(-1)?.day).toBe('2026-11-25');
  });

  it('Beans and achievements are counted over the days the card names', () => {
    const s = buildWrapped(
      inputs(rows, {
        beansByDay: { '2026-10-29': 500, '2026-10-30': 20, '2026-11-02': 15, '2026-11-26': 99 },
        achievementTimes: [at(29, 10, 0, 9), at(31, 10, 0, 9), at(5, 10)],
      }),
      'all',
      { now: NOW },
    );
    expect(s.beans).toBe(35);
    expect(s.achievements).toBe(2);
    const m = buildWrapped(
      inputs(rows, { beansByDay: { '2026-11-02': 15, '2026-10-30': 20 } }),
      'month',
      { now: NOW },
    );
    expect(m.beans).toBe(15);
  });

  it('says so when a full history has dropped the start of a month or week', () => {
    const early = at(9, 10);
    const s = buildWrapped(
      inputs([turn({ endedAt: early }), turn()], { historyFull: true }),
      'month',
      {
        now: NOW,
      },
    );
    expect(s.partial).toBe(true);
    expect(s.from).toBe(at(9, 0));
    const ok = buildWrapped(
      inputs([turn({ endedAt: at(1, 9) }), turn()], { historyFull: true }),
      'month',
      {
        now: NOW,
      },
    );
    expect(ok.partial).toBe(false);
    // a history that is not full has dropped nothing
    const notFull = buildWrapped(
      inputs([turn({ endedAt: early })], { historyFull: false }),
      'month',
      {
        now: NOW,
      },
    );
    expect(notFull.partial).toBe(false);
    expect(notFull.from).toBe(at(1, 0));
  });
});

describe('small helpers', () => {
  it('turnTime is the end, else the start', () => {
    expect(turnTime({ startedAt: 5, endedAt: 9 })).toBe(9);
    expect(turnTime({ startedAt: 5 })).toBe(5);
  });

  it('localMidnight steps by calendar days', () => {
    expect(localMidnight(at(23, 18), 1)).toBe(at(24, 0));
    expect(localMidnight(at(1, 3), -1)).toBe(new Date(2026, 9, 31).getTime());
  });
});
