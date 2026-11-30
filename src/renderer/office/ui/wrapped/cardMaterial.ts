// The metal of a Wrapped card, lit

import { SHARE_FORMATS, layoutBox, type ShareFormatId } from '@shared/wrapped/formats';
import { fieldOf, type CardFaceSide, type CardField } from './cardField';
import {
  foilColor,
  finishOf,
  lookOf,
  type Band,
  type CardLook,
  type Rgb,
  type Shimmer,
} from './cardLooks';
import type { CardLight } from './cardMetal';
import type { CardTheme } from './wrappedState';

type Ctx = CanvasRenderingContext2D;

// ---- the light, worked out (no canvas

// The places of the lamp the relief is worked out for; in between, two of them are mixed.
export const LAMPS = [-1, -0.5, 0, 0.5, 1] as const;
const LAMP_Y = -0.7;

// The pictures of a sheet as RGBA, `w` x `h`.
export interface LitSheet {
  w: number;
  h: number;
  base: Uint8ClampedArray;
  lamps: Uint8ClampedArray[];
  // White, as opaque as the foil is strong; null on a card without any.
  foil: Uint8ClampedArray | null;
}

export const rgbOf = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// How bright the ground may be under light words, and how dark under dark ones (0 to 255).
const MOST_UNDER = 84;
const LEAST_UNDER = 158;

const hue: [number, number, number] = [0, 0, 0];
export function shimmerAt(
  s: Shimmer,
  strength: number,
  phase: number,
  lx: number,
  u: number,
  v: number,
  own: Rgb | undefined,
  out: [number, number, number],
): number {
  const n = s.colors.length;
  if (s.kind === 'behind') {
    const dx = u + lx * 0.7 - 0.05;
    const dy = v + 0.12;
    const glow = Math.exp(-(dx * dx + dy * dy) * 2.6);
    const from = own ?? s.colors[0]!;
    for (let c = 0; c < 3; c++) out[c] = Math.min(255, from[c]! * 1.6 + 26 + glow * 34);
    return strength * (0.03 + 0.97 * glow);
  }
  if (s.kind === 'flash') {
    const away = Math.abs(phase * 2.4 - 1.2 - lx);
    const c0 = s.colors[Math.floor(phase * 97) % n]!;
    out[0] = c0[0];
    out[1] = c0[1];
    out[2] = c0[2];
    return strength * (0.14 + 0.86 * Math.max(0, 1 - away * 2.2));
  }
  const at = phase + lx * s.travel;
  const p = (at - Math.floor(at)) * n;
  const i = Math.floor(p) % n;
  const t = p - Math.floor(p);
  const a = s.colors[i]!;
  const b = s.colors[(i + 1) % n]!;
  for (let c = 0; c < 3; c++) out[c] = a[c]! + (b[c]! - a[c]!) * t;
  return strength;
}

