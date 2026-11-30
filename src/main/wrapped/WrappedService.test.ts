import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WrappedTurnRow } from '@shared/wrapped/types';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage/types';
import { WrappedService } from './WrappedService';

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
  files: ['a.ts'],
  approvals: 1,
  testRuns: 1,
  failedTestRuns: 0,
  ...patch,
});

const service = (rows: WrappedTurnRow[], levels: Record<string, number> = {}) =>
  new WrappedService({
    runs: { wrappedRows: () => ({ rows, historyFull: false }) },
    db,
    roomLevels: () => levels,
    now: () => NOW,
  });

describe('WrappedService', () => {
  it('returns the three periods from the recorded turns', () => {
    const b = service([row(), row({ endedAt: at(3, 10), startedAt: at(3, 9) })]).bundle();
    expect(b.generatedAt).toBe(NOW);
    expect(b.week.turns).toBe(1);
    expect(b.month.turns).toBe(2);
    expect(b.all.turns).toBe(2);
    expect(b.week.tokens?.total).toBe(10 + 500 + 8000 + 1000);
  });

  it('reads Beans per day and achievements from the economy tables', () => {
    db.run('INSERT INTO home_daily (day, done_turns, approval_beans, earned) VALUES (?, 0, 0, ?)', [
      '2026-11-24',
      120,
    ]);
    db.run('INSERT INTO home_daily (day, done_turns, approval_beans, earned) VALUES (?, 0, 0, ?)', [
      '2026-11-10',
      30,
    ]);
    db.run('INSERT INTO home_achievements (id, earned_at, ledger_id) VALUES (?, ?, NULL)', [
      'first-brew',
      at(24, 11),
    ]);
    const b = service([row(), row({ endedAt: at(10, 10), startedAt: at(10, 9) })]).bundle();
    expect(b.week.beans).toBe(120);
    expect(b.month.beans).toBe(150);
    expect(b.week.achievements).toBe(1);
  });

  it('a room filter drops Beans and uses that room', () => {
    const b = service([row(), row({ roomId: 'room-b', agentId: 'pip', agentName: 'Pip' })], {
      'room-a': 5,
      'room-b': 1,
    }).bundle({ roomId: 'room-b' });
    expect(b.week.turns).toBe(1);
    expect(b.week.topAgent?.name).toBe('Pip');
    expect(b.week.beans).toBeNull();
    expect(b.week.roomLevel).toBeNull();
    expect(service([row()], { 'room-a': 5 }).bundle({ roomId: 'room-a' }).week.roomLevel).toBe(5);
  });

  it('with no recorder (history failed to start) there is simply nothing to show', () => {
    const b = new WrappedService({
      runs: null,
      db,
      roomLevels: () => ({}),
      now: () => NOW,
    }).bundle();
    expect(b.week.turns).toBe(0);
    expect(b.all.turns).toBe(0);
  });

  it('a table that cannot be read leaves that stat off and keeps the card', () => {
    db.exec('DROP TABLE home_daily');
    db.exec('DROP TABLE home_achievements');
    const b = new WrappedService({
      runs: { wrappedRows: () => ({ rows: [row()], historyFull: false }) },
      db,
      roomLevels: () => {
        throw new Error('no styles');
      },
      now: () => NOW,
    }).bundle();
    expect(b.week.turns).toBe(1);
    expect(b.week.beans).toBeNull();
    expect(b.week.achievements).toBeNull();
    expect(b.week.roomLevel).toBeNull();
  });

  it('is read only: it writes nothing to the database', () => {
    const before = db.all('SELECT name FROM sqlite_master').length;
    service([row()]).bundle();
    expect(db.all('SELECT name FROM sqlite_master')).toHaveLength(before);
    expect(db.all('SELECT * FROM home_daily')).toHaveLength(0);
  });
});
