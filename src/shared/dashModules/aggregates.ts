// The numbers behind the Modules view's charts

import { localDayStart } from '../tokenStats';
import type { ModulePeriod } from './prefs';
import { finishedAt, outcomeClass, type ModTurn, type OutcomeClass } from './turns';

export interface Bucket {
  /** Local time the bucket starts (inclusive) and ends (exclusive) */
  start: number;
  end: number;
  /** The tick text: "09" (an hour), "Mon" (a day of the week), "23" (a day of the month) */
  label: string;
  future: boolean;
}

export interface PeriodSpec {
  period: ModulePeriod;
  unit: 'hour' | 'day';
  /** the window, `from` inclusive and `to` exclusive */
  from: number;
  to: number;
  buckets: Bucket[];
  prevFrom: number;
  prevTo: number;
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const HOUR_MS = 3_600_000;

const two = (n: number): string => String(n).padStart(2, '0');

export function periodSpec(period: ModulePeriod, now: number): PeriodSpec {
  if (period === 'day') {
    const from = localDayStart(now);
    const to = localDayStart(now, -1);
    const buckets: Bucket[] = [];
    // walk the day in hour steps (a day with a clock change has 23 or 25 hours)
    for (let t = from; t < to; t += HOUR_MS) {
      buckets.push({
        start: t,
        end: Math.min(to, t + HOUR_MS),
        label: two(new Date(t).getHours()),
        future: t > now,
      });
    }
    return {
      period,
      unit: 'hour',
      from,
      to,
      buckets,
      prevFrom: localDayStart(now, 1),
      prevTo: from,
    };
  }
  const days = period === 'week' ? 7 : 30;
  const buckets: Bucket[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const start = localDayStart(now, back);
    const d = new Date(start);
    buckets.push({
      start,
      end: localDayStart(now, back - 1),
      label: period === 'week' ? DAY_SHORT[d.getDay()]! : String(d.getDate()),
      future: false,
    });
  }
  const from = buckets[0]!.start;
  return {
    period,
    unit: 'day',
    from,
    to: buckets[buckets.length - 1]!.end,
    buckets,
    prevFrom: localDayStart(now, days * 2 - 1),
    prevTo: from,
  };
}

// The bucket a time falls in (binary search; buckets are in order), or -1 when it is outside the
// window.
export function bucketIndex(buckets: readonly Bucket[], ts: number): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = buckets[mid]!;
    if (ts < b.start) hi = mid - 1;
    else if (ts >= b.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export interface Ctx {
  now: number;
  horizon: number;
}

const prevEnd = (spec: PeriodSpec, ctx: Ctx): number =>
  Math.min(spec.prevTo, spec.prevFrom + Math.max(0, ctx.now - spec.from));

const covers = (ctx: Ctx, from: number): boolean => from >= ctx.horizon;

export function* finishedIn(
  turns: readonly ModTurn[],
  from: number,
  to: number,
): Generator<ModTurn> {
  for (const t of turns) {
    if (outcomeClass(t.outcome) === null) continue;
    const at = finishedAt(t);
    if (at >= from && at < to) yield t;
  }
}

export interface ThroughputBucket extends Bucket {
  ok: number;
  error: number;
  stopped: number;
  total: number;
}

export interface Throughput {
  buckets: ThroughputBucket[];
  total: number;
  ok: number;
  error: number;
  stopped: number;
  /** the most turns in one bucket (for the axis) */
  peak: number;
  previous: number | null;
}

export function throughput(turns: readonly ModTurn[], spec: PeriodSpec, ctx: Ctx): Throughput {
  const buckets: ThroughputBucket[] = spec.buckets.map((b) => ({
    ...b,
    ok: 0,
    error: 0,
    stopped: 0,
    total: 0,
  }));
  const sum: Record<OutcomeClass, number> = { ok: 0, error: 0, stopped: 0 };
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    const cls = outcomeClass(t.outcome)!;
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i < 0) continue;
    const b = buckets[i]!;
    b[cls] += 1;
    b.total += 1;
    sum[cls] += 1;
  }
  const previous = covers(ctx, spec.prevFrom)
    ? [...finishedIn(turns, spec.prevFrom, prevEnd(spec, ctx))].length
    : null;
  return {
    buckets,
    total: sum.ok + sum.error + sum.stopped,
    ...sum,
    peak: buckets.reduce((m, b) => Math.max(m, b.total), 0),
    previous,
  };
}

export interface TokenPoint extends Bucket {
  // New input and cache writes (the part billed at full price).
  fresh: number;
  output: number;
  /** read back from the cache */
  cached: number;
  /** Turns of the bucket, and how many of them reported tokens */
  turns: number;
  measured: number;
}

