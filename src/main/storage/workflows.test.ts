import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linearAgentSteps, newStep, normalizeSteps, type Step } from '@shared/workflow';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, runMigrations } from './migrations';
import { getGrant, upsertGrant } from './arming';
import {
  INTERRUPTED_RUN_ERROR,
  appendRunEvent,
  deleteWorkflow,
  duplicateWorkflow,
  getRunSummary,
  getWorkflow,
  insertRun,
  listRunEvents,
  listRunHistory,
  listWorkflows,
  markInterruptedRuns,
  recapText,
  renameWorkflow,
  saveWorkflow,
  takeRotationIndex,
  updateRun,
  type RunRow,
} from './workflows';
import type { Db } from './types';
import type { ArmGrant } from '@shared/workflowArming';

let db: Db;
let n = 0;
const newId = () => `id-${++n}`;
beforeEach(() => {
  n = 0;
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

const steps = (): Step[] =>
  linearAgentSteps([
    { agentId: 'a1', instructionTemplate: '' },
    { agentId: 'a2', instructionTemplate: 'Polish: {previousResult}' },
  ]);

const input = { name: 'Research then write', steps: steps() };

const grantFor = (workflowId: string, status: ArmGrant['status'] = 'armed'): ArmGrant => ({
  id: `grant-${workflowId}`,
  workflowId,
  perRunBudget: 2,
  perDayBudget: 4,
  armedAt: 1,
  status,
  snoozeReason: null,
  quiet: null,
  disarmedAt: null,
  disarmReason: null,
});

describe('migration 16 (workflows v2)', () => {
  it('adds the definition, the run-history columns and the arming tables', () => {
    expect(latestVersion()).toBeGreaterThanOrEqual(16);
    const columns = (table: string) =>
      db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
    expect(columns('workflows')).toEqual(
      expect.arrayContaining([
        'id',
        'name',
        'created_at',
        'updated_at',
        'schema_version',
        'definition',
      ]),
    );
    expect(columns('workflow_runs')).toEqual(
      expect.arrayContaining([
        'kind',
        'grant_id',
        'trigger_event_id',
        'turns_used',
        'worst_case_turns',
        'definition',
      ]),
    );
    expect(columns('arm_grants')).toEqual(
      expect.arrayContaining([
        'workflow_id',
        'per_run_budget',
        'per_day_budget',
        'status',
        'snooze_reason',
      ]),
    );
    expect(columns('automated_turns')).toEqual(
      expect.arrayContaining(['grant_id', 'workflow_id', 'run_id', 'trigger_event_id']),
    );
    expect(columns('workflow_run_events')).toEqual(
      expect.arrayContaining(['run_id', 'type', 'data']),
    );
    expect(columns('trigger_events')).toEqual(expect.arrayContaining(['outcome', 'run_id']));
    expect(columns('workflow_rotation')).toEqual(['workflow_id', 'step_id', 'counter']);
  });
});

describe('saving and reading workflows', () => {
  it('creates a workflow with its steps, trigger and room, oldest first', () => {
    const a = saveWorkflow(
      db,
      {
        ...input,
        trigger: { kind: 'tests', on: 'red' },
        workspacePath: '/ws',
        templateId: 'fix-ci-until-green',
      },
      100,
      newId,
    )!;
    const b = saveWorkflow(db, { name: 'Second', steps: steps() }, 200, newId)!;
    expect(a).toMatchObject({
      name: 'Research then write',
      createdAt: 100,
      updatedAt: 100,
      workspacePath: '/ws',
      templateId: 'fix-ci-until-green',
      trigger: { kind: 'tests', on: 'red' },
    });
    expect(a.steps).toHaveLength(2);
    expect(a.steps[1]).toMatchObject({ kind: 'agent', instruction: 'Polish: {previousResult}' });
    expect(b.trigger).toEqual({ kind: 'manual' });
    expect(listWorkflows(db).map((w) => w.id)).toEqual([a.id, b.id]);
    expect(getWorkflow(db, a.id)).toEqual(a);
    expect(getWorkflow(db, 'nope')).toBeNull();
  });

  it('stores every step type, including nested branches, and reads them back unchanged', () => {
    const all: Step[] = normalizeSteps([
      newStep('check'),
      {
        ...newStep('condition'),
        then: [newStep('notify')],
        else: [newStep('wait')],
      } as Step,
      { ...newStep('loop'), body: [newStep('agent', 'a1'), newStep('check')] } as Step,
      newStep('gate'),
    ]);
    const saved = saveWorkflow(db, { name: 'everything', steps: all }, 1, newId)!;
    expect(saved.steps).toEqual(all);
  });

  it('replaces the definition of an existing workflow and reports a missing one', () => {
    const a = saveWorkflow(db, input, 100, newId)!;
    const changed = saveWorkflow(
      db,
      {
        id: a.id,
        name: 'Renamed',
        steps: linearAgentSteps([{ agentId: 'a3', instructionTemplate: 'x' }]),
      },
      300,
      newId,
    )!;
    expect(changed).toMatchObject({ id: a.id, name: 'Renamed', createdAt: 100, updatedAt: 300 });
    expect(changed.steps).toHaveLength(1);
    expect(saveWorkflow(db, { id: 'nope', name: 'x', steps: steps() })).toBeNull();
  });

  it('renames and duplicates (the copy is never armed)', () => {
    const a = saveWorkflow(db, { ...input, trigger: { kind: 'terminal' } }, 100, newId)!;
    upsertGrant(db, grantFor(a.id));
    expect(renameWorkflow(db, a.id, 'New name', 500)).toBe(true);
    expect(getWorkflow(db, a.id)).toMatchObject({ name: 'New name', updatedAt: 500 });
    expect(getGrant(db, a.id)?.status).toBe('armed'); // a rename changes nothing the workflow does
    expect(renameWorkflow(db, 'nope', 'x')).toBe(false);
    const copy = duplicateWorkflow(db, a.id, 600, newId)!;
    expect(copy.name).toBe('New name (copy)');
    expect(copy.trigger).toEqual({ kind: 'terminal' });
    expect(getGrant(db, copy.id)).toBeNull();
    expect(duplicateWorkflow(db, 'nope')).toBeNull();
  });

  it('any edit that changes the definition disarms the workflow; saving it unchanged does not', () => {
    const a = saveWorkflow(db, { ...input, trigger: { kind: 'terminal' } }, 100, newId)!;
    upsertGrant(db, grantFor(a.id));
    saveWorkflow(
      db,
      {
        id: a.id,
        name: a.name,
        steps: a.steps,
        trigger: a.trigger,
        workspacePath: '',
        templateId: null,
      },
      200,
    );
    expect(getGrant(db, a.id)?.status).toBe('armed');
    saveWorkflow(
      db,
      { id: a.id, name: a.name, steps: a.steps, trigger: { kind: 'tests', on: 'green' } },
      300,
    );
    expect(getGrant(db, a.id)).toMatchObject({ status: 'disarmed', disarmedAt: 300 });
    expect(getGrant(db, a.id)?.disarmReason).toMatch(/edited/);
  });

  it('deleting a workflow removes its grant, rotation counter and run history', () => {
    const a = saveWorkflow(db, input, 100, newId)!;
    upsertGrant(db, grantFor(a.id));
    takeRotationIndex(db, a.id, 's1', 3);
    insertRun(db, runRow('r1', a.id));
    expect(deleteWorkflow(db, a.id)).toBe(true);
    expect(deleteWorkflow(db, a.id)).toBe(false);
    expect(getGrant(db, a.id)).toBeNull();
    expect(db.all('SELECT * FROM workflow_rotation')).toEqual([]);
    expect(listRunHistory(db)).toEqual([]);
  });
});

describe('rotation', () => {
  it('is round-robin by a persisted counter, per workflow step', () => {
    const a = saveWorkflow(db, input, 100, newId)!;
    const seq = [0, 1, 2, 3, 4].map(() => takeRotationIndex(db, a.id, 's1', 3));
    expect(seq).toEqual([0, 1, 2, 0, 1]);
    expect(takeRotationIndex(db, a.id, 'other', 3)).toBe(0); // its own counter
    expect(takeRotationIndex(db, a.id, 's1', 0)).toBe(0);
  });
});

function runRow(id: string, workflowId: string, over: Partial<RunRow> = {}): RunRow {
  return {
    id,
    workflowId,
    workflowName: 'W',
    status: 'running',
    kind: 'manual',
    grantId: null,
    triggerEventId: null,
    input: 'in',
    startedAt: 1000,
    finishedAt: null,
    error: null,
    turnsUsed: 0,
    worstCaseTurns: 2,
    definition: '{}',
    ...over,
  };
}

describe('run history', () => {
  it('stores runs and filters them by workflow, status, who started them and dates, newest first', () => {
    const a = saveWorkflow(db, input, 1, newId)!;
    const b = saveWorkflow(db, { name: 'B', steps: steps() }, 1, newId)!;
    insertRun(db, runRow('r1', a.id, { startedAt: 1000 }));
    insertRun(
      db,
      runRow('r2', a.id, { startedAt: 2000, kind: 'armed', grantId: 'g', triggerEventId: 't' }),
    );
    insertRun(db, runRow('r3', b.id, { startedAt: 3000 }));
    updateRun(db, { id: 'r1', status: 'done', finishedAt: 1500, error: null, turnsUsed: 2 });
    updateRun(db, { id: 'r3', status: 'stopped', finishedAt: 3100, error: 'x', turnsUsed: 1 });

    expect(listRunHistory(db).map((r) => r.id)).toEqual(['r3', 'r2', 'r1']);
    expect(listRunHistory(db, { workflowId: a.id }).map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(listRunHistory(db, { statuses: ['done', 'stopped'] }).map((r) => r.id)).toEqual([
      'r3',
      'r1',
    ]);
    expect(listRunHistory(db, { kind: 'armed' }).map((r) => r.id)).toEqual(['r2']);
    expect(listRunHistory(db, { since: 1500, until: 3000 }).map((r) => r.id)).toEqual(['r2']);
    expect(listRunHistory(db, { limit: 1, offset: 1 }).map((r) => r.id)).toEqual(['r2']);
    expect(getRunSummary(db, 'r1')).toMatchObject({
      status: 'done',
      durationMs: 500,
      turnsUsed: 2,
      kind: 'manual',
    });
    expect(getRunSummary(db, 'r2')).toMatchObject({
      grantId: 'g',
      triggerEventId: 't',
      durationMs: null,
    });
    expect(getRunSummary(db, 'nope')).toBeNull();
  });

  it('records events in order for replay, clipping long text (never a whole reply)', () => {
    const a = saveWorkflow(db, input, 1, newId)!;
    insertRun(db, runRow('r1', a.id));
    appendRunEvent(db, 'r1', 1, 'run_started', null, { steps: 2 });
    appendRunEvent(db, 'r1', 2, 'step_started', 's1', { name: 'plan' });
    appendRunEvent(db, 'r1', 3, 'step_finished', 's1', { note: 'y'.repeat(5000) });
    const events = listRunEvents(db, 'r1');
    expect(events.map((e) => [e.type, e.stepId])).toEqual([
      ['run_started', null],
      ['step_started', 's1'],
      ['step_finished', 's1'],
    ]);
    expect(String(events[2]?.data.note).length).toBeLessThanOrEqual(400);
    expect(events[0]?.data).toEqual({ steps: 2 });
  });

  it('marks runs left running or paused as stopped on start, with an event, and leaves finished ones', () => {
    const a = saveWorkflow(db, input, 1, newId)!;
    insertRun(db, runRow('r1', a.id));
    insertRun(db, runRow('r2', a.id, { status: 'paused' }));
    insertRun(db, runRow('r3', a.id, { status: 'done', finishedAt: 5 }));
    expect(markInterruptedRuns(db, 9000)).toBe(2);
    expect(markInterruptedRuns(db, 9001)).toBe(0);
    const byId = Object.fromEntries(listRunHistory(db).map((r) => [r.id, r]));
    expect(byId.r1).toMatchObject({
      status: 'stopped',
      finishedAt: 9000,
      error: INTERRUPTED_RUN_ERROR,
    });
    expect(byId.r2?.status).toBe('stopped');
    expect(byId.r3).toMatchObject({ status: 'done', finishedAt: 5 });
    expect(listRunEvents(db, 'r1').at(-1)).toMatchObject({
      type: 'run_finished',
      data: { reason: 'restart' },
    });
  });
});

describe('recap text', () => {
  it('counts recorded events only, in plain words', () => {
    const a = saveWorkflow(db, input, 1, newId)!;
    insertRun(db, runRow('r1', a.id, { startedAt: 50 }));
    expect(recapText(db, 0, 100)).toBe(
      '0 agent turns, 1 workflow run, 0 reviews accepted, 0 reviews sent back',
    );
    expect(recapText(db, 100, 200)).toContain('0 workflow runs');
  });
});
