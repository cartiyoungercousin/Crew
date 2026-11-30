// SfxPlayer against a fake Web Audio context: which sounds start, when, how loud and where

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dbToGain, parseAudioConfig, type AudioConfig } from './audioConfig';
import { Limiter } from './limiter';
import {
  EDGE_GAIN,
  MAX_PAN,
  SfxPlayer,
  distanceGain,
  expandEvent,
  panFor,
  type SfxContext,
} from './sfx';

const config = parseAudioConfig(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
  ),
) as AudioConfig;

interface Voice {
  when: number;
  rate: number;
  gain: number;
  pan: number;
}

function fakeContext(state = 'running') {
  const voices: Voice[] = [];
  let time = 10;
  const ctx = {
    get currentTime() {
      return time;
    },
    state,
    createBufferSource() {
      const node = {
        buffer: null as unknown,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        gainRef: null as { gain: { value: number } } | null,
        connect(target: unknown) {
          (node as { next?: unknown }).next = target;
          return target;
        },
        disconnect: () => undefined,
        start(when?: number) {
          const gainNode = (
            node as { next?: { gain: { value: number }; next?: { pan: { value: number } } } }
          ).next!;
          voices.push({
            when: when ?? 0,
            rate: node.playbackRate.value,
            gain: gainNode.gain.value,
            pan: (gainNode.next as unknown as { pan: { value: number } }).pan.value,
          });
        },
      };
      return node;
    },
    createGain() {
      const node = {
        gain: { value: 1 },
        next: undefined as unknown,
        connect(target: unknown) {
          node.next = target;
          return target;
        },
        disconnect: () => undefined,
      };
      return node;
    },
    createStereoPanner() {
      return { pan: { value: 0 }, connect: () => undefined, disconnect: () => undefined };
    },
    decodeAudioData: () => Promise.resolve({ duration: 0.5 }),
  };
  return { ctx: ctx as unknown as SfxContext, voices, setTime: (t: number) => (time = t) };
}

