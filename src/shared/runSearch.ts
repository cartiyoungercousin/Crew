import type { RunOutcome, TurnSummary } from './runRecord';

export type RunOutcomeFilter = 'any' | 'done' | 'failed' | 'stopped' | 'running';

export const OUTCOME_FILTERS: readonly { id: RunOutcomeFilter; label: string }[] = [
  { id: 'any', label: 'Any outcome' },
  { id: 'done', label: 'Finished' },
  { id: 'failed', label: 'Failed' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'running', label: 'Running' },
];

export interface RunQuery {
  // Words that must all appear in the prompt, the tool names, the file paths or the commands.
  text?: string;
  agentId?: string;
  roomId?: string;
  outcome?: RunOutcomeFilter;
  // Only turns in which at least one step failed.
  withFailures?: boolean;
  // Started at or after this time (ms since epoch).
  from?: number;
  to?: number;
  limit?: number;
  extras?: boolean;
}

export const DEFAULT_RUN_LIMIT = 200;
export const MAX_RUN_LIMIT = 400;
const MAX_TERMS = 8;
const MAX_TERM_LENGTH = 60;

export type SearchableRun = TurnSummary & { searchText?: string };

/** A row without its search words (what the window gets) */
export function withoutSearchText(row: SearchableRun): TurnSummary {
  return {
    agentId: row.agentId,
    turnId: row.turnId,
    agentName: row.agentName,
    roomId: row.roomId,
    terminal: row.terminal,
    title: row.title,
    startedAt: row.startedAt,
    ...(row.endedAt !== undefined ? { endedAt: row.endedAt } : {}),
    outcome: row.outcome,
    durationMs: row.durationMs,
    toolCount: row.toolCount,
    failedCount: row.failedCount,
    helperCount: row.helperCount,
    fileCount: row.fileCount,
    files: row.files,
    ...(row.extra !== undefined ? { extra: row.extra } : {}),
  };
}

const OUTCOMES_OF: Readonly<Record<Exclude<RunOutcomeFilter, 'any'>, readonly RunOutcome[]>> = {
  done: ['done'],
  failed: ['error', 'interrupted'],
  stopped: ['stopped', 'denied'],
  running: ['running'],
};

export function searchTerms(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/\\/g, '/')
    .split(/\s+/)
    .map((t) => t.trim().slice(0, MAX_TERM_LENGTH))
    .filter((t) => t !== '')
    .slice(0, MAX_TERMS);
}

/** Whether one row passes every part of the query */
export function matchesRun(row: SearchableRun, query: RunQuery): boolean {
  if (query.agentId !== undefined && query.agentId !== '' && row.agentId !== query.agentId)
    return false;
  if (query.roomId !== undefined && query.roomId !== '' && row.roomId !== query.roomId)
    return false;
  if (
    query.outcome !== undefined &&
    query.outcome !== 'any' &&
    !OUTCOMES_OF[query.outcome].includes(row.outcome)
  ) {
    return false;
  }
  if (query.withFailures === true && row.failedCount === 0 && row.outcome !== 'error') return false;
  if (query.from !== undefined && row.startedAt < query.from) return false;
  if (query.to !== undefined && row.startedAt >= query.to) return false;
  const terms = searchTerms(query.text);
  if (terms.length > 0) {
    const haystack = (row.searchText ?? `${row.title}\n${row.files.join('\n')}\n${row.agentName}`)
      .toLowerCase()
      .replace(/\\/g, '/');
    if (!terms.every((t) => haystack.includes(t))) return false;
  }
  return true;
}

export function filterRuns<T extends SearchableRun>(rows: readonly T[], query: RunQuery): T[] {
  const limit = Math.max(1, Math.min(MAX_RUN_LIMIT, Math.floor(query.limit ?? DEFAULT_RUN_LIMIT)));
  return rows
    .filter((r) => matchesRun(r, query))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit);
}

// A query made of whatever the window sent: strings are clipped, numbers checked, unknown fields
// dropped.
export function parseRunQuery(raw: unknown): RunQuery {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const query: RunQuery = {};
  if (typeof r.text === 'string') query.text = r.text.slice(0, 300);
  if (typeof r.agentId === 'string' && r.agentId !== '') query.agentId = r.agentId.slice(0, 200);
  if (typeof r.roomId === 'string' && r.roomId !== '') query.roomId = r.roomId.slice(0, 200);
  if (typeof r.outcome === 'string' && OUTCOME_FILTERS.some((o) => o.id === r.outcome)) {
    query.outcome = r.outcome as RunOutcomeFilter;
  }
  if (r.withFailures === true) query.withFailures = true;
  if (typeof r.from === 'number' && Number.isFinite(r.from)) query.from = r.from;
  if (typeof r.to === 'number' && Number.isFinite(r.to)) query.to = r.to;
  if (typeof r.limit === 'number' && Number.isFinite(r.limit)) query.limit = r.limit;
  if (r.extras === true) query.extras = true;
  return query;
}

export type DatePreset = 'any' | 'today' | 'week' | 'month';

export const DATE_PRESETS: readonly { id: DatePreset; label: string }[] = [
  { id: 'any', label: 'Any time' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
];

/** Midnight (local time) of the day a time falls on */
export function dayStart(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const DAY = 24 * 60 * 60 * 1000;

/** The `from` time of a preset (local days), or undefined for "any time" */
export function presetFrom(preset: DatePreset, now: number): number | undefined {
  switch (preset) {
    case 'today':
      return dayStart(now);
    case 'week':
      return dayStart(now) - 6 * DAY;
    case 'month':
      return dayStart(now) - 29 * DAY;
    default:
      return undefined;
  }
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayLabel(ts: number, now: number): string {
  const start = dayStart(ts);
  const today = dayStart(now);
  const days = Math.round((today - start) / DAY);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(ts);
  if (days < 7) return WEEKDAYS[d.getDay()] ?? '';
  return `${d.getDate()} ${MONTHS[d.getMonth()] ?? ''}${new Date(now).getFullYear() === d.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

export interface RunDay<T> {
  label: string;
  rows: T[];
}

/** The rows (already newest first) as one group per day */
export function groupRunsByDay<T extends { startedAt: number }>(
  rows: readonly T[],
  now: number,
): RunDay<T>[] {
  const out: RunDay<T>[] = [];
  let currentKey = Number.NaN;
  for (const row of rows) {
    const key = dayStart(row.startedAt);
    if (key !== currentKey) {
      out.push({ label: dayLabel(row.startedAt, now), rows: [] });
      currentKey = key;
    }
    out[out.length - 1]!.rows.push(row);
  }
  return out;
}
