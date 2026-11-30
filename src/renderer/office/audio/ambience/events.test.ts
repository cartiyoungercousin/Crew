// The small random happenings of the beds

import { describe, expect, it } from 'vitest';
import {
  bubbleRate,
  crackleRate,
  makeBubble,
  makeChirp,
  makeCrackle,
  makeCricket,
  makePass,
  makeRainDrop,
  makeWave,
  nextChirpGap,
  rainRate,
  wander,
} from './events';
import { mulberry32, poissonGap } from './rng';

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe('wander', () => {
  it('stays in 0..1, differs between phases and never settles', () => {
    let lo = 1;
    let hi = 0;
    for (let t = 0; t < 600; t += 0.5) {
      const v = wander(t, 1.3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(hi - lo).toBeGreaterThan(0.6);
    expect(wander(10, 0.5)).not.toBeCloseTo(wander(10, 2.5), 2);
  });

  it('does not repeat over a few minutes (no two moments, a minute apart, match closely over a stretch)', () => {
    const at = (t: number) => Array.from({ length: 40 }, (_, i) => wander(t + i * 0.5, 0.7));
    const a = at(0);
    for (const lag of [14, 28.9, 60, 120]) {
      const b = at(lag);
      const diff = mean(a.map((v, i) => Math.abs(v - b[i]!)));
      expect(diff).toBeGreaterThan(0.01);
    }
  });
});

describe('water events', () => {
  it('a stream bubble is a rising chirp, small ones high and short and quiet', () => {
    const rng = mulberry32(1);
    const bubbles = Array.from({ length: 2000 }, () => makeBubble(rng, 'stream'));
    for (const b of bubbles) {
      expect(b.f0).toBeGreaterThanOrEqual(330);
      expect(b.f0).toBeLessThanOrEqual(1500);
      expect(b.f1 / b.f0).toBeGreaterThanOrEqual(1.2);
      expect(b.f1 / b.f0).toBeLessThanOrEqual(1.9);
      expect(b.dur).toBeGreaterThan(0.02);
      expect(b.dur).toBeLessThan(0.11);
      expect(b.amp).toBeGreaterThanOrEqual(0.1);
      expect(b.amp).toBeLessThanOrEqual(1);
      expect(Math.abs(b.pan)).toBeLessThanOrEqual(0.7);
    }
    const low = bubbles.filter((b) => b.f0 < 600);
    const high = bubbles.filter((b) => b.f0 > 1300);
    expect(mean(low.map((b) => b.dur))).toBeGreaterThan(mean(high.map((b) => b.dur)));
    expect(mean(low.map((b) => b.amp))).toBeGreaterThan(mean(high.map((b) => b.amp)));
  });

  it('a fountain makes brighter, shorter droplets and the odd low plop', () => {
    const rng = mulberry32(2);
    const drops = Array.from({ length: 3000 }, () => makeBubble(rng, 'fountain'));
    const plops = drops.filter((d) => d.f0 < 800);
    expect(plops.length / drops.length).toBeGreaterThan(0.03);
    expect(plops.length / drops.length).toBeLessThan(0.12);
    for (const p of plops) expect(p.dur).toBeGreaterThan(0.06);
    const droplets = drops.filter((d) => d.f0 >= 1000);
    expect(median(droplets.map((d) => d.dur))).toBeLessThan(0.05);
    for (const d of drops) expect(d.f0).toBeLessThanOrEqual(3600); // (it was up to 4.6 kHz)
  });

  it('a stream babbles 9 to 26 a second and a fountain 22 to 46, drifting', () => {
    const rates = Array.from({ length: 400 }, (_, i) => bubbleRate('stream', i * 0.7, 0.9));
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(9);
    expect(Math.max(...rates)).toBeLessThanOrEqual(26);
    expect(Math.max(...rates) - Math.min(...rates)).toBeGreaterThan(8);
    const fountain = Array.from({ length: 400 }, (_, i) => bubbleRate('fountain', i * 0.7, 0.9));
    expect(Math.min(...fountain)).toBeGreaterThanOrEqual(22);
    expect(Math.max(...fountain)).toBeLessThanOrEqual(46);
  });

  it('raindrops: mostly small with a few big, in the upper mids (nothing above 5.2 kHz), spread across the stereo field', () => {
    const rng = mulberry32(3);
    const drops = Array.from({ length: 4000 }, () => makeRainDrop(rng));
    for (const d of drops) {
      expect(d.freq).toBeGreaterThanOrEqual(1100);
      expect(d.freq).toBeLessThanOrEqual(5200);
      expect(d.tau).toBeGreaterThan(0.003);
      expect(d.tau).toBeLessThan(0.02);
      expect(Math.abs(d.pan)).toBeLessThanOrEqual(0.9);
    }
    const amps = drops.map((d) => d.amp);
    expect(Math.max(...amps) / median(amps)).toBeGreaterThan(3);
    expect(mean(drops.map((d) => d.pan))).toBeCloseTo(0, 1);
    expect(rainRate(5, 1)).toBeGreaterThanOrEqual(40);
    expect(rainRate(5, 1)).toBeLessThanOrEqual(80);
  });
});

describe('fire', () => {
  it('crackles are mostly tiny ticks, with a few louder pops and an occasional snap with a thump', () => {
    const rng = mulberry32(4);
    const events = Array.from({ length: 4000 }, () => makeCrackle(rng));
    const amps = events.map((e) => e.amp);
    expect(Math.max(...amps) / median(amps)).toBeGreaterThan(5);
    const snaps = events.filter((e) => e.snap);
    expect(snaps.length / events.length).toBeGreaterThan(0.04);
    expect(snaps.length / events.length).toBeLessThan(0.11);
    expect(mean(snaps.map((e) => e.tau))).toBeGreaterThan(
      mean(events.filter((e) => !e.snap).map((e) => e.tau)),
    );
    const clustered = events.filter((e) => e.followups.length > 0);
    expect(clustered.length / events.length).toBeGreaterThan(0.2);
    expect(clustered.length / events.length).toBeLessThan(0.4);
    for (const e of clustered) {
      let last = 0;
      for (const f of e.followups) {
        expect(f.delay).toBeGreaterThan(last);
        expect(f.amp).toBeLessThan(1);
        last = f.delay;
      }
      expect(last).toBeLessThan(0.4);
    }
  });

  it('come 3 to 9 a second, in waves', () => {
    const rates = Array.from({ length: 300 }, (_, i) => crackleRate(i, 2));
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...rates)).toBeLessThanOrEqual(9);
  });
});

