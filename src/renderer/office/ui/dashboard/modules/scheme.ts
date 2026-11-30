// The Modules view's appearance.

import { useSyncExternalStore } from 'react';
import type { ModuleScheme } from '@shared/dashModules/prefs';

export type ResolvedScheme = 'light' | 'dark';

export function resolveScheme(scheme: ModuleScheme, systemDark: boolean): ResolvedScheme {
  if (scheme === 'system') return systemDark ? 'dark' : 'light';
  return scheme;
}

const QUERY = '(prefers-color-scheme: dark)';

function subscribe(listener: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}

const systemDark = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;

// What the page should wear now: the user's choice, with "system" resolved.
export function useResolvedScheme(scheme: ModuleScheme): ResolvedScheme {
  const dark = useSyncExternalStore(subscribe, systemDark, () => false);
  return resolveScheme(scheme, dark);
}