export interface TokenSeries {
  buckets: TokenPoint[];
  fresh: number;
  output: number;
  cached: number;
  /** Fresh + output + cached, or null when no turn of the window reported any */
  total: number | null;
  turns: number;
  measured: number;
  /** The tallest bucket (for the axis) */
  peak: number;
  previous: number | null;
}

export const tokensOf = (t: Pick<ModTurn, 'usage'>): number | null =>
  t.usage ? t.usage.input + t.usage.cacheWrite + t.usage.cacheRead + t.usage.output : null;

export function tokenSeries(turns: readonly ModTurn[], spec: PeriodSpec, ctx: Ctx): TokenSeries {
  const buckets: TokenPoint[] = spec.buckets.map((b) => ({
    ...b,
    fresh: 0,
    output: 0,
    cached: 0,
    turns: 0,
    measured: 0,
  }));
  let fresh = 0;
  let output = 0;
  let cached = 0;
  let measured = 0;
  let count = 0;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i < 0) continue;
    const b = buckets[i]!;
    b.turns += 1;
    count += 1;
    const u = t.usage;
    if (!u) continue;
    b.measured += 1;
    measured += 1;
    b.fresh += u.input + u.cacheWrite;
    b.output += u.output;
    b.cached += u.cacheRead;
    fresh += u.input + u.cacheWrite;
    output += u.output;
    cached += u.cacheRead;
  }
  let previous: number | null = null;
  if (covers(ctx, spec.prevFrom)) {
    let prev = 0;
    let any = false;
    for (const t of finishedIn(turns, spec.prevFrom, prevEnd(spec, ctx))) {
      const n = tokensOf(t);
      if (n === null) continue;
      any = true;
      prev += n;
    }
    previous = any ? prev : null;
  }
  return {
    buckets,
    fresh,
    output,
    cached,
    total: measured > 0 ? fresh + output + cached : null,
    turns: count,
    measured,
    peak: buckets.reduce((m, b) => Math.max(m, b.fresh + b.output + b.cached), 0),
    previous,
  };
}

export interface Leader {
  id: string;
  name: string;
  turns: number;
  measured: number;
  tokens: number | null;
}

export function leaders(
  turns: readonly ModTurn[],
  spec: PeriodSpec,
  groupOf: (t: ModTurn) => { id: string; name: string },
  limit = 6,
): Leader[] {
  const map = new Map<string, Leader>();
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    const g = groupOf(t);
    let row = map.get(g.id);
    if (!row) {
      row = { id: g.id, name: g.name, turns: 0, measured: 0, tokens: null };
      map.set(g.id, row);
    }
    row.turns += 1;
    const n = tokensOf(t);
    if (n === null) continue;
    row.measured += 1;
    row.tokens = (row.tokens ?? 0) + n;
  }
  return [...map.values()]
    .sort((a, b) => {
      if ((a.tokens === null) !== (b.tokens === null)) return a.tokens === null ? 1 : -1;
      return (b.tokens ?? 0) - (a.tokens ?? 0) || b.turns - a.turns || a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}

export const DURATION_EDGES: readonly number[] = [
  15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 1_200_000, 1_800_000, 3_600_000, 7_200_000,
];

export interface DurationBin {
  from: number;
  to: number;
  count: number;
}

export interface Durations {
  /** Finished turns with a measurable length */
  count: number;
  p50: number | null;
  p90: number | null;
  p99: number | null;
  max: number | null;
  bins: DurationBin[];
  /** The longest turns that can be opened in the Run view (the history rows: they have a title) */
  slowest: ModTurn[];
  medianByBucket: (number | null)[];
  p90ByBucket: (number | null)[];
}

// The value at percentile p (0..1) of an ascending list: nearest rank, so it is a length a turn
// really had
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length)));
  return sorted[rank - 1]!;
}

export function durations(
  turns: readonly ModTurn[],
  spec: PeriodSpec,
  slowestCount = 5,
): Durations {
  const all: number[] = [];
  const perBucket: number[][] = spec.buckets.map(() => []);
  const titled: ModTurn[] = [];
  const bins: DurationBin[] = [];
  let lower = 0;
  for (const edge of DURATION_EDGES) {
    bins.push({ from: lower, to: edge, count: 0 });
    lower = edge;
  }
  bins.push({ from: lower, to: Infinity, count: 0 });
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    if (t.durationMs <= 0) continue;
    all.push(t.durationMs);
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i >= 0) perBucket[i]!.push(t.durationMs);
    const bin = bins.find((b) => t.durationMs >= b.from && t.durationMs < b.to);
    if (bin) bin.count += 1;
    if (t.title !== undefined) titled.push(t);
  }
  all.sort((a, b) => a - b);
  for (const list of perBucket) list.sort((a, b) => a - b);
  titled.sort((a, b) => b.durationMs - a.durationMs || b.startedAt - a.startedAt);
  return {
    count: all.length,
    p50: percentile(all, 0.5),
    p90: percentile(all, 0.9),
    p99: percentile(all, 0.99),
    max: all.length > 0 ? all[all.length - 1]! : null,
    bins,
    slowest: titled.slice(0, slowestCount),
    medianByBucket: perBucket.map((list) => percentile(list, 0.5)),
    p90ByBucket: perBucket.map((list) => percentile(list, 0.9)),
  };
}

