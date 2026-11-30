// Which agents are picked for a broadcast and whether the broadcast panel is open.

import { useSyncExternalStore } from 'react';

export interface BroadcastUiState {
  open: boolean;
  selected: readonly string[];
}

let state: BroadcastUiState = { open: false, selected: [] };
const listeners = new Set<() => void>();

function set(next: BroadcastUiState): void {
  state = next;
  for (const l of listeners) l();
}

export function getBroadcastState(): BroadcastUiState {
  return state;
}

export function subscribeBroadcast(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBroadcastState(): BroadcastUiState {
  return useSyncExternalStore(subscribeBroadcast, getBroadcastState);
}

export function openBroadcast(): void {
  if (!state.open) set({ ...state, open: true });
}

export function closeBroadcast(): void {
  set({ open: false, selected: [] });
}

export function toggleBroadcastPanel(): void {
  if (state.open) closeBroadcast();
  else openBroadcast();
}

export function toggleBroadcastAgent(agentId: string): void {
  const selected = state.selected.includes(agentId)
    ? state.selected.filter((id) => id !== agentId)
    : [...state.selected, agentId];
  set({ open: true, selected });
}

export function setBroadcastSelection(selected: readonly string[]): void {
  set({ ...state, selected: [...selected] });
}
