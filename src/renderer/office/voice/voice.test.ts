import { describe, expect, it, vi } from 'vitest';
import type { NarrationMessage } from '@shared/narration';
import { duck, setDuckHandler } from './duck';
import {
  SILENT_CAPTION_MS,
  SpeechController,
  type SpeechAgent,
  type SpeechSettings,
  type SynthLike,
  type UtteranceLike,
} from './speech';
import { MAX_QUEUED, STALE_MS, SpeechQueue } from './speechQueue';
import { isDue, secondsLeft, startPreview } from './voicePreview';
import { localVoicesOf, pickVoice, speechVolume } from './voices';

const msg = (agentId: string, text: string, urgent = false): NarrationMessage => ({
  agentId,
  text,
  caption: text,
  urgent,
  ts: 0,
});

describe('voices', () => {
  const voices = [
    { name: 'Google UK English', localService: false },
    { name: 'Microsoft David', localService: true, lang: 'en-US' },
    { name: 'Microsoft Zira', localService: true, lang: 'en-US' },
  ];

  it('never offers network voices', () => {
    expect(localVoicesOf(voices).map((v) => v.name)).toEqual(['Microsoft David', 'Microsoft Zira']);
  });

  it('uses the stored voice when it is local, otherwise the first local voice', () => {
    expect(pickVoice(voices, 'Microsoft Zira')?.name).toBe('Microsoft Zira');
    expect(pickVoice(voices, null)?.name).toBe('Microsoft David');
    expect(pickVoice(voices, 'Not Installed')?.name).toBe('Microsoft David');
  });

  it('never falls back to a network voice, even when it is named or is the only one', () => {
    expect(pickVoice(voices, 'Google UK English')?.name).toBe('Microsoft David');
    expect(pickVoice([voices[0]!], null)).toBeNull();
    expect(pickVoice([], null)).toBeNull();
  });

  it('volume is voice x master, clamped', () => {
    expect(speechVolume(0.8, 0.5)).toBeCloseTo(0.4);
    expect(speechVolume(1, 1)).toBe(1);
    expect(speechVolume(0, 1)).toBe(0);
    expect(speechVolume(2, 2)).toBe(1);
    expect(speechVolume(NaN, 1)).toBe(0);
  });
});

describe('SpeechQueue', () => {
  const make = () => {
    let now = 0;
    return { queue: new SpeechQueue(() => now), advance: (ms: number) => (now += ms) };
  };

  it('is first in, first out', () => {
    const { queue } = make();
    queue.push(msg('a', 'one'));
    queue.push(msg('a', 'two'));
    expect(queue.next()?.text).toBe('one');
    expect(queue.next()?.text).toBe('two');
    expect(queue.next()).toBeNull();
  });

  it('drops stale non-urgent lines but never stale urgent ones', () => {
    const { queue, advance } = make();
    queue.push(msg('a', 'old news'));
    queue.push(msg('a', 'old but urgent', true));
    queue.push(msg('b', 'more old news'));
    advance(STALE_MS + 1);
    queue.push(msg('b', 'fresh'));
    expect(queue.next()?.text).toBe('old but urgent');
    expect(queue.next()?.text).toBe('fresh');
    expect(queue.next()).toBeNull();
  });

  it('a line exactly at the limit is still spoken', () => {
    const { queue, advance } = make();
    queue.push(msg('a', 'edge'));
    advance(STALE_MS);
    expect(queue.next()?.text).toBe('edge');
  });

  it('urgent lines go ahead of waiting non-urgent ones, keeping their own order', () => {
    const { queue } = make();
    queue.push(msg('a', 'n1'));
    queue.push(msg('a', 'n2'));
    queue.push(msg('a', 'u1', true));
    queue.push(msg('a', 'u2', true));
    expect([queue.next(), queue.next(), queue.next(), queue.next()].map((m) => m?.text)).toEqual([
      'u1',
      'u2',
      'n1',
      'n2',
    ]);
  });

  it('keeps at most MAX_QUEUED lines, dropping the oldest non-urgent first', () => {
    const { queue } = make();
    queue.push(msg('a', 'u', true));
    for (let i = 0; i < MAX_QUEUED + 3; i++) queue.push(msg('a', `n${i}`));
    expect(queue.length).toBe(MAX_QUEUED);
    expect(queue.next()?.text).toBe('u');
    expect(queue.next()?.text).toBe('n4');
  });

  it('can forget one agent or everything', () => {
    const { queue } = make();
    queue.push(msg('a', 'x'));
    queue.push(msg('b', 'y'));
    queue.clearAgent('a');
    expect(queue.next()?.text).toBe('y');
    queue.push(msg('b', 'z'));
    queue.clear();
    expect(queue.next()).toBeNull();
  });
});

