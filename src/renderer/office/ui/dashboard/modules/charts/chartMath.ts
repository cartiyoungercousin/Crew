// The geometry of the Modules view's charts: data in, numbers out

export interface Box {
  width: number;
  height: number;
}

export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// The inner drawing area, in the SVG's own coordinates.
export interface Plot {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function plotOf(box: Box, margin: Margin): Plot {
  return {
    x: margin.left,
    y: margin.top,
    w: Math.max(0, box.width - margin.left - margin.right),
    h: Math.max(0, box.height - margin.top - margin.bottom),
  };
}

export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nice * base;
}

export interface NiceScale {
  /** The top of the axis (a multiple of `step`, at least the data's max) */
  max: number;
  step: number;
  // 0, step, 2 step ... max.
  ticks: number[];
}

export function niceScale(dataMax: number, target = 4, integer = false): NiceScale {
  const max = Number.isFinite(dataMax) && dataMax > 0 ? dataMax : 0;
  let step = niceStep(max / Math.max(1, target));
  if (integer) step = Math.max(1, Math.ceil(step));
  const top = max === 0 ? step * target : Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { max: top, step, ticks };
}

export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0;
  if (span === 0) return () => r0;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

export const yOf = (value: number, max: number, h: number): number =>
  max <= 0 ? h : h - (Math.min(value, max) / max) * h;

export interface Band {
  x: number;
  w: number;
  cx: number;
}

export function band(i: number, n: number, width: number, padding = 0.28, maxBar = 36): Band {
  const slot = n > 0 ? width / n : width;
  const w = Math.max(1, Math.min(maxBar, slot * (1 - padding)));
  const cx = slot * i + slot / 2;
  return { x: cx - w / 2, w, cx };
}

export function bandIndexAt(x: number, n: number, width: number): number {
  if (n <= 0 || width <= 0 || x < 0 || x > width) return -1;
  return Math.min(n - 1, Math.floor((x / width) * n));
}

export interface StackRect {
  y: number;
  h: number;
}

export function stackRects(
  values: readonly number[],
  max: number,
  h: number,
  gap = 1,
): StackRect[] {
  const out: StackRect[] = [];
  let acc = 0;
  for (const v of values) {
    const lo = yOf(acc, max, h);
    acc += Math.max(0, v);
    const hi = yOf(acc, max, h);
    const height = lo - hi;
    const trim = height > gap * 3 ? gap : 0;
    out.push({ y: hi, h: Math.max(0, height - trim) });
  }
  return out;
}

export function labelStride(n: number, width: number, minPx: number): number {
  if (n <= 1 || width <= 0) return 1;
  return Math.max(1, Math.ceil((minPx * n) / width));
}

export function linePath(xs: readonly number[], ys: readonly (number | null)[]): string {
  let d = '';
  let pen = false;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || y === undefined || !Number.isFinite(y)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${round(xs[i]!)} ${round(y)}`;
    pen = true;
  }
  return d;
}

export function areaPath(
  xs: readonly number[],
  ys: readonly (number | null)[],
  baseY: number,
): string {
  let d = '';
  let run: number[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const first = run[0]!;
    const last = run[run.length - 1]!;
    d += `M${round(xs[first]!)} ${round(baseY)}`;
    for (const i of run) d += `L${round(xs[i]!)} ${round(ys[i] as number)}`;
    d += `L${round(xs[last]!)} ${round(baseY)}Z`;
    run = [];
  };
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || y === undefined || !Number.isFinite(y)) flush();
    else run.push(i);
  }
  flush();
  return d;
}

const round = (n: number): number => Math.round(n * 100) / 100;

export function sparkPoints(
  values: readonly (number | null)[],
  w: number,
  h: number,
  pad = 2,
): { xs: number[]; ys: (number | null)[] } {
  const finite = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const lo = finite.length > 0 ? Math.min(0, ...finite) : 0;
  const hi = finite.length > 0 ? Math.max(...finite) : 1;
  const n = values.length;
  const xs = values.map((_, i) => (n <= 1 ? w / 2 : pad + (i / (n - 1)) * (w - pad * 2)));
  const ys = values.map((v) =>
    v === null || !Number.isFinite(v)
      ? null
      : hi === lo
        ? h / 2
        : pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2),
  );
  return { xs, ys };
}

export function heatLevel(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return 0.16 + 0.84 * Math.sqrt(Math.min(1, count / max));
}

export function tooltipLeft(cx: number, w: number, boxW: number, margin = 4): number {
  const left = cx - w / 2;
  return Math.max(margin, Math.min(boxW - w - margin, left));
}

export function meterLayout(
  values: readonly number[],
  gap = 0.8,
  minWidth = 2.5,
): ({ x: number; w: number } | null)[] {
  const live = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = live.reduce((a, b) => a + b, 0);
  if (total === 0) return values.map(() => null);
  const shown = live.filter((v) => v > 0).length;
  const room = 100 - gap * (shown - 1);
  // widths by share, then the small ones are lifted to the minimum and the rest give up what that
  // took
  let widths = live.map((v) => (v / total) * room);
  const small = widths.map((w, i) => live[i]! > 0 && w < minWidth);
  const lifted = small.reduce((n, is) => n + (is ? 1 : 0), 0);
  if (lifted > 0) {
    const taken = widths.reduce((n, w, i) => (small[i] ? n + (minWidth - w) : n), 0);
    const bigSum = widths.reduce((n, w, i) => (live[i]! > 0 && !small[i] ? n + w : n), 0);
    widths = widths.map((w, i) => {
      if (live[i] === 0) return 0;
      if (small[i]) return minWidth;
      return bigSum > 0 ? w - (w / bigSum) * taken : w;
    });
  }
  const out: ({ x: number; w: number } | null)[] = [];
  let x = 0;
  for (let i = 0; i < live.length; i++) {
    if (live[i] === 0) {
      out.push(null);
      continue;
    }
    out.push({ x: Math.round(x * 100) / 100, w: Math.round(widths[i]! * 100) / 100 });
    x += widths[i]! + gap;
  }
  return out;
}
