import { useEffect, useState } from 'react';
import type { AgentState, VisualState } from '@shared/agent';

export const STEADY_MS = 1000;

export interface StateHoldOptions<T> {
  minMs?: number;
  same: (a: T, b: T) => boolean;
  urgent: (next: T, shown: T) => boolean;
}

export class StateHold<T> {
  private readonly minMs: number;
  private shownValue: T | undefined;
  private shownAt = 0;
  private latest: T | undefined;

  constructor(private readonly options: StateHoldOptions<T>) {
    this.minMs = options.minMs ?? STEADY_MS;
  }

  push(next: T, now: number): T {
    this.latest = next;
    const shown = this.shownValue;
    if (shown === undefined) return this.show(next, now);
    if (this.options.same(next, shown)) {
      // a refresh of what is on screen (a timer, a count): take it, the dwell keeps running
      this.shownValue = next;
      return next;
    }
    if (this.options.urgent(next, shown) || now - this.shownAt >= this.minMs)
      return this.show(next, now);
    return shown;
  }

  /** Time passed: the newest value replaces the shown one once its dwell is over */
  tick(now: number): T | undefined {
    const shown = this.shownValue;
    const latest = this.latest;
    if (shown === undefined || latest === undefined) return shown;
    if (latest !== shown && !this.options.same(latest, shown) && now - this.shownAt >= this.minMs)
      return this.show(latest, now);
    return shown;
  }

  get shown(): T | undefined {
    return this.shownValue;
  }

  // When the held value is due to replace the shown one, or null when nothing is held.
  get dueAt(): number | null {
    const shown = this.shownValue;
    const latest = this.latest;
    if (shown === undefined || latest === undefined || latest === shown) return null;
    if (this.options.same(latest, shown)) return null;
    return this.shownAt + this.minMs;
  }

  private show(value: T, now: number): T {
    this.shownValue = value;
    this.shownAt = now;
    return value;
  }
}

/** what a glance shows of an agent: its state and its words */
export interface Glance {
  visual: VisualState;
  label: string;
  needsYou: boolean;
}

// The user is wanted: 'needs' (a request waits), 'error', or null. A change of this shows at once.
export function attentionOf(g: Pick<Glance, 'visual' | 'needsYou'>): 'needs' | 'error' | null {
  if (g.needsYou || g.visual === 'needs_approval') return 'needs';
  if (g.visual === 'error') return 'error';
  return null;
}

export function glanceOf(agent: Pick<AgentState, 'visual' | 'label' | 'pendingApprovals'>): Glance {
  const needsYou = agent.pendingApprovals.length > 0 || agent.visual === 'needs_approval';
  return {
    visual: agent.pendingApprovals.length > 0 ? 'needs_approval' : agent.visual,
    label: agent.label,
    needsYou,
  };
}

export function glanceHold(minMs = STEADY_MS): StateHold<Glance> {
  return new StateHold<Glance>({
    minMs,
    same: (a, b) => a.visual === b.visual && a.label === b.label && a.needsYou === b.needsYou,
    urgent: (next, shown) => attentionOf(next) !== attentionOf(shown),
  });
}

export class SteadyAgents {
  private readonly holds = new Map<string, StateHold<Glance>>();
  private lastIn: readonly AgentState[] | null = null;
  private lastOut: readonly AgentState[] = [];

  constructor(private readonly minMs = STEADY_MS) {}

  view(agents: readonly AgentState[], now = Date.now()): readonly AgentState[] {
    // the same list again (a second render of the same frame) and nothing due: the same answer
    const due = this.dueAt();
    if (agents === this.lastIn && (due === null || due > now)) return this.lastOut;
    const seen = new Set<string>();
    let changed = agents !== this.lastIn || this.lastOut.length !== agents.length;
    const out = agents.map((agent, i) => {
      const id = agent.config.id;
      seen.add(id);
      let hold = this.holds.get(id);
      if (!hold) {
        hold = glanceHold(this.minMs);
        this.holds.set(id, hold);
      }
      const real = glanceOf(agent);
      hold.push(real, now);
      const shown = hold.tick(now)!;
      const next =
        shown.visual === real.visual && shown.label === real.label
          ? agent
          : { ...agent, visual: shown.visual, label: shown.label };
      if (next !== this.lastOut[i]) changed = true;
      return next;
    });
    for (const id of [...this.holds.keys()]) if (!seen.has(id)) this.holds.delete(id);
    this.lastIn = agents;
    if (changed) this.lastOut = out;
    return this.lastOut;
  }

  dueAt(): number | null {
    let due: number | null = null;
    for (const hold of this.holds.values()) {
      const at = hold.dueAt;
      if (at !== null && (due === null || at < due)) due = at;
    }
    return due;
  }
}

export function useSteadyAgents(
  agents: readonly AgentState[],
  minMs = STEADY_MS,
): readonly AgentState[] {
  const [book] = useState(() => new SteadyAgents(minMs));
  const [due, setDue] = useState(0);
  const shown = book.view(agents);
  const next = book.dueAt();
  useEffect(() => {
    if (next === null) return;
    const timer = window.setTimeout(
      () => setDue((n) => n + 1),
      Math.max(0, next - Date.now()) + 16,
    );
    return () => window.clearTimeout(timer);
  }, [next, due]);
  return shown;
}
