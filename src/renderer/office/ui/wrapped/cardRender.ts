// draws the Crew Wrapped card into a 2D canvas at one of the share sizes (shared/wrapped/formats.ts

import type { CardModel, CardTile } from '@shared/wrapped/card';
import {
  SHARE_FORMATS,
  SHARE_FORMAT_IDS,
  layoutBox,
  type CardLayout,
  type LayoutBox,
} from '@shared/wrapped/formats';
import { drawCrewMark } from '../../../shared/brandMark';
import {
  CARD_RADIUS,
  REST_LIGHT,
  chamfer,
  coinRim,
  enamel,
  engraved,
  groove,
  metalSheet,
  pocket,
  raised,
  rimWidth,
  roundRect,
  type CardLight,
  type Relief,
} from './cardMetal';
import { CARD_FONT, PALETTES, type CardPalette } from './cardPalette';
import type { CardFormat, CardTheme } from './wrappedState';

export const CARD_SIZES = Object.fromEntries(
  SHARE_FORMAT_IDS.map((id) => [
    id,
    { width: SHARE_FORMATS[id].width, height: SHARE_FORMATS[id].height },
  ]),
) as Readonly<Record<CardFormat, { width: number; height: number }>>;

const font = (weight: number, size: number): string => `${weight} ${size}px ${CARD_FONT}`;

export interface CardFace {
  image: CanvasImageSource | null;
  color: string | null;
  /** The letter shown when there is no portrait */
  initial: string;
}

export interface CardDrawInput {
  model: CardModel;
  theme: CardTheme;
  format: CardFormat;
  face: CardFace;
  /** The mug behind the text (useCardMug.ts), when it is ready */
  mug?: CanvasImageSource | null;
  light?: CardLight;
  previewWidth?: number;
}

type Ctx = CanvasRenderingContext2D;

interface Look extends CardPalette {
  light: CardLight;
}

interface TextOptions {
  align?: CanvasTextAlign;
  color: string | CanvasGradient;
  relief?: readonly Relief[];
  maxWidth?: number;
  // In px, can be negative.
  tracking?: number;
}

function text(ctx: Ctx, value: string, x: number, y: number, f: string, o: TextOptions): number {
  ctx.font = f;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = `${o.tracking ?? 0}px`;
  let shown = value;
  if (o.maxWidth !== undefined) shown = ellipsize(ctx, value, o.maxWidth);
  for (const r of o.relief ?? []) {
    ctx.fillStyle = r.color;
    ctx.fillText(shown, x + r.dx, y + r.dy);
  }
  ctx.fillStyle = o.color;
  ctx.fillText(shown, x, y);
  return ctx.measureText(shown).width;
}

function ellipsize(ctx: Ctx, value: string, width: number): string {
  if (ctx.measureText(value).width <= width) return value;
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${value.slice(0, mid).trimEnd()}…`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${value.slice(0, lo).trimEnd()}…`;
}

/** The largest size, from `max` down, at which `value` fits `width` */
function fitSize(
  ctx: Ctx,
  value: string,
  weight: number,
  max: number,
  min: number,
  width: number,
  tracking = 0,
): number {
  for (let size = max; size > min; size -= 2) {
    ctx.font = font(weight, size);
    ctx.letterSpacing = `${tracking * (size / max)}px`;
    if (ctx.measureText(value).width <= width) return size;
  }
  return min;
}

function background(ctx: Ctx, p: Look, w: number, h: number): void {
  ctx.fillStyle = p.corner;
  ctx.fillRect(0, 0, w, h);
  roundRect(ctx, 0, 0, w, h, CARD_RADIUS);
  ctx.clip();
  metalSheet(ctx, p, w, h, p.light);
}

const MUG_ASPECT = 979 / 900;

const MUG_PLACE: Readonly<Record<CardLayout, { x: number; y: number; size: number }>> = {
  wide: { x: 0.53, y: 0.395, size: 0.7 },
  tall: { x: 0.6, y: 0.48, size: 0.96 },
  story: { x: 0.56, y: 0.5, size: 1.0 },
  square: { x: 0.6, y: 0.48, size: 0.92 },
};

