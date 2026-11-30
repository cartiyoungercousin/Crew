import type { AppState } from '@shared/state';
import { settingsStore } from './settingsStore';

type Sight = Pick<AppState, 'officeHidden' | 'officeClosed'>;

let sight: Sight = { officeHidden: false, officeClosed: false };
let started = false;
const listeners = new Set<() => void>();
const shownListeners = new Set<() => void>();

function start(): void {
  if (started || typeof window === 'undefined' || !window.crew?.onStateChanged) return;
  started = true;
  let heard = false;
  const take = (state: Sight): void => {
    const before = windowSilent();
    const wasHidden = windowHidden();
    sight = { officeHidden: state.officeHidden, officeClosed: state.officeClosed ?? false };
    if (!before && windowSilent()) for (const listener of listeners) listener();
    if (wasHidden && !windowHidden()) for (const listener of shownListeners) listener();
  };
  window.crew.onStateChanged((state) => {
    heard = true;
    take(state);
  });
  void window.crew
    .getState()
    .then((state) => {
      if (!heard) take(state);
    })
    .catch(() => undefined);
}

// true while the user cannot see this window: minimised, or closed to the tray.
export function windowHidden(): boolean {
  start();
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return true;
  return sight.officeHidden || sight.officeClosed === true;
}

export function onWindowShown(listener: () => void): () => void {
  start();
  shownListeners.add(listener);
  return () => void shownListeners.delete(listener);
}

export function windowSilent(): boolean {
  start();
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return true;
  if (sight.officeClosed) return true;
  return sight.officeHidden && settingsStore.get('audio.pauseWhenHidden');
}

// called the moment the window goes out of sight (no frame may be drawn then to turn a running
// sound down).
export function onWindowSilent(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
