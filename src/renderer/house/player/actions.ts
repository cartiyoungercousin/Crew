export type HouseDecision = 'allow_once' | 'deny';

export function answerApproval(agentId: string, requestId: string, decision: HouseDecision): void {
  void window.crew.answerApproval(agentId, requestId, decision);
}

export function openInOffice(agentId: string): void {
  void window.crew.focusAgentInOffice(agentId);
}

// Back to monitoring mode (the same call the toolbar's House button makes).
export function backToOffice(): void {
  void window.crew.setViewMode('office');
}
