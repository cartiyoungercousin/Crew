// What is picked in the Deliverables view and how it is filtered.

import { useSyncExternalStore } from 'react';
import { DEFAULT_QUERY, type DeliverableQuery } from '@shared/deliverables/filters';
import { setCurrentRoomId } from '../../../shared/roomStores';
import { setMonitorView } from '../dashboard/monitorView';
import { setScopeAll } from '../nav/projectScope';

export type DeliverablesLayout = 'gallery' | 'list';

export interface DeliverablesUi {
  selectedId: string | null;
  // The filters of the page.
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
}

/** the entry point for everything else */
export function openDeliverables(options: OpenOptions = {}): void {
  const narrowed = options.agentId !== undefined || options.unseenOnly === true;
  set({
    ...current,
    selectedId: options.itemId ?? (narrowed ? null : current.selectedId),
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

export function setDeliverablesQuery(change: Partial<DeliverableQuery>): void {
  set({ ...current, query: { ...current.query, ...change } });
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
