import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RequestList } from '@shared/deliverableRequests/types';
import type { DeliverableItem } from '@shared/deliverables/types';
import { ManualScheduler } from '../agents/Scheduler';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getRequest, insertRequest, listRequests } from '../storage/deliverableRequests';
import type { Db } from '../storage';
import {
  DeliverableRequestService,
  MAX_OPEN_REQUESTS,
  STARTUP_DELAY_MS,
  type RequestAgent,
} from './DeliverableRequestService';

const HOUR = 3_600_000;
const T0 = new Date(2026, 11, 2, 10, 0, 0).getTime();

let db: Db;
let scheduler: ManualScheduler;
let clock = T0;
let items: DeliverableItem[];
let agents: Record<string, RequestAgent | null>;
let changed: RequestList[];
let overdue: string[][];
let n = 0;

function item(over: Partial<DeliverableItem> = {}): DeliverableItem {
  return {
    id: 'a'.repeat(24),
    source: 'file',
    kind: 'report',
    viewer: 'markdown',
    ext: 'md',
    title: 'Signups',
    name: 'signups.md',
    relPath: 'deliverables/signups.md',
    path: '/work/deliverables/signups.md',
    agentId: 'agent-1',
    agentName: 'Maya',
    engine: 'claude-cli',
    roomId: 'room-1',
    project: 'Billing',
    turnId: 't1',
    size: 100,
    excerpt: '',
    prompt: '',
    reason: 'output-folder',
    createdAt: T0,
    updatedAt: T0,
    viewedAt: null,
    pinned: false,
    hidden: false,
    unseen: true,
    missing: false,
    ...over,
  };
}

function make(): DeliverableRequestService {
  return new DeliverableRequestService({
    db,
    scheduler,
    describeAgent: (id) => agents[id] ?? null,
    items: () => items,
    onChanged: (list) => changed.push(list),
    onOverdue: (ids) => overdue.push(ids),
    now: () => clock,
    newId: () => `req-${++n}`,
  });
}

function sent(
  service: DeliverableRequestService,
  over: Partial<Parameters<DeliverableRequestService['create']>[0]> = {},
): string {
  const made = service.create({
    agentId: 'agent-1',
    type: 'report',
    what: 'Compare signups',
    ...over,
  });
  if (!made.ok || !made.request) throw new Error('create failed');
  expect(service.markSent(made.request.id, true).ok).toBe(true);
  return made.request.id;
}

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  scheduler = new ManualScheduler();
  clock = T0;
  items = [];
  changed = [];
  overdue = [];
  agents = {
    'agent-1': { name: 'Maya', roomId: 'room-1' },
    'agent-2': { name: 'Ravi', roomId: 'room-1' },
  };
});
afterEach(() => db.close());

