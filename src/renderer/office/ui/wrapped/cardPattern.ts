import type { CardLayout } from '@shared/wrapped/formats';

/** What one point of a pattern is: height in design units, tone -1 to 1, inlay and foil 0 to 1 */
export interface Spot {
  h: number;
  t: number;
  i: number;
  f: number;
  a: number;
  b: number;
  s: number;
  p: number;
  c: number;
}
export type Shape = (x: number, y: number, o: Spot) => void;

export interface Stroke {
  pts: readonly (readonly [number, number])[];
  r: number;
  height: number;
  inlay: number;
  foil: number;
}

export interface Pattern {
  shape: Shape;
  strokes?: readonly Stroke[];
  calm: number;
  halves?: boolean;
  even?: boolean;
}

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const TABLE = (() => {
  const t = new Float32Array(65536);
  let seed = 20261;
  for (let i = 0; i < t.length; i++) {
    seed = (seed * 48271) % 2147483647;
    t[i] = seed / 2147483647;
  }
  return t;
})();
export const hash = (x: number, y: number): number => TABLE[((x & 255) << 8) | (y & 255)]!;

export function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}
export const fbm = (x: number, y: number): number =>
  noise(x, y) * 0.57 +
  noise(x * 2.03 + 7, y * 2.03 + 3) * 0.29 +
  noise(x * 4.1 + 1, y * 4.1) * 0.14;

export type CardFaceSide = 'front' | 'back';
export type Make = (W: number, H: number, layout: CardLayout, side: CardFaceSide) => Pattern;

export function backMug(W: number, H: number): { x: number; y: number; w: number; h: number } {
  const wide = W > H * 1.3;
  const w = wide ? H * 0.68 : W * (H > W ? 0.56 : 0.38);
  const h = w * MUG_ASPECT;
  return { x: wide ? W * 0.27 : W / 2, y: wide ? H / 2 : H * 0.08 + h / 2, w, h };
}
export const MUG_ASPECT = 979 / 900;

export type Pt = readonly [number, number];
export function curl(r: number, from: number, turn: 1 | -1, winds: number): Pt[] {
  const pts: Pt[] = [];
  const steps = Math.round(26 * winds);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = from + turn * t * winds * TAU;
    const d = r * (1 - t * 0.86);
    pts.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  return pts;
}
export const line = (pts: readonly Pt[], r: number, height: number, foil = 1): Stroke => ({
  pts,
  r,
  height,
  inlay: 1,
  foil,
});
export const dot = (x: number, y: number, r: number, height: number, foil = 1): Stroke =>
  line(
    [
      [x, y],
      [x + 0.01, y],
    ],
    r,
    height,
    foil,
  );

export function corners(W: number, H: number, one: readonly Stroke[]): Stroke[] {
  const flip = (fx: boolean, fy: boolean): Stroke[] =>
    one.map((s) => ({
      ...s,
      pts: s.pts.map(([x, y]) => [fx ? W - x : x, fy ? H - y : y] as const),
    }));
  return [...flip(false, false), ...flip(true, false), ...flip(false, true), ...flip(true, true)];
}
