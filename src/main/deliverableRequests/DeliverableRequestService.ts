// Requests for a deliverable, back end

import { randomUUID } from 'node:crypto';
import {
  buildInstruction,
  cleanFileName,
  dueProblem,
  isOverdue,
  matchRequests,
} from '@shared/deliverableRequests/model';
import type { CreateRequestInput } from '@shared/deliverableRequests/ipc';
import {
  EMPTY_REQUESTS,
  type DeliverableRequest,
  type RequestList,
  type RequestResult,
} from '@shared/deliverableRequests/types';
import type { DeliverableItem } from '@shared/deliverables/types';
import type { Scheduler } from '../agents/Scheduler';
import { logError } from '../log';
import type { Db } from '../storage';
import {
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
} from '../storage/deliverableRequests';

export const MAX_OPEN_REQUESTS = 100;
/** The first look at overdue requests after a start waits for the window to be up */
export const STARTUP_DELAY_MS = 8000;
const MAX_SLEEP_MS = 10 * 60 * 1000;

/** Who an agent is, as far as a request cares */
export interface RequestAgent {
  name: string;
  roomId: string | null;
}

export interface DeliverableRequestServiceOptions {
  db: Db;
  scheduler: Scheduler;
  describeAgent: (agentId: string) => RequestAgent | null;
  // The Deliverables space's current items (to meet requests, and to check a link the user made).
  items: () => readonly DeliverableItem[];
  onChanged: (list: RequestList) => void;
  /** Requests that just became overdue: the one notice each gets */
  onOverdue: (ids: string[]) => void;
  now?: () => number;
  newId?: () => string;
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export class DeliverableRequestService {
  private readonly now: () => number;
  private timer: unknown = null;
  private disposed = false;

  constructor(private readonly options: DeliverableRequestServiceOptions) {
    this.now = options.now ?? Date.now;
    try {
      pruneRequests(options.db, this.now());
    } catch (error) {
      logError('could not tidy the deliverable requests:', error);
    }
    this.arm(STARTUP_DELAY_MS);
  }

  list(): RequestList {
    try {
      return { requests: listRequests(this.options.db) };
    } catch (error) {
      logError('could not list the deliverable requests:', error);
      return EMPTY_REQUESTS;
    }
  }

  create(input: CreateRequestInput): RequestResult {
    const agent = this.options.describeAgent(input.agentId);
    if (!agent) return fail('That agent is not available.');
    const fileName = cleanFileName(input.fileName ?? '', input.type);
    if (fileName === null) return fail('Use a plain file name, like q3-summary.md.');
    const now = this.now();
    const dueAt = input.dueAt ?? null;
    if (dueAt !== null) {
      const problem = dueProblem(dueAt, now);
      if (problem) return fail(problem);
    }
    try {
      if (this.list().requests.filter((r) => r.status === 'open').length >= MAX_OPEN_REQUESTS) {
        return fail('There are a lot of open requests. Cancel or finish some first.');
      }
      const request: DeliverableRequest = {
        id: this.options.newId?.() ?? randomUUID(),
        roomId: agent.roomId,
        agentId: input.agentId,
        agentName: agent.name,
        type: input.type,
        what: input.what.trim(),
        fileName,
        dueAt,
        status: 'open',
        createdAt: now,
        sentAt: null,
        deliveredItemId: null,
        deliveredAt: null,
        overdueNotifiedAt: null,
        updatedAt: now,
      };
      insertRequest(this.options.db, request);
      return {
        ok: true,
        request,
        instruction: buildInstruction(request, now),
      };
    } catch (error) {
      logError('could not save the deliverable request:', error);
      return fail('Could not save the request.');
    }
  }

  /** the window says whether the message to the agent went */
  markSent(id: string, sent: boolean): RequestResult {
    const request = this.get(id);
    if (!request) return fail('That request is gone.');
    if (request.sentAt !== null) return { ok: true, request };
    try {
      if (!sent) {
        deleteRequest(this.options.db, id);
        return { ok: true };
      }
      setSent(this.options.db, id, this.now());
      this.afterChange(true);
      return { ok: true, request: this.get(id) ?? request };
    } catch (error) {
      logError('could not confirm the deliverable request:', error);
      return fail('Could not save the request.');
    }
  }

  // A new due time (null = none).
  update(id: string, dueAt: number | null): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status !== 'open') return fail('That request is finished.');
    const now = this.now();
    if (dueAt !== null) {
      const problem = dueProblem(dueAt, now);
      if (problem) return fail(problem);
    }
    return this.write(() => setDue(this.options.db, id, dueAt, now), id);
  }

  reassign(id: string, agentId: string): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status !== 'open') return fail('That request is finished.');
    if (request.value.agentId === agentId) return fail('It is already with that agent.');
    const agent = this.options.describeAgent(agentId);
    if (!agent) return fail('That agent is not available.');
    return this.write(
      () =>
        setAssignee(
          this.options.db,
          id,
          { id: agentId, name: agent.name, roomId: agent.roomId ?? request.value.roomId },
          this.now(),
        ),
      id,
    );
  }

  cancel(id: string): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status !== 'open') return fail('That request is already finished.');
    return this.write(() => setCancelled(this.options.db, id, this.now()), id);
  }

  remove(id: string): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status === 'open') return fail('Cancel the request first.');
    try {
      deleteRequest(this.options.db, id);
      this.afterChange(false);
      return { ok: true };
    } catch (error) {
      logError('could not remove the deliverable request:', error);
      return fail('Could not remove the request.');
    }
  }

  /** The user says it is done, with the deliverable that did it when one is named */
  markDelivered(id: string, itemId?: string): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status === 'cancelled') return fail('That request was cancelled.');
    if (itemId !== undefined && !this.options.items().some((i) => i.id === itemId)) {
      return fail('That file is not in Deliverables any more.');
    }
    return this.write(() => setDelivered(this.options.db, id, itemId ?? null, this.now()), id);
  }

  reopen(id: string): RequestResult {
    const request = this.sentRequest(id);
    if (!request.ok) return request;
    if (request.value.status === 'open') return { ok: true, request: request.value };
    return this.write(() => setReopened(this.options.db, id, this.now()), id);
  }

  // The deliverables changed: any open request that now has its file is delivered.
  reconcile(items: readonly DeliverableItem[] = this.options.items()): void {
    if (this.disposed) return;
    if (this.meet(items)) this.afterChange(false);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
  }

  private get(id: string): DeliverableRequest | null {
    try {
      return getRequest(this.options.db, id);
    } catch {
      return null;
    }
  }

  private sentRequest(
    id: string,
  ): { ok: true; value: DeliverableRequest } | { ok: false; error: string } {
    const request = this.get(id);
    if (!request || request.sentAt === null) return fail('That request is gone.');
    return { ok: true, value: request };
  }

  private write(change: () => void, id: string): RequestResult {
    try {
      change();
      this.afterChange(true);
      const request = this.get(id);
      return request ? { ok: true, request } : { ok: true };
    } catch (error) {
      logError('could not change the deliverable request:', error);
      return fail('Could not save the change.');
    }
  }

  // deliver every open request that has its file now. Returns whether any did.
  private meet(items: readonly DeliverableItem[]): boolean {
    try {
      const found = matchRequests(listRequests(this.options.db), items);
      if (found.size === 0) return false;
      const now = this.now();
      for (const [requestId, itemId] of found)
        setDelivered(this.options.db, requestId, itemId, now);
      return true;
    } catch (error) {
      logError('could not match deliverable requests:', error);
      return false;
    }
  }

  private afterChange(match: boolean): void {
    if (this.disposed) return;
    if (match) this.meet(this.options.items());
    this.options.onChanged(this.list());
    this.arm(0);
  }

  /** wake at the next due time of an open request that has not had its notice */
  private arm(minDelay: number): void {
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
    if (this.disposed) return;
    const now = this.now();
    let next: number | null = null;
    for (const r of this.list().requests) {
      if (r.status !== 'open' || r.dueAt === null || r.overdueNotifiedAt !== null) continue;
      next = next === null ? r.dueAt : Math.min(next, r.dueAt);
    }
    if (next === null) return;
    const delay = Math.min(MAX_SLEEP_MS, Math.max(minDelay, next - now, 50));
    this.timer = this.options.scheduler.setTimeout(() => {
      this.timer = null;
      this.look();
    }, delay);
  }

  private look(): void {
    if (this.disposed) return;
    const now = this.now();
    let notified: string[] = [];
    try {
      const due = listRequests(this.options.db).filter(
        (r) => isOverdue(r, now) && r.overdueNotifiedAt === null,
      );
      for (const r of due) setOverdueNotified(this.options.db, r.id, now);
      notified = due.map((r) => r.id);
    } catch (error) {
      logError('could not look for overdue requests:', error);
    }
    if (notified.length > 0) {
      this.options.onChanged(this.list());
      this.options.onOverdue(notified);
    }
    this.arm(0);
  }
}
