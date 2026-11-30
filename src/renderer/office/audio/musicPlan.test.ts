import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eligibleTracks, parseAudioConfig, type AudioConfig } from './audioConfig';
import {
  allKeys,
  builtInEntries,
  DEFAULT_MUSIC_OPTIONS,
  effectiveSource,
  entryAnywhere,
  isMyKey,
  MY_SONG_GAIN_DB,
  myEntry,
  myIdOf,
  myKey,
  nextInOrder,
  OPEN_FILTER_HZ,
  parseTrackLabels,
  poolEntries,
  skipCandidates,
  type MusicOptions,
  type MySong,
} from './musicPlan';
import { ORIGINAL_TRACKS, withOnlyTracks } from './musicTestFixtures';

const raw: unknown = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
);
// The mood and skip tests below pin exact pools with the two original tracks
const fullConfig = parseAudioConfig(raw) as AudioConfig;
const config = parseAudioConfig(withOnlyTracks(raw, ORIGINAL_TRACKS)) as AudioConfig;
const day = { working: 1, night: false };
const busy = { working: 3, night: false };
const night = { working: 1, night: true };
const songs: MySong[] = [
  { id: 'aaaaaaaaaaaaaaaa', title: 'One', artist: 'A' },
  { id: 'bbbbbbbbbbbbbbbb', title: 'Two', artist: null },
];
const opts = (patch: Partial<MusicOptions> = {}): MusicOptions => ({
  ...DEFAULT_MUSIC_OPTIONS,
  ...patch,
});

describe('track keys', () => {
  it('a key for a song of the owner’s is my:<id>', () => {
    expect(myKey('abc')).toBe('my:abc');
    expect(isMyKey('my:abc')).toBe(true);
    expect(isMyKey('lofi-hip-hop-loop')).toBe(false);
    expect(myIdOf('my:abc')).toBe('abc');
  });
});

describe('effectiveSource', () => {
  it('"my music" with no songs plays the Crew mix', () => {
    expect(effectiveSource(opts({ source: 'mine' }), 0)).toBe('mix');
    expect(effectiveSource(opts({ source: 'mine' }), 3)).toBe('mine');
    expect(effectiveSource(opts({ source: 'off' }), 3)).toBe('off');
    expect(effectiveSource(opts(), 0)).toBe('mix');
  });
});

describe('parseTrackLabels', () => {
  it('reads titles and artists from audio.json and falls back to the key', () => {
    const labels = parseTrackLabels(raw);
    expect(labels['lofi-hip-hop-loop']).toEqual({ title: 'Lofi Hip Hop Loop', artist: 'omfgdude' });
    expect(labels['jazz-improvisation-looped']).toEqual({ title: 'jazz improvisation looped', artist: 'Pro Sensory' });
    expect(parseTrackLabels({ tracks: { x: { id: 'a/b' } } })).toEqual({
      x: { title: 'x', artist: null },
    });
    expect(parseTrackLabels(null)).toEqual({});
    expect(parseTrackLabels({ tracks: 4 })).toEqual({});
  });
});

describe('builtInEntries (the per-mood preference)', () => {
  it('is the mood’s own list when there is no preference', () => {
    expect(builtInEntries(config, 'calm', day, {}).map((e) => e.track)).toEqual(['lofi-hip-hop-loop']);
    expect(builtInEntries(config, 'focused', busy, {}).map((e) => e.track)).toEqual([
      'jazz-improvisation-looped',
    ]);
  });

  it('a preferred track the mood already allows is the only one', () => {
    expect(
      builtInEntries(config, 'focused', busy, { focused: 'jazz-improvisation-looped' }).map((e) => e.track),
    ).toEqual(['jazz-improvisation-looped']);
  });

  it('a preferred track the mood does not list plays with its own treatment', () => {
    const [entry] = builtInEntries(config, 'calm', day, { calm: 'jazz-improvisation-looped' });
    expect(entry!.track).toBe('jazz-improvisation-looped');
    expect(entry!.when).toBeUndefined();
    expect(entry!.gainDb).toBe(entryAnywhere(config, 'jazz-improvisation-looped')!.gainDb);
  });

  it('a preference for a track that no longer exists is ignored', () => {
    expect(builtInEntries(config, 'calm', day, { calm: 'gone' }).map((e) => e.track)).toEqual([
      'lofi-hip-hop-loop',
    ]);
  });

  it('only changes the mood it names', () => {
    expect(
      builtInEntries(config, 'late-night', night, { calm: 'jazz-improvisation-looped' }).map((e) => e.track),
    ).toEqual(['lofi-hip-hop-loop']);
  });
});

