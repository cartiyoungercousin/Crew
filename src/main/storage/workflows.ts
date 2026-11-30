import { randomUUID } from 'node:crypto';
import {
  RESULT_EXCERPT_CHARS,
  type SaveWorkflowInput,
  type Step,
  type Workflow,
  type WorkflowRunStatus,
} from '@shared/workflow';
import {
  parseDefinition,
  serializeDefinition,
  v1StepsToV2,
  type WorkflowDefinition,
} from '@shared/workflowDefinition';
import type {
  RunEvent,
  RunEventData,
  RunEventType,
  RunHistoryFilter,
  RunSummary,
} from '@shared/workflowHistory';
import { MANUAL_TRIGGER } from '@shared/workflowTriggers';
import { disarmForEdit } from './arming';
import type { Db } from './types';

interface WorkflowRow {
  id: string;
  name: string;
  created_at: number;
  updated_at: number;
  schema_version: number;
  definition: string;
}

const COLUMNS = 'id, name, created_at, updated_at, schema_version, definition';

function definitionOf(db: Db, row: WorkflowRow): WorkflowDefinition {
  const parsed = row.schema_version >= 2 ? parseDefinition(row.definition) : null;
  if (parsed) return parsed;
  // A v1 row that was never converted (or a damaged definition): read its old step rows.
  const steps = db
    .all<{ id: string; agent_id: string; instruction_template: string }>(
      'SELECT id, agent_id, instruction_template FROM workflow_steps WHERE workflow_id = ? ORDER BY position',
      [row.id],
    )
    .map((s) => ({ id: s.id, agentId: s.agent_id, instructionTemplate: s.instruction_template }));
  return steps.length > 0 || row.schema_version < 2
    ? v1StepsToV2(steps)
    : { steps: [], trigger: MANUAL_TRIGGER, workspacePath: '', templateId: null };
}

function assemble(db: Db, row: WorkflowRow): Workflow {
  const def = definitionOf(db, row);
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    steps: def.steps,
    trigger: def.trigger,
    workspacePath: def.workspacePath,
    templateId: def.templateId,
  };
}

export function listWorkflows(db: Db): Workflow[] {
  return db
    .all<WorkflowRow>(`SELECT ${COLUMNS} FROM workflows ORDER BY created_at, rowid`)
    .map((row) => assemble(db, row));
}

export function getWorkflow(db: Db, id: string): Workflow | null {
  const row = db.all<WorkflowRow>(`SELECT ${COLUMNS} FROM workflows WHERE id = ?`, [id])[0];
  return row ? assemble(db, row) : null;
}

const definitionFor = (input: SaveWorkflowInput): WorkflowDefinition => ({
  steps: input.steps,
  trigger: input.trigger ?? MANUAL_TRIGGER,
  workspacePath: input.workspacePath ?? '',
  templateId: input.templateId ?? null,
});

export function saveWorkflow(
  db: Db,
  input: SaveWorkflowInput,
  now = Date.now(),
  newId: () => string = randomUUID,
): Workflow | null {
  const id = input.id ?? newId();
  const definition = serializeDefinition(definitionFor(input));
  let found = true;
  db.transaction(() => {
    if (input.id === undefined) {
      db.run(
        `INSERT INTO workflows (id, name, created_at, updated_at, schema_version, definition)
         VALUES (?, ?, ?, ?, 2, ?)`,
        [id, input.name, now, now, definition],
      );
      return;
    }
    const existing = db.all<WorkflowRow>(`SELECT ${COLUMNS} FROM workflows WHERE id = ?`, [id])[0];
    if (!existing) {
      found = false;
      return;
    }
    const before = serializeDefinition(definitionOf(db, existing));
    db.run(
      'UPDATE workflows SET name = ?, updated_at = ?, schema_version = 2, definition = ? WHERE id = ?',
      [input.name, now, definition, id],
    );
    if (before !== definition) disarmForEdit(db, id, now);
  });
  return found ? getWorkflow(db, id) : null;
}

export function renameWorkflow(db: Db, id: string, name: string, now = Date.now()): boolean {
  if (!getWorkflow(db, id)) return false;
  db.run('UPDATE workflows SET name = ?, updated_at = ? WHERE id = ?', [name, now, id]);
  return true;
}

