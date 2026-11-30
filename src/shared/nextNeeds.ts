// Which agent the "Jump to what needs you" shortcut goes to.

import { needsYouQueue, type MonitorAgent } from './monitor';

export function nextNeeds(agents: readonly MonitorAgent[]): string | null {
  const waiting = needsYouQueue(agents)[0];
  if (waiting) return waiting.agentId;
  return agents.find((a) => a.visual === 'error')?.config.id ?? null;
}
