import { useSyncExternalStore } from 'react';

let openFor: string | null = null;
const listeners = new Set<() => void>();

function set(agentId: string | null): void {
  if (agentId === openFor) return;
  openFor = agentId;
  for (const l of listeners) l();
}

export function startCall(agentId: string): void {
  set(agentId);
}

export function hangUp(): void {
  set(null);
}

export function getCallAgent(): string | null {
  return openFor;
}

export function useCallAgent(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => openFor,
  );
}