export function binPosition(bins: readonly DurationBin[], ms: number): number {
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i]!;
    if (ms < b.to) return Number.isFinite(b.to) ? i + (ms - b.from) / (b.to - b.from) : i + 0.5;
  }
  return bins.length - 0.5;
}

export interface QualityBucket extends Bucket {
  passed: number;
  failed: number;
}

export interface Quality {
  buckets: QualityBucket[];
  // Test commands that finished in the window, and how many of them failed.
  runs: number;
  failedRuns: number;
  failureRate: number | null;
  // Finished turns, and how many of them failed (an error, or Crew closed mid-turn).
  turns: number;
  errorTurns: number;
  errorRate: number | null;
  rateByBucket: (number | null)[];
  // The newest turns that went wrong (they can be opened in the Run view when they have a title).
  recentErrors: ModTurn[];
  peak: number;
}

export function quality(turns: readonly ModTurn[], spec: PeriodSpec, errorCount = 6): Quality {
  const buckets: QualityBucket[] = spec.buckets.map((b) => ({ ...b, passed: 0, failed: 0 }));
  let runs = 0;
  let failedRuns = 0;
  let count = 0;
  let errorTurns = 0;
  const errors: ModTurn[] = [];
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    count += 1;
    const cls = outcomeClass(t.outcome);
    if (cls === 'error') {
      errorTurns += 1;
      errors.push(t);
    }
    if (t.testRuns <= 0) continue;
    const failed = Math.min(t.testRuns, Math.max(0, t.failedTestRuns));
    runs += t.testRuns;
    failedRuns += failed;
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i < 0) continue;
    buckets[i]!.passed += t.testRuns - failed;
    buckets[i]!.failed += failed;
  }
  errors.sort((a, b) => finishedAt(b) - finishedAt(a));
  return {
    buckets,
    runs,
    failedRuns,
    failureRate: runs > 0 ? failedRuns / runs : null,
    turns: count,
    errorTurns,
    errorRate: count > 0 ? errorTurns / count : null,
    rateByBucket: buckets.map((b) =>
      b.passed + b.failed > 0 ? b.failed / (b.passed + b.failed) : null,
    ),
    recentErrors: errors.slice(0, errorCount),
    peak: buckets.reduce((m, b) => Math.max(m, b.passed + b.failed), 0),
  };
}

export const HEAT_ROWS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface Heatmap {
  cells: number[][];
  max: number;
  total: number;
  busiest: { row: number; hour: number; count: number } | null;
}

export const heatPeriod = (period: ModulePeriod): ModulePeriod =>
  period === 'day' ? 'week' : period;

export function heatmap(turns: readonly ModTurn[], spec: PeriodSpec): Heatmap {
  const cells = HEAT_ROWS.map(() => new Array<number>(24).fill(0));
  let max = 0;
  let total = 0;
  let busiest: Heatmap['busiest'] = null;
  for (const t of turns) {
    if (t.startedAt < spec.from || t.startedAt >= spec.to) continue;
    const d = new Date(t.startedAt);
    const row = (d.getDay() + 6) % 7;
    const hour = d.getHours();
    const line = cells[row]!;
    const n = (line[hour] = line[hour]! + 1);
    total += 1;
    if (n > max) {
      max = n;
      busiest = { row, hour, count: n };
    }
  }
  return { cells, max, total, busiest };
}

export interface HeatInsights {
  busiestDay: { row: number; turns: number } | null;
  busiestHour: { hour: number; turns: number } | null;
  weekendShare: number | null;
}

export function heatInsights(heat: Heatmap): HeatInsights {
  if (heat.total === 0) return { busiestDay: null, busiestHour: null, weekendShare: null };
  const days = heat.cells.map((row) => row.reduce((a, b) => a + b, 0));
  const hours = Array.from({ length: 24 }, (_, h) => heat.cells.reduce((a, row) => a + row[h]!, 0));
  const day = days.reduce((best, n, i) => (n > days[best]! ? i : best), 0);
  const hour = hours.reduce((best, n, i) => (n > hours[best]! ? i : best), 0);
  return {
    busiestDay: { row: day, turns: days[day]! },
    busiestHour: { hour, turns: hours[hour]! },
    weekendShare: ((days[5] ?? 0) + (days[6] ?? 0)) / heat.total,
  };
}

