import type { TokenUsage } from './events';
import { compactTokens as compact } from './monitor';

export const tokenTotal = (u: TokenUsage): number =>
  u.input + u.cacheRead + u.cacheWrite + u.output;

// Input and cache writes: the part billed at full price ("new", as the agent rows say).
export const tokenFresh = (u: TokenUsage): number => u.input + u.cacheWrite;

export interface TokenBucket extends TokenUsage {
  turns: number;
  measured: number;
}

export const emptyBucket = (): TokenBucket => ({
  input: 0,
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  turns: 0,
  measured: 0,
});

export const bucketTotal = (b: TokenBucket): number => tokenTotal(b);
export const bucketFresh = (b: TokenBucket): number => tokenFresh(b);

function addTo(bucket: TokenBucket, usage: TokenUsage | undefined): void {
  bucket.turns += 1;
  if (!usage) return;
  bucket.measured += 1;
  bucket.input += usage.input;
  bucket.cacheRead += usage.cacheRead;
  bucket.cacheWrite += usage.cacheWrite;
  bucket.output += usage.output;
}

/** local midnight of the day `daysBack` days before the one `ts` falls on (DST-safe */
export function localDayStart(ts: number, daysBack = 0): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBack).getTime();
}

export interface UsageRow {
  agentId: string;
  roomId: string | null;
  terminal?: boolean;
  startedAt: number;
  endedAt?: number;
  outcome: string;
  extra?: { usage?: TokenUsage };
}

export interface TokenWindow {
  today: TokenBucket;
  /** Today and the six days before (seven local days) */
  week: TokenBucket;
}

const emptyWindow = (): TokenWindow => ({ today: emptyBucket(), week: emptyBucket() });

export interface TokenStats {
  all: TokenWindow;
  byAgent: Map<string, TokenWindow>;
  byRoom: Map<string, TokenWindow>;
}

export interface AggregateOptions {
  /** which room (or group) a row counts toward. Default: its recorded room id, else "sessions". */
  roomKeyOf?: (row: UsageRow) => string;
}

export const SESSIONS_KEY = 'sessions';

export const usageTime = (row: Pick<UsageRow, 'startedAt' | 'endedAt'>): number =>
  row.endedAt ?? row.startedAt;

export function aggregateTokens(
  rows: readonly UsageRow[],
  now: number,
  options: AggregateOptions = {},
): TokenStats {
  const todayStart = localDayStart(now);
  const weekStart = localDayStart(now, 6);
  const tomorrowStart = localDayStart(now, -1);
  const roomKeyOf = options.roomKeyOf ?? ((row: UsageRow) => row.roomId ?? SESSIONS_KEY);
  const stats: TokenStats = { all: emptyWindow(), byAgent: new Map(), byRoom: new Map() };
  const window = (map: Map<string, TokenWindow>, key: string): TokenWindow => {
    let w = map.get(key);
    if (!w) {
      w = emptyWindow();
      map.set(key, w);
    }
    return w;
  };
  for (const row of rows) {
    // a turn that is still running has nothing to count yet: it shows up when it ends
    if (row.outcome === 'running') continue;
    const at = usageTime(row);
    if (at < weekStart || at >= tomorrowStart) continue;
    const parts = [
      stats.all,
      window(stats.byAgent, row.agentId),
      window(stats.byRoom, roomKeyOf(row)),
    ];
    for (const w of parts) {
      addTo(w.week, row.extra?.usage);
      if (at >= todayStart) addTo(w.today, row.extra?.usage);
    }
  }
  return stats;
}

export function bucketText(b: TokenBucket | undefined): string {
  if (!b || b.measured === 0) return '—';
  return compact(bucketTotal(b));
}

export function bucketDetail(b: TokenBucket | undefined): string {
  if (!b || b.measured === 0) {
    return b && b.turns > 0
      ? `${b.turns} ${b.turns === 1 ? 'turn' : 'turns'}, none reported its tokens`
      : 'No turns yet';
  }
  const parts = [
    `${compact(bucketFresh(b))} new`,
    `${compact(b.cacheRead)} cached`,
    `${compact(b.output)} out`,
  ];
  const note =
    b.measured < b.turns
      ? `${b.measured} of ${b.turns} turns reported their tokens`
      : `${b.turns} ${b.turns === 1 ? 'turn' : 'turns'}`;
  return `${parts.join(' · ')} · ${note}`;
}

export function tokensTodayLabel(w: TokenWindow | undefined): string | null {
  if (!w || w.today.measured === 0) return null;
  return `${bucketText(w.today)} tokens today`;
}
