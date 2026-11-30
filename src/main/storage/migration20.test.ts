// Migration 20: run_turns, one compact record per agent turn for the Run view.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { RunBuilder, type RunTurn } from '@shared/runRecord';
import type { AgentEvent } from '@shared/events';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from './migrations';
import {
  RUN_MAX_BODY,
  bodyFor,
  countRuns,
  deleteRunsOfAgent,
  getRunTurn,
  listRunRows,
  markRunningInterrupted,
  pruneRuns,
  upsertRun,
} from './runs';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const upTo19 = () => migrations.filter((m) => m.version <= 19);
const tables = () =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((r) => r.name)
    .filter((name) => name !== 'deliverables' && name !== 'deliverable_requests');

function turnOf(script: EventScript, terminal = false): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, { agentName: 'Scout', roomId: 'room-1', terminal });
  for (const e of script.events.slice(1)) builder.push(e);
  return builder.turn;
}

function simple(agent: string, turn: string, start: number, terminal = false): RunTurn {
  const s = new EventScript(agent, turn, start).start(`Task ${turn}`);
  s.tool('Read', 'read', 'src/a.ts');
  s.tool('Edit', 'edit', 'src/a.ts');
  s.end();
  return turnOf(s, terminal);
}

describe('migration 20: the run history table', () => {
  it('is the next version, contiguous with 1 to 19, and makes run_turns', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(migrations.some((m) => m.version === 20)).toBe(true);
    expect(latestVersion()).toBeGreaterThanOrEqual(20);
    expect(runMigrations(db)).toBe(latestVersion());
    expect(db.all<{ name: string }>('PRAGMA table_info(run_turns)').map((c) => c.name)).toEqual([
      'agent_id',
      'turn_id',
      'agent_name',
      'room_id',
      'terminal',
      'started_at',
      'ended_at',
      'outcome',
      'title',
      'tool_count',
      'failed_count',
      'helper_count',
      'file_count',
      'files',
      'search',
      'body',
    ]);
  });

  it('upgrades a version 19 database: nothing that was there changes', () => {
    expect(runMigrations(db, upTo19())).toBe(19);
    expect(tables()).not.toContain('run_turns');
    db.run(
      'INSERT INTO agents (id, name, adapter, workspace_path, created_at) VALUES (?, ?, ?, ?, ?)',
      ['a1', 'Scout', 'mock', 'C:/w', 1],
    );
    db.run(
      "INSERT INTO timeline_events (agent_id, id, ts, kind, tone, text) VALUES ('a1', '1-1', 1, 'turn', 'neutral', 'Started')",
    );
    const before = tables();

    expect(runMigrations(db)).toBe(latestVersion());
    expect(db.getUserVersion()).toBe(latestVersion());
    expect(
      tables()
        .filter((t) => !['wrapped_turns', 'queue_items', 'queue_agents'].includes(t))
        .sort(),
    ).toEqual([...before, 'run_turns'].sort()); // migration 21 adds wrapped_turns, 22 the queue's tables
    expect(db.all('SELECT id, name FROM agents')).toEqual([{ id: 'a1', name: 'Scout' }]);
    expect(db.all('SELECT text FROM timeline_events')).toEqual([{ text: 'Started' }]);
    expect(countRuns(db)).toBe(0);
  });

  it('runs twice without harm, and only takes the six outcomes', () => {
    runMigrations(db);
    expect(runMigrations(db)).toBe(latestVersion());
    upsertRun(db, simple('a1', 't1', 1000), 2000);
    expect(() => db.run("UPDATE run_turns SET outcome = 'maybe'")).toThrow();
    for (const outcome of ['running', 'done', 'error', 'denied', 'stopped', 'interrupted']) {
      db.run('UPDATE run_turns SET outcome = ?', [outcome]);
    }
  });
});

