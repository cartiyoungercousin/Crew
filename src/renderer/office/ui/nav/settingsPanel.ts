// Whether Settings is open, and which section it should scroll to

import { useSyncExternalStore } from 'react';

export interface SettingsPanelState {
  open: boolean;
  // The heading to scroll to when it opens ("Sound"), or null for the top.
  section: string | null;
}

let current: SettingsPanelState = { open: false, section: null };
const listeners = new Set<() => void>();

function set(next: SettingsPanelState): void {
  current = next;
  for (const l of listeners) l();
}

export function openSettingsPanel(section: string | null = null): void {
  set({ open: true, section });
}

export function closeSettingsPanel(): void {
  if (current.open) set({ open: false, section: null });
}

export const getSettingsPanel = (): SettingsPanelState => current;

export function subscribeSettingsPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettingsPanel(): SettingsPanelState {
  return useSyncExternalStore(subscribeSettingsPanel, () => current);
}