describe('SpeechController', () => {
  function setup(
    options: {
      settings?: Partial<SpeechSettings>;
      agents?: Record<string, SpeechAgent>;
      voices?: { name: string; localService: boolean; lang?: string }[];
    } = {},
  ) {
    let now = 0;
    const settings: SpeechSettings = {
      master: 0.5,
      voice: 0.8,
      muted: false,
      narration: true,
      ...options.settings,
    };
    const agents: Record<string, SpeechAgent> = options.agents ?? {
      a: { voice: 'Microsoft Zira', muted: false },
      b: { voice: null, muted: false },
    };
    const spoken: { text: string; voice: unknown; volume: number }[] = [];
    const utterances: UtteranceLike[] = [];
    const captions: [string, string | null][] = [];
    const ducks: boolean[] = [];
    const timers: { fn: () => void; ms: number; live: boolean }[] = [];
    let cancels = 0;
    const synth: SynthLike = {
      speak: (u) => {
        utterances.push(u);
        const entry = u as UtteranceLike & { text: string };
        spoken.push({ text: entry.text, voice: u.voice, volume: u.volume });
      },
      cancel: () => cancels++,
      getVoices: () =>
        options.voices ?? [
          { name: 'Network Voice', localService: false },
          { name: 'Microsoft David', localService: true, lang: 'en-US' },
          { name: 'Microsoft Zira', localService: true, lang: 'en-US' },
        ],
    };
    const controller = new SpeechController({
      synth,
      makeUtterance: (text) =>
        ({ text, voice: null, volume: 1, lang: '', onend: null, onerror: null }) as UtteranceLike,
      now: () => now,
      schedule: (fn, ms) => {
        const t = { fn, ms, live: true };
        timers.push(t);
        return () => (t.live = false);
      },
      getSettings: () => settings,
      getAgent: (id) => agents[id] ?? null,
      showCaption: (id, c) => captions.push([id, c]),
      duck: (on) => ducks.push(on),
    });
    return {
      controller,
      spoken,
      utterances,
      captions,
      ducks,
      timers,
      settings,
      agents,
      advance: (ms: number) => (now += ms),
      cancels: () => cancels,
    };
  }

  it("speaks with the agent's stored voice at voice x master volume, with a caption and ducking", () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'Done. I changed 2 files.'));
    expect(t.spoken).toHaveLength(1);
    expect((t.spoken[0]!.voice as { name: string }).name).toBe('Microsoft Zira');
    expect(t.spoken[0]!.volume).toBeCloseTo(0.4);
    expect(t.captions).toEqual([['a', 'Done. I changed 2 files.']]);
    expect(t.ducks).toEqual([true]);
    t.utterances[0]!.onend!();
    expect(t.captions.at(-1)).toEqual(['a', null]);
    expect(t.ducks).toEqual([true, false]);
  });

  it('falls back to the first local voice, never a network voice', () => {
    const t = setup();
    t.controller.enqueue(msg('b', 'hello'));
    expect((t.spoken[0]!.voice as { name: string }).name).toBe('Microsoft David');
    const onlyNetwork = setup({ voices: [{ name: 'Net', localService: false }] });
    onlyNetwork.controller.enqueue(msg('a', 'hello'));
    expect(onlyNetwork.spoken).toEqual([]);
    expect(onlyNetwork.captions).toEqual([['a', 'hello']]);
  });

  it('is silent when audio is muted or the volume is zero, but still shows the caption', () => {
    for (const settings of [{ muted: true }, { voice: 0 }, { master: 0 }]) {
      const t = setup({ settings });
      t.controller.enqueue(msg('a', 'quiet please'));
      expect(t.spoken).toEqual([]);
      expect(t.captions).toEqual([['a', 'quiet please']]);
      expect(t.ducks).toEqual([]);
      t.timers.find((x) => x.ms === SILENT_CAPTION_MS)!.fn();
      expect(t.captions.at(-1)).toEqual(['a', null]);
    }
  });

  it('queues lines and speaks them one after another', () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'first'));
    t.controller.enqueue(msg('b', 'second'));
    expect(t.spoken.map((s) => s.text)).toEqual(['first']);
    t.utterances[0]!.onend!();
    expect(t.spoken.map((s) => s.text)).toEqual(['first', 'second']);
    expect(t.ducks).toEqual([true]); // stays ducked between the two lines
    t.utterances[1]!.onerror!();
    expect(t.ducks).toEqual([true, false]);
  });

  it('drops a waiting non-urgent line that went stale, but still speaks an urgent one', () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'long line'));
    t.controller.enqueue(msg('a', 'stale'));
    t.controller.enqueue(msg('a', 'urgent!', true));
    t.advance(STALE_MS + 1);
    t.utterances[0]!.onend!();
    expect(t.spoken.map((s) => s.text)).toEqual(['long line', 'urgent!']);
    t.utterances[1]!.onend!();
    expect(t.spoken).toHaveLength(2);
  });

  it('does not speak for muted agents, unknown agents, or while narration is off', () => {
    const t = setup({
      agents: { a: { voice: null, muted: true }, b: { voice: null, muted: false } },
    });
    t.controller.enqueue(msg('a', 'muted agent'));
    t.controller.enqueue(msg('ghost', 'unknown agent'));
    expect(t.spoken).toEqual([]);
    expect(t.captions).toEqual([]);
    const off = setup({ settings: { narration: false } });
    off.controller.enqueue(msg('a', 'x'));
    expect(off.spoken).toEqual([]);
  });

  it('stopAll cancels the speech, clears the queue and un-ducks', () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'one'));
    t.controller.enqueue(msg('a', 'two'));
    t.controller.stopAll();
    expect(t.cancels()).toBe(1);
    expect(t.ducks).toEqual([true, false]);
    expect(t.captions.at(-1)).toEqual(['a', null]);
    t.utterances[0]!.onerror!(); // the engine reports the cancel; nothing new is spoken
    expect(t.spoken).toHaveLength(1);
  });

  it('stopAgent cuts one agent off and carries on with the others', () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'a speaks'));
    t.controller.enqueue(msg('b', 'b waits'));
    t.controller.stopAgent('a');
    expect(t.spoken.map((s) => s.text)).toEqual(['a speaks', 'b waits']);
  });

  it('a line whose end is never reported is cut off by the watchdog', () => {
    const t = setup();
    t.controller.enqueue(msg('a', 'stuck'));
    t.controller.enqueue(msg('a', 'next'));
    const watchdog = t.timers.find((x) => x.ms >= 8000)!;
    watchdog.fn();
    expect(t.cancels()).toBe(1);
    expect(t.spoken.map((s) => s.text)).toEqual(['stuck', 'next']);
  });

  it('testVoice speaks the sentence in the chosen local voice, and reports why it cannot', () => {
    const t = setup();
    expect(t.controller.testVoice('Microsoft Zira', 'Hello there')).toEqual({ ok: true });
    expect(t.spoken[0]!.text).toBe('Hello there');
    expect((t.spoken[0]!.voice as { name: string }).name).toBe('Microsoft Zira');
    expect(t.captions).toEqual([]);
    expect(setup({ settings: { muted: true } }).controller.testVoice(null, 'x')).toEqual({
      ok: false,
      reason: 'muted',
    });
    expect(setup({ settings: { voice: 0 } }).controller.testVoice(null, 'x')).toEqual({
      ok: false,
      reason: 'volume',
    });
    expect(setup({ voices: [] }).controller.testVoice(null, 'x')).toEqual({
      ok: false,
      reason: 'no-voice',
    });
  });
});

