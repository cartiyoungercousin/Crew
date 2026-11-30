import { describe, expect, it } from 'vitest';
import {
  DURATION_EDGES,
  HEAT_ROWS,
  binPosition,
  bucketIndex,
  buildStats,
  change,
  durations,
  groupStats,
  heatInsights,
  heatmap,
  leaders,
  percentile,
  periodSpec,
  quality,
  throughput,
  tokenSeries,
  type Ctx,
} from './aggregates';
import type { ModTurn } from './turns';

// Monday 23 November 2026, 15:30 local
const NOW = new Date(2026, 10, 23, 15, 30).getTime();
const at = (daysBack: number, hour: number, minute = 0): number =>
  new Date(2026, 10, 23 - daysBack, hour, minute).getTime();
const CTX: Ctx = { now: NOW, horizon: 0 };

let seq = 0;
function turn(over: Partial<ModTurn> & { end: number }): ModTurn {
  const { end, ...rest } = over;
  const durationMs = rest.durationMs ?? 120_000;
  seq += 1;
  return {
    key: `a\u0000t${seq}`,
    agentId: 'a',
    turnId: `t${seq}`,
    agentName: 'Scout',
    roomId: 'r1',
    terminal: false,
    startedAt: end - durationMs,
    endedAt: end,
    outcome: 'done',
    durationMs,
    testRuns: 0,
    failedTestRuns: 0,
    files: 0,
    ...rest,
  };
}

describe('periodSpec', () => {
  it('today is 24 hour buckets from local midnight, and the hours to come are marked', () => {
    const spec = periodSpec('day', NOW);
    expect(spec.unit).toBe('hour');
    expect(spec.buckets).toHaveLength(24);
    expect(spec.from).toBe(at(0, 0));
    expect(spec.buckets[0]!.label).toBe('00');
    expect(spec.buckets[15]!.future).toBe(false); // 15:00 is the hour we are in
    expect(spec.buckets[16]!.future).toBe(true);
    expect(spec.to).toBe(new Date(2026, 10, 24).getTime());
    expect(spec.prevFrom).toBe(at(1, 0));
    expect(spec.prevTo).toBe(spec.from);
  });

  it('a week is seven local days ending today, labelled by weekday', () => {
    const spec = periodSpec('week', NOW);
    expect(spec.buckets.map((b) => b.label)).toEqual([
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
      'Mon',
    ]);
    expect(spec.from).toBe(at(6, 0));
    expect(spec.to).toBe(new Date(2026, 10, 24).getTime());
    expect(spec.prevFrom).toBe(at(13, 0));
    expect(spec.prevTo).toBe(spec.from);
  });

  it('a month is thirty days, labelled by day of the month, with no gaps between buckets', () => {
    const spec = periodSpec('month', NOW);
    expect(spec.buckets).toHaveLength(30);
    expect(spec.buckets.at(-1)!.label).toBe('23');
    for (let i = 1; i < spec.buckets.length; i++) {
      expect(spec.buckets[i]!.start).toBe(spec.buckets[i - 1]!.end);
    }
  });

  it('finds the bucket of a time, and says -1 outside the window', () => {
    const spec = periodSpec('week', NOW);
    expect(bucketIndex(spec.buckets, at(0, 9))).toBe(6);
    expect(bucketIndex(spec.buckets, at(6, 0))).toBe(0);
    expect(bucketIndex(spec.buckets, at(7, 23))).toBe(-1);
    expect(bucketIndex(spec.buckets, new Date(2026, 10, 24).getTime())).toBe(-1);
  });
});

describe('throughput', () => {
  const spec = periodSpec('week', NOW);
  const turns: ModTurn[] = [
    turn({ end: at(0, 9) }),
    turn({ end: at(0, 10), outcome: 'error' }),
    turn({ end: at(0, 11), outcome: 'stopped' }),
    turn({ end: at(0, 12), outcome: 'denied' }),
    turn({ end: at(0, 12), outcome: 'interrupted' }),
    turn({ end: at(2, 14) }),
    turn({ end: at(9, 14) }), // before the week: only the "previous" count sees it
    turn({ end: at(0, 15), outcome: 'running', endedAt: undefined } as never),
  ];

  it('counts finished turns by the day they ended and splits them by outcome', () => {
    const t = throughput(turns, spec, CTX);
    expect(t.total).toBe(6);
    expect(t.ok).toBe(2);
    expect(t.error).toBe(2);
    expect(t.stopped).toBe(2);
    expect(t.buckets[6]).toMatchObject({ ok: 1, error: 2, stopped: 2, total: 5 });
    expect(t.buckets[4]!.total).toBe(1);
    expect(t.peak).toBe(5);
  });

  it('does not count a turn that is still running', () => {
    expect(throughput(turns, spec, CTX).total).toBe(6);
  });

  it('counts the turns of the period before, and says null when the history does not reach back that far', () => {
    expect(throughput(turns, spec, CTX).previous).toBe(1);
    expect(throughput(turns, spec, { now: NOW, horizon: at(8, 0) }).previous).toBeNull();
  });

  it('files an hour of today under that hour', () => {
    const day = periodSpec('day', NOW);
    const t = throughput(turns, day, CTX);
    expect(t.buckets[9]!.ok).toBe(1);
    expect(t.buckets[12]!.total).toBe(2);
    expect(t.total).toBe(5);
  });
});

