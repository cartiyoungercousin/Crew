import { ENGINE_INFO, isEngine } from '../engines';
import { estimateCost, priceOf } from '../pricing';
import { FACT_KINDS, totalOf, zeroKinds, type KindCounts } from '../turnFacts';
import {
  HOUR_MS,
  bucketIndex,
  finishedIn,
  percentile,
  tokensOf,
  type Bucket,
  type PeriodSpec,
} from './aggregates';
import { finishedAt, outcomeClass, type ModTurn } from './turns';

export const KIND_NAME: Readonly<Record<string, string>> = {
  read: 'Reads and searches',
  edit: 'Edits',
  command: 'Commands',
  web: 'Web',
  subagent: 'Helpers',
  other: 'Other tools',
};

export function holdsApprovals(t: Pick<ModTurn, 'terminal' | 'engine'>): boolean {
  if (t.terminal) return false;
  if (t.engine === undefined || !isEngine(t.engine)) return true;
  return ENGINE_INFO[t.engine].approvalsInCrew;
}

export const WINDOW_MS = 5 * HOUR_MS;
export const MIN_PACE_MS = 15 * 60_000;

export interface UsageBlock {
  start: number;
  end: number;
  /** Tokens of the turns that started in it, and how many of those turns reported tokens */
  tokens: number | null;
  turns: number;
  measured: number;
  // First start and last end of the activity inside it.
  firstAt: number;
  lastAt: number;
  limit: 'warning' | 'rejected' | null;
}

const hourFloor = (ts: number): number => {
  const d = new Date(ts);
  d.setMinutes(0, 0, 0);
  return d.getTime();
};

export function usageBlocks(turns: readonly ModTurn[]): UsageBlock[] {
  // a turn still running opens (or belongs to) a window too; it has no tokens until it ends
  const list = [...turns].sort((a, b) => a.startedAt - b.startedAt);
  const blocks: UsageBlock[] = [];
  let cur: UsageBlock | null = null;
  for (const t of list) {
    if (!cur || t.startedAt >= cur.end) {
      const start = hourFloor(t.startedAt);
      cur = {
        start,
        end: start + WINDOW_MS,
        tokens: null,
        turns: 0,
        measured: 0,
        firstAt: t.startedAt,
        lastAt: finishedAt(t),
        limit: null,
      };
      blocks.push(cur);
    }
    cur.turns += 1;
    cur.lastAt = Math.max(cur.lastAt, finishedAt(t));
    const n = tokensOf(t);
    if (n !== null) {
      cur.measured += 1;
      cur.tokens = (cur.tokens ?? 0) + n;
    }
    const limit = t.facts?.limit;
    if (limit === 'rejected' || (limit === 'warning' && cur.limit === null)) cur.limit = limit;
  }
  return blocks;
}

export function tokensBetween(
  turns: readonly ModTurn[],
  from: number,
  to: number,
): { tokens: number | null; measured: number; turns: number } {
  let tokens = 0;
  let measured = 0;
  let count = 0;
  for (const t of turns) {
    if (outcomeClass(t.outcome) === null) continue;
    const end = finishedAt(t);
    const start = Math.min(t.startedAt, end);
    if (end <= from && !(start === end && end === from)) continue;
    if (start >= to) continue;
    count += 1;
    const n = tokensOf(t);
    if (n === null) continue;
    measured += 1;
    const length = end - start;
    if (length <= 0) {
      if (end >= from && end < to) tokens += n;
      continue;
    }
    const overlap = Math.min(to, end) - Math.max(from, start);
    if (overlap > 0) tokens += (n * overlap) / length;
  }
  return { tokens: measured > 0 ? Math.round(tokens) : null, measured, turns: count };
}

export interface ActiveWindow extends UsageBlock {
  elapsedMs: number;
  remainingMs: number;
  pace: number | null;
  projected: number | null;
}

export interface UsageWindowStats {
  active: ActiveWindow | null;
  /** The windows of the last `count`, oldest first (the open one is last) */
  recent: UsageBlock[];
  // The middle of the finished windows' token totals (null with fewer than 2).
  typical: number | null;
  typicalPace: number | null;
  paceNow: number | null;
  last5h: number | null;
  last24h: number | null;
  last7d: number | null;
  limitWindows: number;
  windows: number;
}

