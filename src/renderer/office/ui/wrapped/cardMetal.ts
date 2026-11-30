import type { CardPalette } from './cardPalette';

type Ctx = CanvasRenderingContext2D;

// Where the lamp is, seen from the card: x and y from -1 to 1 (left and up are negative).
export interface CardLight {
  x: number;
  y: number;
}

export const REST_LIGHT: CardLight = { x: -0.5, y: -0.7 };

// The corner radius in design units (the window rounds its copy to match).
export const CARD_RADIUS = 26;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const GRAIN = 512;
let grain: HTMLCanvasElement | null = null;

function brushedGrain(): HTMLCanvasElement | null {
  if (grain) return grain;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = GRAIN;
  tile.height = GRAIN;
  const g = tile.getContext('2d');
  if (!g) return null;
  let seed = 20261;
  const next = (): number => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 4200; i++) {
    const y = Math.floor(next() * GRAIN);
    const x = next() * GRAIN;
    const w = 110 + next() * 330;
    g.fillStyle = next() > 0.5 ? '#fff4e2' : '#2a1608'; // warm, so the metal stays champagne and bronze
    g.globalAlpha = 0.02 + next() * 0.055;
    g.fillRect(x, y, w, 1);
    if (x + w > GRAIN) g.fillRect(x - GRAIN, y, w, 1);
  }
  grain = tile;
  return tile;
}

