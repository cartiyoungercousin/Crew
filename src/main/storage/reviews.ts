// Rows of the `reviews` table (migration 9). All SQL for them lives here.

import type { ReviewItem, ReviewStatus } from '@shared/review';
import type { Db } from './types';

export interface ReviewRow extends ReviewItem {
  workspaceHash: string;
  afterRef: string;
}

interface Raw {
  id: string;
  agent_id: string;
  turn_id: string;
  title: string;
  files: string;
  status: ReviewStatus;
  created_at: number;
  resolved_at: number | null;
  workspace_hash: string;
  after_ref: string;
  commit_sha: string | null;
  merged_sha: string | null;
  note: string | null;
}

const COLUMNS =
  'id, agent_id, turn_id, title, files, status, created_at, resolved_at, workspace_hash, after_ref, commit_sha, merged_sha, note';

function parseFiles(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

const toRow = (r: Raw): ReviewRow => ({
  id: r.id,
  agentId: r.agent_id,
  turnId: r.turn_id,
  title: r.title,
  files: parseFiles(r.files),
  status: r.status,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
  commitSha: r.commit_sha,
  mergedSha: r.merged_sha,
  note: r.note,
  workspaceHash: r.workspace_hash,
  afterRef: r.after_ref,
});

export function insertReview(db: Db, row: ReviewRow): void {
  db.run(`INSERT INTO reviews (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    row.id,
    row.agentId,
    row.turnId,
    row.title,
    JSON.stringify(row.files),
    row.status,
    row.createdAt,
    row.resolvedAt,
    row.workspaceHash,
    row.afterRef,
    row.commitSha,
    row.mergedSha,
    row.note,
  ]);
}

export function getReviewRow(db: Db, id: string): ReviewRow | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM reviews WHERE id = ?`, [id])[0];
  return raw ? toRow(raw) : null;
}

export function getReviewRowForTurn(db: Db, agentId: string, turnId: string): ReviewRow | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM reviews WHERE agent_id = ? AND turn_id = ?`, [
    agentId,
    turnId,
  ])[0];
  return raw ? toRow(raw) : null;
}

// Newest first. Pending ones are always included; resolved ones are capped to the newest `recent`.
export function listReviewRows(db: Db, recent = 100): ReviewRow[] {
  const pending = db.all<Raw>(
    `SELECT ${COLUMNS} FROM reviews WHERE status = 'pending' ORDER BY created_at DESC, rowid DESC`,
  );
  const done = db.all<Raw>(
    `SELECT ${COLUMNS} FROM reviews WHERE status <> 'pending' ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    [recent],
  );
  return [...pending, ...done].map(toRow).sort((a, b) => b.createdAt - a.createdAt);
}

export function setReviewStatus(
  db: Db,
  id: string,
  status: ReviewStatus,
  fields: { resolvedAt?: number | null; note?: string | null } = {},
): void {
  db.run('UPDATE reviews SET status = ?, resolved_at = ?, note = COALESCE(?, note) WHERE id = ?', [
    status,
    fields.resolvedAt ?? null,
    fields.note ?? null,
    id,
  ]);
}

export function setReviewCommit(db: Db, id: string, sha: string): void {
  db.run('UPDATE reviews SET commit_sha = ? WHERE id = ?', [sha, id]);
}

export function setReviewMerged(db: Db, id: string, sha: string): void {
  db.run('UPDATE reviews SET merged_sha = ? WHERE id = ?', [sha, id]);
}