const paceOf = (tokens: number | null, ms: number): number | null =>
  tokens === null || ms < MIN_PACE_MS ? null : Math.round((tokens / ms) * HOUR_MS);

export function usageWindowStats(
  turns: readonly ModTurn[],
  now: number,
  count = 8,
): UsageWindowStats {
  const blocks = usageBlocks(turns);
  const last = blocks.at(-1);
  let active: ActiveWindow | null = null;
  if (last && now >= last.start && now < last.end) {
    const elapsedMs = now - last.start;
    // the pace runs from the first turn, not from the rounded hour the window is said to open at
    const pace = paceOf(last.tokens, now - last.firstAt);
    active = {
      ...last,
      elapsedMs,
      remainingMs: last.end - now,
      pace,
      projected:
        pace === null || last.tokens === null
          ? null
          : Math.round(last.tokens + (pace * (last.end - now)) / HOUR_MS),
    };
  }
  const finished = blocks.filter((b) => b.end <= now || b !== last);
  const totals = finished
    .map((b) => b.tokens)
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);
  const paces = finished
    .map((b) => paceOf(b.tokens, Math.max(MIN_PACE_MS, b.lastAt - b.firstAt)))
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);
  return {
    active,
    recent: blocks.slice(-count),
    typical: totals.length >= 2 ? percentile(totals, 0.5) : null,
    typicalPace: paces.length >= 2 ? percentile(paces, 0.5) : null,
    paceNow: tokensBetween(turns, now - HOUR_MS, now).tokens,
    last5h: tokensBetween(turns, now - WINDOW_MS, now).tokens,
    last24h: tokensBetween(turns, now - 24 * HOUR_MS, now).tokens,
    last7d: tokensBetween(turns, now - 7 * 24 * HOUR_MS, now).tokens,
    limitWindows: blocks.filter((b) => b.limit === 'rejected').length,
    windows: blocks.length,
  };
}

export interface WaitBucket extends Bucket {
  waitMs: number;
  cards: number;
}

export interface WaitingStats {
  buckets: WaitBucket[];
  of: number;
  counted: number;
  // Approval cards answered, and the longest, middle and 90th percentile wait of the cards kept
  // (nearest rank)
  cards: number;
  p50: number | null;
  p90: number | null;
  max: number | null;
  slow: number;
  // The time cards were open as a share of the time those turns ran (null when no turn counted).
  blockedShare: number | null;
  waitMs: number;
  peak: number;
}

export function waitingStats(turns: readonly ModTurn[], spec: PeriodSpec): WaitingStats {
  const buckets: WaitBucket[] = spec.buckets.map((b) => ({ ...b, waitMs: 0, cards: 0 }));
  const waits: number[] = [];
  let of = 0;
  let counted = 0;
  let cards = 0;
  let waitMs = 0;
  let runMs = 0;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    if (!holdsApprovals(t)) continue;
    of += 1;
    const f = t.facts;
    if (!f) continue;
    counted += 1;
    const n = totalOf(f.allowedBy) + totalOf(f.refusedBy);
    cards += n;
    waitMs += f.waitMs;
    runMs += Math.max(0, t.durationMs);
    for (const w of f.waits) waits.push(w);
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i >= 0) {
      buckets[i]!.waitMs += f.waitMs;
      buckets[i]!.cards += n;
    }
  }
  waits.sort((a, b) => a - b);
  return {
    buckets,
    of,
    counted,
    cards,
    p50: percentile(waits, 0.5),
    p90: percentile(waits, 0.9),
    max: waits.length > 0 ? waits[waits.length - 1]! : null,
    slow: waits.filter((w) => w >= 60_000).length,
    blockedShare: counted > 0 && runMs > 0 ? Math.min(1, waitMs / runMs) : null,
    waitMs,
    peak: buckets.reduce((m, b) => Math.max(m, b.waitMs), 0),
  };
}

export interface ApprovalBucket extends Bucket {
  allowed: number;
  refused: number;
}

export interface KindDecision {
  kind: string;
  name: string;
  allowed: number;
  refused: number;
}

