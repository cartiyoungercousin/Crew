// A tiny frame-time recorder for the smoothness checks

export interface FrameSummary {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  over: number;
  overMs: number;
}

export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const rank = Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1));
  return sorted[rank]!;
}

export function summarize(samples: ArrayLike<number>, overMs = 33): FrameSummary {
  const sorted = Float64Array.from(samples).sort();
  let sum = 0;
  let over = 0;
  for (const v of sorted) {
    sum += v;
    if (v > overMs) over++;
  }
  const n = sorted.length;
  return {
    count: n,
    mean: n ? sum / n : 0,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: n ? sorted[n - 1]! : 0,
    over,
    overMs,
  };
}

export class FrameLog {
  private readonly gaps: Float32Array;
  private readonly works: Float32Array;
  private head = 0;
  private filled = 0;
  total = 0;

  constructor(readonly capacity = 2048) {
    this.gaps = new Float32Array(capacity);
    this.works = new Float32Array(capacity);
  }

  /** `gap` = ms since the previous rendered frame; `work` = ms of JS spent producing this frame */
  record(gap: number, work: number): void {
    this.gaps[this.head] = gap;
    this.works[this.head] = work;
    this.head = (this.head + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled++;
    this.total++;
  }

  clear(): void {
    this.head = 0;
    this.filled = 0;
    this.total = 0;
  }

  private tail(source: Float32Array, count: number): number[] {
    const n = Math.min(count, this.filled);
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      out[i] = source[(this.head - n + i + this.capacity * 2) % this.capacity]!;
    }
    return out;
  }

  gapSamples(count = this.capacity): number[] {
    return this.tail(this.gaps, count);
  }

  workSamples(count = this.capacity): number[] {
    return this.tail(this.works, count);
  }

  // Summary of the frame intervals (what the user perceives) and of the JS work, over the last
  // `count` frames
  summary(count = this.capacity, overMs = 33): { gap: FrameSummary; work: FrameSummary } {
    return {
      gap: summarize(this.gapSamples(count), overMs),
      work: summarize(this.workSamples(count), overMs),
    };
  }
}
