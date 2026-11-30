// Which Modules panel is expanded (at most one

import { useSyncExternalStore } from 'react';
import type { ModulePanelId } from '@shared/dashModules/prefs';

let expanded: ModulePanelId | null = null;
const listeners = new Set<() => void>();

export function setExpandedPanel(id: ModulePanelId | null): void {
  if (id === expanded) return;
  expanded = id;
  for (const l of listeners) l();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useIsPanelExpanded = (id: ModulePanelId): boolean =>
  useSyncExternalStore(subscribe, () => expanded === id);
