import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SETTING_DEFAULTS,
  type SetSettingResult,
  type SettingKey,
  type SettingsValues,
} from '@shared/settings';
import { SettingsStore } from './settingsStore';

let broadcast: (settings: SettingsValues) => void;
let getSettings: ReturnType<typeof vi.fn>;
let setSetting: ReturnType<typeof vi.fn>;

beforeEach(() => {
  getSettings = vi.fn(() => Promise.resolve({ ...SETTING_DEFAULTS }));
  setSetting = vi.fn((): Promise<SetSettingResult> =>
    Promise.resolve({ ok: true, settings: { ...SETTING_DEFAULTS } }),
  );
  vi.stubGlobal('window', {
    crew: {
      getSettings,
      setSetting,
      onSettingsChanged: (listener: (s: SettingsValues) => void) => {
        broadcast = listener;
        return () => undefined;
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('SettingsStore', () => {
  it('has the defaults before anything is fetched', () => {
    const store = new SettingsStore();
    expect(store.getAll()).toEqual(SETTING_DEFAULTS);
    expect(store.get('audio.music')).toBe(0.53);
  });

  it('loads the stored settings once and starts only once', async () => {
    getSettings.mockResolvedValue({ ...SETTING_DEFAULTS, 'audio.music': 0.7 });
    const store = new SettingsStore();
    const react = vi.fn();
    store.subscribe(react);
    store.start();
    store.start();
    await flush();
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(store.get('audio.music')).toBe(0.7);
    expect(react).toHaveBeenCalledTimes(1);
  });

  it('a broadcast wins over a slower initial fetch', async () => {
    let resolveFetch: (s: SettingsValues) => void = () => undefined;
    getSettings.mockReturnValue(new Promise<SettingsValues>((r) => (resolveFetch = r)));
    const store = new SettingsStore();
    store.start();
    broadcast({ ...SETTING_DEFAULTS, 'audio.sfx': 0.9 });
    resolveFetch({ ...SETTING_DEFAULTS, 'audio.sfx': 0.1 }); // older snapshot
    await flush();
    expect(store.get('audio.sfx')).toBe(0.9);
  });

  it('gives a new snapshot object per change and none when nothing changed', () => {
    const store = new SettingsStore();
    store.start();
    const before = store.getSnapshot();
    const react = vi.fn();
    store.subscribe(react);
    broadcast({ ...SETTING_DEFAULTS });
    expect(store.getSnapshot()).toBe(before);
    expect(react).not.toHaveBeenCalled();
    broadcast({ ...SETTING_DEFAULTS, 'audio.muted': true });
    expect(store.getSnapshot()).not.toBe(before);
    expect(react).toHaveBeenCalledTimes(1);
  });

  it('calls immediate subscribers with every new value set', () => {
    const store = new SettingsStore();
    store.start();
    const seen: boolean[] = [];
    const off = store.subscribeChanges((s) => seen.push(s['audio.muted']));
    broadcast({ ...SETTING_DEFAULTS, 'audio.muted': true });
    off();
    broadcast({ ...SETTING_DEFAULTS, 'audio.muted': false });
    expect(seen).toEqual([true]);
  });

  it('set() shows the value at once and sends it to main', async () => {
    const store = new SettingsStore();
    const react = vi.fn();
    store.subscribe(react);
    const pending = store.set('audio.music', 0.5);
    expect(store.get('audio.music')).toBe(0.5);
    expect(react).toHaveBeenCalledTimes(1);
    expect(await pending).toMatchObject({ ok: true });
    expect(setSetting).toHaveBeenCalledWith('audio.music', 0.5);
  });

  it('a broadcast for an earlier step of a drag does not move the setting back while a later step is on its way', async () => {
    const answers: ((r: SetSettingResult) => void)[] = [];
    setSetting.mockImplementation(() => new Promise<SetSettingResult>((r) => answers.push(r)));
    const store = new SettingsStore();
    store.start();
    const first = store.set('audio.music', 0.1);
    const second = store.set('audio.music', 0.2);
    const seen: number[] = [];
    store.subscribe(() => seen.push(store.get('audio.music')));
    // main applied the first step and says so
    broadcast({ ...SETTING_DEFAULTS, 'audio.music': 0.1 });
    expect(store.get('audio.music')).toBe(0.2);
    expect(seen).toEqual([]);
    answers[0]!({ ok: true, settings: { ...SETTING_DEFAULTS, 'audio.music': 0.1 } });
    await first;
    broadcast({ ...SETTING_DEFAULTS, 'audio.music': 0.2 });
    answers[1]!({ ok: true, settings: { ...SETTING_DEFAULTS, 'audio.music': 0.2 } });
    await second;
    expect(store.get('audio.music')).toBe(0.2);
    // once nothing is pending, main's word is taken again (another window changed it)
    broadcast({ ...SETTING_DEFAULTS, 'audio.music': 0.9 });
    expect(store.get('audio.music')).toBe(0.9);
  });

  it('set() rolls back when main refuses', async () => {
    setSetting.mockResolvedValue({ ok: false, error: 'Invalid value for audio.music.' });
    const store = new SettingsStore();
    const result = await store.set('audio.music', 0.5);
    expect(result).toMatchObject({ ok: false });
    expect(store.get('audio.music')).toBe(0.53);
  });

  it('set() rolls back when the call itself fails', async () => {
    setSetting.mockRejectedValue(new Error('ipc down'));
    const store = new SettingsStore();
    const key: SettingKey = 'audio.muted';
    expect(await store.set(key, true)).toEqual({ ok: false, error: 'ipc down' });
    expect(store.get(key)).toBe(false);
  });
});
