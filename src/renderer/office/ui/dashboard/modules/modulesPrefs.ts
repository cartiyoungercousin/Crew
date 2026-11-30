// The Dashboard's view choice and the Modules layout, as the window reads and changes them.

import { useEffect, useSyncExternalStore } from 'react';
import {
  parseModulesPrefs,
  type DashView,
  type ModulePanelId,
  type ModulePeriod,
  type ModuleScheme,
  type ModulesPrefs,
} from '@shared/dashModules/prefs';
import { settingsStore } from '../../../../shared/settingsStore';
import { isProMode } from '../../../../shared/uiModeBoot';

const KEY = (): 'ui.dashboardModules' | 'ui.proDashboard' =>
  isProMode() ? 'ui.proDashboard' : 'ui.dashboardModules';

let cachedSignature = '';
let cached: ModulesPrefs = parseModulesPrefs(null);

export function getModulesPrefs(): ModulesPrefs {
  const raw = settingsStore.get(KEY());
  const signature = JSON.stringify(raw);
  if (signature !== cachedSignature) {
    cachedSignature = signature;
    cached = parseModulesPrefs(raw);
  }
  return cached;
}

export function useModulesPrefs(): ModulesPrefs {
  useEffect(() => {
    settingsStore.start();
  }, []);
  return useSyncExternalStore(settingsStore.subscribe, getModulesPrefs);
}

/** change the prefs (shown at once, put back if main refuses) */
export function setModulesPrefs(next: ModulesPrefs): void {
  void settingsStore.set(KEY(), next);
}

export const setDashView = (view: DashView): void =>
  setModulesPrefs({ ...getModulesPrefs(), view });
export const setPeriod = (period: ModulePeriod): void =>
  setModulesPrefs({ ...getModulesPrefs(), period });
export const setScheme = (scheme: ModuleScheme): void =>
  setModulesPrefs({ ...getModulesPrefs(), scheme });

// edit the layout with one of the pure functions of shared/dashModules/prefs.ts.
export const editPrefs = (change: (prefs: ModulesPrefs) => ModulesPrefs): void =>
  setModulesPrefs(change(getModulesPrefs()));

export function useDashView(): DashView {
  useEffect(() => {
    settingsStore.start();
  }, []);
  return useSyncExternalStore(settingsStore.subscribe, () => getModulesPrefs().view);
}

export function usePeriod(): ModulePeriod {
  useEffect(() => {
    settingsStore.start();
  }, []);
  return useSyncExternalStore(settingsStore.subscribe, () => getModulesPrefs().period);
}

export function useScheme(): ModuleScheme {
  useEffect(() => {
    settingsStore.start();
  }, []);
  return useSyncExternalStore(settingsStore.subscribe, () => getModulesPrefs().scheme);
}

export type { ModulePanelId };
