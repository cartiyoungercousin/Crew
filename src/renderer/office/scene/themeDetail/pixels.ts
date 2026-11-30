// A tiny software raster for the room themes' surfaces (floors, walls, panelling)

import { seeded } from '../paintKit';

export { seeded };

export type RGB = readonly [number, number, number];

export interface Pixels {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray;
}

export function makePixels(w: number, h: number, fill: RGB = [0, 0, 0]): Pixels {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return { w: width, h: height, data };
}

const parsed = new Map<string, RGB>();

export function rgb(hex: string): RGB {
  const hit = parsed.get(hex);
  if (hit) return hit;
  const css = /^rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(hex.trim());
  if (css) {
    const out: RGB = [Number(css[1]), Number(css[2]), Number(css[3])];
    parsed.set(hex, out);
    return out;
  }
  let v = hex.trim().replace('#', '');
  if (v.length === 3) v = v[0]! + v[0]! + v[1]! + v[1]! + v[2]! + v[2]!;
  const n = parseInt(v, 16);
  const out: RGB =
    Number.isFinite(n) && v.length === 6
      ? [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      : [128, 128, 128];
  parsed.set(hex, out);
  return out;
}

export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// Lighten (k > 0, toward white) or darken (k < 0, toward black).
export const shadeRgb = (c: RGB, k: number): RGB =>
  k >= 0 ? mixRgb(c, [255, 255, 255], k) : mixRgb(c, [0, 0, 0], -k);

export const scaleRgb = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export const warmRgb = (c: RGB, k: number): RGB => [c[0] + 18 * k, c[1] + 4 * k, c[2] - 16 * k];

export function hash2(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrapInt = (i: number, period: number): number =>
  period > 0 ? ((i % period) + period) % period : i;

export function noise2(x: number, y: number, seed: number, px = 0, py = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const xa = wrapInt(x0, px);
  const xb = wrapInt(x0 + 1, px);
  const ya = wrapInt(y0, py);
  const yb = wrapInt(y0 + 1, py);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2(
  x: number,
  y: number,
  seed: number,
  octaves = 4,
  px = 0,
  py = 0,
  gain = 0.5,
): number {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2(x * f, y * f, seed + o * 131, px * f, py * f);
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return sum / norm;
}

export interface Cell {
  // Distance to the nearest and second-nearest feature point (in cells).
  d1: number;
  d2: number;
  id: number;
}

export function cell2(x: number, y: number, seed: number, px = 0, py = 0, jitter = 0.85): Cell {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = x0 + i;
      const cy = y0 + j;
      const wx = wrapInt(cx, px);
      const wy = wrapInt(cy, py);
      const fx = cx + 0.5 + (hash2(wx, wy, seed) - 0.5) * jitter;
      const fy = cy + 0.5 + (hash2(wx, wy, seed + 77) - 0.5) * jitter;
      const dx = fx - x;
      const dy = fy - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash2(wx, wy, seed + 151);
      } else if (d < d2) d2 = d;
    }
  }
  return { d1, d2, id };
}

export interface Field {
  n: number;
  data: Float32Array;
}

export function makeField(n: number, fn: (u: number, v: number) => number): Field {
  const data = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = fn(i / n, j / n);
  return { n, data };
}

export function fieldAt(f: Field, u: number, v: number): number {
  const n = f.n;
  const x = u * n;
  const y = v * n;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const xa = ((x0 % n) + n) % n;
  const ya = ((y0 % n) + n) % n;
  const xb = xa + 1 === n ? 0 : xa + 1;
  const yb = ya + 1 === n ? 0 : ya + 1;
  const d = f.data;
  const a = d[ya * n + xa]!;
  const b = d[ya * n + xb]!;
  const c = d[yb * n + xa]!;
  const e = d[yb * n + xb]!;
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function blend(p: Pixels, x: number, y: number, c: RGB, a = 1): void {
  if (a <= 0) return;
  const xi = ((Math.floor(x) % p.w) + p.w) % p.w;
  const yi = ((Math.floor(y) % p.h) + p.h) % p.h;
  const i = (yi * p.w + xi) * 4;
  const d = p.data;
  if (a >= 1) {
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    return;
  }
  d[i] += (c[0] - d[i]!) * a;
  d[i + 1] += (c[1] - d[i + 1]!) * a;
  d[i + 2] += (c[2] - d[i + 2]!) * a;
}

export function sample(p: Pixels, x: number, y: number): RGB {
  const xi = ((Math.floor(x) % p.w) + p.w) % p.w;
  const yi = ((Math.floor(y) % p.h) + p.h) % p.h;
  const i = (yi * p.w + xi) * 4;
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!];
}

export function rect(
  p: Pixels,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c: RGB,
  a = 1,
): void {
  const ix0 = Math.floor(x0);
  const ix1 = Math.ceil(x1);
  const iy0 = Math.floor(y0);
  const iy1 = Math.ceil(y1);
  for (let y = iy0; y < iy1; y++) {
    const cy = Math.min(y + 1, y1) - Math.max(y, y0);
    if (cy <= 0) continue;
    for (let x = ix0; x < ix1; x++) {
      const cx = Math.min(x + 1, x1) - Math.max(x, x0);
      if (cx > 0) blend(p, x, y, c, a * cx * cy);
    }
  }
}

