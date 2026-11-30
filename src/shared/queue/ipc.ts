import type { QueueConfig, QueueItemOptions, QueueSnapshot } from './types';

export const QUEUE_IPC = {
  list: 'queue:list',
  changed: 'queue:changed',
  enqueue: 'queue:enqueue',
  update: 'queue:update',
  remove: 'queue:remove',
  reorder: 'queue:reorder',
  pin: 'queue:pin',
  duplicate: 'queue:duplicate',
  move: 'queue:move',
  runNow: 'queue:run-now',
  sendNow: 'queue:send-now',
  pause: 'queue:pause',
  resume: 'queue:resume',
  pauseAfter: 'queue:pause-after',
  setConfig: 'queue:set-config',
  clearFinished: 'queue:clear-finished',
} as const;

export type QueueResult = { ok: true; itemId?: string } | { ok: false; error: string };

export interface QueueEnqueueInput {
  agentId: string;
  text: string;
  options?: QueueItemOptions;
}

export interface QueueUpdateInput {
  itemId: string;
  text?: string;
  options?: QueueItemOptions;
}

export interface QueueApi {
  list(): Promise<QueueSnapshot>;
  onChanged(listener: (snapshot: QueueSnapshot) => void): () => void;
  enqueue(input: QueueEnqueueInput): Promise<QueueResult>;
  update(input: QueueUpdateInput): Promise<QueueResult>;
  remove(itemId: string): Promise<QueueResult>;
  reorder(input: { itemId: string; toIndex: number }): Promise<QueueResult>;
  pin(input: { itemId: string; pinned: boolean }): Promise<QueueResult>;
  duplicate(itemId: string): Promise<QueueResult>;
  /** Move a message to another agent of the same room */
  move(input: { itemId: string; toAgentId: string }): Promise<QueueResult>;
  runNow(itemId: string): Promise<QueueResult>;
  sendNow(input: { agentId: string; text: string }): Promise<QueueResult>;
  pause(agentId: string): Promise<QueueResult>;
  resume(agentId: string): Promise<QueueResult>;
  /** Pause when the message that runs now has finished */
  pauseAfterCurrent(input: { agentId: string; on: boolean }): Promise<QueueResult>;
  setConfig(input: {
    agentId: string;
    patch: Partial<Pick<QueueConfig, 'stopOnFailure' | 'onFail' | 'gapMs'>>;
  }): Promise<QueueResult>;
  clearFinished(agentId: string): Promise<QueueResult>;
}
