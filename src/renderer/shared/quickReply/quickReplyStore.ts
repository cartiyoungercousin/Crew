// The replies to messages sent from the quick-chat bar, as the overlay window holds them

import { useEffect, useSyncExternalStore } from 'react';
import type { QuickReply } from '@shared/quickChat';

export const MAX_TOASTS = 3;

export class QuickReplyStore {
  private replies: readonly QuickReply[] = [];
  private readonly listeners = new Set<() => void>();
  private stop: (() => void) | null = null;

  start(): void {
    if (this.stop) return;
    this.stop = window.crew.quickStart.chat.onReply((reply) => this.add(reply));
  }

  add(reply: QuickReply): void {
    const others = this.replies.filter((r) => r.agentId !== reply.agentId);
    this.replies = [...others, reply].slice(-MAX_TOASTS);
    this.emit();
  }

  /** One reply is done with (dismissed, timed out, or its chat was opened) */
  dismiss(agentId: string, ts?: number): void {
    const next = this.replies.filter(
      (r) => !(r.agentId === agentId && (ts === undefined || r.ts === ts)),
    );
    if (next.length === this.replies.length) return;
    this.replies = next;
    this.emit();
  }

  getSnapshot = (): readonly QuickReply[] => this.replies;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const l of this.listeners) l();
  }
}

export const quickReplyStore = new QuickReplyStore();

export function useQuickReplies(): readonly QuickReply[] {
  useEffect(() => quickReplyStore.start(), []);
  return useSyncExternalStore(quickReplyStore.subscribe, quickReplyStore.getSnapshot);
}
