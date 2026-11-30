// Measuring a rendered bed or mix

import { fft, powerSpectrum } from '../warm/analysis';
import { integratedLufs, momentaryLufs } from '../warm/loudness';

export const OCTAVE_CENTERS = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export interface BedMetrics {
  seconds: number;
  peakDb: number;
  rmsDb: number;
  lufs: number;
  momentaryMaxLufs: number;
  centroidHz: number;
  /** Energy per octave band (centres in OCTAVE_CENTERS), dB relative to the whole signal's energy */
  octaveDb: number[];
  above4kPct: number;
  /** Deviation (dB) of the loudness measured over one second at a time: how much it breathes */
  breathDb: number;
  /** Highest over lowest one-second loudness, dB */
  breathRangeDb: number;
  clicks: number;
  worstStep: number;
  // Highest normalised autocorrelation of the signal itself over lags of 1.5 to 14 s (noise beds
  loopRaw: number;
  loopEnvelope: number;
  loopEnvelopeLagS: number;
  stereoCorrelation: number;
  /** Mean of the signal (a DC offset would show here) */
  dc: number;
  texture: TextureMetrics;
}

export interface TextureMetrics {
  above8kPct: number;
  // Slope of the power spectral density from 1 to 8 kHz, dB per octave
  rolloffDbPerOct: number;
  grainDb: number;
  hfKurtosis: number;
  zipperDb: number;
  tonalLines: number;
}

export const dbOf = (v: number): number => (v > 0 ? 20 * Math.log10(v) : Number.NEGATIVE_INFINITY);

export function downmix(left: ArrayLike<number>, right: ArrayLike<number>): Float32Array {
  const n = Math.min(left.length, right.length);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.5 * (left[i]! + right[i]!);
  return out;
}

// Halve the sample rate (a short windowed-sinc low-pass first).
export function decimate2(x: ArrayLike<number>): Float32Array {
  const taps = 31;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const m = i - (taps - 1) / 2;
    const sinc = m === 0 ? 0.5 : Math.sin(Math.PI * 0.5 * m) / (Math.PI * m);
    h[i] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
    sum += h[i]!;
  }
  const out = new Float32Array(Math.floor(x.length / 2));
  for (let o = 0; o < out.length; o++) {
    let acc = 0;
    for (let k = 0; k < taps; k++) {
      const idx = o * 2 + k - (taps - 1) / 2;
      if (idx >= 0 && idx < x.length) acc += h[k]! * x[idx]!;
    }
    out[o] = acc / sum;
  }
  return out;
}

export function shortTermDb(x: ArrayLike<number>, sr: number, winS = 1, hopS = 0.5): number[] {
  const win = Math.round(winS * sr);
  const hop = Math.round(hopS * sr);
  const out: number[] = [];
  for (let from = 0; from + win <= x.length; from += hop) {
    let s = 0;
    for (let i = from; i < from + win; i++) s += x[i]! * x[i]!;
    out.push(10 * Math.log10(s / win + 1e-14));
  }
  return out;
}

export function strongestRepeat(
  x: ArrayLike<number>,
  sr: number,
  minLagS: number,
  maxLagS: number,
): { r: number; lagS: number } {
  const n = x.length;
  let size = 1;
  while (size < 2 * n) size <<= 1;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i]!;
  mean /= n || 1;
  for (let i = 0; i < n; i++) re[i] = x[i]! - mean;
  fft(re, im);
  for (let k = 0; k < size; k++) {
    re[k] = re[k]! * re[k]! + im[k]! * im[k]!;
    im[k] = 0;
  }
  fft(re, im);
  const zero = re[0]!;
  let best = 0;
  let bestLag = 0;
  const lo = Math.max(1, Math.round(minLagS * sr));
  const hi = Math.min(n - 1, Math.round(maxLagS * sr));
  for (let lag = lo; lag <= hi; lag++) {
    const r = re[lag]! / (n - lag) / (zero / n);
    if (Math.abs(r) > Math.abs(best)) {
      best = r;
      bestLag = lag;
    }
  }
  return { r: Math.abs(best), lagS: bestLag / sr };
}

