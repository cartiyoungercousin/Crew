// Pure rules for WHICH track the music director may play

import type { MoodTrackPrefs, MusicSource } from '@shared/music/types';
import {
  eligibleTracks,
  type AudioConfig,
  type CutoffSpec,
  type MoodTrack,
  type TrackContext,
} from './audioConfig';
import type { PlaylistMood } from './mood';

export const MY_PREFIX = 'my:';

// A song of the user's folder as the director knows it.
export interface MySong {
  id: string;
  title: string;
  artist: string | null;
}

export interface TrackLabel {
  title: string;
  artist: string | null;
}

// the user's choices that shape the pool (all of them settings; the director gets them through
// setMusicOptions)
export interface MusicOptions {
  source: MusicSource;
  // The Crew mix also plays the user's songs.
  includeMine: boolean;
  shuffle: boolean;
  /** "Play as is": the user's songs get no filter, speed change or level treatment from the mood */
  asIs: boolean;
  moodTracks: MoodTrackPrefs;
}

export const DEFAULT_MUSIC_OPTIONS: MusicOptions = {
  source: 'mix',
  includeMine: false,
  shuffle: true,
  asIs: true,
  moodTracks: {},
};

export const MY_SONG_GAIN_DB = -14;
export const OPEN_FILTER_HZ = 20000;

export const myKey = (id: string): string => `${MY_PREFIX}${id}`;
export const isMyKey = (key: string): boolean => key.startsWith(MY_PREFIX);
export const myIdOf = (key: string): string => key.slice(MY_PREFIX.length);

export function effectiveSource(options: MusicOptions, songCount: number): MusicSource {
  if (options.source === 'mine') return songCount > 0 ? 'mine' : 'mix';
  return options.source;
}

// Built-in tracks' labels from audio.json (`title` and `artist` of each "tracks" entry
export function parseTrackLabels(raw: unknown): Record<string, TrackLabel> {
  const out: Record<string, TrackLabel> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  const tracks = (raw as { tracks?: unknown }).tracks;
  if (typeof tracks !== 'object' || tracks === null) return out;
  for (const [key, value] of Object.entries(tracks)) {
    if (typeof value !== 'object' || value === null) continue;
    const v = value as Record<string, unknown>;
    out[key] = {
      title: typeof v['title'] === 'string' && v['title'] !== '' ? v['title'] : key,
      artist: typeof v['artist'] === 'string' && v['artist'] !== '' ? v['artist'] : null,
    };
  }
  return out;
}

export function entryAnywhere(config: AudioConfig, track: string): MoodTrack | null {
  for (const mood of Object.values(config.moods)) {
    const found = mood.tracks.find((t) => t.track === track);
    if (found) {
      return {
        track: found.track,
        gainDb: found.gainDb,
        lowpassHz: found.lowpassHz,
        rate: found.rate,
      };
    }
  }
  return null;
}

export function builtInEntries(
  config: AudioConfig,
  mood: PlaylistMood,
  ctx: TrackContext,
  prefs: MoodTrackPrefs,
): MoodTrack[] {
  const eligible = eligibleTracks(config, mood, ctx);
  const preferred = prefs[mood];
  if (!preferred || !(preferred in config.tracks)) return eligible;
  const inMood = eligible.filter((e) => e.track === preferred);
  if (inMood.length > 0) return inMood;
  const own = entryAnywhere(config, preferred);
  return own ? [own] : eligible;
}

/** Gain, filter and speed an entry plays with */
export interface Treatment {
  gainDb: number;
  lowpassHz: CutoffSpec;
  rate: number;
}

export function myEntry(
  song: MySong,
  options: Pick<MusicOptions, 'asIs'>,
  mood: readonly MoodTrack[],
): MoodTrack {
  const base = mood[0];
  if (options.asIs || !base) {
    return { track: myKey(song.id), gainDb: MY_SONG_GAIN_DB, lowpassHz: OPEN_FILTER_HZ, rate: 1 };
  }
  return { track: myKey(song.id), gainDb: base.gainDb, lowpassHz: base.lowpassHz, rate: base.rate };
}

/** Every track key the user could skip to */
export function allKeys(
  config: AudioConfig,
  options: MusicOptions,
  songs: readonly MySong[],
): string[] {
  const source = effectiveSource(options, songs.length);
  const builtIn = Object.keys(config.tracks);
  const mine = songs.map((s) => myKey(s.id));
  if (source === 'mine') return mine;
  return options.includeMine ? [...builtIn, ...mine] : builtIn;
}

export function poolEntries(
  config: AudioConfig,
  mood: PlaylistMood,
  ctx: TrackContext,
  options: MusicOptions,
  songs: readonly MySong[],
): MoodTrack[] {
  const source = effectiveSource(options, songs.length);
  if (source === 'off') return [];
  const builtIn = builtInEntries(config, mood, ctx, options.moodTracks);
  if (source === 'mine') return songs.map((s) => myEntry(s, options, builtIn));
  if (!options.includeMine) return builtIn;
  return [...builtIn, ...songs.map((s) => myEntry(s, options, builtIn))];
}

export function nextInOrder(keys: readonly string[], current: string | null): string | undefined {
  if (keys.length === 0) return undefined;
  const at = current === null ? -1 : keys.indexOf(current);
  return keys[(at + 1) % keys.length];
}

export function skipCandidates(
  pool: readonly string[],
  every: readonly string[],
  current: string | null,
): { keys: string[]; outsideMood: boolean } {
  const inPool = pool.filter((k) => k !== current);
  if (inPool.length > 0) return { keys: inPool, outsideMood: false };
  const others = every.filter((k) => k !== current);
  return { keys: others, outsideMood: others.length > 0 };
}