describe('tokens', () => {
  const spec = periodSpec('week', NOW);
  const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
    input,
    output,
    cacheRead,
    cacheWrite,
  });

  it('stacks new input (input plus cache writes), output and cached reads, and counts what reported', () => {
    const s = tokenSeries(
      [
        turn({ end: at(0, 9), usage: usage(100, 50, 1000, 20) }),
        turn({ end: at(0, 10) }),
        turn({ end: at(1, 10), usage: usage(10, 5) }),
      ],
      spec,
      CTX,
    );
    expect(s.total).toBe(100 + 20 + 50 + 1000 + 15);
    expect(s.measured).toBe(2);
    expect(s.turns).toBe(3);
    expect(s.buckets[6]).toMatchObject({
      fresh: 120,
      output: 50,
      cached: 1000,
      turns: 2,
      measured: 1,
    });
    expect(s.peak).toBe(1170);
  });

  it('has a null total (never 0) when no turn reported anything', () => {
    const s = tokenSeries([turn({ end: at(0, 9) }), turn({ end: at(0, 10) })], spec, CTX);
    expect(s.total).toBeNull();
    expect(s.measured).toBe(0);
    expect(s.turns).toBe(2);
  });

  it('compares with the period before only when it has tokens to compare with', () => {
    const none = tokenSeries([turn({ end: at(0, 9), usage: usage(1, 1) })], spec, CTX);
    expect(none.previous).toBeNull();
    const some = tokenSeries(
      [turn({ end: at(0, 9), usage: usage(1, 1) }), turn({ end: at(9, 9), usage: usage(5, 5) })],
      spec,
      CTX,
    );
    expect(some.previous).toBe(10);
  });

  it('ranks agents by tokens, with the ones that reported none last (a dash, not a zero)', () => {
    const list = [
      turn({ end: at(0, 9), agentId: 'a', agentName: 'Scout', usage: usage(10, 10) }),
      turn({ end: at(0, 10), agentId: 'b', agentName: 'Bo', usage: usage(100, 100) }),
      turn({ end: at(0, 11), agentId: 'c', agentName: 'Term' }),
      turn({ end: at(0, 12), agentId: 'c', agentName: 'Term' }),
    ];
    const rows = leaders(list, spec, (t) => ({ id: t.agentId, name: t.agentName }));
    expect(rows.map((r) => r.name)).toEqual(['Bo', 'Scout', 'Term']);
    expect(rows[2]).toMatchObject({ tokens: null, turns: 2, measured: 0 });
    expect(rows[0]!.tokens).toBe(200);
  });

  it('cuts the leaderboard at its limit', () => {
    const list = Array.from({ length: 10 }, (_, i) =>
      turn({ end: at(0, 9), agentId: `a${i}`, agentName: `A${i}`, usage: usage(i + 1, 0) }),
    );
    expect(leaders(list, spec, (t) => ({ id: t.agentId, name: t.agentName }), 4)).toHaveLength(4);
  });
});

describe('durations', () => {
  const spec = periodSpec('week', NOW);

  it('uses nearest-rank percentiles, so every figure is a length a turn really had', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(sorted, 0.5)).toBe(5);
    expect(percentile(sorted, 0.9)).toBe(9);
    expect(percentile(sorted, 0.99)).toBe(10);
    expect(percentile([], 0.5)).toBeNull();
  });

  it('bins lengths on the fixed edges and keeps the slowest turns that have a title', () => {
    const list = [
      turn({ end: at(0, 9), durationMs: 10_000 }),
      turn({ end: at(0, 10), durationMs: 45_000 }),
      turn({ end: at(0, 11), durationMs: 90_000 }),
      turn({ end: at(0, 12), durationMs: 4_000_000, title: 'Rebuild the index' }),
      turn({ end: at(0, 13), durationMs: 9_000_000 }),
    ];
    const d = durations(list, spec);
    expect(d.count).toBe(5);
    expect(d.bins).toHaveLength(DURATION_EDGES.length + 1);
    expect(d.bins[0]!.count).toBe(1);
    expect(d.bins[2]!.count).toBe(1); // 30 s to 1 m
    expect(d.bins.at(-1)!.count).toBe(1); // 2 h and more
    expect(d.bins.reduce((n, b) => n + b.count, 0)).toBe(5);
    expect(d.max).toBe(9_000_000);
    expect(d.slowest.map((t) => t.title)).toEqual(['Rebuild the index']);
  });

  it('has no figures for an empty window', () => {
    const d = durations([], spec);
    expect(d).toMatchObject({ count: 0, p50: null, p90: null, max: null });
  });
});

