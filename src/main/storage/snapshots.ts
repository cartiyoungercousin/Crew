// rows of the `snapshots` table (migration 7). All SQL for them lives here.

import type { Db } from './types';

export interface SnapshotRow {
  id: string;
  agentId: string;
  turnId: string;
  ref: string;
  createdAt: number;
  fileCount: number;
  warning: string | null;
  workspaceHash: string;
}

interface Raw {
  id: string;
  agent_id: string;
  turn_id: string;
  ref: string;
  created_at: number;
  file_count: number;
  warning: string | null;
  workspace_hash: string;
}

const COLUMNS = 'id, agent_id, turn_id, ref, created_at, file_count, warning, workspace_hash';

const toRow = (r: Raw): SnapshotRow => ({
  id: r.id,
  agentId: r.agent_id,
  turnId: r.turn_id,
  ref: r.ref,
  createdAt: r.created_at,
  fileCount: r.file_count,
  warning: r.warning,
  workspaceHash: r.workspace_hash,
});

export function insertSnapshot(db: Db, row: SnapshotRow): void {
  db.run(`INSERT INTO snapshots (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
    row.id,
    row.agentId,
    row.turnId,
    row.ref,
    row.createdAt,
    row.fileCount,
    row.warning,
    row.workspaceHash,
  ]);
}

export function listSnapshotRows(db: Db, agentId: string, workspaceHash?: string): SnapshotRow[] {
  const rows =
    workspaceHash === undefined
      ? db.all<Raw>(
          `SELECT ${COLUMNS} FROM snapshots WHERE agent_id = ? ORDER BY created_at DESC, rowid DESC`,
          [agentId],
        )
      : db.all<Raw>(
          `SELECT ${COLUMNS} FROM snapshots WHERE agent_id = ? AND workspace_hash = ?
           ORDER BY created_at DESC, rowid DESC`,
          [agentId, workspaceHash],
        );
  return rows.map(toRow);
}

/** The newest row of `turnId` for this agent in this folder */
export function getSnapshotRow(
  db: Db,
  agentId: string,
  turnId: string,
  workspaceHash: string,
): SnapshotRow | null {
  const raw = db.all<Raw>(
    `SELECT ${COLUMNS} FROM snapshots WHERE agent_id = ? AND turn_id = ? AND workspace_hash = ?
     ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    [agentId, turnId, workspaceHash],
  )[0];
  return raw ? toRow(raw) : null;
}

export function latestUsableSnapshot(
  db: Db,
  agentId: string,
  workspaceHash: string,
): SnapshotRow | null {
  const raw = db.all<Raw>(
    `SELECT ${COLUMNS} FROM snapshots WHERE agent_id = ? AND workspace_hash = ? AND ref <> ''
     ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    [agentId, workspaceHash],
  )[0];
  return raw ? toRow(raw) : null;
}

export function rowsBeyond(
  db: Db,
  agentId: string,
  workspaceHash: string,
  keep: number,
): SnapshotRow[] {
  return listSnapshotRows(db, agentId, workspaceHash).slice(keep);
}

/** Every row taken in one folder, for every agent that works there (newest first) */
export function listRowsForWorkspace(db: Db, workspaceHash: string): SnapshotRow[] {
  return db
    .all<Raw>(
      `SELECT ${COLUMNS} FROM snapshots WHERE workspace_hash = ? ORDER BY created_at DESC, rowid DESC`,
      [workspaceHash],
    )
    .map(toRow);
}

export function deleteSnapshotRow(db: Db, id: string): void {
  db.run('DELETE FROM snapshots WHERE id = ?', [id]);
}
