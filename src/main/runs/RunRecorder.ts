// Keeps what the Run view draws

import type { AgentEvent } from '@shared/events';
import {
  RunTracker,
  runExtras,
  runSearchText,
  summarizeRun,
  type RunBuilder,
  type RunExtras,
  type RunMeta,
  type TurnSummary,
  type RunTurn,
} from '@shared/runRecord';
import {
  filterRuns,
  withoutSearchText,
  type RunQuery,
  type SearchableRun,
} from '@shared/runSearch';
import { foldTurn } from '@shared/wrapped/fold';
import { mergeWrappedRows } from '@shared/wrapped/archive';
import type { WrappedTurnRow } from '@shared/wrapped/types';
import type { Db } from '../storage';
import {
  RUN_KEEP_MS,
  RUN_KEEP_TURNS,
  deleteAllRuns,
  deleteRunsOfAgent,
  getRunTurn,
  listRunRows,
  markRunningInterrupted,
  pruneRuns,
  upsertRun,
} from '../storage/runs';
import {
  archiveWrappedRows,
  archivedKeys,
  deleteWrappedArchive,
  pruneWrappedArchive,
  readWrappedArchive,
} from '../storage/wrappedArchive';

const SAVE_EVERY_EVENTS = 40;
const SAVE_EVERY_MS = 3000;
const PRUNE_EVERY = 20;
const EXTRAS_CACHE_MAX = 600;

export interface RunRecorderOptions {
  db: Db;
  describe: (agentId: string) => RunMeta | null;
  now?: () => number;
  keepTurns?: number;
  keepMs?: number;
}

export class RunRecorder {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly keepTurns: number;
  private readonly keepMs: number;
  private readonly tracker: RunTracker;
  private readonly pending = new Map<string, { events: number; savedAt: number }>();
  private finished = 0;
  private readonly extrasCache = new Map<string, RunExtras>();
  /** The same for Crew Wrapped: a finished turn folded to its few numbers */
  private readonly wrappedCache = new Map<string, WrappedTurnRow>();
  private known: Set<string> | null = null;

  constructor(options: RunRecorderOptions) {
    this.db = options.db;
    this.now = options.now ?? Date.now;
    this.keepTurns = options.keepTurns ?? RUN_KEEP_TURNS;
    this.keepMs = options.keepMs ?? RUN_KEEP_MS;
    this.tracker = new RunTracker(options.describe);
    try {
      markRunningInterrupted(this.db);
    } catch {
      // history is a convenience
    }
    this.seedArchive();
    this.prune();
  }

  handleEvent(event: AgentEvent): void {
    if (event.replay) return;
    try {
      const builder = this.tracker.handle(event);
      if (!builder) return;
      const key = `${event.agentId}\u0000${event.turnId}`;
      const ended = builder.turn.outcome !== 'running';
      const state = this.pending.get(key) ?? { events: 0, savedAt: 0 };
      state.events += 1;
      const now = this.now();
      if (
        event.type === 'turn_start' ||
        event.type === 'turn_end' ||
        ended ||
        state.events >= SAVE_EVERY_EVENTS ||
        now - state.savedAt >= SAVE_EVERY_MS
      ) {
        this.save(builder, now);
        state.events = 0;
        state.savedAt = now;
        if (event.type === 'turn_end' && ++this.finished % PRUNE_EVERY === 0) this.prune();
      }
      if (event.type === 'turn_end') this.pending.delete(key);
      else this.pending.set(key, state);
    } catch {
      // see above
    }
  }

  private save(builder: RunBuilder, now: number): void {
    upsertRun(this.db, builder.turn, now);
    // A turn that is over goes into Crew Wrapped's lifetime archive too (again when a late event
    // changes it).
    if (builder.turn.outcome !== 'running') {
      try {
        archiveWrappedRows(this.db, [{ turnId: builder.turn.turnId, row: foldTurn(builder.turn) }]);
      } catch {
        // Wrapped is a convenience
      }
    }
  }

  private seedArchive(): void {
    try {
      const kept = archivedKeys(this.db);
      const entries: { turnId: string; row: WrappedTurnRow }[] = [];
      for (const s of listRunRows(this.db)) {
        if (s.outcome === 'running' || kept.has(`${s.agentId}\u0000${s.turnId}`)) continue;
        const turn = this.get(s.agentId, s.turnId);
        if (turn && turn.outcome !== 'running') {
          entries.push({ turnId: turn.turnId, row: foldTurn(turn) });
        }
      }
      if (entries.length > 0) this.db.transaction(() => archiveWrappedRows(this.db, entries));
    } catch {
      // see save
    }
  }

