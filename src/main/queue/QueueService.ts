import { randomUUID } from 'node:crypto';
import type { AgentState } from '@shared/agent';
import type { AgentEvent, TurnEndReason } from '@shared/events';
import type { SendMessageResult } from '@shared/ipc';
import {
  catchesFailure,
  nextDueAt,
  planQueue,
  type AgentFacts,
  type QueuePlan,
  type World,
} from '@shared/queue/evaluate';
import {
  deadlineOf,
  duplicateOptions,
  limitResumeFacts,
  limitStillOn,
  makeItem,
  moveItem,
  nextOrder,
  orderItems,
} from '@shared/queue/model';
import { durationText } from '@shared/queue/text';
import { HELD_WAIT_POLL_MS, SESSION_WAITING_FOR_CLAUDE } from '@shared/sessionHandoff';
import {
  DAILY_QUEUE_TURN_CAP,
  DEFAULT_QUEUE_CONFIG,
  FINISHED_KEEP_COUNT,
  FINISHED_KEEP_MS,
  MAX_QUEUED_PER_AGENT,
  MAX_QUEUED_TOTAL,
  PRESENT_IDLE_MS,
  QUEUE_START_DELAY_MS,
  QUEUE_TICK_MS,
  isFinished,
  isLive,
  type AgentQueueView,
  type PauseReason,
  type QueueConfig,
  type QueueItem,
  type QueueItemOptions,
  type QueueItemView,
  type QueueSnapshot,
  type TurnFacts,
} from '@shared/queue/types';
import { parseConfigPatch, parseOptions, parseQueueText } from '@shared/queue/validate';
import type { Scheduler } from '../agents/Scheduler';
import { ticketUnspent, type UserActionTicket } from '../agents/tickets';
import type { Db } from '../storage';
import {
  deleteQueueAgent,
  deleteQueueItem,
  loadQueueConfigs,
  loadQueueItems,
  pruneQueueStarted,
  saveQueueConfig,
  saveQueueItem,
} from '../storage/queue';

// The part of AgentManager the queue uses.
export interface QueueAgents {
  get(agentId: string): AgentState | undefined;
  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult;
  canStartNow(
    agentId: string,
  ): { ok: true } | { ok: false; error: string; transient: boolean; held?: true };
  takeBackIfFree?(agentId: string): boolean;
  stop(agentId: string): { ok: true } | { ok: false; error: string };
}

export interface QueueServiceOptions {
  db: Db;
  agents: QueueAgents;
  scheduler: Scheduler;
  onChanged: (snapshot: QueueSnapshot) => void;
  now?: () => number;
  present?: () => boolean;
  quiet?: () => { enabled: boolean; start: number; end: number };
  newId?: () => string;
  log?: (line: string) => void;
}

export type QueueActionResult = { ok: true; itemId?: string } | { ok: false; error: string };
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

