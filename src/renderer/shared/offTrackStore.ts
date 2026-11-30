// The off-track alerts as a renderer store

import { useEffect, useSyncExternalStore } from 'react';
import type { OffTrackAlert } from '@shared/offTrack';
import { ListStore } from './listStore';

export const offTrackStore = new ListStore<readonly OffTrackAlert[]>(
  () => ({
    list: () => window.crew.listOffTrack(),
    onChanged: (l) => window.crew.onOffTrackChanged(l),
  }),
  [],
  'listOffTrack',
);

export function useOffTrack(): readonly OffTrackAlert[] {
  useEffect(() => {
    offTrackStore.start();
  }, []);
  return useSyncExternalStore(offTrackStore.subscribe, offTrackStore.getSnapshot);
}

export function dismissOffTrack(alertId: string): Promise<boolean> {
  return window.crew.dismissOffTrack(alertId);
}