export interface GroupStats {
  turnsToday: number;
  turnsPeriod: number;
  // Tokens of today's turns, or null when none of them reported any.
  tokensToday: number | null;
  lastEndedAt: number | null;
  /** Agents whose latest test run failed (the history rows know; an archived turn has no verdict) */
  failingTests: number;
  /** Turns finished per day over the last 14 days, oldest first */
  spark: number[];
}

export const SPARK_DAYS = 14;

export function groupStats(
  turns: readonly ModTurn[],
  groupOf: (t: ModTurn) => string,
  spec: PeriodSpec,
  now: number,
): Map<string, GroupStats> {
  const todayStart = localDayStart(now);
  const sparkFrom = localDayStart(now, SPARK_DAYS - 1);
  const out = new Map<string, GroupStats>();
  const latestTested = new Map<string, { at: number; failed: boolean; group: string }>();
  const get = (id: string): GroupStats => {
    let s = out.get(id);
    if (!s) {
      s = {
        turnsToday: 0,
        turnsPeriod: 0,
        tokensToday: null,
        lastEndedAt: null,
        failingTests: 0,
        spark: new Array<number>(SPARK_DAYS).fill(0),
      };
      out.set(id, s);
    }
    return s;
  };
  for (const t of turns) {
    if (outcomeClass(t.outcome) === null) continue;
    const at = finishedAt(t);
    const group = groupOf(t);
    const s = get(group);
    if (s.lastEndedAt === null || at > s.lastEndedAt) s.lastEndedAt = at;
    if (at >= spec.from && at < spec.to) s.turnsPeriod += 1;
    if (at >= todayStart) {
      s.turnsToday += 1;
      const n = tokensOf(t);
      if (n !== null) s.tokensToday = (s.tokensToday ?? 0) + n;
    }
    if (at >= sparkFrom) {
      const day = Math.min(SPARK_DAYS - 1, Math.max(0, SPARK_DAYS - 1 - daysBack(now, at)));
      s.spark[day] = s.spark[day]! + 1;
    }
    if (t.testsLast !== undefined) {
      const had = latestTested.get(t.agentId);
      if (!had || at > had.at)
        latestTested.set(t.agentId, { at, failed: t.testsLast === 'failed', group });
    }
  }
  for (const v of latestTested.values()) if (v.failed) get(v.group).failingTests += 1;
  return out;
}

export function daysBack(now: number, ts: number): number {
  const a = localDayStart(now);
  const b = localDayStart(ts);
  return Math.round((a - b) / 86_400_000);
}

export interface Change {
  // (now - before) / before, or null when there is nothing to compare with (no earlier figure, or
  // it was 0).
  pct: number | null;
  dir: 'up' | 'down' | 'flat' | null;
}

export function change(now: number, before: number | null): Change {
  if (before === null || before <= 0) return { pct: null, dir: null };
  const pct = (now - before) / before;
  return { pct, dir: Math.abs(pct) < 0.005 ? 'flat' : pct > 0 ? 'up' : 'down' };
}

export interface ModuleStats {
  spec: PeriodSpec;
  heatSpec: PeriodSpec;
  throughput: Throughput;
  tokens: TokenSeries;
  durations: Durations;
  quality: Quality;
  heat: Heatmap;
  /** finished turns in the list at all (any period): 0 = nothing to chart yet */
  turnsEver: number;
  /** Any turn in the list reported tokens / ran a test command */
  anyTokens: boolean;
  anyTests: boolean;
}

export function buildStats(turns: readonly ModTurn[], period: ModulePeriod, ctx: Ctx): ModuleStats {
  const spec = periodSpec(period, ctx.now);
  const heatSpec = periodSpec(heatPeriod(period), ctx.now);
  let turnsEver = 0;
  let anyTokens = false;
  let anyTests = false;
  for (const t of turns) {
    if (outcomeClass(t.outcome) === null) continue;
    turnsEver += 1;
    if (t.usage) anyTokens = true;
    if (t.testRuns > 0) anyTests = true;
  }
  return {
    spec,
    heatSpec,
    throughput: throughput(turns, spec, ctx),
    tokens: tokenSeries(turns, spec, ctx),
    durations: durations(turns, spec),
    quality: quality(turns, spec),
    heat: heatmap(turns, heatSpec),
    turnsEver,
    anyTokens,
    anyTests,
  };
}
