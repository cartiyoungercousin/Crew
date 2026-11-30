import { useEffect, useSyncExternalStore } from 'react';
import {
  isLive,
  type AgentQueueView,
  type QueueItemView,
  type QueueSnapshot,
} from '@shared/queue/types';
import { moveItem, orderItems } from '@shared/queue/model';
import { ListStore } from './listStore';
import { EMPTY_SNAPSHOT } from '@shared/queue/types';

export const queueStore = new ListStore<QueueSnapshot>(
  () => ({
    list: () => window.crew.queue.list(),
    onChanged: (listener) => window.crew.queue.onChanged(listener),
  }),
  EMPTY_SNAPSHOT,
  'queue.list',
);

export function useQueue(): QueueSnapshot {
  useEffect(() => {
    queueStore.start();
  }, []);
  return useSyncExternalStore(queueStore.subscribe, queueStore.getSnapshot);
}

export function useAgentQueue(agentId: string): AgentQueueView | null {
  const snapshot = useQueue();
  return snapshot.agents.find((a) => a.agentId === agentId) ?? null;
}

// How many messages wait for this agent (not the running or finished ones).
export function waitingCount(view: AgentQueueView | null): number {
  return view ? view.items.filter((i) => isLive(i.status)).length : 0;
}

export function waitingItems(view: AgentQueueView | null): QueueItemView[] {
  return view ? orderItems(view.items.filter((i) => isLive(i.status))) : [];
}

function withAgent(
  snapshot: QueueSnapshot,
  agentId: string,
  change: (items: QueueItemView[]) => QueueItemView[],
): QueueSnapshot {
  return {
    ...snapshot,
    agents: snapshot.agents.map((a) => {
      if (a.agentId !== agentId) return a;
      const items = change(a.items);
      return {
        ...a,
        items,
        live: items.filter((i) => isLive(i.status) || i.status === 'running').length,
      };
    }),
  };
}

export function optimisticRemove(agentId: string, itemId: string): void {
  queueStore.set(
    withAgent(queueStore.get(), agentId, (items) => items.filter((i) => i.id !== itemId)),
  );
}

export function optimisticReorder(agentId: string, itemId: string, toIndex: number): void {
  queueStore.set(
    withAgent(queueStore.get(), agentId, (items) => {
      const waiting = items.filter((i) => isLive(i.status));
      const changes = moveItem(waiting, itemId, toIndex);
      if (!changes) return items;
      return items.map((i) => (changes.has(i.id) ? { ...i, order: changes.get(i.id)! } : i));
    }),
  );
}

export function optimisticPin(agentId: string, itemId: string, pinned: boolean): void {
  queueStore.set(
    withAgent(queueStore.get(), agentId, (items) => {
      const lowest = items.reduce((min, i) => Math.min(min, i.order), 0);
      return items.map((i) =>
        i.id === itemId ? { ...i, pinned, order: pinned ? lowest - 1 : i.order } : i,
      );
    }),
  );
}

// The limit continues that started a turn (ids, times, outcome): the away recap's one read of the
// queue
export function limitResumesNow(): QueueSnapshot['limitResumes'] {
  return queueStore.get().limitResumes ?? [];
}