export function rectShaded(
  p: Pixels,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  shader: (u: number, v: number, x: number, y: number) => RGB | null,
  a = 1,
): void {
  const ix0 = Math.round(x0);
  const ix1 = Math.round(x1);
  const iy0 = Math.round(y0);
  const iy1 = Math.round(y1);
  const w = Math.max(1, ix1 - ix0);
  const h = Math.max(1, iy1 - iy0);
  for (let y = iy0; y < iy1; y++)
    for (let x = ix0; x < ix1; x++) {
      const c = shader((x - ix0 + 0.5) / w, (y - iy0 + 0.5) / h, x, y);
      if (c) blend(p, x, y, c, a);
    }
}

export function ellipse(
  p: Pixels,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  c: RGB,
  a = 1,
  feather = 1,
): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const reach = Math.max(rx, ry) + feather + 1;
  const m = Math.min(rx, ry);
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++)
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const lx = (dx * cos + dy * sin) / rx;
      const ly = (-dx * sin + dy * cos) / ry;
      const dn = Math.sqrt(lx * lx + ly * ly);
      const cov = clamp01((1 - dn) * (m / feather) + 0.5);
      if (cov > 0) blend(p, x, y, c, a * cov);
    }
}

// A turned rectangle (half sizes hw, hh) shaded by `shader(u, v)` with u and v in [-1, 1] across it
export function rotRect(
  p: Pixels,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  rot: number,
  shader: (u: number, v: number) => RGB | null,
  a = 1,
): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const reach = Math.hypot(hw, hh) + 1;
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++)
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      if (Math.abs(lx) > hw || Math.abs(ly) > hh) continue;
      const c = shader(lx / hw, ly / hh);
      if (c) blend(p, x, y, c, a);
    }
}

// A line with round-ish ends and a soft edge.
export function line(
  p: Pixels,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  c: RGB,
  a = 1,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  const half = width / 2;
  const reach = half + 1;
  const minX = Math.floor(Math.min(x0, x1) - reach);
  const maxX = Math.ceil(Math.max(x0, x1) + reach);
  const minY = Math.floor(Math.min(y0, y1) - reach);
  const maxY = Math.ceil(Math.max(y0, y1) + reach);
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const t = clamp01(((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2);
      const ex = x0 + dx * t - (x + 0.5);
      const ey = y0 + dy * t - (y + 0.5);
      const d = Math.sqrt(ex * ex + ey * ey);
      const cov = clamp01(half - d + 0.5);
      if (cov > 0) blend(p, x, y, c, a * cov);
    }
}

export function polyline(
  p: Pixels,
  pts: readonly (readonly [number, number])[],
  width: number,
  c: RGB,
  a = 1,
): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const s = pts[i]!;
    const e = pts[i + 1]!;
    line(p, s[0], s[1], e[0], e[1], width, c, a);
  }
}

/** Run `fn` for every pixel (x, y) and write the colour it returns */
export function eachPixel(p: Pixels, fn: (x: number, y: number, out: number[]) => void): void {
  const out = [0, 0, 0];
  const d = p.data;
  let i = 0;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      fn(x, y, out);
      d[i] = out[0]!;
      d[i + 1] = out[1]!;
      d[i + 2] = out[2]!;
      d[i + 3] = 255;
      i += 4;
    }
}

export function speckle(
  p: Pixels,
  rand: () => number,
  count: number,
  c: RGB,
  alphaMin: number,
  alphaMax: number,
  size = 1,
): void {
  for (let i = 0; i < count; i++) {
    const x = rand() * p.w;
    const y = rand() * p.h;
    const a = alphaMin + rand() * (alphaMax - alphaMin);
    if (size <= 1) blend(p, x, y, c, a);
    else
      ellipse(
        p,
        x,
        y,
        size * (0.5 + rand() * 0.6),
        size * (0.5 + rand() * 0.6),
        rand() * 3,
        c,
        a,
        0.8,
      );
  }
}

export function fingerprint(p: Pixels): string {
  let h = 2166136261;
  for (let i = 0; i < p.data.length; i++) h = Math.imul(h ^ p.data[i]!, 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function meanRgb(p: Pixels): RGB {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = p.w * p.h;
  for (let i = 0; i < p.data.length; i += 4) {
    r += p.data[i]!;
    g += p.data[i + 1]!;
    b += p.data[i + 2]!;
  }
  return [r / n, g / n, b / n];
}

export function seamRatio(p: Pixels, axis: 'x' | 'y'): number {
  const n = axis === 'x' ? p.w : p.h;
  const m = axis === 'x' ? p.h : p.w;
  const at = (i: number, j: number): number =>
    axis === 'x' ? (j * p.w + i) * 4 : (i * p.w + j) * 4;
  const between = (i: number, k: number): number => {
    let sum = 0;
    for (let j = 0; j < m; j++) {
      const a = at(i, j);
      const b = at(k, j);
      sum +=
        Math.abs(p.data[a]! - p.data[b]!) +
        Math.abs(p.data[a + 1]! - p.data[b + 1]!) +
        Math.abs(p.data[a + 2]! - p.data[b + 2]!);
    }
    return sum / m;
  };
  const seam = between(n - 1, 0);
  let inner = 0;
  for (let i = 1; i < n; i++) inner = Math.max(inner, between(i - 1, i));
  return seam / Math.max(1e-6, inner);
}
