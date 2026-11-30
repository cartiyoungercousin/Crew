// the house's running sounds and who turns them off
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '@shared/state';
import { GadgetMusic } from './gadgets/gadgetMusic';
import { HouseController } from './HouseController';
import { Interior } from './interior/Interior';
import { RecordSound } from './interior/recordSound';

class Param {
  value = 0;
  setTargetAtTime(v: number): void {
    this.value = v;
  }
  setValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
}
let made: { kind: string; gain?: Param }[] = [];
class Ctx {
  state = 'running';
  sampleRate = 100;
  currentTime = 0;
  destination = {};
  private node(kind: string): Record<string, unknown> {
    const n = {
      kind,
      gain: new Param(),
      frequency: new Param(),
      detune: new Param(),
      Q: new Param(),
      connect: () => undefined,
      disconnect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
    };
    made.push(n);
    return n;
  }
  createGain = () => this.node('gain');
  createBiquadFilter = () => this.node('filter');
  createOscillator = () => this.node('osc');
  createBufferSource = () => this.node('source');
  createBuffer = (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
  close = () => Promise.resolve();
}

beforeEach(() => {
  made = [];
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', Ctx);
  // (the page is never told that its window is hidden: backgroundThrottling is off)
  vi.stubGlobal('document', { visibilityState: 'visible' });
  vi.stubGlobal('window', { setInterval, clearInterval, setTimeout, clearTimeout });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each([
  [
    'the record player',
    () => {
      const s = new RecordSound();
      s.start();
      s.setNearness(1);
      return s;
    },
  ],
  [
    'the jukebox',
    () => {
      const s = new GadgetMusic();
      s.play('jazz');
      s.setDistanceGain(1);
      return s;
    },
  ],
])('%s', (_name, play) => {
  it('is silent while the house is not on screen, and goes on when it is back', () => {
    const s = play();
    const out = made.find((n) => n.kind === 'gain')?.gain as Param;
    expect(out.value).toBeGreaterThan(0);
    s.setQuiet(true);
    const notes = made.length;
    vi.advanceTimersByTime(5000);
    expect(out.value).toBe(0);
    expect(made.length).toBe(notes); // (and no notes are made for nobody)
    s.setQuiet(false);
    vi.advanceTimersByTime(500);
    expect(out.value).toBeGreaterThan(0);
    expect(made.length).toBeGreaterThan(notes);
    s.dispose();
  });
});

describe('the controller', () => {
  /** The controller without a scene: only what the window's state reaches */
  function shown() {
    const calls: string[] = [];
    const c = Object.assign(Object.create(HouseController.prototype), {
      visible: true,
      windowHidden: false,
      windowClosed: false,
      scene: { setHidden: (h: boolean) => calls.push(`frames ${h ? 'off' : 'on'}`) },
      interior: { hush: (a: boolean, q: boolean) => calls.push(`rooms ${a} ${q}`) },
      gadgets: { hush: (a: boolean, q: boolean) => calls.push(`gadgets ${a} ${q}`) },
    }) as { onAppState(s: Partial<AppState>): void };
    return { c, calls };
  }

  it('closed to the tray: no frames, no sounds, no music', () => {
    const { c, calls } = shown();
    c.onAppState({ officeHidden: true, officeClosed: true });
    expect(calls).toEqual(['frames off', 'rooms true true', 'gadgets true true']);
    calls.length = 0;
    c.onAppState({ officeHidden: false, officeClosed: false });
    expect(calls).toEqual(['frames on', 'rooms false false', 'gadgets false false']);
  });

  it('minimized: no frames and no running sounds, but the music goes on as the office’s does', () => {
    const { c, calls } = shown();
    c.onAppState({ officeHidden: true, officeClosed: false });
    expect(calls).toEqual(['frames off', 'rooms true false', 'gadgets true false']);
  });
});

describe('a house without a record player', () => {
  it('stops the record that was playing in the last one', () => {
    const stopped = vi.fn();
    const rooms = Object.assign(Object.create(Interior.prototype), {
      levels: [],
      plants: [],
      openings: new Map(),
      waterSound: { stop: () => undefined },
      sound: { stop: stopped },
      atlas: { setFallbacks: () => undefined },
      applyCare: () => undefined,
      built: 0,
    }) as Interior;
    rooms.rebuild(
      {
        data: {
          blueprint: {
            tier: 'cabin',
            connectors: [],
            floors: [],
            expansionSlots: [],
            fixtures: [],
          },
          layout: { expansions: [] },
        },
        plan: { levels: [], items: [], modules: [] },
      } as never,
      [],
    );
    expect(stopped).toHaveBeenCalled();
  });
});
