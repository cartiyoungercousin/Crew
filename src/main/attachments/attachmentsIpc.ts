// The IPC handler for staging attached files (attachments/stageAttachments.ts)

import { ipcMain } from 'electron';
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, problemText } from '@shared/attachments';
import { IPC, type StageAttachmentItem, type StageAttachmentsResult } from '@shared/ipc';
import { isExternalAgent } from '@shared/agent';
import type { AgentManager } from '../agents/AgentManager';
import { isId } from '../ipcValidation';
import { stageAttachments, type StageItem } from './stageAttachments';

const BAD: StageAttachmentsResult = { ok: false, error: 'Bad request.' };

// The renderer's items, checked one by one (they are untrusted input)
export function parseStageItems(raw: unknown): StageItem[] | StageAttachmentsResult {
  if (!Array.isArray(raw)) return BAD;
  if (raw.length > MAX_ATTACHMENTS)
    return { ok: false, error: problemText('too-many', 'The extra files') };
  const items: StageItem[] = [];
  for (const entry of raw as readonly (StageAttachmentItem | null)[]) {
    if (typeof entry !== 'object' || entry === null) return BAD;
    if ('path' in entry) {
      if (typeof entry.path !== 'string' || entry.path === '' || entry.path.length > 4096)
        return BAD;
      items.push({ kind: 'path', path: entry.path });
    } else if ('data' in entry) {
      const data: unknown = entry.data;
      if (typeof entry.name !== 'string' || entry.name.length > 260) return BAD;
      if (!(data instanceof Uint8Array)) return BAD;
      if (data.byteLength > MAX_ATTACHMENT_BYTES)
        return { ok: false, error: problemText('too-big', entry.name || 'A pasted file') };
      items.push({ kind: 'bytes', name: entry.name, data });
    } else return BAD;
  }
  return items;
}

export function registerAttachmentsIpc(deps: { getManager(): AgentManager | null }): void {
  ipcMain.handle(
    IPC.stageAttachments,
    async (_event, agentId: unknown, raw: unknown): Promise<StageAttachmentsResult> => {
      const manager = deps.getManager();
      if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
      if (!isId(agentId)) return BAD;
      const agent = manager.get(agentId);
      if (!agent) return { ok: false, error: 'Unknown agent.' };
      if (isExternalAgent(agent)) {
        return { ok: false, error: 'A terminal session cannot receive files from Crew.' };
      }
      const items = parseStageItems(raw);
      if (!Array.isArray(items)) return items;
      return stageAttachments(agent.config.workspacePath, items);
    },
  );
}
