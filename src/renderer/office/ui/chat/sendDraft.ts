// Sending the draft of an agent from a compact composer (a tile in the Chats view)

import { withAttachmentTrailer } from '@shared/attachments';
import { errorMessage } from '../format';
import { enqueueMessage, stopAndSend } from '../queue/queueActions';
import { canSubmit } from './composerModel';
import { clearAfterSend, getDraft, stageDraftFiles } from './composerStore';

export type DraftMode = 'send' | 'queue' | 'stop-and-send';

// Null = it went (the draft is cleared); else the plain sentence to show (the draft stays).
export async function sendDraft(agentId: string, mode: DraftMode): Promise<string | null> {
  const draft = getDraft(agentId);
  const words = draft.text.trim();
  if (!canSubmit(words, draft.files.length)) return null;
  const staged = await stageDraftFiles(agentId);
  if (!staged.ok) return staged.error;
  const message = withAttachmentTrailer(words, staged.refs);
  let failure: string | null;
  try {
    if (mode === 'queue') failure = await enqueueMessage(agentId, message);
    else if (mode === 'stop-and-send') failure = await stopAndSend(agentId, message);
    else {
      const result = await window.crew.sendMessage(agentId, message);
      failure = result.ok ? null : result.error;
    }
  } catch (error) {
    failure = errorMessage(error);
  }
  if (failure === null) clearAfterSend(agentId, staged.refs);
  return failure;
}
