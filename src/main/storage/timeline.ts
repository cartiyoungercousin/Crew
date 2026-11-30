// Rows of the `timeline_events` table (migration 18)

import type { TimelineEntry, TimelineKind, TimelineTone } from '@shared/timeline';
import type { Db } from './types';

export const TIMELINE_MAX_ROWS = 500;
export const TIMELINE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

interface Raw {
  id: string;
  agent_id: string;
  ts: number;
  kind: TimelineKind;
  tone: TimelineTone;
  text: string;
}

const toEntry = (r: Raw): TimelineEntry => ({
  id: r.id,
  agentId: r.agent_id,
  ts: r.ts,
  kind: r.kind,
  tone: r.tone,
  text: r.text,
});

/** Newest first */
export function listTimelineRows(db: Db, limit: number = TIMELINE_MAX_ROWS): TimelineEntry[] {
  return db
    .all<Raw>(
      'SELECT id, agent_id, ts, kind, tone, text FROM timeline_events ORDER BY ts DESC, rowid DESC LIMIT ?',
      [limit],
    )
    .map(toEntry);
}

export function insertTimelineRow(db: Db, entry: TimelineEntry): void {
  db.run(
    'INSERT OR IGNORE INTO timeline_events (id, agent_id, ts, kind, tone, text) VALUES (?, ?, ?, ?, ?, ?)',
    [entry.id, entry.agentId, entry.ts, entry.kind, entry.tone, entry.text],
  );
}

export function pruneTimelineRows(
  db: Db,
  now: number,
  maxRows: number = TIMELINE_MAX_ROWS,
  keepMs: number = TIMELINE_KEEP_MS,
): void {
  db.run('DELETE FROM timeline_events WHERE ts < ?', [now - keepMs]);
  db.run(
    `DELETE FROM timeline_events WHERE rowid NOT IN (
       SELECT rowid FROM timeline_events ORDER BY ts DESC, rowid DESC LIMIT ?
     )`,
    [maxRows],
  );
}

export function deleteTimelineRowsOfAgent(db: Db, agentId: string): void {
  db.run('DELETE FROM timeline_events WHERE agent_id = ?', [agentId]);
}

export function countTimelineRows(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM timeline_events')[0]?.n ?? 0;
}
