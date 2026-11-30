// MusicDirector with the user's music options

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dbToGain, parseAudioConfig, type AudioConfig } from './audioConfig';
import { MusicDirector, type DirectorTarget } from './MusicDirector';
import { ORIGINAL_TRACKS, withOnlyTracks } from './musicTestFixtures';
import {
  DEFAULT_MUSIC_OPTIONS,
  parseTrackLabels,
  type MusicOptions,
  type MySong,
} from './musicPlan';

// The two original tracks only
const rawJson: unknown = withOnlyTracks(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
  ),
  ORIGINAL_TRACKS,
);
const config = parseAudioConfig(rawJson) as AudioConfig;

function onlyLofi(): AudioConfig {
  const json = JSON.parse(JSON.stringify(rawJson)) as {
    tracks: Record<string, unknown>;
    moods: Record<string, { tracks: { track: string }[] }>;
  };
  delete json.tracks['jazz-improvisation-looped'];
  for (const mood of Object.values(json.moods)) {
    mood.tracks = mood.tracks.filter((t) => t.track !== 'jazz-improvisation-looped');
  }
  return parseAudioConfig(json) as AudioConfig;
}

class FakeParam {
  value = 0;
  cancelScheduledValues() {}
  setValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number) {
    this.value = v;
  }
  setValueCurveAtTime(curve: Float32Array) {
    this.value = curve[curve.length - 1]!;
  }
}
class FakeNode {
  gain = new FakeParam();
  connect() {}
}
class FakeAudio {
  src = '';
  paused = true;
  ended = false;
  currentTime = 0;
  duration = 200;
  playbackRate = 1;
  crossOrigin = '';
  preload = '';
  listeners: Record<string, (() => void)[]> = {};
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string) {
    for (const fn of this.listeners[type] ?? []) fn();
  }
  getAttribute() {
    return this.src || null;
  }
  removeAttribute() {}
  load() {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

const SONGS: MySong[] = [
  { id: '1111111111111111', title: 'Alpha', artist: 'Band A' },
  { id: '2222222222222222', title: 'Beta', artist: null },
  { id: '3333333333333333', title: 'Gamma', artist: 'Band C' },
];

function setup(cfg: AudioConfig = config, rngValue = 0.3) {
  const audios: FakeAudio[] = [];
  const trims: FakeNode[] = [];
  const fades: FakeNode[] = [];
  let nodeCount = 0;
  const ctx = {
    currentTime: 0,
    state: 'running',
    createMediaElementSource: () => new FakeNode(),
    createGain: () => {
      const node = new FakeNode();
      (nodeCount++ % 2 === 0 ? trims : fades).push(node);
      return node;
    },
  };
  const engine = {
    ctx: ctx as unknown as AudioContext,
    musicInput: {} as AudioNode,
    setMusicCutoff: vi.fn(),
  };
  const trace: string[] = [];
  const changes = { count: 0 };
  const director = new MusicDirector({
    engine,
    getConfig: () => cfg,
    resolveUrl: (id) => Promise.resolve(`crew-asset://${id}.mp3`),
    rng: () => rngValue,
    createAudio: () => {
      const audio = new FakeAudio();
      audios.push(audio);
      return audio as unknown as HTMLAudioElement;
    },
    onTrace: (m) => trace.push(m),
    onChange: () => changes.count++,
  });
  director.setTrackLabels(parseTrackLabels(rawJson));
  return { director, audios, trims, fades, engine, trace, changes };
}

const target = (patch: Partial<DirectorTarget> = {}): DirectorTarget => ({
  playlist: 'calm',
  busy: false,
  working: 0,
  night: false,
  ...patch,
});
const options = (patch: Partial<MusicOptions> = {}): MusicOptions => ({
  ...DEFAULT_MUSIC_OPTIONS,
  ...patch,
});

// Let a crossfade (4 s by audio.json) and the url lookups finish.
const settle = () => vi.advanceTimersByTimeAsync(5000);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the source', () => {
  it('"my music" plays the owner’s songs, as they are, by the crew-music address', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine' }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    const playing = t.audios[0]!;
    expect(playing.src).toMatch(/^crew-music:\/\/lib\/[123]{16}$/);
    expect(playing.paused).toBe(false);
    expect(t.trims[0]!.gain.value).toBeCloseTo(dbToGain(-14));
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(20000);
    expect(playing.playbackRate).toBe(1);
    expect(t.director.nowPlaying().origin).toBe('mine');
  });

  it('"my music" with no songs falls back to the Crew mix and says so', async () => {
    const t = setup();
    t.director.setMusicOptions(options({ source: 'mine' }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.src).toContain('lofi-hip-hop-loop');
    expect(t.director.nowPlaying().source).toBe('mix');
  });

  it('play as is off gives a song the mood’s own filter and level', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine', asIs: false }));
    t.director.setTarget(target()); // calm: -10.5 dB, 1800 Hz
    await vi.advanceTimersByTimeAsync(0);
    expect(t.trims[0]!.gain.value).toBeCloseTo(dbToGain(-10.5));
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(1800);
  });

  it('switching to "my music" mid-play crossfades to a song; switching back returns to the mix', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');

    t.director.setMusicOptions(options({ source: 'mine' }));
    await settle();
    expect(t.director.state.track).toMatch(/^my:/);
    expect(t.trace.some((m) => m.includes('(mood change)'))).toBe(true);

    t.director.setMusicOptions(options({ source: 'mix' }));
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('"off" fades the music out and stops the decks; the mix resumes it', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setMusicOptions(options({ source: 'off' }));
    await vi.advanceTimersByTimeAsync(1200);
    expect(t.audios[0]!.paused).toBe(true);
    expect(t.director.nowPlaying()).toMatchObject({ playing: false, source: 'off' });
    t.director.setMusicOptions(options({ source: 'mix' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.paused).toBe(false);
    expect(t.director.nowPlaying().playing).toBe(true);
  });

  it('mixing the owner’s songs into the Crew mix lets them come up between the built-in tracks', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ includeMine: true }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    const seen = new Set<string>([t.director.state.track!]);
    for (let i = 0; i < 12; i++) {
      t.director.skip(1);
      await settle();
      seen.add(t.director.state.track!);
    }
    expect([...seen].some((k) => k.startsWith('my:'))).toBe(true);
    expect(seen.has('lofi-hip-hop-loop')).toBe(true);
  });

  it('a per-mood preference picks that track for the mood', async () => {
    const t = setup();
    t.director.setMusicOptions(options({ moodTracks: { calm: 'jazz-improvisation-looped' } }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.src).toContain('jazz-improvisation-looped');
  });

  it('changing a preference while playing crossfades to the preferred track', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setMusicOptions(options({ moodTracks: { calm: 'jazz-improvisation-looped' } }));
    await settle();
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
  });

  it('a song that went missing from the library stops playing', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine' }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    const playing = t.director.state.track!;
    t.director.setMySongs(SONGS.filter((s) => `my:${s.id}` !== playing));
    await settle();
    expect(t.director.state.track).not.toBe(playing);
    expect(t.director.state.track).toMatch(/^my:/);
  });

  it('a song the player cannot read is left out and the next one plays', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine', shuffle: false }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.state.track).toBe('my:1111111111111111');
    t.audios[0]!.fire('error');
    await settle();
    expect(t.director.state.track).toBe('my:2222222222222222');
    expect(t.trace.some((m) => m.includes('could not be read'))).toBe(true);
  });
});

