// The ring queue: ONE call rings at a time, the rest wait behind it ordered by severity and then
// age

import {
  MAX_QUEUE,
  RING_GAP_MS,
  SEVERITY_RANK,
  SNOOZE_MS,
  callKey,
  compareCalls,
  type Call,
  type CallCategory,
  type CallSeverity,
  type CallsState,
} from '@shared/calls';
import type { Scheduler } from '../agents/Scheduler';

/** What the queue needs to know to make a call: everything but the id */
export type CallCandidate = Omit<Call, 'id'>;

export type AddResult = 'ringing' | 'queued' | 'duplicate' | 'snoozed' | 'suppressed';

export type CallQueueEvent =
  | { kind: 'ring'; call: Call }
  | { kind: 'answer'; call: Call }
  | { kind: 'snooze'; call: Call }
  | { kind: 'dismiss'; call: Call }
  // The fact that made the call went away (the approval was answered, the agent left): it just
  // ends.
  | { kind: 'resolved'; call: Call };

export interface CallQueueOptions {
  scheduler: Scheduler;
  now: () => number;
  allows: (severity: CallSeverity) => boolean;
  onChanged: (state: CallsState) => void;
  onEvent: (event: CallQueueEvent) => void;
}

export class CallQueue {
  private ringing: Call | null = null;
  private queue: Call[] = [];
  private readonly snoozed = new Map<string, number>();
  private lastRingEnd = Number.NEGATIVE_INFINITY;
  private timer: unknown = null;
  private seq = 0;
  private disposed = false;

  constructor(private readonly options: CallQueueOptions) {}

  state(): CallsState {
    return { ringing: this.ringing, queue: [...this.queue] };
  }

  add(candidate: CallCandidate): AddResult {
    if (this.disposed) return 'suppressed';
    const now = this.options.now();
    const key = callKey(candidate.agentId, candidate.category);
    const until = this.snoozed.get(key);
    if (until !== undefined) {
      if (until > now) return 'snoozed';
      this.snoozed.delete(key);
    }
    if (!this.options.allows(candidate.severity)) return 'suppressed';

    // The same agent and category while one is ringing or queued: one call, with the newest wording
    const existing = this.find(candidate.agentId, candidate.category);
    if (existing) {
      if (SEVERITY_RANK[candidate.severity] < SEVERITY_RANK[existing.severity]) {
        existing.severity = candidate.severity;
        this.queue.sort(compareCalls);
      }
      existing.text = candidate.text;
      if (candidate.quote !== undefined) existing.quote = candidate.quote;
      if (candidate.ref !== undefined) existing.ref = candidate.ref;
      this.pump();
      this.publish();
      return 'duplicate';
    }

    const call: Call = { id: `call-${++this.seq}`, ...candidate };
    this.queue.push(call);
    this.queue.sort(compareCalls);
    while (this.queue.length > MAX_QUEUE) this.queue.pop();
    this.pump();
    this.publish();
    if (this.ringing?.id === call.id) return 'ringing';
    return this.queue.includes(call) ? 'queued' : 'suppressed';
  }

  /** The user picked up. Returns the call, or null when it is gone. */
  answer(callId: string): Call | null {
    return this.end(callId, 'answer');
  }

  snooze(callId: string): Call | null {
    return this.end(callId, 'snooze', (c) =>
      this.snoozed.set(callKey(c.agentId, c.category), this.options.now() + SNOOZE_MS),
    );
  }

  dismiss(callId: string): Call | null {
    return this.end(callId, 'dismiss');
  }

  resolveWhere(match: (call: Call) => boolean): void {
    for (const call of this.all().filter(match)) this.end(call.id, 'resolved');
  }

  forgetAgent(agentId: string, keep: readonly CallCategory[] = []): void {
    this.resolveWhere((c) => c.agentId === agentId && !keep.includes(c.category));
    for (const key of [...this.snoozed.keys()]) {
      if (key.startsWith(`${agentId}|`)) this.snoozed.delete(key);
    }
  }

  // Is this agent and category quiet right now?
  isSnoozed(agentId: string, category: CallCategory): boolean {
    const until = this.snoozed.get(callKey(agentId, category));
    return until !== undefined && until > this.options.now();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private all(): Call[] {
    return this.ringing ? [this.ringing, ...this.queue] : [...this.queue];
  }

  private find(agentId: string, category: CallCategory): Call | undefined {
    return this.all().find((c) => c.agentId === agentId && c.category === category);
  }

  /** Ring the next call if the rules allow it, or arrange to try again when the gap is over */
  private pump(): void {
    if (this.disposed) return;
    // do not disturb may have started since a call was queued
    this.queue = this.queue.filter((c) => this.options.allows(c.severity));
    const next = this.queue[0];
    if (!next) {
      this.clearTimer();
      return;
    }
    const critical = next.severity === 'critical';
    if (this.ringing) {
      // a critical call takes the ring from a lesser one, which goes back to waiting (nothing
      // ended, no gap)
      if (critical && this.ringing.severity !== 'critical') {
        this.queue.push(this.ringing);
        this.queue.sort(compareCalls);
        this.ringing = null;
        this.start(this.queue.shift()!);
      }
      return;
    }
    const wait = this.lastRingEnd + RING_GAP_MS - this.options.now();
    if (critical || wait <= 0) {
      this.clearTimer();
      this.start(this.queue.shift()!);
      return;
    }
    if (this.timer === null) {
      this.timer = this.options.scheduler.setTimeout(() => {
        this.timer = null;
        this.pump();
        this.publish();
      }, wait);
    }
  }

  private start(call: Call): void {
    this.ringing = call;
    this.options.onEvent({ kind: 'ring', call });
  }

  private end(
    callId: string,
    kind: 'answer' | 'snooze' | 'dismiss' | 'resolved',
    before?: (call: Call) => void,
  ): Call | null {
    let call: Call | null = null;
    let wasRinging = false;
    if (this.ringing?.id === callId) {
      call = this.ringing;
      wasRinging = true;
      this.ringing = null;
    } else {
      const index = this.queue.findIndex((c) => c.id === callId);
      if (index >= 0) call = this.queue.splice(index, 1)[0]!;
    }
    if (!call) return null;
    const ended = call;
    before?.(ended);
    if (kind === 'snooze') {
      // a snooze also quiets this agent's waiting calls of the same category
      this.queue = this.queue.filter(
        (c) => !(c.agentId === ended.agentId && c.category === ended.category),
      );
    }
    if (wasRinging) this.lastRingEnd = this.options.now();
    this.options.onEvent({ kind, call: ended });
    this.pump();
    this.publish();
    return ended;
  }

  private clearTimer(): void {
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
  }

  private publish(): void {
    this.options.onChanged(this.state());
  }
}
