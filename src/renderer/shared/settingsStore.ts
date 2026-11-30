import {
  SETTING_DEFAULTS,
  type SetSettingResult,
  type SettingKey,
  type SettingsValues,
} from '@shared/settings';

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return a === b;
}

function changedKeys(a: SettingsValues, b: SettingsValues): SettingKey[] {
  return (Object.keys(b) as SettingKey[]).filter((key) => !sameValue(a[key], b[key]));
}

export class SettingsStore {
  private values: SettingsValues = { ...SETTING_DEFAULTS };
  private readonly reactListeners = new Set<() => void>();
  private readonly immediate = new Set<(settings: SettingsValues) => void>();
  private started = false;
  private gotBroadcast = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    window.crew.onSettingsChanged((settings) => {
      this.gotBroadcast = true;
      this.replace(settings);
    });
    void window.crew
      .getSettings()
      .then((settings) => {
        if (!this.gotBroadcast) this.replace(settings); // a broadcast is always newer
      })
      .catch((error) => console.error('[crew] getSettings failed', error));
  }

  /** Settings this window has sent to main that main has not answered yet, and how many of each */
  private readonly inflight = new Map<SettingKey, number>();

  private replace(incoming: SettingsValues): void {
    let next = incoming;
    for (const key of this.inflight.keys()) {
      if (next[key] !== this.values[key]) next = { ...next, [key]: this.values[key] };
    }
    if (changedKeys(this.values, next).length === 0) return;
    this.values = { ...next }; // new object: useSyncExternalStore needs a new snapshot
    this.notify();
  }

  private notify(): void {
    for (const listener of this.immediate) listener(this.values);
    for (const listener of this.reactListeners) listener();
  }

  get<K extends SettingKey>(key: K): SettingsValues[K] {
    return this.values[key];
  }

  getAll(): SettingsValues {
    return this.values;
  }

  getSnapshot = (): SettingsValues => this.values;

  subscribe = (listener: () => void): (() => void) => {
    this.reactListeners.add(listener);
    return () => this.reactListeners.delete(listener);
  };

  subscribeChanges(listener: (settings: SettingsValues) => void): () => void {
    this.immediate.add(listener);
    return () => this.immediate.delete(listener);
  }

  async set<K extends SettingKey>(key: K, value: SettingsValues[K]): Promise<SetSettingResult> {
    const previous = this.values[key];
    if (previous !== value) {
      this.values = { ...this.values, [key]: value };
      this.notify();
    }
    let result: SetSettingResult;
    this.inflight.set(key, (this.inflight.get(key) ?? 0) + 1);
    try {
      result = await window.crew.setSetting(key, value);
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      const left = (this.inflight.get(key) ?? 1) - 1;
      if (left <= 0) this.inflight.delete(key);
      else this.inflight.set(key, left);
    }
    // On success main also broadcasts, which lands in replace() (a no-op if already in sync).
    if (!result.ok && this.values[key] === value) {
      this.values = { ...this.values, [key]: previous };
      this.notify();
    }
    return result;
  }
}

export const settingsStore = new SettingsStore();
