// Storage for arming: ArmGrants, the automated-turn counter and the trigger log (migration 16).

import type { QuietHours } from '@shared/workflow';
import type {
  ArmGrant,
  GrantStatus,
  SnoozeReason,
  TriggerEventRecord,
  TriggerOutcome,
} from '@shared/workflowArming';
import type { TriggerKind } from '@shared/workflowTriggers';
import type { Db } from './types';

interface GrantRow {
  id: string;
  workflow_id: string;
  per_run_budget: number;
  per_day_budget: number;
  armed_at: number;
  status: string;
  snooze_reason: string | null;
  quiet_start: number | null;
  quiet_end: number | null;
  disarmed_at: number | null;
  disarm_reason: string | null;
}

const COLUMNS =
  'id, workflow_id, per_run_budget, per_day_budget, armed_at, status, snooze_reason, quiet_start, quiet_end, disarmed_at, disarm_reason';

function toGrant(r: GrantRow): ArmGrant {
  const quiet: QuietHours | null =
    r.quiet_start !== null && r.quiet_end !== null
      ? { start: r.quiet_start, end: r.quiet_end }
      : null;
  return {
    id: r.id,
    workflowId: r.workflow_id,
    perRunBudget: r.per_run_budget,
    perDayBudget: r.per_day_budget,
    armedAt: r.armed_at,
    status: r.status as GrantStatus,
    snoozeReason: (r.snooze_reason as SnoozeReason | null) ?? null,
    quiet,
    disarmedAt: r.disarmed_at,
    disarmReason: r.disarm_reason,
  };
}

export function listGrants(db: Db): ArmGrant[] {
  return db
    .all<GrantRow>(`SELECT ${COLUMNS} FROM arm_grants ORDER BY armed_at, rowid`)
    .map(toGrant);
}

export function getGrant(db: Db, workflowId: string): ArmGrant | null {
  const row = db.all<GrantRow>(`SELECT ${COLUMNS} FROM arm_grants WHERE workflow_id = ?`, [
    workflowId,
  ])[0];
  return row ? toGrant(row) : null;
}

export function upsertGrant(db: Db, grant: ArmGrant): void {
  db.run(
    `INSERT INTO arm_grants
       (id, workflow_id, per_run_budget, per_day_budget, armed_at, status, snooze_reason,
        quiet_start, quiet_end, disarmed_at, disarm_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (workflow_id) DO UPDATE SET
       id = excluded.id, per_run_budget = excluded.per_run_budget,
       per_day_budget = excluded.per_day_budget, armed_at = excluded.armed_at,
       status = excluded.status, snooze_reason = excluded.snooze_reason,
       quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
       disarmed_at = excluded.disarmed_at, disarm_reason = excluded.disarm_reason`,
    [
      grant.id,
      grant.workflowId,
      grant.perRunBudget,
      grant.perDayBudget,
      grant.armedAt,
      grant.status,
      grant.snoozeReason,
      grant.quiet?.start ?? null,
      grant.quiet?.end ?? null,
      grant.disarmedAt,
      grant.disarmReason,
    ],
  );
}

export function setGrantStatus(
  db: Db,
  workflowId: string,
  status: GrantStatus,
  snoozeReason: SnoozeReason | null,
  now: number,
  disarmReason: string | null = null,
): void {
  db.run(
    `UPDATE arm_grants SET status = ?, snooze_reason = ?, disarmed_at = ?, disarm_reason = ?
     WHERE workflow_id = ?`,
    [
      status,
      status === 'snoozed' ? snoozeReason : null,
      status === 'disarmed' ? now : null,
      status === 'disarmed' ? disarmReason : null,
      workflowId,
    ],
  );
}

// Edit disarms: called by saveWorkflow in the same transaction when the definition changed.
export function disarmForEdit(db: Db, workflowId: string, now: number): void {
  db.run(
    `UPDATE arm_grants SET status = 'disarmed', snooze_reason = NULL, disarmed_at = ?, disarm_reason = ?
     WHERE workflow_id = ? AND status != 'disarmed'`,
    [
      now,
      'You edited the workflow, so it was disarmed. Arm it again to confirm the new version.',
      workflowId,
    ],
  );
}