describe('crickets', () => {
  it('a cricket chirps 3 to 5 pulses at 30 to 38 a second on a 4.1 to 5 kHz carrier', () => {
    const rng = mulberry32(5);
    for (let i = 0; i < 200; i++) {
      const voice = makeCricket(rng, 0.2);
      expect(voice.carrier).toBeGreaterThanOrEqual(4100);
      expect(voice.carrier).toBeLessThanOrEqual(5000);
      expect(voice.rate).toBeGreaterThanOrEqual(1.5);
      expect(voice.rate).toBeLessThanOrEqual(2.7);
      const chirp = makeChirp(rng, voice);
      expect(chirp.pulses.length).toBeGreaterThanOrEqual(3);
      expect(chirp.pulses.length).toBeLessThanOrEqual(5);
      let end = -1;
      for (const p of chirp.pulses) {
        expect(p.at).toBeGreaterThanOrEqual(end - 1e-9);
        end = p.at + p.dur;
        expect(p.amp).toBeGreaterThan(0.6);
        expect(p.amp).toBeLessThanOrEqual(1);
      }
      expect(chirp.dur).toBeCloseTo(end, 9);
      expect(chirp.dur).toBeLessThan(0.2);
      expect(nextChirpGap(rng, voice, chirp.dur)).toBeGreaterThan(chirp.dur);
    }
  });

  it("keeps a pause between chirps, mostly about the cricket's own tempo, now and then longer", () => {
    const rng = mulberry32(6);
    const voice = makeCricket(rng, 0);
    const gaps = Array.from({ length: 3000 }, () => nextChirpGap(rng, voice, 0.1));
    expect(median(gaps)).toBeGreaterThan(0.8 / voice.rate);
    expect(median(gaps)).toBeLessThan(1.2 / voice.rate);
    expect(Math.max(...gaps)).toBeGreaterThan(1 / voice.rate + 0.5);
  });
});

describe('the sea and the street', () => {
  it('waves build for seconds, crest and run out for longer, a wave every 6.5 to 12 seconds', () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 300; i++) {
      const w = makeWave(rng);
      expect(w.rise).toBeGreaterThanOrEqual(2.4);
      expect(w.rise).toBeLessThanOrEqual(4);
      expect(w.fall).toBeGreaterThan(w.rise - 0.5);
      expect(w.lpCrest).toBeGreaterThan(w.lpStart * 4);
      expect(w.lpEnd).toBeLessThan(w.lpCrest / 3);
      expect(w.gap).toBeGreaterThanOrEqual(6.5);
      expect(w.gap).toBeLessThanOrEqual(12);
      expect(w.peak).toBeGreaterThan(0.5);
      expect(w.foam).toBeGreaterThan(0.3);
    }
  });

  it('a car passing far away: a long swell with the pitch arching up and then down', () => {
    const rng = mulberry32(8);
    for (let i = 0; i < 200; i++) {
      const p = makePass(rng);
      expect(p.dur).toBeGreaterThanOrEqual(7);
      expect(p.dur).toBeLessThanOrEqual(12);
      expect(p.f1).toBeGreaterThan(p.f0);
      expect(p.f2).toBeLessThan(p.f1);
      expect(p.gap).toBeGreaterThanOrEqual(14);
      expect(p.peak).toBeLessThanOrEqual(0.8);
    }
  });
});

describe('poisson gaps', () => {
  it('average one over the rate, are clumpy (not a metronome) and never below the floor', () => {
    const rng = mulberry32(9);
    const gaps = Array.from({ length: 20000 }, () => poissonGap(rng, 10, 0.004));
    expect(mean(gaps)).toBeGreaterThan(0.09);
    expect(mean(gaps)).toBeLessThan(0.11);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.004);
    const dev = Math.sqrt(mean(gaps.map((g) => (g - mean(gaps)) ** 2)));
    expect(dev / mean(gaps)).toBeGreaterThan(0.8); // exponential: deviation about equals the mean
    expect(poissonGap(rng, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});
