// The one place events get their sequence number and timestamp, then fan out to subscribers

import type { AgentEvent, RawAgentEvent } from '@shared/events';
import { logError } from '../log';

export type EventListener = (event: AgentEvent) => void;

export class EventBus {
  private seq = 0;
  private readonly listeners = new Set<EventListener>();

  constructor(private readonly now: () => number = Date.now) {}

  publish(raw: RawAgentEvent): AgentEvent {
    this.seq += 1;
    const event = { ...raw, seq: this.seq, ts: this.now() } as AgentEvent;
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        // One broken subscriber must not stop the others (or the agent).
        logError('event listener failed:', error);
      }
    }
    return event;
  }

  /** Returns an unsubscribe function */
  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get lastSeq(): number {
    return this.seq;
  }
}
