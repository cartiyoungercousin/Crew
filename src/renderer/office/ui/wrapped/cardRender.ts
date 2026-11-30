// draws the Crew Wrapped card into a 2D canvas at one of the share sizes (shared/wrapped/formats.ts

import type { CardModel, CardTile } from '@shared/wrapped/card';
import {
  SHARE_FORMATS,
  SHARE_FORMAT_IDS,
  layoutBox,
  type LayoutBox,
} from '@shared/wrapped/formats';
import { drawCrewMark } from '../../../shared/brandMark';
import { CARD_FONT, PALETTES, type CardPalette } from './cardPalette';
import type { CardFormat, CardTheme } from './wrappedState';

export const CARD_SIZES = Object.fromEntries(
  SHARE_FORMAT_IDS.map((id) => [
    id,
    { width: SHARE_FORMATS[id].width, height: SHARE_FORMATS[id].height },
  ]),
) as Readonly<Record<CardFormat, { width: number; height: number }>>;

/** The font weights the card uses (the app's own set: 400 500 600 650 700) */
const font = (weight: number, size: number): string => `${weight} ${size}px ${CARD_FONT}`;

export interface CardFace {
  image: CanvasImageSource | null;
  color: string | null;
  // The letter shown when there is no portrait.
  initial: string;
}

export interface CardDrawInput {
  model: CardModel;
  theme: CardTheme;
  format: CardFormat;
  face: CardFace;
  // A small copy for a preview
  previewWidth?: number;
}

type Ctx = CanvasRenderingContext2D;

interface TextOptions {
  align?: CanvasTextAlign;
  color: string;
  maxWidth?: number;
  /** In px, can be negative */
  tracking?: number;
}

function text(ctx: Ctx, value: string, x: number, y: number, f: string, o: TextOptions): number {
  ctx.font = f;
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = `${o.tracking ?? 0}px`;
  let shown = value;
  if (o.maxWidth !== undefined) shown = ellipsize(ctx, value, o.maxWidth);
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

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function hairline(ctx: Ctx, p: CardPalette, x1: number, y1: number, x2: number, y2: number): void {
  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1 + 0.5, y1 + 0.5);
  ctx.lineTo(x2 + 0.5, y2 + 0.5);
  ctx.stroke();
}

function background(ctx: Ctx, p: CardPalette, w: number, h: number, frame: string | null): void {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, p.bgFrom);
  g.addColorStop(1, p.bgTo);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // a soft warm light behind the hero (the desk lamp of the app icon)
  const glow = ctx.createRadialGradient(
    w * 0.2,
    h * 0.28,
    0,
    w * 0.2,
    h * 0.28,
    Math.max(w, h) * 0.62,
  );
  glow.addColorStop(0, p.glow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = frame ?? p.edge;
  ctx.lineWidth = frame ? 8 : 2;
  ctx.strokeRect(frame ? 4 : 1, frame ? 4 : 1, frame ? w - 8 : w - 2, frame ? h - 8 : h - 2);
}

// The Crew mark: the app icon in small, the lit window on its dusk tile (shared/brandMark.ts).
function logo(ctx: Ctx, x: number, y: number, s: number): void {
  drawCrewMark(ctx, x, y, s);
}

function rankPill(
  ctx: Ctx,
  p: CardPalette,
  name: string,
  color: string,
  x: number,
  y: number,
): void {
  ctx.font = font(650, 20);
  ctx.letterSpacing = '0px';
  const w = ctx.measureText(name).width + 50;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  roundRect(ctx, x, y + 3, w, 36, 18);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + 20, y + 21, 6, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, name, x + 34, y + 28, font(650, 20), { color: p.ink });
}