export function* lightField(f: CardField, look: CardLook): Generator<void, LitSheet> {
  const { w, h } = f;
  const n = w * h;
  const base = new Uint8ClampedArray(n * 4);
  const lamps = LAMPS.map(() => new Uint8ClampedArray(n * 4));
  const foil = look.foil ? new Uint8ClampedArray(n * 4) : null;
  const from = rgbOf(look.bgFrom);
  const to = rgbOf(look.bgTo);
  const second = rgbOf(look.inlay);
  const { relief, gloss, glints, lit, shade } = look.shine;
  const span = w * w + h * h;
  // the slope is per design unit; samples stand 1 / k units apart
  const slope = f.k / 2;
  const short = Math.min(w, h);
  // light letters need the ground under them to stay dark, and dark ones to stay light
  const lightInk = rgbOf(look.ink)[0] > 140;
  const panes = look.panes?.map(rgbOf);
  const { shimmer } = look;
  const { lean, shift, pane } = f;
  for (let y = 0, at = 0; y < h; y++) {
    const up = y > 0 ? -w : 0;
    const down = y < h - 1 ? w : 0;
    for (let x = 0; x < w; x++, at++) {
      const o = at * 4;
      const g = (x * w + y * h) / span;
      const tone = f.tone[at]!;
      const inlay = f.inlay[at]!;
      // 1 right under the words, 0 away from them
      const words = pane ? Math.max(0, (1 - f.quiet[at]!) / (1 - f.calm)) : 0;
      const own = pane && panes && pane[at]! >= 0 ? panes[pane[at]!] : undefined;
      for (let c = 0; c < 3; c++) {
        const plain = from[c]! + (to[c]! - from[c]!) * g;
        // under the words the panes come closer to the plain ground
        const ground = own
          ? plain + (own[c]! * (1.1 - 0.3 * g) - plain) * (0.2 + 0.8 * f.quiet[at]!)
          : plain;
        const v = ground + (second[c]! * (1.12 - 0.34 * g) - ground) * inlay;
        base[o + c] = tone > 0 ? v + (lit[c]! - v) * tone : v * (1 + tone);
      }
      if (words > 0) {
        // no line of gold may be as bright as the letters on it (nor any shade as dark as dark
        // ones)
        const luma = base[o]! * 0.3 + base[o + 1]! * 0.59 + base[o + 2]! * 0.11;
        if (lightInk) {
          const most = 255 - words * (255 - MOST_UNDER);
          if (luma > most) for (let c = 0; c < 3; c++) base[o + c]! *= most / luma;
        } else {
          const least = words * LEAST_UNDER;
          if (luma < least)
            for (let c = 0; c < 3; c++)
              base[o + c]! += (255 - base[o + c]!) * ((least - luma) / (255 - luma));
        }
      }
      base[o + 3] = 255;
      if (foil) {
        foil[o] = foil[o + 1] = foil[o + 2] = 255;
        foil[o + 3] = f.foil[at]! * (1 - words * 0.72) * 255;
      }

      const q = f.quiet[at]!;
      const against = 0.04 + 0.84 * q * q * q;
      const left = x > 0 ? -1 : 0;
      const right = x < w - 1 ? 1 : 0;
      const gx =
        (f.height[at + right]! - f.height[at + left]!) * slope * q + (lean ? lean[at * 2]! : 0);
      const gy =
        (f.height[at + down]! - f.height[at + up]!) * slope * q + (lean ? lean[at * 2 + 1]! : 0);
      const nl = 1 / Math.sqrt(gx * gx * 0.6 + gy * gy * 0.6 + 1);
      for (let i = 0; i < lamps.length; i++) {
        const lx = LAMPS[i]!;
        // the lamp hangs a little way off, so each part of the card meets it at its own angle
        const dx = lx * 0.9 - ((x - w / 2) / short) * 0.75;
        const dy = LAMP_Y * 0.9 - ((y - h / 2) / short) * 0.75;
        const half = 1 / Math.sqrt(dx * dx + dy * dy + 6.25); // towards the point between the lamp and the reader
        const facing = (2.5 - (gx * dx + gy * dy) * 0.775) * nl * half;
        const glint = Math.exp(-gloss * (1 - facing) * 1.6);
        const a = -(gx * lx + gy * LAMP_Y) * relief + glint * glints * (0.25 + 0.75 * q);
        const px = lamps[i]!;
        const tint = a > 0 ? lit : shade;
        const strength = Math.min(a > 0 === lightInk ? against : 0.88, Math.abs(a));
        const own2 = shimmer && shift ? shift[at * 2]! : 0;
        if (own2 > 0.01) {
          // the point's own colour for this lamp, under the light and shade
          const s = shimmerAt(
            shimmer!,
            own2,
            shift![at * 2 + 1]!,
            lx,
            (x - w / 2) / short,
            (y - h / 2) / short,
            own,
            hue,
          );
          const under = Math.min(s, shimmer!.alpha);
          const whole = strength + under * (1 - strength);
          for (let c = 0; c < 3; c++)
            px[o + c] =
              (tint[c]! * strength + hue[c]! * under * (1 - strength)) / Math.max(1e-4, whole);
          px[o + 3] = whole * 255;
        } else {
          px[o] = tint[0];
          px[o + 1] = tint[1];
          px[o + 2] = tint[2];
          px[o + 3] = strength * 255;
        }
      }
    }
    if (y % 10 === 9) yield;
  }
  return { w, h, base, lamps, foil };
}

