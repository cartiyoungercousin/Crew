import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  SRGBColorSpace,
  type Texture,
} from 'three';
import colorsFile from './vignettes/sprite-colors.json';
import type { Shape, SpriteDef, SpriteFile } from './vignettes/types';

const spriteFiles = import.meta.glob('./vignettes/sprites-*.json', {
  eager: true,
  import: 'default',
}) as Record<string, SpriteFile>;

/** Every sprite drawing, by name (the sprite files merged) */
export const SPRITES: Readonly<Record<string, SpriteDef>> = Object.assign(
  {},
  ...Object.values(spriteFiles).map((f) => f.sprites),
);
export const SPRITE_COLORS: Readonly<Record<string, string>> = colorsFile.colors;
const OUTLINE = colorsFile.outline;

export interface TileSpec {
  /** "car:red" (a variant) or "giraffe-a". The first variant is also available under the plain name. */
  name: string;
  sprite: string;
  variant: string | null;
  def: SpriteDef;
}

/** Every drawable tile of a set of sprites (variants expanded; the plain name = the first variant) */
export function expandTiles(sprites: Readonly<Record<string, SpriteDef>>): TileSpec[] {
  const out: TileSpec[] = [];
  for (const [sprite, def] of Object.entries(sprites)) {
    const variants = def.variants ? Object.keys(def.variants) : [];
    if (variants.length === 0) {
      out.push({ name: sprite, sprite, variant: null, def });
      continue;
    }
    out.push({ name: sprite, sprite, variant: variants[0]!, def });
    for (const v of variants) out.push({ name: `${sprite}:${v}`, sprite, variant: v, def });
  }
  return out;
}

export function variantsOf(sprite: string): string[] {
  const def = SPRITES[sprite];
  return def?.variants ? Object.keys(def.variants) : [];
}

export interface PackItem {
  w: number;
  h: number;
}
export interface Placed {
  x: number;
  y: number;
}

export function packShelves(
  items: readonly PackItem[],
  size: number,
  pad: number,
): Placed[] | null {
  const order = items.map((_, i) => i).sort((a, b) => items[b]!.h - items[a]!.h);
  const out: Placed[] = new Array<Placed>(items.length);
  let x = pad;
  let y = pad;
  let rowH = 0;
  for (const i of order) {
    const it = items[i]!;
    if (it.w + pad * 2 > size) return null;
    if (x + it.w + pad > size) {
      x = pad;
      y += rowH + pad;
      rowH = 0;
    }
    if (y + it.h + pad > size) return null;
    out[i] = { x, y };
    x += it.w + pad;
    rowH = Math.max(rowH, it.h);
  }
  return out;
}

/** The largest atlas scale (px per design px) at which everything fits, trying 2, 1.75, 1.5.. */
export function chooseScale(
  tiles: readonly TileSpec[],
  size: number,
  pad: number,
  scales: readonly number[] = [2, 1.75, 1.5, 1.25, 1],
): { scale: number; placed: Placed[]; sizes: PackItem[] } | null {
  for (const s of scales) {
    const sizes = tiles.map((t) => {
      const k = Math.min(t.def.scale ?? s, s);
      return { w: Math.ceil(t.def.w * k), h: Math.ceil(t.def.h * k) };
    });
    const placed = packShelves(sizes, size, pad);
    if (placed) return { scale: s, placed, sizes };
  }
  return null;
}

export function resolveFill(
  fill: string,
  variant: Readonly<Record<string, string>> | undefined,
): string {
  let key = fill;
  if (key.startsWith('$')) key = variant?.[key] ?? SPRITE_COLORS.coral ?? '#F28B82';
  if (key.startsWith('#')) return key;
  return SPRITE_COLORS[key] ?? '#FF00FF';
}

type Ctx = CanvasRenderingContext2D;

export function fillOf(shape: Shape): string {
  switch (shape[0]) {
    case 'r':
      return shape[6];
    case 'c':
      return shape[4];
    case 'e':
      return shape[5];
    case 'p':
      return shape[2];
    case 'l':
      return shape[6];
    case 'a':
      return shape[7];
    case 'o':
      return shape[6];
  }
}

