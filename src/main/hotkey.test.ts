import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOUSE_HOTKEY, MUTE_HOTKEY, OVERLAY_HOTKEY, QUICK_CHAT_HOTKEY } from '@shared/constants';
import {
  ACTIVE_HOTKEY_IDS,
  HOTKEY_DEFS,
  HOTKEY_IDS,
  type HotkeyId,
  type HotkeyStatus,
} from '@shared/hotkeys';
import { HOUSE_ENABLED } from '@shared/features';
import { SETTING_DEFAULTS } from '@shared/settings';

const register = vi.fn<(accelerator: string, callback: () => void) => boolean>(() => true);
const unregister = vi.fn<(accelerator: string) => void>();
vi.mock('electron', () => ({
  globalShortcut: {
    register: (a: string, cb: () => void) => register(a, cb),
    unregister: (a: string) => unregister(a),
    unregisterAll: vi.fn(),
  },
}));

const logLines: string[] = [];
vi.mock('./log', () => ({
  log: (...a: unknown[]) => logLines.push(a.join(' ')),
  logError: (...a: unknown[]) => logLines.push(a.join(' ')),
}));

import { SettingsService } from './settings';
import { HotkeyManager, toggleMute } from './hotkey';

beforeEach(() => {
  register.mockReset();
  register.mockImplementation(() => true);
  unregister.mockClear();
  logLines.length = 0;
});

function make(settings = new SettingsService(null)) {
  const actions = Object.fromEntries(HOTKEY_IDS.map((id) => [id, vi.fn<() => void>()])) as Record<
    HotkeyId,
    ReturnType<typeof vi.fn<() => void>>
  >;
  const seen: HotkeyStatus[][] = [];
  const manager = new HotkeyManager(settings, actions, (s) => seen.push(s));
  return { manager, actions, seen, settings };
}

describe('the default shortcuts', () => {
  it('are Ctrl+Alt+O / M / F / H / Space (Cmd on a Mac) and never clash', () => {
    expect(MUTE_HOTKEY).toBe('CommandOrControl+Alt+M');
    expect(QUICK_CHAT_HOTKEY).toBe('CommandOrControl+Alt+Shift+Space');
    expect(new Set([HOUSE_HOTKEY, MUTE_HOTKEY, OVERLAY_HOTKEY, QUICK_CHAT_HOTKEY]).size).toBe(4);
    expect(new Set(HOTKEY_IDS.map((id) => HOTKEY_DEFS[id].defaultAccelerator)).size).toBe(
      HOTKEY_IDS.length,
    );
  });

  it('all register at start and run their own action when pressed', () => {
    const { manager, actions, seen } = make();
    manager.registerAll();
    expect(register).toHaveBeenCalledTimes(ACTIVE_HOTKEY_IDS.length);
    expect(seen.at(-1)!.every((s) => s.registered)).toBe(true);
    for (const [accelerator, callback] of register.mock.calls) {
      callback();
      const id = seen.at(-1)!.find((s) => s.accelerator === accelerator)!.id;
      expect(actions[id]).toHaveBeenCalledTimes(1);
    }
  });
});

describe('a shortcut another app holds', () => {
  it('is reported as not registered, with alternatives, and is not an error', () => {
    register.mockImplementation((a) => a !== MUTE_HOTKEY);
    const { manager, seen } = make();
    manager.registerAll();
    const mute = seen.at(-1)!.find((s) => s.id === 'mute')!;
    expect(mute.registered).toBe(false);
    expect(mute.accelerator).toBe(MUTE_HOTKEY);
    expect(mute.alternatives.length).toBeGreaterThan(0);
    expect(mute.alternatives).not.toContain(MUTE_HOTKEY);
    expect(seen.at(-1)!.filter((s) => s.registered)).toHaveLength(ACTIVE_HOTKEY_IDS.length - 1);
  });

  it('logs one line when it fails and nothing more for retries that change nothing', () => {
    register.mockImplementation((a) => a !== MUTE_HOTKEY);
    const { manager } = make();
    manager.registerAll();
    const afterStart = logLines.filter((l) => l.includes(MUTE_HOTKEY)).length;
    expect(afterStart).toBe(1);
    manager.retry();
    manager.retry();
    manager.retry();
    expect(logLines.filter((l) => l.includes(MUTE_HOTKEY))).toHaveLength(1);
  });

  it('recovers on retry once the other app lets go, and tells the window', () => {
    let taken = true;
    register.mockImplementation((a) => !(taken && a === OVERLAY_HOTKEY));
    const { manager, seen } = make();
    manager.registerAll();
    expect(seen.at(-1)!.find((s) => s.id === 'overlay')!.registered).toBe(false);
    taken = false;
    manager.retry();
    expect(seen.at(-1)!.find((s) => s.id === 'overlay')!.registered).toBe(true);
  });

  it('survives a registration that throws', () => {
    register.mockImplementation(() => {
      throw new Error('boom');
    });
    const { manager, seen } = make();
    expect(() => manager.registerAll()).not.toThrow();
    expect(seen.at(-1)!.every((s) => !s.registered)).toBe(true);
  });
});