describe('songs in file order', () => {
  it('shuffle off plays them one after the other and wraps', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine', shuffle: false }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    const order = [t.director.state.track];
    for (let i = 0; i < 3; i++) {
      t.director.skip(1);
      await settle();
      order.push(t.director.state.track);
    }
    expect(order).toEqual([
      'my:1111111111111111',
      'my:2222222222222222',
      'my:3333333333333333',
      'my:1111111111111111',
    ]);
  });
});

describe('skip', () => {
  it('in calm (one lo-fi track) goes to the other built-in track and stays there until the mood changes', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.nowPlaying().canNext).toBe(true);
    expect(t.director.skip(1)).toBe(true);
    await settle();
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
    // the same mood coming in again does not pull it back
    t.director.setTarget(target());
    await settle();
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
    // a committed mood change does
    t.director.setTarget(target({ playlist: 'late-night', night: true }));
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('crossfades with the normal length, not a cut', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(
      t.trace.some((m) => /crossfade lofi-hip-hop-loop -> jazz-improvisation-looped over 4s \(skip\)/.test(m)),
    ).toBe(true);
  });

  it('in the busy mood goes from the jazz track to the lo-fi one', async () => {
    const t = setup();
    t.director.setTarget(target({ playlist: 'focused', busy: true, working: 3 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
    t.director.skip(1);
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('with the owner’s songs mixed in it can go to a song', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ includeMine: true }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await settle();
    expect(t.director.state.track).toMatch(/^my:/);
  });

  it('with only one track at all there is nowhere to go', async () => {
    const t = setup(onlyLofi());
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.nowPlaying().canNext).toBe(false);
    expect(t.director.skip(1)).toBe(false);
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('does nothing before anything has started', () => {
    const t = setup();
    expect(t.director.skip(1)).toBe(false);
    expect(t.director.skip(-1)).toBe(false);
  });

  it('a skip asked for during a crossfade runs when it ends', async () => {
    const t = setup();
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine', shuffle: false }));
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await vi.advanceTimersByTimeAsync(100); // mid-crossfade
    t.director.skip(1);
    await settle();
    await settle();
    expect(t.director.state.track).toBe('my:3333333333333333');
  });

  it('while paused plays the other track', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setUserPaused(true);
    await vi.advanceTimersByTimeAsync(1200);
    t.director.skip(1);
    await settle();
    expect(t.director.nowPlaying().paused).toBe(false);
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
  });
});

describe('previous', () => {
  it('goes back to the track before, with a crossfade', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await settle();
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
    t.director.skip(-1);
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('restarts the track when it has played for a while', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await settle();
    const deck = t.audios.find((a) => a.src.includes('jazz'))!;
    deck.currentTime = 42;
    t.director.skip(-1);
    await settle();
    expect(deck.currentTime).toBe(0);
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
  });

  it('pressed during the crossfade of a skip, goes back rather than restarting the track just reached', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.skip(1);
    await vi.advanceTimersByTimeAsync(100);
    t.audios.find((a) => a.src.includes('jazz'))!.currentTime = 4.2; // the crossfade has played it past the restart threshold
    t.director.skip(-1);
    await settle();
    await settle();
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });

  it('restarts the only track when there is nothing before it', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.audios[0]!.currentTime = 2;
    expect(t.director.skip(-1)).toBe(true);
    expect(t.audios[0]!.currentTime).toBe(0);
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
  });
});

