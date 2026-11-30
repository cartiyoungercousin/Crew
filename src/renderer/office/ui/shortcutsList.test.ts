import { describe, expect, it } from 'vitest';
import type { HotkeyStatus } from '@shared/hotkeys';
import {
  globalShortcutRows,
  inCrewShortcutRows,
  isTextEntry,
  opensShortcuts,
} from './shortcutsList';

const key = (k: string, extra: Record<string, boolean> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  defaultPrevented: false,
  ...extra,
});

describe('opensShortcuts', () => {
  it('opens on a bare "?"', () => {
    expect(opensShortcuts(key('?'), { tagName: 'BODY' })).toBe(true);
    expect(opensShortcuts(key('?'), null)).toBe(true);
  });
  it('does not fire while typing', () => {
    expect(opensShortcuts(key('?'), { tagName: 'INPUT' })).toBe(false);
    expect(opensShortcuts(key('?'), { tagName: 'textarea' })).toBe(false);
    expect(opensShortcuts(key('?'), { tagName: 'DIV', isContentEditable: true })).toBe(false);
    expect(isTextEntry({ tagName: 'BUTTON' })).toBe(false);
  });
  it('ignores other keys, modifiers and handled events', () => {
    expect(opensShortcuts(key('/'), null)).toBe(false);
    expect(opensShortcuts(key('?', { ctrlKey: true }), null)).toBe(false);
    expect(opensShortcuts(key('?', { metaKey: true }), null)).toBe(false);
    expect(opensShortcuts(key('?', { defaultPrevented: true }), null)).toBe(false);
  });
});

describe('rows', () => {
  const status = (id: HotkeyStatus['id'], registered: boolean): HotkeyStatus => ({
    id,
    accelerator: 'CommandOrControl+Alt+O',
    registered,
    defaultAccelerator: 'CommandOrControl+Alt+O',
    alternatives: [],
  });
  it('maps global hotkeys and flags a taken one', () => {
    const rows = globalShortcutRows([status('overlay', true), status('mute', false)], false);
    expect(rows[0]).toEqual({ keys: 'Ctrl+Alt+O', what: 'Desk buddies' });
    expect(rows[1]).toMatchObject({ what: 'Mute', note: 'taken by another app' });
    expect(globalShortcutRows([status('overlay', true)], false, true)[0]!.what).toBe(
      'Status strip',
    );
    expect(globalShortcutRows(undefined, false)).toEqual([]);
  });
  it('writes the Mac glyphs on a Mac and includes the talk key', () => {
    const rows = inCrewShortcutRows('Backquote', true);
    expect(rows[0]!.keys).toBe('⌘K');
    expect(rows.some((r) => r.keys.includes('backquote'))).toBe(true);
    expect(inCrewShortcutRows('KeyT', false)[0]!.keys).toBe('Ctrl+K');
  });
});
