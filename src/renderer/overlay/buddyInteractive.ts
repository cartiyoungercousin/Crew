import type { VisualState } from '@shared/agent';

// Which desk buddies may take the mouse?

export function buddyInteractive(visual: VisualState | string, ringing: boolean): boolean {
  return ringing || visual === 'needs_approval';
}

// The slice of an agent the rule reads (the same visual the sim derives: a pending request wins).
export interface InteractiveAgent {
  config: { id: string };
  visual: VisualState | string;
  pendingApprovals: readonly unknown[];
}

// The agents whose buddies may take the mouse right now, as a sorted, comma-joined key (cheap to
// compare)
export function interactiveKey(
  agents: readonly InteractiveAgent[],
  ringingId: string | null,
): string {
  return agents
    .filter((a) =>
      buddyInteractive(
        a.pendingApprovals.length > 0 ? 'needs_approval' : a.visual,
        a.config.id === ringingId,
      ),
    )
    .map((a) => a.config.id)
    .sort()
    .join(',');
}
