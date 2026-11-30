// Keeps the monitor's timeline in SQLite

import {
  TimelineLog,
  type TimelineEntry,
  type TimelineKind,
  type TimelineTone,
} from '@shared/timeline';
import type { AgentEvent } from '@shared/events';
import type { Db } from '../storage';
import {
  TIMELINE_KEEP_MS,
  TIMELINE_MAX_ROWS,
  deleteTimelineRowsOfAgent,
  insertTimelineRow,
  listTimelineRows,
  pruneTimelineRows,
} from '../storage/timeline';

// Prune every this many inserts (and once at start), so the table never grows far past its cap.
const PRUNE_EVERY = 25;

export interface TimelineRecorderOptions {
  db: Db;
  now?: () => number;
  maxRows?: number;
  keepMs?: number;
}

export class TimelineRecorder {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly maxRows: number;
  private readonly keepMs: number;
  // The log only remembers what each approval asked (so "You allowed" can say what); its own list
  // is not used.
  private readonly log = new TimelineLog(1);
  private sincePrune = 0;
  private lineSeq = 0;
  private known: Set<string> | null = null;

  constructor(options: TimelineRecorderOptions) {
    this.db = options.db;
    this.now = options.now ?? Date.now;
    this.maxRows = options.maxRows ?? TIMELINE_MAX_ROWS;
    this.keepMs = options.keepMs ?? TIMELINE_KEEP_MS;
    this.prune();
  }

  // One event from an agent: stored when it gets a line.
  handleEvent(event: AgentEvent): void {
    try {
      const entry = this.log.push(event);
      if (!entry) return;
      insertTimelineRow(this.db, entry);
      if (++this.sincePrune >= PRUNE_EVERY) this.prune();
    } catch {
      // the timeline is a convenience
    }
  }

  record(line: { agentId: string; kind: TimelineKind; tone: TimelineTone; text: string }): void {
    try {
      const ts = this.now();
      insertTimelineRow(this.db, { id: `${ts}-c${++this.lineSeq}`, ts, ...line });
      if (++this.sincePrune >= PRUNE_EVERY) this.prune();
    } catch {
      // see handleEvent
    }
  }

  list(): TimelineEntry[] {
    this.prune();
    return listTimelineRows(this.db, this.maxRows);
  }

  // The agent list changed: agents that were there before and are gone lose their lines (like the
  // window's log)
  agentsChanged(ids: readonly string[]): void {
    const now = new Set(ids);
    if (this.known) for (const id of this.known) if (!now.has(id)) this.forgetAgent(id);
    this.known = now;
  }

  forgetAgent(agentId: string): void {
    try {
      deleteTimelineRowsOfAgent(this.db, agentId);
    } catch {
      // see handleEvent
    }
  }

  private prune(): void {
    this.sincePrune = 0;
    try {
      pruneTimelineRows(this.db, this.now(), this.maxRows, this.keepMs);
    } catch {
      // see handleEvent
    }
  }
}
