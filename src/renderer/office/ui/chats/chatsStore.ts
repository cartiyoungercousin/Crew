import { useSyncExternalStore } from 'react';
import {
  DEFAULT_CHATS_PREFS,
  moveTile,
  moveTileTo,
  parseChatsPrefs,
  pruneGone,
  toggleCollapsed,
  togglePinned,
  type ChatsLayout,
  type ChatsPrefs,
} from './chatsModel';

const KEY = 'crew.chats.v1';

function load(): ChatsPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseChatsPrefs(JSON.parse(raw)) : { ...DEFAULT_CHATS_PREFS };
  } catch {
    return { ...DEFAULT_CHATS_PREFS };
  }
}

let prefs: ChatsPrefs = load();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function setPrefs(next: ChatsPrefs): void {
  if (next === prefs) return;
  prefs = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // the arrangement still holds for this session
  }
  for (const l of listeners) l();
}

export const useChatsPrefs = (): ChatsPrefs => useSyncExternalStore(subscribe, () => prefs);

export const setLayout = (layout: ChatsLayout): void => setPrefs({ ...prefs, layout });
export const pinTile = (id: string): void => setPrefs(togglePinned(prefs, id));
export const foldTile = (id: string): void => setPrefs(toggleCollapsed(prefs, id));
export const shiftTile = (shown: readonly string[], id: string, delta: -1 | 1): void =>
  setPrefs(moveTile(prefs, shown, id, delta));
export const dropTile = (
  shown: readonly string[],
  id: string,
  target: string,
  after: boolean,
): void => setPrefs(moveTileTo(prefs, shown, id, target, after));
export const forgetGone = (existing: readonly string[]): void =>
  setPrefs(pruneGone(prefs, existing));
