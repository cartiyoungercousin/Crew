// Migration 22: the message queue's two tables. It adds tables and touches nothing else.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from './migrations';
import {
  deleteQueueAgent,
  loadQueueConfigs,
  loadQueueItems,
  pruneQueueStarted,
  queueAgentIds,
  saveQueueConfig,
  saveQueueItem,
} from './queue';
import type { Db } from './types';
import { DEFAULT_QUEUE_CONFIG } from '@shared/queue/types';
import { item } from '@shared/queue/queueTestKit';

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

describe('migration 22: the message queue', () => {
  it('is the next version, contiguous, and upgrades a version 21 database without touching anything else', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(migrations.some((m) => m.version === 22)).toBe(true);
    expect(
      runMigrations(
        db,
        migrations.filter((m) => m.version <= 21),
      ),
    ).toBe(21);
    const before = tables();
    expect(runMigrations(db)).toBe(latestVersion());
    expect(tables().sort()).toEqual([...before, 'queue_items', 'queue_agents'].sort());
    expect(db.all<{ name: string }>('PRAGMA table_info(queue_items)').map((c) => c.name)).toEqual([
      'id',
      'agent_id',
      'pos',
      'status',
      'created_at',
      'started_at',
      'data',
    ]);
    expect(db.all<{ name: string }>('PRAGMA table_info(queue_agents)').map((c) => c.name)).toEqual([
      'agent_id',
      'config',
    ]);
  });

  it('round-trips an item and keeps no authority: the ticket and the immediate flag are never stored', () => {
    runMigrations(db);
    const original = item({
      id: 'q1',
      agentId: 'a1',
      text: 'hello',
      conditions: { prev: 'tests-passed', hours: { start: 9, end: 17 } },
      limits: { maxTurnMs: 600_000 },
      onFail: 'wait',
      pinned: true,
      immediate: true,
    });
    saveQueueItem(db, original);
    const [loaded] = loadQueueItems(db);
    expect(loaded).toMatchObject({
      id: 'q1',
      text: 'hello',
      pinned: true,
      onFail: 'wait',
      immediate: false,
    });
    expect(loaded!.conditions.prev).toBe('tests-passed');
    expect(loaded!.conditions.hours).toEqual({ start: 9, end: 17 });
    expect(loaded!.limits.maxTurnMs).toBe(600_000);
    const raw = JSON.stringify(db.all('SELECT * FROM queue_items'));
    expect(raw).not.toMatch(/ticket/i);
  });

  it('saves and loads each agent’s choices, and an unreadable row is ignored', () => {
    runMigrations(db);
    saveQueueConfig(db, 'a1', { ...DEFAULT_QUEUE_CONFIG, gapMs: 5000, stopOnFailure: false });
    expect(loadQueueConfigs(db).get('a1')).toMatchObject({ gapMs: 5000, stopOnFailure: false });
    db.run(
      "INSERT INTO queue_items (id, agent_id, pos, status, created_at, started_at, data) VALUES ('bad','a1',1,'queued',0,NULL,'{nope')",
    );
    db.run(
      "INSERT INTO queue_items (id, agent_id, pos, status, created_at, started_at, data) VALUES ('odd','a1',2,'exploded',0,NULL,'{}')",
    );
    expect(loadQueueItems(db)).toEqual([]);
  });

  it('forgets a removed agent entirely and prunes old finished rows', () => {
    runMigrations(db);
    saveQueueItem(db, item({ id: 'x', agentId: 'a1' }));
    saveQueueItem(db, { ...item({ id: 'old', agentId: 'a2', status: 'done' }), startedAt: 100 });
    saveQueueItem(db, { ...item({ id: 'new', agentId: 'a2', status: 'done' }), startedAt: 9000 });
    saveQueueConfig(db, 'a1', DEFAULT_QUEUE_CONFIG);
    expect(queueAgentIds(db).sort()).toEqual(['a1', 'a2']);
    deleteQueueAgent(db, 'a1');
    expect(queueAgentIds(db)).toEqual(['a2']);
    pruneQueueStarted(db, 5000);
    expect(loadQueueItems(db).map((i) => i.id)).toEqual(['new']);
  });
});
