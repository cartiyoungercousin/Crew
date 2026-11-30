import { useEffect, useSyncExternalStore } from 'react';
import type { Handoff } from '@shared/handoff';
import { handoffStore } from './handoffStore';

export function useHandoffs(): readonly Handoff[] {
  useEffect(() => {
    handoffStore.start();
  }, []);
  return useSyncExternalStore(handoffStore.subscribe, handoffStore.getSnapshot);
}