export function findClicks(x: ArrayLike<number>, threshold = 14): { count: number; worst: number } {
  const n = x.length;
  const window = 2048;
  const d = new Float32Array(n);
  for (let i = 1; i < n; i++) d[i] = x[i]! - x[i - 1]!;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + d[i]! * d[i]!;
  let count = 0;
  let worst = 0;
  for (let i = window; i < n - window; i++) {
    // mean square of the steps in a window either side of this sample, leaving this one out
    const around = prefix[i + window]! - prefix[i - window]! - d[i]! * d[i]!;
    const local = Math.sqrt(Math.max(0, around) / (2 * window - 1));
    if (local < 1e-6) continue;
    const ratio = Math.abs(d[i]!) / local;
    if (ratio > worst) worst = ratio;
    if (ratio > threshold) {
      count++;
      i += 64; // one event, not a smear of samples
    }
  }
  return { count, worst };
}

const nextPow2 = (n: number): number => {
  let size = 1;
  while (size < n) size <<= 1;
  return size;
};

export function analyticBand(
  x: ArrayLike<number>,
  sr: number,
  loHz: number,
  hiHz: number,
): { re: Float64Array; im: Float64Array } {
  const len = x.length;
  const n = nextPow2(Math.max(len, 16));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < len; i++) re[i] = x[i]!;
  fft(re, im);
  const k0 = Math.max(1, Math.ceil((loHz / sr) * n));
  const k1 = Math.min(n / 2 - 1, Math.floor((hiHz / sr) * n));
  for (let k = 0; k < n; k++) {
    if (k >= k0 && k <= k1) {
      re[k] = re[k]! * 2;
      im[k] = im[k]! * 2;
    } else {
      re[k] = 0;
      im[k] = 0;
    }
  }
  // the inverse transform through the forward one: conj, fft, conj, scale
  for (let k = 0; k < n; k++) im[k] = -im[k]!;
  fft(re, im);
  const edge = Math.min(Math.round(0.25 * sr), Math.floor(len / 4));
  const outLen = Math.max(0, len - 2 * edge);
  const outRe = new Float64Array(outLen);
  const outIm = new Float64Array(outLen);
  for (let i = 0; i < outLen; i++) {
    outRe[i] = re[i + edge]! / n;
    outIm[i] = -im[i + edge]! / n;
  }
  return { re: outRe, im: outIm };
}

export function bandVariance(x: Float64Array, sr: number, loHz: number, hiHz: number): number {
  const len = x.length;
  if (len < 64) return 0;
  const n = nextPow2(len);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < len; i++) mean += x[i]!;
  mean /= len;
  let w2 = 0;
  for (let i = 0; i < len; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    re[i] = (x[i]! - mean) * w;
    w2 += w * w;
  }
  fft(re, im);
  const k0 = Math.max(1, Math.ceil((loHz / sr) * n));
  const k1 = Math.min(n / 2 - 1, Math.floor((hiHz / sr) * n));
  let sum = 0;
  for (let k = k0; k <= k1; k++) sum += re[k]! * re[k]! + im[k]! * im[k]!;
  // Parseval: sum |U|^2 / n = sum |u|^2; one-sided, so twice; per windowed sample, so over the
  // window's power
  return (2 * sum) / n / w2;
}