describe('myEntry', () => {
  it('plays as it is: a fixed level, no filter, normal speed', () => {
    const entry = myEntry(songs[0]!, { asIs: true }, builtInEntries(config, 'calm', day, {}));
    expect(entry).toEqual({
      track: 'my:aaaaaaaaaaaaaaaa',
      gainDb: MY_SONG_GAIN_DB,
      lowpassHz: OPEN_FILTER_HZ,
      rate: 1,
    });
  });

  it('can take the mood’s own treatment instead', () => {
    const mood = builtInEntries(config, 'late-night', night, {});
    const entry = myEntry(songs[0]!, { asIs: false }, mood);
    expect(entry.gainDb).toBe(mood[0]!.gainDb);
    expect(entry.lowpassHz).toBe(mood[0]!.lowpassHz);
    expect(entry.rate).toBe(mood[0]!.rate);
  });

  it('falls back to as-is when the mood has no entry to copy', () => {
    expect(myEntry(songs[0]!, { asIs: false }, []).lowpassHz).toBe(OPEN_FILTER_HZ);
  });
});

describe('poolEntries', () => {
  it('the Crew mix is the mood’s built-in tracks alone by default', () => {
    expect(poolEntries(config, 'calm', day, opts(), songs).map((e) => e.track)).toEqual([
      'lofi-hip-hop-loop',
    ]);
  });

  it('mixes the owner’s songs in when asked and a folder has some', () => {
    const keys = poolEntries(config, 'calm', day, opts({ includeMine: true }), songs).map(
      (e) => e.track,
    );
    expect(keys).toEqual(['lofi-hip-hop-loop', 'my:aaaaaaaaaaaaaaaa', 'my:bbbbbbbbbbbbbbbb']);
    expect(
      poolEntries(config, 'calm', day, opts({ includeMine: true }), []).map((e) => e.track),
    ).toEqual(['lofi-hip-hop-loop']);
  });

  it('"my music" is only the songs, in every mood, day or night', () => {
    for (const [mood, ctx] of [
      ['calm', day],
      ['focused', busy],
      ['late-night', night],
    ] as const) {
      expect(poolEntries(config, mood, ctx, opts({ source: 'mine' }), songs)).toHaveLength(2);
    }
  });

  it('is empty when music is off', () => {
    expect(poolEntries(config, 'calm', day, opts({ source: 'off' }), songs)).toEqual([]);
  });

  it('keeps the late-night rule: no jazz at night unless the owner prefers it for that mood', () => {
    const plain = poolEntries(config, 'late-night', night, opts(), songs).map((e) => e.track);
    expect(plain).not.toContain('jazz-improvisation-looped');
    const chosen = poolEntries(
      config,
      'late-night',
      night,
      opts({ moodTracks: { 'late-night': 'jazz-improvisation-looped' } }),
      songs,
    ).map((e) => e.track);
    expect(chosen).toEqual(['jazz-improvisation-looped']);
  });
});

