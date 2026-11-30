import { useSyncExternalStore } from 'react';
import { bootedMode } from '../../../shared/uiModeBoot';
import { clampChatWidth, parseStoredWidth, widthStorageKey, type PanelSize } from './panelModel';

let size: PanelSize = 'normal';
let width: number | null = readStoredWidth();
const listeners = new Set<() => void>();

function readStoredWidth(): number | null {
  try {
    return parseStoredWidth(localStorage.getItem(widthStorageKey(bootedMode())));
  } catch {
    return null;
  }
}

function emit(): void {
  for (const l of listeners) l();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useChatSize = (): PanelSize => useSyncExternalStore(subscribe, () => size);
export const useChatWidth = (): number | null => useSyncExternalStore(subscribe, () => width);

export function setChatSize(next: PanelSize): void {
  if (next === size) return;
  size = next;
  emit();
}

export function setChatWidth(next: number | null, windowWidth = window.innerWidth): void {
  const value = next === null ? null : clampChatWidth(next, windowWidth);
  if (value === width) return;
  width = value;
  try {
    const key = widthStorageKey(bootedMode());
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // the width still applies for this session
  }
  emit();
}
