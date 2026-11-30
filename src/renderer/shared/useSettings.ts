import { useEffect, useSyncExternalStore } from 'react';
import type { SettingKey, SettingsValues } from '@shared/settings';
import { settingsStore } from './settingsStore';

// Live user settings (defaults until the first fetch lands). Starts the store on first use.
export function useSettings(): SettingsValues {
  useEffect(() => {
    settingsStore.start();
  }, []);
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getSnapshot);
}

/** One setting, and a setter. Re-renders only when that value changes. */
export function useSetting<K extends SettingKey>(
  key: K,
): [SettingsValues[K], (value: SettingsValues[K]) => void] {
  useEffect(() => {
    settingsStore.start();
  }, []);
  const value = useSyncExternalStore(settingsStore.subscribe, () => settingsStore.get(key));
  return [value, (next) => void settingsStore.set(key, next)];
}
