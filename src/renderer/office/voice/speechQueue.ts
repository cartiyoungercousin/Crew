// The queue of narration lines waiting to be spoken

import type { NarrationMessage } from '@shared/narration';

export const STALE_MS = 10_000;
export const MAX_QUEUED = 8;

interface Entry {
  message: NarrationMessage;
  queuedAt: number;
}

export class SpeechQueue {
  private items: Entry[] = [];

  constructor(
    private readonly now: () => number,
    private readonly staleMs: number = STALE_MS,
    private readonly maxQueued: number = MAX_QUEUED,
  ) {}

  get length(): number {
    return this.items.length;
  }

  push(message: NarrationMessage): void {
    const entry: Entry = { message, queuedAt: this.now() };
    if (message.urgent) {
      // ahead of waiting non-urgent lines, behind urgent ones already waiting (keep their order).
      let index = this.items.findIndex((e) => !e.message.urgent);
      if (index < 0) index = this.items.length;
      this.items.splice(index, 0, entry);
    } else {
      this.items.push(entry);
    }
    while (this.items.length > this.maxQueued) {
      const drop = this.items.findIndex((e) => !e.message.urgent);
      this.items.splice(drop >= 0 ? drop : 0, 1);
    }
  }

  next(): NarrationMessage | null {
    const now = this.now();
    while (this.items.length > 0) {
      const entry = this.items.shift()!;
      if (!entry.message.urgent && now - entry.queuedAt > this.staleMs) continue;
      return entry.message;
    }
    return null;
  }

  clear(): void {
    this.items = [];
  }

  // Drop waiting lines of one agent (it was muted or removed).
  clearAgent(agentId: string): void {
    this.items = this.items.filter((e) => e.message.agentId !== agentId);
  }
}