function drawShape(ctx: Ctx, shape: Shape, fill: string, k: number, outline: boolean): void {
  ctx.beginPath();
  switch (shape[0]) {
    case 'r': {
      const [, x, y, w, h, r] = shape;
      ctx.roundRect(x * k, y * k, w * k, h * k, Math.min(r, w / 2, h / 2) * k);
      break;
    }
    case 'c':
      ctx.arc(shape[1] * k, shape[2] * k, shape[3] * k, 0, Math.PI * 2);
      break;
    case 'e': {
      const [, x, y, rx, ry, , rot] = shape;
      ctx.ellipse(x * k, y * k, rx * k, ry * k, ((rot ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
      break;
    }
    case 'p': {
      const pts = shape[1];
      ctx.moveTo(pts[0]! * k, pts[1]! * k);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]! * k, pts[i + 1]! * k);
      ctx.closePath();
      break;
    }
    case 'l': {
      const [, x1, y1, x2, y2, w] = shape;
      ctx.moveTo(x1 * k, y1 * k);
      ctx.lineTo(x2 * k, y2 * k);
      ctx.lineCap = 'round';
      ctx.lineWidth = w * k;
      ctx.strokeStyle = fill;
      ctx.stroke();
      return;
    }
    case 'a': {
      const [, cx, cy, r, a0, a1, w] = shape;
      ctx.arc(cx * k, cy * k, r * k, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180);
      ctx.lineCap = 'butt';
      ctx.lineWidth = w * k;
      ctx.strokeStyle = fill;
      ctx.stroke();
      return;
    }
    case 'o': {
      const [, cx, cy, rx, ry, w] = shape;
      ctx.ellipse(cx * k, cy * k, rx * k, ry * k, 0, 0, Math.PI * 2);
      ctx.lineWidth = w * k;
      ctx.strokeStyle = fill;
      ctx.stroke();
      return;
    }
  }
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.lineWidth = Math.max(1, 1.1 * k);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = OUTLINE + '8C';
    ctx.stroke();
  }
}

/** Draw one tile at (ox, oy) in the canvas, at "k" px per design px */
export function drawTile(ctx: Ctx, spec: TileSpec, ox: number, oy: number, k: number): void {
  const variant = spec.variant ? spec.def.variants?.[spec.variant] : undefined;
  const outline = !spec.def.mask && !spec.def.flat;
  ctx.save();
  ctx.translate(ox, oy);
  for (const shape of spec.def.shapes) {
    drawShape(ctx, shape, resolveFill(fillOf(shape), variant), k, outline);
  }
  ctx.restore();
}

export interface Tile {
  name: string;
  u0: number;
  vTop: number;
  u1: number;
  vBottom: number;
  // Design size in px (before the screen scale).
  w: number;
  h: number;
  mask: boolean;
  // Where the sprite's y is: its feet (bottom) or its middle (particles, strings).
  anchor: 'bottom' | 'center';
}

export interface Atlas {
  texture: Texture;
  tiles: Map<string, Tile>;
  size: number;
  scale: number;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finishTexture(canvas: HTMLCanvasElement, srgb: boolean): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 1;
  return tex;
}

export function buildVignetteAtlas(size = 1024): Atlas {
  const specs = expandTiles(SPRITES);
  const choice = chooseScale(specs, size, 2);
  if (!choice) throw new Error('The vignette sprites do not fit one ' + size + ' px atlas.');
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const tiles = new Map<string, Tile>();
  specs.forEach((spec, i) => {
    const at = choice.placed[i]!;
    const px = choice.sizes[i]!;
    const k = px.w / spec.def.w;
    drawTile(ctx, spec, at.x, at.y, k);
    const mask = spec.def.mask === true;
    tiles.set(spec.name, {
      name: spec.name,
      u0: at.x / size,
      u1: (at.x + px.w) / size,
      vTop: 1 - at.y / size,
      vBottom: 1 - (at.y + px.h) / size,
      w: spec.def.w,
      h: spec.def.h,
      mask,
      anchor:
        mask || spec.def.anchor === 'center' || spec.sprite === 'line' || spec.sprite === 'lantern'
          ? 'center'
          : 'bottom',
    });
  });
  return { texture: finishTexture(canvas, true), tiles, size, scale: choice.scale };
}