export interface AskedRow {
  key: string;
  count: number;
  allowed: number;
  refused: number;
  // allowed with "always" at least once (so a rule for it may already exist).
  always: number;
  risky: boolean;
  // Asked at least `ASKED_MIN` times and never refused or flagged: a candidate for a standing rule.
  candidate: boolean;
}

export const ASKED_MIN = 3;

export interface ApprovalStats {
  buckets: ApprovalBucket[];
  of: number;
  counted: number;
  allowed: number;
  refused: number;
  /** Of the allowed, how many were "always allow" */
  always: number;
  /** allowed / (allowed + refused), or null with no cards */
  allowRate: number | null;
  byKind: KindDecision[];
  asked: AskedRow[];
  askedTurns: number;
  peak: number;
}

export function approvalStats(
  turns: readonly ModTurn[],
  spec: PeriodSpec,
  askedLimit = 5,
): ApprovalStats {
  const buckets: ApprovalBucket[] = spec.buckets.map((b) => ({ ...b, allowed: 0, refused: 0 }));
  const allowedBy = zeroKinds();
  const refusedBy = zeroKinds();
  const groups = new Map<string, AskedRow>();
  let of = 0;
  let counted = 0;
  let always = 0;
  let askedTurns = 0;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    if (!holdsApprovals(t)) continue;
    of += 1;
    const f = t.facts;
    if (f) {
      counted += 1;
      always += f.always;
      const a = totalOf(f.allowedBy);
      const r = totalOf(f.refusedBy);
      for (let k = 0; k < allowedBy.length; k++) {
        allowedBy[k]! += f.allowedBy[k]!;
        refusedBy[k]! += f.refusedBy[k]!;
      }
      const i = bucketIndex(spec.buckets, finishedAt(t));
      if (i >= 0) {
        buckets[i]!.allowed += a;
        buckets[i]!.refused += r;
      }
    }
    if (t.asked && t.asked.length > 0) {
      askedTurns += 1;
      for (const c of t.asked) {
        let row = groups.get(c.key);
        if (!row) {
          row = {
            key: c.key,
            count: 0,
            allowed: 0,
            refused: 0,
            always: 0,
            risky: false,
            candidate: false,
          };
          groups.set(c.key, row);
        }
        row.count += 1;
        if (c.decision === 'refuse') row.refused += 1;
        else row.allowed += 1;
        if (c.decision === 'always') row.always += 1;
        if (c.risky) row.risky = true;
      }
    }
  }
  const allowed = totalOf(allowedBy);
  const refused = totalOf(refusedBy);
  const asked = [...groups.values()]
    .map((g) => ({ ...g, candidate: g.count >= ASKED_MIN && g.refused === 0 && !g.risky }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, askedLimit);
  return {
    buckets,
    of,
    counted,
    allowed,
    refused,
    always,
    allowRate: allowed + refused > 0 ? allowed / (allowed + refused) : null,
    byKind: FACT_KINDS.map((kind, k) => ({
      kind,
      name: KIND_NAME[kind]!,
      allowed: allowedBy[k]!,
      refused: refusedBy[k]!,
    })).filter((r) => r.allowed + r.refused > 0),
    asked,
    askedTurns,
    peak: buckets.reduce((m, b) => Math.max(m, b.allowed + b.refused), 0),
  };
}

export interface CacheBucket extends Bucket {
  rate: number | null;
  turns: number;
}

export interface CacheStats {
  buckets: CacheBucket[];
  // The whole period's hit rate (null when no turn showed cache figures).
  rate: number | null;
  counted: number;
  measured: number;
  turns: number;
  factTurns: number;
  compactedTurns: number;
  compactions: number;
  contextTurns: number;
  // The fullest-context share (0 to 1) in the middle of the turns that reported it, and in the
  // worst tenth.
  contextMedian: number | null;
  contextHigh: number;
}

export function cacheRateOf(t: Pick<ModTurn, 'usage'>): number | null {
  const u = t.usage;
  if (!u) return null;
  const prompt = u.input + u.cacheWrite + u.cacheRead;
  if (u.cacheRead + u.cacheWrite <= 0 || prompt <= 0) return null;
  return u.cacheRead / prompt;
}