export function lampMix(x: number): { a: number; b: number; t: number } {
  const p = Math.max(0, Math.min(LAMPS.length - 1, (x + 1) * 2));
  const a = Math.min(LAMPS.length - 2, Math.floor(p));
  return { a, b: a + 1, t: p - a };
}

export const bandAt = (b: Band, light: CardLight): number =>
  0.5 + light.x * 0.62 + light.y * 0.1 + b.at;

export function bandStops(hard: number): readonly (readonly [number, number])[] {
  const shoulder = 0.4 - hard * 0.28;
  const top = 0.5 - hard * 0.34;
  return [
    [0, 0],
    [shoulder, 0.5],
    [top, 1],
    [1 - top, 1],
    [1 - shoulder, 0.5],
    [1, 0],
  ];
}

export interface MaterialSpec {
  card: number;
  theme: CardTheme;
  format: ShareFormatId;
  side: CardFaceSide;
  k?: number;
}

export interface Material {
  look: CardLook;
  base: HTMLCanvasElement;
  lamps: HTMLCanvasElement[];
  foil: HTMLCanvasElement | null;
}

const MOST = 1_100_000;
const ROUGH = 36_000;

const kFor = (format: ShareFormatId, samples: number): number => {
  const box = layoutBox(format);
  return Math.min(1, Math.sqrt(samples / (box.width * box.height)));
};
const fullK = (format: ShareFormatId): number => kFor(format, MOST);

const keyOf = (s: MaterialSpec, k: number): string =>
  [s.card, finishOf(s.card, s.theme), SHARE_FORMATS[s.format].id, s.side, k.toFixed(3)].join(':');

const kept = new Map<string, Material>();
const KEEP_SAMPLES = 2_600_000;

function keep(key: string, m: Material): Material {
  kept.delete(key);
  kept.set(key, m);
  let total = 0;
  for (const v of kept.values()) total += v.base.width * v.base.height;
  for (const [k, v] of kept) {
    if (total <= KEEP_SAMPLES || k === key) break;
    total -= v.base.width * v.base.height;
    kept.delete(k);
  }
  return m;
}
function recall(key: string): Material | null {
  const m = kept.get(key);
  if (m) {
    kept.delete(key);
    kept.set(key, m);
  }
  return m ?? null;
}

const picture = (w: number, h: number, px: Uint8ClampedArray): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const image = new ImageData(w, h);
  image.data.set(px);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
};

