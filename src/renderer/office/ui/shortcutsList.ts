import { ACTIVE_HOTKEY_IDS, HOTKEY_DEFS, type HotkeyStatus } from '@shared/hotkeys';
import { formatAccelerator } from '../../shared/copy';
import { keyLabel } from './hotkeys';

export interface ShortcutRow {
  keys: string;
  what: string;
  note?: string;
}

export function globalShortcutRows(
  hotkeys: readonly HotkeyStatus[] | undefined,
  mac: boolean,
  proMode = false,
): ShortcutRow[] {
  const byId = new Map((hotkeys ?? []).map((h) => [h.id, h]));
  const rows: ShortcutRow[] = [];
  for (const id of ACTIVE_HOTKEY_IDS) {
    const status = byId.get(id);
    if (!status) continue;
    const label = proMode && id === 'overlay' ? 'Status strip' : HOTKEY_DEFS[id].label;
    rows.push({
      keys: formatAccelerator(status.accelerator, mac),
      what: label,
      ...(status.registered ? {} : { note: 'taken by another app' }),
    });
  }
  return rows;
}

export function inCrewShortcutRows(pttKeyCode: string, mac: boolean): ShortcutRow[] {
  const mod = mac ? '⌘' : 'Ctrl';
  const shift = mac ? '⇧' : 'Shift';
  const alt = mac ? '⌥' : 'Alt';
  const join = (...parts: string[]): string => (mac ? parts.join('') : parts.join('+'));
  return [
    { keys: join(mod, 'K'), what: 'Open the command palette' },
    { keys: join(mod, shift, 'P'), what: 'Open the command palette (Professional mode)' },
    { keys: join(mod, 'N'), what: 'Start a new project' },
    { keys: join(mod, shift, 'D'), what: 'Switch between the office and the Dashboard' },
    { keys: join(mod, shift, 'B'), what: 'Open the Board' },
    { keys: join(mod, shift, 'A'), what: 'Open Chats' },
    { keys: join(alt, '←') + ' / ' + join(alt, '→'), what: 'Back and forward' },
    { keys: 'Esc', what: 'Close the panel or window in front' },
    { keys: '← / →', what: 'Move between the Dashboard tabs (with a tab selected)' },
    { keys: keyLabel(pttKeyCode), what: 'Hold to talk, while a chat is open' },
    { keys: '?', what: 'Show this list' },
  ];
}

/** Minimal shape of the focused element, so the rule can be tested without a DOM */
export interface FocusLike {
  tagName?: string;
  isContentEditable?: boolean;
}

// True when typing there would put a character in a text field.
export function isTextEntry(el: FocusLike | null | undefined): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

export function opensShortcuts(
  e: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    defaultPrevented: boolean;
  },
  focused: FocusLike | null | undefined,
): boolean {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false;
  return !isTextEntry(focused);
}
