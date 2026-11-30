import { describe, expect, it } from 'vitest';
import {
  HOTKEY_DEFS,
  HOTKEY_IDS,
  acceleratorFromKeyEvent,
  alternativesFor,
  isHotkeyBindings,
  normalizeAccelerator,
} from './hotkeys';

const press = (
  code: string,
  mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>>,
) => ({
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  code,
  ...mods,
});

describe('normalizeAccelerator', () => {
  it('writes modifiers in a fixed order with an upper-case key', () => {
    expect(normalizeAccelerator('shift+alt+ctrl+m')).toBe('Control+Alt+Shift+M');
    expect(normalizeAccelerator('CmdOrCtrl+Alt+f9')).toBe('CommandOrControl+Alt+F9');
  });

  it('needs one key and a modifier that is not only Shift', () => {
    for (const bad of ['', 'M', 'Shift+M', 'Ctrl+Alt', 'Ctrl+A+B', 'Ctrl++M', 'Ctrl+Nope']) {
      expect(normalizeAccelerator(bad)).toBeNull();
    }
  });
});

describe('acceleratorFromKeyEvent', () => {
  it('spells Ctrl+Alt+Shift+M on Windows and Cmd+Alt+M on a Mac', () => {
    expect(
      acceleratorFromKeyEvent(
        press('KeyM', { ctrlKey: true, altKey: true, shiftKey: true }),
        false,
      ),
    ).toBe('CommandOrControl+Alt+Shift+M');
    expect(acceleratorFromKeyEvent(press('KeyM', { metaKey: true, altKey: true }), true)).toBe(
      'CommandOrControl+Alt+M',
    );
  });

  it('is null until there is a real key and a modifier', () => {
    expect(acceleratorFromKeyEvent(press('ControlLeft', { ctrlKey: true }), false)).toBeNull();
    expect(acceleratorFromKeyEvent(press('KeyM', {}), false)).toBeNull();
    expect(acceleratorFromKeyEvent(press('KeyM', { shiftKey: true }), false)).toBeNull();
  });
});

describe('alternativesFor', () => {
  it('offers combinations that are valid and not already used by Crew', () => {
    const taken = HOTKEY_IDS.map((id) => HOTKEY_DEFS[id].defaultAccelerator);
    const alts = alternativesFor(HOTKEY_DEFS.mute.defaultAccelerator, taken);
    expect(alts.length).toBeGreaterThan(0);
    for (const a of alts) {
      expect(normalizeAccelerator(a)).toBe(a);
      expect(taken).not.toContain(a);
    }
  });
});

describe('isHotkeyBindings', () => {
  it('accepts known ids with valid, distinct shortcuts', () => {
    expect(isHotkeyBindings({})).toBe(true);
    expect(isHotkeyBindings({ mute: 'CommandOrControl+Alt+Shift+M' })).toBe(true);
  });

  it('rejects unknown ids, bad shortcuts, duplicates and non-objects', () => {
    expect(isHotkeyBindings({ nope: 'CommandOrControl+Alt+M' })).toBe(false);
    expect(isHotkeyBindings({ mute: 'M' })).toBe(false);
    expect(isHotkeyBindings({ mute: 'alt+ctrl+m' })).toBe(false); // not in the written form
    expect(
      isHotkeyBindings({
        mute: 'CommandOrControl+Alt+Shift+M',
        focus: 'CommandOrControl+Alt+Shift+M',
      }),
    ).toBe(false);
    expect(isHotkeyBindings(null)).toBe(false);
    expect(isHotkeyBindings([])).toBe(false);
  });
});
