// where idle minis hang out.

export const HEAT_WINDOW_MS = 30_000;
export const HEAT_BUCKET_PX = 24;
// An idle mini this close (px, horizontally) to the cursor scoots aside.
export const CURSOR_AVOID_PX = 120;
export const HANGOUT_MARGIN = 36;
export const HANGOUT_SEPARATION = 84;
const GRID_PX = 12;

export interface HangoutOptions {
  random?: () => number;
  bucketPx?: number;
}

export function nearCursor(x: number, cursorX: number | null, radius = CURSOR_AVOID_PX): boolean {
  return cursorX !== null && Math.abs(x - cursorX) < radius;
}

export function pickHangout(
  stripWidth: number,
  occupied: readonly number[],
  cursorX: number | null,
  heat: readonly number[],
  options: HangoutOptions = {},
): number {
  const random = options.random;
  const bucketPx = options.bucketPx ?? HEAT_BUCKET_PX;
  const min = HANGOUT_MARGIN;
  const max = Math.max(min, stripWidth - HANGOUT_MARGIN);
  let best = (min + max) / 2;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let x = min; x <= max + 0.001; x += GRID_PX) {
    const at = Math.min(max, x);
    const edge = Math.min(at - min, max - at);
    let score = 3 * Math.exp(-edge / 220);
    for (const o of occupied) {
      const d = Math.abs(at - o);
      if (d < HANGOUT_SEPARATION) score -= 100 + (HANGOUT_SEPARATION - d);
      else score -= 1.5 * Math.exp(-(d - HANGOUT_SEPARATION) / 150);
    }
    if (cursorX !== null) {
      const d = Math.abs(at - cursorX);
      if (d < CURSOR_AVOID_PX) score -= 1000 + (CURSOR_AVOID_PX - d);
      else score -= 1.2 * Math.exp(-(d - CURSOR_AVOID_PX) / 260);
    }
    const h = heat[Math.min(heat.length - 1, Math.max(0, Math.floor(at / bucketPx)))] ?? 0;
    score -= 4 * h;
    if (random) score += random() * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = at;
    }
  }
  return best;
}

export class HeatMap {
  private samples: { x: number; t: number; w: number }[] = [];

  constructor(
    private width: number,
    private readonly bucketPx = HEAT_BUCKET_PX,
    private readonly windowMs = HEAT_WINDOW_MS,
  ) {}

  setWidth(width: number): void {
    this.width = width;
  }

  get bucketCount(): number {
    return Math.max(1, Math.ceil(this.width / this.bucketPx));
  }

  add(x: number, nowMs: number, seconds = 0.1): void {
    this.samples.push({ x, t: nowMs, w: seconds });
    this.prune(nowMs);
  }

  clear(): void {
    this.samples = [];
  }

  private prune(nowMs: number): void {
    const from = nowMs - this.windowMs;
    let i = 0;
    while (i < this.samples.length && this.samples[i]!.t < from) i++;
    if (i > 0) this.samples = this.samples.slice(i);
  }

  snapshot(nowMs: number): number[] {
    this.prune(nowMs);
    const n = this.bucketCount;
    const raw = new Array<number>(n).fill(0);
    for (const s of this.samples) {
      const age = (nowMs - s.t) / this.windowMs;
      const bucket = Math.min(n - 1, Math.max(0, Math.floor(s.x / this.bucketPx)));
      raw[bucket]! += s.w * (1 - age);
    }
    const out = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      const a = raw[i - 1] ?? 0;
      const b = raw[i]!;
      const c = raw[i + 1] ?? 0;
      out[i] = Math.min(1, (0.25 * a + 0.5 * b + 0.25 * c) / 1.5);
    }
    return out;
  }
}
