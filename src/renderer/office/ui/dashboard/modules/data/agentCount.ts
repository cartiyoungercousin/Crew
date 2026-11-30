// How many of the user's own agents there are

import { useEffect, useSyncExternalStore } from 'react';
import { agentStore } from '../../../../../shared/agentStore';

export function useAgentCount(): number {
  useEffect(() => {
    agentStore.start();
  }, []);
  return useSyncExternalStore(agentStore.subscribe, () =>
    agentStore.getSnapshot().length,
  );
}
