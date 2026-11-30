import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioSystem } from '../AudioSystem';
import { currentAmbient, publishAmbient, resetAmbientForTests } from './ambientSources';
import { installAmbienceDevTools, type CrewAmbienceDev } from './devTools';

type Win = { __crewAmbience?: CrewAmbienceDev; __crewHour?: number };

describe('the ambience dev hook', () => {
  const previewAmbience = vi.fn();
  const stats = vi.fn(() => ({ beds: ['stream'], nodes: 1, sources: 1, bufferBytes: 2 }));
  const system = { previewAmbience, ambience: { stats } } as unknown as AudioSystem;
  let remove: () => void;

  beforeEach(() => {
    resetAmbientForTests();
    (globalThis as unknown as { window: Win }).window = {};
    remove = installAmbienceDevTools(system);
  });
  afterEach(() => {
    remove();
    delete (globalThis as unknown as { window?: Win }).window;
    resetAmbientForTests();
  });

  const api = () =>
    (globalThis as unknown as { window: Win }).window.__crewAmbience as CrewAmbienceDev;

  it('installs on window and publishes through the shared store', () => {
    expect(api()).toBeDefined();
    api().set('waterfall', 0.8, -0.3);
    expect(currentAmbient()).toEqual([{ kind: 'waterfall', level: 0.8, pan: -0.3 }]);
    api().set('birds');
    expect(currentAmbient()).toHaveLength(2);
    expect(
      api()
        .list()
        .find((s) => s.kind === 'birds'),
    ).toEqual({ kind: 'birds', level: 1, pan: 0 });
  });

  it('replaces a kind it already set, removes one, clears all', () => {
    api().set('rain', 0.5);
    api().set('rain', 0.9);
    expect(currentAmbient()).toEqual([{ kind: 'rain', level: 0.9, pan: 0 }]);
    api().set('wind', 0.2);
    api().remove('rain');
    expect(currentAmbient().map((s) => s.kind)).toEqual(['wind']);
    api().clear();
    expect(currentAmbient()).toEqual([]);
  });

  it('adds to what other producers publish and leaves theirs alone', () => {
    publishAmbient('backdrop', [{ kind: 'stream', level: 1, pan: 0.2 }]);
    api().set('fire', 1);
    expect(
      currentAmbient()
        .map((s) => s.kind)
        .sort(),
    ).toEqual(['fire', 'stream']);
    api().clear();
    expect(currentAmbient().map((s) => s.kind)).toEqual(['stream']);
  });

  it('sets and releases the pretend hour', () => {
    const win = (globalThis as unknown as { window: Win }).window;
    api().hour(23);
    expect(win.__crewHour).toBe(23);
    api().hour(null);
    expect(win.__crewHour).toBeUndefined();
  });

  it('previews and reads the stats through the audio system', () => {
    api().preview();
    expect(previewAmbience).toHaveBeenCalledTimes(1);
    expect(api().stats()?.beds).toEqual(['stream']);
  });

  it('removes itself and its sources when the audio stops', () => {
    api().set('city', 1);
    remove();
    expect(currentAmbient()).toEqual([]);
    expect((globalThis as unknown as { window: Win }).window.__crewAmbience).toBeUndefined();
    remove = installAmbienceDevTools(system);
  });
});