function welchSpectrum(x: ArrayLike<number>, nfft: number): Float64Array {
  const power = new Float64Array(nfft / 2 + 1);
  const win = new Float64Array(nfft);
  for (let i = 0; i < nfft; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (nfft - 1));
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let count = 0;
  for (let from = 0; from + nfft <= x.length; from += nfft / 2) {
    for (let i = 0; i < nfft; i++) {
      re[i] = x[from + i]! * win[i]!;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < power.length; k++) power[k] = power[k]! + re[k]! * re[k]! + im[k]! * im[k]!;
    count++;
  }
  if (count > 0) for (let k = 0; k < power.length; k++) power[k] = power[k]! / count;
  return power;
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

function linesAt(
  power: Float64Array,
  binHz: number,
  freqs: readonly number[],
  nyquist: number,
): number {
  let best = Number.NEGATIVE_INFINITY;
  const ring = Math.max(8, Math.round(40 / binHz));
  for (const f of freqs) {
    if (f >= nyquist * 0.98) continue;
    const c = Math.round(f / binHz);
    if (c - ring < 1 || c + ring >= power.length) continue;
    let peak = 0;
    for (let k = c - 1; k <= c + 1; k++) peak = Math.max(peak, power[k]!);
    const around: number[] = [];
    for (let k = c - ring; k <= c + ring; k++) if (Math.abs(k - c) > 3) around.push(power[k]!);
    const base = median(around);
    if (base > 0 && peak > 0) best = Math.max(best, 10 * Math.log10(peak / base));
  }
  return Number.isFinite(best) ? best : 0;
}

export function textureMetrics(
  mono: ArrayLike<number>,
  sr: number,
  power: Float64Array,
  binHz: number,
): TextureMetrics {
  let total = 0;
  let high = 0;
  for (let k = 1; k < power.length; k++) {
    total += power[k]!;
    if (k * binHz >= 8000) high += power[k]!;
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (let lo = 1000; lo * 2 ** (1 / 3) <= 8000.5; lo *= 2 ** (1 / 3)) {
    const hi = lo * 2 ** (1 / 3);
    let sum = 0;
    let bins = 0;
    for (let k = Math.ceil(lo / binHz); k * binHz < hi && k < power.length; k++) {
      sum += power[k]!;
      bins++;
    }
    if (bins > 0 && sum > 0) {
      xs.push(Math.log2(Math.sqrt(lo * hi)));
      ys.push(10 * Math.log10(sum / bins));
    }
  }
  let rolloff = 0;
  if (xs.length >= 3) {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i]! - mx) * (ys[i]! - my);
      den += (xs[i]! - mx) ** 2;
    }
    rolloff = den > 0 ? num / den : 0;
  }

  const nyq = sr / 2;
  const hiEdge = Math.min(8000, nyq * 0.95);
  let grainDb = Number.NEGATIVE_INFINITY;
  let kurt = 0;
  const meanSquare = (() => {
    let s = 0;
    for (let i = 0; i < mono.length; i++) s += mono[i]! * mono[i]!;
    return s / (mono.length || 1);
  })();
  if (mono.length > sr && hiEdge > 1600) {
    const band = analyticBand(mono, sr, 1500, hiEdge);
    const env = new Float64Array(band.re.length);
    let m2 = 0;
    let m4 = 0;
    for (let i = 0; i < env.length; i++) {
      const r = band.re[i]!;
      env[i] = Math.hypot(r, band.im[i]!);
      m2 += r * r;
      m4 += r * r * r * r;
    }
    if (env.length > 0 && m2 > 0) {
      m2 /= env.length;
      m4 /= env.length;
      kurt = m4 / (m2 * m2) - 3;
      const varMod = bandVariance(env, sr, 20, Math.min(250, nyq * 0.5));
      if (varMod > 0 && meanSquare > 0) grainDb = 10 * Math.log10(varMod / meanSquare);
    }
  }

  let zipper = 0;
  const zipperWin = nextPow2(Math.round(2.5 * sr)); // about 3 s: 0.3 Hz bins
  if (mono.length >= 3 * zipperWin) {
    const p = new Float64Array(mono.length);
    let mean = 0;
    for (let i = 0; i < p.length; i++) {
      p[i] = mono[i]! * mono[i]!;
      mean += p[i]!;
    }
    mean /= p.length;
    for (let i = 0; i < p.length; i++) p[i] = p[i]! - mean;
    const quantum = sr / 128;
    zipper = linesAt(
      welchSpectrum(p, zipperWin),
      sr / zipperWin,
      [quantum / 2, quantum, quantum * 2, quantum * 4, 4000],
      nyq,
    );
  }

  // narrow lines in the long-term spectrum
  const nfft = 8192;
  let lines = 0;
  if (mono.length >= nfft * 2) {
    const wp = welchSpectrum(mono, nfft);
    const wBin = sr / nfft;
    const ring = Math.max(8, Math.round(350 / wBin));
    const kLo = Math.ceil(400 / wBin);
    const kHi = Math.min(wp.length - ring - 1, Math.floor(16000 / wBin));
    let inLine = false;
    for (let k = Math.max(kLo, ring + 1); k <= kHi; k++) {
      const around: number[] = [];
      for (let j = k - ring; j <= k + ring; j += 2) if (Math.abs(j - k) > 2) around.push(wp[j]!);
      const base = median(around);
      const hot = base > 0 && wp[k]! > base * 10 ** 0.4;
      if (hot && !inLine) lines++;
      inLine = hot;
    }
  }

  return {
    above8kPct: total > 0 ? (100 * high) / total : 0,
    rolloffDbPerOct: rolloff,
    grainDb,
    hfKurtosis: kurt,
    zipperDb: zipper,
    tonalLines: lines,
  };
}

