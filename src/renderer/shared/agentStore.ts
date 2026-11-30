import { pickDeskBuddies, type AgentState } from '@shared/agent';
import { needsAttention } from '@shared/monitor';
import { applyEventMessage } from '@shared/agentMerge';
import type { AgentEvent } from '@shared/events';
import type { AgentEventMessage } from '@shared/ipc';

export type AgentChangeListener = (agent: AgentState, event: AgentEvent | null) => void;
export type AgentRemovedListener = (agentId: string) => void;

export class AgentStore {
  private agents = new Map<string, AgentState>();
  private snapshot: readonly AgentState[] = [];
  private readonly reactListeners = new Set<() => void>();
  private readonly immediate = new Set<AgentChangeListener>();
  private readonly removals = new Set<AgentRemovedListener>();
  private readonly resyncing = new Set<string>();
  private frame = 0;
  private started = false;
  /** An agentsChanged list has arrived (newer than the first snapshot) */
  private gotList = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    window.crew.onAgentEvent((message) => this.applyMessage(message));
    // settings changes (engine, model, permissions, workspace) arrive as a plain state update
    window.crew.onAgentUpdated((agent) => this.apply(agent, null));
    window.crew.onAgentsChanged((list) => {
      this.gotList = true;
      this.replaceAll(list);
    });
    void window.crew
      .listAgents()
      .then((list) => {
        // A list broadcast is newer than the snapshot
        for (const agent of list) {
          if (this.gotList && !this.agents.has(agent.config.id)) continue;
          this.apply(agent, null);
        }
        this.markLoaded(list.map((agent) => agent.config.id));
      })
      .catch((error) => {
        console.error('[crew] listAgents failed', error);
        this.markLoaded(this.getAll().map((agent) => agent.config.id));
      });
  }

  private loadedIds: readonly string[] | null = null;
  private readonly loadedListeners = new Set<(ids: readonly string[]) => void>();

  private markLoaded(ids: readonly string[]): void {
    if (this.loadedIds) return;
    this.loadedIds = ids;
    for (const listener of [...this.loadedListeners]) listener(ids);
    this.loadedListeners.clear();
  }

  onLoaded(listener: (ids: readonly string[]) => void): () => void {
    if (this.loadedIds) {
      listener(this.getAll().map((agent) => agent.config.id));
      return () => undefined;
    }
    this.loadedListeners.add(listener);
    return () => this.loadedListeners.delete(listener);
  }

  applyMessage(message: AgentEventMessage): void {
    const id = message.agent.config.id;
    const { agent, inSync } = applyEventMessage(this.agents.get(id), message);
    this.apply(agent, message.event);
    if (!inSync) this.resync(id);
  }

  // we missed something (this window is newer than the agent's history): fetch the whole chat.
  private resync(agentId: string): void {
    if (this.resyncing.has(agentId)) return;
    this.resyncing.add(agentId);
    void window.crew
      .getMessages(agentId)
      .then((messages) => {
        const current = this.agents.get(agentId);
        if (current) this.apply({ ...current, messages }, null, true);
      })
      .catch((error) => console.error('[crew] getMessages failed', error))
      .finally(() => this.resyncing.delete(agentId));
  }

  replaceAll(list: readonly AgentState[]): void {
    const ids = new Set(list.map((a) => a.config.id));
    const next = new Map<string, AgentState>();
    for (const agent of list) {
      const existing = this.agents.get(agent.config.id);
      // Never go backwards: keep our copy if it is newer than the list's
      next.set(
        agent.config.id,
        existing && existing.lastEventSeq > agent.lastEventSeq ? existing : agent,
      );
    }
    const removed = [...this.agents.keys()].filter((id) => !ids.has(id));
    this.agents = next;
    for (const id of removed) for (const listener of this.removals) listener(id);
    for (const agent of next.values()) for (const listener of this.immediate) listener(agent, null);
    this.scheduleNotify();
  }

  private apply(agent: AgentState, event: AgentEvent | null, force = false): void {
    const existing = this.agents.get(agent.config.id);
    // The snapshot can arrive after newer events; never go backwards
    if (!force && existing && event === null && existing.lastEventSeq > agent.lastEventSeq) return;
    this.agents.set(agent.config.id, agent);
    for (const listener of this.immediate) listener(agent, event);
    this.scheduleNotify();
  }

  private scheduleNotify(): void {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.flush();
    });
    // requestAnimationFrame is paused while the window is hidden
    window.setTimeout(() => {
      if (this.frame === 0) return;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.flush();
    }, 250);
  }

  private flush(): void {
    this.snapshot = Array.from(this.agents.values());
    for (const listener of this.reactListeners) listener();
  }

  getAgent(id: string): AgentState | undefined {
    return this.agents.get(id);
  }

  getAll(): readonly AgentState[] {
    return Array.from(this.agents.values());
  }

  getDeskBuddies(): { shown: AgentState[]; hidden: AgentState[] } {
    return pickDeskBuddies(this.getAll(), needsAttention);
  }

  // Stable array (same reference until the next coalesced flush): for useSyncExternalStore.
  getSnapshot = (): readonly AgentState[] => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.reactListeners.add(listener);
    return () => this.reactListeners.delete(listener);
  };

  subscribeEvents(listener: AgentChangeListener): () => void {
    this.immediate.add(listener);
    return () => this.immediate.delete(listener);
  }

  subscribeRemovals(listener: AgentRemovedListener): () => void {
    this.removals.add(listener);
    return () => this.removals.delete(listener);
  }
}

export const agentStore = new AgentStore();