function mugBehind(
  ctx: Ctx,
  p: Look,
  mug: CanvasImageSource,
  layout: CardLayout,
  w: number,
  h: number,
): void {
  const at = MUG_PLACE[layout];
  const mw = Math.min(w, h) * at.size;
  const mh = mw * MUG_ASPECT;
  ctx.save();
  ctx.globalAlpha = p.mug;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mug, w * at.x - mw / 2, h * at.y - mh / 2, mw, mh);
  ctx.restore();
}

function rankPin(ctx: Ctx, p: Look, name: string, color: string, x: number, y: number): number {
  ctx.font = font(650, 20);
  ctx.letterSpacing = '0px';
  const w = ctx.measureText(name).width + 54;
  const h = 38;
  for (const r of raised(p, p.light, 2.4)) {
    ctx.fillStyle = r.color;
    roundRect(ctx, x + r.dx, y + r.dy, w, h, h / 2);
    ctx.fill();
  }
  ctx.fillStyle = p.pin;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  enamel(ctx, p.light, x + 14, y + 12, 14, 14, 7, color);
  text(ctx, name, x + 37, y + 26, font(650, 20), {
    color: p.ink,
    relief: engraved(p, p.light, 1),
  });
  return w;
}

function header(ctx: Ctx, p: Look, m: CardModel, x: number, y: number, right: number): void {
  const size = 46;
  drawCrewMark(ctx, x, y - 4, size);
  const crewW = text(ctx, 'Crew', x + size + 12, y + 30, font(700, 32), {
    color: p.ink,
    tracking: -0.4,
    relief: raised(p, p.light, 1.6),
  });
  let left = x + size + 12 + crewW + 20;
  if (m.rank) left += rankPin(ctx, p, m.rank.name, m.rank.color, left, y) + 20;

  // the period and its days, engraved, right-aligned; a long project name is cut before it reaches
  // the logo
  const cut = engraved(p, p.light, 1.2);
  const span = m.scope ? `${m.scope} · ${m.rangeLabel}` : m.rangeLabel;
  ctx.font = font(650, 22);
  ctx.letterSpacing = '0px';
  const period = ctx.measureText(m.periodLabel).width;
  const shown = text(ctx, span, right, y + 28, font(500, 22), {
    align: 'right',
    color: p.ink2,
    maxWidth: Math.max(60, right - left - period - 16),
    relief: cut,
  });
  text(ctx, m.periodLabel, right - shown - 16, y + 28, font(650, 22), {
    align: 'right',
    color: p.ink,
    relief: cut,
  });
}

function hero(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  x: number,
  baseline: number,
  width: number,
  size: number,
): number {
  const fitted = fitSize(ctx, m.hero.value, 700, size, 80, width, -size * 0.02);
  const polish = (stops: readonly [string, string, string]): CanvasGradient => {
    // the polish slides along the letters as the lamp moves
    const slide = fitted * 0.25 * p.light.y;
    const g = ctx.createLinearGradient(0, baseline - fitted * 0.72 - slide, 0, baseline + slide);
    g.addColorStop(0, stops[0]);
    g.addColorStop(0.5, stops[1]);
    g.addColorStop(1, stops[2]);
    return g;
  };
  const relief = raised(p, p.light, fitted * 0.021);
  const tracking = -fitted * 0.02;
  // the unit (k, M, B) is the one place the accent colour touches the number
  const unit = /^(.*?)([kMB])$/.exec(m.hero.value);
  const digits = unit ? unit[1]! : m.hero.value;
  const drawn = text(ctx, digits, x, baseline, font(700, fitted), {
    color: polish(p.polish),
    tracking,
    relief,
  });
  if (unit) {
    text(ctx, unit[2]!, x + drawn + fitted * 0.02, baseline, font(700, fitted), {
      color: polish(p.polishAccent),
      tracking,
      relief,
    });
  }
  const labelSize = Math.round(size * 0.15);
  const labelY = baseline + Math.round(size * 0.23);
  text(ctx, m.hero.label, x + 4, labelY, font(600, labelSize), {
    color: p.ink2,
    relief: engraved(p, p.light, 1.4),
  });
  let bottom = labelY;
  if (m.hero.note) {
    bottom = labelY + Math.round(labelSize * 1.05);
    text(ctx, m.hero.note, x + 4, bottom, font(500, Math.round(labelSize * 0.62)), {
      color: p.ink2,
      maxWidth: width,
      relief: engraved(p, p.light, 1),
    });
  }
  return bottom;
}

