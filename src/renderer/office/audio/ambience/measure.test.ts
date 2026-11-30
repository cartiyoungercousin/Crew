// The measuring tools themselves

import { describe, expect, it } from 'vitest';
import { integratedLufs, momentaryLufs } from '../warm/loudness';
import {
  analyticBand,
  analyze,
  bandVariance,
  decimate2,
  findClicks,
  shortTermDb,
  spectrogram,
  strongestRepeat,
} from './measure';
import { pinkNoise, whiteNoise } from './noise';

const SR = 22050;
const sine = (hz: number, seconds: number, amp = 0.1, sr = SR) =>
  Float32Array.from(
    { length: Math.round(seconds * sr) },
    (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr),
  );
const tile = (x: Float32Array, times: number) => {
  const out = new Float32Array(x.length * times);
  for (let t = 0; t < times; t++) out.set(x, t * x.length);
  return out;
};
const whiten = (x: Float32Array) => {
  const out = new Float32Array(x.length);
  for (let i = 1; i < x.length; i++) out[i] = x[i]! - x[i - 1]!;
  return out;
};

describe('strongestRepeat', () => {
  it('finds a noise that loops (positive control) at the loop length with a correlation near 1', () => {
    const loop = whiteNoise(Math.round(6.7 * SR), 4);
    const looped = tile(loop, 6); // 40 s
    const found = strongestRepeat(looped, SR, 1.5, 14);
    expect(found.r).toBeGreaterThan(0.9);
    expect(found.lagS).toBeCloseTo(6.7, 1);
  });

  it('finds nothing in fresh noise', () => {
    const fresh = whiteNoise(40 * SR, 5);
    expect(strongestRepeat(fresh, SR, 1.5, 14).r).toBeLessThan(0.05);
    expect(strongestRepeat(whiten(pinkNoise(40 * SR, 6)), SR, 1.5, 14).r).toBeLessThan(0.05);
  });

  it('reports a loop that is time-warped less strongly than an exact one', () => {
    // the same noise played back 3 % faster on the second pass: the pattern is there, but out of
    // step with itself
    const loop = whiteNoise(Math.round(6.7 * SR), 7);
    const warped = new Float32Array(loop.length * 6);
    let pos = 0;
    for (let i = 0; i < warped.length; i++) {
      pos += 1 + 0.03 * Math.sin((2 * Math.PI * i) / (1.3 * SR));
      warped[i] = loop[Math.floor(pos) % loop.length]!;
    }
    expect(strongestRepeat(warped, SR, 1.5, 14).r).toBeLessThan(0.5);
  });
});

describe('findClicks', () => {
  it('sees a hard step and a gain jump in a smooth sound, once each', () => {
    const x = sine(220, 4, 0.2);
    for (let i = 40000; i < x.length; i++) x[i] = x[i]! + 0.4; // a hard step in the signal
    const found = findClicks(x);
    expect(found.count).toBe(1);
    expect(found.worst).toBeGreaterThan(14);
  });

  it('finds nothing in smooth sound, noise or a faded tone', () => {
    expect(findClicks(sine(440, 3)).count).toBe(0);
    expect(findClicks(whiteNoise(3 * SR, 1)).count).toBe(0);
    const faded = sine(1000, 4, 0.2);
    for (let i = 0; i < faded.length; i++) faded[i] = faded[i]! * Math.min(1, i / (2 * SR));
    expect(findClicks(faded).count).toBe(0);
  });

  it('ignores digital silence (the float rounding at the tail of a fading note is not a click)', () => {
    const x = new Float32Array(SR * 2);
    x[SR] = 1e-9;
    expect(findClicks(x).count).toBe(0);
  });
});

describe('analyze', () => {
  it('measures a sine: peak, level, centroid and where its energy is', () => {
    const tone = sine(1000, 6, 0.1);
    const m = analyze(tone, tone, SR);
    expect(m.peakDb).toBeCloseTo(20 * Math.log10(0.1), 1);
    expect(m.rmsDb).toBeCloseTo(20 * Math.log10(0.1 / Math.SQRT2), 1);
    expect(m.centroidHz).toBeGreaterThan(900);
    expect(m.centroidHz).toBeLessThan(1100);
    expect(m.above4kPct).toBeLessThan(1);
    expect(m.stereoCorrelation).toBeCloseTo(1, 3);
    expect(m.clicks).toBe(0);
    expect(m.breathDb).toBeLessThan(0.1);
    const band = m.octaveDb.indexOf(Math.max(...m.octaveDb));
    expect([4, 5]).toContain(band);
    expect(m.lufs).toBeGreaterThan(-30);
    expect(m.lufs).toBeLessThan(-20);
  });

  it('puts white noise above pink in centroid and tells independent channels from the same one', () => {
    const w1 = whiteNoise(8 * SR, 1);
    const w2 = whiteNoise(8 * SR, 2);
    const p = pinkNoise(8 * SR, 3);
    expect(analyze(w1, w2, SR).centroidHz).toBeGreaterThan(
      analyze(p, pinkNoise(8 * SR, 4), SR).centroidHz,
    );
    expect(Math.abs(analyze(w1, w2, SR).stereoCorrelation)).toBeLessThan(0.05);
    expect(analyze(w1, w1, SR).stereoCorrelation).toBeCloseTo(1, 3);
  });

  it('sees a swell: loudness that moves shows as breathing, a steady tone does not', () => {
    const swell = sine(500, 12, 0.1);
    for (let i = 0; i < swell.length; i++)
      swell[i] = swell[i]! * (0.5 + 0.5 * Math.sin((2 * Math.PI * i) / (4 * SR)));
    const moving = analyze(swell, swell, SR);
    const steady = analyze(sine(500, 12, 0.1), sine(500, 12, 0.1), SR);
    expect(moving.breathDb).toBeGreaterThan(3);
    expect(moving.breathRangeDb).toBeGreaterThan(12);
    expect(steady.breathDb).toBeLessThan(0.1);
  });

  it('is -inf for silence rather than NaN', () => {
    const z = new Float32Array(5 * SR);
    const m = analyze(z, z, SR);
    expect(m.peakDb).toBe(Number.NEGATIVE_INFINITY);
    expect(m.lufs).toBe(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(m.centroidHz)).toBe(false);
  });
});