describe('binPosition', () => {
  it('puts a length in its bin and how far through it, and the open last bin in its middle', () => {
    const bins = durations([], periodSpec('week', NOW)).bins;
    expect(binPosition(bins, 0)).toBe(0);
    expect(binPosition(bins, 7_500)).toBeCloseTo(0.5);
    expect(binPosition(bins, 15_000)).toBeCloseTo(1);
    expect(binPosition(bins, 45_000)).toBeCloseTo(2.5);
    expect(binPosition(bins, 9_000_000)).toBe(bins.length - 0.5);
  });
});

describe('quality', () => {
  const spec = periodSpec('week', NOW);

  it('counts test runs and their failures per day, and the failure rate', () => {
    const q = quality(
      [
        turn({ end: at(0, 9), testRuns: 3, failedTestRuns: 1 }),
        turn({ end: at(1, 9), testRuns: 1, failedTestRuns: 0 }),
        turn({ end: at(1, 10) }),
      ],
      spec,
    );
    expect(q.runs).toBe(4);
    expect(q.failedRuns).toBe(1);
    expect(q.failureRate).toBeCloseTo(0.25);
    expect(q.buckets[6]).toMatchObject({ passed: 2, failed: 1 });
    expect(q.rateByBucket[6]).toBeCloseTo(1 / 3);
    expect(q.rateByBucket[0]).toBeNull();
  });

  it('has a null rate when no test command ran', () => {
    const q = quality([turn({ end: at(0, 9) })], spec);
    expect(q.failureRate).toBeNull();
    expect(q.runs).toBe(0);
  });

  it('lists the newest turns that went wrong and the share of turns that did', () => {
    const q = quality(
      [
        turn({ end: at(0, 9), outcome: 'error', title: 'Old', error: 'x' }),
        turn({ end: at(0, 14), outcome: 'interrupted', title: 'New' }),
        turn({ end: at(0, 12) }),
        turn({ end: at(0, 13), outcome: 'stopped' }),
      ],
      spec,
    );
    expect(q.errorTurns).toBe(2);
    expect(q.errorRate).toBeCloseTo(0.5);
    expect(q.recentErrors.map((t) => t.title)).toEqual(['New', 'Old']);
  });

  it('never lets failures exceed runs (a damaged row)', () => {
    const q = quality([turn({ end: at(0, 9), testRuns: 1, failedTestRuns: 5 })], spec);
    expect(q.failedRuns).toBe(1);
    expect(q.failureRate).toBe(1);
  });
});

describe('heatmap', () => {
  it('counts turns by the day of the week (Monday first) and the hour they started', () => {
    const spec = periodSpec('month', NOW);
    const list = [
      turn({ end: at(0, 10, 30), durationMs: 30 * 60_000 }), // Monday 10:00
      turn({ end: at(0, 10, 50), durationMs: 20 * 60_000 }),
      turn({ end: at(1, 15), durationMs: 60_000 }), // Sunday 14:59
      turn({ end: at(40, 15) }), // outside
    ];
    const h = heatmap(list, spec);
    expect(HEAT_ROWS[0]).toBe('Mon');
    expect(h.cells[0]![10]).toBe(2);
    expect(h.cells[6]![14]).toBe(1);
    expect(h.total).toBe(3);
    expect(h.max).toBe(2);
    expect(h.busiest).toEqual({ row: 0, hour: 10, count: 2 });
  });
});

