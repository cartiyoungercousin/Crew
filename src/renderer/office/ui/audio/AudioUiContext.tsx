import { createContext, useContext } from 'react';
import type { UiSound } from '../../audio';

export type PlayUi = (name: UiSound) => void;

const none: PlayUi = () => undefined;

const AudioUiContext = createContext<PlayUi>(none);

/** App.tsx provides the audio handle's `playUi` here; anything below can call `usePlayUi()` */
export const AudioUiProvider = AudioUiContext.Provider;

export function usePlayUi(): PlayUi {
  return useContext(AudioUiContext);
}