describe('run_turns rows', () => {
  beforeEach(() => {
    runMigrations(db);
  });

  it('stores a turn, replaces it when it grows, and reads it back with its history row', () => {
    const turn = simple('a1', 't1', 1000);
    upsertRun(db, turn, 9999);
    upsertRun(db, turn, 9999);
    expect(countRuns(db)).toBe(1);
    expect(getRunTurn(db, 'a1', 't1')).toEqual(turn);
    expect(getRunTurn(db, 'a1', 'nope')).toBeNull();
    const [row] = listRunRows(db);
    expect(row).toMatchObject({
      agentId: 'a1',
      turnId: 't1',
      title: 'Task t1',
      outcome: 'done',
      toolCount: 2,
      roomId: 'room-1',
      terminal: false,
      startedAt: 1000,
    });
    expect(row!.searchText).toContain('src/a.ts');
    expect(row!.searchText).toContain('task t1');
  });

  it('lists newest first', () => {
    upsertRun(db, simple('a1', 'old', 1000), 0);
    upsertRun(db, simple('a1', 'new', 5000), 0);
    upsertRun(db, simple('a2', 'mid', 3000), 0);
    expect(listRunRows(db).map((r) => r.turnId)).toEqual(['new', 'mid', 'old']);
  });

  it('turns an unfinished turn into "interrupted" when the app starts again, ended at its last known moment', () => {
    const s = new EventScript('a1', 't1', 1000).start('Working');
    s.wait(500).tool('Read', 'read', 'a.ts', { ms: 300 });
    const running = turnOf(s);
    expect(running.outcome).toBe('running');
    upsertRun(db, running, 99_999);
    upsertRun(db, simple('a1', 't2', 5000), 0);

    expect(markRunningInterrupted(db)).toBe(1);
    const row = listRunRows(db).find((r) => r.turnId === 't1')!;
    expect(row.outcome).toBe('interrupted');
    expect(row.endedAt).toBe(1000 + 500 + 300);
    expect(getRunTurn(db, 'a1', 't1')).toMatchObject({ outcome: 'interrupted', endedAt: 1800 });
    expect(listRunRows(db).find((r) => r.turnId === 't2')!.outcome).toBe('done');
    expect(markRunningInterrupted(db)).toBe(0);
  });

  it('keeps the newest rows within the cap and the window', () => {
    for (let i = 0; i < 10; i++) upsertRun(db, simple('a1', `t${i}`, 1000 + i * 1000), 0);
    pruneRuns(db, 20_000, 4, 1_000_000);
    expect(listRunRows(db).map((r) => r.turnId)).toEqual(['t9', 't8', 't7', 't6']);
    pruneRuns(db, 20_000, 4, 12_500); // older than 7.5 s before "now" goes
    expect(listRunRows(db).map((r) => r.turnId)).toEqual(['t9', 't8', 't7']);
  });

  it("deletes a removed agent's turns but keeps a terminal session's", () => {
    upsertRun(db, simple('a1', 't1', 1000), 0);
    upsertRun(db, simple('term-1', 't1', 2000, true), 0);
    deleteRunsOfAgent(db, 'a1');
    deleteRunsOfAgent(db, 'term-1');
    expect(listRunRows(db).map((r) => r.agentId)).toEqual(['term-1']);
  });

  it('never stores more than the cap for one turn, losing the spare detail first', () => {
    const s = new EventScript('a1', 't1', 1000).start('Huge');
    for (let i = 0; i < 1100; i++) {
      s.tool('Bash', 'command', `echo ${'long-argument-'.repeat(8)}${i}`, { ms: 2 });
    }
    s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1\nthe real failure' });
    s.end();
    const turn = turnOf(s);
    const body = bodyFor(turn, 60_000);
    expect(body.length).toBeLessThanOrEqual(60_000);
    const back = JSON.parse(body) as RunTurn;
    expect(back.steps.length).toBeGreaterThan(10);
    expect(back.steps.every((st) => st.ok !== true || st.input === undefined)).toBe(true);
    expect(bodyFor(simple('a1', 'small', 1), RUN_MAX_BODY)).toBe(
      JSON.stringify(simple('a1', 'small', 1)),
    );
  });
});
