// Rows of the `deliverable_requests` table (migration 24). All SQL for them lives here.

import type {
  DeliverableRequest,
  RequestType,
  StoredStatus,
} from '@shared/deliverableRequests/types';
import type { Db } from './types';

// The most requests kept; the oldest finished ones go first.
export const REQUESTS_KEEP = 500;
/** A finished (delivered or cancelled) request is forgotten after this long */
export const FINISHED_KEEP_MS = 60 * 24 * 60 * 60 * 1000;

interface Raw {
  id: string;
  room_id: string | null;
  agent_id: string;
  agent_name: string;
  type: RequestType;
  what: string;
  file_name: string;
  due_at: number | null;
  status: StoredStatus;
  created_at: number;
  sent_at: number | null;
  delivered_item_id: string | null;
  delivered_at: number | null;
  overdue_notified_at: number | null;
  updated_at: number;
}

const COLUMNS =
  'id, room_id, agent_id, agent_name, type, what, file_name, due_at, status, created_at, sent_at, delivered_item_id, delivered_at, overdue_notified_at, updated_at';

const toRequest = (r: Raw): DeliverableRequest => ({
  id: r.id,
  roomId: r.room_id,
  agentId: r.agent_id,
  agentName: r.agent_name,
  type: r.type,
  what: r.what,
  fileName: r.file_name,
  dueAt: r.due_at,
  status: r.status,
  createdAt: r.created_at,
  sentAt: r.sent_at,
  deliveredItemId: r.delivered_item_id,
  deliveredAt: r.delivered_at,
  overdueNotifiedAt: r.overdue_notified_at,
  updatedAt: r.updated_at,
});

export function listRequests(db: Db): DeliverableRequest[] {
  return db
    .all<Raw>(
      `SELECT ${COLUMNS} FROM deliverable_requests WHERE sent_at IS NOT NULL ORDER BY created_at, rowid`,
    )
    .map(toRequest);
}

export function getRequest(db: Db, id: string): DeliverableRequest | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM deliverable_requests WHERE id = ?`, [id])[0];
  return raw ? toRequest(raw) : null;
}

export function insertRequest(db: Db, r: DeliverableRequest): void {
  db.run(
    `INSERT INTO deliverable_requests (${COLUMNS}) VALUES (${Array(15).fill('?').join(', ')})`,
    [
      r.id,
      r.roomId,
      r.agentId,
      r.agentName,
      r.type,
      r.what,
      r.fileName,
      r.dueAt,
      r.status,
      r.createdAt,
      r.sentAt,
      r.deliveredItemId,
      r.deliveredAt,
      r.overdueNotifiedAt,
      r.updatedAt,
    ],
  );
}

export function setSent(db: Db, id: string, at: number): void {
  db.run('UPDATE deliverable_requests SET sent_at = ?, updated_at = ? WHERE id = ?', [at, at, id]);
}

export function setDue(db: Db, id: string, dueAt: number | null, now: number): void {
  db.run(
    'UPDATE deliverable_requests SET due_at = ?, overdue_notified_at = NULL, updated_at = ? WHERE id = ?',
    [dueAt, now, id],
  );
}

export function setAssignee(
  db: Db,
  id: string,
  agent: { id: string; name: string; roomId: string | null },
  now: number,
): void {
  db.run(
    'UPDATE deliverable_requests SET agent_id = ?, agent_name = ?, room_id = ?, sent_at = ?, updated_at = ? WHERE id = ?',
    [agent.id, agent.name, agent.roomId, now, now, id],
  );
}

export function setDelivered(db: Db, id: string, itemId: string | null, now: number): void {
  db.run(
    "UPDATE deliverable_requests SET status = 'delivered', delivered_item_id = ?, delivered_at = ?, updated_at = ? WHERE id = ?",
    [itemId, now, now, id],
  );
}

export function setCancelled(db: Db, id: string, now: number): void {
  db.run("UPDATE deliverable_requests SET status = 'cancelled', updated_at = ? WHERE id = ?", [
    now,
    id,
  ]);
}

export function setReopened(db: Db, id: string, now: number): void {
  db.run(
    "UPDATE deliverable_requests SET status = 'open', delivered_item_id = NULL, delivered_at = NULL, sent_at = ?, updated_at = ? WHERE id = ?",
    [now, now, id],
  );
}

export function setOverdueNotified(db: Db, id: string, at: number): void {
  db.run('UPDATE deliverable_requests SET overdue_notified_at = ? WHERE id = ?', [at, id]);
}

export function deleteRequest(db: Db, id: string): void {
  db.run('DELETE FROM deliverable_requests WHERE id = ?', [id]);
}

export function pruneRequests(db: Db, now: number): void {
  db.run('DELETE FROM deliverable_requests WHERE sent_at IS NULL AND created_at < ?', [
    now - 60 * 60 * 1000,
  ]);
  db.run("DELETE FROM deliverable_requests WHERE status != 'open' AND updated_at < ?", [
    now - FINISHED_KEEP_MS,
  ]);
  db.run(
    `DELETE FROM deliverable_requests WHERE rowid IN (
       SELECT rowid FROM deliverable_requests WHERE status != 'open'
       ORDER BY updated_at DESC, rowid DESC LIMIT -1 OFFSET ?)`,
    [REQUESTS_KEEP],
  );
}

export function countRequests(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM deliverable_requests')[0]?.n ?? 0;
}
