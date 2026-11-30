import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { fileFingerprint } from '@shared/wrapped/archive';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { countWrappedArchive } from '../storage/wrappedArchive';
import type { Db } from '../storage/types';
import { RunRecorder } from './RunRecorder';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

const make = (keepTurns?: number) =>
  new RunRecorder({
    db,
    describe: (agentId) => ({
      agentName: agentId === 'ext-1' ? 'Terminal . api' : 'Scout',
      roomId: agentId === 'ext-1' ? null : 'room-1',
      terminal: agentId === 'ext-1',
    }),
    now: () => 2_000_000,
    ...(keepTurns !== undefined ? { keepTurns } : {}),
  });

function turn(rec: RunRecorder, agent: string, id: string, start: number, usage = true): void {
  const s = new EventScript(agent, id, start).start(`Task ${id}`);
  s.ask('Edit', 'edit', 'src/a.ts', 'allow_once');
  s.tool('Edit', 'edit', 'src/a.ts', { id: 'tool-1' });
  s.push('file_write', { path: 'src/a.ts' });
  s.tool('Bash', 'command', 'npm test', { output: '3 passed', id: 'tool-3' });
  s.push('test_result', { toolUseId: 'tool-3', command: 'npm test', passed: true });
  s.say('Done.');
  s.push(
    'turn_end',
    usage
      ? { reason: 'done', usage: { input: 10, cacheRead: 900, cacheWrite: 50, output: 40 } }
      : { reason: 'done' },
  );
  for (const e of s.events) rec.handleEvent(e);
}

describe('RunRecorder.wrappedRows: the numbers Crew Wrapped adds up', () => {
  it('folds every finished turn: usage, files, answered approvals and test runs', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    turn(rec, 'a1', 't2', 1_100_000, false);
    const { rows, historyFull } = rec.wrappedRows();
    expect(historyFull).toBe(false);
    expect(rows.map((r) => r.agentId)).toEqual(['a1', 'a1']);
    const byUsage = rows.filter((r) => r.usage);
    expect(byUsage).toHaveLength(1);
    expect(byUsage[0]!.usage).toEqual({ input: 10, cacheRead: 900, cacheWrite: 50, output: 40 });
    for (const r of rows) {
      expect(r).toMatchObject({
        agentName: 'Scout',
        roomId: 'room-1',
        approvals: 1,
        testRuns: 1,
        failedTestRuns: 0,
        files: [fileFingerprint('src/a.ts')],
        outcome: 'done',
      });
      expect(r.durationMs).toBeGreaterThan(0);
    }
  });

  it('leaves out a turn that is still running, and reads the same after a restart', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    const live = new EventScript('a1', 'live', 1_200_000).start('Still going');
    for (const e of live.events) rec.handleEvent(e);
    expect(rec.wrappedRows().rows.map((r) => r.agentId)).toHaveLength(1);
    const again = make(); // a new run of the app over the same database
    const rows = again.wrappedRows().rows;
    // the turn that was running when the app stopped is "interrupted" now: over, with no usage
    expect(rows.map((r) => r.outcome).sort()).toEqual(['done', 'interrupted']);
    expect(again.wrappedRows().rows).toEqual(rows); // the second ask is served from the cache
  });

  it('a terminal session keeps its flag and has no room or usage', () => {
    const rec = make();
    turn(rec, 'ext-1', 't1', 1_000_000, false);
    const [row] = rec.wrappedRows().rows;
    expect(row).toMatchObject({ terminal: true, roomId: null, agentName: 'Terminal . api' });
    expect(row!.usage).toBeUndefined();
  });

  it('keeps every finished turn after the history drops it (the lifetime archive), so nothing is missing', () => {
    const rec = make(3);
    for (let i = 0; i < 5; i++) turn(rec, 'a1', `t${i}`, 1_000_000 + i * 10_000);
    const again = make(3); // a restart prunes the history to 3 turns
    expect(db.all('SELECT turn_id FROM run_turns')).toHaveLength(3);
    expect(again.wrappedRows().historyFull).toBe(false);
    expect(again.wrappedRows().rows).toHaveLength(5);
    expect(countWrappedArchive(db)).toBe(5);
  });

  it('counts a turn once when it is in both the history and the archive, and a file once across turns', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    turn(rec, 'a1', 't2', 1_100_000);
    const rows = rec.wrappedRows().rows;
    expect(rows).toHaveLength(2);
    expect(new Set(rows.flatMap((r) => r.files)).size).toBe(1);
  });

  it('copies the history that was already there into the archive on the first start with it', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    turn(rec, 'a1', 't2', 1_100_000);
    db.run('DELETE FROM wrapped_turns');
    const again = make();
    expect(countWrappedArchive(db)).toBe(2);
    expect(again.wrappedRows().rows).toHaveLength(2);
  });

  it('keeps a turn that was running when Crew closed (it is "interrupted" at the next start)', () => {
    const rec = make();
    const live = new EventScript('a1', 'live', 1_200_000).start('Still going');
    for (const e of live.events) rec.handleEvent(e);
    expect(countWrappedArchive(db)).toBe(0);
    make();
    expect(countWrappedArchive(db)).toBe(1);
    db.run('DELETE FROM run_turns');
    expect(
      make()
        .wrappedRows()
        .rows.map((r) => r.outcome),
    ).toEqual(['interrupted']);
  });

  it('a bare history with no archive still says when it is full', () => {
    const rec = make(3);
    for (let i = 0; i < 5; i++) turn(rec, 'a1', `t${i}`, 1_000_000 + i * 10_000);
    db.exec('DROP TABLE wrapped_turns'); // an old database in a test
    const again = make(3);
    expect(again.wrappedRows().historyFull).toBe(true);
    expect(again.wrappedRows().rows.length).toBeLessThanOrEqual(5);
  });

  it('forgetting the history ("Forget all of it?") clears what Wrapped counts, the archive included', () => {
    const rec = make();
    turn(rec, 'a1', 't1', 1_000_000);
    expect(rec.wrappedRows().rows).toHaveLength(1);
    rec.clear();
    expect(rec.wrappedRows().rows).toHaveLength(0);
    expect(countWrappedArchive(db)).toBe(0);
  });
});