export interface AmbientRect {
  // Atlas px (the atlas is drawn at scale 2: the design size is half of this).
  x: number;
  y: number;
  w: number;
  h: number;
}

export const AMBIENT_RECTS: Readonly<Record<string, AmbientRect>> = {
  star: { x: 4, y: 4, w: 64, h: 64 },
  mote: { x: 80, y: 4, w: 32, h: 32 },
  blob: { x: 120, y: 4, w: 160, h: 64 },
  window: { x: 302, y: 10, w: 12, h: 12 },
  'cloud-a': { x: 4, y: 84, w: 160, h: 88 },
  'cloud-b': { x: 172, y: 84, w: 160, h: 88 },
  'cloud-c': { x: 340, y: 84, w: 160, h: 88 },
  petal: { x: 4, y: 180, w: 36, h: 36 },
  leaf: { x: 48, y: 180, w: 40, h: 40 },
  seed: { x: 96, y: 180, w: 56, h: 56 },
  dot: { x: 160, y: 180, w: 16, h: 16 },
  'bird-0': { x: 184, y: 180, w: 72, h: 44 },
  'bird-1': { x: 264, y: 180, w: 72, h: 44 },
};

const CLOUD_SHAPES: Readonly<
  Record<string, { puffs: readonly (readonly [number, number, number])[]; base: readonly number[] }>
> = {
  'cloud-a': {
    puffs: [
      [44, 54, 20],
      [72, 42, 26],
      [104, 48, 22],
      [128, 58, 14],
    ],
    base: [14, 56, 146, 74, 9],
  },
  'cloud-b': {
    puffs: [
      [34, 58, 15],
      [58, 48, 21],
      [84, 34, 28],
      [112, 48, 20],
      [134, 60, 12],
    ],
    base: [16, 58, 146, 74, 8],
  },
  'cloud-c': {
    puffs: [
      [28, 60, 13],
      [52, 50, 19],
      [82, 52, 21],
      [108, 42, 19],
      [130, 56, 15],
    ],
    base: [12, 58, 146, 74, 8],
  },
};