function header(ctx: Ctx, p: CardPalette, m: CardModel, x: number, y: number, right: number): void {
  const size = 40;
  logo(ctx, x, y, size);
  const crewW = text(ctx, 'Crew', x + size + 14, y + 29, font(700, 28), {
    color: p.ink,
    tracking: -0.3,
  });
  if (m.rank) rankPill(ctx, p, m.rank.name, m.rank.color, x + size + 14 + crewW + 18, y);

  // the period as a pill, the span (and the project) as plain text, right-aligned
  const span = m.scope ? `${m.scope} · ${m.rangeLabel}` : m.rangeLabel;
  ctx.font = font(500, 21);
  ctx.letterSpacing = '0px';
  const spanWidth = Math.min(ctx.measureText(span).width, right - x - 360);
  const shown = text(ctx, span, right, y + 28, font(500, 21), {
    align: 'right',
    color: p.ink2,
    maxWidth: spanWidth,
  });
  ctx.font = font(650, 21);
  ctx.letterSpacing = '0px';
  const pillText = m.periodLabel;
  const pillW = ctx.measureText(pillText).width + 32;
  const pillX = right - shown - 18 - pillW;
  ctx.fillStyle = p.pill;
  roundRect(ctx, pillX, y + 3, pillW, 36, 18);
  ctx.fill();
  text(ctx, pillText, pillX + pillW / 2, y + 28, font(650, 21), { align: 'center', color: p.ink });
}

function hero(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  x: number,
  baseline: number,
  width: number,
  size: number,
): number {
  const fitted = fitSize(ctx, m.hero.value, 700, size, 80, width, -size * 0.03);
  // the unit (k, M, B) is the one place the accent colour touches the number
  const unit = /^(.*?)([kMB])$/.exec(m.hero.value);
  const digits = unit ? unit[1]! : m.hero.value;
  const drawn = text(ctx, digits, x, baseline, font(700, fitted), {
    color: p.ink,
    tracking: -fitted * 0.03,
  });
  if (unit) {
    text(ctx, unit[2]!, x + drawn, baseline, font(700, fitted), {
      color: p.accent,
      tracking: -fitted * 0.03,
    });
  }
  const labelSize = Math.round(size * 0.155);
  const labelY = baseline + Math.round(size * 0.2);
  text(ctx, m.hero.label, x + 4, labelY, font(600, labelSize), { color: p.ink2 });
  let bottom = labelY;
  if (m.hero.note) {
    bottom = labelY + Math.round(labelSize * 1.05);
    text(ctx, m.hero.note, x + 4, bottom, font(500, Math.round(labelSize * 0.62)), {
      color: p.ink2,
      maxWidth: width,
    });
  }
  return bottom;
}

