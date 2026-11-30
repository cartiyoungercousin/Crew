// Whether a view shows one project or all of them

import { useSyncExternalStore } from 'react';
import { VIEW_DEFS, isViewId, type ViewId } from '@shared/views';

const KEY = (view: ViewId): string => `crew.scope.${view}`;
const DEFAULT_ALL: Readonly<Partial<Record<ViewId, boolean>>> = {
  dashboard: true,
  chats: true,
  deliverables: true,
};

const values = new Map<ViewId, boolean>();
const listeners = new Set<() => void>();

function read(view: ViewId): boolean {
  const had = values.get(view);
  if (had !== undefined) return had;
  let all = DEFAULT_ALL[view] ?? false;
  try {
    const stored = window.localStorage.getItem(KEY(view));
    if (stored === 'all') all = true;
    else if (stored === 'one') all = false;
  } catch {
    // a convenience only
  }
  values.set(view, all);
  return all;
}

export function getScopeAll(view: string): boolean {
  return isViewId(view) && VIEW_DEFS[view].scope ? read(view) : false;
}

export function setScopeAll(view: string, all: boolean): void {
  if (!isViewId(view) || !VIEW_DEFS[view].scope || read(view) === all) return;
  values.set(view, all);
  try {
    window.localStorage.setItem(KEY(view), all ? 'all' : 'one');
  } catch {
    // a convenience only
  }
  for (const l of listeners) l();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useScopeAll(view: string): boolean {
  return useSyncExternalStore(subscribe, () => getScopeAll(view));
}