describe('heatInsights', () => {
  it('reads the busiest weekday, the busiest hour and the weekend share off the heatmap', () => {
    const spec = periodSpec('month', NOW);
    const list = [
      turn({ end: at(0, 10, 30), durationMs: 30 * 60_000 }),
      turn({ end: at(0, 10, 50), durationMs: 20 * 60_000 }), // Mon 10:30
      turn({ end: at(0, 14, 40), durationMs: 20 * 60_000 }), // Mon 14:20
      turn({ end: at(2, 11), durationMs: 60_000 }), // Sat 10:59
    ];
    const i = heatInsights(heatmap(list, spec));
    expect(i.busiestDay).toEqual({ row: 0, turns: 3 });
    expect(i.busiestHour).toEqual({ hour: 10, turns: 3 });
    expect(i.weekendShare).toBeCloseTo(0.25);
  });

  it('has nothing to say about an empty heatmap', () => {
    expect(heatInsights(heatmap([], periodSpec('week', NOW)))).toEqual({
      busiestDay: null,
      busiestHour: null,
      weekendShare: null,
    });
  });
});

describe('groupStats', () => {
  const spec = periodSpec('week', NOW);

  it('adds up a project: turns today and in the period, tokens today, last activity, a 14 day trend', () => {
    const list = [
      turn({ end: at(0, 9), usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } }),
      turn({ end: at(0, 10) }),
      turn({ end: at(3, 10) }),
      turn({ end: at(0, 11), roomId: 'r2' }),
    ];
    const m = groupStats(list, (t) => t.roomId ?? 'none', spec, NOW);
    const r1 = m.get('r1')!;
    expect(r1.turnsToday).toBe(2);
    expect(r1.turnsPeriod).toBe(3);
    expect(r1.tokensToday).toBe(15);
    expect(r1.lastEndedAt).toBe(at(0, 10));
    expect(r1.spark).toHaveLength(14);
    expect(r1.spark[13]).toBe(2);
    expect(r1.spark[10]).toBe(1);
    expect(m.get('r2')!.tokensToday).toBeNull();
  });

  it('counts an agent whose latest test run failed, once, in its project', () => {
    const list = [
      turn({ end: at(0, 9), agentId: 'a', testsLast: 'failed', testRuns: 1, failedTestRuns: 1 }),
      turn({ end: at(0, 12), agentId: 'a', testsLast: 'passed', testRuns: 1 }), // fixed since
      turn({ end: at(0, 10), agentId: 'b', testsLast: 'failed', testRuns: 1, failedTestRuns: 1 }),
    ];
    const m = groupStats(list, () => 'r1', spec, NOW);
    expect(m.get('r1')!.failingTests).toBe(1);
  });
});

describe('change', () => {
  it('compares with the period before, and says nothing when there is nothing to compare with', () => {
    expect(change(15, 10)).toEqual({ pct: 0.5, dir: 'up' });
    expect(change(5, 10)).toEqual({ pct: -0.5, dir: 'down' });
    expect(change(10, 10).dir).toBe('flat');
    expect(change(5, null)).toEqual({ pct: null, dir: null });
    expect(change(5, 0)).toEqual({ pct: null, dir: null });
  });
});

describe('buildStats', () => {
  it('reads "today" heatmaps over the last 7 days and flags what the list holds', () => {
    const list = [
      turn({
        end: at(0, 9),
        testRuns: 1,
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
      }),
    ];
    const s = buildStats(list, 'day', CTX);
    expect(s.spec.period).toBe('day');
    expect(s.heatSpec.period).toBe('week');
    expect(s.turnsEver).toBe(1);
    expect(s.anyTokens).toBe(true);
    expect(s.anyTests).toBe(true);
    const empty = buildStats([], 'week', CTX);
    expect(empty.turnsEver).toBe(0);
    expect(empty.anyTokens).toBe(false);
  });

  it('stays fast with thousands of turns (a large project: one pass per figure)', () => {
    const list: ModTurn[] = [];
    for (let i = 0; i < 6000; i++) {
      list.push(
        turn({
          end: NOW - (i % (30 * 24)) * 3_600_000 - (i % 17) * 60_000,
          agentId: `a${i % 32}`,
          agentName: `Agent ${i % 32}`,
          durationMs: 30_000 + ((i * 7919) % 1_800_000),
          testRuns: i % 3,
          failedTestRuns: i % 11 === 0 ? 1 : 0,
          outcome: i % 13 === 0 ? 'error' : 'done',
          usage:
            i % 4 === 0 ? undefined : { input: 100, output: 50, cacheRead: 500, cacheWrite: 10 },
        }),
      );
    }
    const t0 = performance.now();
    for (const period of ['day', 'week', 'month'] as const) {
      const s = buildStats(list, period, { now: NOW, horizon: 0 });
      expect(s.throughput.total).toBeGreaterThan(0);
    }
    expect(performance.now() - t0).toBeLessThan(400);
  });
});
