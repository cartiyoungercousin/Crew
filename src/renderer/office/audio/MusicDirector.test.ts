// MusicDirector with fake <audio> decks and a fake AudioContext

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dbToGain, parseAudioConfig, type AudioConfig } from './audioConfig';
import { MusicDirector, equalPowerCurve, type DirectorTarget } from './MusicDirector';
import { ORIGINAL_TRACKS, withOnlyTracks } from './musicTestFixtures';

// The two original tracks only: these tests pin the director's mechanics, whatever else audio.json
// holds.
const config = parseAudioConfig(
  withOnlyTracks(
    JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
    ),
    ORIGINAL_TRACKS,
  ),
) as AudioConfig;

class FakeParam {
  value = 0;
  curves: Float32Array[] = [];
  cancelScheduledValues() {}
  setValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number) {
    this.value = v;
  }
  setValueCurveAtTime(curve: Float32Array) {
    this.curves.push(curve);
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
  addEventListener() {}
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

function setup(running = true) {
  const audios: FakeAudio[] = [];
  const fades: FakeNode[] = [];
  const trims: FakeNode[] = [];
  let nodeCount = 0;
  const ctx = {
    currentTime: 0,
    state: running ? 'running' : 'suspended',
    createMediaElementSource: () => new FakeNode(),
    createGain: () => {
      const node = new FakeNode();
      // Each deck makes a trim then a fade gain, in that order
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
  const director = new MusicDirector({
    engine,
    getConfig: () => config,
    resolveUrl: (id) => Promise.resolve(`crew-asset://${id}.mp3`),
    rng: () => 0.3,
    createAudio: () => {
      const audio = new FakeAudio();
      audios.push(audio);
      return audio as unknown as HTMLAudioElement;
    },
    onTrace: (m) => trace.push(m),
  });
  return { director, audios, fades, trims, engine, trace, ctx };
}

const target = (patch: Partial<DirectorTarget> = {}): DirectorTarget => ({
  playlist: 'calm',
  busy: false,
  working: 0,
  night: false,
  ...patch,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('MusicDirector', () => {
  it('starts the calm lo-fi track with the per-track trim and filter, fading in', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.src).toBe('crew-asset://audio/music/lofi-hip-hop-loop.mp3');
    expect(t.audios[0]!.paused).toBe(false);
    expect(t.trims[0]!.gain.value).toBeCloseTo(dbToGain(-10.5));
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(1800);
    expect(t.fades[0]!.gain.curves).toHaveLength(1); // the fade-in
    expect(t.director.state).toMatchObject({ track: 'lofi-hip-hop-loop', playing: true });
  });

  it('waits for the context to run before starting (autoplay), then starts on kick()', async () => {
    const t = setup(false);
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios).toHaveLength(0);
    (t.ctx as { state: string }).state = 'running';
    t.director.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.paused).toBe(false);
  });

  it('keeps the same track when the mood changes to one that also allows it, opening the filter', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setTarget(target({ playlist: 'focused', working: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios).toHaveLength(2);
    expect(t.audios[1]!.paused).toBe(true); // no crossfade started
    expect(t.trims[0]!.gain.value).toBeCloseTo(dbToGain(-7.7));
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(6000);
  });

  it('crossfades to the jazz track for two or more agents, equal-power, over 3 to 6 seconds', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setTarget(target({ playlist: 'focused', working: 3, busy: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[1]!.src).toBe('crew-asset://audio/music/jazz-improvisation-looped.mp3');
    expect(t.audios[1]!.paused).toBe(false);
    expect(t.audios[0]!.paused).toBe(false);
    expect(t.director.state.crossfading).toBe(true);
    expect(t.trace.some((m) => m.includes('crossfade lofi-hip-hop-loop -> jazz-improvisation-looped over 4s'))).toBe(
      true,
    );

    const fadeIn = t.fades[1]!.gain.curves.at(-1)!;
    const fadeOut = t.fades[0]!.gain.curves.at(-1)!;
    expect(fadeIn[0]).toBeCloseTo(0);
    expect(fadeIn.at(-1)).toBeCloseTo(1);
    expect(fadeOut[0]).toBeCloseTo(1);
    expect(fadeOut.at(-1)).toBeCloseTo(0, 5);
    for (let i = 0; i < fadeIn.length; i++) {
      expect(fadeIn[i]! ** 2 + fadeOut[i]! ** 2).toBeCloseTo(1, 3); // constant power
    }

    await vi.advanceTimersByTimeAsync(4200);
    expect(t.audios[0]!.paused).toBe(true);
    expect(t.director.state).toMatchObject({ track: 'jazz-improvisation-looped', crossfading: false });
    // The filter follows the working count: 3 agents sit between 8 and 16 kHz.
    const hz = t.engine.setMusicCutoff.mock.calls.at(-1)![0] as number;
    expect(hz).toBeGreaterThan(8000);
    expect(hz).toBeLessThan(16000);
  });

  it('chooses tracks by the committed busy tier, not the live count (no early crossfade)', async () => {
    const t = setup();
    t.director.setTarget(target({ playlist: 'focused', working: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    // Three agents are working right now, but the mood machine has not committed "busy" yet
    t.director.setTarget(target({ playlist: 'focused', working: 3, busy: false }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[1]!.paused).toBe(true);
    expect(t.director.state.track).toBe('lofi-hip-hop-loop');
    // The filter still follows the live count.
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(6000);
    // Once committed, it crosses to jazz; a dip in the live count does not bring lofi back.
    t.director.setTarget(target({ playlist: 'focused', working: 3, busy: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[1]!.src).toContain('jazz-improvisation-looped');
    await vi.advanceTimersByTimeAsync(4200);
    t.director.setTarget(target({ playlist: 'focused', working: 1, busy: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.director.state.track).toBe('jazz-improvisation-looped');
    expect(t.audios).toHaveLength(2);
  });

  it('never goes to the jazz track at night', async () => {
    const t = setup();
    t.director.setTarget(target({ playlist: 'late-night', working: 4, busy: false, night: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.src).toContain('lofi-hip-hop-loop');
    expect(t.audios[0]!.playbackRate).toBeCloseTo(0.96);
    expect(t.trims[0]!.gain.value).toBeCloseTo(dbToGain(-13.5));
    expect(t.engine.setMusicCutoff).toHaveBeenLastCalledWith(1200);
  });

  it('crossfades into the next track shortly before the current one ends (looping a single track)', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.tick();
    expect(t.director.state.crossfading).toBe(false); // mid-track: nothing happens
    t.audios[0]!.currentTime = 200 - 3;
    t.director.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[1]!.paused).toBe(false);
    expect(t.trace.some((m) => m.includes('track ending'))).toBe(true);
  });

  it('fades out and stops streaming when disabled, and comes back when enabled', async () => {
    const t = setup();
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    t.director.setEnabled(false);
    expect(t.fades[0]!.gain.curves.at(-1)!.at(-1)).toBeCloseTo(0, 5);
    await vi.advanceTimersByTimeAsync(1100);
    expect(t.audios[0]!.paused).toBe(true);
    t.director.setEnabled(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios[0]!.paused).toBe(false);
  });

  it('does nothing while disabled', async () => {
    const t = setup();
    t.director.setEnabled(false);
    t.director.setTarget(target());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.audios).toHaveLength(0);
  });
});

describe('equalPowerCurve', () => {
  it('goes 0 to 1 in and 1 to 0 out, and scales', () => {
    const up = equalPowerCurve('in');
    const down = equalPowerCurve('out', 0.5);
    expect(up[0]).toBe(0);
    expect(up.at(-1)).toBeCloseTo(1);
    expect(down[0]).toBeCloseTo(0.5);
    expect(down.at(-1)).toBeCloseTo(0, 5);
  });
});
