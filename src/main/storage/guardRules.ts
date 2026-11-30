// Rows of the `guard_rules` table (migration 8). All SQL for them lives here.

import type { GuardRule, GuardRuleAction, GuardRuleKind } from '@shared/guard';
import type { Db } from './types';

interface Raw {
  id: string;
  scope: string;
  kind: GuardRuleKind;
  pattern: string;
  action: GuardRuleAction;
  enabled: number;
  builtin: number;
  note: string;
  created_at: number;
}

const COLUMNS = 'id, scope, kind, pattern, action, enabled, builtin, note, created_at';

const toRule = (r: Raw): GuardRule => ({
  id: r.id,
  scope: r.scope,
  kind: r.kind,
  pattern: r.pattern,
  action: r.action,
  enabled: r.enabled === 1,
  builtin: r.builtin === 1,
  note: r.note,
  createdAt: r.created_at,
});

// Built-ins first (in the order they were made), then the user's own rules, oldest first.
export function listGuardRules(db: Db): GuardRule[] {
  return db
    .all<Raw>(`SELECT ${COLUMNS} FROM guard_rules ORDER BY builtin DESC, created_at, rowid`)
    .map(toRule);
}

export function getGuardRule(db: Db, id: string): GuardRule | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM guard_rules WHERE id = ?`, [id])[0];
  return raw ? toRule(raw) : null;
}

export function insertGuardRule(db: Db, rule: GuardRule): void {
  db.run(`INSERT INTO guard_rules (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    rule.id,
    rule.scope,
    rule.kind,
    rule.pattern,
    rule.action,
    rule.enabled ? 1 : 0,
    rule.builtin ? 1 : 0,
    rule.note,
    rule.createdAt,
  ]);
}

// change what an existing rule says (the caller decides which fields a built-in may change).
export function updateGuardRule(
  db: Db,
  id: string,
  fields: Pick<GuardRule, 'scope' | 'kind' | 'pattern' | 'action' | 'enabled' | 'note'>,
): void {
  db.run(
    'UPDATE guard_rules SET scope = ?, kind = ?, pattern = ?, action = ?, enabled = ?, note = ? WHERE id = ?',
    [
      fields.scope,
      fields.kind,
      fields.pattern,
      fields.action,
      fields.enabled ? 1 : 0,
      fields.note,
      id,
    ],
  );
}

export function setGuardRuleEnabled(db: Db, id: string, enabled: boolean): void {
  db.run('UPDATE guard_rules SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
}

export function deleteGuardRule(db: Db, id: string): void {
  db.run('DELETE FROM guard_rules WHERE id = ? AND builtin = 0', [id]);
}
