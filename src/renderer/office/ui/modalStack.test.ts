import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTopModal, listenForPanelEscape, pushModal, tabTarget } from './modalStack';

describe('Tab inside a dialog', () => {
  const items = ['close', 'name', 'save'];
  it('leaves Tab to the browser while it stays between the ends', () => {
    expect(tabTarget(items, 'name', false)).toBeNull();
    expect(tabTarget(items, 'name', true)).toBeNull();
  });
  it('wraps at both ends', () => {
    expect(tabTarget(items, 'save', false)).toBe('close');
    expect(tabTarget(items, 'close', true)).toBe('save');
  });
  it('brings in a focus that is outside the dialog (or on the dialog itself)', () => {
    expect(tabTarget(items, null, false)).toBe('close');
    expect(tabTarget(items, null, true)).toBe('save');
    expect(tabTarget(items, 'elsewhere', false)).toBe('close');
  });
  it('has nothing to do for a dialog with nothing to focus', () => {
    expect(tabTarget([], null, false)).toBeNull();
  });
});

describe('the dialog that answers Escape', () => {
  it('is the newest open one, and the one below it again once it closes', () => {
    const welcome = Symbol('welcome');
    const preview = Symbol('preview');
    const leaveWelcome = pushModal(welcome);
    expect(isTopModal(welcome)).toBe(true);
    const leavePreview = pushModal(preview);
    expect(isTopModal(preview)).toBe(true);
    expect(isTopModal(welcome)).toBe(false);
    leavePreview();
    expect(isTopModal(welcome)).toBe(true);
    leaveWelcome();
    expect(isTopModal(welcome)).toBe(false);
  });

  it('keeps the order when a lower dialog closes first', () => {
    const a = Symbol('a');
    const b = Symbol('b');
    const leaveA = pushModal(a);
    const leaveB = pushModal(b);
    leaveA();
    expect(isTopModal(b)).toBe(true);
    leaveB();
  });

  it('forgets a dialog twice without harm', () => {
    const a = Symbol('a');
    const leave = pushModal(a);
    leave();
    leave();
    expect(isTopModal(a)).toBe(false);
  });
});

describe('Escape in a side panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('closes the panel, but only the dialog when one is open over it, and nothing when the key was used', () => {
    const listeners = new Set<(e: unknown) => void>();
    vi.stubGlobal('window', {
      addEventListener: (_: string, l: (e: unknown) => void) => listeners.add(l),
      removeEventListener: (_: string, l: (e: unknown) => void) => listeners.delete(l),
    });
    const press = (defaultPrevented = false) => {
      for (const l of [...listeners]) l({ key: 'Escape', defaultPrevented });
    };
    const close = vi.fn();
    const off = listenForPanelEscape(close);
    const leaveDialog = pushModal(Symbol('settings'));
    press();
    expect(close).not.toHaveBeenCalled();
    leaveDialog();
    press(true);
    expect(close).not.toHaveBeenCalled();
    press();
    expect(close).toHaveBeenCalledTimes(1);
    off();
    expect(listeners.size).toBe(0);
  });

  it('is what every side panel with its own Escape uses', () => {
    for (const file of [
      'WorkflowPanel.tsx',
      'roomStyle/RoomStylePanel.tsx',
      'rooms/NotesPanel.tsx',
      'screens/TaskInboxPanel.tsx',
    ]) {
      const text = readFileSync(join(__dirname, file), 'utf8');
      expect(text, file).toContain('usePanelEscape(');
      expect(text, file).not.toContain("window.addEventListener('keydown'");
    }
  });
});
