import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { FloorLook, WallLook } from '@shared/roomStyle/themes';
import { hashText, mix, parseHex, seeded, shade } from './paintKit';
import { paintBoardsFloor, paintCanopy, paintTimber } from './treehousePaint';

// Pixels per metre of a wall mural (a 20 m wall is 1600 px wide).
export const WALL_PX_PER_M = 80;
export const TIMBER_PX_PER_M = 110;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

export { seeded, mix, shade };

const hash = hashText;
const parse = parseHex;

function texture(c: HTMLCanvasElement, repeat = false): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

function grain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rand: () => number,
  amount: number,
  size = 1,
): void {
  const dots = Math.round((w * h) / 90);
  for (let i = 0; i < dots; i++) {
    const dark = rand() < 0.5;
    ctx.fillStyle = dark
      ? `rgba(60,40,20,${amount * rand()})`
      : `rgba(255,255,255,${amount * rand()})`;
    ctx.fillRect(rand() * w, rand() * h, size, size);
  }
}

const BOOK_COLOURS = [
  '#8E4650',
  '#C9A36B',
  '#4F6F8F',
  '#6F8F5E',
  '#B5714A',
  '#D8C7A0',
  '#7A5C8C',
  '#3E5C58',
  '#A8503F',
  '#E0C98A',
];

