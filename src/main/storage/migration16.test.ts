import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateWorkflow } from '@shared/workflow';
import { parseDefinition, v1StepsToV2 } from '@shared/workflowDefinition';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from './migrations';
import { listGrants } from './arming';
import { getWorkflow, listRunHistory, listWorkflows } from './workflows';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const upTo11 = () => migrations.filter((m) => m.version <= 11);

function seedV1(): void {
  expect(runMigrations(db, upTo11())).toBe(11);
  db.run(
    "INSERT INTO agents (id, name, created_at) VALUES ('a1', 'Researcher', 1), ('a2', 'Writer', 1)",
  );
  db.run(
    "INSERT INTO workflows (id, name, created_at, updated_at) VALUES ('w1', 'Research then write', 10, 20)",
  );
  db.run(
    `INSERT INTO workflow_steps (id, workflow_id, position, agent_id, instruction_template) VALUES
       ('st1', 'w1', 0, 'a1', ''),
       ('st2', 'w1', 1, 'a2', 'Polish: {previousResult}')`,
  );
  db.run("INSERT INTO workflows (id, name, created_at, updated_at) VALUES ('w2', 'Empty', 30, 30)");
  db.run(
    `INSERT INTO workflow_runs (id, workflow_id, status, started_at, finished_at, error)
     VALUES ('r1', 'w1', 'done', 100, 200, NULL)`,
  );
  db.run(
    `INSERT INTO workflow_run_steps (run_id, position, agent_id, turn_id, status, result_excerpt)
     VALUES ('r1', 0, 'a1', 't1', 'done', 'x')`,
  );
}

describe('migration 16: v1 workflows become v2 workflows', () => {
  it('converts every saved workflow: same agents and templates in the same order, a manual trigger, not armed', () => {
    seedV1();
    expect(runMigrations(db)).toBe(latestVersion());
    expect(latestVersion()).toBeGreaterThanOrEqual(16);

    const [w1, w2] = listWorkflows(db);
    expect(w1).toMatchObject({
      id: 'w1',
      name: 'Research then write',
      createdAt: 10,
      updatedAt: 20,
      trigger: { kind: 'manual' },
      workspacePath: '',
      templateId: null,
    });
    expect(
      w1?.steps.map((s) => (s.kind === 'agent' ? [s.id, s.agent, s.instruction] : null)),
    ).toEqual([
      ['st1', { mode: 'fixed', agentId: 'a1' }, ''],
      ['st2', { mode: 'fixed', agentId: 'a2' }, 'Polish: {previousResult}'],
    ]);
    expect(w2?.steps).toEqual([]);
    expect(db.all<{ schema_version: number }>('SELECT schema_version FROM workflows')).toEqual([
      { schema_version: 2 },
      { schema_version: 2 },
    ]);
    // Nothing is armed by the migration.
    expect(listGrants(db)).toEqual([]);
  });

  it('the converted workflow is valid v2 and has the same worst-case cost (one turn per step)', () => {
    seedV1();
    runMigrations(db);
    const w = getWorkflow(db, 'w1')!;
    expect(validateWorkflow(w, ['a1', 'a2'])).toEqual([]);
    expect(w.steps).toHaveLength(2);
  });

  it('keeps the old run history and fills in the workflow name; the old step rows stay untouched', () => {
    seedV1();
    runMigrations(db);
    expect(listRunHistory(db)).toEqual([
      expect.objectContaining({
        id: 'r1',
        workflowId: 'w1',
        workflowName: 'Research then write',
        status: 'done',
        kind: 'manual',
        grantId: null,
        turnsUsed: 0,
        durationMs: 100,
      }),
    ]);
    expect(db.all('SELECT run_id FROM workflow_run_steps')).toEqual([{ run_id: 'r1' }]);
    expect(db.all('SELECT id FROM workflow_steps').length).toBe(2);
  });

  it('is idempotent and only converts a workflow once', () => {
    seedV1();
    runMigrations(db);
    const before = db.all<{ definition: string }>('SELECT definition FROM workflows ORDER BY id');
    expect(runMigrations(db)).toBe(latestVersion());
    expect(db.all('SELECT definition FROM workflows ORDER BY id')).toEqual(before);
  });

  it('a fresh database gets the v2 tables and no workflows', () => {
    expect(runMigrations(db)).toBe(latestVersion());
    expect(listWorkflows(db)).toEqual([]);
    expect(db.all('SELECT * FROM arm_grants')).toEqual([]);
    expect(db.all('SELECT * FROM automated_turns')).toEqual([]);
  });

  it('v1StepsToV2 and parseDefinition agree, and a damaged definition reads as null', () => {
    const def = v1StepsToV2([{ id: 's', agentId: 'a1', instructionTemplate: 'x' }]);
    expect(def.steps).toHaveLength(1);
    expect(parseDefinition(JSON.stringify(def))).toEqual(def);
    expect(parseDefinition('not json')).toBeNull();
    expect(parseDefinition(JSON.stringify({ steps: [{ kind: 'mystery' }] }))).toBeNull();
    expect(parseDefinition('[]')).toBeNull();
  });
});
