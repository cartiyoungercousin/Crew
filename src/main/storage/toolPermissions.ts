// "Always allow in this workspace" rules (table tool_permissions, created in migration 1).

import { randomUUID } from 'node:crypto';
import type { Db } from './types';

/** Workspace paths are compared in one canonical spelling (slashes, trailing slash, case on Windows) */
export function normalizeWorkspace(path: string): string {
  const slashes = path.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[A-Za-z]:/.test(slashes) ? slashes.toLowerCase() : slashes;
}

export function isAlwaysAllowed(db: Db, workspace: string, key: string): boolean {
  return (
    db.all<{ n: number }>(
      'SELECT COUNT(*) AS n FROM tool_permissions WHERE workspace_path = ? AND tool_name = ?',
      [normalizeWorkspace(workspace), key],
    )[0]?.n === 1
  );
}

export function addAlwaysAllow(db: Db, workspace: string, key: string, now = Date.now()): void {
  db.run(
    `INSERT OR IGNORE INTO tool_permissions (id, workspace_path, tool_name, created_at)
     VALUES (?, ?, ?, ?)`,
    [randomUUID(), normalizeWorkspace(workspace), key, now],
  );
}

// Remove a rule. Returns true if one existed.
export function revokeAlwaysAllow(db: Db, workspace: string, key: string): boolean {
  const existed = isAlwaysAllowed(db, workspace, key);
  db.run('DELETE FROM tool_permissions WHERE workspace_path = ? AND tool_name = ?', [
    normalizeWorkspace(workspace),
    key,
  ]);
  return existed;
}

/** The keys always-allowed in one workspace, oldest first */
export function listAlwaysAllow(db: Db, workspace: string): string[] {
  return db
    .all<{ tool_name: string }>(
      'SELECT tool_name FROM tool_permissions WHERE workspace_path = ? ORDER BY created_at, rowid',
      [normalizeWorkspace(workspace)],
    )
    .map((row) => row.tool_name);
}