describe('duck hook', () => {
  it('is a no-op by default and calls the registered handler', () => {
    expect(() => duck(true)).not.toThrow();
    const handler = vi.fn();
    setDuckHandler(handler);
    duck(true);
    duck(false);
    expect(handler.mock.calls).toEqual([[true], [false]]);
    setDuckHandler(null);
    duck(true);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('a throwing handler never breaks speech', () => {
    setDuckHandler(() => {
      throw new Error('boom');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => duck(true)).not.toThrow();
    warn.mockRestore();
    setDuckHandler(null);
  });
});

describe('voice preview countdown', () => {
  it('never starts for an empty transcript', () => {
    expect(startPreview('', 3, 0)).toBeNull();
    expect(startPreview('   \n ', 3, 0)).toBeNull();
  });

  it('counts down whole seconds and is due exactly when it reaches zero', () => {
    const preview = startPreview('  summarize the readme ', 3, 1000)!;
    expect(preview.text).toBe('summarize the readme');
    expect(secondsLeft(preview, 1000)).toBe(3);
    expect(secondsLeft(preview, 2500)).toBe(2);
    expect(isDue(preview, 3999)).toBe(false);
    expect(isDue(preview, 4000)).toBe(true);
    expect(secondsLeft(preview, 9999)).toBe(0);
  });

  it('Edit stops the countdown: it is never due again', () => {
    const preview = { ...startPreview('hello', 3, 0)!, deadline: null };
    expect(secondsLeft(preview, 100)).toBeNull();
    expect(isDue(preview, 10_000_000)).toBe(false);
  });

  it('is never due for blank text', () => {
    expect(isDue({ text: '  ', deadline: 0 }, 5)).toBe(false);
  });

  it('uses at least one second', () => {
    expect(secondsLeft(startPreview('x', 0, 0)!, 0)).toBe(1);
  });
});
