// The window's copy of the Deliverables list

import { useEffect, useSyncExternalStore } from 'react';
import { EMPTY_LIST, type DeliverableItem, type DeliverableList } from '@shared/deliverables/types';
import { unseenByAgent } from '@shared/deliverables/filters';
import { ListStore } from './listStore';

export const deliverablesStore = new ListStore<DeliverableList>(
  () => ({
    list: () => window.crew.deliverables.list(),
    onChanged: (listener) => window.crew.deliverables.onChanged(listener),
  }),
  EMPTY_LIST,
  'deliverables.list',
);

export function useDeliverables(): DeliverableList {
  useEffect(() => {
    deliverablesStore.start();
  }, []);
  return useSyncExternalStore(deliverablesStore.subscribe, deliverablesStore.getSnapshot);
}

export function useUnseenDeliverables(): number {
  useEffect(() => {
    deliverablesStore.start();
  }, []);
  return useSyncExternalStore(deliverablesStore.subscribe, () => deliverablesStore.get().unseen);
}

export function useDeliverable(id: string | null): DeliverableItem | null {
  const { items } = useDeliverables();
  return id === null ? null : (items.find((i) => i.id === id) ?? null);
}

export function unseenPerAgent(): Map<string, number> {
  return unseenByAgent(deliverablesStore.get().items);
}

export function onNewDeliverables(listener: (items: DeliverableItem[]) => void): () => void {
  deliverablesStore.start();
  return window.crew.deliverables.onNew(listener);
}
