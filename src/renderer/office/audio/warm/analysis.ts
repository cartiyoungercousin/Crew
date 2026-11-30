import { momentaryLufs } from './loudness';

// In-place radix-2 FFT (re and im are the same power-of-two length).
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

// Power spectrum (bins 0..N/2) of the whole signal under a Hann window, zero-padded to a power of
// two.
export function powerSpectrum(
  samples: ArrayLike<number>,
  sr: number,
  minBins = 8192,
): { power: Float64Array; binHz: number } {
  let n = minBins;
  while (n < samples.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const len = samples.length;
  for (let i = 0; i < len; i++)
    re[i] = samples[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, len - 1)));
  fft(re, im);
  const power = new Float64Array(n / 2 + 1);
  for (let k = 0; k < power.length; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
  return { power, binHz: sr / n };
}

export interface CueMetrics {
  // Largest absolute sample (0..1).
  peak: number;
  peakDb: number;
  /** RMS over the audible part (from the onset to the last sample above 1 % of the peak), dBFS */
  rmsDb: number;
  lufs: number;
  /** Power-weighted mean frequency of the whole cue, Hz */
  centroidHz: number;
  above4kPct: number;
  attackMs: number;
  durationMs: number;
  // frequency of the strongest spectral peak, Hz.
  dominantHz: number;
}

export function attackTimeMs(samples: ArrayLike<number>, sr: number): number {
  const n = samples.length;
  let start = 0;
  while (start < n && Math.abs(samples[start]!) < 1e-5) start++;
  const end = Math.min(n, start + Math.round(0.04 * sr));
  if (start >= end) return 0;
  const alpha = 1 - Math.exp(-1 / (0.0004 * sr));
  const env = new Float64Array(end - start);
  let e = 0;
  let max = 0;
  for (let i = start; i < end; i++) {
    e += alpha * (Math.abs(samples[i]!) - e);
    env[i - start] = e;
    if (e > max) max = e;
  }
  let i10 = 0;
  while (i10 < env.length && env[i10]! < 0.1 * max) i10++;
  let i90 = i10;
  while (i90 < env.length && env[i90]! < 0.98 * max) i90++;
  return ((i90 - i10) / sr) * 1000;
}

/** Everything above, for one cue */
export function analyzeCue(samples: ArrayLike<number>, sr: number): CueMetrics {
  const n = samples.length;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]!));
  if (peak === 0) {
    return {
      peak: 0,
      peakDb: Number.NEGATIVE_INFINITY,
      rmsDb: Number.NEGATIVE_INFINITY,
      lufs: Number.NEGATIVE_INFINITY,
      centroidHz: 0,
      above4kPct: 0,
      attackMs: 0,
      durationMs: 0,
      dominantHz: 0,
    };
  }

  const floor = peak * 0.01;
  let first = 0;
  while (first < n && Math.abs(samples[first]!) < floor) first++;
  let last = n - 1;
  while (last > 0 && Math.abs(samples[last]!) < floor) last--;

  let sum = 0;
  for (let i = first; i <= last; i++) sum += samples[i]! * samples[i]!;
  const rms = Math.sqrt(sum / Math.max(1, last - first + 1));

  const { power, binHz } = powerSpectrum(samples, sr);
  let total = 0;
  let weighted = 0;
  let high = 0;
  let best = 0;
  let bestBin = 0;
  const highBin = Math.ceil(4000 / binHz);
  for (let k = 1; k < power.length; k++) {
    const p = power[k]!;
    total += p;
    weighted += p * k * binHz;
    if (k >= highBin) high += p;
    if (p > best) {
      best = p;
      bestBin = k;
    }
  }

  return {
    peak,
    peakDb: 20 * Math.log10(peak),
    rmsDb: 20 * Math.log10(rms),
    lufs: momentaryLufs(samples, sr),
    centroidHz: total > 0 ? weighted / total : 0,
    above4kPct: total > 0 ? (100 * high) / total : 0,
    attackMs: attackTimeMs(samples, sr),
    durationMs: ((last + 1) / sr) * 1000,
    dominantHz: bestBin * binHz,
  };
}

/** Round to a number of decimals (for the tables) */
export const round = (v: number, d = 1): number => Math.round(v * 10 ** d) / 10 ** d;
