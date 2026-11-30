// Crew Wrapped's model

import { tokenTotal } from '../tokenStats';
import {
  dayKeyOf,
  dayKeysBetween,
  dayNumberOfKey,
  localMidnight,
  longestRun,
  periodBounds,
} from './periods';
import {
  WRAPPED_PERIODS,
  type WrappedBundle,
  type WrappedInputs,
  type WrappedOptions,
  type WrappedPeriod,
  type WrappedStats,
  type WrappedTokens,
  type WrappedTurnRow,
} from './types';

// the most bars the daily chart ever has (All time past this keeps the newest days).
export const MAX_ACTIVITY_DAYS = 62;

export const turnTime = (t: Pick<WrappedTurnRow, 'startedAt' | 'endedAt'>): number =>
  t.endedAt ?? t.startedAt;

const safeMs = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

function emptyStats(
  period: WrappedPeriod,
  roomId: string | null,
  from: number,
  to: number,
  partial: boolean,
): WrappedStats {
  return {
    period,
    roomId,
    from,
    to,
    partial,
    turns: 0,
    tokens: null,
    agentMs: 0,
    agents: 0,
    projects: 0,
    files: 0,
    tests: null,
    approvals: 0,
    busiestDay: null,
    busiestHour: null,
    streakDays: 0,
    daysActive: 0,
    topAgent: null,
    activity: [],
    beans: null,
    achievements: null,
    roomLevel: null,
  };
}

