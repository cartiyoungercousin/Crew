import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MODULES_TURN_CAP } from '@shared/dashModules/ipc';
import type { WrappedTurnRow } from '@shared/wrapped/types';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage/types';
import { archiveWrappedRows } from '../storage/wrappedArchive';
import { ArchiveReader } from './ArchiveReader';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(25, 15);

const row = (patch: Partial<WrappedTurnRow> = {}): WrappedTurnRow => ({
  agentId: 'scout',
  agentName: 'Scout',
  roomId: 'room-a',
  terminal: false,
  startedAt: at(24, 9),
  endedAt: at(24, 10),
  outcome: 'done',
  durationMs: 3_600_000,
  usage: { input: 10, output: 500, cacheRead: 8000, cacheWrite: 1000 },
  files: ['a.ts', 'b.ts'],
  approvals: 1,
  testRuns: 2,
  failedTestRuns: 1,
  ...patch,
});

describe('ArchiveReader', () => {
  it('answers the turns of the last N days, newest first, as slim rows with their turn id and a file count', () => {
    archiveWrappedRows(db, [
      { turnId: 't-old', row: row({ startedAt: at(1, 9), endedAt: at(1, 10) }) },
      { turnId: 't-new', row: row() },
      { turnId: 't-mid', row: row({ startedAt: at(20, 9), endedAt: at(20, 10) }) },
    ]);
    const reader = new ArchiveReader(db, () => NOW);
    const answer = reader.turns({ days: 10 });
    expect(answer.cut).toBe(false);
    expect(answer.turns.map((t) => t.turnId)).toEqual(['t-new', 't-mid']);
    expect(answer.turns[0]).toMatchObject({
      agentId: 'scout',
      agentName: 'Scout',
      roomId: 'room-a',
      outcome: 'done',
      durationMs: 3_600_000,
      testRuns: 2,
      failedTestRuns: 1,
      files: 2,
    });
    expect(reader.turns({ days: 30 }).turns.map((t) => t.turnId)).toEqual([
      't-new',
      't-mid',
      't-old',
    ]);
  });

  it('carries no path, prompt or command: only counts', () => {
    archiveWrappedRows(db, [{ turnId: 't1', row: row() }]);
    const json = JSON.stringify(new ArchiveReader(db, () => NOW).turns({ days: 7 }));
    expect(json).not.toContain('a.ts');
    expect(json).not.toMatch(/prompt|command|title/);
  });

  it('asks 30 days when the request is missing or odd, and clamps a huge one', () => {
    archiveWrappedRows(db, [
      { turnId: 't1', row: row({ startedAt: at(1, 9), endedAt: at(1, 10) }) },
    ]);
    const reader = new ArchiveReader(db, () => NOW);
    expect(reader.turns(undefined).turns).toHaveLength(1);
    expect(reader.turns('x').turns).toHaveLength(1);
    expect(reader.turns({ days: 99999 }).turns).toHaveLength(1);
  });

  it('skips a row it cannot read instead of failing the answer', () => {
    archiveWrappedRows(db, [{ turnId: 'good', row: row() }]);
    db.run('INSERT INTO wrapped_turns (agent_id, turn_id, ended_at, row) VALUES (?, ?, ?, ?)', [
      'x',
      'bad',
      at(24, 11),
      '{not json',
    ]);
    expect(new ArchiveReader(db, () => NOW).turns({ days: 7 }).turns.map((t) => t.turnId)).toEqual([
      'good',
    ]);
  });

  it('says so when it left the oldest turns out', () => {
    expect(MODULES_TURN_CAP).toBeGreaterThan(1000);
    db.transaction(() => {
      for (let i = 0; i < MODULES_TURN_CAP + 5; i++) {
        db.run('INSERT INTO wrapped_turns (agent_id, turn_id, ended_at, row) VALUES (?, ?, ?, ?)', [
          'a',
          `t${i}`,
          at(24, 9) + i,
          JSON.stringify(row({ endedAt: at(24, 9) + i })),
        ]);
      }
    });
    const answer = new ArchiveReader(db, () => NOW).turns({ days: 7 });
    expect(answer.cut).toBe(true);
    expect(answer.turns).toHaveLength(MODULES_TURN_CAP);
    expect(answer.turns[0]!.turnId).toBe(`t${MODULES_TURN_CAP + 4}`);
  });

  it('reuses an answer for a second, then asks again', () => {
    archiveWrappedRows(db, [{ turnId: 't1', row: row() }]);
    let now = NOW;
    const reader = new ArchiveReader(db, () => now);
    const first = reader.turns({ days: 7 });
    archiveWrappedRows(db, [{ turnId: 't2', row: row({ endedAt: at(24, 11) }) }]);
    expect(reader.turns({ days: 7 })).toBe(first);
    now += 1500;
    expect(reader.turns({ days: 7 }).turns).toHaveLength(2);
  });

  it('answers an empty list when the archive has nothing', () => {
    expect(new ArchiveReader(db, () => NOW).turns({ days: 7 })).toEqual({ turns: [], cut: false });
  });
});

describe('the metric facts travel with the archive row', () => {
  it('keeps the engine, the model and the facts, and an older row without them still reads', () => {
    const facts = {
      v: 1 as const,
      allowedBy: [0, 3, 1, 0, 0, 0] as [number, number, number, number, number, number],
      refusedBy: [0, 0, 0, 0, 0, 0] as [number, number, number, number, number, number],
      always: 1,
      waits: [4000, 9000],
      waitMs: 13_000,
      tools: [5, 3, 1, 0, 0, 0] as [number, number, number, number, number, number],
      failed: [0, 0, 1, 0, 0, 0] as [number, number, number, number, number, number],
      loops: 0,
      compactions: 1,
      context: { used: 80, window: 100 },
    };
    archiveWrappedRows(db, [
      { turnId: 'new', row: row({ engine: 'claude-cli', model: 'claude-sonnet-5-5', facts }) },
      { turnId: 'old', row: row({ endedAt: at(24, 11) }) },
    ]);
    const answer = new ArchiveReader(db, () => NOW).turns({ days: 7 });
    const fresh = answer.turns.find((t) => t.turnId === 'new')!;
    const old = answer.turns.find((t) => t.turnId === 'old')!;
    expect(fresh.engine).toBe('claude-cli');
    expect(fresh.model).toBe('claude-sonnet-5-5');
    expect(fresh.facts).toEqual(facts);
    expect(old.facts).toBeUndefined();
    expect(old.engine).toBeUndefined();
    // never a command or a path
    expect(JSON.stringify(fresh)).not.toMatch(/\.ts|npm|git/);
  });
});
