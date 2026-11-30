// The Electron side of deliverable requests: the IPC handlers (shared/deliverableRequests/ipc.ts)

import { BrowserWindow, ipcMain } from 'electron';
import {
  DELIVERABLE_REQUESTS_IPC,
  isRequestId,
  parseMarkSent,
  parseCreate,
  parseMarkDelivered,
  parseReassign,
  parseUpdate,
} from '@shared/deliverableRequests/ipc';
import {
  EMPTY_REQUESTS,
  type RequestList,
  type RequestResult,
} from '@shared/deliverableRequests/types';
import type { DeliverableRequestService } from './DeliverableRequestService';

export interface DeliverableRequestsIpcDeps {
  getService(): DeliverableRequestService | null;
}

const UNAVAILABLE: RequestResult = { ok: false, error: 'Requests are unavailable.' };
const BAD: RequestResult = { ok: false, error: 'Bad request.' };

export function registerDeliverableRequestsIpc(deps: DeliverableRequestsIpcDeps): void {
  const channel = DELIVERABLE_REQUESTS_IPC;

  ipcMain.handle(channel.list, (): RequestList => deps.getService()?.list() ?? EMPTY_REQUESTS);

  ipcMain.handle(channel.create, (_event, raw: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    const input = parseCreate(raw);
    return input.ok ? service.create(input.value) : { ok: false, error: input.error };
  });

  ipcMain.handle(channel.markSent, (_event, raw: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    const input = parseMarkSent(raw);
    return input.ok ? service.markSent(input.value.id, input.value.sent) : BAD;
  });

  ipcMain.handle(channel.update, (_event, raw: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    const input = parseUpdate(raw);
    return input.ok
      ? service.update(input.value.id, input.value.dueAt)
      : { ok: false, error: input.error };
  });

  ipcMain.handle(channel.reassign, (_event, raw: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    const input = parseReassign(raw);
    return input.ok ? service.reassign(input.value.id, input.value.agentId) : BAD;
  });

  ipcMain.handle(channel.cancel, (_event, id: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    return isRequestId(id) ? service.cancel(id) : BAD;
  });

  ipcMain.handle(channel.remove, (_event, id: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    return isRequestId(id) ? service.remove(id) : BAD;
  });

  ipcMain.handle(channel.markDelivered, (_event, raw: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    const input = parseMarkDelivered(raw);
    return input.ok ? service.markDelivered(input.value.id, input.value.itemId) : BAD;
  });

  ipcMain.handle(channel.reopen, (_event, id: unknown): RequestResult => {
    const service = deps.getService();
    if (!service) return UNAVAILABLE;
    return isRequestId(id) ? service.reopen(id) : BAD;
  });
}

export function broadcastDeliverableRequests(list: RequestList): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(DELIVERABLE_REQUESTS_IPC.changed, list);
  }
}

export function broadcastOverdueRequests(ids: string[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(DELIVERABLE_REQUESTS_IPC.overdue, ids);
  }
}
