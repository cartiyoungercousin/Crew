// Sending the draft of an agent from a compact composer (a tile in the Chats view)

import { withAttachmentTrailer } from '@shared/attachments';
import { errorMessage } from '../format';
import { enqueueMessage, stopAndSend, updateQueued } from '../queue/queueActions';
import { canSubmit } from './composerModel';
import { clearAfterSend, endEdit, getDraft, getEditingId, stageDraftFiles } from './composerStore';

export type DraftMode = 'send' | 'queue' | 'stop-and-send';

// Null = it went (the draft is cleared); else the plain sentence to show (the draft stays).
export async function sendDraft(agentId: string, mode: DraftMode): Promise<string | null> {
  const draft = getDraft(agentId);
  const words = draft.text.trim();
  if (!canSubmit(words, draft.files.length)) return null;
  const staged = await stageDraftFiles(agentId);
  if (!staged.ok) return staged.error;
  const message = withAttachmentTrailer(words, staged.refs);
  // the box holds a queued message that is being edited (begun in the chat panel)
  const editing = getEditingId(agentId);
  if (editing !== null) {
    const failed = await updateQueued(editing, { text: message });
    if (failed === null) endEdit(agentId);
    return failed;
  }
  const failure = await sendText(agentId, message, mode);
  if (failure === null) clearAfterSend(agentId, staged.refs, draft.text);
  return failure;
}

export async function sendText(
  agentId: string,
  message: string,
  mode: DraftMode,
): Promise<string | null> {
  try {
    if (mode === 'queue') return await enqueueMessage(agentId, message);
    if (mode === 'stop-and-send') return await stopAndSend(agentId, message);
    const result = await window.crew.sendMessage(agentId, message);
    return result.ok ? null : result.error;
  } catch (error) {
    return errorMessage(error);
  }
}