export function cacheStats(turns: readonly ModTurn[], spec: PeriodSpec): CacheStats {
  const acc = spec.buckets.map(() => ({ read: 0, prompt: 0, turns: 0 }));
  let read = 0;
  let prompt = 0;
  let counted = 0;
  let measured = 0;
  let count = 0;
  let factTurns = 0;
  let compactedTurns = 0;
  let compactions = 0;
  const shares: number[] = [];
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    count += 1;
    if (t.usage) measured += 1;
    const rate = cacheRateOf(t);
    if (rate !== null && t.usage) {
      const u = t.usage;
      const p = u.input + u.cacheWrite + u.cacheRead;
      counted += 1;
      read += u.cacheRead;
      prompt += p;
      const i = bucketIndex(spec.buckets, finishedAt(t));
      if (i >= 0) {
        acc[i]!.read += u.cacheRead;
        acc[i]!.prompt += p;
        acc[i]!.turns += 1;
      }
    }
    const f = t.facts;
    if (f) {
      factTurns += 1;
      if (f.compactions > 0) compactedTurns += 1;
      compactions += f.compactions;
      if (f.context && f.context.window > 0)
        shares.push(Math.min(1, f.context.used / f.context.window));
    }
  }
  shares.sort((a, b) => a - b);
  return {
    buckets: spec.buckets.map((b, i) => ({
      ...b,
      rate: acc[i]!.prompt > 0 ? acc[i]!.read / acc[i]!.prompt : null,
      turns: acc[i]!.turns,
    })),
    rate: prompt > 0 ? read / prompt : null,
    counted,
    measured,
    turns: count,
    factTurns,
    compactedTurns,
    compactions,
    contextTurns: shares.length,
    contextMedian: percentile(shares, 0.5),
    contextHigh: shares.filter((s) => s >= 0.8).length,
  };
}

export interface ToolBucket extends Bucket {
  // Calls by kind, in FACT_KINDS order.
  counts: KindCounts;
  total: number;
}

export interface ToolKindRow {
  kind: string;
  name: string;
  calls: number;
  failed: number;
  /** failed / calls */
  failRate: number | null;
}

export interface ToolStats {
  buckets: ToolBucket[];
  // Turns of the period, and those that carry tool facts.
  of: number;
  counted: number;
  calls: number;
  failed: number;
  failRate: number | null;
  byKind: ToolKindRow[];
  loopTurns: number;
  loops: number;
  callsPerTurn: number | null;
  peak: number;
}

export function toolStats(turns: readonly ModTurn[], spec: PeriodSpec): ToolStats {
  const buckets: ToolBucket[] = spec.buckets.map((b) => ({
    ...b,
    counts: zeroKinds(),
    total: 0,
  }));
  const calls = zeroKinds();
  const failed = zeroKinds();
  const per: number[] = [];
  let of = 0;
  let counted = 0;
  let loopTurns = 0;
  let loops = 0;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    of += 1;
    const f = t.facts;
    if (!f) continue;
    counted += 1;
    const total = totalOf(f.tools);
    if (total > 0) per.push(total);
    for (let k = 0; k < calls.length; k++) {
      calls[k]! += f.tools[k]!;
      failed[k]! += f.failed[k]!;
    }
    if (f.loops > 0) {
      loopTurns += 1;
      loops += f.loops;
    }
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i >= 0) {
      const b = buckets[i]!;
      for (let k = 0; k < calls.length; k++) b.counts[k]! += f.tools[k]!;
      b.total += total;
    }
  }
  per.sort((a, b) => a - b);
  const all = totalOf(calls);
  const bad = totalOf(failed);
  return {
    buckets,
    of,
    counted,
    calls: all,
    failed: bad,
    failRate: all > 0 ? bad / all : null,
    byKind: FACT_KINDS.map((kind, k) => ({
      kind,
      name: KIND_NAME[kind]!,
      calls: calls[k]!,
      failed: failed[k]!,
      failRate: calls[k]! > 0 ? failed[k]! / calls[k]! : null,
    }))
      .filter((r) => r.calls > 0)
      .sort((a, b) => b.calls - a.calls),
    loopTurns,
    loops,
    callsPerTurn: percentile(per, 0.5),
    peak: buckets.reduce((m, b) => Math.max(m, b.total), 0),
  };
}

