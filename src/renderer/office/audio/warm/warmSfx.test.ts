// The Warm kit through the real SfxPlayer (fake Web Audio)

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAudioConfig, type AudioConfig } from '../audioConfig';
import { Limiter } from '../limiter';
import { SYNTH_SLICE_MS, SfxPlayer, expandEvent, type SfxContext } from '../sfx';
import { WARM_FOLEY_TONE, WarmSynth, applyWarmKit } from './kit';
import { WARM_RECIPES, parseWarmId, recipeFor, warmId } from './recipes';

const classic = parseAudioConfig(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../../assets/audio/audio.json'), 'utf8'),
  ),
) as AudioConfig;
const warm = applyWarmKit(classic);

interface Voice {
  buffer: { id: string; duration: number };
  rate: number;
  gain: number;
  pan: number;
  lowpass: number | null;
}

function fakeContext() {
  const voices: Voice[] = [];
  const ctx = {
    currentTime: 10,
    state: 'running',
    createBufferSource() {
      const node = {
        buffer: null as unknown,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        next: null as unknown,
        connect(target: unknown) {
          node.next = target;
          return target;
        },
        disconnect: () => undefined,
        start() {
          // walk source -> (filter ->) gain -> panner
          let lowpass: number | null = null;
          let at = node.next as { frequency?: { value: number }; gain?: unknown; next?: unknown };
          if (at.frequency) {
            lowpass = at.frequency.value;
            at = at.next as typeof at;
          }
          const gainNode = at as unknown as {
            gain: { value: number };
            next: { pan: { value: number } };
          };
          voices.push({
            buffer: node.buffer as Voice['buffer'],
            rate: node.playbackRate.value,
            gain: gainNode.gain.value,
            pan: gainNode.next.pan.value,
            lowpass,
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
    createBiquadFilter() {
      const node = {
        type: '',
        frequency: { value: 0 },
        Q: { value: 0 },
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
    decodeAudioData: () => Promise.resolve({ duration: 0.4 }),
  };
  return { ctx: ctx as unknown as SfxContext, voices };
}

function setup(
  options: { config?: AudioConfig; rng?: () => number; idle?: (cb: () => void) => void } = {},
) {
  const fake = fakeContext();
  let now = 0;
  const rendered: string[] = [];
  const synth = new WarmSynth((samples, sampleRate) => ({ duration: samples.length / sampleRate }));
  const original = synth.render.bind(synth);
  synth.render = (id: string) => {
    rendered.push(id);
    const buffer = original(id);
    return buffer ? Object.assign(buffer, { id }) : null;
  };
  const player = new SfxPlayer({
    ctx: fake.ctx,
    destination: {},
    config: options.config ?? warm,
    limiter: new Limiter(),
    fetchBytes: () => Promise.resolve(new ArrayBuffer(8)),
    synth,
    idle: options.idle ?? ((cb) => void queueMicrotask(cb)),
    getScreenX: () => 0,
    rng: options.rng ?? (() => 0.5),
    now: () => now,
  });
  return {
    ...fake,
    player,
    synth,
    rendered,
    /** Time passes: the limiter's clock moves and the voices that have finished are released */
    advance: (ms: number) => {
      now += ms;
      vi.advanceTimersByTime(3000);
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('applyWarmKit', () => {
  it('replaces every cue the kit makes with made ids, no gain or rate (the buffers carry the mix)', () => {
    for (const recipe of WARM_RECIPES) {
      const def = warm.events[recipe.event]!;
      expect(def.files, recipe.event).toHaveLength(recipe.variants.length);
      def.files.forEach((id, i) => expect(id).toBe(warmId(recipe.event, i)));
      expect(def.gainDb, recipe.event).toBe(0);
      expect(def.rate, recipe.event).toBe(1);
      expect(def.pitchVariance!, recipe.event).toBeLessThanOrEqual(0.01);
      expect(def.maxPerSecond, recipe.event).toBe(recipe.maxPerSecond);
    }
  });

  it('keeps the organic recordings: footsteps, chair creak, paper, whoosh and page flip', () => {
    for (const e of ['footstepWood', 'chairCreak', 'handoffPaper', 'handoffWhoosh', 'pageFlip']) {
      expect(warm.events[e]!.files, e).toEqual(classic.events[e]!.files);
      expect(warm.events[e]!.files.every((f) => parseWarmId(f) === null)).toBe(true);
    }
    // footsteps and the creak are not touched at all
    expect(warm.events['footstepWood']).toEqual(classic.events['footstepWood']);
    expect(warm.events['chairCreak']).toEqual(classic.events['chairCreak']);
    // the handoff is still paper + whoosh layered
    expect(expandEvent('handoff', warm.events).map((p) => p.event)).toEqual([
      'handoffPaper',
      'handoffWhoosh',
    ]);
  });

  it('softens the two hissy recordings with a low-pass and a little make-up gain, in the Warm style only', () => {
    for (const e of WARM_FOLEY_TONE.events) {
      expect(warm.events[e]!.lowpassHz, e).toBe(WARM_FOLEY_TONE.lowpassHz);
      expect(warm.events[e]!.gainDb, e).toBe(classic.events[e]!.gainDb + WARM_FOLEY_TONE.makeupDb);
      expect(classic.events[e]!.lowpassHz, e).toBeUndefined();
    }
  });

  it('does not change the Classic config', () => {
    expect(classic.events['press']!.files[0]).toBe('audio/sfx/press/click_001');
    expect(classic.events['coin']!.stepped).toBeUndefined();
    expect(classic.events['toggleOn']).toBeUndefined();
  });

  it('gives the knock one ding-dong (no repeat), the alarm three rings, the coin its steps and toggle the rising pair', () => {
    expect(warm.events['approvalKnock']!.repeat).toBeUndefined();
    expect(expandEvent('approvalKnock', warm.events)).toHaveLength(1);
    expect(expandEvent('alarmRing', warm.events).map((p) => p.delayMs)).toEqual([0, 640, 1280]);
    expect(warm.events['coin']!.stepped).toBe(true);
    expect(warm.events['coin']!.files).toHaveLength(6);
    expect(warm.events['toggle']).toEqual(warm.events['toggleOn']);
    expect(warm.events['stingerDone']!.kind).toBe('stinger');
  });

  it('matches the effects the app plays: every event name in the triggers exists in both styles', () => {
    const triggered = [
      'streamPop',
      'approvalKnock',
      'stingerApproval',
      'doneChime',
      'stingerDone',
      'errorThud',
      'stingerError',
      'subagentPop',
      'commandClunk',
      'chairCreak',
      'handoff',
      'keyboard',
      'pageFlip',
      'footstepWood',
      'hover',
      'press',
      'toggle',
      'panelOpen',
      'panelClose',
      'alarmRing',
      'ring',
      'coin',
    ];
    for (const e of triggered) {
      expect(warm.events[e], `warm ${e}`).toBeDefined();
      expect(classic.events[e], `classic ${e}`).toBeDefined();
    }
  });
});

describe('WarmSynth', () => {
  it('owns the made ids only, and renders one into a buffer of the right length', () => {
    const synth = new WarmSynth((samples, sampleRate) => ({
      duration: samples.length / sampleRate,
    }));
    expect(synth.owns('synth:warm/doneChime/0')).toBe(true);
    expect(synth.owns('audio/sfx/press/click_001')).toBe(false);
    const buffer = synth.render('synth:warm/doneChime/0')!;
    expect(buffer.duration).toBeGreaterThan(0.8);
    expect(buffer.duration).toBeLessThan(1.2);
    expect(synth.render('synth:warm/nope/0')).toBeNull();
    expect(synth.render('synth:warm/doneChime/9')).toBeNull();
    expect(synth.render('audio/sfx/press/click_001')).toBeNull();
    expect(synth.rendered).toBe(1);
    expect(synth.renderedMs).toBeGreaterThanOrEqual(0);
  });
});

describe('SfxPlayer with made sounds', () => {
  it('renders a made sound the first time it is needed (never skipped, never fetched) and then reuses the buffer', () => {
    const t = setup();
    expect(t.player.play('press')).toBe(1);
    expect(t.rendered).toHaveLength(1);
    t.advance(100);
    // press has 3 variations: play until the same one comes round again, the buffer is not rendered
    // twice
    for (let i = 0; i < 12; i++) {
      t.player.play('press');
      t.advance(100);
    }
    expect(t.rendered.length).toBeLessThanOrEqual(3);
    expect(new Set(t.rendered).size).toBe(t.rendered.length);
    for (const id of t.rendered) expect(parseWarmId(id)).not.toBeNull();
  });

  it('never plays the same variation twice in a row, and obeys the per-cue rate limit', () => {
    const t = setup({ rng: () => 0.5 });
    let last = '';
    for (let i = 0; i < 20; i++) {
      t.player.play('streamPop');
      const now = t.player.lastFile.get('streamPop')!;
      if (i > 0) expect(now).not.toBe(last);
      last = now;
      t.advance(130); // above the 120 ms stream-pop floor
    }
    // too fast: 30 ms later the limiter refuses
    expect(t.player.play('streamPop')).toBe(1);
    t.advance(30);
    expect(t.player.play('streamPop')).toBe(0);
  });

  it('plays the coin of the combo step, not a random one, and ignores the rate scale', () => {
    const t = setup();
    for (let step = 0; step < 6; step++) {
      t.player.play('coin', { step, rateScale: 3 });
      expect(t.player.lastFile.get('coin'), `step ${step}`).toBe(warmId('coin', step));
      t.advance(200);
    }
    // past the top it holds the top note
    t.player.play('coin', { step: 11 });
    expect(t.player.lastFile.get('coin')).toBe(warmId('coin', 5));
    t.advance(200);
    // every coin voice played at the natural rate (the pitch is in the buffer), within the tiny
    // variance
    for (const v of t.voices) expect(Math.abs(v.rate - 1)).toBeLessThan(0.0035);
  });

  it('still raises the Classic clink by rate (rateScale) and ignores the step', async () => {
    const t = setup({ config: classic });
    await t.player.preload(['coin']);
    t.player.play('coin', { step: 3, rateScale: 2 });
    expect(t.voices).toHaveLength(1);
    expect(t.voices[0]!.rate).toBeCloseTo(classic.events['coin']!.rate! * 2, 1);
  });

  it('plays the knock as one ding-dong and the alarm as three, through the limiter', () => {
    const t = setup();
    expect(t.player.play('approvalKnock')).toBe(1);
    expect(t.player.play('alarmRing')).toBe(3);
  });

  it('keeps tonal cues in tune: the random pitch variation stays under 7 cents either way', () => {
    for (const recipe of WARM_RECIPES) {
      const cents = 1200 * Math.log2(1 + recipe.pitchVariance);
      // the typing thock is noise, not a note: it may wander a little more
      expect(cents, recipe.event).toBeLessThanOrEqual(recipe.event === 'keyboard' ? 18 : 7);
    }
    const t = setup({ rng: () => 1 });
    t.player.play('doneChime');
    expect(t.voices[0]!.rate).toBeCloseTo(1.003, 5);
  });

  it('pans a made sound like any other and leaves the foley recordings to their own files', () => {
    const t = setup();
    t.player.play('press', { agentId: 'a' });
    expect(t.voices[0]!.pan).toBe(0); // getScreenX gives the middle
  });

  it('puts the soft low-pass on the paper and page flip (Warm) and not on anything else', async () => {
    const t = setup();
    await t.player.preload(['pageFlip', 'footstepWood', 'press']);
    t.player.play('pageFlip');
    t.advance(100);
    t.player.play('footstepWood');
    t.advance(100);
    t.player.play('press');
    expect(t.voices.map((v) => v.lowpass)).toEqual([WARM_FOLEY_TONE.lowpassHz, null, null]);
  });

  it('warms up made sounds in short idle slices, never one long block, and resolves once all are ready', async () => {
    const callbacks: (() => void)[] = [];
    let clock = 0;
    const fake = fakeContext();
    const synth = new WarmSynth((s, sr) => ({ duration: s.length / sr }));
    // a clock that advances 2 ms per render so a slice holds exactly three of them
    const render = synth.render.bind(synth);
    synth.render = (id) => {
      clock += 2;
      return render(id);
    };
    const player = new SfxPlayer({
      ctx: fake.ctx,
      destination: {},
      config: warm,
      limiter: new Limiter(),
      fetchBytes: () => Promise.resolve(null),
      synth,
      idle: (cb) => void callbacks.push(cb),
      now: () => clock,
    });
    let done = false;
    void player.preload(['doneChime', 'press', 'hover']).then(() => (done = true));
    expect(callbacks).toHaveLength(1);
    expect(synth.rendered).toBe(0);
    let slices = 0;
    while (callbacks.length > 0) {
      const before = synth.rendered;
      callbacks.shift()!();
      slices++;
      expect(synth.rendered - before).toBeLessThanOrEqual(Math.ceil(SYNTH_SLICE_MS / 2));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(synth.rendered).toBe(9); // 3 + 3 + 3 variations
    expect(slices).toBeGreaterThan(1);
    expect(player.isReady(warmId('doneChime', 0))).toBe(true);
  });

  it('swaps the style: Classic ids and made ids live side by side in the cache', async () => {
    const t = setup({ config: classic });
    await t.player.preload(['press']);
    t.advance(100);
    expect(t.player.play('press')).toBe(1);
    expect(t.player.lastFile.get('press')).toMatch(/^audio\/sfx\/press\//);
    t.player.setConfig(warm);
    expect(t.player.hasEvent('toggleOn')).toBe(true);
    t.advance(100);
    expect(t.player.play('press')).toBe(1);
    expect(parseWarmId(t.player.lastFile.get('press')!)).not.toBeNull();
    t.player.setConfig(classic);
    expect(t.player.hasEvent('toggleOn')).toBe(false);
    t.advance(100);
    expect(t.player.play('press')).toBe(1);
    expect(t.player.lastFile.get('press')).toMatch(/^audio\/sfx\/press\//);
  });

  it('skips (and does not throw for) a made id the synth cannot make', () => {
    const t = setup({
      config: { ...warm, events: { x: { files: ['synth:warm/missing/0'], gainDb: 0 } } },
    });
    expect(t.player.play('x')).toBe(0);
    expect(recipeFor('missing')).toBeUndefined();
  });
});