describe('texture', () => {
  const lowpassed = (x: Float32Array, hz: number, times: number) => {
    const out = Float32Array.from(x);
    const a = 1 - Math.exp((-2 * Math.PI * hz) / SR);
    for (let t = 0; t < times; t++) {
      let s = 0;
      for (let i = 0; i < out.length; i++) {
        s += a * (out[i]! - s);
        out[i] = s;
      }
    }
    return out;
  };
  const seconds = 12;

  it('reads the slope of the spectrum: white 0, pink -3, a steeply low-passed noise much lower', () => {
    const white = whiteNoise(seconds * SR, 11);
    const pink = pinkNoise(seconds * SR, 12);
    const soft = lowpassed(whiteNoise(seconds * SR, 13), 800, 3);
    const w = analyze(white, white, SR).texture;
    const p = analyze(pink, pink, SR).texture;
    const s = analyze(soft, soft, SR).texture;
    expect(Math.abs(w.rolloffDbPerOct)).toBeLessThan(1);
    expect(p.rolloffDbPerOct).toBeLessThan(-2);
    expect(p.rolloffDbPerOct).toBeGreaterThan(-4.5);
    expect(s.rolloffDbPerOct).toBeLessThan(-12);
    // and the share at 8 kHz and above
    expect(w.above8kPct).toBeGreaterThan(20);
    expect(s.above8kPct).toBeLessThan(0.1);
  });

  it('crackle is kurtosis: Gaussian noise reads about 0, noise with ticks in it reads high', () => {
    const noise = whiteNoise(seconds * SR, 14);
    const ticks = Float32Array.from(noise);
    for (let i = 0; i < ticks.length; i += 4410) ticks[i] = ticks[i]! + 8;
    expect(Math.abs(analyze(noise, noise, SR).texture.hfKurtosis)).toBeLessThan(0.5);
    expect(analyze(ticks, ticks, SR).texture.hfKurtosis).toBeGreaterThan(3);
  });

  it('grain is the roughness-range modulation of the top end: more of it when the hiss is chopped at 100 Hz', () => {
    const steady = whiteNoise(seconds * SR, 15);
    const chopped = Float32Array.from(
      steady,
      (v, i) => v * (1 + 0.8 * Math.sin((2 * Math.PI * 100 * i) / SR)),
    );
    const a = analyze(steady, steady, SR).texture;
    const b = analyze(chopped, chopped, SR).texture;
    expect(b.grainDb).toBeGreaterThan(a.grainDb + 3);
    // and nothing without a top end
    const dull = lowpassed(steady, 500, 4);
    expect(analyze(dull, dull, SR).texture.grainDb).toBeLessThan(a.grainDb - 10);
  });

  it('finds a zipper line at the render quantum (a gain that steps every 128 samples) and not in steady noise', () => {
    const noise = whiteNoise(seconds * SR, 16);
    // a gain that ramps up inside every 128-sample block and falls back at the next
    const zipped = Float32Array.from(noise, (v, i) => v * (0.7 + 0.6 * ((i % 128) / 128)));
    expect(analyze(noise, noise, SR).texture.zipperDb).toBeLessThan(6);
    expect(analyze(zipped, zipped, SR).texture.zipperDb).toBeGreaterThan(12);
  });

  it('counts narrow lines in the long-term spectrum: a tone in noise is one, noise alone none', () => {
    const noise = whiteNoise(seconds * SR, 17);
    const withTone = Float32Array.from(
      noise,
      (v, i) => v + 0.05 * Math.sin((2 * Math.PI * 3000 * i) / SR),
    );
    expect(analyze(noise, noise, SR).texture.tonalLines).toBe(0);
    expect(analyze(withTone, withTone, SR).texture.tonalLines).toBeGreaterThanOrEqual(1);
  });

  it('can be skipped (the loop renders do not need it) and reads zero then', () => {
    const noise = whiteNoise(4 * SR, 18);
    const t = analyze(noise, noise, SR, { texture: false }).texture;
    expect(t.tonalLines).toBe(0);
    expect(t.zipperDb).toBe(0);
    expect(t.above8kPct).toBe(0);
  });

  it('analyticBand gives the envelope of what is in the band and nothing of what is outside it', () => {
    const tone = sine(3000, 4, 0.2);
    const inBand = analyticBand(tone, SR, 2000, 4000);
    let mean = 0;
    for (let i = 0; i < inBand.re.length; i++) mean += Math.hypot(inBand.re[i]!, inBand.im[i]!);
    expect(mean / inBand.re.length).toBeCloseTo(0.2, 2);
    const outside = analyticBand(tone, SR, 5000, 9000);
    let peak = 0;
    for (let i = 0; i < outside.re.length; i++) peak = Math.max(peak, Math.abs(outside.re[i]!));
    expect(peak).toBeLessThan(0.002);
  });

  it('bandVariance is the variance a band holds: a 50 Hz sine of amplitude 1 holds 0.5', () => {
    const x = Float64Array.from({ length: 8 * SR }, (_, i) =>
      Math.sin((2 * Math.PI * 50 * i) / SR),
    );
    expect(bandVariance(x, SR, 20, 250)).toBeCloseTo(0.5, 1);
    expect(bandVariance(x, SR, 300, 900)).toBeLessThan(0.01);
  });
});