export interface ParallelBucket extends Bucket {
  agentMs: number;
  peak: number;
}

export interface ParallelStats {
  buckets: ParallelBucket[];
  peak: number;
  agentMs: number;
  activeMs: number;
  average: number | null;
  shares: [number, number, number, number] | null;
  turns: number;
  agents: number;
}

function spanOf(t: ModTurn, now: number): [number, number] | null {
  const end = t.endedAt ?? (outcomeClass(t.outcome) === null ? now : t.startedAt + t.durationMs);
  return end > t.startedAt ? [t.startedAt, end] : null;
}

export function parallelStats(
  turns: readonly ModTurn[],
  spec: PeriodSpec,
  now: number,
): ParallelStats {
  const upTo = Math.min(spec.to, now);
  const buckets: ParallelBucket[] = spec.buckets.map((b) => ({ ...b, agentMs: 0, peak: 0 }));
  const edges: { at: number; d: 1 | -1 }[] = [];
  const agents = new Set<string>();
  let agentMs = 0;
  let count = 0;
  for (const t of turns) {
    const span = spanOf(t, now);
    if (!span) continue;
    const from = Math.max(span[0], spec.from);
    const to = Math.min(span[1], upTo);
    if (to <= from) continue;
    count += 1;
    agents.add(t.agentId);
    agentMs += to - from;
    edges.push({ at: from, d: 1 }, { at: to, d: -1 });
  }
  // ends sort before starts at the same instant: back-to-back turns of one agent are not two at
  // once
  edges.sort((a, b) => a.at - b.at || a.d - b.d);
  const shareMs = [0, 0, 0, 0];
  let activeMs = 0;
  let peak = 0;
  let level = 0;
  let last = spec.from;
  const addSegment = (from: number, to: number, n: number): void => {
    if (to <= from || n <= 0) return;
    activeMs += to - from;
    shareMs[Math.min(3, n - 1)]! += to - from;
    // spread over the buckets it crosses
    let i = bucketIndex(spec.buckets, from);
    while (i >= 0 && i < buckets.length && buckets[i]!.start < to) {
      const b = buckets[i]!;
      const lo = Math.max(from, b.start);
      const hi = Math.min(to, b.end);
      if (hi > lo) {
        b.agentMs += (hi - lo) * n;
        if (n > b.peak) b.peak = n;
      }
      i += 1;
    }
  };
  for (const e of edges) {
    addSegment(last, e.at, level);
    level += e.d;
    if (level > peak) peak = level;
    last = e.at;
  }
  return {
    buckets,
    peak,
    agentMs,
    activeMs,
    average: activeMs > 0 ? agentMs / activeMs : null,
    shares:
      activeMs > 0
        ? [
            shareMs[0]! / activeMs,
            shareMs[1]! / activeMs,
            shareMs[2]! / activeMs,
            shareMs[3]! / activeMs,
          ]
        : null,
    turns: count,
    agents: agents.size,
  };
}

export interface EngineRow {
  id: string;
  turns: number;
  /** turns that ended in an error, and turns that were stopped */
  failed: number;
  stopped: number;
  // The middle length of its turns (null when none had a length).
  medianMs: number | null;
  tokensPerTurn: number | null;
  measured: number;
  cacheRate: number | null;
  callsPerTurn: number | null;
}

export interface EngineStats {
  rows: EngineRow[];
  unknown: number;
}