describe('moving a shortcut', () => {
  it('registers the new combination, releases the old one and saves it', () => {
    const { manager, settings } = make();
    manager.registerAll();
    const result = manager.rebind('mute', 'CommandOrControl+Alt+Shift+M');
    expect(result).toEqual({ ok: true });
    expect(unregister).toHaveBeenCalledWith(MUTE_HOTKEY);
    expect(settings.getAll()['hotkeys.bindings']).toEqual({ mute: 'CommandOrControl+Alt+Shift+M' });
    expect(manager.statuses().find((s) => s.id === 'mute')!.accelerator).toBe(
      'CommandOrControl+Alt+Shift+M',
    );
  });

  it('keeps everything as it was when the new combination is taken too', () => {
    const { manager, settings } = make();
    manager.registerAll();
    register.mockImplementation((a) => a !== 'CommandOrControl+Alt+Shift+M');
    const result = manager.rebind('mute', 'CommandOrControl+Alt+Shift+M');
    expect(result.ok).toBe(false);
    expect(unregister).not.toHaveBeenCalled();
    expect(settings.getAll()['hotkeys.bindings']).toEqual({});
    expect(manager.statuses().find((s) => s.id === 'mute')!.accelerator).toBe(MUTE_HOTKEY);
  });

  it('refuses a combination another Crew shortcut uses, and anything that is not a shortcut', () => {
    const { manager } = make();
    manager.registerAll();
    expect(manager.rebind('mute', OVERLAY_HOTKEY)).toMatchObject({ ok: false });
    expect(manager.rebind('mute', 'M')).toMatchObject({ ok: false });
    expect(manager.rebind('mute', 'Shift+M')).toMatchObject({ ok: false });
    expect(manager.rebind('mute', 'Ctrl+Alt')).toMatchObject({ ok: false });
  });

  it('goes back to the default with null and drops the saved binding', () => {
    const { manager, settings } = make();
    manager.registerAll();
    manager.rebind('mute', 'CommandOrControl+Alt+Shift+M');
    expect(manager.rebind('mute', null)).toEqual({ ok: true });
    expect(settings.getAll()['hotkeys.bindings']).toEqual({});
  });

  it('starts from the saved binding next launch', () => {
    const settings = new SettingsService(null);
    settings.set('hotkeys.bindings', { overlay: 'CommandOrControl+Alt+Shift+O' });
    const { manager } = make(settings);
    manager.registerAll();
    expect(register).toHaveBeenCalledWith('CommandOrControl+Alt+Shift+O', expect.any(Function));
    expect(register).not.toHaveBeenCalledWith(OVERLAY_HOTKEY, expect.any(Function));
  });
});

