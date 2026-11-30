import { useSyncExternalStore } from 'react';
import { NO_FILTER, type UpdateFilter, type UpdateKind } from '@shared/updateBoard';

export type DashTab = 'agents' | 'updates';

export interface BoardUi {
  tab: DashTab;
  filter: UpdateFilter;
  opened: ReadonlySet<string>;
  activeKey: string | null;
  scrollTop: number;
}

const TAB_KEY = 'crew.dashboard.tab';

function readTab(): DashTab {
  try {
    return window.localStorage.getItem(TAB_KEY) === 'updates' ? 'updates' : 'agents';
  } catch {
    return 'agents';
  }
}

let current: BoardUi = {
  tab: readTab(),
  filter: NO_FILTER,
  opened: new Set(),
  activeKey: null,
  scrollTop: 0,
};
const listeners = new Set<() => void>();

function set(next: BoardUi): void {
  current = next;
  for (const l of listeners) l();
}

export function getBoardUi(): BoardUi {
  return current;
}

export function setDashTab(tab: DashTab): void {
  if (tab === current.tab) return;
  try {
    window.localStorage.setItem(TAB_KEY, tab);
  } catch {
    // a convenience only
  }
  set({ ...current, tab });
}

export function setFilter(patch: Partial<UpdateFilter>): void {
  set({ ...current, filter: { ...current.filter, ...patch } });
}

export function clearFilter(): void {
  set({ ...current, filter: NO_FILTER });
}

export function toggleKind(kind: UpdateKind): void {
  const kinds = new Set(current.filter.kinds ?? []);
  if (!kinds.delete(kind)) kinds.add(kind);
  setFilter({ kinds: kinds.size === 0 ? null : kinds });
}

export function toggleOpened(key: string): void {
  const opened = new Set(current.opened);
  if (!opened.delete(key)) opened.add(key);
  set({ ...current, opened });
}

export function setOpened(key: string, open: boolean): void {
  if (current.opened.has(key) === open) return;
  toggleOpened(key);
}

export function setActiveKey(activeKey: string | null): void {
  if (activeKey === current.activeKey) return;
  set({ ...current, activeKey });
}

export function rememberScroll(scrollTop: number): void {
  current = { ...current, scrollTop };
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const subscribeBoardUi = subscribe;

export function useBoardUi(): BoardUi {
  return useSyncExternalStore(subscribe, () => current);
}
