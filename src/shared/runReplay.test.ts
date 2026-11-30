import { describe, expect, it } from 'vitest';
import { EventScript } from './runFixture';
import { buildRunFlow } from './runGraph';
import { RunBuilder } from './runRecord';
import {
  MAX_FRAME_MS,
  MIN_FRAME_MS,
  delayAfter,
  frameDelay,
  frameOf,
  initialReplay,
  replayFrames,
  replayReducer,
  shownAt,
  type ReplayAction,
  type ReplayState,
} from './runReplay';
import type { AgentEvent } from './events';

function frames() {
  const s = new EventScript().start('Replay me');
  s.wait(500).tool('Read', 'read', 'a.ts', { ms: 200 });
  s.wait(30_000).tool('Edit', 'edit', 'a.ts', { ms: 300 });
  s.wait(100).say('Done').end();
  const first = s.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, { agentName: 'Scout', roomId: null, terminal: false });
  for (const e of s.events.slice(1)) builder.push(e);
  return replayFrames(buildRunFlow(builder.turn));
}

const run = (state: ReplayState, count: number, ...actions: ReplayAction[]): ReplayState =>
  actions.reduce((s, a) => replayReducer(s, a, count), state);

describe('replayFrames', () => {
  it('is every node in time order with its time since the start, the prompt first', () => {
    const f = frames();
    expect(f.map((x) => x.id)).toEqual(['prompt', 'tool-1', 'tool-2', 'm1', 'end']);
    expect(f[0]!.offset).toBe(0);
    expect(f[1]!.offset).toBe(500);
    expect(f[2]!.offset).toBe(500 + 200 + 30_000);
    for (let i = 1; i < f.length; i++)
      expect(f[i]!.offset).toBeGreaterThanOrEqual(f[i - 1]!.offset);
  });

  it('finds the frame of a node and what has been shown by then', () => {
    const f = frames();
    expect(frameOf(f, 'tool-2')).toBe(2);
    expect(frameOf(f, 'nope')).toBe(-1);
    expect([...shownAt(f, 1)]).toEqual(['prompt', 'tool-1']);
    expect(shownAt(f, 99).size).toBe(f.length);
  });
});

describe('frameDelay', () => {
  it('squeezes long and short gaps into a watchable range, then speeds up', () => {
    expect(frameDelay(5, 1)).toBe(MIN_FRAME_MS);
    expect(frameDelay(30_000, 1)).toBe(MAX_FRAME_MS);
    expect(frameDelay(800, 1)).toBe(800);
    expect(frameDelay(800, 4)).toBe(200);
    expect(frameDelay(5, 4)).toBe(95);
    expect(frameDelay(0, 1000)).toBe(60); // never a busy loop
  });

  it('is the wait after a frame, and nothing after the last', () => {
    const f = frames();
    expect(delayAfter(f, 0, 1)).toBe(500);
    expect(delayAfter(f, 1, 1)).toBe(MAX_FRAME_MS);
    expect(delayAfter(f, f.length - 1, 1)).toBe(0);
    expect(delayAfter([], 0, 1)).toBe(0);
  });
});

describe('replayReducer', () => {
  it('plays, pauses and toggles', () => {
    expect(run(initialReplay, 5, { type: 'play' }).playing).toBe(true);
    expect(run(initialReplay, 5, { type: 'play' }, { type: 'pause' }).playing).toBe(false);
    expect(run(initialReplay, 5, { type: 'toggle' }, { type: 'toggle' }).playing).toBe(false);
    expect(run(initialReplay, 0, { type: 'play' }).playing).toBe(false); // nothing to play
  });

  it('ticks forward while playing and stops on the last frame', () => {
    const s = run(initialReplay, 3, { type: 'play' }, { type: 'tick' });
    expect(s).toMatchObject({ index: 1, playing: true });
    const end = run(s, 3, { type: 'tick' });
    expect(end).toMatchObject({ index: 2, playing: false });
    expect(run(end, 3, { type: 'tick' }).index).toBe(2);
  });

  it('does not tick while paused', () => {
    expect(run(initialReplay, 3, { type: 'tick' }).index).toBe(0);
  });

  it('pressing play at the end starts over', () => {
    const atEnd = run({ ...initialReplay, index: 2 }, 3, { type: 'play' });
    expect(atEnd).toMatchObject({ index: 0, playing: true });
  });

  it('steps one frame either way, pauses, and never leaves the range', () => {
    const s = run({ ...initialReplay, playing: true }, 4, { type: 'step', by: 1 });
    expect(s).toMatchObject({ index: 1, playing: false });
    expect(run(s, 4, { type: 'step', by: -5 }).index).toBe(0);
    expect(run(s, 4, { type: 'step', by: 99 }).index).toBe(3);
  });

  it('seeks to a frame (clamped) without stopping playback', () => {
    const s = run({ ...initialReplay, playing: true }, 10, { type: 'seek', index: 6 });
    expect(s).toMatchObject({ index: 6, playing: true });
    expect(run(s, 10, { type: 'seek', index: 99 }).index).toBe(9);
    expect(run(s, 10, { type: 'seek', index: -4 }).index).toBe(0);
  });

  it('changes speed and restarts', () => {
    expect(run(initialReplay, 3, { type: 'speed', speed: 4 }).speed).toBe(4);
    expect(run({ index: 2, playing: true, speed: 4 }, 3, { type: 'restart' })).toEqual({
      index: 0,
      playing: false,
      speed: 4,
    });
  });
});