function drawCloud(ctx: Ctx, ox: number, oy: number, name: string): void {
  const shape = CLOUD_SHAPES[name]!;
  const trace = () => {
    ctx.beginPath();
    for (const [cx, cy, r] of shape.puffs) {
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    const [x0, y0, x1, y1, r] = shape.base as [number, number, number, number, number];
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  };
  ctx.save();
  ctx.translate(ox, oy);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  trace();
  ctx.fill();
  ctx.save();
  trace();
  ctx.clip();
  ctx.translate(0, -10);
  ctx.fillStyle = '#fff';
  trace();
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawDayShapes(ctx: Ctx): void {
  const at = (name: string, draw: () => void) => {
    const r = AMBIENT_RECTS[name]!;
    ctx.save();
    ctx.translate(r.x, r.y);
    draw();
    ctx.restore();
  };
  // thin lighter marks inside a shape: cut out at 35 % so the veins read as a softer line of the
  // same colour.
  const cut = (lineWidth: number, draw: () => void) => {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    draw();
    ctx.stroke();
    ctx.restore();
  };
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  for (const name of ['cloud-a', 'cloud-b', 'cloud-c']) {
    const r = AMBIENT_RECTS[name]!;
    drawCloud(ctx, r.x, r.y, name);
  }
  at('petal', () => {
    ctx.beginPath();
    ctx.moveTo(18, 3);
    ctx.bezierCurveTo(31, 8, 33, 22, 18, 33);
    ctx.bezierCurveTo(3, 22, 5, 8, 18, 3);
    ctx.closePath();
    ctx.fill();
    cut(1.6, () => {
      ctx.moveTo(18, 9);
      ctx.lineTo(18, 27);
    });
  });
  at('leaf', () => {
    ctx.beginPath();
    ctx.moveTo(20, 3);
    ctx.bezierCurveTo(35, 10, 36, 28, 20, 35);
    ctx.bezierCurveTo(4, 28, 5, 10, 20, 3);
    ctx.closePath();
    ctx.fill();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(20, 35);
    ctx.lineTo(20, 38);
    ctx.stroke();
    cut(1.6, () => {
      ctx.moveTo(20, 9);
      ctx.lineTo(20, 35);
      ctx.moveTo(20, 18);
      ctx.lineTo(27, 13);
      ctx.moveTo(20, 18);
      ctx.lineTo(13, 13);
      ctx.moveTo(20, 25);
      ctx.lineTo(27, 20);
      ctx.moveTo(20, 25);
      ctx.lineTo(13, 20);
    });
  });
  at('seed', () => {
    // a dandelion seed: a stalk with a small seed at the bottom and a fan of hairs ending in dots
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, 24);
    ctx.lineTo(28, 44);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(28, 46, 2.6, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    for (let j = 0; j < 9; j++) {
      const a = ((-90 + (j - 4) * 18) * Math.PI) / 180;
      const ex = 28 + Math.cos(a) * 17;
      const ey = 24 + Math.sin(a) * 17;
      ctx.beginPath();
      ctx.moveTo(28, 24);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, ey, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(28, 24, 3, 0, Math.PI * 2);
    ctx.fill();
  });
  at('dot', () => {
    ctx.beginPath();
    ctx.arc(8, 8, 6.5, 0, Math.PI * 2);
    ctx.fill();
  });
  // a bird seen from far away, two wing frames: the wings lifted (a "v") and dipped (an arch)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 8;
  at('bird-0', () => {
    ctx.beginPath();
    ctx.moveTo(8, 10);
    ctx.quadraticCurveTo(22, 30, 36, 28);
    ctx.quadraticCurveTo(50, 30, 64, 10);
    ctx.stroke();
  });
  at('bird-1', () => {
    ctx.beginPath();
    ctx.moveTo(8, 28);
    ctx.quadraticCurveTo(22, 12, 36, 14);
    ctx.quadraticCurveTo(50, 12, 64, 28);
    ctx.stroke();
  });
}

export function buildAmbientAtlas(width = 512, height = 256): Atlas {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const tiles = new Map<string, Tile>();
  const put = (
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    design: { w: number; h: number },
  ) => {
    tiles.set(name, {
      name,
      u0: x / width,
      u1: (x + w) / width,
      vTop: 1 - y / height,
      vBottom: 1 - (y + h) / height,
      w: design.w,
      h: design.h,
      mask: true,
      anchor: 'center',
    });
  };
  // star
  ctx.save();
  ctx.translate(4, 4);
  ctx.scale(2, 2);
  ctx.beginPath();
  const pts = [16, 0, 19.5, 12.5, 32, 16, 19.5, 19.5, 16, 32, 12.5, 19.5, 0, 16, 12.5, 12.5];
  ctx.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
  put('star', 4, 4, 64, 64, { w: 32, h: 32 });
  // soft shapes: a radial falloff, squashed for the blob
  const soft = (name: string, sx: number, sy: number, w: number, h: number) => {
    ctx.save();
    ctx.translate(sx + w / 2, sy + h / 2);
    ctx.scale(1, h / w);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, -w / 2, w, w);
    ctx.restore();
    put(name, sx, sy, w, h, { w: w / 2, h: h / 2 });
  };
  soft('mote', 80, 4, 32, 32);
  soft('blob', 120, 4, 160, 64);
  ctx.fillStyle = '#fff';
  ctx.fillRect(300, 8, 16, 16);
  put('window', 302, 10, 12, 12, { w: 6, h: 6 });
  // the daytime layer's tiles
  drawDayShapes(ctx);
  for (const [name, r] of Object.entries(AMBIENT_RECTS)) {
    if (tiles.has(name)) continue;
    put(name, r.x, r.y, r.w, r.h, { w: r.w / 2, h: r.h / 2 });
  }
  return { texture: finishTexture(canvas, false), tiles, size: width, scale: 2 };
}