export function duplicateWorkflow(
  db: Db,
  id: string,
  now = Date.now(),
  newId: () => string = randomUUID,
): Workflow | null {
  const original = getWorkflow(db, id);
  if (!original) return null;
  return saveWorkflow(
    db,
    {
      name: `${original.name} (copy)`.slice(0, 60),
      steps: original.steps,
      trigger: original.trigger,
      workspacePath: original.workspacePath,
      templateId: original.templateId,
    },
    now,
    newId,
  );
}

// Delete a workflow, its grant and its run history (one transaction).
export function deleteWorkflow(db: Db, id: string): boolean {
  if (!getWorkflow(db, id)) return false;
  db.transaction(() => {
    db.run('DELETE FROM workflows WHERE id = ?', [id]); // grants, rotation counters and runs cascade
  });
  return true;
}

export function takeRotationIndex(
  db: Db,
  workflowId: string,
  stepId: string,
  size: number,
): number {
  if (size <= 0) return 0;
  let index = 0;
  db.transaction(() => {
    const row = db.all<{ counter: number }>(
      'SELECT counter FROM workflow_rotation WHERE workflow_id = ? AND step_id = ?',
      [workflowId, stepId],
    )[0];
    const counter = row?.counter ?? 0;
    index = counter % size;
    db.run(
      `INSERT INTO workflow_rotation (workflow_id, step_id, counter) VALUES (?, ?, ?)
       ON CONFLICT (workflow_id, step_id) DO UPDATE SET counter = excluded.counter`,
      [workflowId, stepId, counter + 1],
    );
  });
  return index;
}

export interface RunRow {
  id: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  kind: 'manual' | 'armed';
  grantId: string | null;
  triggerEventId: string | null;
  input: string;
  startedAt: number;
  finishedAt: number | null;
  error: string | null;
  turnsUsed: number;
  worstCaseTurns: number;
  definition: string;
}

