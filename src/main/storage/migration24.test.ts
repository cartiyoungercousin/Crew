// Migration 24: the deliverable_requests table.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeliverableRequest } from '@shared/deliverableRequests/types';
import { openBetterSqlite } from './betterSqliteDriver';
import {
  FINISHED_KEEP_MS,
  REQUESTS_KEEP,
  countRequests,
  deleteRequest,
  getRequest,
  insertRequest,
  listRequests,
  pruneRequests,
  setAssignee,
  setCancelled,
  setDelivered,
  setDue,
  setOverdueNotified,
  setReopened,
  setSent,
} from './deliverableRequests';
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

function request(over: Partial<DeliverableRequest> = {}): DeliverableRequest {
  return {
    id: 'r1',
    roomId: 'room-1',
    agentId: 'agent-1',
    agentName: 'Maya',
    type: 'report',
    what: 'Compare signups',
    fileName: 'signups.md',
    dueAt: 9000,
    status: 'open',
    createdAt: 1000,
    sentAt: 1000,
    deliveredItemId: null,
    deliveredAt: null,
    overdueNotifiedAt: null,
    updatedAt: 1000,
    ...over,
  };
}

describe('migration 24: deliverable requests', () => {
  it('is the next version, contiguous, and upgrades a version 23 database without touching anything else', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(migrations.some((m) => m.version === 24)).toBe(true);
    expect(
      runMigrations(
        db,
        migrations.filter((m) => m.version <= 23),
      ),
    ).toBe(23);
    const before = tables();
    expect(before).not.toContain('deliverable_requests');
    expect(runMigrations(db)).toBe(latestVersion());
    expect(latestVersion()).toBeGreaterThanOrEqual(24);
    expect(tables().sort()).toEqual([...before, 'deliverable_requests'].sort());
    expect(
      db.all<{ name: string }>('PRAGMA table_info(deliverable_requests)').map((c) => c.name),
    ).toEqual([
      'id',
      'room_id',
      'agent_id',
      'agent_name',
      'type',
      'what',
      'file_name',
      'due_at',
      'status',
      'created_at',
      'sent_at',
      'delivered_item_id',
      'delivered_at',
      'overdue_notified_at',
      'updated_at',
    ]);
  });

  it('is safe to run again', () => {
    runMigrations(db);
    expect(runMigrations(db)).toBe(latestVersion());
  });

  it('refuses a status that is not open, delivered or cancelled', () => {
    runMigrations(db);
    expect(() => insertRequest(db, request({ status: 'late' as never }))).toThrow();
  });
});

describe('deliverable request rows', () => {
  beforeEach(() => {
    runMigrations(db);
  });

  it('stores a request and reads it back as it was', () => {
    insertRequest(db, request());
    expect(getRequest(db, 'r1')).toEqual(request());
    expect(getRequest(db, 'nope')).toBeNull();
    expect(countRequests(db)).toBe(1);
  });

  it('lists only requests that were sent, oldest first', () => {
    insertRequest(db, request({ id: 'b', createdAt: 2000 }));
    insertRequest(db, request({ id: 'a', createdAt: 1000 }));
    insertRequest(db, request({ id: 'unsent', sentAt: null, createdAt: 1500 }));
    expect(listRequests(db).map((r) => r.id)).toEqual(['a', 'b']);
    setSent(db, 'unsent', 3000);
    expect(listRequests(db).map((r) => r.id)).toEqual(['a', 'unsent', 'b']);
    expect(getRequest(db, 'unsent')?.sentAt).toBe(3000);
  });

  it('changes the due time and lets the overdue notice happen again', () => {
    insertRequest(db, request({ overdueNotifiedAt: 5000 }));
    setDue(db, 'r1', 20_000, 6000);
    expect(getRequest(db, 'r1')).toMatchObject({
      dueAt: 20_000,
      overdueNotifiedAt: null,
      updatedAt: 6000,
    });
    setDue(db, 'r1', null, 7000);
    expect(getRequest(db, 'r1')?.dueAt).toBeNull();
    setOverdueNotified(db, 'r1', 8000);
    expect(getRequest(db, 'r1')?.overdueNotifiedAt).toBe(8000);
  });

  it('moves a request to another agent and counts from then', () => {
    insertRequest(db, request());
    setAssignee(db, 'r1', { id: 'agent-2', name: 'Ravi', roomId: 'room-2' }, 4000);
    expect(getRequest(db, 'r1')).toMatchObject({
      agentId: 'agent-2',
      agentName: 'Ravi',
      roomId: 'room-2',
      sentAt: 4000,
    });
  });

  it('delivers, cancels and reopens', () => {
    insertRequest(db, request());
    setDelivered(db, 'r1', 'a'.repeat(24), 5000);
    expect(getRequest(db, 'r1')).toMatchObject({
      status: 'delivered',
      deliveredItemId: 'a'.repeat(24),
      deliveredAt: 5000,
    });
    setReopened(db, 'r1', 6000);
    expect(getRequest(db, 'r1')).toMatchObject({
      status: 'open',
      deliveredItemId: null,
      deliveredAt: null,
      sentAt: 6000,
    });
    setCancelled(db, 'r1', 7000);
    expect(getRequest(db, 'r1')?.status).toBe('cancelled');
    deleteRequest(db, 'r1');
    expect(getRequest(db, 'r1')).toBeNull();
  });

  it('forgets unsent requests after an hour, old finished ones after the keep time, and trims to the cap', () => {
    const now = 10 * FINISHED_KEEP_MS;
    insertRequest(db, request({ id: 'unsent-old', sentAt: null, createdAt: now - 2 * 3_600_000 }));
    insertRequest(db, request({ id: 'unsent-new', sentAt: null, createdAt: now - 1000 }));
    insertRequest(
      db,
      request({ id: 'old-done', status: 'delivered', updatedAt: now - FINISHED_KEEP_MS - 1 }),
    );
    insertRequest(db, request({ id: 'new-done', status: 'delivered', updatedAt: now - 1000 }));
    insertRequest(db, request({ id: 'open-old', updatedAt: 1 }));
    pruneRequests(db, now);
    const ids = db
      .all<{ id: string }>('SELECT id FROM deliverable_requests ORDER BY id')
      .map((r) => r.id);
    expect(ids).toEqual(['new-done', 'open-old', 'unsent-new']);

    db.exec('DELETE FROM deliverable_requests');
    for (let i = 0; i < REQUESTS_KEEP + 5; i++) {
      insertRequest(db, request({ id: `d${i}`, status: 'cancelled', updatedAt: now - 5000 + i }));
    }
    insertRequest(db, request({ id: 'still-open', updatedAt: 1 }));
    pruneRequests(db, now);
    expect(countRequests(db)).toBe(REQUESTS_KEEP + 1);
    expect(getRequest(db, 'still-open')).not.toBeNull();
    expect(getRequest(db, 'd0')).toBeNull();
    expect(getRequest(db, `d${REQUESTS_KEEP + 4}`)).not.toBeNull();
  });
});
