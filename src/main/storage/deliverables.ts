// Rows of the `deliverables` table (migration 23): one output an agent produced each.

import type {
  DeliverableKind,
  DeliverableReason,
  DeliverableSource,
} from '@shared/deliverables/types';
import type { Db } from './types';

/** At most this many rows are kept: the newest, and every pinned one */
export const DELIVERABLES_KEEP = 2000;

export interface DeliverableRow {
  id: string;
  source: DeliverableSource;
  kind: DeliverableKind;
  ext: string;
  title: string;
  name: string;
  path: string;
  root: string;
  relPath: string;
  agentId: string;
  agentName: string;
  engine: string;
  roomId: string | null;
  project: string;
  turnId: string;
  size: number;
  excerpt: string;
  prompt: string;
  reason: DeliverableReason;
  createdAt: number;
  updatedAt: number;
  viewedAt: number | null;
  pinned: boolean;
  hidden: boolean;
}

interface Raw {
  id: string;
  source: DeliverableSource;
  kind: DeliverableKind;
  ext: string;
  title: string;
  name: string;
  path: string;
  root: string;
  rel_path: string;
  agent_id: string;
  agent_name: string;
  engine: string;
  room_id: string | null;
  project: string;
  turn_id: string;
  size: number;
  excerpt: string;
  prompt: string;
  reason: DeliverableReason;
  created_at: number;
  updated_at: number;
  viewed_at: number | null;
  pinned: number;
  hidden: number;
}

const COLUMNS =
  'id, source, kind, ext, title, name, path, root, rel_path, agent_id, agent_name, engine, room_id, project, turn_id, size, excerpt, prompt, reason, created_at, updated_at, viewed_at, pinned, hidden';

function toRow(r: Raw): DeliverableRow {
  return {
    id: r.id,
    source: r.source,
    kind: r.kind,
    ext: r.ext,
    title: r.title,
    name: r.name,
    path: r.path,
    root: r.root,
    relPath: r.rel_path,
    agentId: r.agent_id,
    agentName: r.agent_name,
    engine: r.engine,
    roomId: r.room_id,
    project: r.project,
    turnId: r.turn_id,
    size: r.size,
    excerpt: r.excerpt,
    prompt: r.prompt,
    reason: r.reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    viewedAt: r.viewed_at,
    pinned: r.pinned === 1,
    hidden: r.hidden === 1,
  };
}

export type DeliverableInput = Omit<
  DeliverableRow,
  'createdAt' | 'viewedAt' | 'pinned' | 'hidden'
> & {
  /** The row's first time, used only when the row is new */
  at: number;
  viewed?: boolean;
};

export function upsertDeliverable(db: Db, input: DeliverableInput): { isNew: boolean } {
  const had = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM deliverables WHERE id = ?', [
    input.id,
  ])[0]?.n;
  if (had === 1) {
    db.run(
      `UPDATE deliverables SET kind = ?, ext = ?, title = ?, name = ?, path = ?, root = ?, rel_path = ?, agent_id = ?, agent_name = ?,
         engine = ?, room_id = ?, project = ?, turn_id = ?, size = ?, excerpt = ?, prompt = ?, reason = ?,
         updated_at = MAX(updated_at, ?) WHERE id = ?`,
      [
        input.kind,
        input.ext,
        input.title,
        input.name,
        input.path,
        input.root,
        input.relPath,
        input.agentId,
        input.agentName,
        input.engine,
        input.roomId,
        input.project,
        input.turnId,
        input.size,
        input.excerpt,
        input.prompt,
        input.reason,
        input.updatedAt,
        input.id,
      ],
    );
    return { isNew: false };
  }
  db.run(`INSERT INTO deliverables (${COLUMNS}) VALUES (${Array(24).fill('?').join(', ')})`, [
    input.id,
    input.source,
    input.kind,
    input.ext,
    input.title,
    input.name,
    input.path,
    input.root,
    input.relPath,
    input.agentId,
    input.agentName,
    input.engine,
    input.roomId,
    input.project,
    input.turnId,
    input.size,
    input.excerpt,
    input.prompt,
    input.reason,
    input.at,
    input.updatedAt,
    input.viewed ? input.updatedAt : null,
    0,
    0,
  ]);
  return { isNew: true };
}

export function getDeliverable(db: Db, id: string): DeliverableRow | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM deliverables WHERE id = ?`, [id])[0];
  return raw ? toRow(raw) : null;
}

export function listDeliverableRows(db: Db, limit: number = DELIVERABLES_KEEP): DeliverableRow[] {
  return db
    .all<Raw>(
      `SELECT ${COLUMNS} FROM deliverables
       WHERE pinned = 1 OR rowid IN (SELECT rowid FROM deliverables ORDER BY updated_at DESC, rowid DESC LIMIT ?)
       ORDER BY updated_at DESC, rowid DESC`,
      [limit],
    )
    .map(toRow);
}

export function countDeliverables(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM deliverables')[0]?.n ?? 0;
}

export function setPinned(db: Db, id: string, pinned: boolean): boolean {
  return changed(db, 'UPDATE deliverables SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, id], id);
}

export function setRoomId(db: Db, id: string, roomId: string): boolean {
  return changed(db, 'UPDATE deliverables SET room_id = ? WHERE id = ?', [roomId, id], id);
}

export function setHidden(db: Db, id: string, hidden: boolean): boolean {
  return changed(db, 'UPDATE deliverables SET hidden = ? WHERE id = ?', [hidden ? 1 : 0, id], id);
}

export function setViewedAt(db: Db, id: string, at: number | null): boolean {
  return changed(db, 'UPDATE deliverables SET viewed_at = ? WHERE id = ?', [at, id], id);
}

function changed(db: Db, sql: string, params: (string | number | null)[], id: string): boolean {
  const had = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM deliverables WHERE id = ?', [id])[0]
    ?.n;
  if (had !== 1) return false;
  db.run(sql, params);
  return true;
}

// The snapshot paths of the replies that would be dropped by a prune (so the files can go with
// them)
export function pruneDeliverables(db: Db, keep: number = DELIVERABLES_KEEP): string[] {
  const doomed = db.all<{ id: string; source: string; path: string }>(
    `SELECT id, source, path FROM deliverables
     WHERE pinned = 0 AND rowid NOT IN (SELECT rowid FROM deliverables ORDER BY updated_at DESC, rowid DESC LIMIT ?)`,
    [keep],
  );
  for (const row of doomed) db.run('DELETE FROM deliverables WHERE id = ?', [row.id]);
  return doomed.filter((r) => r.source === 'reply').map((r) => r.path);
}
