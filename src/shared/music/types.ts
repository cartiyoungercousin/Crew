import type { SpotifyTarget } from './spotify';

export const MUSIC_SOURCES = ['mix', 'mine', 'off'] as const;
export type MusicSource = (typeof MUSIC_SOURCES)[number];

export const MUSIC_MOODS = ['calm', 'focused', 'late-night'] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

export type MoodTrackPrefs = Partial<Record<MusicMood, string>>;

const TRACK_KEY = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function isMusicSource(value: unknown): value is MusicSource {
  return typeof value === 'string' && (MUSIC_SOURCES as readonly string[]).includes(value);
}

export function isMoodTrackPrefs(value: unknown): value is MoodTrackPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([mood, track]) =>
      (MUSIC_MOODS as readonly string[]).includes(mood) &&
      typeof track === 'string' &&
      TRACK_KEY.test(track),
  );
}

export function isMusicFolderSetting(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (value.length > 1024) return false;
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) < 32) return false;
  return true;
}

export const MAIN_ONLY_SETTINGS: ReadonlySet<string> = new Set(['music.folder']);

export const MUSIC_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.wav'] as const;
export const MAX_MUSIC_TRACKS = 1000;

export const MUSIC_SCHEME = 'crew-music';
export const MUSIC_HOST = 'lib';

/** A track's id: 16 hex digits, made from its path inside the folder */
export function isMusicTrackId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
}

/** The address of one song. It carries an id, never a path. */
export function musicTrackUrl(id: string): string {
  return `${MUSIC_SCHEME}://${MUSIC_HOST}/${id}`;
}

export interface MusicTrackInfo {
  id: string;
  title: string;
  artist: string | null;
}

export type MusicLibraryState =
  /** no folder chosen */
  | 'none'
  | 'missing'
  /** The folder is there but holds no songs Crew can play */
  | 'empty'
  | 'ready';

export interface MusicLibraryView {
  state: MusicLibraryState;
  folder: string;
  tracks: MusicTrackInfo[];
  truncated: boolean;
  // Set only on the answer to a folder pick that was refused: why (the folder in use did not
  // change).
  error?: string;
}

export const EMPTY_LIBRARY: MusicLibraryView = {
  state: 'none',
  folder: '',
  tracks: [],
  truncated: false,
};

export const MUSIC_IPC = {
  library: 'music:library',
  rescan: 'music:rescan',
  pickFolder: 'music:pick-folder',
  clearFolder: 'music:clear-folder',
  openSpotify: 'music:open-spotify',
  changed: 'music:changed',
} as const;

export type OpenSpotifyResult = { ok: true } | { ok: false; error: string };

export interface MusicApi {
  library(): Promise<MusicLibraryView>;
  rescan(): Promise<MusicLibraryView>;
  pickFolder(): Promise<MusicLibraryView | null>;
  clearFolder(): Promise<MusicLibraryView>;
  openSpotify(target: SpotifyTarget): Promise<OpenSpotifyResult>;
  onChanged(listener: (view: MusicLibraryView) => void): () => void;
}
