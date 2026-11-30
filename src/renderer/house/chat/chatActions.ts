import { cleanMessage } from './chatLogic';

export async function sendChat(agentId: string, text: string): Promise<string | null> {
  const message = cleanMessage(text);
  if (message === null) return 'Write something first.';
  try {
    const result = await window.crew.sendMessage(agentId, message);
    return result.ok ? null : result.error;
  } catch (error) {
    return error instanceof Error ? error.message : 'The message could not be sent.';
  }
}