export function makeWallTexture(
  look: WallLook,
  lengthM: number,
  heightM: number,
  seed: string,
): CanvasTexture | null {
  if (look.pattern === 'none' && !look.canopy) return null;
  // the timber wall is drawn finer: its leaves and grain are small
  const m = look.pattern === 'timber' ? TIMBER_PX_PER_M : WALL_PX_PER_M;
  const w = lengthM * m;
  const h = heightM * m;
  const [c, ctx] = canvas(w, h);
  const rand = seeded(hash(`${seed}|${look.pattern}|${look.color}`));
  ctx.fillStyle = look.color;
  ctx.fillRect(0, 0, c.width, c.height);
  // y of a height above the floor (canvas y runs down)
  const yOf = (metres: number): number => c.height - metres * m;

  switch (look.pattern) {
    case 'brick': {
      const course = 0.075 * m * 1.25;
      const len = 0.24 * m * 1.25;
      const mortar = Math.max(1.2, 0.012 * m);
      ctx.fillStyle = look.accent;
      ctx.fillRect(0, 0, c.width, c.height);
      for (let row = 0, y = c.height - course; y > -course; row++, y -= course) {
        const offset = (row % 2) * (len / 2);
        for (let x = -len; x < c.width + len; x += len) {
          const k = (rand() - 0.5) * 0.16;
          ctx.fillStyle = shade(look.color, k);
          ctx.fillRect(x + offset + mortar / 2, y + mortar / 2, len - mortar, course - mortar);
        }
      }
      break;
    }
    case 'books': {
      // shelves from the floor to the top: dark wood, a plank every 0.45 m, books standing and the
      // odd one leaning
      const rowH = 0.45 * m;
      ctx.fillStyle = shade(look.color, -0.12);
      ctx.fillRect(0, 0, c.width, c.height);
      for (let row = 0; row * rowH < c.height + rowH; row++) {
        const base = c.height - row * rowH;
        let x = 0.05 * m;
        while (x < c.width - 0.05 * m) {
          if (rand() < 0.07) {
            x += (0.1 + rand() * 0.25) * m; // a gap on the shelf
            continue;
          }
          const bw = (0.028 + rand() * 0.04) * m;
          const bh = (0.27 + rand() * 0.12) * m;
          ctx.fillStyle = shade(
            BOOK_COLOURS[Math.floor(rand() * BOOK_COLOURS.length)] ?? '#8E4650',
            (rand() - 0.5) * 0.12,
          );
          ctx.fillRect(x, base - 0.045 * m - bh, bw, bh);
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.fillRect(x, base - 0.045 * m - bh, Math.max(1, bw * 0.18), bh);
          x += bw + 0.004 * m;
        }
        // the plank under the row
        ctx.fillStyle = look.accent;
        ctx.fillRect(0, base - 0.045 * m, c.width, 0.03 * m);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, base - 0.015 * m, c.width, 0.015 * m);
      }
      break;
    }
    case 'slats': {
      const slat = 0.07 * m;
      const gap = Math.max(1.5, 0.014 * m);
      ctx.fillStyle = shade(look.color, -0.08);
      ctx.fillRect(0, 0, c.width, c.height);
      // wood slats from 0.9 m (above the panelling) up to the top
      const top = 0;
      const bottom = yOf(0.85);
      for (let x = 0; x < c.width; x += slat + gap) {
        ctx.fillStyle = shade(look.accent, (rand() - 0.5) * 0.12);
        ctx.fillRect(x, top, slat, bottom - top);
      }
      break;
    }
    case 'stripes': {
      const stripe = 0.16 * m;
      ctx.fillStyle = look.accent;
      for (let x = 0; x < c.width; x += stripe * 2) ctx.fillRect(x, 0, stripe, c.height);
      break;
    }
    case 'dots': {
      const pitch = 0.2 * m;
      ctx.fillStyle = look.accent;
      for (let row = 0, y = pitch / 2; y < c.height; row++, y += pitch)
        for (let x = (row % 2) * (pitch / 2); x < c.width + pitch; x += pitch) {
          ctx.beginPath();
          ctx.arc(x, y, 0.024 * m, 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    }
    case 'concrete': {
      // big poured panels with a seam and a row of tie holes, plus a soft cloudy grain
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.035)';
        ctx.beginPath();
        ctx.ellipse(
          rand() * c.width,
          rand() * c.height,
          (0.4 + rand() * 0.9) * m,
          (0.2 + rand() * 0.4) * m,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      const panelW = 1.2 * m;
      const panelH = 1.35 * m;
      ctx.strokeStyle = look.accent;
      ctx.lineWidth = Math.max(1.5, 0.014 * m);
      for (let x = panelW; x < c.width; x += panelW) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, c.height);
        ctx.stroke();
      }
      for (let y = c.height - panelH; y > 0; y -= panelH) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(c.width, y);
        ctx.stroke();
      }
      ctx.fillStyle = shade(look.accent, -0.18);
      for (let x = panelW; x < c.width; x += panelW)
        for (let y = c.height - panelH; y > 0; y -= panelH)
          for (const [dx, dy] of [
            [0.12, 0.12],
            [-0.12, 0.12],
            [0.12, -0.12],
            [-0.12, -0.12],
          ] as const) {
            ctx.beginPath();
            ctx.arc(x + dx * m, y + dy * m, 0.016 * m, 0, Math.PI * 2);
            ctx.fill();
          }
      break;
    }
    case 'timber':
      paintTimber(ctx, c, look, rand, m);
      break;
    case 'tiles': {
      const tw = 0.3 * m;
      const th = 0.15 * m;
      ctx.fillStyle = look.accent;
      ctx.fillRect(0, 0, c.width, c.height);
      for (let row = 0, y = c.height - th; y > -th; row++, y -= th)
        for (let x = -tw; x < c.width + tw; x += tw) {
          ctx.fillStyle = shade(look.color, (rand() - 0.5) * 0.08);
          ctx.fillRect(x + (row % 2) * (tw / 2) + 1, y + 1, tw - 2, th - 2);
        }
      break;
    }
    default:
      break;
  }
  grain(ctx, c.width, c.height, rand, 0.05);
  // the leafy canopy hangs over the finished wall
  if (look.canopy) paintCanopy(ctx, c, rand, m);
  return texture(c);
}

/** How many metres one repeat of a floor pattern covers */
export const FLOOR_METRES: Readonly<Record<string, number>> = {
  planks: 2.4,
  checker: 1.2,
  tiles: 2.0,
  concrete: 3.0,
  carpet: 1.5,
  marble: 3.0,
  boards: 2.0,
};