/** The tokens' split: a slot milled along the card, filled with enamel, and its legend */
function split(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  scale: number,
): number {
  const parts = m.split;
  if (!parts) return y;
  const h = Math.round(20 * scale);
  const color = { input: p.accent, output: p.output, cached: p.cached } as const;
  pocket(ctx, p, p.light, x, y, width, h, h / 2, 4);
  const lay = 3; // the wall left showing round the enamel
  const inner = width - lay * 2;
  const gap = 3;
  let at = x + lay;
  parts.forEach((part, i) => {
    const w = Math.max(6, inner * part.share - (i < parts.length - 1 ? gap : 0));
    const room = Math.min(w, x + width - lay - at);
    if (room > 2) enamel(ctx, p.light, at, y + lay, room, h - lay * 2, h / 2 - lay, color[part.id]);
    at += w + gap;
  });
  // the legend
  const cut = engraved(p, p.light, 1);
  const dot = 13 * scale;
  const type = Math.round(20 * scale);
  let lx = x + 4;
  const ly = y + h + Math.round(36 * scale);
  for (const part of parts) {
    enamel(ctx, p.light, lx, ly - dot, dot, dot, dot / 2, color[part.id]);
    const from = lx + 22 * scale;
    const label = text(ctx, `${part.label} `, from, ly, font(500, type), {
      color: p.ink2,
      relief: cut,
    });
    const value = text(ctx, part.value, from + label, ly, font(650, type), {
      color: p.ink,
      relief: cut,
    });
    lx = from + label + value + 28 * scale;
  }
  return ly;
}

