import { useEffect, useSyncExternalStore } from 'react';
import {
  EMPTY_REQUESTS,
  type DeliverableRequest,
  type RequestList,
} from '@shared/deliverableRequests/types';
import { ListStore } from './listStore';

export const deliverableRequestsStore = new ListStore<RequestList>(
  () => ({
    list: () => window.crew.deliverableRequests.list(),
    onChanged: (listener) => window.crew.deliverableRequests.onChanged(listener),
  }),
  EMPTY_REQUESTS,
  'deliverableRequests.list',
);

/** Every request (starts the store on first use) */
export function useDeliverableRequests(): readonly DeliverableRequest[] {
  useEffect(() => {
    deliverableRequestsStore.start();
  }, []);
  return useSyncExternalStore(
    deliverableRequestsStore.subscribe,
    deliverableRequestsStore.getSnapshot,
  ).requests;
}

export function onOverdueRequests(listener: (ids: string[]) => void): () => void {
  deliverableRequestsStore.start();
  return window.crew.deliverableRequests.onOverdue(listener);
}
