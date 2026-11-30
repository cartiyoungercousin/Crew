import { mulberry32 } from './rng';

const PRIME_SAMPLES = 24_000;

function gaussian(next: () => number): number {
  // sum of three uniforms: close enough to Gaussian for noise, cheap, and bounded (no wild spikes
  // in the hiss)
  return (next() + next() + next() - 1.5) * 2;
}

function scaleToRms(x: Float32Array, rms: number): void {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i]! * x[i]!;
  const k = rms / (Math.sqrt(sum / x.length) || 1);
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * k;
}

// The loudness every noise buffer is normalised to (RMS), leaving room for filters that boost.
export const NOISE_RMS = 0.2;

export function whiteNoise(length: number, seed: number): Float32Array {
  const next = mulberry32(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = gaussian(next);
  scaleToRms(out, NOISE_RMS);
  return out;
}

class PinkFilter {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private b3 = 0;
  private b4 = 0;
  private b5 = 0;
  private b6 = 0;
  push(w: number): number {
    this.b0 = 0.99886 * this.b0 + w * 0.0555179;
    this.b1 = 0.99332 * this.b1 + w * 0.0750759;
    this.b2 = 0.969 * this.b2 + w * 0.153852;
    this.b3 = 0.8665 * this.b3 + w * 0.3104856;
    this.b4 = 0.55 * this.b4 + w * 0.5329522;
    this.b5 = -0.7616 * this.b5 - w * 0.016898;
    const out = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + w * 0.5362;
    this.b6 = w * 0.115926;
    return out;
  }
}

export function pinkNoise(length: number, seed: number): Float32Array {
  const next = mulberry32(seed);
  const white = new Float32Array(length);
  for (let i = 0; i < length; i++) white[i] = gaussian(next);
  const filter = new PinkFilter();
  const prime = Math.min(PRIME_SAMPLES, length);
  for (let i = length - prime; i < length; i++) filter.push(white[i]!);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = filter.push(white[i]!);
  scaleToRms(out, NOISE_RMS);
  return out;
}

// The kinds of slow random signal the beds use to move their levels and filters (see
// `controlSignal`)
export type ControlKind =
  | 'slow' // ~0.12 Hz: the breathing of a big flow, a swell of wind
  | 'mid' // ~0.6 Hz: the shifting of a stream's body
  | 'fast'
  | 'flutter' // ~14 Hz: the burble
  | 'gust' // 0..1, rare peaks: gusts and splashes
  | 'crackle'; // 0..1, spiky bursts at 10 to 30 per second: leaves, embers

export const CONTROL_RATE = 4000;

export const CONTROL_SECONDS: Record<ControlKind, number> = {
  slow: 97,
  gust: 83,
  mid: 41,
  fast: 17,
  flutter: 13,
  crackle: 11,
};

const CONTROL_CUTOFF_HZ: Record<ControlKind, number> = {
  slow: 0.12,
  mid: 0.6,
  fast: 4,
  flutter: 14,
  gust: 0.09,
  crackle: 22,
};

function circularLowpass(x: Float32Array, cutoffHz: number, sr: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sr);
  const n = x.length;
  const prime = Math.min(n, Math.ceil((16 / (2 * Math.PI * cutoffHz)) * sr));
  let s1 = 0;
  let s2 = 0;
  for (let i = n - prime; i < n; i++) {
    s1 += a * (x[i]! - s1);
    s2 += a * (s1 - s2);
  }
  for (let i = 0; i < n; i++) {
    s1 += a * (x[i]! - s1);
    s2 += a * (s1 - s2);
    x[i] = s2;
  }
}

export function controlSignal(
  kind: ControlKind,
  seconds: number,
  seed: number,
  sr: number = CONTROL_RATE,
): Float32Array {
  const length = Math.max(8, Math.round(seconds * sr));
  const next = mulberry32(seed);
  const x = new Float32Array(length);
  for (let i = 0; i < length; i++) x[i] = gaussian(next);
  circularLowpass(x, CONTROL_CUTOFF_HZ[kind], sr);
  // unit deviation, then shaped
  let sum = 0;
  for (let i = 0; i < length; i++) sum += x[i]! * x[i]!;
  const k = 1 / (Math.sqrt(sum / length) || 1);
  if (kind === 'gust') {
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const z = x[i]! * k;
      const g = 1 / (1 + Math.exp(-(1.5 * z - 0.35))); // a logistic: mostly 0.3 to 0.6, rare gusts near 1
      x[i] = g * g;
      peak = Math.max(peak, x[i]!);
    }
    for (let i = 0; i < length; i++) x[i] = x[i]! / (peak || 1);
  } else if (kind === 'crackle') {
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const z = Math.max(0, x[i]! * k - 0.25);
      x[i] = z * z;
      peak = Math.max(peak, x[i]!);
    }
    for (let i = 0; i < length; i++) x[i] = x[i]! / (peak || 1);
  } else {
    for (let i = 0; i < length; i++) {
      const z = x[i]! * k * 0.55;
      x[i] = z / (1 + Math.abs(z));
    }
  }
  return x;
}

export function seamRatio(x: ArrayLike<number>): number {
  const n = x.length;
  if (n < 3) return 0;
  const steps = new Float32Array(n - 1);
  for (let i = 1; i < n; i++) steps[i - 1] = Math.abs(x[i]! - x[i - 1]!);
  steps.sort();
  const top = steps[Math.min(steps.length - 1, Math.floor(steps.length * 0.995))]!;
  return top > 0 ? Math.abs(x[0]! - x[n - 1]!) / top : 0;
}

export const NOISE_SECONDS = { whiteA: 5.3, whiteB: 7.1, pinkA: 11.3, pinkB: 15.7 } as const;

function nextPrime(n: number): number {
  let v = Math.max(2, Math.floor(n)) | 1;
  for (;;) {
    let ok = true;
    for (let d = 3; d * d <= v; d += 2) {
      if (v % d === 0) {
        ok = false;
        break;
      }
    }
    if (ok) return v;
    v += 2;
  }
}

export function primeLength(seconds: number, sr: number): number {
  return nextPrime(Math.round(seconds * sr));
}