export function analyze(
  left: ArrayLike<number>,
  right: ArrayLike<number>,
  sr: number,
  opts: { maxLagS?: number; texture?: boolean } = {},
): BedMetrics {
  const maxLag = opts.maxLagS ?? 14;
  const n = Math.min(left.length, right.length);
  const mono = downmix(left, right);
  let peak = 0;
  let sq = 0;
  let ll = 0;
  let rr = 0;
  let lr = 0;
  let dc = 0;
  for (let i = 0; i < n; i++) {
    const l = left[i]!;
    const r = right[i]!;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    sq += 0.5 * (l * l + r * r);
    ll += l * l;
    rr += r * r;
    lr += l * r;
    dc += 0.5 * (l + r);
  }
  const { power, binHz } = powerSpectrum(mono, sr, 8192);
  let total = 0;
  let weighted = 0;
  let high = 0;
  const bands = new Array<number>(OCTAVE_CENTERS.length).fill(0);
  const highBin = Math.ceil(4000 / binHz);
  for (let k = 1; k < power.length; k++) {
    const p = power[k]!;
    const hz = k * binHz;
    total += p;
    weighted += p * hz;
    if (k >= highBin) high += p;
    const band = Math.round(Math.log2(Math.max(hz, 1) / 63));
    if (band >= 0 && band < bands.length) bands[band] = bands[band]! + p;
  }
  const short = shortTermDb(mono, sr, 1, 0.5);
  const meanDb = short.reduce((a, b) => a + b, 0) / (short.length || 1);
  const breath = Math.sqrt(short.reduce((a, b) => a + (b - meanDb) ** 2, 0) / (short.length || 1));
  const half = decimate2(mono);
  const white = new Float32Array(half.length);
  for (let i = 1; i < half.length; i++) white[i] = half[i]! - half[i - 1]!;
  const loopRaw = strongestRepeat(white, sr / 2, 1.5, maxLag).r;
  // the loudness envelope in 80 ms steps, then its own autocorrelation
  const step = Math.round(0.08 * sr);
  const env: number[] = [];
  for (let from = 0; from + step <= n; from += step) {
    let s = 0;
    for (let i = from; i < from + step; i++) s += mono[i]! * mono[i]!;
    env.push(Math.sqrt(s / step));
  }
  // in dB, with its own slow trend (a 3 s running mean) taken out
  const envDb = env.map((v) => 20 * Math.log10(v + 1e-7));
  const trend = 18;
  const detrended = envDb.map((v, i) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - trend); k <= Math.min(envDb.length - 1, i + trend); k++) {
      s += envDb[k]!;
      c++;
    }
    return v - s / c;
  });
  const envRepeat = strongestRepeat(detrended, 1 / 0.08, 1.5, maxLag);
  const clicks = findClicks(mono);
  return {
    seconds: n / sr,
    peakDb: dbOf(peak),
    rmsDb: dbOf(Math.sqrt(sq / (n || 1))),
    lufs: integratedLufs([left, right], sr),
    momentaryMaxLufs: Math.max(momentaryLufs(left, sr), momentaryLufs(right, sr)),
    centroidHz: total > 0 ? weighted / total : 0,
    octaveDb: bands.map((p) =>
      p > 0 && total > 0 ? 10 * Math.log10(p / total) : Number.NEGATIVE_INFINITY,
    ),
    above4kPct: total > 0 ? (100 * high) / total : 0,
    breathDb: breath,
    breathRangeDb: short.length ? Math.max(...short) - Math.min(...short) : 0,
    clicks: clicks.count,
    worstStep: clicks.worst,
    loopRaw,
    loopEnvelope: envRepeat.r,
    loopEnvelopeLagS: envRepeat.lagS,
    stereoCorrelation: ll > 0 && rr > 0 ? lr / Math.sqrt(ll * rr) : 0,
    dc: dc / (n || 1),
    texture:
      opts.texture === false
        ? {
            above8kPct: 0,
            rolloffDbPerOct: 0,
            grainDb: Number.NEGATIVE_INFINITY,
            hfKurtosis: 0,
            zipperDb: 0,
            tonalLines: 0,
          }
        : textureMetrics(mono, sr, power, binHz),
  };
}

