// Crew Wrapped's lifetime archive (migration 21)

import { WRAPPED_ARCHIVE_MAX, parseArchived, toArchived } from '@shared/wrapped/archive';
import type { WrappedTurnRow } from '@shared/wrapped/types';
import type { Db } from './types';

export const wrappedKey = (agentId: string, turnId: string): string => `${agentId}\u0000${turnId}`;

export function archiveWrappedRows(
  db: Db,
  entries: readonly { turnId: string; row: WrappedTurnRow }[],
): void {
  for (const { turnId, row } of entries) {
    if (row.outcome === 'running') continue;
    const kept = toArchived(row);
    db.run(
      `INSERT INTO wrapped_turns (agent_id, turn_id, ended_at, row) VALUES (?, ?, ?, ?)
       ON CONFLICT(agent_id, turn_id) DO UPDATE SET ended_at = excluded.ended_at, row = excluded.row`,
      [row.agentId, turnId, kept.endedAt ?? kept.startedAt, JSON.stringify(kept)],
    );
  }
}

export function readWrappedArchive(db: Db): Map<string, WrappedTurnRow> {
  const out = new Map<string, WrappedTurnRow>();
  for (const r of db.all<{ agent_id: string; turn_id: string; row: string }>(
    'SELECT agent_id, turn_id, row FROM wrapped_turns',
  )) {
    const row = parseArchived(r.row);
    if (row) out.set(wrappedKey(r.agent_id, r.turn_id), row);
  }
  return out;
}

// The user forgot the history: the archive goes with it.
export function deleteWrappedArchive(db: Db): void {
  db.run('DELETE FROM wrapped_turns');
}

export function countWrappedArchive(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM wrapped_turns')[0]?.n ?? 0;
}

export function archivedKeys(db: Db): Set<string> {
  return new Set(
    db
      .all<{ agent_id: string; turn_id: string }>('SELECT agent_id, turn_id FROM wrapped_turns')
      .map((r) => wrappedKey(r.agent_id, r.turn_id)),
  );
}

// Past the cap the oldest kept turns go.
export function pruneWrappedArchive(db: Db, max: number = WRAPPED_ARCHIVE_MAX): void {
  db.run(
    `DELETE FROM wrapped_turns WHERE rowid NOT IN (
       SELECT rowid FROM wrapped_turns ORDER BY ended_at DESC, rowid DESC LIMIT ?
     )`,
    [max],
  );
}
