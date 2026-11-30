import { testsSummary } from './testOutcome';
import type { UpdateLine, UpdateTarget } from './updateBoard';

export const AWAY_MIN_MS = 15 * 60_000;
export const RECAP_MAX_LINES = 8;

export type RecapKind = 'needs' | 'failed' | 'done' | 'stopped';

export interface RecapLine {
  key: string;
  agentId: string;
  agentName: string;
  color: string | null;
  kind: RecapKind;
  // The sentence, e.g. "Scout: finished 3 turns · 5 files · tests passed".
  text: string;
  target: UpdateTarget;
}

export interface AwayRecap {
  from: number;
  to: number;
  awayMs: number;
  heading: string;
  lines: RecapLine[];
  more: number;
}

export function awayLabel(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} m`;
}

export function windowLines(lines: readonly UpdateLine[], from: number, to: number): UpdateLine[] {
  return lines.filter((line) => {
    if (line.kind === 'needs') return line.at <= to;
    if (line.kind === 'started' || line.kind === 'review' || line.running) return false;
    return line.at > from && line.at <= to;
  });
}

interface Tally {
  agentId: string;
  agentName: string;
  color: string | null;
  done: number;
  failed: number;
  stopped: number;
  testsFailed: number;
  testsPassed: number;
  files: number;
  needs: number;
  oldestWait: number | null;
  needsAt: number;
  newest: Partial<Record<RecapKind, { at: number; target: UpdateTarget }>>;
}

const FILES_FACT = /^(\d+) files?$/;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The sentence for one agent, from its counts only */
export function recapText(t: {
  agentName: string;
  done: number;
  failed: number;
  stopped: number;
  testsFailed: number;
  testsPassed: number;
  files: number;
  waitingMs: number | null;
  needs: number;
}): string {
  const parts: string[] = [];
  if (t.needs > 0 && t.waitingMs !== null) {
    parts.push(
      t.needs > 1
        ? `${t.needs} requests waiting on you ${awayLabel(t.waitingMs)}`
        : `waiting on you ${awayLabel(t.waitingMs)}`,
    );
  }
  if (t.failed > 0) parts.push(`${t.failed} failed`);
  if (t.done > 0) parts.push(`finished ${plural(t.done, 'turn', 'turns')}`);
  if (t.stopped > 0) parts.push(`${t.stopped} stopped`);
  if (t.files > 0) parts.push(plural(t.files, 'file', 'files'));
  // "tests passed" / "tests failed": the same words as the Updates board (shared/testOutcome.ts)
  const tests = testsSummary(t.testsFailed, t.testsPassed);
  if (tests) parts.push(tests);
  return `${t.agentName}: ${parts.join(' · ')}`;
}

export function buildAwayRecap(
  lines: readonly UpdateLine[],
  from: number,
  to: number,
): AwayRecap | null {
  const tallies = new Map<string, Tally>();
  const tallyOf = (line: UpdateLine): Tally => {
    let t = tallies.get(line.agentId);
    if (!t) {
      t = {
        agentId: line.agentId,
        agentName: line.agentName,
        color: line.color,
        done: 0,
        failed: 0,
        stopped: 0,
        testsFailed: 0,
        testsPassed: 0,
        files: 0,
        needs: 0,
        oldestWait: null,
        needsAt: 0,
        newest: {},
      };
      tallies.set(line.agentId, t);
    }
    return t;
  };
  const remember = (t: Tally, kind: RecapKind, line: UpdateLine): void => {
    const was = t.newest[kind];
    if (!was || line.at > was.at) t.newest[kind] = { at: line.at, target: line.target };
  };

  for (const line of windowLines(lines, from, to)) {
    const t = tallyOf(line);
    if (line.kind === 'needs') {
      t.needs += 1;
      const since = line.waitingSince ?? line.at;
      if (t.oldestWait === null || since < t.oldestWait) t.oldestWait = since;
      remember(t, 'needs', { ...line, target: { kind: 'chat', agentId: line.agentId } });
      continue;
    }
    if (line.kind === 'review') continue;
    for (const fact of line.facts) {
      const files = FILES_FACT.exec(fact);
      if (files) t.files += Number(files[1]);
    }
    // the line's typed test outcome (what the turn's last test command said), never its words
    if (line.kind === 'done' && line.tests === 'passed') t.testsPassed += 1;
    if (line.kind === 'done') t.done += 1;
    else if (line.kind === 'failed') {
      t.failed += 1;
      if (line.tests === 'failed') t.testsFailed += 1;
    } else if (line.kind === 'stopped') t.stopped += 1;
    if (line.kind === 'done' || line.kind === 'failed' || line.kind === 'stopped')
      remember(t, line.kind, line);
  }

  const rank = (t: Tally): number => (t.needs > 0 ? 0 : t.failed > 0 ? 1 : t.done > 0 ? 2 : 3);
  const ordered = [...tallies.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.oldestWait ?? Infinity) - (b.oldestWait ?? Infinity) ||
      (a.agentName < b.agentName ? -1 : a.agentName > b.agentName ? 1 : 0) ||
      (a.agentId < b.agentId ? -1 : 1),
  );
  if (ordered.length === 0) return null;

  const fit = ordered.length > RECAP_MAX_LINES ? RECAP_MAX_LINES - 1 : ordered.length;
  const out: RecapLine[] = ordered.slice(0, fit).map((t) => {
    const kind: RecapKind = t.needs > 0 ? 'needs' : t.failed > 0 ? 'failed' : t.done > 0 ? 'done' : 'stopped';
    const pick = t.newest[kind] ?? t.newest.done ?? t.newest.failed ?? t.newest.stopped;
    return {
      key: `recap:${t.agentId}`,
      agentId: t.agentId,
      agentName: t.agentName,
      color: t.color,
      kind,
      text: recapText({
        agentName: t.agentName,
        done: t.done,
        failed: t.failed,
        stopped: t.stopped,
        testsFailed: t.testsFailed,
        testsPassed: t.testsPassed,
        files: t.files,
        needs: t.needs,
        waitingMs: t.oldestWait === null ? null : Math.max(0, to - t.oldestWait),
      }),
      target: pick?.target ?? { kind: 'chat', agentId: t.agentId },
    };
  });
  const awayMs = Math.max(0, to - from);
  return {
    from,
    to,
    awayMs,
    heading: `While you were away (${awayLabel(awayMs)})`,
    lines: out,
    more: ordered.length - fit,
  };
}

/** What the gate looks at */
export interface RecapGate {
  awayMs: number;
  lineCount: number;
  onboardingDone: boolean;
  setupOpen: boolean;
  whatsNewShowing: boolean;
  /** A modal, the settings panel or similar covers the window */
  modalOpen: boolean;
}

// The short test: 15 minutes or more away, and something to say.
export function shouldShowRecap(awayMs: number, lineCount: number): boolean {
  return awayMs >= AWAY_MIN_MS && lineCount > 0;
}

// Whether the card may be on screen right now (it waits, rather than being dropped, while this is
// false)
export function recapMayShow(gate: RecapGate): boolean {
  return (
    shouldShowRecap(gate.awayMs, gate.lineCount) &&
    gate.onboardingDone &&
    !gate.setupOpen &&
    !gate.whatsNewShowing &&
    !gate.modalOpen
  );
}

export function lookStep(
  lastLooked: number,
  now: number,
  looking: boolean,
): { lastLooked: number; returnedAfter: number | null } {
  if (!looking) return { lastLooked, returnedAfter: null };
  const gap = now - lastLooked;
  return { lastLooked: Math.max(lastLooked, now), returnedAfter: gap >= AWAY_MIN_MS ? gap : null };
}
