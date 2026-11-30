import { planBroadcast } from '@shared/broadcast';
import type { BroadcastResult } from '@shared/ipc';
import { MAX_MESSAGE_LENGTH, type AgentManager } from './agents/AgentManager';
import type { UserActionTicket } from './agents/tickets';

export function runBroadcast(
  manager: Pick<AgentManager, 'list' | 'startTurn'>,
  agentIds: unknown,
  text: unknown,
  mint: () => UserActionTicket,
): BroadcastResult {
  if (!Array.isArray(agentIds) || typeof text !== 'string') {
    return { ok: false, error: 'Bad request.' };
  }
  const message = text.trim();
  if (!message) return { ok: false, error: 'Message is empty.' };
  if (message.length > MAX_MESSAGE_LENGTH) return { ok: false, error: 'Message is too long.' };

  const plan = planBroadcast(
    agentIds,
    manager
      .list()
      .map((a) => ({ id: a.config.id, busy: a.busy, external: a.config.adapter === 'external' })),
  );
  if (!plan.ok) return plan;

  const started: { agentId: string; turnId: string }[] = [];
  const failed: { agentId: string; error: string }[] = [];
  for (const agentId of plan.idle) {
    const result = manager.startTurn(agentId, message, mint()); // one ticket, one turn
    if (result.ok) started.push({ agentId, turnId: result.turnId });
    else failed.push({ agentId, error: result.error });
  }
  return { ok: true, started, skippedBusy: plan.busy, failed };
}