export function makeFloorPattern(look: FloorLook): CanvasTexture | null {
  if (look.pattern === 'parquet') return null;
  const size = look.pattern === 'carpet' || look.pattern === 'checker' ? 256 : 512;
  const [c, ctx] = canvas(size, size);
  const rand = seeded(hash(`floor|${look.pattern}|${look.color}|${look.accent}`));
  ctx.fillStyle = look.color;
  ctx.fillRect(0, 0, size, size);
  const px = size / (FLOOR_METRES[look.pattern] ?? 2);

  switch (look.pattern) {
    case 'planks': {
      // wide boards, each its own shade, with a dark seam and the odd knot of grain
      const board = 0.3 * px;
      for (let row = 0, y = 0; y < size; row++, y += board) {
        let x = -rand() * 0.8 * px;
        while (x < size) {
          const len = (0.9 + rand() * 0.8) * px;
          ctx.fillStyle = shade(rand() < 0.5 ? look.color : look.accent, (rand() - 0.5) * 0.14);
          ctx.fillRect(x, y, len, board);
          ctx.fillStyle = 'rgba(70,40,15,0.2)';
          ctx.fillRect(x, y, len, Math.max(1, size / 256));
          ctx.fillRect(x, y, Math.max(1, size / 256), board);
          for (let g = 0; g < 7; g++) {
            ctx.fillStyle = `rgba(90,55,25,${0.05 + rand() * 0.07})`;
            ctx.fillRect(
              x + rand() * len,
              y + rand() * board,
              (0.1 + rand() * 0.3) * px,
              Math.max(1, size / 400),
            );
          }
          x += len;
        }
        void row;
      }
      break;
    }
    case 'checker': {
      const tile = size / 2;
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          ctx.fillStyle = (i + j) % 2 === 0 ? look.color : look.accent;
          ctx.fillRect(i * tile, j * tile, tile, tile);
        }
      ctx.strokeStyle = 'rgba(60,35,15,0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, size - 2, size - 2);
      ctx.beginPath();
      ctx.moveTo(tile, 0);
      ctx.lineTo(tile, size);
      ctx.moveTo(0, tile);
      ctx.lineTo(size, tile);
      ctx.stroke();
      break;
    }
    case 'tiles': {
      const tile = 0.5 * px;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          ctx.fillStyle = shade(look.color, (rand() - 0.5) * 0.06);
          ctx.fillRect(i * tile + 1.5, j * tile + 1.5, tile - 3, tile - 3);
        }
      ctx.strokeStyle = look.accent;
      ctx.lineWidth = 3;
      for (let k = 0; k <= 4; k++) {
        ctx.beginPath();
        ctx.moveTo(k * tile, 0);
        ctx.lineTo(k * tile, size);
        ctx.moveTo(0, k * tile);
        ctx.lineTo(size, k * tile);
        ctx.stroke();
      }
      break;
    }
    case 'concrete': {
      for (let i = 0; i < 36; i++) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)';
        ctx.beginPath();
        ctx.ellipse(
          rand() * size,
          rand() * size,
          (0.1 + rand() * 0.25) * size,
          (0.05 + rand() * 0.14) * size,
          rand() * 3,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      // a saw-cut joint every 1.5 m
      ctx.strokeStyle = look.accent;
      ctx.lineWidth = 2;
      const half = size / 2;
      ctx.beginPath();
      ctx.moveTo(half, 0);
      ctx.lineTo(half, size);
      ctx.moveTo(0, half);
      ctx.lineTo(size, half);
      ctx.stroke();
      grain(ctx, size, size, rand, 0.045, 1);
      break;
    }
    case 'boards':
      paintBoardsFloor(ctx, size, look.color, look.accent, rand, px);
      break;
    case 'carpet': {
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = rand() < 0.5 ? shade(look.accent, 0.1) : look.accent;
        ctx.globalAlpha = 0.25 + rand() * 0.35;
        ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'marble': {
      // large cream slabs, each a shade apart, with soft veined grey and a fine seam between slabs
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          ctx.fillStyle = (i + j) % 2 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(120,95,60,0.07)';
          ctx.fillRect((i * size) / 2, (j * size) / 2, size / 2, size / 2);
        }
      for (let v = 0; v < 16; v++) {
        ctx.strokeStyle = `rgba(${parse(look.accent).join(',')},${0.22 + rand() * 0.3})`;
        ctx.lineWidth = 0.8 + rand() * 2.2;
        ctx.beginPath();
        let x = rand() * size;
        let y = rand() * size;
        ctx.moveTo(x, y);
        for (let s = 0; s < 9; s++) {
          x += (rand() - 0.35) * size * 0.16;
          y += (rand() - 0.25) * size * 0.16;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = look.accent;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      const half = size / 2;
      ctx.beginPath();
      ctx.moveTo(half, 0);
      ctx.lineTo(half, size);
      ctx.moveTo(0, half);
      ctx.lineTo(size, half);
      ctx.stroke();
      ctx.globalAlpha = 1;
      grain(ctx, size, size, rand, 0.04);
      break;
    }
    default:
      break;
  }
  return texture(c, true);
}

export function floorMetres(look: FloorLook): number {
  return FLOOR_METRES[look.pattern] ?? 2.5;
}
