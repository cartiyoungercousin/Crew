// The IPC of the quick-start features (src/shared/quickStart.ts)

import { ipcMain, type BrowserWindow } from 'electron';
import { QS_IPC, type QuickChatStats, type ScratchResult } from '@shared/quickStart';
import type { QuickReply } from '@shared/quickChat';
import { isId } from '../ipcValidation';
import type { QuickChatReplies } from './QuickChatReplies';
import type { QuickChatWindow } from './QuickChatWindow';

export interface QuickStartIpcDeps {
  getQuickChat: () => QuickChatWindow | null;
  getReplies: () => QuickChatReplies | null;
  /** The agent's name, or undefined when there is no such agent */
  agentName: (agentId: string) => string | undefined;
  ensureScratch: (fresh: boolean) => ScratchResult;
  defaultParent: () => string;
}

export function registerQuickStartIpc(deps: QuickStartIpcDeps): void {
  const fromBar = (sender: unknown): QuickChatWindow | null => {
    const qc = deps.getQuickChat();
    return qc?.owns(sender) ? qc : null;
  };

  ipcMain.handle(QS_IPC.open, (): void => deps.getQuickChat()?.open());
  ipcMain.on(QS_IPC.close, (event) => fromBar(event.sender)?.close());
  ipcMain.on(QS_IPC.resize, (event, rows: unknown) => {
    if (typeof rows === 'number') fromBar(event.sender)?.resize(rows);
  });
  ipcMain.on(QS_IPC.expect, (event, agentId: unknown) => {
    if (!fromBar(event.sender) || !isId(agentId)) return;
    const name = deps.agentName(agentId);
    if (name !== undefined) deps.getReplies()?.follow(agentId, name);
  });
  ipcMain.on(QS_IPC.cancel, (event, agentId: unknown, failure: unknown) => {
    if (fromBar(event.sender) && isId(agentId))
      deps.getReplies()?.fail(agentId, typeof failure === 'string' ? failure : null);
  });
  ipcMain.on(QS_IPC.shown, (event, openedAt: unknown, shownAt: unknown) => {
    if (typeof openedAt === 'number' && typeof shownAt === 'number')
      fromBar(event.sender)?.reportShown(openedAt, shownAt);
  });
  ipcMain.handle(QS_IPC.stats, (): QuickChatStats => deps.getQuickChat()?.stats() ?? { opens: [] });
  ipcMain.handle(QS_IPC.ensureScratch, (_event, fresh: unknown): ScratchResult =>
    deps.ensureScratch(fresh === true),
  );
  ipcMain.handle(QS_IPC.defaultParent, (): string => deps.defaultParent());
}

export function sendQuickChatReply(win: BrowserWindow, reply: QuickReply): void {
  if (!win.isDestroyed()) win.webContents.send(QS_IPC.reply, reply);
}