export function snoozeAllOnRestart(db: Db): number {
  const armed =
    db.all<{ n: number }>("SELECT COUNT(*) AS n FROM arm_grants WHERE status = 'armed'")[0]?.n ?? 0;
  db.run(
    "UPDATE arm_grants SET status = 'snoozed', snooze_reason = 'restart' WHERE status = 'armed'",
  );
  return armed;
}

export function recordAutomatedTurn(
  db: Db,
  row: { ts: number; grantId: string; workflowId: string; runId: string; triggerEventId: string },
): void {
  db.run(
    `INSERT INTO automated_turns (ts, grant_id, workflow_id, run_id, trigger_event_id)
     VALUES (?, ?, ?, ?, ?)`,
    [row.ts, row.grantId, row.workflowId, row.runId, row.triggerEventId],
  );
}

export function countAutomatedTurns(db: Db, since: number, workflowId?: string): number {
  return (
    db.all<{ n: number }>(
      workflowId === undefined
        ? 'SELECT COUNT(*) AS n FROM automated_turns WHERE ts >= ?'
        : 'SELECT COUNT(*) AS n FROM automated_turns WHERE ts >= ? AND workflow_id = ?',
      workflowId === undefined ? [since] : [since, workflowId],
    )[0]?.n ?? 0
  );
}

export function countRunTurns(db: Db, runId: string): number {
  return (
    db.all<{ n: number }>('SELECT COUNT(*) AS n FROM automated_turns WHERE run_id = ?', [runId])[0]
      ?.n ?? 0
  );
}

export function recordTriggerEvent(
  db: Db,
  row: {
    id: string;
    ts: number;
    workflowId: string;
    kind: TriggerKind;
    summary: string;
    outcome: TriggerOutcome;
    runId: string | null;
  },
): void {
  db.run(
    `INSERT INTO trigger_events (id, ts, workflow_id, kind, summary, outcome, run_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.ts, row.workflowId, row.kind, row.summary.slice(0, 300), row.outcome, row.runId],
  );
}

export function setTriggerEventRun(db: Db, id: string, runId: string): void {
  db.run('UPDATE trigger_events SET run_id = ? WHERE id = ?', [runId, id]);
}

export function listTriggerEvents(
  db: Db,
  limit = 50,
  onlyDropped = false,
  since = 0,
): TriggerEventRecord[] {
  return db
    .all<{
      id: string;
      ts: number;
      workflow_id: string;
      kind: string;
      summary: string;
      outcome: string;
      run_id: string | null;
    }>(
      `SELECT id, ts, workflow_id, kind, summary, outcome, run_id FROM trigger_events
       WHERE ts >= ? ${onlyDropped ? "AND outcome != 'started'" : ''}
       ORDER BY ts DESC, rowid DESC LIMIT ?`,
      [since, Math.max(1, Math.min(500, limit))],
    )
    .map((r) => ({
      id: r.id,
      ts: r.ts,
      workflowId: r.workflow_id,
      kind: r.kind as TriggerKind,
      summary: r.summary,
      outcome: r.outcome as TriggerOutcome,
      runId: r.run_id,
    }));
}

export function lastStartedTrigger(db: Db, workflowId: string): number | null {
  return (
    db.all<{ ts: number }>(
      "SELECT ts FROM trigger_events WHERE workflow_id = ? AND outcome = 'started' ORDER BY ts DESC LIMIT 1",
      [workflowId],
    )[0]?.ts ?? null
  );
}

export function countStartedTriggers(db: Db, workflowId: string, since: number): number {
  return (
    db.all<{ n: number }>(
      "SELECT COUNT(*) AS n FROM trigger_events WHERE workflow_id = ? AND outcome = 'started' AND ts >= ?",
      [workflowId, since],
    )[0]?.n ?? 0
  );
}
