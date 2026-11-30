import { SETTING_DEFAULTS, type SettingsValues } from '@shared/settings';
import { modeText, parseUiMode, resolveProTheme, type UiMode } from '@shared/uiMode';
import { settingsStore } from './settingsStore';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function systemDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Put the mode and the scheme on <html>. Crew mode carries no theme attribute (it has one look) */
export function applyUiMode(settings: Pick<SettingsValues, 'ui.mode' | 'ui.proTheme'>): UiMode {
  const root = document.documentElement;
  const mode = parseUiMode(settings['ui.mode']);
  root.dataset.mode = mode;
  if (mode === 'pro') root.dataset.theme = resolveProTheme(settings['ui.proTheme'], systemDark());
  else delete root.dataset.theme;
  return mode;
}

export function bootedMode(): UiMode {
  // (no page in a unit test or a worker: Crew's wording)
  if (typeof document === 'undefined') return 'crew';
  return document.documentElement.dataset.mode === 'pro' ? 'pro' : 'crew';
}

// Is this page drawn in Professional mode?
export function isProMode(): boolean {
  return bootedMode() === 'pro';
}

export function rt(text: string): string {
  return modeText(bootedMode(), text);
}

/** the word on the button that says yes to a request */
export function approveWord(): string {
  return isProMode() ? 'Approve' : 'Allow';
}

// The settings as main has them now, or the defaults when the bridge is not there (a plain browser
// page).
export async function fetchSettings(): Promise<SettingsValues> {
  try {
    if (typeof window.crew?.getSettings === 'function') return await window.crew.getSettings();
  } catch (error) {
    console.warn('[crew] could not read the settings before drawing', error);
  }
  return { ...SETTING_DEFAULTS };
}

export function followUiMode(onModeChange?: (mode: UiMode) => void): () => void {
  settingsStore.start();
  let current = bootedMode();
  const sync = (settings: SettingsValues) => {
    const next = parseUiMode(settings['ui.mode']);
    if (next !== current) {
      current = next;
      if (onModeChange) {
        onModeChange(next);
        return;
      }
    }
    applyUiMode(settings);
  };
  const off = settingsStore.subscribeChanges(sync);
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
  const onSystem = () => applyUiMode(settingsStore.getAll());
  mq?.addEventListener('change', onSystem);
  return () => {
    off();
    mq?.removeEventListener('change', onSystem);
  };
}

export async function setUiMode(mode: UiMode): Promise<void> {
  await settingsStore.set('ui.proOfferSeen', true);
  await settingsStore.set('ui.mode', mode);
}
