import { ipcMain } from 'electron';
import { CALL_CATEGORIES, type CallCategory } from '@shared/calls';
import { IPC } from '@shared/ipc';
import type { SimpleResult } from '@shared/ipc';
import type { CallService } from './calls/CallService';
import { isId } from './ipcValidation';

export function callsDevEnabled(packaged: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  return !packaged && env.CREW_CALLS_DEV === '1';
}

export function registerCallsDevIpc(deps: { getCalls: () => CallService | null }): void {
  ipcMain.handle(IPC.devRingCall, (_event, agentId: unknown, category: unknown): SimpleResult => {
    const calls = deps.getCalls();
    const known = CALL_CATEGORIES.find((c) => c === category);
    if (!calls || !isId(agentId) || !known) return { ok: false, error: 'Bad request.' };
    return calls.ringForDev(agentId, known as CallCategory);
  });
}