function face(ctx: Ctx, p: Look, input: CardFace, cx: number, cy: number, r: number): void {
  const ring = input.color ?? p.cached;
  coinRim(ctx, p, p.light, cx, cy, r, ring);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (input.image) {
    ctx.fillStyle = p.well;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(input.image, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = ring;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    text(ctx, input.initial, cx, cy + r * 0.34, font(700, Math.round(r * 1.05)), {
      align: 'center',
      color: p.onAccent,
    });
  }
  // the rim's shadow falls into the well on the lamp's side
  ctx.strokeStyle = p.cast;
  ctx.lineWidth = r * 0.16;
  ctx.beginPath();
  ctx.arc(cx - p.light.x * r * 0.1, cy - p.light.y * r * 0.1, r * 1.09, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function topAgent(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  f: CardFace,
  x: number,
  cy: number,
  width: number,
  r: number,
): void {
  if (!m.topAgent) return;
  const rim = rimWidth(r);
  face(ctx, p, f, x + r + rim, cy, r);
  const tx = x + (r + rim) * 2 + 24;
  const room = width - (tx - x);
  const cut = engraved(p, p.light, 1.1);
  text(ctx, 'Top agent', tx, cy - r * 0.5, font(600, 20), { color: p.ink2, relief: cut });
  const nameSize = fitSize(ctx, m.topAgent.name, 700, 40, 22, room);
  text(ctx, m.topAgent.name, tx, cy + r * 0.2, font(700, nameSize), {
    color: p.ink,
    maxWidth: room,
    relief: raised(p, p.light, 1.4),
  });
  const captionSize = fitSize(ctx, m.topAgent.caption, 500, 21, 15, room);
  text(ctx, m.topAgent.caption, tx, cy + r * 0.7, font(500, captionSize), {
    color: p.ink2,
    maxWidth: room,
    relief: cut,
  });
}

function bars(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const a = m.activity;
  if (!a) return;
  const n = a.bars.length;
  const gap = n > 40 ? 2 : n > 20 ? 4 : 12;
  const bw = Math.max(2, (width - gap * (n - 1)) / n);
  const peak = Math.max(1, a.max);
  const walls = bw >= 14;
  const lay = walls ? 3 : 0;
  const r = Math.min(8, bw / 2);
  a.bars.forEach((bar, i) => {
    const bx = x + i * (bw + gap);
    ctx.globalAlpha = bar.future ? 0.5 : 1;
    pocket(ctx, p, p.light, bx, y, bw, height, r, walls ? 4 : 1.5);
    ctx.globalAlpha = 1;
    if (bar.turns <= 0 || bar.future) return;
    const bh = Math.max(Math.min(bw, 10), (bar.turns / peak) * (height - lay * 2));
    const color = bar.turns === a.max ? p.accent : p.accentSoft;
    enamel(
      ctx,
      p.light,
      bx + lay,
      y + height - lay - bh,
      bw - lay * 2,
      bh,
      Math.max(1, r - lay),
      color,
    );
  });
  const cap = y + height + 30;
  const relief = engraved(p, p.light, 1);
  const f = font(500, 17);
  text(ctx, a.firstLabel, x, cap, f, { color: p.ink2, relief });
  text(ctx, a.caption, x + width / 2, cap, f, { align: 'center', color: p.ink2, relief });
  text(ctx, a.lastLabel, x + width, cap, f, { align: 'right', color: p.ink2, relief });
}

interface TileStyle {
  value: number;
  label: number;
  note: number;
}

function tileWidth(ctx: Ctx, t: CardTile, s: TileStyle): number {
  ctx.letterSpacing = '0px';
  ctx.font = font(700, s.value);
  let value = ctx.measureText(t.value).width;
  if (t.note) {
    ctx.font = font(500, s.note);
    value += 10 + ctx.measureText(t.note).width;
  }
  ctx.font = font(500, s.label);
  return Math.ceil(Math.max(value, ctx.measureText(t.label).width));
}

function rowOfTiles(
  ctx: Ctx,
  tiles: readonly CardTile[],
  inner: number,
  base: TileStyle,
): { style: TileStyle; xs: number[]; gap: number } {
  const minGap = 52;
  const maxGap = 96;
  let style = base;
  for (const scale of [1, 0.92, 0.85, 0.78, 0.72]) {
    style = {
      value: Math.round(base.value * scale),
      label: Math.round(base.label * scale),
      note: Math.round(base.note * scale),
    };
    const widths = tiles.map((t) => tileWidth(ctx, t, style));
    const free = inner - widths.reduce((a, b) => a + b, 0);
    const gap = tiles.length > 1 ? free / (tiles.length - 1) : 0;
    if ((tiles.length > 1 ? gap >= minGap : free >= 0) || scale === 0.72) {
      const g = Math.max(0, Math.min(maxGap, gap));
      const xs: number[] = [];
      let at = 0;
      widths.forEach((w) => {
        xs.push(at);
        at += w + g;
      });
      return { style, xs, gap: g };
    }
  }
  return { style, xs: [], gap: 0 };
}

function tile(ctx: Ctx, p: Look, t: CardTile, x: number, baseline: number, s: TileStyle): void {
  const vw = text(ctx, t.value, x, baseline, font(700, s.value), {
    color: p.ink,
    tracking: -s.value * 0.02,
    relief: raised(p, p.light, 1.7),
  });
  const relief = engraved(p, p.light, 1);
  if (t.note)
    text(ctx, t.note, x + vw + 10, baseline, font(500, s.note), { color: p.ink2, relief });
  text(ctx, t.label, x, baseline + s.label + 12, font(500, s.label), { color: p.ink2, relief });
}

/** the smaller facts on one line; one that would run past the edge is left off rather than cut */
function facts(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  size: number,
): void {
  const relief = engraved(p, p.light, 1);
  let at = x;
  m.facts.forEach((fact, i) => {
    ctx.letterSpacing = '0px';
    ctx.font = font(500, size);
    const label = ctx.measureText(`${fact.label} `).width;
    ctx.font = font(650, size);
    const value = ctx.measureText(fact.value).width;
    const lead = i > 0 ? 16 + ctx.measureText('·').width + 16 : 0;
    if (at + lead + label + value > x + width) return;
    if (i > 0) {
      text(ctx, '·', at + 16, y, font(600, size), { color: p.ink2, relief });
      at += lead;
    }
    text(ctx, `${fact.label} `, at, y, font(500, size), { color: p.ink2, relief });
    text(ctx, fact.value, at + label, y, font(650, size), { color: p.ink, relief });
    at += label + value;
  });
}

// The plate the main stats sit on: a wide shallow pocket near the bottom of the card.
function plate(ctx: Ctx, p: Look, x: number, y: number, w: number, h: number): void {
  pocket(ctx, p, p.light, x, y, w, h, 18, 4);
}

function wide(ctx: Ctx, input: CardDrawInput, p: Look, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const H = box.height;
  const PAD = 58;
  const inner = W - PAD * 2;
  // a taller sheet than the 627 of a LinkedIn post gives its extra height to the space between the
  // pieces
  const extra = Math.max(0, H - 627);
  header(ctx, p, m, PAD, 50 + extra * 0.1, W - PAD);

  const lift = extra * 0.45;
  const leftW = 610;
  const bottom = hero(ctx, p, m, PAD, 270 + lift, leftW, 186);
  split(ctx, p, m, PAD, Math.max(bottom + 26, 338 + lift), leftW, 1);

  // the right column: the top agent, then the days (centred in the column when there are no bars)
  const colX = 752;
  const colW = W - PAD - colX;
  const hasBars = m.activity !== null;
  topAgent(ctx, p, m, input.face, colX, (hasBars ? 184 : 250) + lift * 0.9, colW, 60);
  if (hasBars) bars(ctx, p, m, colX, 282 + lift, colW, 86);

  const plateH = 128;
  const top = H - 48 - plateH;
  plate(ctx, p, PAD - 8, top, inner + 16, plateH);
  const row = rowOfTiles(ctx, m.tiles, inner - 48, { value: 42, label: 19, note: 20 });
  m.tiles.forEach((t, i) => {
    const x = PAD + 24 + (row.xs[i] ?? 0);
    if (i > 0) {
      const edge = x - row.gap / 2;
      groove(ctx, p, p.light, edge, top + 30, edge, top + plateH - 30);
    }
    tile(ctx, p, t, x, top + 66, row.style);
  });
}

/** The stats of a stacked card on their plate, `cols` to a row */
function tileGrid(
  ctx: Ctx,
  p: Look,
  m: CardModel,
  x: number,
  top: number,
  width: number,
  cols: number,
  pitch: number,
  style: TileStyle,
): void {
  const rows = Math.max(1, Math.ceil(m.tiles.length / cols));
  plate(ctx, p, x - 8, top, width + 16, rows * pitch + 22);
  const cw = width / cols;
  m.tiles.forEach((t, i) => {
    const col = i % cols;
    const left = x + col * cw;
    const base = top + 11 + Math.floor(i / cols) * pitch + pitch * 0.55;
    if (col > 0) groove(ctx, p, p.light, left, base - pitch * 0.34, left, base + pitch * 0.26);
    const fit = rowOfTiles(ctx, [t], cw - 40, style).style;
    tile(ctx, p, t, left + 24, base, fit);
  });
}

function tall(ctx: Ctx, input: CardDrawInput, p: Look, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const H = box.height;
  const PAD = 72;
  const inner = W - PAD * 2;
  header(ctx, p, m, PAD, 66, W - PAD);

  const bottom = hero(ctx, p, m, PAD, 336, inner, 236);
  const upperEnd = split(ctx, p, m, PAD, bottom + 40, inner, 1.25);

  // the stats and the facts sit at the bottom; the top agent and the days share what is left in the
  // middle
  const pitch = 122;
  const rows = Math.max(1, Math.ceil(m.tiles.length / 3));
  const factsH = m.facts.length > 0 ? 50 : 0;
  const tilesH = rows * pitch + 22;
  const plateTop = H - 66 - tilesH - factsH;

  const topH = m.topAgent ? 170 : 0;
  const barsH = m.activity ? 146 : 0;
  const gap = m.topAgent && m.activity ? 26 : 0;
  const free = plateTop - upperEnd - topH - barsH - gap;
  let y = upperEnd + Math.max(20, free / 2);
  if (m.topAgent) {
    topAgent(ctx, p, m, input.face, PAD, y + topH / 2, inner, 70);
    y += topH + gap;
  }
  if (m.activity) bars(ctx, p, m, PAD, y, inner, 108);

  tileGrid(ctx, p, m, PAD, plateTop, inner, 3, pitch, { value: 52, label: 21, note: 22 });
  facts(ctx, p, m, PAD, plateTop + tilesH + 40, inner, 20);
}

function story(ctx: Ctx, input: CardDrawInput, p: Look, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const PAD = 76;
  const inner = W - PAD * 2;
  const top = box.safeTop;
  const bottom = box.height - box.safeBottom;
  header(ctx, p, m, PAD, top + 12, W - PAD);

  const heroBottom = hero(ctx, p, m, PAD, top + 310, inner, 274);
  const upperEnd = split(ctx, p, m, PAD, heroBottom + 44, inner, 1.3);

  const pitch = 122;
  const rows = Math.max(1, Math.ceil(m.tiles.length / 2));
  const factsH = m.facts.length > 0 ? 56 : 0;
  const tilesH = rows * pitch + 22;
  const plateTop = bottom - tilesH - factsH - 4;

  const faceR = m.activity ? 82 : 104;
  const topH = m.topAgent ? faceR * 2 + 34 : 0;
  const barsH = m.activity ? 166 : 0;
  const gap = m.topAgent && m.activity ? 30 : 0;
  const free = plateTop - upperEnd - topH - barsH - gap;
  let y = upperEnd + Math.max(20, free / 2);
  if (m.topAgent) {
    topAgent(ctx, p, m, input.face, PAD, y + topH / 2, inner, faceR);
    y += topH + gap;
  }
  if (m.activity) bars(ctx, p, m, PAD, y, inner, 126);

  tileGrid(ctx, p, m, PAD, plateTop, inner, 2, pitch, { value: 58, label: 23, note: 24 });
  facts(ctx, p, m, PAD, plateTop + tilesH + 42, inner, 21);
}

function square(ctx: Ctx, input: CardDrawInput, p: Look, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const H = box.height;
  const PAD = 66;
  const inner = W - PAD * 2;
  header(ctx, p, m, PAD, 58, W - PAD);

  const bottom = hero(ctx, p, m, PAD, 300, inner, 196);
  const upperEnd = split(ctx, p, m, PAD, bottom + 32, inner, 1.1);

  const pitch = 112;
  const rows = Math.max(1, Math.ceil(m.tiles.length / 3));
  const factsH = m.facts.length > 0 ? 44 : 0;
  const tilesH = rows * pitch + 22;
  const plateTop = H - 58 - tilesH - factsH;

  // the middle: the top agent and the days side by side, centred in what is left
  const cy = upperEnd + (plateTop - upperEnd) / 2;
  const hasBars = m.activity !== null;
  const half = (inner - 56) / 2;
  if (m.topAgent) topAgent(ctx, p, m, input.face, PAD, cy, hasBars ? half : inner, 64);
  if (hasBars) bars(ctx, p, m, PAD + half + 56, cy - 66, half, 98);

  tileGrid(ctx, p, m, PAD, plateTop, inner, 3, pitch, { value: 48, label: 20, note: 21 });
  facts(ctx, p, m, PAD, plateTop + tilesH + 36, inner, 19);
}

// The sheet ready to draw on, in design units: `draw` gets the look and the box, and the edge goes
// on last
function onCard(ctx: Ctx, input: CardDrawInput, draw: (p: Look, box: LayoutBox) => void): void {
  const format = SHARE_FORMATS[input.format];
  const box = layoutBox(input.format);
  const p: Look = { ...PALETTES[input.theme], light: input.light ?? REST_LIGHT };
  const rank = input.model.rank;
  ctx.save();
  const shrink = input.previewWidth ? input.previewWidth / format.width : 1;
  ctx.clearRect(0, 0, format.width * shrink, format.height * shrink);
  ctx.scale(box.scale * shrink, box.scale * shrink);
  background(ctx, p, box.width, box.height);
  draw(p, box);
  chamfer(ctx, p, box.width, box.height, p.light, rank?.frame ? rank.color : null);
  ctx.restore();
}

// Draw the whole card. The canvas must already be CARD_SIZES[format] pixels; the fonts must be
// loaded.
export function drawCard(ctx: Ctx, input: CardDrawInput): void {
  const { layout } = SHARE_FORMATS[input.format];
  onCard(ctx, input, (p, box) => {
    if (input.mug) mugBehind(ctx, p, input.mug, layout, box.width, box.height);
    switch (layout) {
      case 'wide':
        wide(ctx, input, p, box);
        break;
      case 'tall':
        tall(ctx, input, p, box);
        break;
      case 'story':
        story(ctx, input, p, box);
        break;
      case 'square':
        square(ctx, input, p, box);
        break;
    }
  });
}

export function drawCardBack(ctx: Ctx, input: CardDrawInput): void {
  const { model: m } = input;
  const isWide = SHARE_FORMATS[input.format].layout === 'wide';
  onCard(ctx, input, (p, box) => {
    const W = box.width;
    const H = box.height;
    const mw = isWide ? H * 0.68 : W * (H > W ? 0.56 : 0.38);
    const mh = mw * MUG_ASPECT;
    const mugX = isWide ? W * 0.27 : W / 2;
    const mugY = isWide ? (H - mh) / 2 : H * 0.08;
    if (input.mug) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(input.mug, mugX - mw / 2, mugY, mw, mh);
    }

    const x = isWide ? W * 0.53 : 90;
    const width = isWide ? W - 72 - x : W - 180;
    const lines = [
      { label: 'Period', value: m.rangeLabel },
      ...(m.rank ? [{ label: 'Rank', value: m.rank.name }] : []),
      ...m.facts,
    ].slice(0, 6);
    const pitch = isWide ? 58 : H > W ? 64 : 60;
    const size = isWide ? 23 : 27;
    let y = isWide ? (H - lines.length * pitch) / 2 + 6 : mugY + mh + 80;
    text(ctx, 'Crew Wrapped', x, y, font(700, isWide ? 46 : 54), {
      color: p.ink,
      maxWidth: width,
      tracking: -0.8,
      relief: raised(p, p.light, 2),
    });
    y += pitch + 10;
    const cut = engraved(p, p.light, 1.2);
    for (const line of lines) {
      const label = text(ctx, line.label, x, y, font(500, size), { color: p.ink2, relief: cut });
      text(ctx, line.value, x + width, y, font(650, size), {
        align: 'right',
        color: p.ink,
        maxWidth: width - label - 24,
        relief: cut,
      });
      groove(ctx, p, p.light, x, y + pitch * 0.34, x + width, y + pitch * 0.34);
      y += pitch;
    }
  });
}