describe('creating a request', () => {
  it('keeps it unsent and returns the words for the agent, with the folder and the exact name', () => {
    const service = make();
    const made = service.create({
      agentId: 'agent-1',
      type: 'table',
      what: '  Signups by week ',
      fileName: 'signups',
      dueAt: T0 + 5 * HOUR,
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.request).toMatchObject({
      agentId: 'agent-1',
      agentName: 'Maya',
      roomId: 'room-1',
      type: 'table',
      what: 'Signups by week',
      fileName: 'signups.csv',
      status: 'open',
      sentAt: null,
    });
    expect(made.instruction).toContain('deliverables/signups.csv');
    expect(made.instruction).toContain('Signups by week');
    // a request whose message has not gone is not listed
    expect(service.list().requests).toEqual([]);
  });

  it('refuses an agent that does not exist or cannot be sent anything, a bad file name and a bad due time', () => {
    const service = make();
    agents['agent-3'] = null;
    expect(service.create({ agentId: 'agent-3', type: 'report', what: 'x' }).ok).toBe(false);
    expect(service.create({ agentId: 'nobody', type: 'report', what: 'x' }).ok).toBe(false);
    expect(
      service.create({ agentId: 'agent-1', type: 'report', what: 'x', fileName: '..' }).ok,
    ).toBe(false);
    expect(
      service.create({ agentId: 'agent-1', type: 'report', what: 'x', dueAt: T0 + 400 * 24 * HOUR })
        .ok,
    ).toBe(false);
    expect(db.all('SELECT * FROM deliverable_requests')).toHaveLength(0);
  });

  it('shows the request once the message went, and forgets it when it did not', () => {
    const service = make();
    const kept = service.create({ agentId: 'agent-1', type: 'report', what: 'x' });
    const lost = service.create({ agentId: 'agent-1', type: 'report', what: 'y' });
    if (!kept.ok || !kept.request || !lost.ok || !lost.request) throw new Error('create failed');
    expect(service.markSent(lost.request.id, false).ok).toBe(true);
    expect(service.markSent(kept.request.id, true).ok).toBe(true);
    expect(service.list().requests.map((r) => r.id)).toEqual([kept.request.id]);
    expect(getRequest(db, lost.request.id)).toBeNull();
    expect(changed.length).toBeGreaterThan(0);
    // a request that was sent cannot be un-sent by a late "it failed"
    expect(service.markSent(kept.request.id, false).ok).toBe(true);
    expect(service.list().requests).toHaveLength(1);
  });

  it('refuses confirming a request that is not there', () => {
    expect(make().markSent('ghost', true).ok).toBe(false);
  });

  it('stops at a hundred open requests', () => {
    const service = make();
    for (let i = 0; i < MAX_OPEN_REQUESTS; i++) {
      insertRequest(db, {
        id: `fill-${i}`,
        roomId: 'room-1',
        agentId: 'agent-1',
        agentName: 'Maya',
        type: 'report',
        what: 'x',
        fileName: '',
        dueAt: null,
        status: 'open',
        createdAt: T0,
        sentAt: T0,
        deliveredItemId: null,
        deliveredAt: null,
        overdueNotifiedAt: null,
        updatedAt: T0,
      });
    }
    expect(service.create({ agentId: 'agent-1', type: 'report', what: 'one more' }).ok).toBe(false);
  });
});

describe('meeting a request', () => {
  it('marks it delivered, linked to the file, when the same agent produces the right kind after it was sent', () => {
    const service = make();
    const id = sent(service);
    clock = T0 + HOUR;
    items = [item({ createdAt: clock, updatedAt: clock })];
    service.reconcile(items);
    expect(getRequest(db, id)).toMatchObject({
      status: 'delivered',
      deliveredItemId: 'a'.repeat(24),
      deliveredAt: clock,
    });
  });

  it('does not count a file made before the request, by another agent, or of another kind', () => {
    const service = make();
    clock = T0 + HOUR;
    const id = sent(service);
    items = [
      item({ updatedAt: T0 }), // before
      item({ id: '1'.repeat(24), agentId: 'agent-2', updatedAt: clock + 1 }), // someone else
      item({ id: '2'.repeat(24), kind: 'image', ext: 'png', name: 'c.png', updatedAt: clock + 1 }), // wrong kind
    ];
    service.reconcile(items);
    expect(getRequest(db, id)?.status).toBe('open');
  });

  it('is met right when the message is confirmed if the file is already there (the agent was quick)', () => {
    const service = make();
    const made = service.create({ agentId: 'agent-1', type: 'report', what: 'x' });
    if (!made.ok || !made.request) throw new Error('create failed');
    clock = T0 + 1000;
    items = [item({ updatedAt: clock })];
    service.markSent(made.request.id, true);
    // sent_at is the confirm time, and the file is not older than that
    expect(getRequest(db, made.request.id)?.status).toBe('delivered');
  });

  it('gives one file to one request', () => {
    const service = make();
    const a = sent(service, { what: 'a' });
    clock = T0 + 1000;
    const b = sent(service, { what: 'b' });
    clock = T0 + 2000;
    items = [item({ updatedAt: clock })];
    service.reconcile(items);
    expect(getRequest(db, a)?.status).toBe('delivered');
    expect(getRequest(db, b)?.status).toBe('open');
  });

  it('lets the owner mark it delivered by hand, with a real file or without one', () => {
    const service = make();
    const id = sent(service);
    expect(service.markDelivered(id, 'f'.repeat(24)).ok).toBe(false); // not in Deliverables
    items = [item({ updatedAt: T0 - HOUR })];
    expect(service.markDelivered(id, items[0]!.id).ok).toBe(true);
    expect(getRequest(db, id)).toMatchObject({
      status: 'delivered',
      deliveredItemId: items[0]!.id,
    });
    const other = sent(service, { what: 'again' });
    expect(service.markDelivered(other).ok).toBe(true);
    expect(getRequest(db, other)).toMatchObject({ status: 'delivered', deliveredItemId: null });
  });

  it('reopens a delivered request so only newer files can meet it again', () => {
    const service = make();
    const id = sent(service);
    clock = T0 + HOUR;
    items = [item({ updatedAt: clock })];
    service.reconcile(items);
    expect(getRequest(db, id)?.status).toBe('delivered');
    clock = T0 + 2 * HOUR;
    expect(service.reopen(id).ok).toBe(true);
    expect(getRequest(db, id)).toMatchObject({ status: 'open', deliveredItemId: null });
    service.reconcile(items); // the same old file does not meet it again
    expect(getRequest(db, id)?.status).toBe('open');
    items = [item({ id: '9'.repeat(24), name: 'again.md', updatedAt: clock + 10 })];
    service.reconcile(items);
    expect(getRequest(db, id)?.status).toBe('delivered');
  });
});

describe('changing a request', () => {
  it('edits the due time, clearing it with null, and refuses a finished request', () => {
    const service = make();
    const id = sent(service);
    expect(service.update(id, T0 + 3 * HOUR).ok).toBe(true);
    expect(getRequest(db, id)?.dueAt).toBe(T0 + 3 * HOUR);
    expect(service.update(id, null).ok).toBe(true);
    expect(getRequest(db, id)?.dueAt).toBeNull();
    expect(service.update(id, T0 + 400 * 24 * HOUR).ok).toBe(false);
    service.cancel(id);
    expect(service.update(id, T0 + HOUR).ok).toBe(false);
    expect(service.update('ghost', T0).ok).toBe(false);
  });

  it('reassigns to another available agent in one step, and counts from then', () => {
    const service = make();
    const id = sent(service);
    clock = T0 + HOUR;
    expect(service.reassign(id, 'agent-1').ok).toBe(false); // already with them
    expect(service.reassign(id, 'nobody').ok).toBe(false);
    expect(service.reassign(id, 'agent-2').ok).toBe(true);
    expect(getRequest(db, id)).toMatchObject({
      agentId: 'agent-2',
      agentName: 'Ravi',
      sentAt: clock,
    });
    // the old assignee's earlier file no longer counts; the new one's later file does
    items = [item({ updatedAt: clock + 1 })];
    service.reconcile(items);
    expect(getRequest(db, id)?.status).toBe('open');
    items = [
      item({ id: '3'.repeat(24), agentId: 'agent-2', agentName: 'Ravi', updatedAt: clock + 2 }),
    ];
    service.reconcile(items);
    expect(getRequest(db, id)?.status).toBe('delivered');
  });

  it('cancels, removes only what is finished, and refuses to cancel twice', () => {
    const service = make();
    const id = sent(service);
    expect(service.remove(id).ok).toBe(false); // still open
    expect(service.cancel(id).ok).toBe(true);
    expect(service.cancel(id).ok).toBe(false);
    expect(getRequest(db, id)?.status).toBe('cancelled');
    expect(service.reopen(id).ok).toBe(true);
    expect(service.cancel(id).ok).toBe(true);
    expect(service.remove(id).ok).toBe(true);
    expect(service.list().requests).toEqual([]);
  });
});

describe('overdue', () => {
  it('tells once, together, when requests pass their due time, and never again', () => {
    const service = make();
    const a = sent(service, { dueAt: T0 + HOUR });
    const b = sent(service, { what: 'b', dueAt: T0 + HOUR });
    sent(service, { what: 'no date' });
    scheduler.advance(HOUR - 1000);
    clock = T0 + HOUR - 1000;
    expect(overdue).toEqual([]);
    clock = T0 + HOUR;
    scheduler.advance(2000);
    expect(overdue).toHaveLength(1);
    expect(new Set(overdue[0])).toEqual(new Set([a, b]));
    expect(getRequest(db, a)?.overdueNotifiedAt).toBe(T0 + HOUR);
    clock = T0 + 5 * HOUR;
    scheduler.advance(5 * HOUR);
    expect(overdue).toHaveLength(1);
    expect(scheduler.pending).toBe(0);
  });

  it('says nothing for a request that was delivered or cancelled before it came due', () => {
    const service = make();
    const done = sent(service, { dueAt: T0 + HOUR });
    const gone = sent(service, { what: 'g', dueAt: T0 + HOUR });
    service.markDelivered(done);
    service.cancel(gone);
    clock = T0 + 2 * HOUR;
    scheduler.advance(2 * HOUR);
    expect(overdue).toEqual([]);
  });

  it('a new due time re-arms the notice (a deadline moved out is not "already told")', () => {
    const service = make();
    const id = sent(service, { dueAt: T0 + HOUR });
    clock = T0 + HOUR;
    scheduler.advance(HOUR + 100);
    expect(overdue).toHaveLength(1);
    service.update(id, T0 + 3 * HOUR);
    expect(getRequest(db, id)?.overdueNotifiedAt).toBeNull();
    clock = T0 + 3 * HOUR;
    scheduler.advance(2 * HOUR + 100);
    expect(overdue).toHaveLength(2);
  });

  it('on a start, a request that went overdue while the app was closed is told about once, after the window is up', () => {
    insertRequest(db, {
      id: 'old',
      roomId: 'room-1',
      agentId: 'agent-1',
      agentName: 'Maya',
      type: 'report',
      what: 'x',
      fileName: '',
      dueAt: T0 - 5 * HOUR,
      status: 'open',
      createdAt: T0 - 9 * HOUR,
      sentAt: T0 - 9 * HOUR,
      deliveredItemId: null,
      deliveredAt: null,
      overdueNotifiedAt: null,
      updatedAt: T0 - 9 * HOUR,
    });
    make();
    expect(overdue).toEqual([]);
    scheduler.advance(STARTUP_DELAY_MS - 1);
    expect(overdue).toEqual([]);
    scheduler.advance(2);
    expect(overdue).toEqual([['old']]);
    expect(listRequests(db)[0]?.overdueNotifiedAt).not.toBeNull();
  });

  it('keeps no timer after dispose', () => {
    const service = make();
    sent(service, { dueAt: T0 + HOUR });
    expect(scheduler.pending).toBe(1);
    service.dispose();
    expect(scheduler.pending).toBe(0);
  });
});
