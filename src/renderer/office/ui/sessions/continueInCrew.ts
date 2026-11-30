// "Continue in Crew" from a terminal session's own character (the read-only composer's button)

import type { AgentState } from '@shared/agent';
import type { ContinueSessionResult, SessionRef } from '@shared/sessionCatalog';

export function sessionRefOf(agent: Pick<AgentState, 'config'>): SessionRef | null {
  const external = agent.config.external;
  if (agent.config.adapter !== 'external' || !external) return null;
  return {
    engine: external.engine ?? 'claude-cli',
    sessionId: external.sessionId,
    folder: external.cwd,
  };
}

export function continueInCrew(
  agent: Pick<AgentState, 'config'>,
  fork: boolean,
): Promise<ContinueSessionResult> {
  const ref = sessionRefOf(agent);
  if (!ref) return Promise.resolve({ ok: false, error: 'This is not a terminal session.' });
  return window.crew.continueSession({ ref, ...(fork ? { fork: true } : {}) });
}
