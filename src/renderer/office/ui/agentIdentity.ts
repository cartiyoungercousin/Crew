import type { AgentSettingsPatch } from '@shared/ipc';
import type { InlineSaveResult } from './InlineEdit';

export async function saveIdentity(
  agentId: string,
  patch: Pick<AgentSettingsPatch, 'name' | 'role' | 'color'>,
): Promise<InlineSaveResult> {
  const result = await window.crew.updateAgent(agentId, patch);
  if (!result.ok) return { ok: false, error: result.error };
  return result.warning ? { ok: true, warning: result.warning } : { ok: true };
}
