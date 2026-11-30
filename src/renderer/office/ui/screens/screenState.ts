// Which utility screen is open in the office (the Review desk, the Task inbox, the test output...)

import { useSyncExternalStore } from 'react';

export type ScreenId =
  'reviews' | 'inbox' | 'testOutput' | 'rooms' | 'notes' | 'wallet' | 'roomStyle';

export interface ScreenState {
  open: ScreenId | null;
  /** Bumped on every openScreen() so a panel that is already open returns to its first view */
  openCount: number;
  reviewId: string | null;
  agentId: string | null;
  /** the tab to show first (the Wallet */
  tab: string | null;
}

let current: ScreenState = { open: null, openCount: 0, reviewId: null, agentId: null, tab: null };
const listeners = new Set<() => void>();

function set(next: ScreenState): void {
  current = next;
  for (const l of listeners) l();
}

export function openScreen(
  id: ScreenId,
  params: { reviewId?: string | null; agentId?: string | null; tab?: string | null } = {},
): void {
  set({
    open: id,
    openCount: current.openCount + 1,
    reviewId: params.reviewId ?? null,
    agentId: params.agentId ?? null,
    tab: params.tab ?? null,
  });
}

export function closeScreen(): void {
  set({ ...current, open: null, reviewId: null, agentId: null, tab: null });
}

export function toggleScreen(id: ScreenId): void {
  if (current.open === id) closeScreen();
  else openScreen(id);
}

export const getScreenState = (): ScreenState => current;
export function subscribeScreen(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useScreen(): ScreenState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
