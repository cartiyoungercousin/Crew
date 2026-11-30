// Shared setup for the home and economy tests (never imported by app code).

import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { Ledger } from './ledger';

export interface Clock {
  now: number;
  tick(ms?: number): number;
}

export function makeClock(start = Date.UTC(2026, 10, 18, 12, 0, 0)): Clock {
  const clock: Clock = {
    now: start,
    tick(ms = 1000) {
      clock.now += ms;
      return clock.now;
    },
  };
  return clock;
}

export function makeDb(): Db {
  const db = openBetterSqlite(':memory:');
  runMigrations(db);
  return db;
}

export function addAgent(db: Db, id: string, createdAt = 1): void {
  db.run('INSERT INTO agents (id, name, created_at) VALUES (?, ?, ?)', [
    id,
    `Agent ${id}`,
    createdAt,
  ]);
}

let counter = 0;
export function seqIds(prefix = 'id'): () => string {
  return () => `${prefix}-${++counter}`;
}

/** Put Beans in the wallet through the real ledger (as an achievement would) */
export function giveBeans(ledger: Ledger, amount: number, key = `test-grant-${++counter}`): void {
  ledger.append({
    agentId: null,
    reason: 'achievement',
    sourceKey: `achievement:${key}`,
    sourceIds: [key],
    breakdown: [{ label: 'test', amount }],
  });
}
