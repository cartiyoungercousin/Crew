// What this window SAW happen to each agent

import type { AgentState } from '@shared/agent';
import type { ObservedClock } from '@shared/dashboard';
import type { AgentEvent } from '@shared/events';
import { agentStore } from '../../../shared/agentStore';

export class ClockTracker {
  private readonly clocks = new Map<string, ObservedClock>();

  // `event` is null for a snapshot or a settings update (no timestamp to trust).
  observe(
    agent: Pick<AgentState, 'config' | 'visual'>,
    event: AgentEvent | null,
    now: number = Date.now(),
  ): void {
    const id = agent.config.id;
    const prev = this.clocks.get(id);
    const next: ObservedClock = prev
      ? { ...prev }
      : { visual: agent.visual, since: event?.ts ?? null, turnStartedAt: null, turnEndedAt: null };
    if (prev && prev.visual !== agent.visual) {
      next.visual = agent.visual;
      next.since = event?.ts ?? now;
    }
    // a helper's events do not start or end the agent's own turn
    if (event && event.parentId === undefined) {
      if (event.type === 'turn_start') {
        next.turnStartedAt = event.ts;
        next.turnEndedAt = null;
      } else if (event.type === 'turn_end') {
        next.turnEndedAt = event.ts;
      }
    }
    this.clocks.set(id, next);
  }

  forget(agentId: string): void {
    this.clocks.delete(agentId);
  }

  // The live map (read it while building rows; an agent change always follows its update).
  all(): ReadonlyMap<string, ObservedClock> {
    return this.clocks;
  }
}

const tracker = new ClockTracker();
let started = false;

export function startAgentClocks(): void {
  if (started) return;
  started = true;
  agentStore.start();
  agentStore.subscribeEvents((agent, event) => tracker.observe(agent, event));
  agentStore.subscribeRemovals((id) => tracker.forget(id));
  // agents that were already there when the window opened are seen through the store's snapshot
  for (const agent of agentStore.getAll()) tracker.observe(agent, null);
}

export const observedClocks = (): ReadonlyMap<string, ObservedClock> => tracker.all();
