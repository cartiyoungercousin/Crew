// The rules behind every expandable panel, as pure functions

import type { UiMode } from '@shared/uiMode';

// `normal` = how the panel opens
export type PanelSize = 'normal' | 'large' | 'full';

export function nextSize(size: PanelSize, levels: 2 | 3): PanelSize {
  if (size === 'normal') return 'large';
  if (size === 'large') return levels === 3 ? 'full' : 'normal';
  return 'normal';
}

export const isExpanded = (size: PanelSize): boolean => size !== 'normal';

export function expandLabel(size: PanelSize, levels: 2 | 3): string {
  const next = nextSize(size, levels);
  if (next === 'normal') return 'Restore size';
  if (next === 'large') return 'Expand';
  return 'Fill the window';
}

export const CHAT_MIN_WIDTH = 320;
export const CHAT_MAX_WIDTH = 1100;
export const STAGE_MIN_WIDTH = 360;
export const WIDTH_STEP = 24;

export function clampChatWidth(width: number, windowWidth: number): number {
  const room = windowWidth - STAGE_MIN_WIDTH;
  const max = Math.max(CHAT_MIN_WIDTH, Math.min(CHAT_MAX_WIDTH, room));
  if (!Number.isFinite(width)) return CHAT_MIN_WIDTH;
  return Math.round(Math.min(max, Math.max(CHAT_MIN_WIDTH, width)));
}

export const widthStorageKey = (mode: UiMode): string => `crew.chat.width.${mode}`;

export function parseStoredWidth(raw: string | null): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= CHAT_MIN_WIDTH && n <= 4000 ? Math.round(n) : null;
}

export function nudgeWidth(
  width: number,
  key: string,
  shift: boolean,
  windowWidth: number,
): number | null {
  const step = shift ? WIDTH_STEP * 4 : WIDTH_STEP;
  if (key === 'ArrowLeft') return clampChatWidth(width + step, windowWidth);
  if (key === 'ArrowRight') return clampChatWidth(width - step, windowWidth);
  if (key === 'Home') return CHAT_MIN_WIDTH;
  if (key === 'End') return clampChatWidth(CHAT_MAX_WIDTH, windowWidth);
  return null;
}

export const EXPAND_HOTKEY = 'CommandOrControl+Shift+F';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function isExpandHotkey(e: KeyLike): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
}

export interface Expandable {
  id: string;
  isExpanded: () => boolean;
  toggle: () => void;
  /** Back to the normal size */
  restore: () => void;
  modal?: boolean;
}

export class ExpandStack {
  private readonly entries: Expandable[] = [];

  push(entry: Expandable): () => void {
    this.entries.push(entry);
    return () => {
      const at = this.entries.indexOf(entry);
      if (at >= 0) this.entries.splice(at, 1);
    };
  }

  get size(): number {
    return this.entries.length;
  }

  top(): Expandable | null {
    return this.entries.at(-1) ?? null;
  }

  toggleTop(): boolean {
    const top = this.top();
    if (!top) return false;
    top.toggle();
    return true;
  }

  escape(): boolean {
    const top = this.top();
    if (!top || !top.isExpanded()) return false;
    top.restore();
    return true;
  }
}
