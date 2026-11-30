import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { agentStore } from './agentStore';

export function useAgents(): readonly AgentState[] {
  useEffect(() => {
    agentStore.start();
  }, []);
  return useSyncExternalStore(agentStore.subscribe, agentStore.getSnapshot);
}

export function useOwnAgents(): readonly AgentState[] {
  const agents = useAgents();
  return useMemo(() => agents.filter((a) => !isExternalAgent(a)), [agents]);
}

export function useAgent(id: string | null): AgentState | null {
  const agents = useAgents();
  if (id === null) return null;
  return agents.find((a) => a.config.id === id) ?? null;
}
