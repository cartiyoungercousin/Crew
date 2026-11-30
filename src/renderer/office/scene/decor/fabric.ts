import type { DataTexture } from 'three';
import { fbm2, makePixels, noise2, rgb, type Pixels, type RGB } from '../themeDetail/pixels';
import { textureFromPixels } from '../themeDetail/surfaceTextures';

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// The rug's weave: `size` square pixels for one repeat (1.2 m of rug).
export function rugWeavePixels(size = 256): Pixels {
  const p = makePixels(size, size);
  const cells = 4; // lozenges per repeat
  const cell = size / cells;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // the trellis: two families of diagonal lines, a thin pair each, so the cells read as
      // lozenges
      const u = (x / cell) % 1;
      const v = (y / cell) % 1;
      const d1 = Math.abs(((u + v) % 1) - 0.5);
      const d2 = Math.abs(((u - v + 1) % 1) - 0.5);
      const line = (d: number): number => {
        const a = Math.max(0, 1 - Math.abs(d - 0.48) / 0.018);
        const b = Math.max(0, 1 - Math.abs(d - 0.42) / 0.012) * 0.6;
        return Math.max(a, b);
      };
      const trellis = Math.max(line(d1), line(d2));
      // a small diamond in the middle of every cell
      const centre = Math.abs(u - 0.5) + Math.abs(v - 0.5);
      const dot = Math.max(0, 1 - Math.abs(centre - 0.07) / 0.03);
      // the weave: alternate over-under ribs every 2 px, offset each row of blocks
      const block = (Math.floor(x / 2) + Math.floor(y / 2)) & 1;
      const rib = block ? ((x & 1) === 0 ? 1 : 0.4) : (y & 1) === 0 ? 1 : 0.4;
      // the pile: a soft mottle that tiles
      const mottle = fbm2((x / size) * 6, (y / size) * 6, 41, 3, 6, 6);
      const fleck = noise2(x * 0.5, y * 0.5, 77, size * 0.5, size * 0.5);
      let k = 0.94 + (mottle - 0.5) * 0.07 + (rib - 0.7) * 0.035 + (fleck - 0.5) * 0.025;
      k -= trellis * 0.075 + dot * 0.05;
      const i = (y * size + x) * 4;
      // warm: a touch more red than blue, so a cool theme colour is not made grey
      p.data[i] = clamp255(k * 255);
      p.data[i + 1] = clamp255(k * 250);
      p.data[i + 2] = clamp255(k * 242);
    }
  }
  return p;
}

export const DOORMAT_COLOURS = { field: '#E2D0AE', border: '#959DD3', line: '#F6EEDF' } as const;

export function doormatPixels(w = 160, h = 96): Pixels {
  const p = makePixels(w, h);
  const border = Math.round(h * 0.13);
  const line = Math.max(2, Math.round(h * 0.035));
  const field = rgb(DOORMAT_COLOURS.field);
  const band = rgb(DOORMAT_COLOURS.border);
  const cream = rgb(DOORMAT_COLOURS.line);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      const fleck = noise2(x * 0.8, y * 0.8, 19);
      const mottle = fbm2(x / 24, y / 24, 23, 3);
      let c: RGB;
      let k: number;
      if (edge < border) {
        // the border: a woven band, ribs across it
        c = band;
        k = ((edge < border / 2 ? x + y : x - y) & 3) < 2 ? 1 : 0.9;
      } else if (edge < border + line) {
        c = cream;
        k = 1;
      } else {
        // the field: fine diagonal ribs, turned at the middle (a herringbone of two halves)
        c = field;
        const half = x < w / 2 ? x + y : w - x + y;
        k = (half & 3) < 2 ? 1 : 0.88;
      }
      k *= 1 + (mottle - 0.5) * 0.12 + (fleck - 0.5) * 0.08;
      const i = (y * w + x) * 4;
      p.data[i] = clamp255(c[0] * k);
      p.data[i + 1] = clamp255(c[1] * k);
      p.data[i + 2] = clamp255(c[2] * k);
    }
  }
  return p;
}

let rugTexture: DataTexture | null = null;
let matTexture: DataTexture | null = null;

export function rugWeaveTexture(): DataTexture {
  rugTexture ??= textureFromPixels(rugWeavePixels());
  return rugTexture;
}

// The shared doormat texture (drawn once; sRGB). Never disposed with a room.
export function doormatTexture(): DataTexture {
  matTexture ??= textureFromPixels(doormatPixels());
  return matTexture;
}

export function disposeFabricTextures(): void {
  rugTexture?.dispose();
  matTexture?.dispose();
  rugTexture = null;
  matTexture = null;
}
