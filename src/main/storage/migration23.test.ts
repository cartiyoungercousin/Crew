// Migration 23: the deliverables table. It adds one table and touches nothing else.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from './betterSqliteDriver';
import {
  DELIVERABLES_KEEP,
  countDeliverables,
  getDeliverable,
  listDeliverableRows,
  pruneDeliverables,
  setHidden,
  setPinned,
  setViewedAt,
  upsertDeliverable,
  type DeliverableInput,
} from './deliverables';
import { latestVersion, migrations, runMigrations } from './migrations';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const tables = () =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((r) => r.name);

function input(over: Partial<DeliverableInput> = {}): DeliverableInput {
  return {
    id: 'a'.repeat(24),
    source: 'file',
    kind: 'report',
    ext: 'md',
    title: 'Q3 review',
    name: 'q3.md',
    path: '/work/app/reports/q3.md',
    root: '/work/app',
    relPath: 'reports/q3.md',
    agentId: 'agent-1',
    agentName: 'Maya',
    engine: 'claude-cli',
    roomId: 'room-1',
    project: 'Billing',
    turnId: 'turn-1',
    size: 1200,
    excerpt: 'First lines',
    prompt: 'Summarize Q3',
    reason: 'output-folder',
    updatedAt: 5000,
    at: 5000,
    ...over,
  };
}

describe('migration 23: deliverables', () => {
  it('is the next version, contiguous, and upgrades a version 22 database without touching anything else', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(migrations.some((m) => m.version === 23)).toBe(true);
    expect(
      runMigrations(
        db,
        migrations.filter((m) => m.version <= 22),
      ),
    ).toBe(22);
    const before = tables();
    expect(before).not.toContain('deliverables');
    expect(runMigrations(db)).toBe(latestVersion());
    expect(latestVersion()).toBeGreaterThanOrEqual(23);
    expect(
      tables()
        .filter((t) => t !== 'deliverable_requests')
        .sort(),
    ).toEqual([...before, 'deliverables'].sort());
    expect(db.all<{ name: string }>('PRAGMA table_info(deliverables)').map((c) => c.name)).toEqual([
      'id',
      'source',
      'kind',
      'ext',
      'title',
      'name',
      'path',
      'root',
      'rel_path',
      'agent_id',
      'agent_name',
      'engine',
      'room_id',
      'project',
      'turn_id',
      'size',
      'excerpt',
      'prompt',
      'reason',
      'created_at',
      'updated_at',
      'viewed_at',
      'pinned',
      'hidden',
    ]);
  });

  it('runs on a fresh database and again as a no-op', () => {
    runMigrations(db);
    expect(runMigrations(db)).toBe(latestVersion());
    expect(countDeliverables(db)).toBe(0);
  });
});

describe('deliverable rows', () => {
  beforeEach(() => {
    runMigrations(db);
  });

  it('round-trips a row and starts it unseen, unpinned and shown', () => {
    expect(upsertDeliverable(db, input())).toEqual({ isNew: true });
    expect(getDeliverable(db, 'a'.repeat(24))).toEqual({
      id: 'a'.repeat(24),
      source: 'file',
      kind: 'report',
      ext: 'md',
      title: 'Q3 review',
      name: 'q3.md',
      path: '/work/app/reports/q3.md',
      root: '/work/app',
      relPath: 'reports/q3.md',
      agentId: 'agent-1',
      agentName: 'Maya',
      engine: 'claude-cli',
      roomId: 'room-1',
      project: 'Billing',
      turnId: 'turn-1',
      size: 1200,
      excerpt: 'First lines',
      prompt: 'Summarize Q3',
      reason: 'output-folder',
      createdAt: 5000,
      updatedAt: 5000,
      viewedAt: null,
      pinned: false,
      hidden: false,
    });
    expect(getDeliverable(db, 'b'.repeat(24))).toBeNull();
  });

  it('can start a row as already seen (the first look back over old turns)', () => {
    upsertDeliverable(db, input({ viewed: true }));
    expect(getDeliverable(db, 'a'.repeat(24))?.viewedAt).toBe(5000);
  });

  it('writes the same file again as the same row: newer, with the owner marks kept', () => {
    const id = 'a'.repeat(24);
    upsertDeliverable(db, input());
    setPinned(db, id, true);
    setHidden(db, id, true);
    setViewedAt(db, id, 6000);
    expect(
      upsertDeliverable(
        db,
        input({
          size: 2400,
          title: 'Q3 review (v2)',
          turnId: 'turn-9',
          agentId: 'agent-2',
          updatedAt: 9000,
          at: 9000,
        }),
      ),
    ).toEqual({ isNew: false });
    expect(countDeliverables(db)).toBe(1);
    expect(getDeliverable(db, id)).toMatchObject({
      size: 2400,
      title: 'Q3 review (v2)',
      turnId: 'turn-9',
      agentId: 'agent-2',
      createdAt: 5000,
      updatedAt: 9000,
      viewedAt: 6000,
      pinned: true,
      hidden: true,
    });
  });

  it('never moves a row back in time', () => {
    upsertDeliverable(db, input({ updatedAt: 9000, at: 9000 }));
    upsertDeliverable(db, input({ updatedAt: 3000, at: 3000 }));
    expect(getDeliverable(db, 'a'.repeat(24))?.updatedAt).toBe(9000);
  });

  it('sets and clears the owner marks, and says when the item is gone', () => {
    const id = 'a'.repeat(24);
    upsertDeliverable(db, input());
    expect(setPinned(db, id, true)).toBe(true);
    expect(getDeliverable(db, id)?.pinned).toBe(true);
    expect(setPinned(db, id, false)).toBe(true);
    expect(getDeliverable(db, id)?.pinned).toBe(false);
    expect(setHidden(db, id, true)).toBe(true);
    expect(getDeliverable(db, id)?.hidden).toBe(true);
    expect(setViewedAt(db, id, 7000)).toBe(true);
    expect(getDeliverable(db, id)?.viewedAt).toBe(7000);
    expect(setViewedAt(db, id, null)).toBe(true);
    expect(getDeliverable(db, id)?.viewedAt).toBeNull();
    expect(setPinned(db, 'f'.repeat(24), true)).toBe(false);
  });

  it('lists newest first and keeps every pinned row past the limit', () => {
    for (let i = 0; i < 6; i++) {
      upsertDeliverable(
        db,
        input({ id: i.toString(16).padStart(24, '0'), updatedAt: 1000 + i, at: 1000 + i }),
      );
    }
    setPinned(db, '0'.padStart(24, '0'), true);
    const ids = listDeliverableRows(db, 3).map((r) => Number.parseInt(r.id, 16));
    expect(ids).toEqual([5, 4, 3, 0]);
  });

  it('prunes past the keep limit, spares pinned rows, and names the snapshot files to remove', () => {
    for (let i = 0; i < 5; i++) {
      upsertDeliverable(
        db,
        input({
          id: i.toString(16).padStart(24, '0'),
          source: i % 2 === 0 ? 'reply' : 'file',
          path: `/data/replies/${i}.md`,
          updatedAt: 1000 + i,
          at: 1000 + i,
        }),
      );
    }
    setPinned(db, '0'.padStart(24, '0'), true);
    const removed = pruneDeliverables(db, 2);
    expect(countDeliverables(db)).toBe(3); // the newest two and the pinned one
    expect(removed).toEqual(['/data/replies/2.md']); // reply 0 is pinned, reply 4 stays
    expect(DELIVERABLES_KEEP).toBeGreaterThan(500);
  });
});