function setup(options: { rng?: () => number; x?: number | null; state?: string } = {}) {
  const fake = fakeContext(options.state);
  let now = 0;
  const player = new SfxPlayer({
    ctx: fake.ctx,
    destination: {},
    config,
    limiter: new Limiter(),
    fetchBytes: () => Promise.resolve(new ArrayBuffer(8)),
    getScreenX: () => (options.x === undefined ? 0 : options.x),
    rng: options.rng ?? (() => 0.5),
    now: () => now,
  });
  return {
    ...fake,
    player,
    advance: (ms: number) => (now += ms),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('SfxPlayer', () => {
  it('skips a sound whose file is not decoded yet, and plays it once it is', async () => {
    const t = setup();
    expect(t.player.play('press')).toBe(0);
    await t.player.preload(['press']);
    t.advance(100);
    expect(t.player.play('press')).toBe(1);
  });

  it('does nothing while the context is not running (no burst after the first click)', async () => {
    const t = setup({ state: 'suspended' });
    await t.player.preload(['press']);
    expect(t.player.play('press')).toBe(0);
    expect(t.voices).toHaveLength(0);
  });

  it('plays the approval knock twice, 140 ms apart', async () => {
    const t = setup();
    await t.player.preload(['approvalKnock']);
    expect(t.player.play('approvalKnock', { agentId: 'a' })).toBe(2);
    expect(t.voices.map((v) => v.when)).toEqual([10, 10.14]);
  });

  it('plays a handoff as paper and whoosh together', async () => {
    const t = setup();
    await t.player.preload(['handoff', 'handoffPaper', 'handoffWhoosh']);
    expect(t.player.play('handoff')).toBe(2);
    expect(t.voices.map((v) => v.when)).toEqual([10, 10]);
    expect(t.player.lastFile.get('handoffPaper')).toBeDefined();
    expect(t.player.lastFile.get('handoffWhoosh')).toBeDefined();
  });

  it('never plays the same variation twice in a row', async () => {
    let seed = 1;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const t = setup({ rng });
    await t.player.preload(['doneChime']);
    let last: string | undefined;
    for (let i = 0; i < 80; i++) {
      t.advance(1000);
      vi.advanceTimersByTime(1000);
      expect(t.player.play('doneChime')).toBe(1);
      const file = t.player.lastFile.get('doneChime');
      expect(file).not.toBe(last);
      last = file;
    }
  });

  it('varies pitch by up to 4%, footsteps by up to 6%, around each event’s base rate', async () => {
    const chime = config.events['doneChime']!.rate ?? 1;
    const low = setup({ rng: () => 0 });
    await low.player.preload(['doneChime', 'footstepWood']);
    low.player.play('doneChime');
    low.advance(1000);
    low.player.play('footstepWood', { agentId: 'a' });
    expect(low.voices[0]!.rate).toBeCloseTo(0.96 * chime);
    expect(low.voices[1]!.rate).toBeCloseTo(0.94);

    const high = setup({ rng: () => 0.999999 });
    await high.player.preload(['doneChime', 'footstepWood']);
    high.player.play('doneChime');
    high.advance(1000);
    high.player.play('footstepWood', { agentId: 'a' });
    expect(high.voices[0]!.rate).toBeCloseTo(1.04 * chime, 3);
    expect(high.voices[1]!.rate).toBeCloseTo(1.06, 3);
  });

  it('pans and softens a character by where it sits on screen', async () => {
    const left = setup({ x: -1 });
    await left.player.preload(['keyboard']);
    left.player.play('keyboard', { agentId: 'a' });
    expect(left.voices[0]!.pan).toBeCloseTo(-MAX_PAN);

    const middle = setup({ x: 0 });
    await middle.player.preload(['keyboard']);
    middle.player.play('keyboard', { agentId: 'a' });
    expect(middle.voices[0]!.pan).toBe(0);
    expect(left.voices[0]!.gain).toBeCloseTo(middle.voices[0]!.gain * EDGE_GAIN);
    expect(middle.voices[0]!.gain).toBeCloseTo(dbToGain(config.events['keyboard']!.gainDb));
  });

  it('plays UI and event sounds without an agent in the centre', async () => {
    const t = setup({ x: 1 });
    await t.player.preload(['press']);
    t.player.play('press');
    expect(t.voices[0]!.pan).toBe(0);
  });

  it('throttles the stream pop to once per 120 ms and keeps it very quiet', async () => {
    const t = setup();
    await t.player.preload(['streamPop']);
    expect(t.player.play('streamPop', { agentId: 'a' })).toBe(1);
    t.advance(50);
    expect(t.player.play('streamPop', { agentId: 'a' })).toBe(0);
    t.advance(80);
    expect(t.player.play('streamPop', { agentId: 'a' })).toBe(1);
    expect(t.voices[0]!.gain).toBeCloseTo(dbToGain(config.events['streamPop']!.gainDb));
    expect(config.events['streamPop']!.gainDb).toBeLessThanOrEqual(-30);
  });

  it('folds three or more typists into one quieter, centred bed', async () => {
    const t = setup({ x: -1 });
    await t.player.preload(['keyboard']);
    t.player.play('keyboard', { agentId: 'a' });
    t.advance(10);
    t.player.play('keyboard', { agentId: 'b' });
    t.advance(10);
    t.player.play('keyboard', { agentId: 'c' }); // third source: folds
    const folded = t.voices[2]!;
    expect(folded.pan).toBe(0);
    expect(folded.gain).toBeLessThan(t.voices[0]!.gain);
  });

  it('frees the voice when the sound ends, so the cap is never leaked', async () => {
    const t = setup();
    await t.player.preload(['press']);
    for (let i = 0; i < 10; i++) {
      t.advance(100);
      t.player.play('press');
    }
    vi.advanceTimersByTime(2000); // the safety timer frees every voice
    t.advance(1000);
    expect(t.player.play('press')).toBe(1);
  });

  it('plays the coin clink at the pitch the combo asks for (rateScale), nearly in tune', async () => {
    const t = setup({ rng: () => 0.5 });
    await t.player.preload(['coin']);
    expect(config.events['coin']?.files).toHaveLength(4);
    t.player.play('coin', { rateScale: 1 });
    t.advance(200);
    t.player.play('coin', { rateScale: 2 });
    const base = config.events['coin']!.rate ?? 1;
    expect(t.voices[0]!.rate).toBeCloseTo(base, 3);
    expect(t.voices[1]!.rate).toBeCloseTo(2 * base, 3);
    expect(config.events['coin']?.pitchVariance).toBeLessThan(0.02);
  });

  it('plays an event at its base rate from audio.json (lower and warmer than the raw file)', async () => {
    const t = setup({ rng: () => 0.5 });
    await t.player.preload(['press']);
    t.player.play('press');
    expect(t.voices[0]!.rate).toBeCloseTo(config.events['press']!.rate!, 3);
    expect(t.voices[0]!.rate).toBeLessThan(1);
  });

  it('throttles coin clinks to the event’s rate (a flood of arrivals never machine-guns)', async () => {
    const t = setup();
    await t.player.preload(['coin']);
    const perSecond = config.events['coin']!.maxPerSecond!;
    let played = 0;
    for (let i = 0; i < 40; i++) {
      t.advance(25); // 40 requests in a second
      played += t.player.play('coin');
      vi.advanceTimersByTime(25);
    }
    expect(played).toBeLessThanOrEqual(perSecond + 1);
    expect(played).toBeGreaterThan(2);
  });

  it('never lets coins take a priority voice: a done chime still plays when the cap is full', async () => {
    const t = setup();
    await t.player.preload(['coin', 'doneChime']);
    for (let i = 0; i < 12; i++) {
      t.advance(200);
      t.player.play('coin');
    }
    t.advance(200);
    expect(t.player.play('doneChime')).toBe(1);
  });

  it('ignores unknown events', async () => {
    const t = setup();
    expect(t.player.play('nope')).toBe(0);
  });
});

describe('sfx helpers', () => {
  it('expandEvent handles repeat, layers, unknown names and cycles', () => {
    expect(expandEvent('nope', config.events)).toEqual([]);
    const cyc = {
      a: { files: [], gainDb: 0, layers: ['b'] },
      b: { files: [], gainDb: 0, layers: ['a'] },
    };
    expect(expandEvent('a', cyc)).toEqual([]);
  });

  it('panFor and distanceGain stay in range', () => {
    expect(panFor(null)).toBe(0);
    expect(panFor(5)).toBeCloseTo(MAX_PAN);
    expect(panFor(-0.5)).toBeCloseTo(-0.5 * MAX_PAN);
    expect(distanceGain(0)).toBe(1);
    expect(distanceGain(1)).toBeCloseTo(EDGE_GAIN);
    expect(distanceGain(-1)).toBeCloseTo(EDGE_GAIN);
    expect(distanceGain(3)).toBeLessThan(EDGE_GAIN);
    expect(distanceGain(3)).toBeGreaterThanOrEqual(0.4);
    expect(distanceGain(null)).toBe(1);
  });
});
