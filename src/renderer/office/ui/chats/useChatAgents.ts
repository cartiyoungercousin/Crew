// What the Chats view reads from the agent store, shaped so twelve streaming agents stay smooth

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { needsAttention } from '@shared/monitor';
import { agentStore } from '../../../shared/agentStore';
import { createCoalescer, type Coalescer } from './throttle';

export interface AgentIndexEntry {
  id: string;
  roomId: string | null;
  needs: boolean;
  terminal: boolean;
  // A detected session's working folder: it has no room of its own, the room that holds this folder
  // is its room
  cwd: string | null;
}

const sameEntry = (a: AgentIndexEntry, b: AgentIndexEntry): boolean =>
  a.id === b.id &&
  a.roomId === b.roomId &&
  a.needs === b.needs &&
  a.terminal === b.terminal &&
  a.cwd === b.cwd;

let lastAll: readonly AgentState[] | null = null;
let lastIndex: readonly AgentIndexEntry[] = [];

/** The index of the agents, the same array until a fact in it changes */
function indexSnapshot(): readonly AgentIndexEntry[] {
  const all = agentStore.getSnapshot();
  if (all === lastAll) return lastIndex;
  lastAll = all;
  const next = all.map((a) => ({
    id: a.config.id,
    roomId: a.config.roomId ?? null,
    needs: needsAttention(a),
    terminal: isExternalAgent(a),
    cwd: a.config.external?.cwd ?? null,
  }));
  if (next.length === lastIndex.length && next.every((e, i) => sameEntry(e, lastIndex[i]!)))
    return lastIndex;
  lastIndex = next;
  return lastIndex;
}

export function useAgentIndex(): readonly AgentIndexEntry[] {
  useEffect(() => {
    agentStore.start();
  }, []);
  return useSyncExternalStore(agentStore.subscribe, indexSnapshot);
}

export function useThrottledAgent(
  agentId: string,
  intervalMs: number,
  paused: boolean,
): AgentState | null {
  const [agent, setAgent] = useState<AgentState | null>(() => agentStore.getAgent(agentId) ?? null);
  const coalescer = useRef<Coalescer | null>(null);

  useEffect(() => {
    agentStore.start();
    const c = createCoalescer(() => setAgent(agentStore.getAgent(agentId) ?? null), intervalMs);
    coalescer.current = c;
    const off = agentStore.subscribeEvents((changed) => {
      if (changed.config.id === agentId) c.poke();
    });
    c.poke(); // the state at the moment the tile appeared
    return () => {
      off();
      c.cancel();
      coalescer.current = null;
    };
  }, [agentId, intervalMs]);

  useEffect(() => {
    coalescer.current?.setPaused(paused);
  }, [paused]);

  return agent;
}
