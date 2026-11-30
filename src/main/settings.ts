import {
  SETTING_KEYS,
  mergeSettings,
  parseSettingInput,
  type SetSettingResult,
  type SettingsValues,
} from '@shared/settings';
import { logError } from './log';
import type { Db } from './storage';
import { getSetting, setSetting } from './storage/agents';

export type SettingsListener = (settings: SettingsValues) => void;

export class SettingsService {
  private values: SettingsValues;
  private readonly listeners = new Set<SettingsListener>();

  /** `db` may be null (database failed to open): settings then live in memory only */
  constructor(private readonly db: Db | null) {
    this.values = mergeSettings(this.readStored());
  }

  private readStored(): Record<string, unknown> {
    const stored: Record<string, unknown> = {};
    if (!this.db) return stored;
    for (const key of SETTING_KEYS) {
      try {
        const raw = getSetting(this.db, key);
        if (raw !== null) stored[key] = JSON.parse(raw);
      } catch {
        // A corrupt row falls back to the default
      }
    }
    return stored;
  }

  getAll(): SettingsValues {
    return { ...this.values };
  }

  set(key: unknown, value: unknown): SetSettingResult {
    const parsed = parseSettingInput(key, value);
    if (!parsed.ok) return parsed;
    const { setting } = parsed;
    // Compared as JSON so a map (project.testCommands) that did not change is not "a change".
    if (JSON.stringify(this.values[setting.key]) === JSON.stringify(setting.value))
      return { ok: true, settings: this.getAll() };

    if (this.db) {
      try {
        setSetting(this.db, setting.key, JSON.stringify(setting.value));
      } catch (error) {
        logError(`could not save setting ${setting.key}:`, error);
        return { ok: false, error: 'The setting could not be saved.' };
      }
    }
    this.values = { ...this.values, [setting.key]: setting.value };
    const snapshot = this.getAll();
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        logError('a settings listener failed:', error);
      }
    }
    return { ok: true, settings: snapshot };
  }

  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
