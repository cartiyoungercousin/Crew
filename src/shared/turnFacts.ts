// what a recorded turn says about HOW the work went, as a few small numbers

import type { ToolKind } from './events';
import type { RunStep, RunTurn } from './runRecord';

const toolFailed = (step: RunStep): boolean =>
  step.ok === false && step.denied !== true && step.blocked === undefined;

export const FACT_KINDS: readonly ToolKind[] = [
  'read',
  'edit',
  'command',
  'web',
  'subagent',
  'other',
];

// Counts by kind, in FACT_KINDS order.
export type KindCounts = [number, number, number, number, number, number];

export const zeroKinds = (): KindCounts => [0, 0, 0, 0, 0, 0];

// The most single-card waits a turn keeps (the total wait is always the whole turn's).
export const MAX_WAITS = 16;

/** same tool and same input failing this many times in one turn is a repeat-failure loop */
export const LOOP_FAILS = 3;

export interface TurnFacts {
  v: 1;
  allowedBy: KindCounts;
  refusedBy: KindCounts;
  always: number;
  /** How long each answered card was open, in ms (at most MAX_WAITS of them) */
  waits: number[];
  waitMs: number;
  tools: KindCounts;
  failed: KindCounts;
  // Calls (same tool, same input) that failed LOOP_FAILS times or more.
  loops: number;
  compactions: number;
  // the fullest the context got (tokens used and the window), when the tool reported it.
  context?: { used: number; window: number };
  limit?: 'warning' | 'rejected';
}

const kindIndex = (kind: ToolKind | undefined): number => {
  const at = FACT_KINDS.indexOf(kind ?? 'other');
  return at < 0 ? FACT_KINDS.length - 1 : at;
};

/** The length of the union of intervals (overlapping ones count once) */
export function unionMs(spans: readonly (readonly [number, number])[]): number {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let from = 0;
  let to = -Infinity;
  for (const [a, b] of sorted) {
    if (a > to) {
      if (to > from) total += to - from;
      from = a;
      to = b;
    } else if (b > to) {
      to = b;
    }
  }
  if (to > from) total += to - from;
  return total;
}

export function foldFacts(turn: RunTurn): TurnFacts {
  const allowedBy = zeroKinds();
  const refusedBy = zeroKinds();
  const tools = zeroKinds();
  const failed = zeroKinds();
  const waits: number[] = [];
  const spans: [number, number][] = [];
  const failures = new Map<string, number>();
  let always = 0;
  let compactions = 0;
  let limit: TurnFacts['limit'];
  for (const step of turn.steps) {
    if (step.type === 'mark') {
      if (step.mark === 'compaction') compactions += 1;
      if (step.mark === 'limit') limit = 'rejected';
      continue;
    }
    if (step.type !== 'tool') continue;
    const at = kindIndex(step.kind);
    const answered = step.ask?.answered;
    if (step.ask && answered !== undefined) {
      if (step.ask.decision === 'deny') refusedBy[at] += 1;
      else {
        allowedBy[at] += 1;
        if (step.ask.decision === 'always_allow') always += 1;
      }
      const wait = Math.max(0, answered - step.ask.at);
      if (waits.length < MAX_WAITS) waits.push(wait);
      spans.push([step.ask.at, answered]);
    }
    if (step.denied === true || step.blocked !== undefined) continue;
    tools[at] += 1;
    if (toolFailed(step)) {
      failed[at] += 1;
      const key = `${step.tool ?? ''}\u0000${step.input ?? ''}`;
      failures.set(key, (failures.get(key) ?? 0) + 1);
    }
  }
  let loops = 0;
  for (const n of failures.values()) if (n >= LOOP_FAILS) loops += 1;
  const facts: TurnFacts = {
    v: 1,
    allowedBy,
    refusedBy,
    always,
    waits,
    waitMs: unionMs(spans),
    tools,
    failed,
    loops,
    compactions,
  };
  if (turn.context && turn.context.window > 0) facts.context = { ...turn.context };
  if (turn.limit === 'warning' && limit === undefined) limit = 'warning';
  if (limit !== undefined) facts.limit = limit;
  return facts;
}

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

export const totalOf = (counts: KindCounts): number => sum(counts);

const isCounts = (v: unknown): v is KindCounts =>
  Array.isArray(v) &&
  v.length === FACT_KINDS.length &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);

export function parseFacts(value: unknown): TurnFacts | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const f = value as Partial<TurnFacts> & Record<string, unknown>;
  if (!isCounts(f.allowedBy) || !isCounts(f.refusedBy) || !isCounts(f.tools) || !isCounts(f.failed))
    return undefined;
  const num = (n: unknown): number =>
    typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
  const waits = Array.isArray(f.waits)
    ? f.waits.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    : [];
  const out: TurnFacts = {
    v: 1,
    allowedBy: [...f.allowedBy] as KindCounts,
    refusedBy: [...f.refusedBy] as KindCounts,
    always: num(f.always),
    waits: waits.slice(0, MAX_WAITS),
    waitMs: num(f.waitMs),
    tools: [...f.tools] as KindCounts,
    failed: [...f.failed] as KindCounts,
    loops: num(f.loops),
    compactions: num(f.compactions),
  };
  const c = f.context as { used?: unknown; window?: unknown } | undefined;
  if (c && typeof c.used === 'number' && typeof c.window === 'number' && c.window > 0)
    out.context = { used: c.used, window: c.window };
  if (f.limit === 'warning' || f.limit === 'rejected') out.limit = f.limit;
  return out;
}

export interface AskedCall {
  key: string;
  decision: 'allow' | 'always' | 'refuse';
  risky?: true;
}

const TWO_WORD = new Set([
  'git',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bun',
  'cargo',
  'go',
  'docker',
  'kubectl',
  'make',
  'pip',
  'pip3',
  'dotnet',
  'gradle',
  'mvn',
  'gh',
  'terraform',
  'uv',
]);

export function commandHead(line: string): string {
  const words = line.trim().split(/\s+/).filter(Boolean);
  // leading environment assignments ("CI=1 npm test") are not the command
  while (words.length > 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]!)) words.shift();
  const first = (words[0] ?? '').replace(/^.*[\\/]/, '');
  if (first === '') return '';
  const second = words[1] ?? '';
  const head =
    TWO_WORD.has(first.toLowerCase()) && second !== '' && !second.startsWith('-')
      ? `${first} ${second}`
      : first;
  return head.length > 40 ? head.slice(0, 40) : head;
}

export function askKey(step: Pick<RunStep, 'tool' | 'kind' | 'input'>): string {
  if (step.kind === 'command') return commandHead(step.input ?? '') || (step.tool ?? 'Command');
  if (step.kind === 'web') {
    const host = (step.input ?? '').replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0] ?? '';
    return host !== '' ? `${step.tool ?? 'Web'} (${host})` : (step.tool ?? 'Web');
  }
  return step.tool ?? 'Tool';
}

export function foldAsked(turn: RunTurn, max = 40): AskedCall[] {
  const out: AskedCall[] = [];
  for (const step of turn.steps) {
    if (step.type !== 'tool' || step.ask?.answered === undefined) continue;
    if (out.length >= max) break;
    const decision =
      step.ask.decision === 'deny'
        ? 'refuse'
        : step.ask.decision === 'always_allow'
          ? 'always'
          : 'allow';
    out.push({
      key: askKey(step),
      decision,
      ...(step.ask.danger ? { risky: true as const } : {}),
    });
  }
  return out;
}
