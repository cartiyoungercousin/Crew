import { describe, expect, it, vi } from 'vitest';
import { SHARE_FORMATS, SHARE_FORMAT_IDS, layoutBox } from '@shared/wrapped/formats';
import { TOP_RANK_CARD, WRAPPED_CARDS } from '@shared/wrapped/cards';
import { fieldOf, wordZones, type CardFaceSide } from './cardField';
import { LAMPS, bandAt, bandStops, lightField, rgbOf, type LitSheet } from './cardMaterial';
import { foilColor, hasTwoFinishes, lookOf, type CardLook } from './cardLooks';
import { REST_LIGHT } from './cardMetal';
import type { CardFormat, CardTheme } from './wrappedState';

vi.setConfig({ testTimeout: 120_000 });

type Px = [number, number, number];
const luminance = ([r, g, b]: readonly number[]): number => {
  const c = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r!) + 0.7152 * c(g!) + 0.0722 * c(b!);
};
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const contrast = (a: string, b: string): number => ratio(luminance(rgbOf(a)), luminance(rgbOf(b)));
const over = (under: Px, top: readonly number[], alpha: number): Px => [
  under[0] + (top[0]! - under[0]) * alpha,
  under[1] + (top[1]! - under[1]) * alpha,
  under[2] + (top[2]! - under[2]) * alpha,
];
const finish = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};

const K = 0.25;
function sheetOf(card: number, theme: CardTheme, format: CardFormat, side: CardFaceSide) {
  const box = layoutBox(format);
  const { layout } = SHARE_FORMATS[format];
  const field = finish(fieldOf(card, box.width, box.height, layout, side, K));
  return {
    box,
    sheet: finish(lightField(field, lookOf(card, theme))),
    zones: wordZones(box.width, box.height, layout, side),
  };
}

// The colour of the metal at a sample, everything of drawMaterial laid over it, with the lamp in
// place `lamp`
function pixel(s: LitSheet, look: CardLook, x: number, y: number, lamp: number): Px {
  const o = (y * s.w + x) * 4;
  const light = { x: LAMPS[lamp]!, y: REST_LIGHT.y };
  const { base } = s;
  const lit = s.lamps[lamp]!;
  let c: Px = [base[o]!, base[o + 1]!, base[o + 2]!];
  c = over(c, [lit[o]!, lit[o + 1]!, lit[o + 2]!], lit[o + 3]! / 255);
  if (look.foil && s.foil) {
    const u = (x * s.w + y * s.h * 0.5) / (s.w * s.w + s.h * s.h * 0.25);
    c = over(
      c,
      foilColor(look.foil, u, light.x, light.y),
      (s.foil[o + 3]! / 255) * look.foil.alpha,
    );
  }
  for (const b of look.bands) {
    const half = Math.max(s.w, s.h) * b.width;
    const lean = half * 0.45;
    const [ax, ay] = [s.w * bandAt(b, light) - half, s.h / 2 - lean];
    const t = ((x - ax) * 2 * half + (y - ay) * 2 * lean) / (4 * half * half + 4 * lean * lean);
    if (t <= 0 || t >= 1) continue;
    const stops = bandStops(b.hard);
    const i = Math.max(
      1,
      stops.findIndex(([at]) => at >= t),
    );
    const [a0, v0] = stops[i - 1]!;
    const [a1, v1] = stops[i]!;
    c = over(c, b.rgb, b.alpha * (v0 + ((v1 - v0) * (t - a0)) / Math.max(1e-6, a1 - a0)));
  }
  return c;
}

function under(
  card: number,
  theme: CardTheme,
  format: CardFormat,
  side: CardFaceSide,
  lamp: number,
) {
  const { sheet, zones } = sheetOf(card, theme, format, side);
  const look = lookOf(card, theme);
  const ink = luminance(rgbOf(look.ink));
  const ink2 = luminance(rgbOf(look.ink2));
  const all: number[] = [];
  for (const z of zones)
    for (let y = Math.ceil(z.y0 * K); y < z.y1 * K; y++)
      for (let x = Math.ceil(z.x0 * K); x < z.x1 * K; x++)
        all.push(luminance(pixel(sheet, look, x, y, lamp)));
  // the hard side is the light one for light ink and the dark one for dark ink
  all.sort((a, b) => (ink > 0.4 ? b - a : a - b));
  const worst = all[Math.floor(all.length * 0.03)]!;
  const middle = all[all.length >> 1]!;
  return {
    ink: ratio(ink, worst),
    ink2: ratio(ink2, worst),
    mid: ratio(ink, middle),
    mid2: ratio(ink2, middle),
  };
}

const LOOKS = WRAPPED_CARDS.flatMap((c, card) =>
  (hasTwoFinishes(card) ? (['dark', 'light'] as const) : (['dark'] as const)).map((theme) => ({
    card,
    theme,
    name: `${c.id} ${theme}`,
  })),
);

