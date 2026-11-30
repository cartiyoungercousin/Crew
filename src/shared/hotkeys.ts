import {
  FOCUS_HOTKEY,
  FOCUS_HOTKEY_MAC,
  HOUSE_HOTKEY,
  MUTE_HOTKEY,
  MUTE_HOTKEY_MAC,
  OVERLAY_HOTKEY,
  QUICK_CHAT_HOTKEY,
} from './constants';

import { HOUSE_ENABLED } from './features';

// True on macOS, in main (process.platform) and in a page (navigator.platform; pages have no
// process)
const onMac = (): boolean => {
  const platform = (globalThis as { process?: { platform?: unknown } }).process?.platform;
  if (typeof platform === 'string') return platform === 'darwin';
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
};
const MAC = onMac();

export const HOTKEY_IDS = ['overlay', 'mute', 'focus', 'house', 'quickchat'] as const;
export type HotkeyId = (typeof HOTKEY_IDS)[number];

export const ACTIVE_HOTKEY_IDS: readonly HotkeyId[] = HOTKEY_IDS.filter(
  (id) => id !== 'house' || HOUSE_ENABLED,
);

export interface HotkeyDef {
  id: HotkeyId;
  label: string;
  hint: string;
  defaultAccelerator: string;
}

export const HOTKEY_DEFS: Readonly<Record<HotkeyId, HotkeyDef>> = {
  overlay: {
    id: 'overlay',
    label: 'Desk buddies',
    hint: 'Shows or hides the little characters on your desktop, from any app.',
    defaultAccelerator: OVERLAY_HOTKEY,
  },
  mute: {
    id: 'mute',
    label: 'Mute',
    hint: 'Mutes or unmutes all of Crew’s sound, from any app.',
    defaultAccelerator: MAC ? MUTE_HOTKEY_MAC : MUTE_HOTKEY,
  },
  focus: {
    id: 'focus',
    label: 'Focus mode',
    hint: 'Dims everyone except the agents that need you or hit an error.',
    defaultAccelerator: MAC ? FOCUS_HOTKEY_MAC : FOCUS_HOTKEY,
  },
  house: {
    id: 'house',
    label: 'Crew House',
    hint: 'Switches this window between monitoring mode and Crew House (your home).',
    defaultAccelerator: HOUSE_HOTKEY,
  },
  quickchat: {
    id: 'quickchat',
    label: 'Quick chat',
    hint: 'Opens a small bar anywhere on your desktop to message an agent.',
    defaultAccelerator: QUICK_CHAT_HOTKEY,
  },
};

export interface HotkeyStatus {
  id: HotkeyId;
  accelerator: string;
  /** False when another app owns the combination (or the OS refused it) */
  registered: boolean;
  defaultAccelerator: string;
  // combinations to try when this one is taken, none of them in use by another of Crew's shortcuts.
  alternatives: string[];
}

const MODIFIER_ORDER = ['CommandOrControl', 'Control', 'Command', 'Super', 'Alt', 'Shift'] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

const MODIFIER_ALIASES: Readonly<Record<string, Modifier>> = {
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  control: 'Control',
  ctrl: 'Control',
  command: 'Command',
  cmd: 'Command',
  super: 'Super',
  meta: 'Super',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
};

// The keys a global shortcut may end in: letters, digits, F1 to F24 and a few named keys.
const NAMED_KEYS = [
  'Space',
  'Tab',
  'Enter',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];
function canonicalKey(raw: string): string | null {
  if (/^[a-z0-9]$/i.test(raw)) return raw.toUpperCase();
  const f = /^f([1-9]|1[0-9]|2[0-4])$/i.exec(raw);
  if (f) return `F${f[1]}`;
  const named = NAMED_KEYS.find((k) => k.toLowerCase() === raw.toLowerCase());
  return named ?? null;
}

export function normalizeAccelerator(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 60) return null;
  const parts = raw.split('+').map((p) => p.trim());
  if (parts.some((p) => p === '')) return null;
  const mods = new Set<Modifier>();
  let key: string | null = null;
  for (const part of parts) {
    const mod = MODIFIER_ALIASES[part.toLowerCase()];
    if (mod) {
      mods.add(mod);
      continue;
    }
    if (key !== null) return null;
    key = canonicalKey(part);
    if (key === null) return null;
  }
  if (key === null) return null;
  const strong = [...mods].some((m) => m !== 'Shift');
  if (!strong) return null;
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join('+');
}

export interface KeyEventLike {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  code: string;
}

export function acceleratorFromKeyEvent(e: KeyEventLike, mac: boolean): string | null {
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code;
  else if (NAMED_KEYS.includes(e.code)) key = e.code;
  if (key === null) return null;
  const parts: string[] = [];
  // Ctrl on Windows and Linux, Cmd on a Mac: the portable spelling
  if (mac ? e.metaKey : e.ctrlKey) parts.push('CommandOrControl');
  if (mac && e.ctrlKey) parts.push('Control');
  if (!mac && e.metaKey) parts.push('Super');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  return normalizeAccelerator([...parts, key].join('+'));
}

// Where a combination's key is: the last part.
const keyOf = (accelerator: string): string => accelerator.split('+').pop() ?? '';

export function alternativesFor(accelerator: string, taken: readonly string[]): string[] {
  const key = keyOf(accelerator);
  const candidates = [
    `CommandOrControl+Alt+Shift+${key}`,
    `CommandOrControl+Shift+${key}`,
    `CommandOrControl+Alt+${key === 'M' ? 'N' : key === 'O' ? 'P' : 'J'}`,
  ];
  const used = new Set(taken.map((t) => normalizeAccelerator(t) ?? t));
  return candidates
    .map((c) => normalizeAccelerator(c))
    .filter(
      (c): c is string => c !== null && c !== normalizeAccelerator(accelerator) && !used.has(c),
    );
}

/** the user's saved bindings: an object of known ids to valid shortcuts, no two the same */
export function isHotkeyBindings(v: unknown): v is Partial<Record<HotkeyId, string>> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  const seen = new Set<string>();
  for (const [id, accelerator] of entries) {
    if (!(HOTKEY_IDS as readonly string[]).includes(id)) return false;
    if (typeof accelerator !== 'string') return false;
    const n = normalizeAccelerator(accelerator);
    if (n === null || n !== accelerator || seen.has(n)) return false;
    seen.add(n);
  }
  return true;
}

/** True when two combinations are the same shortcut */
export function sameAccelerator(a: string, b: string): boolean {
  return (normalizeAccelerator(a) ?? a) === (normalizeAccelerator(b) ?? b);
}
