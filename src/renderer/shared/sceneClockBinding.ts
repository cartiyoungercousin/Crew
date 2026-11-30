import type { SettingsValues } from '@shared/settings';
import { sceneClock } from '../office/scene/style/sceneClock';
import { settingsStore } from './settingsStore';

let bound = false;

export function bindSceneClock(): void {
  if (bound) return;
  bound = true;
  exposeForDev();
  sceneClock.setMode(settingsStore.get('scene.sky'));
  settingsStore.subscribeChanges((s) => sceneClock.setMode(s['scene.sky']));
  // the store starts with the defaults
  const decide = (s: SettingsValues): void => {
    sceneClock.setMode(s['scene.sky']);
    if (s['scene.goldenIntroSeen'] || s['scene.sky'] !== 'clock') return;
    const markSeen = (): void => void settingsStore.set('scene.goldenIntroSeen', true);
    const motion = s['ui.reducedMotion'];
    const os = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const reduced = motion === 'on' || (motion === 'system' && os);
    if (sceneClock.startIntro(reduced)) sceneClock.onIntroDone = markSeen;
    else markSeen();
  };
  const crew = (window as { crew?: { getSettings?: () => Promise<SettingsValues> } }).crew;
  if (!crew?.getSettings) return;
  void crew
    .getSettings()
    .then(decide)
    .catch(() => undefined);
}

function exposeForDev(): void {
  let dev = import.meta.env.DEV;
  try {
    dev ||= localStorage.getItem('crew.dev') === '1';
  } catch {
    // no storage: not a dev run
  }
  if (dev) Object.assign(window, { __sceneClock: sceneClock });
}
