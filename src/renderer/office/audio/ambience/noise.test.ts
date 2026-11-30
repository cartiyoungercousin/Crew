import { describe, expect, it } from 'vitest';
import { powerSpectrum } from '../warm/analysis';
import {
  CONTROL_RATE,
  CONTROL_SECONDS,
  NOISE_RMS,
  controlSignal,
  pinkNoise,
  primeLength,
  seamRatio,
  whiteNoise,
  type ControlKind,
} from './noise';

const SR = 44100;
const rms = (x: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / x.length);
};

// Energy (dB) in each octave from 125 Hz up.
function octaveDb(x: Float32Array, octaves = 7): number[] {
  const { power, binHz } = powerSpectrum(x, SR, 1 << 17);
  const out: number[] = [];
  for (let o = 0; o < octaves; o++) {
    const lo = 125 * 2 ** o;
    let e = 0;
    for (let k = Math.ceil(lo / binHz); k < Math.floor((lo * 2) / binHz); k++) e += power[k]!;
    out.push(10 * Math.log10(e));
  }
  return out;
}

describe('white and pink noise', () => {
  it('is deterministic for a seed and different for another', () => {
    const a = pinkNoise(5000, 7);
    const b = pinkNoise(5000, 7);
    const c = pinkNoise(5000, 8);
    expect(Array.from(a.slice(0, 50))).toEqual(Array.from(b.slice(0, 50)));
    expect(Array.from(a.slice(0, 50))).not.toEqual(Array.from(c.slice(0, 50)));
    expect(Array.from(whiteNoise(100, 1))).toEqual(Array.from(whiteNoise(100, 1)));
  });

  it('is normalised to the same RMS and stays inside -1..1', () => {
    for (const x of [whiteNoise(1 << 15, 3), pinkNoise(1 << 15, 3)]) {
      expect(rms(x)).toBeCloseTo(NOISE_RMS, 3);
      let peak = 0;
      for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!));
      expect(peak).toBeLessThan(1);
    }
  });

  it('white noise gains 3 dB per octave (equal energy per hertz) and pink noise is level per octave', () => {
    const white = octaveDb(whiteNoise(1 << 17, 11));
    for (let i = 1; i < white.length; i++) expect(white[i]! - white[i - 1]!).toBeCloseTo(3, 0);
    const pink = octaveDb(pinkNoise(1 << 17, 11));
    const mean = pink.reduce((a, b) => a + b, 0) / pink.length;
    for (const db of pink) expect(Math.abs(db - mean)).toBeLessThan(1.6);
  });

  it('loops without a seam: the jump across the loop point is no bigger than any other step', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(seamRatio(pinkNoise(100003, seed))).toBeLessThan(1);
      expect(seamRatio(whiteNoise(100003, seed))).toBeLessThan(1);
    }
  });

  it('really continues the filter across the seam (the first samples follow from the last ones)', () => {
    // a pink loop played twice has no more low-frequency energy at the join than away from it
    const x = pinkNoise(40009, 21);
    const twice = new Float32Array(x.length * 2);
    twice.set(x, 0);
    twice.set(x, x.length);
    const window = 2000;
    const around = twice.slice(x.length - window, x.length + window);
    const away = twice.slice(window, 3 * window);
    // an unfiltered jump would put a click of broadband energy at the join
    const hf = (v: Float32Array) => {
      let s = 0;
      for (let i = 1; i < v.length; i++) s += (v[i]! - v[i - 1]!) ** 2;
      return s / v.length;
    };
    expect(hf(around) / hf(away)).toBeLessThan(2);
    expect(hf(around) / hf(away)).toBeGreaterThan(0.3);
  });
});

describe('control signals', () => {
  const kinds: ControlKind[] = ['slow', 'mid', 'fast', 'flutter', 'gust', 'crackle'];

  it('stay in range: bipolar ones inside -1..1, gust and crackle inside 0..1', () => {
    for (const kind of kinds) {
      const x = controlSignal(kind, 12, 5);
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of x) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(hi).toBeLessThanOrEqual(1);
      if (kind === 'gust' || kind === 'crackle') {
        expect(lo).toBeGreaterThanOrEqual(0);
        expect(hi).toBeCloseTo(1, 5);
      } else {
        expect(lo).toBeGreaterThanOrEqual(-1);
        expect(lo).toBeLessThan(-0.15);
        expect(hi).toBeGreaterThan(0.15);
      }
    }
  });

  it('are slow: the faster kinds change faster than the slower ones', () => {
    const speed = (kind: ControlKind) => {
      const x = controlSignal(kind, 12, 9);
      let s = 0;
      for (let i = 1; i < x.length; i++) s += Math.abs(x[i]! - x[i - 1]!);
      return s / x.length;
    };
    expect(speed('slow')).toBeLessThan(speed('mid'));
    expect(speed('mid')).toBeLessThan(speed('fast'));
    expect(speed('fast')).toBeLessThan(speed('flutter'));
  });

  it('loop without a seam', () => {
    for (const kind of kinds) {
      expect(seamRatio(controlSignal(kind, CONTROL_SECONDS[kind], 4, CONTROL_RATE))).toBeLessThan(
        1,
      );
    }
  });

  it('gusts and crackle are mostly low with rare peaks', () => {
    for (const kind of ['gust', 'crackle'] as const) {
      const x = Array.from(controlSignal(kind, 400, 13));
      const mean = x.reduce((a, b) => a + b, 0) / x.length;
      const sorted = [...x].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      expect(median).toBeLessThan(mean + 1e-9);
      expect(mean).toBeLessThan(0.45);
      expect(x.filter((v) => v > 0.6).length / x.length).toBeLessThan(0.25);
    }
  });

  it('are deterministic per seed', () => {
    expect(Array.from(controlSignal('mid', 3, 2))).toEqual(Array.from(controlSignal('mid', 3, 2)));
    expect(Array.from(controlSignal('mid', 3, 2))).not.toEqual(
      Array.from(controlSignal('mid', 3, 3)),
    );
  });
});

describe('buffer lengths', () => {
  it('picks primes near the wanted length so loops of different buffers never line up', () => {
    const a = primeLength(5.3, SR);
    const b = primeLength(7.1, SR);
    expect(Math.abs(a - 5.3 * SR)).toBeLessThan(200);
    expect(Math.abs(b - 7.1 * SR)).toBeLessThan(200);
    const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
    expect(gcd(a, b)).toBe(1);
    expect(primeLength(5.3, 48000)).not.toBe(primeLength(5.3, SR));
  });
});
