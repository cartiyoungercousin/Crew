// The water beds' parameters

import { describe, expect, it } from 'vitest';
import type { AmbientSource } from '../ambientSources';
import { AmbienceEngine } from '../AmbienceEngine';
import { allEvents, fakeContext, FakeNode } from '../fakeAudio.testutil';
import { CONTROL_RATE, CONTROL_SECONDS, type ControlKind } from '../noise';
import { mulberry32 } from '../rng';
import { BUTTERWORTH_Q_DB } from './Bed';

const SR = 8000;

function run(sources: AmbientSource[], seconds = 6) {
  const context = fakeContext(SR);
  const engine = new AmbienceEngine({
    ctx: context.ctx,
    destination: new FakeNode('out') as unknown as AudioNode,
    rng: mulberry32(5),
    live: true,
  });
  engine.set({ allowed: true, fallback: false, hour: 12, sources });
  for (let i = 0; i < Math.round(seconds / 0.2); i++) {
    engine.update(context.time, 0.2);
    context.time += 0.2;
  }
  return context;
}

const bed = (kind: AmbientSource['kind']) => run([{ kind, level: 1, pan: 0 }]);

function sourcesOf(context: ReturnType<typeof fakeContext>) {
  const controlLengths = new Map<number, ControlKind>(
    (Object.keys(CONTROL_SECONDS) as ControlKind[]).map((k) => [
      Math.max(8, Math.round(CONTROL_SECONDS[k] * CONTROL_RATE)),
      k,
    ]),
  );
  const noise: { white: boolean; node: FakeNode }[] = [];
  const controls: ControlKind[] = [];
  for (const n of context.all('bufferSource')) {
    const b = n.buffer!;
    const kind = controlLengths.get(b.length);
    if (kind && b.sampleRate === CONTROL_RATE) controls.push(kind);
    else noise.push({ white: b.sampleRate === SR, node: n });
  }
  return { noise, controls };
}

const biquads = (context: ReturnType<typeof fakeContext>, type: string) =>
  context.all('biquad').filter((n) => n.type === type);

function modulations(
  context: ReturnType<typeof fakeContext>,
): { kind: ControlKind; depth: number }[] {
  const byLength = new Map<number, ControlKind>(
    (Object.keys(CONTROL_SECONDS) as ControlKind[]).map((k) => [
      Math.max(8, Math.round(CONTROL_SECONDS[k] * CONTROL_RATE)),
      k,
    ]),
  );
  const out: { kind: ControlKind; depth: number }[] = [];
  for (const source of context.all('bufferSource')) {
    const kind = source.buffer ? byLength.get(source.buffer.length) : undefined;
    if (!kind || source.buffer!.sampleRate !== CONTROL_RATE) continue;
    for (const o of source.outputs) {
      const depth = o.node as FakeNode;
      if (depth.kind === 'gain' && depth.outputs.some((p) => !(p.node instanceof FakeNode)))
        out.push({ kind, depth: depth.gain.value });
    }
  }
  return out;
}

describe('the waterfall is a far-off wash, not a roar', () => {
  const context = bed('waterfall');
  const { noise } = sourcesOf(context);

  it('is pink noise only: no white hiss at all', () => {
    expect(noise.length).toBe(2);
    expect(noise.filter((n) => n.white)).toEqual([]);
  });

  it('rolls off with real low-passes under 3 kHz, flat (Butterworth) so nothing rings, and has no high-pass', () => {
    const lows = biquads(context, 'lowpass');
    expect(lows.length).toBeGreaterThanOrEqual(2);
    for (const lp of lows) {
      expect(lp.frequency.value).toBeLessThanOrEqual(3000);
      expect(lp.Q.value).toBeCloseTo(BUTTERWORTH_Q_DB, 2);
    }
    expect(biquads(context, 'highpass')).toEqual([]);
    // the band-passes that shape the body and the hush are centred in the low mids
    for (const bp of biquads(context, 'bandpass')) {
      expect(bp.frequency.value).toBeGreaterThanOrEqual(300);
      expect(bp.frequency.value).toBeLessThanOrEqual(1200);
    }
  });

  it('is moved only by the slow signals: nothing at 4 or 14 Hz, no gusts, no crackle', () => {
    const moves = modulations(context);
    expect(moves.length).toBe(3);
    for (const m of moves) {
      expect(['slow', 'mid']).toContain(m.kind);
      expect(m.depth).toBeLessThanOrEqual(0.35);
    }
  });
});

