import {
  AudioSystem,
  type AudioHandle,
  type StartAudioOptions,
  type TraceEntry,
  type UiSound,
} from './AudioSystem';
import { setDuckHandler } from '../voice/duck';
import { installAmbienceDevTools, type CrewAmbienceDev } from './ambience/devTools';

export type { AudioHandle, StartAudioOptions, UiSound } from './AudioSystem';
export { AudioEngine } from './AudioEngine';

declare global {
  interface Window {
    __crewAudio?: { system: AudioSystem; trace: TraceEntry[]; handle: AudioHandle };
    __crewHour?: number;
    /** Dev builds only: publish pretend scenery to the ambience layer (see ambience/devTools.ts) */
    __crewAmbience?: CrewAmbienceDev;
  }
}

/** Dev server, or localStorage crew.dev = 1 (the same switch as window.__office) */
function devTools(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem('crew.dev') === '1';
  } catch {
    return false;
  }
}

const noop: AudioHandle = {
  stop: () => undefined,
  playUi: () => undefined,
  playScene: () => undefined,
};

export function startAudio(options: StartAudioOptions): AudioHandle {
  if (typeof AudioContext === 'undefined') return noop;
  const trace: TraceEntry[] = [];
  let system: AudioSystem;
  const dev = devTools();
  try {
    system = new AudioSystem(
      options,
      dev
        ? {
            trace: (entry) => trace.push(entry),
            // dev only: set window.__crewHour to pretend it is another time of day
            hour: () => {
              const now = new Date();
              return window.__crewHour ?? now.getHours() + now.getMinutes() / 60;
            },
          }
        : {},
    );
  } catch (error) {
    console.warn('[crew] audio could not start', error);
    return noop;
  }
  setDuckHandler((on) => system.engine.duckForVoice(on));
  void system.start().catch((error) => console.warn('[crew] audio start failed', error));
  const removeDevTools = dev ? installAmbienceDevTools(system) : null;
  const handle: AudioHandle = {
    stop: () => {
      setDuckHandler(null);
      removeDevTools?.();
      system.stop();
    },
    playUi: (name: UiSound) => system.playUi(name),
    playScene: (event: string, gain: number) => system.playScene(event, gain),
  };
  if (dev) window.__crewAudio = { system, trace, handle };
  return handle;
}
