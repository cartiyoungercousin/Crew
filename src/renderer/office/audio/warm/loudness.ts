export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function lowpassBiquad(fc: number, q: number, sr: number): Biquad {
  const w = (2 * Math.PI * fc) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cos) / 2 / a0,
    b1: (1 - cos) / a0,
    b2: (1 - cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** Run a biquad over a signal (direct form 1) into a new Float64Array */
export function runBiquad(x: ArrayLike<number>, bq: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = bq.b0 * xi + bq.b1 * x1 + bq.b2 * x2 - bq.a1 * y1 - bq.a2 * y2;
    y[i] = yi;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = yi;
  }
  return y;
}

// The two BS.1770 pre-filters (a high shelf and a 38 Hz high-pass) for any sample rate.
export function kWeighting(sr: number): [Biquad, Biquad] {
  // stage 1: high shelf, +4 dB above about 1.7 kHz (the head's acoustic effect)
  const gainDb = 3.99984385397;
  const f1 = 1681.9744509555319;
  const q1 = 0.7071752369554193;
  const k1 = Math.tan((Math.PI * f1) / sr);
  const vh = 10 ** (gainDb / 20);
  const vb = vh ** 0.4996667741545416;
  const a0 = 1 + k1 / q1 + k1 * k1;
  const shelf: Biquad = {
    b0: (vh + (vb * k1) / q1 + k1 * k1) / a0,
    b1: (2 * (k1 * k1 - vh)) / a0,
    b2: (vh - (vb * k1) / q1 + k1 * k1) / a0,
    a1: (2 * (k1 * k1 - 1)) / a0,
    a2: (1 - k1 / q1 + k1 * k1) / a0,
  };
  // stage 2: revised low-frequency B-curve, a 38 Hz high-pass
  const f2 = 38.13547087613982;
  const q2 = 0.5003270373253953;
  const k2 = Math.tan((Math.PI * f2) / sr);
  const c0 = 1 + k2 / q2 + k2 * k2;
  const high: Biquad = {
    b0: 1 / c0,
    b1: -2 / c0,
    b2: 1 / c0,
    a1: (2 * (k2 * k2 - 1)) / c0,
    a2: (1 - k2 / q2 + k2 * k2) / c0,
  };
  return [shelf, high];
}

export const LOUDNESS_WINDOW_S = 0.4;
const LOUDNESS_HOP_S = 0.05;

export function momentaryLufs(samples: ArrayLike<number>, sr: number): number {
  const [shelf, high] = kWeighting(sr);
  const y = runBiquad(runBiquad(samples, shelf), high);
  const n = y.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + y[i]! * y[i]!;
  const win = Math.round(LOUDNESS_WINDOW_S * sr);
  const hop = Math.max(1, Math.round(LOUDNESS_HOP_S * sr));
  let best = 0;
  const last = Math.max(0, n - win);
  for (let p = 0; p <= last + hop - 1; p += hop) {
    const from = Math.min(p, last);
    const to = Math.min(n, from + win);
    const ms = (prefix[to]! - prefix[from]!) / win;
    if (ms > best) best = ms;
    if (from === last) break;
  }
  return best <= 1e-14 ? Number.NEGATIVE_INFINITY : -0.691 + 10 * Math.log10(best);
}

export function integratedLufs(channels: readonly ArrayLike<number>[], sr: number): number {
  if (channels.length === 0) return Number.NEGATIVE_INFINITY;
  const [shelf, high] = kWeighting(sr);
  const n = channels[0]!.length;
  const squares = new Float64Array(n);
  for (const channel of channels) {
    const y = runBiquad(runBiquad(channel, shelf), high);
    for (let i = 0; i < n; i++) squares[i] = squares[i]! + y[i]! * y[i]!;
  }
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + squares[i]!;
  const win = Math.round(0.4 * sr);
  const hop = Math.round(0.1 * sr);
  if (n < win) return Number.NEGATIVE_INFINITY;
  const blocks: number[] = [];
  for (let from = 0; from + win <= n; from += hop)
    blocks.push((prefix[from + win]! - prefix[from]!) / win);
  const lufs = (ms: number) => -0.691 + 10 * Math.log10(ms);
  const above = blocks.filter((ms) => ms > 0 && lufs(ms) > -70);
  if (above.length === 0) return Number.NEGATIVE_INFINITY;
  const gate = lufs(above.reduce((a, b) => a + b, 0) / above.length) - 10;
  const kept = above.filter((ms) => lufs(ms) > gate);
  return lufs(kept.reduce((a, b) => a + b, 0) / kept.length);
}