describe('the quick-chat shortcut', () => {
  it('is registered by default as Ctrl+Alt+Shift+Space, and pressing it runs the quick-chat action', () => {
    const { manager, actions, seen } = make();
    manager.registerAll();
    const call = register.mock.calls.find(([a]) => a === QUICK_CHAT_HOTKEY);
    expect(call).toBeDefined();
    call![1]();
    expect(actions.quickchat).toHaveBeenCalledTimes(1);
    for (const [id, action] of Object.entries(actions)) {
      if (id !== 'quickchat') expect(action).not.toHaveBeenCalled();
    }
    expect(seen.at(-1)!.find((s) => s.id === 'quickchat')).toMatchObject({
      accelerator: QUICK_CHAT_HOTKEY,
      registered: true,
      defaultAccelerator: QUICK_CHAT_HOTKEY,
    });
  });

  it('can be rebound to another combination, which then opens the bar instead', () => {
    const { manager, actions, settings } = make();
    manager.registerAll();
    expect(manager.rebind('quickchat', 'CommandOrControl+Shift+Space')).toEqual({ ok: true });
    expect(unregister).toHaveBeenCalledWith(QUICK_CHAT_HOTKEY);
    expect(settings.getAll()['hotkeys.bindings']).toEqual({
      quickchat: 'CommandOrControl+Shift+Space',
    });
    const call = register.mock.calls.find(([a]) => a === 'CommandOrControl+Shift+Space');
    call![1]();
    expect(actions.quickchat).toHaveBeenCalledTimes(1);
    expect(manager.rebind('quickchat', null)).toEqual({ ok: true });
    expect(settings.getAll()['hotkeys.bindings']).toEqual({});
  });

  it('is reported as taken (with alternatives) when another app holds Ctrl+Alt+Shift+Space', () => {
    register.mockImplementation((a) => a !== QUICK_CHAT_HOTKEY);
    const { manager, seen } = make();
    manager.registerAll();
    const status = seen.at(-1)!.find((s) => s.id === 'quickchat')!;
    expect(status.registered).toBe(false);
    expect(status.alternatives.length).toBeGreaterThan(0);
    expect(status.alternatives).not.toContain(QUICK_CHAT_HOTKEY);
    // the others still work
    expect(seen.at(-1)!.filter((s) => s.registered)).toHaveLength(ACTIVE_HOTKEY_IDS.length - 1);
  });

  it('refuses a combination another Crew shortcut already uses', () => {
    const { manager } = make();
    manager.registerAll();
    expect(manager.rebind('quickchat', OVERLAY_HOTKEY)).toMatchObject({ ok: false });
    expect(manager.rebind('mute', QUICK_CHAT_HOTKEY)).toMatchObject({ ok: false });
  });

  it('starts from the saved binding next launch', () => {
    const settings = new SettingsService(null);
    settings.set('hotkeys.bindings', { quickchat: 'CommandOrControl+Alt+J' });
    const { manager } = make(settings);
    manager.registerAll();
    expect(register).toHaveBeenCalledWith('CommandOrControl+Alt+J', expect.any(Function));
    expect(register).not.toHaveBeenCalledWith(QUICK_CHAT_HOTKEY, expect.any(Function));
  });
});

describe('the Crew House switch', () => {
  it('follows HOUSE_ENABLED: on, its shortcut is taken and shown; off, it is neither taken, shown nor rebindable', () => {
    const { manager, seen } = make();
    manager.registerAll();
    if (HOUSE_ENABLED) {
      expect(ACTIVE_HOTKEY_IDS).toContain('house');
      expect(register).toHaveBeenCalledWith(HOUSE_HOTKEY, expect.any(Function));
      expect(seen.at(-1)!.map((s) => s.id)).toContain('house');
      return;
    }
    expect(ACTIVE_HOTKEY_IDS).not.toContain('house');
    expect(register).not.toHaveBeenCalledWith(HOUSE_HOTKEY, expect.any(Function));
    expect(seen.at(-1)!.map((s) => s.id)).not.toContain('house');
    expect(manager.rebind('house', 'CommandOrControl+Alt+Shift+H').ok).toBe(false);
    expect(register).not.toHaveBeenCalledWith('CommandOrControl+Alt+Shift+H', expect.any(Function));
  });
});

describe('the mute action', () => {
  it('toggleMute flips audio.muted and leaves the other settings alone', () => {
    const settings = new SettingsService(null);
    settings.set('audio.music', 0.6);
    expect(settings.getAll()['audio.muted']).toBe(SETTING_DEFAULTS['audio.muted']);
    expect(toggleMute(settings)).toBe(true);
    expect(toggleMute(settings)).toBe(false);
    expect(settings.getAll()['audio.music']).toBe(0.6);
  });
});