export interface SpectrogramOptions {
  fminHz?: number;
  fmaxHz?: number;
  width?: number;
  /** FFT size (a power of two) */
  nfft?: number;
  rangeDb?: number;
  // The level that counts as the top of the range (default
  refDb?: number;
}

export function spectrogram(
  x: ArrayLike<number>,
  sr: number,
  opts: SpectrogramOptions = {},
): { width: number; height: number; rgb: Uint8Array; levels: Uint8Array; maxDb: number } {
  const { fminHz = 80, fmaxHz = 12000, width = 1200, nfft = 2048, rangeDb = 72, refDb } = opts;
  const binHz = sr / nfft;
  const k0 = Math.max(1, Math.floor(fminHz / binHz));
  const k1 = Math.min(nfft / 2, Math.ceil(fmaxHz / binHz));
  const height = k1 - k0;
  const hop = Math.max(1, Math.floor((x.length - nfft) / width));
  const win = new Float64Array(nfft);
  for (let i = 0; i < nfft; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (nfft - 1));
  const db = new Float32Array(width * height);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let maxDb = -200;
  for (let f = 0; f < width; f++) {
    const o = f * hop;
    for (let i = 0; i < nfft; i++) {
      re[i] = (x[o + i] ?? 0) * win[i]!;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = k0; k < k1; k++) {
      const d = 10 * Math.log10(re[k]! * re[k]! + im[k]! * im[k]! + 1e-12);
      db[f * height + (k - k0)] = d;
      if (d > maxDb) maxDb = d;
    }
  }
  const top = refDb ?? maxDb;
  const rgb = new Uint8Array(width * height * 3);
  const levels = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const k = height - 1 - row;
    for (let f = 0; f < width; f++) {
      const t = Math.min(1, Math.max(0, (db[f * height + k]! - (top - rangeDb)) / rangeDb));
      const level = Math.round(t * 255);
      const p = (row * width + f) * 3;
      levels[row * width + f] = level;
      rgb[p] = SPECTROGRAM_PALETTE[level * 3]!;
      rgb[p + 1] = SPECTROGRAM_PALETTE[level * 3 + 1]!;
      rgb[p + 2] = SPECTROGRAM_PALETTE[level * 3 + 2]!;
    }
  }
  return { width, height, rgb, levels, maxDb };
}

// 256 colours from black through blue and magenta to orange and white
export const SPECTROGRAM_PALETTE: Uint8Array = (() => {
  const out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    out[i * 3] = Math.round(255 * Math.min(1, Math.max(0, t * 2 - 0.4)));
    out[i * 3 + 1] = Math.round(255 * Math.min(1, Math.max(0, t * 2.2 - 1.1)));
    out[i * 3 + 2] = Math.round(
      255 * Math.min(1, Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.4)) * 0.9)),
    );
  }
  return out;
})();
