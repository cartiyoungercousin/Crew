// Which agent the "Jump to what needs you" shortcut goes to.

import type { AgentState } from './agent';
import { needsYouQueue, type MonitorAgent } from './monitor';

export function nextNeeds(
  agents: readonly (MonitorAgent & Partial<Pick<AgentState, 'terminalWait'>>)[],
): string | null {
  let first = needsYouQueue(agents).map((e) => ({ id: e.agentId, since: e.since }))[0];
  for (const a of agents) {
    if (!a.terminalWait || (first && first.since <= a.terminalWait.ts)) continue;
    first = { id: a.config.id, since: a.terminalWait.ts };
  }
  if (first) return first.id;
  return agents.find((a) => a.visual === 'error')?.config.id ?? null;
}
