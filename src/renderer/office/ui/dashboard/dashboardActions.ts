import type { ApprovalDecision } from '@shared/events';

export function answerApproval(
  agentId: string,
  requestId: string,
  decision: ApprovalDecision,
): Promise<void> {
  return window.crew.answerApproval(agentId, requestId, decision);
}

export function stopAgent(agentId: string): Promise<void> {
  return window.crew.stopAgent(agentId);
}
