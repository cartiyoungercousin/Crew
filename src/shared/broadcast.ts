// Broadcast (SPEC "Talking to agents")

import { MAX_AGENTS_TOTAL } from './agent';

export interface BroadcastCandidate {
  id: string;
  busy: boolean;
  external?: boolean;
}

export type BroadcastPlan =
  | {
      ok: true;
      idle: string[];
      busy: string[];
    }
  | { ok: false; error: string };

export function planBroadcast(
  agentIds: readonly unknown[],
  agents: readonly BroadcastCandidate[],
): BroadcastPlan {
  if (!Array.isArray(agentIds) || agentIds.length === 0) {
    return { ok: false, error: 'Select at least one agent.' };
  }
  if (agentIds.length > MAX_AGENTS_TOTAL) return { ok: false, error: 'Bad request.' };
  const byId = new Map(agents.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const idle: string[] = [];
  const busy: string[] = [];
  for (const id of agentIds) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 200) {
      return { ok: false, error: 'Bad request.' };
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const agent = byId.get(id);
    if (!agent) return { ok: false, error: 'One of the selected agents does not exist any more.' };
    if (agent.external) {
      return {
        ok: false,
        error: 'A terminal session runs in your terminal and cannot receive messages.',
      };
    }
    (agent.busy ? busy : idle).push(id);
  }
  if (idle.length === 0) {
    return { ok: false, error: 'Every selected agent is busy. Nothing was sent.' };
  }
  return { ok: true, idle, busy };
}

// The confirmation sentence: "This will start 3 turns (one per agent)."
export function broadcastConfirmation(turns: number): string {
  return turns === 1
    ? 'This will start 1 turn (one per agent).'
    : `This will start ${turns} turns (one per agent).`;
}