describe('allKeys and skipCandidates', () => {
  it('every key is the built-in tracks, plus songs when they play', () => {
    expect(allKeys(config, opts(), songs)).toEqual(['lofi-hip-hop-loop', 'jazz-improvisation-looped']);
    expect(allKeys(config, opts({ includeMine: true }), songs)).toEqual([
      'lofi-hip-hop-loop',
      'jazz-improvisation-looped',
      'my:aaaaaaaaaaaaaaaa',
      'my:bbbbbbbbbbbbbbbb',
    ]);
    expect(allKeys(config, opts({ source: 'mine' }), songs)).toEqual([
      'my:aaaaaaaaaaaaaaaa',
      'my:bbbbbbbbbbbbbbbb',
    ]);
  });

  it('a skip stays in the mood’s tracks while there is another one', () => {
    expect(skipCandidates(['a', 'b', 'c'], ['a', 'b', 'c', 'd'], 'a')).toEqual({
      keys: ['b', 'c'],
      outsideMood: false,
    });
  });

  it('a skip from a mood with one track goes to any other track, and says it left the mood', () => {
    expect(skipCandidates(['lofi'], ['lofi', 'jazz'], 'lofi')).toEqual({
      keys: ['jazz'],
      outsideMood: true,
    });
  });

  it('has nowhere to go when there is only one track at all', () => {
    expect(skipCandidates(['lofi'], ['lofi'], 'lofi')).toEqual({ keys: [], outsideMood: false });
  });
});

describe('nextInOrder', () => {
  it('goes through the list and wraps', () => {
    const keys = ['a', 'b', 'c'];
    expect(nextInOrder(keys, null)).toBe('a');
    expect(nextInOrder(keys, 'a')).toBe('b');
    expect(nextInOrder(keys, 'c')).toBe('a');
    expect(nextInOrder(keys, 'zzz')).toBe('a');
    expect(nextInOrder([], 'a')).toBeUndefined();
  });
});

describe('adding a built-in track is a manifest entry plus an audio.json entry', () => {
  type ManifestEntry = {
    id: string;
    path: string;
    kind: string;
    license?: string;
    credit?: string;
  };
  const manifest = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/manifest.json'), 'utf8'),
  ) as { entries: ManifestEntry[] };
  const assets = resolve(import.meta.dirname, '../../../../assets');
  const tracks = (raw as { tracks: Record<string, { id: string }> }).tracks;

  it('every audio.json track has a music file in the manifest, on disk, with credit text', () => {
    for (const [key, track] of Object.entries(tracks)) {
      const entry = manifest.entries.find((e) => e.id === track.id);
      expect(entry, key).toBeDefined();
      expect(entry!.kind, key).toBe('music');
      expect(() => readFileSync(resolve(assets, entry!.path)), key).not.toThrow();
      expect(entry!.license, key).toBeTruthy();
      expect(entry!.credit, key).toBeTruthy();
    }
  });

  it('every track shows a title and an artist on the music card', () => {
    const labels = parseTrackLabels(raw);
    for (const key of Object.keys(tracks)) {
      expect(labels[key]!.title, key).not.toBe(key);
      expect(labels[key]!.artist, key).not.toBeNull();
    }
  });

  it('every mood entry names a track audio.json defines, and every track is used by some mood', () => {
    const used = new Set<string>();
    for (const mood of Object.values(fullConfig.moods))
      for (const t of mood.tracks) used.add(t.track);
    for (const key of Object.keys(fullConfig.tracks)) expect(used.has(key), key).toBe(true);
    for (const key of used) expect(key in fullConfig.tracks, key).toBe(true);
  });
});

