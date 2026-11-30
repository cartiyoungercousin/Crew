// The ambience channel of the audio engine

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AMBIENCE_BUS_DB,
  AMBIENCE_STINGER_DUCK_DB,
  AMBIENCE_ATTENTIVE_DIP_DB,
  STINGER_DUCK_HOLD_S,
  AMBIENCE_VOICE_DUCK,
} from './ambience/levels';
import { fakeContext, type FakeNode } from './ambience/fakeAudio.testutil';
import { dbToGain, sliderGain } from './audioConfig';
import { AudioEngine } from './AudioEngine';

function setup() {
  const context = fakeContext();
  const engine = new AudioEngine(context.ctx as unknown as AudioContext);
  const levels = { master: 0.8, music: 0.5, sfx: 0.35, voice: 0.8, ambience: 0.5, muted: false };
  engine.setLevels(levels);
  const node = (n: AudioNode) => n as unknown as FakeNode;
  return { context, engine, levels, node };
}

describe('the ambience channel', () => {
  it('has its own bus: ambience level -> duck -> master', () => {
    const { engine, node } = setup();
    expect(engine.ambienceInput).toBe(engine.ambienceLevel);
    expect(node(engine.ambienceLevel).outputs.map((o) => o.node)).toContain(engine.ambienceDuck);
    expect(node(engine.ambienceDuck).outputs.map((o) => o.node)).toContain(engine.master);
  });

  it('sets its level from its own slider through the same gentle curve, and the bus trim', () => {
    const { engine, levels, node } = setup();
    const gain = node(engine.ambienceLevel).gain;
    expect(gain.lastTarget).toBeCloseTo(sliderGain(0.5) * dbToGain(AMBIENCE_BUS_DB), 6);
    engine.setLevels({ ...levels, ambience: 1 });
    expect(gain.lastTarget).toBeCloseTo(dbToGain(AMBIENCE_BUS_DB), 6);
    engine.setLevels({ ...levels, ambience: 0 });
    expect(gain.lastTarget).toBe(0);
  });

  it('is not touched by the other sliders and goes quiet with mute (through the master)', () => {
    const { engine, levels, node } = setup();
    const before = node(engine.ambienceLevel).gain.lastTarget;
    engine.setLevels({ ...levels, music: 0.9, sfx: 0.9, voice: 0.1 });
    expect(node(engine.ambienceLevel).gain.lastTarget).toBe(before);
    engine.setLevels({ ...levels, muted: true });
    expect(node(engine.master).gain.lastTarget).toBe(0);
    expect(engine.isSilenced).toBe(true);
  });

  it('reads its slider back with the others', () => {
    const { engine } = setup();
    expect(engine.getLevels().ambience).toBe(0.5);
  });
});

describe('ducking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const duck = (engine: AudioEngine) => (engine.ambienceDuck as unknown as FakeNode).gain;

  it('steps back a few dB under a stinger and lets go after a moment', () => {
    const { engine } = setup();
    expect(duck(engine).lastTarget).toBe(1);
    engine.duckForStinger();
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_STINGER_DUCK_DB), 6);
    vi.advanceTimersByTime(STINGER_DUCK_HOLD_S * 1000 - 50);
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_STINGER_DUCK_DB), 6);
    vi.advanceTimersByTime(100);
    expect(duck(engine).lastTarget).toBe(1);
  });

  it('a second stinger inside the hold extends it instead of stacking', () => {
    const { engine } = setup();
    engine.duckForStinger();
    vi.advanceTimersByTime(600);
    engine.duckForStinger();
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_STINGER_DUCK_DB), 6); // not twice as deep
    vi.advanceTimersByTime(600);
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_STINGER_DUCK_DB), 6);
    vi.advanceTimersByTime(STINGER_DUCK_HOLD_S * 1000);
    expect(duck(engine).lastTarget).toBe(1);
  });

  it('dips a little with the music while an approval waits', () => {
    const { engine } = setup();
    engine.setAttentive(true);
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_ATTENTIVE_DIP_DB), 6);
    engine.setAttentive(false);
    expect(duck(engine).lastTarget).toBe(1);
  });

  it('goes under a voice more than the music does, and the ducks combine', () => {
    const { engine } = setup();
    engine.duckForVoice(true);
    expect(duck(engine).lastTarget).toBeCloseTo(AMBIENCE_VOICE_DUCK, 6);
    engine.setAttentive(true);
    engine.duckForStinger();
    expect(duck(engine).lastTarget).toBeCloseTo(
      AMBIENCE_VOICE_DUCK *
        dbToGain(AMBIENCE_ATTENTIVE_DIP_DB) *
        dbToGain(AMBIENCE_STINGER_DUCK_DB),
      6,
    );
    engine.duckForVoice(false);
    vi.advanceTimersByTime(STINGER_DUCK_HOLD_S * 1000 + 50);
    expect(duck(engine).lastTarget).toBeCloseTo(dbToGain(AMBIENCE_ATTENTIVE_DIP_DB), 6);
  });

  it('the ambience is ducked by less than the music is, under a voice, and attacks quickly', () => {
    const { engine } = setup();
    engine.duckForVoice(true);
    const events = duck(engine).events.filter((e) => e.kind === 'target');
    expect(events.length).toBeGreaterThan(0);
    const musicDuck = (engine.musicDuck as unknown as FakeNode).gain.lastTarget!;
    expect(AMBIENCE_VOICE_DUCK).toBeGreaterThan(musicDuck - 1e-9); // 0.4 against the music's 0.3: the room stays a little
  });

  it('dispose clears a pending release (no timer outlives the engine)', () => {
    const { engine } = setup();
    engine.duckForStinger();
    engine.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
