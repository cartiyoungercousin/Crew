import { useSyncExternalStore } from 'react';
import type { MusicSource } from '@shared/music/types';
import { settingsStore } from '../../shared/settingsStore';
import type { NowPlaying } from './MusicDirector';

export type MusicBlock = 'muted' | 'volume' | 'desk' | null;

export interface MusicView {
  ready: boolean;
  blocked: MusicBlock;
  // The built-in tracks (audio.json) by key, for the per-mood preference.
  builtIn: { key: string; title: string }[];
  now: NowPlaying;
}

export interface MusicCommands {
  toggle(): void;
  next(): void;
  previous(): void;
}

export const NO_MUSIC: MusicView = {
  ready: false,
  blocked: null,
  builtIn: [],
  now: {
    key: null,
    title: null,
    artist: null,
    origin: null,
    playing: false,
    paused: false,
    canPrevious: false,
    canNext: false,
    source: 'mix',
  },
};

type Listener = () => void;

let view: MusicView = NO_MUSIC;
let commands: MusicCommands | null = null;
const listeners = new Set<Listener>();

export function publishMusicView(next: MusicView): void {
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  for (const listener of listeners) listener();
}

export function registerMusicCommands(next: MusicCommands): () => void {
  commands = next;
  return () => {
    if (commands === next) {
      commands = null;
      publishMusicView(NO_MUSIC);
    }
  };
}

export function getMusicView(): MusicView {
  return view;
}

export function subscribeMusic(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const musicControl = {
  toggle: (): void => commands?.toggle(),
  next: (): void => commands?.next(),
  previous: (): void => commands?.previous(),
  setSource: (source: MusicSource): void => void settingsStore.set('music.source', source),
};

/** Live view of the music, for React */
export function useMusicView(): MusicView {
  return useSyncExternalStore(subscribeMusic, getMusicView, getMusicView);
}

export function trackLine(now: Pick<NowPlaying, 'title' | 'artist'>): string {
  if (!now.title) return '';
  return now.artist ? `${now.title} · ${now.artist}` : now.title;
}
