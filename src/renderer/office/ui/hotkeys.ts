// Push-to-talk key capture, as pure functions: what a pressed key is called, and whether it may be
// the talk key

import { PTT_FORBIDDEN_KEYS, validateSetting } from '@shared/settings';

export function keyLabel(code: string): string {
  if (code === 'Backquote') return '` (backquote)';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

export type KeyCapture =
  | { kind: 'cancel' }
  // A key that may be the talk key.
  | { kind: 'set'; code: string }
  // A key that may not, with a sentence to show.
  | { kind: 'refused'; message: string };

// What a key press means while the row is waiting for "Press a key".
export function captureTalkKey(code: string): KeyCapture {
  if (code === 'Escape') return { kind: 'cancel' };
  if (PTT_FORBIDDEN_KEYS.includes(code) || !validateSetting('voice.pttHotkey', code).ok) {
    return { kind: 'refused', message: `${keyLabel(code)} cannot be used as the talk key.` };
  }
  return { kind: 'set', code };
}
