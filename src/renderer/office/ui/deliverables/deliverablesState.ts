// What is picked in the Deliverables view and how it is filtered.

import { useSyncExternalStore } from 'react';
import { DEFAULT_QUERY, type DeliverableQuery } from '@shared/deliverables/filters';
import { setCurrentRoomId } from '../../../shared/roomStores';
import { setMonitorView } from '../dashboard/monitorView';
import { setScopeAll } from '../nav/projectScope';

export type DeliverablesLayout = 'gallery' | 'list';

export type DeliverablesSection = 'items' | 'requested';

export interface DeliverablesUi {
  selectedId: string | null;
  section: DeliverablesSection;
  query: DeliverableQuery;
  layout: DeliverablesLayout;
}

const LAYOUT_KEY = 'crew.deliverables.layout';

function savedLayout(): DeliverablesLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'gallery';
  } catch {
    return 'gallery';
  }
}

let current: DeliverablesUi = {
  selectedId: null,
  section: 'items',
  query: { ...DEFAULT_QUERY },
  layout: savedLayout(),
};
const listeners = new Set<() => void>();

function set(next: DeliverablesUi): void {
  current = next;
  for (const l of listeners) l();
}

export interface OpenOptions {
  itemId?: string;
  agentId?: string;
  roomId?: string;
  unseenOnly?: boolean;
  // Open on the Requested list (the notice for an overdue request).
  requested?: boolean;
}

/** The entry point for everything else */
export function openDeliverables(options: OpenOptions = {}): void {
  const narrowed = options.agentId !== undefined || options.unseenOnly === true;
  set({
    ...current,
    selectedId: options.itemId ?? (narrowed ? null : current.selectedId),
    section:
      options.requested === true && options.itemId === undefined && !narrowed
        ? 'requested'
        : 'items',
    query: narrowed
      ? {
          ...DEFAULT_QUERY,
          agentId: options.agentId ?? null,
          unseenOnly: options.unseenOnly === true,
        }
      : options.itemId !== undefined
        ? { ...DEFAULT_QUERY }
        : current.query,
  });
  if (options.roomId !== undefined) {
    setCurrentRoomId(options.roomId);
    setScopeAll('deliverables', false);
  } else if (options.itemId !== undefined || narrowed) {
    setScopeAll('deliverables', true);
  }
  setMonitorView('deliverables');
}

export function selectDeliverable(id: string | null): void {
  set({ ...current, selectedId: id });
}

export function setDeliverablesSection(section: DeliverablesSection): void {
  set({ ...current, section, selectedId: section === 'requested' ? null : current.selectedId });
}

export const showRequested = (): void => setDeliverablesSection('requested');

export function showItem(id: string): void {
  set({ ...current, section: 'items', selectedId: id, query: { ...DEFAULT_QUERY } });
  setScopeAll('deliverables', true);
}

export function setDeliverablesQuery(change: Partial<DeliverableQuery>): void {
  set({ ...current, section: 'items', query: { ...current.query, ...change } });
}

export function clearDeliverablesQuery(): void {
  set({ ...current, query: { ...DEFAULT_QUERY } });
}

export function setDeliverablesLayout(layout: DeliverablesLayout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // a remembered layout is a convenience
  }
  set({ ...current, layout });
}

export function getDeliverablesUi(): DeliverablesUi {
  return current;
}

export function useDeliverablesUi(): DeliverablesUi {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