function split(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  scale: number,
): number {
  if (!m.split) return y;
  const h = Math.round(12 * scale);
  const color = { input: p.accent, output: p.output, cached: p.cached } as const;
  // the bar: shares side by side with a hair of space, the ends rounded
  ctx.save();
  roundRect(ctx, x + 4, y, width - 4, h, h / 2);
  ctx.clip();
  ctx.fillStyle = p.track;
  ctx.fillRect(x + 4, y, width - 4, h);
  let at = x + 4;
  const gap = 3;
  m.split.forEach((part, i) => {
    const w = Math.max(4, (width - 4) * part.share - (i < m.split!.length - 1 ? gap : 0));
    ctx.fillStyle = color[part.id];
    ctx.fillRect(at, y, w, h);
    at += w + gap;
  });
  ctx.restore();
  // the legend
  const f = font(500, Math.round(19 * scale));
  let lx = x + 4;
  const ly = y + h + Math.round(34 * scale);
  for (const part of m.split) {
    ctx.fillStyle = color[part.id];
    ctx.beginPath();
    ctx.arc(lx + 6, ly - 6 * scale, 5.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    const label = text(ctx, `${part.label} `, lx + 20 * scale, ly, f, { color: p.ink2 });
    const value = text(
      ctx,
      part.value,
      lx + 20 * scale + label,
      ly,
      font(650, Math.round(19 * scale)),
      {
        color: p.ink,
      },
    );
    lx += 20 * scale + label + value + 26 * scale;
  }
  return ly;
}

function face(ctx: Ctx, p: CardPalette, input: CardFace, cx: number, cy: number, r: number): void {
  const ring = input.color ?? p.cached;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (input.image) {
    ctx.fillStyle = p.track;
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
  ctx.restore();
  ctx.strokeStyle = ring;
  ctx.lineWidth = Math.max(4, r * 0.06);
  ctx.beginPath();
  ctx.arc(cx, cy, r + ctx.lineWidth / 2 + 3, 0, Math.PI * 2);
  ctx.stroke();
}

function topAgent(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  f: CardFace,
  x: number,
  cy: number,
  width: number,
  r: number,
): void {
  if (!m.topAgent) return;
  face(ctx, p, f, x + r + 5, cy, r);
  const tx = x + r * 2 + 34;
  const room = width - (tx - x);
  text(ctx, 'Top agent', tx, cy - r * 0.38, font(600, 19), { color: p.ink2 });
  const nameSize = fitSize(ctx, m.topAgent.name, 700, 36, 22, room);
  text(ctx, m.topAgent.name, tx, cy + r * 0.18, font(700, nameSize), {
    color: p.ink,
    maxWidth: room,
  });
  const captionSize = fitSize(ctx, m.topAgent.caption, 500, 20, 15, room);
  text(ctx, m.topAgent.caption, tx, cy + r * 0.62, font(500, captionSize), {
    color: p.ink2,
    maxWidth: room,
  });
}

function bars(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const a = m.activity;
  if (!a) return;
  const n = a.bars.length;
  const gap = n > 40 ? 2 : n > 20 ? 3 : 8;
  const bw = Math.max(2, (width - gap * (n - 1)) / n);
  const peak = Math.max(1, a.max);
  const baseline = y + height;
  a.bars.forEach((bar, i) => {
    const bx = x + i * (bw + gap);
    if (bar.turns <= 0 || bar.future) {
      ctx.fillStyle = bar.future ? p.track : p.cached;
      ctx.globalAlpha = bar.future ? 0.6 : 0.55;
      roundRect(ctx, bx, baseline - 3, bw, 3, 1.5);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    const bh = Math.max(6, (bar.turns / peak) * height);
    ctx.fillStyle = bar.turns === a.max ? p.accent : p.accentSoft;
    roundRect(ctx, bx, baseline - bh, bw, bh, Math.min(5, bw / 2));
    ctx.fill();
  });
  const cap = baseline + 28;
  text(ctx, a.firstLabel, x, cap, font(500, 16), { color: p.ink2 });
  text(ctx, a.caption, x + width / 2, cap, font(500, 16), { align: 'center', color: p.ink2 });
  text(ctx, a.lastLabel, x + width, cap, font(500, 16), { align: 'right', color: p.ink2 });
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

function tile(
  ctx: Ctx,
  p: CardPalette,
  t: CardTile,
  x: number,
  baseline: number,
  s: TileStyle,
): void {
  const vw = text(ctx, t.value, x, baseline, font(700, s.value), {
    color: p.ink,
    tracking: -s.value * 0.02,
  });
  if (t.note) text(ctx, t.note, x + vw + 10, baseline, font(500, s.note), { color: p.ink2 });
  text(ctx, t.label, x, baseline + s.label + 10, font(500, s.label), { color: p.ink2 });
}

function facts(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  x: number,
  y: number,
  width: number,
  size: number,
): void {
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
      text(ctx, '·', at + 16, y, font(600, size), { color: p.ink2 });
      at += lead;
    }
    text(ctx, `${fact.label} `, at, y, font(500, size), { color: p.ink2 });
    text(ctx, fact.value, at + label, y, font(650, size), { color: p.ink });
    at += label + value;
  });
}

/** wide cards (an X post, a LinkedIn post) */
function wide(ctx: Ctx, input: CardDrawInput, p: CardPalette, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const PAD = 56;
  const inner = W - PAD * 2;
  // a taller sheet than the 630 the type was drawn for gives its extra height to the middle and the
  // bottom
  const extra = Math.max(0, box.height - 630);
  header(ctx, p, m, PAD, 36 + extra * 0.1, W - PAD);

  const lift = extra * 0.4;
  const leftW = 640;
  const bottom = hero(ctx, p, m, PAD, 270 + lift, leftW, 190);
  split(ctx, p, m, PAD, Math.max(bottom + 24, 360 + lift), leftW, 1);

  // the right column: the top agent, then the days (centred in the column when there are no bars)
  const colX = 784;
  const colW = W - PAD - colX;
  const hasBars = m.activity !== null;
  topAgent(ctx, p, m, input.face, colX, (hasBars ? 170 : 236) + lift, colW, 62);
  if (hasBars) bars(ctx, p, m, colX, 268 + lift, colW, 92);

  // the tiles, then the smaller facts
  const top = 442 + extra * 0.8;
  hairline(ctx, p, PAD, top, W - PAD, top);
  const row = rowOfTiles(ctx, m.tiles, inner, { value: 40, label: 18, note: 20 });
  m.tiles.forEach((t, i) => {
    const x = PAD + (row.xs[i] ?? 0);
    if (i > 0) {
      const edge = x - row.gap / 2;
      hairline(ctx, p, edge, top + 26, edge, top + 100);
    }
    tile(ctx, p, t, x, top + 66, row.style);
  });
  facts(ctx, p, m, PAD, 586 + extra, inner, 18);
}

function tileGrid(
  ctx: Ctx,
  p: CardPalette,
  m: CardModel,
  x: number,
  top: number,
  width: number,
  cols: number,
  pitch: number,
  style: TileStyle,
): void {
  const cw = width / cols;
  m.tiles.forEach((t, i) => {
    const r = Math.floor(i / cols);
    const col = i % cols;
    const tx = x + col * cw + (col > 0 ? 30 : 0);
    const base = top + 78 + r * pitch;
    if (col > 0) hairline(ctx, p, x + col * cw, base - 52, x + col * cw, base + 40);
    const fit = rowOfTiles(ctx, [t], cw - (col > 0 ? 44 : 30), style).style;
    tile(ctx, p, t, tx, base, fit);
  });
}

function tall(ctx: Ctx, input: CardDrawInput, p: CardPalette, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const H = box.height;
  const PAD = 72;
  const inner = W - PAD * 2;
  header(ctx, p, m, PAD, 60, W - PAD);

  const bottom = hero(ctx, p, m, PAD, 330, inner, 230);
  const legendY = split(ctx, p, m, PAD, bottom + 40, inner, 1.25);
  const upperEnd = legendY + 44;
  hairline(ctx, p, PAD, upperEnd, W - PAD, upperEnd);

  // the tiles and the facts sit at the bottom; the top agent and the days share what is left in the
  // middle
  const rows = Math.max(1, Math.ceil(m.tiles.length / 3));
  const factsH = m.facts.length > 0 ? 64 : 0;
  const tilesH = rows * 118 + 12;
  const bottomTop = H - 72 - tilesH - factsH;
  hairline(ctx, p, PAD, bottomTop, W - PAD, bottomTop);

  const midTop = upperEnd;
  const topH = m.topAgent ? 150 : 0;
  const barsH = m.activity ? 150 : 0;
  const gap = m.topAgent && m.activity ? 24 : 0;
  const free = bottomTop - midTop - topH - barsH - gap;
  let y = midTop + Math.max(24, free / 2);
  if (m.topAgent) {
    topAgent(ctx, p, m, input.face, PAD, y + 70, inner, 66);
    y += topH + gap;
  }
  if (m.activity) bars(ctx, p, m, PAD, y + 4, inner, 104);

  tileGrid(ctx, p, m, PAD, bottomTop, inner, 3, 118, { value: 52, label: 20, note: 22 });
  facts(ctx, p, m, PAD, bottomTop + tilesH + 38, inner, 20);
}

function story(ctx: Ctx, input: CardDrawInput, p: CardPalette, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const PAD = 72;
  const inner = W - PAD * 2;
  const top = box.safeTop;
  const bottom = box.height - box.safeBottom;
  header(ctx, p, m, PAD, top + 8, W - PAD);

  const heroBottom = hero(ctx, p, m, PAD, top + 300, inner, 270);
  const legendY = split(ctx, p, m, PAD, heroBottom + 44, inner, 1.3);
  const upperEnd = legendY + 48;
  hairline(ctx, p, PAD, upperEnd, W - PAD, upperEnd);

  const rows = Math.max(1, Math.ceil(m.tiles.length / 2));
  const factsH = m.facts.length > 0 ? 64 : 0;
  const tilesH = rows * 128 + 12;
  const bottomTop = bottom - tilesH - factsH;
  hairline(ctx, p, PAD, bottomTop, W - PAD, bottomTop);

  const faceR = m.activity ? 78 : 100;
  const topH = m.topAgent ? faceR * 2 + 22 : 0;
  const barsH = m.activity ? 170 : 0;
  const gap = m.topAgent && m.activity ? 28 : 0;
  const free = bottomTop - upperEnd - topH - barsH - gap;
  let y = upperEnd + Math.max(24, free / 2);
  if (m.topAgent) {
    topAgent(ctx, p, m, input.face, PAD, y + faceR + 2, inner, faceR);
    y += topH + gap;
  }
  if (m.activity) bars(ctx, p, m, PAD, y + 4, inner, 124);

  tileGrid(ctx, p, m, PAD, bottomTop, inner, 2, 128, { value: 58, label: 22, note: 24 });
  facts(ctx, p, m, PAD, bottomTop + tilesH + 36, inner, 21);
}

function square(ctx: Ctx, input: CardDrawInput, p: CardPalette, box: LayoutBox): void {
  const { model: m } = input;
  const W = box.width;
  const H = box.height;
  const PAD = 64;
  const inner = W - PAD * 2;
  header(ctx, p, m, PAD, 54, W - PAD);

  const bottom = hero(ctx, p, m, PAD, 296, inner, 196);
  const legendY = split(ctx, p, m, PAD, bottom + 32, inner, 1.1);
  const upperEnd = legendY + 38;
  hairline(ctx, p, PAD, upperEnd, W - PAD, upperEnd);

  const rows = Math.max(1, Math.ceil(m.tiles.length / 3));
  const factsH = m.facts.length > 0 ? 58 : 0;
  const tilesH = rows * 112 + 22;
  const bottomTop = H - 58 - tilesH - factsH;
  hairline(ctx, p, PAD, bottomTop, W - PAD, bottomTop);

  // the middle: the top agent and the days side by side, centred in what is left
  const midH = bottomTop - upperEnd;
  const cy = upperEnd + midH / 2;
  const hasBars = m.activity !== null;
  const half = (inner - 56) / 2;
  if (m.topAgent) {
    const w = hasBars ? half : inner;
    topAgent(ctx, p, m, input.face, PAD, cy, w, 64);
  }
  if (hasBars) bars(ctx, p, m, PAD + half + 56, cy - 62, half, 100);

  tileGrid(ctx, p, m, PAD, bottomTop, inner, 3, 112, { value: 48, label: 19, note: 21 });
  facts(ctx, p, m, PAD, bottomTop + tilesH + 30, inner, 19);
}

export function drawCard(ctx: Ctx, input: CardDrawInput): void {
  const format = SHARE_FORMATS[input.format];
  const box = layoutBox(input.format);
  const p = PALETTES[input.theme];
  ctx.save();
  const shrink = input.previewWidth ? input.previewWidth / format.width : 1;
  ctx.clearRect(0, 0, format.width * shrink, format.height * shrink);
  ctx.scale(box.scale * shrink, box.scale * shrink);
  background(
    ctx,
    p,
    box.width,
    box.height,
    input.model.rank?.frame ? input.model.rank.color : null,
  );
  switch (format.layout) {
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
  ctx.restore();
}