describe('the words on every card', () => {
  it('read on the metal itself, relief, foil and reflections included: front and back, every size, at rest', () => {
    const low: string[] = [];
    for (const { card, theme, name } of LOOKS)
      for (const format of SHARE_FORMAT_IDS)
        for (const side of ['front', 'back'] as const) {
          const c = under(card, theme, format, side, 1);
          const at = `${name} ${format} ${side} ${JSON.stringify(c)}`;
          if (c.mid < 7 || c.mid2 < 5 || c.ink < 4.5 || c.ink2 < 3.6) low.push(at);
        }
    expect(low).toEqual([]);
  });

  it('and still read while the card is turned, wherever the lamp is', () => {
    const low: string[] = [];
    for (const { card, theme, name } of LOOKS)
      for (const lamp of [0, 2, 3, 4]) {
        const c = under(card, theme, 'x', 'front', lamp);
        if (c.mid2 < 4.5 || c.ink < 4.5 || c.ink2 < 3)
          low.push(`${name} ${lamp} ${JSON.stringify(c)}`);
      }
    expect(low).toEqual([]);
  });

  it('read on the plate and on the pin (7:1 and 4.5:1), and the big number stands off the metal (3:1 at least)', () => {
    for (const { card, theme, name } of LOOKS) {
      const p = lookOf(card, theme);
      expect(contrast(p.ink, p.pocketFloor), `${name} plate`).toBeGreaterThanOrEqual(7);
      expect(contrast(p.ink2, p.pocketFloor), `${name} plate, labels`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, p.pin), `${name} pin`).toBeGreaterThanOrEqual(4.5);
      for (const stop of [...p.polish, ...p.polishAccent])
        for (const ground of [p.bgFrom, p.bgTo])
          expect(contrast(stop, ground), `${name} ${stop} on ${ground}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('cards that cannot be taken for one another', () => {
  const small = (card: number, theme: CardTheme): Px[] => {
    const { sheet } = sheetOf(card, theme, 'x', 'front');
    const look = lookOf(card, theme);
    const out: Px[] = [];
    const [nx, ny] = [24, 14];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const sum: Px = [0, 0, 0];
        let n = 0;
        for (let y = Math.floor((j * sheet.h) / ny); y < ((j + 1) * sheet.h) / ny; y += 2)
          for (let x = Math.floor((i * sheet.w) / nx); x < ((i + 1) * sheet.w) / nx; x += 2, n++) {
            const c = pixel(sheet, look, x, y, 1);
            for (let k = 0; k < 3; k++) sum[k]! += c[k]!;
          }
        // the edge is most of what is seen of a small card's rim
        const rim = i === 0 || j === 0 || i === nx - 1 || j === ny - 1;
        const e = rgbOf(i + j < (nx + ny) / 2 ? look.edge.bright : look.edge.dark);
        out.push(
          rim
            ? over([sum[0] / n, sum[1] / n, sum[2] / n], e, 0.5)
            : [sum[0] / n, sum[1] / n, sum[2] / n],
        );
      }
    return out;
  };

  it('no two cards of a finish look nearly the same as thumbnails', () => {
    const close: string[] = [];
    for (const theme of ['dark', 'light'] as const) {
      const all = WRAPPED_CARDS.map((_, i) => small(i, theme));
      all.forEach((a, i) =>
        all.forEach((b, j) => {
          if (j <= i) return;
          const d =
            a.reduce(
              (s, p, k) => s + Math.hypot(p[0] - b[k]![0], p[1] - b[k]![1], p[2] - b[k]![2]),
              0,
            ) / a.length;
          if (d < 22)
            close.push(
              `${theme}: ${WRAPPED_CARDS[i]!.id} and ${WRAPPED_CARDS[j]!.id} ${d.toFixed(1)}`,
            );
        }),
      );
    }
    expect(close).toEqual([]);
  });

  it('each card of a rank has its own pin, and only the last of them a stone', () => {
    const looks = WRAPPED_CARDS.slice(0, 10).map((_, i) => lookOf(i, 'dark'));
    expect(new Set(looks.map((l) => l.pinShape)).size).toBe(10);
    expect(looks.map((l) => l.stone).indexOf(true)).toBe(TOP_RANK_CARD);
    expect(looks.filter((l) => l.stone)).toHaveLength(1);
  });

  it('a card with one finish keeps it whichever is asked for', () => {
    expect(
      WRAPPED_CARDS.slice(0, 10)
        .filter((_, i) => !hasTwoFinishes(i))
        .map((c) => c.id),
    ).toEqual(['double-shot', 'flat-white', 'master-roaster']);
    expect(lookOf(9, 'light')).toBe(lookOf(9, 'dark'));
    expect(lookOf(4, 'light')).not.toBe(lookOf(4, 'dark'));
  });
});
