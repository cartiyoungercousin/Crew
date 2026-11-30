// The Electron side of the message queue: the IPC handlers (shared/queue/ipc.ts)

import { ipcMain } from 'electron';
import { QUEUE_IPC, type QueueResult } from '@shared/queue/ipc';
import type { QueueSnapshot } from '@shared/queue/types';
import { EMPTY_SNAPSHOT } from '@shared/queue/types';
import { isQueueId, parseQueueText } from '@shared/queue/validate';
import type { UserActionTicket } from '../agents/tickets';
import type { QueueService } from './QueueService';

export interface QueueIpcDeps {
  getService(): QueueService | null;
  /** One fresh single-use ticket for the click being answered */
  mint(): UserActionTicket;
}

const UNAVAILABLE: QueueResult = { ok: false, error: 'The queue is unavailable (database error).' };
const BAD: QueueResult = { ok: false, error: 'Bad request.' };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function registerQueueIpc(deps: QueueIpcDeps): void {
  const { mint } = deps;

  ipcMain.handle(
    QUEUE_IPC.list,
    (): QueueSnapshot => deps.getService()?.snapshot() ?? EMPTY_SNAPSHOT,
  );

  // The user pressed Queue: this click earns the one ticket the item will spend
  ipcMain.handle(QUEUE_IPC.enqueue, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.agentId)) return BAD;
    const text = parseQueueText(raw.text);
    if (!text.ok) return { ok: false, error: text.error };
    return queue.enqueue({ agentId: raw.agentId, text: text.value, options: raw.options }, mint());
  });

  ipcMain.handle(QUEUE_IPC.duplicate, (_event, itemId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isQueueId(itemId)) return BAD;
    return queue.duplicate(itemId, mint());
  });

  ipcMain.handle(QUEUE_IPC.runNow, (_event, itemId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isQueueId(itemId)) return BAD;
    return queue.runNow(itemId, mint());
  });

  ipcMain.handle(QUEUE_IPC.sendNow, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.agentId)) return BAD;
    const text = parseQueueText(raw.text);
    if (!text.ok) return { ok: false, error: text.error };
    return queue.sendNow({ agentId: raw.agentId, text: text.value }, mint());
  });

  ipcMain.handle(QUEUE_IPC.resume, (_event, agentId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isQueueId(agentId)) return BAD;
    const tickets = Array.from({ length: queue.needsResume(agentId) }, () => mint());
    return queue.resume(agentId, tickets);
  });

  ipcMain.handle(QUEUE_IPC.update, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.itemId)) return BAD;
    return queue.update(raw.itemId, { text: raw.text, options: raw.options });
  });

  ipcMain.handle(QUEUE_IPC.remove, (_event, itemId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    return isQueueId(itemId) ? queue.remove(itemId) : BAD;
  });

  ipcMain.handle(QUEUE_IPC.reorder, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.itemId) || typeof raw.toIndex !== 'number') return BAD;
    return queue.reorder(raw.itemId, raw.toIndex);
  });

  ipcMain.handle(QUEUE_IPC.pin, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.itemId) || typeof raw.pinned !== 'boolean') return BAD;
    return queue.pin(raw.itemId, raw.pinned);
  });

  ipcMain.handle(QUEUE_IPC.move, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.itemId) || !isQueueId(raw.toAgentId)) return BAD;
    return queue.move(raw.itemId, raw.toAgentId);
  });

  ipcMain.handle(QUEUE_IPC.pause, (_event, agentId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    return isQueueId(agentId) ? queue.pause(agentId) : BAD;
  });

  ipcMain.handle(QUEUE_IPC.pauseAfter, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.agentId) || typeof raw.on !== 'boolean') return BAD;
    return queue.pauseAfterCurrent(raw.agentId, raw.on);
  });

  ipcMain.handle(QUEUE_IPC.setConfig, (_event, raw: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    if (!isRecord(raw) || !isQueueId(raw.agentId)) return BAD;
    return queue.setQueueConfig(raw.agentId, raw.patch);
  });

  ipcMain.handle(QUEUE_IPC.clearFinished, (_event, agentId: unknown): QueueResult => {
    const queue = deps.getService();
    if (!queue) return UNAVAILABLE;
    return isQueueId(agentId) ? queue.clearFinished(agentId) : BAD;
  });
}