export function insertRun(db: Db, run: RunRow): void {
  db.run(
    `INSERT INTO workflow_runs
       (id, workflow_id, status, started_at, finished_at, error, workflow_name, kind, grant_id,
        trigger_event_id, input, turns_used, worst_case_turns, definition)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      run.id,
      run.workflowId,
      run.status,
      run.startedAt,
      run.finishedAt,
      run.error,
      run.workflowName,
      run.kind,
      run.grantId,
      run.triggerEventId,
      run.input,
      run.turnsUsed,
      run.worstCaseTurns,
      run.definition,
    ],
  );
}

export function updateRun(
  db: Db,
  run: Pick<RunRow, 'id' | 'status' | 'finishedAt' | 'error' | 'turnsUsed'>,
): void {
  db.run(
    'UPDATE workflow_runs SET status = ?, finished_at = ?, error = ?, turns_used = ? WHERE id = ?',
    [run.status, run.finishedAt, run.error, run.turnsUsed, run.id],
  );
}

export function appendRunEvent(
  db: Db,
  runId: string,
  ts: number,
  type: RunEventType,
  stepId: string | null,
  data: RunEventData = {},
): void {
  const clipped: RunEventData = {};
  for (const [key, value] of Object.entries(data)) {
    clipped[key] =
      typeof value === 'string' && value.length > RESULT_EXCERPT_CHARS
        ? `${value.slice(0, RESULT_EXCERPT_CHARS - 1)}…`
        : value;
  }
  db.run(
    'INSERT INTO workflow_run_events (run_id, ts, type, step_id, data) VALUES (?, ?, ?, ?, ?)',
    [runId, ts, type, stepId, JSON.stringify(clipped)],
  );
}

export function listRunEvents(db: Db, runId: string): RunEvent[] {
  return db
    .all<{ id: number; ts: number; type: string; step_id: string | null; data: string }>(
      'SELECT id, ts, type, step_id, data FROM workflow_run_events WHERE run_id = ? ORDER BY id',
      [runId],
    )
    .map((r) => {
      let data: RunEventData = {};
      try {
        const parsed: unknown = JSON.parse(r.data);
        if (typeof parsed === 'object' && parsed !== null) data = parsed as RunEventData;
      } catch {
        // a damaged event keeps an empty payload
      }
      return { seq: r.id, ts: r.ts, type: r.type as RunEventType, stepId: r.step_id, data };
    });
}

interface RunSummaryRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  status: string;
  kind: string;
  grant_id: string | null;
  trigger_event_id: string | null;
  input: string;
  started_at: number;
  finished_at: number | null;
  turns_used: number;
  worst_case_turns: number;
  error: string | null;
}

const SUMMARY_COLUMNS =
  'id, workflow_id, workflow_name, status, kind, grant_id, trigger_event_id, input, started_at, finished_at, turns_used, worst_case_turns, error';

const toSummary = (r: RunSummaryRow): RunSummary => ({
  id: r.id,
  workflowId: r.workflow_id,
  workflowName: r.workflow_name,
  status: r.status as WorkflowRunStatus,
  kind: r.kind === 'armed' ? 'armed' : 'manual',
  grantId: r.grant_id,
  triggerEventId: r.trigger_event_id,
  input: r.input,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  durationMs: r.finished_at === null ? null : Math.max(0, r.finished_at - r.started_at),
  turnsUsed: r.turns_used,
  worstCaseTurns: r.worst_case_turns,
  error: r.error,
});

/** Persisted runs, newest first, with the history filters (workflow, status, kind, dates) */
export function listRunHistory(db: Db, filter: RunHistoryFilter = {}): RunSummary[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.workflowId !== undefined) {
    where.push('workflow_id = ?');
    params.push(filter.workflowId);
  }
  if (filter.statuses && filter.statuses.length > 0) {
    where.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
    params.push(...filter.statuses);
  }
  if (filter.kind !== undefined) {
    where.push('kind = ?');
    params.push(filter.kind);
  }
  if (filter.since !== undefined) {
    where.push('started_at >= ?');
    params.push(filter.since);
  }
  if (filter.until !== undefined) {
    where.push('started_at < ?');
    params.push(filter.until);
  }
  const limit = Math.min(200, Math.max(1, filter.limit ?? 50));
  const offset = Math.max(0, filter.offset ?? 0);
  return db
    .all<RunSummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM workflow_runs
       ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY started_at DESC, rowid DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    )
    .map(toSummary);
}

export function getRunSummary(db: Db, runId: string): RunSummary | null {
  const row = db.all<RunSummaryRow>(`SELECT ${SUMMARY_COLUMNS} FROM workflow_runs WHERE id = ?`, [
    runId,
  ])[0];
  return row ? toSummary(row) : null;
}

export const INTERRUPTED_RUN_ERROR = 'Crew was closed while this run was in progress.';

export function markInterruptedRuns(db: Db, now = Date.now()): number {
  const stale = db.all<{ id: string }>(
    "SELECT id FROM workflow_runs WHERE status IN ('running', 'paused')",
  );
  if (stale.length === 0) return 0;
  db.transaction(() => {
    for (const { id } of stale) {
      db.run(
        "UPDATE workflow_runs SET status = 'stopped', finished_at = ?, error = ? WHERE id = ?",
        [now, INTERRUPTED_RUN_ERROR, id],
      );
      appendRunEvent(db, id, now, 'run_finished', null, { status: 'stopped', reason: 'restart' });
    }
  });
  return stale.length;
}

export function recapText(db: Db, since: number, until: number): string {
  const count = (sql: string): number => db.all<{ n: number }>(sql, [since, until])[0]?.n ?? 0;
  const turns = count(
    "SELECT COUNT(*) AS n FROM messages WHERE role = 'user' AND created_at >= ? AND created_at < ?",
  );
  const runs = count(
    'SELECT COUNT(*) AS n FROM workflow_runs WHERE started_at >= ? AND started_at < ?',
  );
  const accepted = count(
    "SELECT COUNT(*) AS n FROM reviews WHERE status = 'accepted' AND resolved_at >= ? AND resolved_at < ?",
  );
  const sentBack = count(
    "SELECT COUNT(*) AS n FROM reviews WHERE status = 'sent_back' AND resolved_at >= ? AND resolved_at < ?",
  );
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return [
    plural(turns, 'agent turn', 'agent turns'),
    plural(runs, 'workflow run', 'workflow runs'),
    plural(accepted, 'review accepted', 'reviews accepted'),
    plural(sentBack, 'review sent back', 'reviews sent back'),
  ].join(', ');
}

export function getRunSteps(db: Db, runId: string): Step[] | null {
  const row = db.all<{ definition: string }>('SELECT definition FROM workflow_runs WHERE id = ?', [
    runId,
  ])[0];
  return row ? (parseDefinition(row.definition)?.steps ?? null) : null;
}