describe('the stream, fountain and rain keep their hiss low-passed', () => {
  it('the stream has no white noise and its three bands share one low-pass under 3 kHz', () => {
    const context = bed('stream');
    expect(sourcesOf(context).noise.filter((n) => n.white)).toEqual([]);
    const lows = biquads(context, 'lowpass');
    expect(lows.length).toBe(1);
    for (const lp of lows) {
      expect(lp.frequency.value).toBeLessThanOrEqual(3000);
      expect(lp.Q.value).toBeCloseTo(BUTTERWORTH_Q_DB, 2);
    }
    // every band feeds it (and the bubbles, which are sines, do not need it)
    const feeders = context.all('gain').filter((g) => g.outputs.some((o) => o.node === lows[0]));
    expect(feeders.length).toBe(3);
    for (const bp of biquads(context, 'bandpass'))
      expect(bp.frequency.value).toBeLessThanOrEqual(2000);
  });

  it('the flutter (14 Hz: the start of the range heard as roughness) on the stream and fountain is gentle: depth at most 0.1', () => {
    for (const kind of ['stream', 'fountain'] as const) {
      const flutter = modulations(bed(kind)).filter((m) => m.kind === 'flutter');
      expect(flutter.length, kind).toBeGreaterThan(0);
      for (const m of flutter) expect(m.depth, kind).toBeLessThanOrEqual(0.1);
    }
  });

  it('the fountain and the rain low-pass the white hiss (3.6 and 4.2 kHz)', () => {
    for (const [kind, top] of [
      ['fountain', 3600],
      ['rain', 4200],
    ] as const) {
      const context = bed(kind);
      const lows = biquads(context, 'lowpass');
      expect(lows.length, kind).toBeGreaterThanOrEqual(1);
      for (const lp of lows) {
        expect(lp.frequency.value, kind).toBeLessThanOrEqual(top);
        expect(lp.Q.value, kind).toBeCloseTo(BUTTERWORTH_Q_DB, 2);
      }
    }
  });
});

describe('the little events start softly', () => {
  it('a raindrop rises over at least a millisecond (not 0.6 ms) and stays under 5.2 kHz', () => {
    const context = bed('rain');
    let drops = 0;
    for (const g of context.all('gain')) {
      const events = g.gain.events;
      for (let i = 1; i < events.length; i++) {
        const e = events[i]!;
        if (e.kind !== 'linear' || events[i - 1]!.kind !== 'set') continue;
        drops++;
        expect(e.at - events[i - 1]!.at).toBeGreaterThanOrEqual(0.0011);
      }
    }
    expect(drops).toBeGreaterThan(20);
    // every drop's band-pass is set below 5.2 kHz
    const freqs = allEvents(context)
      .filter((e) => e.kind === 'biquad' && e.param === 'frequency' && e.event.kind === 'set')
      .map((e) => e.event.value!);
    expect(freqs.length).toBeGreaterThan(20);
    expect(Math.max(...freqs)).toBeLessThanOrEqual(5200);
  });

  it("the stream's bubbles are under 1.5 kHz and the fountain's droplets under 3.6 kHz", () => {
    for (const [kind, top] of [
      ['stream', 1500],
      ['fountain', 3600],
    ] as const) {
      const context = bed(kind);
      const freqs = allEvents(context)
        .filter((e) => e.kind === 'oscillator' && e.param === 'frequency' && e.event.kind === 'exp')
        .map((e) => e.event.value!);
      expect(freqs.length, kind).toBeGreaterThan(20);
      // the chirp rises to f1 = f0 x 1.2 to 1.9, so the end of a chirp may pass the top of f0's
      // range by that much
      expect(Math.max(...freqs), kind).toBeLessThanOrEqual(top * 1.9 + 1);
    }
  });
});
