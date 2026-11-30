import { describe, expect, it } from 'vitest';
import { captureTalkKey, keyLabel } from './hotkeys';

describe('keyLabel', () => {
  it('names keys the way a person says them', () => {
    expect(keyLabel('Backquote')).toBe('` (backquote)');
    expect(keyLabel('KeyV')).toBe('V');
    expect(keyLabel('Digit7')).toBe('7');
    expect(keyLabel('F9')).toBe('F9');
    expect(keyLabel('Space')).toBe('Space');
  });
});

describe('captureTalkKey', () => {
  it('takes letters, digits, function keys and the backquote', () => {
    for (const code of ['KeyV', 'Digit1', 'F9', 'Backquote', 'Space']) {
      expect(captureTalkKey(code), code).toEqual({ kind: 'set', code });
    }
  });

  it('treats Escape as cancel, so the old key stays', () => {
    expect(captureTalkKey('Escape')).toEqual({ kind: 'cancel' });
  });

  it('refuses the keys needed for typing and moving around, with a sentence', () => {
    for (const code of ['Enter', 'Tab', 'Backspace', 'Delete']) {
      const result = captureTalkKey(code);
      expect(result.kind, code).toBe('refused');
      expect(result).toMatchObject({ message: `${code} cannot be used as the talk key.` });
    }
  });

  it('refuses a code the settings validator would refuse', () => {
    expect(captureTalkKey('')).toMatchObject({ kind: 'refused' });
    expect(captureTalkKey('has space')).toMatchObject({ kind: 'refused' });
  });
});

describe('the global shortcuts', () => {
  it('never share a key combination (overlay, mute, focus mode)', async () => {
    const { FOCUS_HOTKEY, MUTE_HOTKEY, OVERLAY_HOTKEY } = await import('@shared/constants');
    const all = [OVERLAY_HOTKEY, MUTE_HOTKEY, FOCUS_HOTKEY].map((k) => k.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });
});