describe('loudness', () => {
  it('integrated loudness follows level 1:1 and counts both channels', () => {
    const tone = sine(1000, 6, 0.1);
    const half = tone.map((v) => v * 0.5);
    const a = integratedLufs([tone, tone], SR);
    const b = integratedLufs([half, half], SR);
    expect(a - b).toBeCloseTo(6.02, 1);
    expect(integratedLufs([tone], SR)).toBeCloseTo(a - 3.01, 1);
  });

  it('a 1 kHz sine at -20 dBFS peak reads about -23.07 LUFS on one channel (BS.1770: the K-weighting is +0.64 dB at 1 kHz)', () => {
    const tone = sine(1000, 6, 0.1);
    expect(integratedLufs([tone], SR)).toBeCloseTo(-23.07, 1);
    expect(momentaryLufs(tone, SR)).toBeCloseTo(integratedLufs([tone], SR), 0);
  });

  it('gates out silence: a tone with a long gap reads the same as without it', () => {
    const tone = sine(1000, 4, 0.1);
    const gap = new Float32Array(tone.length * 3);
    const withGap = new Float32Array(tone.length * 4);
    withGap.set(tone, 0);
    withGap.set(gap, tone.length);
    expect(integratedLufs([withGap], SR)).toBeCloseTo(integratedLufs([tone], SR), 0);
  });

  it('is -Infinity for silence and for a signal shorter than a block', () => {
    expect(integratedLufs([new Float32Array(SR)], SR)).toBe(Number.NEGATIVE_INFINITY);
    expect(integratedLufs([sine(1000, 0.2)], SR)).toBe(Number.NEGATIVE_INFINITY);
    expect(integratedLufs([], SR)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe('helpers', () => {
  it('decimate2 halves the length and keeps a low tone at its level', () => {
    const tone = sine(500, 2, 0.2, 44100);
    const half = decimate2(tone);
    expect(half.length).toBe(Math.floor(tone.length / 2));
    let peak = 0;
    for (let i = 100; i < half.length - 100; i++) peak = Math.max(peak, Math.abs(half[i]!));
    expect(peak).toBeGreaterThan(0.19);
    expect(peak).toBeLessThan(0.21);
  });

  it('shortTermDb reads a constant tone as a constant level', () => {
    const db = shortTermDb(sine(300, 6, 0.1), SR, 1, 0.5);
    expect(db.length).toBeGreaterThan(8);
    expect(Math.max(...db) - Math.min(...db)).toBeLessThan(0.2);
  });

  it('the spectrogram puts a tone on the row of its frequency, high frequencies at the top', () => {
    const img = spectrogram(sine(3000, 4, 0.2), SR, {
      fminHz: 100,
      fmaxHz: 10000,
      width: 100,
      nfft: 1024,
    });
    expect(img.width).toBe(100);
    expect(img.rgb.length).toBe(img.width * img.height * 3);
    // find the brightest row in the middle column
    const col = 50;
    let best = 0;
    let bestRow = 0;
    for (let row = 0; row < img.height; row++) {
      const v = img.rgb[(row * img.width + col) * 3]! + img.rgb[(row * img.width + col) * 3 + 1]!;
      if (v > best) {
        best = v;
        bestRow = row;
      }
    }
    const hz = 100 + (1 - bestRow / img.height) * 9900;
    expect(hz).toBeGreaterThan(2800);
    expect(hz).toBeLessThan(3200);
  });
});