function reflection(
  ctx: Ctx,
  w: number,
  h: number,
  at: number,
  width: number,
  rgb: string,
  alpha: number,
): void {
  const cx = w * at;
  const half = Math.max(w, h) * width;
  const lean = half * 0.45;
  const g = ctx.createLinearGradient(cx - half, h / 2 - lean, cx + half, h / 2 + lean);
  g.addColorStop(0, `rgba(${rgb}, 0)`);
  g.addColorStop(0.4, `rgba(${rgb}, ${alpha * 0.5})`);
  g.addColorStop(0.5, `rgba(${rgb}, ${alpha})`);
  g.addColorStop(0.6, `rgba(${rgb}, ${alpha * 0.5})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function metalSheet(ctx: Ctx, p: CardPalette, w: number, h: number, light: CardLight): void {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, p.bgFrom);
  g.addColorStop(1, p.bgTo);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const tile = brushedGrain();
  const pattern = tile ? ctx.createPattern(tile, 'repeat') : null;
  if (pattern) {
    ctx.globalAlpha = p.grain;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  // the dark of the room, the lamp's own reflection, and a thin second one beside it
  const at = 0.5 + light.x * 0.62 + light.y * 0.1;
  reflection(ctx, w, h, at + 0.34, 0.3, p.sheenDark, p.sheen * 0.6);
  reflection(ctx, w, h, at, 0.34, p.sheenLight, p.sheen);
  reflection(ctx, w, h, at + 0.62, 0.13, p.sheenLight, p.sheen * 0.7);
}

// The chamfer round the card
export function chamfer(
  ctx: Ctx,
  p: CardPalette,
  w: number,
  h: number,
  light: CardLight,
  inlay: string | null,
): void {
  const width = 7;
  const g = ctx.createLinearGradient(
    w * (0.5 + light.x * 0.5),
    h * (0.5 + light.y * 0.5),
    w * (0.5 - light.x * 0.5),
    h * (0.5 - light.y * 0.5),
  );
  g.addColorStop(0, `rgba(${p.sheenLight}, ${p.rimBright})`);
  g.addColorStop(0.45, `rgba(${p.sheenLight}, ${p.rimBright * 0.25})`);
  g.addColorStop(0.55, `rgba(${p.sheenDark}, ${p.rimDark * 0.3})`);
  g.addColorStop(1, `rgba(${p.sheenDark}, ${p.rimDark})`);
  ctx.strokeStyle = g;
  ctx.lineWidth = width;
  roundRect(ctx, width / 2, width / 2, w - width, h - width, CARD_RADIUS - width / 2);
  ctx.stroke();

  // the line inside the chamfer
  const inset = 20;
  const cut = (dx: number, dy: number, color: string, thick: number): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = thick;
    roundRect(ctx, inset + dx, inset + dy, w - inset * 2, h - inset * 2, CARD_RADIUS - inset / 2);
    ctx.stroke();
  };
  cut(-light.x * 2, -light.y * 2, p.lip, 2);
  cut(0, 0, inlay ?? p.cut, inlay ? 4 : 2);
}

/** A copy of a shape drawn under it, moved by (dx, dy) */
export interface Relief {
  dx: number;
  dy: number;
  color: string;
}

export function raised(p: CardPalette, light: CardLight, d: number): Relief[] {
  return [
    { dx: -light.x * d * 2.2, dy: -light.y * d * 2.2, color: p.castSoft },
    { dx: -light.x * d * 1.5, dy: -light.y * d * 1.5, color: p.cast },
    { dx: -light.x * d * 0.8, dy: -light.y * d * 0.8, color: p.cast },
    { dx: light.x * d * 0.6, dy: light.y * d * 0.6, color: p.lit },
  ];
}

export function engraved(p: CardPalette, light: CardLight, d: number): Relief[] {
  return [
    { dx: -light.x * d, dy: -light.y * d, color: p.lip },
    { dx: light.x * d * 0.6, dy: light.y * d * 0.6, color: p.cut },
  ];
}

// A straight groove, across or down.
export function groove(
  ctx: Ctx,
  p: CardPalette,
  light: CardLight,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  const stroke = (dx: number, dy: number, color: string): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1 + dx, y1 + dy);
    ctx.lineTo(x2 + dx, y2 + dy);
    ctx.stroke();
  };
  stroke(-light.x * 2, -light.y * 2, p.lip);
  stroke(0, 0, p.cut);
}

export function pocket(
  ctx: Ctx,
  p: CardPalette,
  light: CardLight,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  depth: number,
): void {
  // the far lip, just outside the pocket
  ctx.fillStyle = p.lip;
  roundRect(ctx, x - light.x * depth * 0.5, y - light.y * depth * 0.5, w, h, r);
  ctx.fill();
  ctx.fillStyle = p.pocketWall;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  // the floor sits lower, so it shows moved away from the lamp, inside the walls
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.fillStyle = p.pocketFloor;
  roundRect(ctx, x - light.x * depth, y - light.y * depth, w, h, r);
  ctx.fill();
  ctx.restore();
}

export function enamel(
  ctx: Ctx,
  light: CardLight,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
): void {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, `rgba(255, 255, 255, ${clamp(0.24 - light.y * 0.2, 0.08, 0.44)})`);
  g.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}

export const rimWidth = (r: number): number => Math.max(11, r * 0.17);

export function coinRim(
  ctx: Ctx,
  p: CardPalette,
  light: CardLight,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  const outer = r + rimWidth(r);
  const disc = (dx: number, dy: number, radius: number, fill: string | CanvasGradient): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  const across = (from: string, to: string): CanvasGradient => {
    const g = ctx.createLinearGradient(
      cx + light.x * outer,
      cy + light.y * outer,
      cx - light.x * outer,
      cy - light.y * outer,
    );
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  };
  disc(-light.x * 7, -light.y * 7, outer + 1, p.castSoft);
  disc(-light.x * 4, -light.y * 4, outer, p.cast);
  disc(0, 0, outer, across(p.coinBright, p.coinDark));
  // the ridges
  ctx.strokeStyle = p.cut;
  ctx.lineWidth = 1.5;
  const teeth = 72;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    ctx.moveTo(cx + Math.cos(a) * (outer - 5), cy + Math.sin(a) * (outer - 5));
    ctx.lineTo(cx + Math.cos(a) * (outer - 1), cy + Math.sin(a) * (outer - 1));
  }
  ctx.stroke();
  // the agent's own colour as an enamel line, then the wall of the well (lit the other way round:
  // it goes down)
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, r * 0.05);
  ctx.beginPath();
  ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  ctx.stroke();
  disc(0, 0, r + 2, across(p.coinDark, p.coinBright));
}