function* work(s: MaterialSpec, k: number): Generator<void, Material> {
  const box = layoutBox(s.format);
  const { layout } = SHARE_FORMATS[s.format];
  const look = lookOf(s.card, s.theme);
  const field = yield* fieldOf(s.card, box.width, box.height, layout, s.side, k);
  const sheet = yield* lightField(field, look);
  const lamps: HTMLCanvasElement[] = [];
  for (const px of sheet.lamps) {
    lamps.push(picture(sheet.w, sheet.h, px));
    yield;
  }
  return {
    look,
    base: picture(sheet.w, sheet.h, sheet.base),
    lamps,
    foil: sheet.foil ? picture(sheet.w, sheet.h, sheet.foil) : null,
  };
}
function finish<T>(g: Generator<void, T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

// The fine materials being made in the gaps between frames, by key.
const making = new Map<string, Generator<void, Material>>();

export function materialFor(s: MaterialSpec, rough: boolean): Material | null {
  if (typeof document === 'undefined') return null;
  const k = s.k ?? fullK(s.format);
  const key = keyOf(s, k);
  const fine = recall(key);
  if (fine) return fine;
  const small = kFor(s.format, ROUGH);
  if (!rough || k <= small) {
    // one that is half made already is finished, not begun again
    const m = finish(making.get(key) ?? work(s, k));
    making.delete(key);
    return keep(key, m);
  }
  const roughKey = keyOf(s, small);
  return recall(roughKey) ?? keep(roughKey, finish(work(s, small)));
}

// Is the fine material of this card ready?
export const materialReady = (s: MaterialSpec): boolean =>
  kept.has(keyOf(s, s.k ?? fullK(s.format)));

/** How long the making may hold the page at a time */
const SLICE_MS = 8;
const HEAD_START_MS = 80;

export function prepareMaterial(s: MaterialSpec, ready: () => void): () => void {
  if (materialReady(s)) return () => undefined;
  const k = s.k ?? fullK(s.format);
  const key = keyOf(s, k);
  const g = work(s, k);
  making.set(key, g);
  let timer = 0;
  const step = (): void => {
    if (materialReady(s)) {
      ready();
      return;
    }
    const until = performance.now() + SLICE_MS;
    do {
      const r = g.next();
      if (r.done) {
        making.delete(key);
        keep(key, r.value);
        ready();
        return;
      }
    } while (performance.now() < until);
    timer = window.setTimeout(step, 0);
  };
  timer = window.setTimeout(step, HEAD_START_MS);
  return () => {
    window.clearTimeout(timer);
    if (making.get(key) === g) making.delete(key);
  };
}

function band(ctx: Ctx, b: Band, w: number, h: number, light: CardLight): void {
  const cx = w * bandAt(b, light);
  const half = Math.max(w, h) * b.width;
  const lean = half * 0.45;
  const g = ctx.createLinearGradient(cx - half, h / 2 - lean, cx + half, h / 2 + lean);
  const rgb = b.rgb.join(', ');
  for (const [at, share] of bandStops(b.hard))
    g.addColorStop(at, `rgba(${rgb}, ${(b.alpha * share).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

let scratch: HTMLCanvasElement | null = null;
function foilNow(m: Material, light: CardLight): HTMLCanvasElement | null {
  const { foil } = m.look;
  if (!foil || !m.foil) return null;
  scratch ??= document.createElement('canvas');
  const { width, height } = m.foil;
  if (scratch.width !== width || scratch.height !== height) {
    scratch.width = width;
    scratch.height = height;
  }
  const ctx = scratch.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, width, height * 0.5);
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const [r, gr, b] = foilColor(foil, i / steps, light.x, light.y);
    g.addColorStop(i / steps, `rgb(${Math.round(r)}, ${Math.round(gr)}, ${Math.round(b)})`);
  }
  ctx.globalCompositeOperation = 'copy';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(m.foil, 0, 0);
  return scratch;
}

export function drawMaterial(
  ctx: Ctx,
  look: CardLook,
  m: Material | null,
  w: number,
  h: number,
  light: CardLight,
): void {
  if (!m) {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, look.bgFrom);
    g.addColorStop(1, look.bgTo);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(m.base, 0, 0, w, h);
    const { a, b, t } = lampMix(light.x);
    if (t < 0.999) {
      ctx.globalAlpha = 1 - t;
      ctx.drawImage(m.lamps[a]!, 0, 0, w, h);
    }
    if (t > 0.001) {
      ctx.globalAlpha = t;
      ctx.drawImage(m.lamps[b]!, 0, 0, w, h);
    }
    const foil = foilNow(m, light);
    if (foil) {
      ctx.globalAlpha = look.foil!.alpha;
      ctx.drawImage(foil, 0, 0, w, h);
    }
    ctx.globalAlpha = 1;
  }
  for (const b of look.bands) band(ctx, b, w, h, light);
}