export function buildWrapped(
  inputs: WrappedInputs,
  period: WrappedPeriod,
  options: WrappedOptions,
): WrappedStats {
  const { now } = options;
  const roomId = options.roomId ?? null;
  const bounds = periodBounds(period, now, options.weekStartsOn ?? 1);
  const today = localMidnight(now);

  // Turns that are over (a running turn has nothing to count yet, and shows up when it ends).
  const finished = inputs.turns.filter((t) => t.outcome !== 'running');
  const earliestRecorded = finished.reduce(
    (m, t) => Math.min(m, turnTime(t)),
    Number.POSITIVE_INFINITY,
  );
  const scoped = roomId === null ? finished : finished.filter((t) => t.roomId === roomId);

  let from = bounds.from;
  let partial = false;
  if (period === 'all') {
    const first = scoped.reduce((m, t) => Math.min(m, turnTime(t)), Number.POSITIVE_INFINITY);
    from = Number.isFinite(first) ? localMidnight(first) : today;
    partial = inputs.historyFull;
  } else if (
    inputs.historyFull &&
    Number.isFinite(earliestRecorded) &&
    localMidnight(earliestRecorded) > bounds.from
  ) {
    // the history has dropped the start of this period: say so, and name the days it does cover
    from = localMidnight(earliestRecorded);
    partial = true;
  }
  const to = bounds.to;

  const rows = scoped.filter((t) => turnTime(t) >= from && turnTime(t) < to);
  const base = emptyStats(period, roomId, from, to, partial);
  if (rows.length === 0) return base;

  let measured = 0;
  const sums = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const t of rows) {
    if (!t.usage) continue;
    measured += 1;
    sums.input += t.usage.input;
    sums.output += t.usage.output;
    sums.cacheRead += t.usage.cacheRead;
    sums.cacheWrite += t.usage.cacheWrite;
  }
  const tokens: WrappedTokens | null =
    measured > 0
      ? {
          total: tokenTotal(sums),
          input: sums.input + sums.cacheWrite,
          output: sums.output,
          cacheRead: sums.cacheRead,
          measured,
          turns: rows.length,
        }
      : null;

  let agentMs = 0;
  let approvals = 0;
  let testRuns = 0;
  let failedTests = 0;
  const agents = new Set<string>();
  const rooms = new Set<string>();
  const files = new Set<string>();
  const byDay = new Map<string, { turns: number; tokens: number }>();
  const byHour = new Array<number>(24).fill(0);
  const byAgent = new Map<
    string,
    {
      name: string;
      at: number;
      turns: number;
      tokens: number;
      measured: boolean;
      terminal: boolean;
    }
  >();

  for (const t of rows) {
    agentMs += safeMs(t.durationMs);
    approvals += t.approvals;
    testRuns += t.testRuns;
    failedTests += Math.min(t.failedTestRuns, t.testRuns);
    agents.add(t.agentId);
    if (t.roomId !== null) rooms.add(t.roomId);
    for (const f of t.files) files.add(`${t.roomId ?? '-'}\u0000${f}`);

    const day = dayKeyOf(turnTime(t));
    const d = byDay.get(day) ?? { turns: 0, tokens: 0 };
    d.turns += 1;
    d.tokens += t.usage ? tokenTotal(t.usage) : 0;
    byDay.set(day, d);

    byHour[new Date(t.startedAt).getHours()]! += 1;

    const a = byAgent.get(t.agentId) ?? {
      name: t.agentName,
      at: -1,
      turns: 0,
      tokens: 0,
      measured: false,
      terminal: t.terminal,
    };
    a.turns += 1;
    if (t.usage) {
      a.tokens += tokenTotal(t.usage);
      a.measured = true;
    }
    if (turnTime(t) >= a.at) {
      a.at = turnTime(t);
      a.name = t.agentName; // the newest name an agent went by
    }
    byAgent.set(t.agentId, a);
  }

  let busiestDay: WrappedStats['busiestDay'] = null;
  if (byDay.size >= 2) {
    let best: { day: string; turns: number; tokens: number } | null = null;
    for (const [day, d] of byDay) {
      if (
        !best ||
        d.turns > best.turns ||
        (d.turns === best.turns &&
          (d.tokens > best.tokens || (d.tokens === best.tokens && day > best.day)))
      )
        best = { day, turns: d.turns, tokens: d.tokens };
    }
    if (best) busiestDay = { day: best.day, turns: best.turns };
  }
  let hour = -1;
  for (let h = 0; h < 24; h++)
    if (byHour[h]! > 0 && (hour < 0 || byHour[h]! > byHour[hour]!)) hour = h;
  const busiestHour = hour >= 0 ? { hour, turns: byHour[hour]! } : null;
  const run = longestRun([...byDay.keys()].map(dayNumberOfKey));

  let topId: string | null = null;
  for (const [id, a] of byAgent) {
    const top = topId === null ? null : byAgent.get(topId)!;
    if (
      !top ||
      a.turns > top.turns ||
      (a.turns === top.turns &&
        (a.tokens > top.tokens || (a.tokens === top.tokens && a.name < top.name)))
    )
      topId = id;
  }
  const topAgent =
    topId === null
      ? null
      : (() => {
          const a = byAgent.get(topId)!;
          return {
            agentId: topId,
            name: a.name,
            turns: a.turns,
            tokens: a.measured ? a.tokens : null,
            terminal: a.terminal,
          };
        })();

  const lastDay = Math.min(to, localMidnight(today, 1));
  const keys = dayKeysBetween(from, period === 'all' ? lastDay : to, MAX_ACTIVITY_DAYS);
  const todayKey = dayKeyOf(today);
  const activity = keys.map((day) => ({
    day,
    turns: byDay.get(day)?.turns ?? 0,
    future: day > todayKey,
  }));

  let beans: number | null = null;
  let achievements: number | null = null;
  if (roomId === null) {
    // everything on the card is from the span it names (`from` is the first day the history covers)
    const firstKey = dayKeyOf(from);
    const lastKey = dayKeyOf(localMidnight(to, -1));
    let sum = 0;
    for (const [day, n] of Object.entries(inputs.beansByDay)) {
      if (day >= firstKey && day <= lastKey && Number.isFinite(n) && n > 0) sum += n;
    }
    beans = sum > 0 ? Math.round(sum) : null;
    const earned = inputs.achievementTimes.filter((at) => at >= from && at < to).length;
    achievements = earned > 0 ? earned : null;
  }
  const levels =
    roomId === null
      ? Object.values(inputs.roomLevels)
      : [inputs.roomLevels[roomId]].filter((v): v is number => typeof v === 'number');
  const top = levels.reduce((m, v) => Math.max(m, Number.isFinite(v) ? Math.floor(v) : 0), 0);

  return {
    ...base,
    turns: rows.length,
    tokens,
    agentMs,
    agents: agents.size,
    projects: rooms.size,
    files: files.size,
    tests:
      testRuns > 0 ? { runs: testRuns, passed: testRuns - failedTests, failed: failedTests } : null,
    approvals,
    busiestDay,
    busiestHour,
    streakDays: run >= 2 ? run : 0,
    daysActive: byDay.size,
    topAgent,
    activity,
    beans,
    achievements,
    roomLevel: top >= 2 ? Math.min(10, top) : null,
  };
}

export function buildBundle(inputs: WrappedInputs, options: WrappedOptions): WrappedBundle {
  const [week, month, all] = WRAPPED_PERIODS.map((p) => buildWrapped(inputs, p, options)) as [
    WrappedStats,
    WrappedStats,
    WrappedStats,
  ];
  const allTokens = inputs.turns.reduce(
    (sum, t) => sum + (t.outcome !== 'running' && t.usage ? tokenTotal(t.usage) : 0),
    0,
  );
  const whole = options.roomId ? buildWrapped(inputs, 'all', { ...options, roomId: null }) : all;
  const feats = {
    streakDays: whole.streakDays,
    // (a history of a single day has no "busiest" one: it is all its turns)
    busiestDayTurns: whole.busiestDay?.turns ?? whole.turns,
    approvals: whole.approvals,
    testsPassed: whole.tests?.passed ?? 0,
    agents: whole.agents,
    projects: whole.projects,
    agentMs: whole.agentMs,
    days: Math.max(0, Math.round((localMidnight(options.now) - whole.from) / 86_400_000)),
  };
  return { generatedAt: options.now, week, month, all, allTokens, feats };
}