describe('pause from the transport', () => {
  it('fades out and stops, then resumes on the same track', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setUserPaused(true);
    await vi.advanceTimersByTimeAsync(1200);
    expect(t.audios[0]!.paused).toBe(true);
    expect(t.director.nowPlaying()).toMatchObject({ paused: true, playing: false });
    t.director.setUserPaused(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.paused).toBe(false);
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
    expect(t.director.nowPlaying()).toMatchObject({ paused: false, playing: true });
  });

  it('stays paused while the mood machine keeps updating the target', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setUserPaused(true);
    await vi.advanceTimersByTimeAsync(1200);
    t.director.setTarget(target({ playlist: 'focused', busy: true, working: 3 }));
    await settle();
    expect(t.audios.every((a) => a.paused)).toBe(true);
  });

  it('is separate from the policy: muting while paused does not resume it', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setUserPaused(true);
    t.director.setEnabled(false);
    t.director.setEnabled(true);
    await vi.advanceTimersByTimeAsync(1200);
    expect(t.director.nowPlaying().paused).toBe(true);
    expect(t.audios[0]!.paused).toBe(true);
  });
});

describe('what the card shows', () => {
  it('names the playing track, its artist and where it comes from', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.nowPlaying()).toMatchObject({
      key: 'lofi-hip-hop-loop',
      title: 'Lofi Hip Hop Loop',
      artist: 'omfgdude',
      origin: 'crew',
      playing: true,
      paused: false,
      source: 'mix',
    });
    t.director.setMySongs(SONGS);
    t.director.setMusicOptions(options({ source: 'mine' }));
    await settle();
    const now = t.director.nowPlaying();
    expect(now.origin).toBe('mine');
    expect(['Alpha', 'Beta', 'Gamma']).toContain(now.title);
  });

  it('tells its listener when the track, the pause or the source changed', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    const afterStart = t.changes.count;
    expect(afterStart).toBeGreaterThan(0);
    t.director.skip(1);
    await settle();
    expect(t.changes.count).toBeGreaterThan(afterStart);
    const afterSkip = t.changes.count;
    t.director.setUserPaused(true);
    expect(t.changes.count).toBeGreaterThan(afterSkip);
    const afterPause = t.changes.count;
    t.director.setMusicOptions(options({ source: 'off' }));
    expect(t.changes.count).toBeGreaterThan(afterPause);
  });
});
