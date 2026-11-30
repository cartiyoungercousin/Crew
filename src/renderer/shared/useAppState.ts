import { useEffect, useState } from 'react';
import type { AppState } from '@shared/state';

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);

  useEffect(() => {
    // Subscribe first, then fetch, so an update that lands in between is not lost
    const unsubscribe = window.crew.onStateChanged(setState);
    void window.crew.getState().then((initial) => setState((current) => current ?? initial));
    return unsubscribe;
  }, []);

  return state;
}