const NEEDS_OWNER = 'Refused: a queued message needs an owner action.';
const MAX_STEP_MS = QUEUE_TICK_MS * 2;
const MIN_DELAY_MS = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export class QueueService {
  private readonly items = new Map<string, QueueItem>();
  private readonly configs = new Map<string, QueueConfig>();
  private readonly tickets = new Map<string, UserActionTicket>();
  private readonly accepted = new WeakSet<object>();
  private readonly gapLeft = new Map<string, number>();
  private readonly lastTurn = new Map<string, TurnFacts>();
  private readonly turnTests = new Map<
    string,
    { turnId: string; passed: boolean; failed: boolean }
  >();
  /** Why the queue itself stopped an agent's turn (so its end is not mistaken for the user's Stop) */
  private readonly stopCause = new Map<string, 'limit' | 'send-now'>();
  private readonly starting = new Map<string, string>();
  private readonly startsAt = new Map<string, number | null>();
  /** Finished items the user cleared: kept (the day's count needs them) but not shown */
  private readonly hidden = new Set<string>();
  private timer: unknown = null;
  private evalAt: number | null = null;
  private lastTick: number;
  private reconciling = false;
  private again = false;
  private notifyQueued = false;
  private readonly heldAgents = new Set<string>();
  private started = false;
  private disposed = false;

  constructor(private readonly options: QueueServiceOptions) {
    this.lastTick = this.now();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const now = this.now();
    for (const [agentId, config] of loadQueueConfigs(this.options.db)) {
      this.configs.set(agentId, config);
    }
    const resumeAgents = new Set<string>();
    for (const item of loadQueueItems(this.options.db)) {
      if (!this.options.agents.get(item.agentId)) {
        deleteQueueItem(this.options.db, item.id);
        continue;
      }
      if (item.status === 'running') {
        item.status = 'failed';
        item.reason = 'Interrupted by a restart.';
        item.endedAt = now;
        saveQueueItem(this.options.db, item);
      } else if (isLive(item.status)) {
        item.status = 'paused';
        resumeAgents.add(item.agentId);
      }
      this.items.set(item.id, item);
    }
    for (const agentId of resumeAgents) {
      const config = this.config(agentId);
      this.setConfig(agentId, {
        ...config,
        paused: true,
        pauseReason: 'restart',
        pauseNote: null,
        pauseAfterCurrent: false,
      });
    }
    pruneQueueStarted(this.options.db, startOfDay(now) - DAY_MS);
    this.lastTick = now;
    if (resumeAgents.size > 0)
      this.log(`queue: ${resumeAgents.size} queue(s) came back paused (restart)`);
    this.reconcile();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
    this.tickets.clear(); // authority never outlives the service
  }

  snapshot(): QueueSnapshot {
    const now = this.now();
    const agents: AgentQueueView[] = [];
    const ids = new Set<string>([
      ...this.configs.keys(),
      ...[...this.items.values()].map((i) => i.agentId),
    ]);
    for (const agentId of ids) {
      if (!this.options.agents.get(agentId)) continue;
      const views = this.visibleItems(agentId, now).map((item) => this.view(item));
      const config = this.config(agentId);
      const isDefault = JSON.stringify(config) === JSON.stringify(DEFAULT_QUEUE_CONFIG);
      if (views.length === 0 && isDefault) continue;
      const live = views.filter((v) => isLive(v.status) || v.status === 'running').length;
      agents.push({
        agentId,
        config: { ...config },
        items: views,
        live,
        needsResume: this.needsResume(agentId),
        heldByClaude: this.heldAgents.has(agentId) && this.liveOf(agentId).length > 0,
      });
    }
    return {
      agents,
      today: { started: this.startedToday(now), cap: DAILY_QUEUE_TURN_CAP },
      total: { live: this.liveTotal(), cap: MAX_QUEUED_TOTAL },
      limitResumes: limitResumeFacts(this.items.values()).filter(
        (r) => r.startedAt > now - 2 * DAY_MS,
      ),
      at: now,
    };
  }

  needsResume(agentId: string): number {
    return this.liveOf(agentId).filter((item) => !this.tickets.has(item.id)).length;
  }

  /** The user pressed Queue. `ticket` is the one this click earned. */
  enqueue(
    input: { agentId: string; text: string; options?: unknown },
    ticket: UserActionTicket | null | undefined,
  ): QueueActionResult {
    const gate = this.acceptTicket(ticket);
    if (gate) return gate;
    const made = this.create(input.agentId, input.text, input.options);
    if (!made.ok) return made;
    this.tickets.set(made.item.id, ticket as UserActionTicket);
    this.afterChange();
    return { ok: true, itemId: made.item.id };
  }

  duplicate(itemId: string, ticket: UserActionTicket | null | undefined): QueueActionResult {
    const gate = this.acceptTicket(ticket);
    if (gate) return gate;
    const source = this.items.get(itemId);
    if (!source) return refuse('That message is gone.');
    const options = duplicateOptions(source);
    const now = this.now();
    // a time that has passed would start the copy at once or expire it: drop it
    if (options.conditions.notBefore !== null && options.conditions.notBefore <= now) {
      options.conditions = { ...options.conditions, notBefore: null };
    }
    if (options.limits.expireAt !== null && options.limits.expireAt <= now) {
      options.limits = { ...options.limits, expireAt: null };
    }
    const made = this.create(source.agentId, source.text, options, { skipParse: true });
    if (!made.ok) return made;
    this.tickets.set(made.item.id, ticket as UserActionTicket);
    this.afterChange();
    return { ok: true, itemId: made.item.id };
  }

  runNow(itemId: string, ticket: UserActionTicket | null | undefined): QueueActionResult {
    const gate = this.acceptTicket(ticket);
    if (gate) return gate;
    const item = this.items.get(itemId);
    if (!item || !isLive(item.status))
      return refuse('That message has already started or finished.');
    const can = this.options.agents.canStartNow(item.agentId);
    if (!can.ok) return refuse(can.error);
    this.tickets.set(item.id, ticket as UserActionTicket); // the old ticket is simply forgotten: it was never spent
    item.immediate = true;
    this.persist(item);
    this.reconcile();
    const after = this.items.get(itemId);
    if (after?.status === 'failed') return refuse(after.reason);
    return { ok: true, itemId };
  }

  sendNow(
    input: { agentId: string; text: string },
    ticket: UserActionTicket | null | undefined,
  ): QueueActionResult {
    const gate = this.acceptTicket(ticket);
    if (gate) return gate;
    const made = this.create(input.agentId, input.text, undefined, { immediate: true });
    if (!made.ok) return made;
    this.tickets.set(made.item.id, ticket as UserActionTicket);
    const agent = this.options.agents.get(made.item.agentId);
    if (agent?.busy) {
      this.stopCause.set(made.item.agentId, 'send-now');
      const stopped = this.options.agents.stop(made.item.agentId);
      if (!stopped.ok) {
        this.stopCause.delete(made.item.agentId);
        this.drop(made.item);
        this.afterChange();
        return refuse(stopped.error);
      }
    }
    this.afterChange();
    const item = this.items.get(made.item.id);
    if (item?.status === 'failed') return refuse(item.reason);
    return { ok: true, itemId: made.item.id };
  }

  resume(
    agentId: string,
    tickets: readonly (UserActionTicket | null | undefined)[],
  ): QueueActionResult {
    if (!this.options.agents.get(agentId)) return refuse('Unknown agent.');
    const unarmed = orderItems(this.liveOf(agentId)).filter((item) => !this.tickets.has(item.id));
    let index = 0;
    for (const item of unarmed) {
      const ticket = tickets[index++];
      if (ticketUnspent(ticket) && !this.accepted.has(ticket as object)) {
        this.accepted.add(ticket as object);
        this.tickets.set(item.id, ticket as UserActionTicket);
      }
    }
    const config = this.config(agentId);
    this.setConfig(agentId, {
      ...config,
      paused: false,
      pauseReason: null,
      pauseNote: null,
      pauseAfterCurrent: false,
    });
    this.afterChange();
    return { ok: true };
  }

  remove(itemId: string): QueueActionResult {
    const item = this.items.get(itemId);
    if (!item) return { ok: true };
    if (item.status === 'running') return refuse('It is running. Stop the turn instead.');
    this.drop(item);
    this.afterChange();
    return { ok: true };
  }

  update(itemId: string, patch: { text?: unknown; options?: unknown }): QueueActionResult {
    const item = this.items.get(itemId);
    if (!item || !isLive(item.status))
      return refuse('That message has already started or finished.');
    const now = this.now();
    if (patch.text !== undefined) {
      const text = parseQueueText(patch.text);
      if (!text.ok) return refuse(text.error);
      item.text = text.value;
    }
    if (patch.options !== undefined) {
      const options = parseOptions(patch.options, now);
      if (!options.ok) return refuse(options.error);
      const problem = this.checkAfter(item.agentId, options.value);
      if (problem) return refuse(problem);
      const sameAfter = options.value.conditions.after?.agentId === item.conditions.after?.agentId;
      item.conditions = options.value.conditions;
      item.limits = options.value.limits;
      item.onFail = options.value.onFail;
      if (!sameAfter) item.after = this.bindAfter(options.value);
    }
    this.persist(item);
    this.afterChange();
    return { ok: true, itemId };
  }

  reorder(itemId: string, toIndex: number): QueueActionResult {
    const item = this.items.get(itemId);
    if (!item || !isLive(item.status))
      return refuse('That message has already started or finished.');
    const changes = moveItem(this.liveOf(item.agentId), itemId, toIndex);
    if (changes) {
      for (const [id, order] of changes) {
        const other = this.items.get(id);
        if (other) {
          other.order = order;
          this.persist(other);
        }
      }
      this.afterChange();
    }
    return { ok: true, itemId };
  }

  pin(itemId: string, pinned: boolean): QueueActionResult {
    const item = this.items.get(itemId);
    if (!item || !isLive(item.status))
      return refuse('That message has already started or finished.');
    if (item.pinned !== pinned) {
      item.pinned = pinned;
      if (pinned) {
        const lowest = this.liveOf(item.agentId).reduce(
          (min, other) => Math.min(min, other.order),
          item.order,
        );
        item.order = lowest - 1;
      }
      this.persist(item);
      this.afterChange();
    }
    return { ok: true, itemId };
  }

  move(itemId: string, toAgentId: string): QueueActionResult {
    const item = this.items.get(itemId);
    if (!item || !isLive(item.status))
      return refuse('That message has already started or finished.');
    if (item.agentId === toAgentId) return { ok: true, itemId };
    const target = this.options.agents.get(toAgentId);
    const from = this.options.agents.get(item.agentId);
    if (!target || target.config.adapter === 'external') return refuse('It cannot be moved there.');
    if (from && (from.config.roomId ?? null) !== (target.config.roomId ?? null)) {
      return refuse('It can only move to an agent of the same room.');
    }
    if (this.liveOf(toAgentId).length >= MAX_QUEUED_PER_AGENT) {
      return refuse(`${target.config.name}'s queue is full (${MAX_QUEUED_PER_AGENT}).`);
    }
    item.agentId = toAgentId;
    item.order = nextOrder(this.itemsOf(toAgentId));
    item.pinned = false;
    item.immediate = false;
    if (item.conditions.after?.agentId === toAgentId) {
      item.conditions = { ...item.conditions, after: null };
      item.after = { turnId: null, ended: null };
    }
    this.persist(item);
    this.afterChange();
    this.afterChange();
    return { ok: true, itemId };
  }

  pause(agentId: string): QueueActionResult {
    if (!this.options.agents.get(agentId)) return refuse('Unknown agent.');
    this.setConfig(agentId, {
      ...this.config(agentId),
      paused: true,
      pauseReason: 'owner',
      pauseNote: null,
    });
    this.afterChange();
    return { ok: true };
  }

  pauseAfterCurrent(agentId: string, on: boolean): QueueActionResult {
    if (!this.options.agents.get(agentId)) return refuse('Unknown agent.');
    const running = this.runningOf(agentId);
    if (on && !running) return this.pause(agentId); // nothing runs: "after the current one" is now
    this.setConfig(agentId, { ...this.config(agentId), pauseAfterCurrent: on });
    this.afterChange();
    return { ok: true };
  }

  setQueueConfig(agentId: string, raw: unknown): QueueActionResult {
    if (!this.options.agents.get(agentId)) return refuse('Unknown agent.');
    const patch = parseConfigPatch(raw);
    if (!patch.ok) return refuse(patch.error);
    this.setConfig(agentId, { ...this.config(agentId), ...patch.value });
    this.afterChange();
    return { ok: true };
  }

  clearFinished(agentId: string): QueueActionResult {
    for (const item of this.itemsOf(agentId)) {
      if (isFinished(item.status)) this.drop(item);
    }
    this.afterChange();
    return { ok: true };
  }

  handleEvent(event: AgentEvent): void {
    if (this.disposed) return;
    const agentId = event.agentId;
    switch (event.type) {
      case 'turn_start': {
        this.turnTests.set(agentId, { turnId: event.turnId, passed: false, failed: false });
        const own = this.starting.get(agentId);
        const item = own ? this.items.get(own) : undefined;
        if (item && item.status === 'running' && item.turnId === null) item.turnId = event.turnId;
        for (const waiting of this.items.values()) {
          if (
            isLive(waiting.status) &&
            waiting.conditions.after?.agentId === agentId &&
            waiting.after.turnId === null &&
            waiting.after.ended === null
          ) {
            waiting.after = { turnId: event.turnId, ended: null };
            this.persist(waiting);
          }
        }
        this.changed();
        return;
      }
      case 'test_result': {
        const tests = this.turnTests.get(agentId);
        if (tests && tests.turnId === event.turnId) {
          if (event.payload.passed) tests.passed = true;
          else tests.failed = true;
        }
        return;
      }
      case 'turn_end':
        this.turnEnded(event);
        return;
      default:
        return;
    }
  }

  agentsChanged(agentIds: readonly string[]): void {
    const present = new Set(agentIds);
    const gone = new Set<string>();
    for (const item of this.items.values()) if (!present.has(item.agentId)) gone.add(item.agentId);
    for (const agentId of this.configs.keys()) if (!present.has(agentId)) gone.add(agentId);
    for (const agentId of gone) {
      for (const item of this.itemsOf(agentId)) {
        this.tickets.delete(item.id);
        this.items.delete(item.id);
        this.startsAt.delete(item.id);
      }
      this.configs.delete(agentId);
      this.gapLeft.delete(agentId);
      this.lastTurn.delete(agentId);
      this.turnTests.delete(agentId);
      this.stopCause.delete(agentId);
      deleteQueueAgent(this.options.db, agentId);
      this.log(`queue: cancelled the queue of a removed agent`);
    }
    this.reconcile(); // an item that waited for a removed agent must notice
  }

  // the computer woke up or the clock was set: look again now (the timer may have slept through its
  // time).
  wake(): void {
    this.lastTick = this.now();
    this.reconcile();
  }

  private turnEnded(event: Extract<AgentEvent, { type: 'turn_end' }>): void {
    const agentId = event.agentId;
    const now = this.now();
    const tests = this.turnTests.get(agentId);
    const facts: TurnFacts = {
      turnId: event.turnId,
      outcome: event.payload.reason,
      tests:
        tests && tests.turnId === event.turnId
          ? tests.failed
            ? 'failed'
            : tests.passed
              ? 'passed'
              : null
          : null,
      endedAt: now,
    };
    this.lastTurn.set(agentId, facts);
    const cause = this.stopCause.get(agentId);
    this.stopCause.delete(agentId); // a stop the queue asked for is used up by the turn it ended

    // other agents' items that waited for this turn
    for (const waiting of this.items.values()) {
      if (
        isLive(waiting.status) &&
        waiting.after.turnId === event.turnId &&
        waiting.after.ended === null
      ) {
        waiting.after = { turnId: event.turnId, ended: facts };
        this.persist(waiting);
      }
    }

    // this agent's own running item (a synchronous end inside startTurn has no turn id bound yet)
    const startingId = this.starting.get(agentId);
    const running =
      this.runningOf(agentId) ?? (startingId ? this.items.get(startingId) : undefined);
    const mine =
      running &&
      running.status === 'running' &&
      (running.turnId === event.turnId || running.turnId === null)
        ? running
        : undefined;
    if (mine) {
      this.finishRun(mine, facts, cause);
    } else if (facts.outcome === 'stopped' && cause === undefined && this.hasWork(agentId)) {
      // the user stopped a turn that was not the queue's: the line does not fire right behind a
      // Stop
      this.pauseFor(agentId, 'stopped', null);
    }
    this.requestEval(QUEUE_START_DELAY_MS);
    this.changed();
  }

  private finishRun(
    item: QueueItem,
    facts: TurnFacts,
    cause: 'limit' | 'send-now' | undefined,
  ): void {
    const config = this.config(item.agentId);
    const outcome: TurnEndReason = facts.outcome;
    item.outcome = outcome;
    item.tests = facts.tests;
    item.endedAt = facts.endedAt;
    let failure = false;
    let manualStop = false;
    if (outcome === 'done') {
      item.status = 'done';
      item.reason = facts.tests === 'failed' ? 'Finished; tests failed' : 'Finished';
    } else if (outcome === 'stopped') {
      if (cause === 'limit') {
        item.status = 'failed';
        item.reason = `Stopped after ${durationText(item.limits.maxTurnMs ?? item.ranMs)} (time limit)`;
        failure = true;
      } else if (cause === 'send-now') {
        item.status = 'cancelled';
        item.reason = 'Stopped to send your message now';
      } else {
        item.status = 'cancelled';
        item.reason = 'Stopped by you';
        manualStop = true;
      }
    } else {
      item.status = 'failed';
      item.reason = outcome === 'denied' ? 'A request was refused' : 'The turn ended with an error';
      failure = true;
    }
    this.persist(item);
    if (config.gapMs > 0 && !manualStop && cause !== 'send-now')
      this.gapLeft.set(item.agentId, config.gapMs);

    if (manualStop) {
      this.pauseFor(item.agentId, 'stopped', null);
    } else if (failure && config.stopOnFailure && !this.nextCatchesFailure(item.agentId)) {
      this.pauseFor(item.agentId, 'failure', null);
    } else if (config.pauseAfterCurrent) {
      this.pauseFor(item.agentId, 'after-current', null);
    }
  }

  // The next item in the line is a fix-up ("only if it failed"): the failure is what it waits for.
  private nextCatchesFailure(agentId: string): boolean {
    const next = orderItems(this.liveOf(agentId)).find(
      (other) => other.conditions.notBefore === null || other.conditions.notBefore <= this.now(),
    );
    return next !== undefined && catchesFailure(next);
  }

  private reconcile(): void {
    if (this.disposed) return;
    if (this.reconciling) {
      this.again = true;
      return;
    }
    this.reconciling = true;
    try {
      this.advanceClock();
      let guard = 0;
      do {
        this.again = false;
        for (const agentId of this.agentsWithLiveItems()) this.reconcileAgent(agentId);
        this.prune();
      } while (this.again && ++guard < 20);
    } finally {
      this.reconciling = false;
    }
    this.rearm();
    this.changed();
  }

  private reconcileAgent(agentId: string): void {
    const config = this.config(agentId);
    const live = this.liveOf(agentId);
    if (!config.paused && live.some((item) => this.tickets.has(item.id))) {
      this.options.agents.takeBackIfFree?.(agentId);
    }
    const running = this.runningOf(agentId);
    const plan: QueuePlan = planQueue(
      live,
      config,
      this.worldFor(agentId),
      (id) => this.tickets.has(id),
      running !== undefined,
    );
    for (const over of plan.over) {
      const item = this.items.get(over.id);
      if (!item) continue;
      item.status = over.status;
      item.reason = over.reason;
      item.endedAt = this.now();
      this.tickets.delete(item.id);
      this.startsAt.delete(item.id);
      this.persist(item);
    }
    for (const entry of plan.items) {
      const item = this.items.get(entry.id);
      if (!item) continue;
      this.startsAt.set(entry.id, entry.startsAt);
      if (item.status !== entry.status || item.reason !== entry.reason) {
        item.status = entry.status;
        item.reason = entry.reason;
        this.persist(item);
      }
    }
    if (plan.pause) {
      if (!config.paused) {
        this.pauseFor(agentId, plan.pause.reason, plan.pause.note);
        this.again = true;
      }
      return;
    }
    if (plan.start) {
      const item = this.items.get(plan.start);
      if (item) this.startItem(item);
    }
  }

  private startItem(item: QueueItem): void {
    const ticket = this.tickets.get(item.id);
    if (!ticket || !isLive(item.status)) return;
    const can = this.options.agents.canStartNow(item.agentId);
    if (!can.ok) {
      if (!can.transient) this.failStart(item, can.error, false);
      else {
        item.status = 'waiting';
        item.reason = can.held ? SESSION_WAITING_FOR_CLAUDE : can.error;
      }
      return;
    }
    const now = this.now();
    // marked running and the ticket taken out BEFORE the call
    this.tickets.delete(item.id);
    item.status = 'running';
    item.reason = 'Running';
    item.startedAt = now;
    item.endedAt = null;
    item.ranMs = 0;
    item.turnId = null;
    item.immediate = false;
    this.lastTick = now;
    this.persist(item);
    this.starting.set(item.agentId, item.id);
    let result: SendMessageResult;
    try {
      result = this.options.agents.startTurn(item.agentId, item.text, ticket);
    } finally {
      this.starting.delete(item.agentId);
    }
    if (result.ok) {
      if (item.status === 'running' && item.turnId === null) item.turnId = result.turnId;
      this.persist(item);
    } else {
      this.failStart(item, result.error, true);
    }
  }

  private failStart(item: QueueItem, error: string, burned: boolean): void {
    item.status = 'failed';
    item.reason = `Could not start: ${error}`;
    item.endedAt = this.now();
    this.tickets.delete(item.id);
    this.persist(item);
    this.pauseFor(item.agentId, 'failure', error);
    this.log(
      `queue: a start was refused (${burned ? 'ticket spent' : 'ticket dropped'}): ${error}`,
    );
    this.again = true;
  }

  private advanceClock(): void {
    const now = this.now();
    const delta = Math.min(Math.max(0, now - this.lastTick), MAX_STEP_MS); // backwards = 0, a sleep = at most two ticks
    this.lastTick = now;
    if (delta > 0) {
      for (const [agentId, left] of this.gapLeft) {
        const rest = left - delta;
        if (rest > 0) this.gapLeft.set(agentId, rest);
        else this.gapLeft.delete(agentId);
      }
    }
    for (const item of this.items.values()) {
      if (item.status !== 'running') continue;
      item.ranMs += delta;
      const limit = item.limits.maxTurnMs;
      if (limit !== null && item.ranMs >= limit && !this.stopCause.has(item.agentId)) {
        this.stopCause.set(item.agentId, 'limit');
        item.reason = 'Stopping: the time limit is reached';
        this.options.agents.stop(item.agentId);
        this.log('queue: stopped a turn at its time limit');
      }
    }
  }

  private tick = (): void => {
    this.timer = null;
    if (this.disposed) return;
    this.evalAt = null;
    this.reconcile();
  };

  /** ask for a look soon (after a turn ended: the adapter finishes first and a handoff may go first) */
  private requestEval(delay: number): void {
    const at = this.now() + delay;
    if (this.evalAt === null || at < this.evalAt) this.evalAt = at;
    this.rearm();
  }

  private rearm(): void {
    if (this.disposed) return;
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
    const now = this.now();
    const live = [...this.items.values()].filter((item) => isLive(item.status));
    const running = [...this.items.values()].filter((item) => item.status === 'running');
    if (
      live.length === 0 &&
      running.length === 0 &&
      this.evalAt === null &&
      this.gapLeft.size === 0
    )
      return;
    let delay = QUEUE_TICK_MS;
    const soon = (ms: number): void => {
      delay = Math.min(delay, Math.max(MIN_DELAY_MS, ms));
    };
    if (this.evalAt !== null) soon(this.evalAt - now);
    const due = nextDueAt(live, { now, gapLeftMs: 0 });
    if (due !== null) soon(due - now);
    for (const left of this.gapLeft.values()) soon(left);
    // a message waiting for another writer to let go: look at the registry often, and only while
    // one waits
    for (const agentId of this.heldAgents) {
      if (!this.config(agentId).paused && this.liveOf(agentId).length > 0) soon(HELD_WAIT_POLL_MS);
    }
    for (const item of running) {
      if (item.limits.maxTurnMs !== null) soon(item.limits.maxTurnMs - item.ranMs);
    }
    this.timer = this.options.scheduler.setTimeout(this.tick, delay);
  }

  private acceptTicket(ticket: unknown): { ok: false; error: string } | null {
    if (this.disposed) return refuse('The queue is not running.');
    if (!ticketUnspent(ticket) || this.accepted.has(ticket as object)) return refuse(NEEDS_OWNER);
    this.accepted.add(ticket as object);
    return null;
  }

  private create(
    agentId: string,
    rawText: string,
    rawOptions: unknown,
    flags: { immediate?: boolean; skipParse?: boolean } = {},
  ): { ok: true; item: QueueItem } | { ok: false; error: string } {
    const agent = this.options.agents.get(agentId);
    if (!agent) return refuse('Unknown agent.');
    if (agent.config.adapter === 'external')
      return refuse('A terminal session cannot be sent to from Crew.');
    const text = parseQueueText(rawText);
    if (!text.ok) return refuse(text.error);
    const now = this.now();
    let options: QueueItemOptions;
    if (flags.skipParse) options = rawOptions as QueueItemOptions;
    else {
      const parsed = parseOptions(rawOptions, now);
      if (!parsed.ok) return refuse(parsed.error);
      options = parsed.value;
    }
    const problem = this.checkAfter(agentId, options);
    if (problem) return refuse(problem);
    if (this.liveOf(agentId).length >= MAX_QUEUED_PER_AGENT) {
      return refuse(
        `${agent.config.name}'s queue is full (${MAX_QUEUED_PER_AGENT} messages). Delete or run one first.`,
      );
    }
    if (this.liveTotal() >= MAX_QUEUED_TOTAL) {
      return refuse(
        `Too many messages are waiting (${MAX_QUEUED_TOTAL}). Delete or run some first.`,
      );
    }
    const item = makeItem({
      id: this.options.newId?.() ?? randomUUID(),
      agentId,
      text: text.value,
      now,
      order: nextOrder(this.itemsOf(agentId)),
      options,
      afterTurnId: this.bindAfter(options).turnId,
      immediate: flags.immediate ?? false,
    });
    this.items.set(item.id, item);
    this.persist(item);
    return { ok: true, item };
  }

  // The "after another agent" condition must name another agent of the same room that Crew can talk
  // to
  private checkAfter(agentId: string, options: QueueItemOptions): string | null {
    const after = options.conditions.after;
    if (!after) return null;
    if (after.agentId === agentId) return 'An agent cannot wait for itself.';
    const other = this.options.agents.get(after.agentId);
    const self = this.options.agents.get(agentId);
    if (!other || other.config.adapter === 'external') return 'That agent cannot be waited for.';
    if (self && (self.config.roomId ?? null) !== (other.config.roomId ?? null)) {
      return 'It can only wait for an agent of the same room.';
    }
    return null;
  }

  // If the other agent is working now, the item waits for THAT turn; if it is idle, for its next
  // one.
  private bindAfter(options: QueueItemOptions): QueueItem['after'] {
    const after = options.conditions.after;
    const other = after ? this.options.agents.get(after.agentId) : undefined;
    return { turnId: other?.busy ? other.currentTurnId : null, ended: null };
  }

  private worldFor(agentId: string): World {
    const now = this.now();
    const facts = (id: string): AgentFacts | null => {
      const state = this.options.agents.get(id);
      if (!state) return null;
      return {
        exists: true,
        external: state.config.adapter === 'external',
        name: state.config.name,
        busy: state.busy,
        currentTurnId: state.currentTurnId,
        last: this.lastTurn.get(id) ?? null,
        // the tool's own word on its usage limit: while it holds, the front item waits (its ticket
        // kept)
        limited: limitStillOn(state.limit, now),
      };
    };
    const can = this.options.agents.canStartNow(agentId);
    const agent = facts(agentId);
    const held = !can.ok && can.held === true;
    if (held) this.heldAgents.add(agentId);
    else this.heldAgents.delete(agentId);
    return {
      now,
      agent: agent ?? {
        exists: false,
        external: false,
        name: 'the agent',
        busy: false,
        currentTurnId: null,
        last: null,
      },
      other: facts,
      quiet: this.options.quiet?.() ?? { enabled: false, start: 22, end: 7 },
      present: this.options.present?.() ?? true,
      gapLeftMs: this.gapLeft.get(agentId) ?? 0,
      startedToday: this.startedToday(now),
      dailyCap: DAILY_QUEUE_TURN_CAP,
      blocked:
        !can.ok && !(agent?.busy ?? false) && agent?.exists
          ? held
            ? SESSION_WAITING_FOR_CLAUDE
            : can.error
          : null,
    };
  }

  private config(agentId: string): QueueConfig {
    return this.configs.get(agentId) ?? { ...DEFAULT_QUEUE_CONFIG };
  }

  private setConfig(agentId: string, config: QueueConfig): void {
    this.configs.set(agentId, config);
    saveQueueConfig(this.options.db, agentId, config);
  }

  private pauseFor(agentId: string, reason: PauseReason, note: string | null): void {
    const config = this.config(agentId);
    if (config.paused && config.pauseReason === reason && config.pauseNote === note) return;
    this.setConfig(agentId, {
      ...config,
      paused: true,
      pauseReason: reason,
      pauseNote: note,
      pauseAfterCurrent: false,
    });
    this.log(`queue: paused (${reason})`);
  }

  private itemsOf(agentId: string): QueueItem[] {
    return [...this.items.values()].filter((item) => item.agentId === agentId);
  }

  private liveOf(agentId: string): QueueItem[] {
    return this.itemsOf(agentId).filter((item) => isLive(item.status));
  }

  private runningOf(agentId: string): QueueItem | undefined {
    return this.itemsOf(agentId).find((item) => item.status === 'running');
  }

  private hasWork(agentId: string): boolean {
    return this.itemsOf(agentId).some((item) => isLive(item.status) || item.status === 'running');
  }

  private liveTotal(): number {
    return [...this.items.values()].filter((item) => isLive(item.status)).length;
  }

  private agentsWithLiveItems(): string[] {
    return [
      ...new Set([...this.items.values()].filter((i) => isLive(i.status)).map((i) => i.agentId)),
    ];
  }

  private startedToday(now: number): number {
    const since = startOfDay(now);
    return [...this.items.values()].filter(
      (item) => item.startedAt !== null && item.startedAt >= since,
    ).length;
  }

  private drop(item: QueueItem): void {
    this.tickets.delete(item.id); // burned unused
    this.startsAt.delete(item.id);
    if (item.startedAt === null) {
      this.items.delete(item.id);
      deleteQueueItem(this.options.db, item.id);
    } else {
      this.hidden.add(item.id);
    }
  }

  private prune(): void {
    const now = this.now();
    for (const agentId of new Set([...this.items.values()].map((i) => i.agentId))) {
      const finished = this.itemsOf(agentId)
        .filter((item) => isFinished(item.status))
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
      finished.forEach((item, index) => {
        const age = now - (item.endedAt ?? now);
        const hide = age > FINISHED_KEEP_MS || index >= FINISHED_KEEP_COUNT;
        if (!hide) return;
        if (item.startedAt === null) {
          this.items.delete(item.id);
          deleteQueueItem(this.options.db, item.id);
        } else if (item.startedAt < startOfDay(now) - DAY_MS) {
          this.items.delete(item.id);
          this.hidden.delete(item.id);
        }
      });
    }
  }

  private visibleItems(agentId: string, now: number): QueueItem[] {
    const live = orderItems(
      this.itemsOf(agentId).filter((i) => isLive(i.status) || i.status === 'running'),
    );
    const finished = this.itemsOf(agentId)
      .filter(
        (i) =>
          isFinished(i.status) &&
          !this.hidden.has(i.id) &&
          now - (i.endedAt ?? now) <= FINISHED_KEEP_MS,
      )
      .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
      .slice(0, FINISHED_KEEP_COUNT)
      .reverse();
    // the running one first, then the line, then what just finished
    const running = live.filter((i) => i.status === 'running');
    return [...finished, ...running, ...live.filter((i) => i.status !== 'running')];
  }

  private view(item: QueueItem): QueueItemView {
    const afterId = item.conditions.after?.agentId;
    const afterName = afterId ? (this.options.agents.get(afterId)?.config.name ?? null) : null;
    return {
      ...item,
      armed: this.tickets.has(item.id),
      startsAt: this.startsAt.get(item.id) ?? null,
      expiresAt: isLive(item.status) ? deadlineOf(item) : null,
      afterName,
    };
  }

  private persist(item: QueueItem): void {
    saveQueueItem(this.options.db, item);
  }

  private afterChange(): void {
    this.reconcile();
  }

  private changed(): void {
    if (this.notifyQueued || this.disposed) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      if (!this.disposed) this.options.onChanged(this.snapshot());
    });
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private log(line: string): void {
    this.options.log?.(line);
  }
}

export function ownerPresent(idleSeconds: number, locked: boolean): boolean {
  return !locked && idleSeconds * 1000 < PRESENT_IDLE_MS;
}
