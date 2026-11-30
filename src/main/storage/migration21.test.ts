// Migration 21: wrapped_turns, Crew Wrapped's lifetime archive

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from './migrations';
import {
  archiveWrappedRows,
  countWrappedArchive,
  pruneWrappedArchive,
  readWrappedArchive,
} from './wrappedArchive';
import type { Db } from './types';
import type { WrappedTurnRow } from '@shared/wrapped/types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const tables = () =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((r) => r.name)
    .filter((name) => name !== 'deliverables' && name !== 'deliverable_requests'); // migrations 23 and 24's tables (their own tests);

const row = (agentId: string, endedAt: number): WrappedTurnRow => ({
  agentId,
  agentName: 'Scout',
  roomId: 'room-1',
  terminal: false,
  startedAt: endedAt - 100,
  endedAt,
  outcome: 'done',
  durationMs: 100,
  files: ['C:/secret/project/src/a.ts'],
  approvals: 0,
  testRuns: 0,
  failedTestRuns: 0,
});

describe('migration 21: the Wrapped lifetime archive', () => {
  it('is the next version, contiguous, and upgrades a version 20 database without touching anything else', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(migrations.some((m) => m.version === 21)).toBe(true);
    expect(
      runMigrations(
        db,
        migrations.filter((m) => m.version <= 20),
      ),
    ).toBe(20);
    const before = tables();
    expect(runMigrations(db)).toBe(latestVersion());
    // migration 22 adds the message queue's two tables after this one
    expect(
      tables()
        .filter((t) => t !== 'queue_items' && t !== 'queue_agents')
        .sort(),
    ).toEqual([...before, 'wrapped_turns'].sort());
    expect(db.all<{ name: string }>('PRAGMA table_info(wrapped_turns)').map((c) => c.name)).toEqual(
      ['agent_id', 'turn_id', 'ended_at', 'row'],
    );
  });

  it('keeps one row per turn (a refresh replaces it), no path, and never a running turn', () => {
    runMigrations(db);
    archiveWrappedRows(db, [{ turnId: 't1', row: row('a1', 1000) }]);
    archiveWrappedRows(db, [{ turnId: 't1', row: { ...row('a1', 1000), approvals: 2 } }]);
    archiveWrappedRows(db, [{ turnId: 't2', row: { ...row('a1', 2000), outcome: 'running' } }]);
    expect(countWrappedArchive(db)).toBe(1);
    expect([...readWrappedArchive(db).values()][0]!.approvals).toBe(2);
    expect(JSON.stringify(db.all('SELECT * FROM wrapped_turns'))).not.toContain('secret');
  });

  it('drops the oldest turns past the cap', () => {
    runMigrations(db);
    for (let i = 0; i < 6; i++)
      archiveWrappedRows(db, [{ turnId: `t${i}`, row: row('a1', 1000 + i) }]);
    pruneWrappedArchive(db, 4);
    expect(countWrappedArchive(db)).toBe(4);
    expect(
      db
        .all<{ turn_id: string }>('SELECT turn_id FROM wrapped_turns ORDER BY ended_at')
        .map((r) => r.turn_id),
    ).toEqual(['t2', 't3', 't4', 't5']);
  });
});
