import { describe, expect, it } from 'vitest';
import {
  BED_GAIN_SCALE,
  BED_INTERVAL_MS,
  Limiter,
  MAX_VOICES,
  PRIORITY_EXTRA_VOICES,
  STREAM_POP_GLOBAL_MIN_MS,
  STREAM_POP_MIN_MS,
  type PlayRequest,
} from './limiter';

const req = (key: string, extra: Partial<PlayRequest> = {}): PlayRequest => ({
  key,
  minIntervalMs: 0,
  ...extra,
});

describe('Limiter voices', () => {
  it('allows at most 6 sounds at once and frees a voice on release', () => {
    const limiter = new Limiter();
    for (let i = 0; i < MAX_VOICES; i++) {
      expect(limiter.request(req(`k${i}`), 0).play).toBe(true);
    }
    expect(limiter.active).toBe(6);
    expect(limiter.request(req('extra'), 0)).toMatchObject({ play: false, reason: 'voices' });
    limiter.release();
    expect(limiter.request(req('extra'), 0).play).toBe(true);
  });

  it('lets priority sounds use a couple of extra voices', () => {
    const limiter = new Limiter();
    for (let i = 0; i < MAX_VOICES; i++) limiter.request(req(`k${i}`), 0);
    for (let i = 0; i < PRIORITY_EXTRA_VOICES; i++) {
      expect(limiter.request(req(`p${i}`, { priority: true }), 0).play).toBe(true);
    }
    expect(limiter.request(req('p-more', { priority: true }), 0).play).toBe(false);
  });

  it('never goes below zero voices', () => {
    const limiter = new Limiter();
    limiter.release();
    limiter.release();
    expect(limiter.active).toBe(0);
  });
});

describe('Limiter intervals', () => {
  it('enforces a minimum interval per key, but not between different keys', () => {
    const limiter = new Limiter();
    expect(limiter.request(req('a', { minIntervalMs: 100 }), 1000).play).toBe(true);
    expect(limiter.request(req('a', { minIntervalMs: 100 }), 1050)).toMatchObject({
      play: false,
      reason: 'interval',
    });
    expect(limiter.request(req('b', { minIntervalMs: 100 }), 1050).play).toBe(true);
    expect(limiter.request(req('a', { minIntervalMs: 100 }), 1100).play).toBe(true);
  });

  it('does not count a refused sound as a voice', () => {
    const limiter = new Limiter();
    limiter.request(req('a', { minIntervalMs: 100 }), 0);
    limiter.request(req('a', { minIntervalMs: 100 }), 10);
    expect(limiter.active).toBe(1);
  });

  it('plays the stream pop at most once per 120 ms, even if the event allows more', () => {
    const limiter = new Limiter();
    const pop = (now: number) =>
      limiter.request(req('streamPop:a', { event: 'streamPop', minIntervalMs: 10 }), now).play;
    expect(pop(0)).toBe(true);
    expect(pop(60)).toBe(false);
    expect(pop(STREAM_POP_MIN_MS - 1)).toBe(false);
    expect(pop(STREAM_POP_MIN_MS)).toBe(true);
  });

  it('caps the stream pops of every agent together, so four agents streaming are not a patter of thirty a second', () => {
    const limiter = new Limiter();
    const pop = (agent: string, now: number) => {
      const d = limiter.request(
        req(`streamPop:${agent}`, { event: 'streamPop', agentId: agent, minIntervalMs: 125 }),
        now,
      );
      if (d.play) limiter.release();
      return d.play;
    };
    let played = 0;
    // four agents, each sending a chunk every 20 ms for a second
    for (let t = 0; t < 1000; t += 20)
      for (const a of ['a', 'b', 'c', 'd']) if (pop(a, t)) played++;
    expect(played).toBeLessThanOrEqual(Math.ceil(1000 / STREAM_POP_GLOBAL_MIN_MS));
    expect(played).toBeGreaterThanOrEqual(8);
    // other events are not held by the pops
    expect(limiter.request(req('press:'), 5).play).toBe(true);
  });
});

describe('Limiter footstep and typing beds', () => {
  const step = (limiter: Limiter, agent: string, now: number) =>
    limiter.request(
      req(`footstepWood:${agent}`, {
        event: 'footstepWood',
        agentId: agent,
        group: 'footstep',
        minIntervalMs: 160,
      }),
      now,
    );

  it('plays one or two walkers normally, at full gain and each at their own position', () => {
    const limiter = new Limiter();
    expect(step(limiter, 'a', 0)).toMatchObject({ play: true, folded: false, gainScale: 1 });
    expect(step(limiter, 'b', 10)).toMatchObject({ play: true, folded: false, gainScale: 1 });
  });

  it('folds three or more walkers into one quieter bed', () => {
    const limiter = new Limiter();
    step(limiter, 'a', 0);
    step(limiter, 'b', 10);
    const third = step(limiter, 'c', 20);
    expect(limiter.activeSources('footstep', 20)).toBe(3);
    expect(third).toMatchObject({ play: true, folded: true, gainScale: BED_GAIN_SCALE });
    expect(BED_GAIN_SCALE).toBeLessThan(1);
    // The bed has one shared pace: other agents' steps inside it are dropped.
    expect(step(limiter, 'a', 150)).toMatchObject({ play: false, folded: true });
    expect(step(limiter, 'b', 200).play).toBe(false);
    expect(step(limiter, 'c', 20 + BED_INTERVAL_MS.footstep)).toMatchObject({
      play: true,
      folded: true,
    });
  });

  it('keeps typing and footsteps as separate beds', () => {
    const limiter = new Limiter();
    for (const [i, a] of ['a', 'b', 'c'].entries()) step(limiter, a, i);
    const typing = limiter.request(
      req('keyboard:a', { event: 'keyboard', agentId: 'a', group: 'typing', minIntervalMs: 100 }),
      30,
    );
    expect(typing).toMatchObject({ play: true, folded: false });
  });

  it('stops folding once the extra sources go quiet', () => {
    const limiter = new Limiter();
    step(limiter, 'a', 0);
    step(limiter, 'b', 0);
    step(limiter, 'c', 0);
    expect(step(limiter, 'a', 5000)).toMatchObject({ play: true, folded: false, gainScale: 1 });
    expect(limiter.activeSources('footstep', 5000)).toBe(1);
  });

  it('reset() forgets everything', () => {
    const limiter = new Limiter();
    limiter.request(req('a', { minIntervalMs: 1000 }), 0);
    limiter.reset();
    expect(limiter.active).toBe(0);
    expect(limiter.request(req('a', { minIntervalMs: 1000 }), 1).play).toBe(true);
  });
});