describe('the built-in music library (docs/audio/MUSIC_SOURCES.md, CREDITS.md)', () => {
  type ManifestEntry = {
    id: string;
    path: string;
    kind: string;
    license: string;
    sourceUrl: string;
    credit?: string;
  };
  const root = resolve(import.meta.dirname, '../../../../');
  const manifest = JSON.parse(readFileSync(resolve(root, 'assets/manifest.json'), 'utf8')) as {
    entries: ManifestEntry[];
  };
  const tracks = (
    raw as {
      tracks: Record<string, { id: string; license?: string; sourceUrl?: string; loop?: boolean }>;
    }
  ).tracks;
  const entryOf = (key: string) => manifest.entries.find((e) => e.id === tracks[key]!.id)!;

  // Integrated loudness (LUFS, BS.1770-4, via warm/loudness.ts on the decoded files
  const LUFS: Record<string, number> = {
    'lofi-hip-hop-loop': -17.44,
    'chill-lofi-inspired': -16.11,
    'chill-loopable': -15.2,
    'jazz-improvisation-looped': -15.77,
    'space-jazz': -20.28,
    deuces: -18.12,
  };

  it('every track names its licence and source page, the same as the manifest says', () => {
    for (const [key, track] of Object.entries(tracks)) {
      expect(track.license, key).toBe(entryOf(key).license);
      expect(track.sourceUrl, key).toBe(entryOf(key).sourceUrl);
      expect(track.sourceUrl, key).toMatch(/^https:\/\//);
    }
  });

  it('only free-to-ship licences: no NonCommercial, no AI-generated, no unknown id', () => {
    for (const key of Object.keys(tracks)) {
      expect(['CC0-1.0', 'CC-BY-4.0'], key).toContain(entryOf(key).license);
    }
  });

  it('Kevin MacLeod’s CC BY tracks carry the attribution his site asks for, word for word', () => {
    for (const key of ['space-jazz', 'deuces']) {
      const e = entryOf(key);
      expect(e.license).toBe('CC-BY-4.0');
      expect(e.credit).toContain('Kevin MacLeod (incompetech.com)');
      expect(e.credit).toContain('Licensed under Creative Commons: By Attribution 4.0');
      expect(e.credit).toContain('https://creativecommons.org/licenses/by/4.0/');
    }
  });

  it('CREDITS.md names every built-in track with its credit line', () => {
    const credits = readFileSync(resolve(root, 'CREDITS.md'), 'utf8').replace(/\r\n/g, '\n');
    for (const key of Object.keys(tracks)) {
      const e = entryOf(key);
      expect(credits, key).toContain(e.sourceUrl);
      expect(credits, key).toContain(e.credit!);
    }
  });

  it('the tracks that the sources call loops are marked loop, and nothing else is', () => {
    const looped = Object.keys(tracks)
      .filter((k) => tracks[k]!.loop === true)
      .sort();
    expect(looped).toEqual(['chill-loopable', 'jazz-improvisation-looped', 'lofi-hip-hop-loop']);
  });

  it('every mood has a choice: three or more tracks to shuffle between (focused: two for one agent)', () => {
    const count = (mood: 'calm' | 'late-night', working = 1) =>
      eligibleTracks(fullConfig, mood, { working, night: mood === 'late-night' }).length;
    expect(count('calm')).toBeGreaterThanOrEqual(3);
    expect(count('late-night')).toBeGreaterThanOrEqual(3);
    expect(eligibleTracks(fullConfig, 'focused', day)).toHaveLength(2);
    expect(eligibleTracks(fullConfig, 'focused', busy).length).toBeGreaterThanOrEqual(3);
  });

  it('keeps jazz out of the late-night mood', () => {
    const jazz = ['jazz-improvisation-looped', 'space-jazz', 'deuces'];
    for (const t of fullConfig.moods['late-night']!.tracks) expect(jazz).not.toContain(t.track);
  });

  it('matches loudness: every entry lands within 1 dB of the original track of its mood', () => {
    const level = (e: { track: string; gainDb: number }) => LUFS[e.track]! + e.gainDb;
    const moods = fullConfig.moods;
    const refOf = (mood: string, track: string) =>
      level(moods[mood]!.tracks.find((t) => t.track === track)!);
    for (const t of moods['calm']!.tracks) {
      expect(
        Math.abs(level(t) - refOf('calm', 'lofi-hip-hop-loop')),
        `calm ${t.track}`,
      ).toBeLessThanOrEqual(1);
    }
    for (const t of moods['late-night']!.tracks) {
      expect(
        Math.abs(level(t) - refOf('late-night', 'lofi-hip-hop-loop')),
        `night ${t.track}`,
      ).toBeLessThanOrEqual(1);
    }
    for (const t of moods['focused']!.tracks) {
      const ref =
        t.when?.working?.[0] === 1
          ? refOf('focused', 'lofi-hip-hop-loop')
          : refOf('focused', 'jazz-improvisation-looped');
      expect(Math.abs(level(t) - ref), `focused ${t.track}`).toBeLessThanOrEqual(1);
    }
  });
});