export function engineStats(
  turns: readonly ModTurn[],
  spec: PeriodSpec,
  engineOf: (t: ModTurn) => string | null,
): EngineStats {
  interface Acc {
    turns: number;
    failed: number;
    stopped: number;
    lengths: number[];
    tokens: number;
    measured: number;
    read: number;
    prompt: number;
    calls: number[];
  }
  const map = new Map<string, Acc>();
  let unknown = 0;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    const id = engineOf(t);
    if (id === null) {
      unknown += 1;
      continue;
    }
    let a = map.get(id);
    if (!a) {
      a = {
        turns: 0,
        failed: 0,
        stopped: 0,
        lengths: [],
        tokens: 0,
        measured: 0,
        read: 0,
        prompt: 0,
        calls: [],
      };
      map.set(id, a);
    }
    a.turns += 1;
    const cls = outcomeClass(t.outcome);
    if (cls === 'error') a.failed += 1;
    if (cls === 'stopped') a.stopped += 1;
    if (t.durationMs > 0) a.lengths.push(t.durationMs);
    if (t.usage) {
      a.measured += 1;
      a.tokens += t.usage.input + t.usage.cacheWrite + t.usage.output;
    }
    if (cacheRateOf(t) !== null && t.usage) {
      a.read += t.usage.cacheRead;
      a.prompt += t.usage.input + t.usage.cacheWrite + t.usage.cacheRead;
    }
    if (t.facts) {
      const n = totalOf(t.facts.tools);
      if (n > 0) a.calls.push(n);
    }
  }
  const rows: EngineRow[] = [...map.entries()].map(([id, a]) => {
    a.lengths.sort((x, y) => x - y);
    a.calls.sort((x, y) => x - y);
    return {
      id,
      turns: a.turns,
      failed: a.failed,
      stopped: a.stopped,
      medianMs: percentile(a.lengths, 0.5),
      tokensPerTurn: a.measured > 0 ? Math.round(a.tokens / a.measured) : null,
      measured: a.measured,
      cacheRate: a.prompt > 0 ? a.read / a.prompt : null,
      callsPerTurn: percentile(a.calls, 0.5),
    };
  });
  rows.sort((a, b) => b.turns - a.turns || a.id.localeCompare(b.id));
  return { rows, unknown };
}

export interface CostBucket extends Bucket {
  usd: number;
}

export interface ModelCost {
  // The model as the tool reported it.
  model: string;
  usd: number;
  turns: number;
  // The maker charges more for long prompts: the true figure is at least this.
  floor: boolean;
}

export interface CostStats {
  buckets: CostBucket[];
  usd: number | null;
  floor: boolean;
  priced: number;
  measured: number;
  turns: number;
  unpriced: number;
  byModel: ModelCost[];
  unknownModels: string[];
  peak: number;
}

export function costStats(turns: readonly ModTurn[], spec: PeriodSpec): CostStats {
  const buckets: CostBucket[] = spec.buckets.map((b) => ({ ...b, usd: 0 }));
  const models = new Map<string, ModelCost>();
  const unknown = new Set<string>();
  let usd = 0;
  let priced = 0;
  let measured = 0;
  let count = 0;
  let unpriced = 0;
  let floor = false;
  for (const t of finishedIn(turns, spec.from, spec.to)) {
    count += 1;
    if (!t.usage) continue;
    measured += 1;
    const est = estimateCost(t.model, t.usage);
    if (!est) {
      unpriced += 1;
      unknown.add(t.model ?? 'unknown model');
      continue;
    }
    priced += 1;
    usd += est.usd;
    if (est.floor) floor = true;
    const i = bucketIndex(spec.buckets, finishedAt(t));
    if (i >= 0) buckets[i]!.usd += est.usd;
    const name = priceOf(t.model)?.name ?? t.model ?? '';
    const row = models.get(name) ?? { model: name, usd: 0, turns: 0, floor: false };
    row.usd += est.usd;
    row.turns += 1;
    if (est.floor) row.floor = true;
    models.set(name, row);
  }
  return {
    buckets,
    usd: priced > 0 ? usd : null,
    floor,
    priced,
    measured,
    turns: count,
    unpriced,
    byModel: [...models.values()].sort((a, b) => b.usd - a.usd),
    unknownModels: [...unknown].sort(),
    peak: buckets.reduce((m, b) => Math.max(m, b.usd), 0),
  };
}

// plain figures for the empty checks: does the list hold anything a metric panel could use?
export interface MetricAvailability {
  facts: boolean;
  usage: boolean;
}

export function metricAvailability(turns: readonly ModTurn[]): MetricAvailability {
  let facts = false;
  let usage = false;
  for (const t of turns) {
    if (outcomeClass(t.outcome) === null) continue;
    if (t.facts) facts = true;
    if (t.usage) usage = true;
    if (facts && usage) break;
  }
  return { facts, usage };
}
