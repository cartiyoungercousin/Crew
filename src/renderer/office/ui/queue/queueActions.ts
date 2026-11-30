// The queue UI's one door to window.crew.queue.

import { LIMIT_CONTINUE_TEXT } from '@shared/queue/model';
import type { QueueItemOptions } from '@shared/queue/types';
import type { QueueResult } from '@shared/queue/ipc';
import { optimisticPin, optimisticRemove, optimisticReorder } from '../../../shared/queueStore';
import { errorMessage } from '../format';

async function run(call: () => Promise<QueueResult>): Promise<string | null> {
  try {
    const result = await call();
    return result.ok ? null : result.error;
  } catch (error) {
    return errorMessage(error);
  }
}

const queue = () => window.crew.queue;

export const enqueueMessage = (agentId: string, text: string, options?: QueueItemOptions) =>
  run(() => queue().enqueue(options ? { agentId, text, options } : { agentId, text }));

export const continueWhenLimitResets = (agentId: string, options: QueueItemOptions) =>
  enqueueMessage(agentId, LIMIT_CONTINUE_TEXT, options);

export const stopAndSend = (agentId: string, text: string) =>
  run(() => queue().sendNow({ agentId, text }));

export const updateQueued = (
  itemId: string,
  patch: { text?: string; options?: QueueItemOptions },
) => run(() => queue().update({ itemId, ...patch }));

export const removeQueued = (agentId: string, itemId: string) => {
  optimisticRemove(agentId, itemId);
  return run(() => queue().remove(itemId));
};

export const reorderQueued = (agentId: string, itemId: string, toIndex: number) => {
  optimisticReorder(agentId, itemId, toIndex);
  return run(() => queue().reorder({ itemId, toIndex }));
};

export const pinQueued = (agentId: string, itemId: string, pinned: boolean) => {
  optimisticPin(agentId, itemId, pinned);
  return run(() => queue().pin({ itemId, pinned }));
};

export const duplicateQueued = (itemId: string) => run(() => queue().duplicate(itemId));
export const moveQueued = (itemId: string, toAgentId: string) =>
  run(() => queue().move({ itemId, toAgentId }));
export const runQueuedNow = (itemId: string) => run(() => queue().runNow(itemId));
export const pauseQueue = (agentId: string) => run(() => queue().pause(agentId));
export const resumeQueue = (agentId: string) => run(() => queue().resume(agentId));
export const pauseAfterCurrent = (agentId: string, on: boolean) =>
  run(() => queue().pauseAfterCurrent({ agentId, on }));
export const setQueueConfig = (
  agentId: string,
  patch: Parameters<typeof window.crew.queue.setConfig>[0]['patch'],
) => run(() => queue().setConfig({ agentId, patch }));
export const clearFinished = (agentId: string) => run(() => queue().clearFinished(agentId));
