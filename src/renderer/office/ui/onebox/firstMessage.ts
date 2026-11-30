// The first message of a project made from the one-box

import { FirstMessage } from '@shared/oneBox';

export type FirstMessageOutcome =
  | { kind: 'sent'; agentId: string }
  | { kind: 'failed'; agentId: string; text: string; error: string }
  | { kind: 'none' };

export async function deliverFirstMessage(first: FirstMessage): Promise<FirstMessageOutcome> {
  const message = first.take();
  if (!message) return { kind: 'none' };
  try {
    const result = await window.crew.sendMessage(message.agentId, message.text);
    return result.ok
      ? { kind: 'sent', agentId: message.agentId }
      : { kind: 'failed', agentId: message.agentId, text: message.text, error: result.error };
  } catch (e) {
    return {
      kind: 'failed',
      agentId: message.agentId,
      text: message.text,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