  /** Matching turns, newest first, without their steps */
  list(query: RunQuery = {}): TurnSummary[] {
    const now = this.now();
    const rows = new Map<string, SearchableRun>();
    const live = new Map<string, RunTurn>();
    try {
      for (const row of listRunRows(this.db)) rows.set(`${row.agentId}\u0000${row.turnId}`, row);
    } catch {
      // an unreadable table: only the live turns
    }
    for (const turn of this.liveTurns()) {
      live.set(`${turn.agentId}0000${turn.turnId}`, turn);
      rows.set(`${turn.agentId}\u0000${turn.turnId}`, {
        ...summarizeRun(turn, now),
        searchText: runSearchText(turn),
      });
    }
    const matching = filterRuns([...rows.values()], query);
    if (query.extras === true) {
      for (const row of matching) {
        const key = `${row.agentId}0000${row.turnId}`;
        const turn = live.get(key);
        const extra = turn ? runExtras(turn) : this.storedExtras(key, row.agentId, row.turnId);
        if (extra) row.extra = extra;
      }
    }
    return matching.map(withoutSearchText);
  }

  wrappedRows(): { rows: WrappedTurnRow[]; historyFull: boolean } {
    // With the lifetime archive (migration 21) the answer is every turn Crew ever recorded
    const recent = this.recentWrappedRows();
    let archived: Map<string, WrappedTurnRow> | null = null;
    try {
      archived = readWrappedArchive(this.db);
    } catch {
      // no archive table: the history alone
    }
    if (!archived || archived.size === 0) {
      return { rows: recent.rows.map((r) => r.row), historyFull: recent.historyFull };
    }
    return { rows: mergeWrappedRows(archived, recent.rows), historyFull: false };
  }

  private recentWrappedRows(): {
    rows: { key: string; row: WrappedTurnRow }[];
    historyFull: boolean;
  } {
    let summaries: SearchableRun[] = [];
    try {
      summaries = listRunRows(this.db);
    } catch {
      // an unreadable table: nothing to count
    }
    const rows: { key: string; row: WrappedTurnRow }[] = [];
    for (const s of summaries) {
      if (s.outcome === 'running') continue;
      const key = `${s.agentId}\u0000${s.turnId}`;
      let row = this.wrappedCache.get(key);
      if (!row) {
        const turn = this.get(s.agentId, s.turnId);
        if (!turn || turn.outcome === 'running') continue;
        row = foldTurn(turn);
        this.wrappedCache.set(key, row);
        if (this.wrappedCache.size > EXTRAS_CACHE_MAX) {
          const oldest = this.wrappedCache.keys().next().value;
          if (oldest !== undefined) this.wrappedCache.delete(oldest);
        }
      }
      rows.push({ key, row });
    }
    return { rows, historyFull: summaries.length >= this.keepTurns };
  }

  private storedExtras(key: string, agentId: string, turnId: string): RunExtras | undefined {
    const known = this.extrasCache.get(key);
    if (known) return known;
    const turn = this.get(agentId, turnId);
    if (!turn) return undefined;
    const extra = runExtras(turn);
    // a turn that is still running is read again next time
    if (turn.outcome !== 'running') {
      this.extrasCache.set(key, extra);
      if (this.extrasCache.size > EXTRAS_CACHE_MAX) {
        const oldest = this.extrasCache.keys().next().value;
        if (oldest !== undefined) this.extrasCache.delete(oldest);
      }
    }
    return extra;
  }

  get(agentId: string, turnId: string): RunTurn | null {
    const live = this.tracker.get(agentId, turnId);
    if (live) return live.turn;
    try {
      return getRunTurn(this.db, agentId, turnId);
    } catch {
      return null;
    }
  }

  private liveTurns(): RunTurn[] {
    // The tracker keeps the last few turns of each agent: the running one and the ones that just
    // ended
    return this.tracker.recent().map((b) => b.turn);
  }

  // The agent list changed: agents that were there and are gone lose their own turns (a terminal
  // session's stay)
  agentsChanged(ids: readonly string[]): void {
    const now = new Set(ids);
    if (this.known) for (const id of this.known) if (!now.has(id)) this.forgetAgent(id);
    this.known = now;
  }

  forgetAgent(agentId: string): void {
    try {
      deleteRunsOfAgent(this.db, agentId);
    } catch {
      // see handleEvent
    }
    // A live record of an agent that was removed goes too, unless it was a terminal session.
    for (const b of this.tracker.recent()) {
      if (b.turn.agentId === agentId && !b.turn.terminal)
        this.tracker.forgetTurn(agentId, b.turn.turnId);
    }
  }

  clear(): number {
    let removed = 0;
    this.extrasCache.clear();
    this.wrappedCache.clear();
    try {
      removed = listRunRows(this.db).length;
      deleteAllRuns(this.db);
    } catch {
      // see handleEvent
    }
    // "Forget all of it?": Crew Wrapped's lifetime numbers go too
    try {
      deleteWrappedArchive(this.db);
    } catch {
      // see save
    }
    for (const b of this.tracker.recent()) {
      if (b.turn.outcome !== 'running') this.tracker.forgetTurn(b.turn.agentId, b.turn.turnId);
      else this.save(b, this.now());
    }
    return removed;
  }

  private prune(): void {
    try {
      pruneRuns(this.db, this.now(), this.keepTurns, this.keepMs);
    } catch {
      // see handleEvent
    }
    try {
      pruneWrappedArchive(this.db);
    } catch {
      // see save
    }
  }
}
