// The walls and the panelling of the room themes, drawn pixel by pixel (pixels.ts)

import { hashText } from '../paintKit';
import {
  ellipse,
  fbm2,
  hash2,
  line,
  makePixels,
  mixRgb,
  noise2,
  polyline,
  rect,
  rectShaded,
  rgb,
  rotRect,
  scaleRgb,
  seeded,
  shadeRgb,
  type Pixels,
  type RGB,
} from './pixels';

export type WallKind =
  | 'plaster'
  | 'stripes'
  | 'dots'
  | 'damask'
  | 'botanical'
  | 'brick'
  | 'formed'
  | 'slats'
  | 'books'
  | 'fluted'
  | 'waves';

export interface WallSpec {
  kind: WallKind;
  color: string;
  accent: string;
  extra?: string;
  // the wall's height in metres (a tile that spans the wall needs it).
  height: number;
  mottle?: number;
  stripe?: number;
  /** Stripes: lit across the middle like a nap or a sateen */
  sheen?: boolean;
  /** Brick: how weathered (0..1) */
  weather?: number;
  whitewash?: boolean;
}

export interface WallTile {
  pixels: Pixels;
  // metres one tile covers along the wall and up it.
  tileW: number;
  tileH: number;
}

const WEAVE = (2 * Math.PI) / 3;

export function paintWall(spec: WallSpec, seedText: string): WallTile {
  const seed = hashText(`${seedText}|${spec.kind}|${spec.color}|${spec.accent}`) & 0x7fffffff;
  const rand = seeded(seed);
  switch (spec.kind) {
    case 'plaster':
      return plaster(spec, seed);
    case 'stripes':
      return stripes(spec, seed);
    case 'dots':
      return dots(spec, rand, seed);
    case 'damask':
      return damask(spec, rand, seed);
    case 'botanical':
      return botanical(spec, rand, seed);
    case 'brick':
      return brick(spec, rand, seed);
    case 'formed':
      return formed(spec, rand, seed);
    case 'slats':
      return slats(spec, rand, seed);
    case 'books':
      return books(spec, rand, seed);
    case 'fluted':
      return fluted(spec, seed);
    case 'waves':
      return waves(spec, seed);
  }
}

function ground(p: Pixels, base: RGB, seed: number, mottle: number, weave = 0.012): void {
  const { w, h } = p;
  const d = p.data;
  const fw = Math.max(1, Math.round(w / 64));
  const fh = Math.max(1, Math.round(h / 64));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = fbm2((x / w) * 5 * fw, (y / h) * 5 * fh, seed, 3, 5 * fw, 5 * fh);
      const m = fbm2((x / w) * 18 * fw, (y / h) * 18 * fh, seed + 9, 2, 18 * fw, 18 * fh);
      const g = hash2(x, y, seed + 3);
      const k =
        1 +
        (n - 0.5) * mottle +
        (m - 0.5) * mottle * 0.5 +
        (g - 0.5) * 0.012 +
        Math.sin(x * WEAVE) * Math.sin(y * WEAVE) * weave;
      const i = (y * w + x) * 4;
      d[i] = base[0] * k;
      d[i + 1] = base[1] * k;
      d[i + 2] = base[2] * k;
    }
}

function plaster(spec: WallSpec, seed: number): WallTile {
  const p = makePixels(256, 256, rgb(spec.color));
  ground(p, rgb(spec.color), seed, spec.mottle ?? 0.05, 0.004);
  return { pixels: p, tileW: 2, tileH: 2 };
}

function waves(spec: WallSpec, seed: number): WallTile {
  const ppm = 320;
  const p = makePixels(256, 256, rgb(spec.color));
  ground(p, rgb(spec.color), seed, 0.03, 0.006);
  const base = rgb(spec.color);
  const ink = rgb(spec.accent);
  const heart = spec.extra ? rgb(spec.extra) : base;
  const pitch = 64;
  const R = 36;
  const draw = (row: number): void => {
    for (let col = 0; col < 4; col++) {
      const cx = col * pitch + (row % 2) * (pitch / 2) + pitch / 4;
      const cy = row * 32 + 20;
      for (let i = 0; i < 5; i++) {
        const r = R - i * 7;
        const tone = i % 2 === 0 ? mixRgb(base, ink, 0.25 + 0.04 * i) : mixRgb(base, ink, 0.6);
        // an inked rim, then the band inside it
        ellipse(p, cx, cy, r, r, 0, shadeRgb(ink, -0.1), 1, 1.1);
        ellipse(p, cx, cy, r - 1.6, r - 1.6, 0, tone, 1, 1.1);
      }
      ellipse(p, cx, cy, 3.4, 3.4, 0, heart, 0.95, 1);
    }
  };
  for (let row = 0; row < 8; row++) draw(row);
  draw(0);
  draw(1);
  return { pixels: p, tileW: 256 / ppm, tileH: 256 / ppm };
}

function stripes(spec: WallSpec, seed: number): WallTile {
  const sw = spec.stripe ?? 0.16;
  const ppm = 256;
  const pair = Math.round(sw * 2 * ppm);
  const w = pair * 3;
  const p = makePixels(w, 256, rgb(spec.color));
  const a = rgb(spec.color);
  const b = rgb(spec.accent);
  const pin = spec.extra ? rgb(spec.extra) : null;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < w; x++) {
      const xs = x % pair;
      const half = pair / 2;
      const inB = xs >= half;
      const fx = (xs % half) / half;
      // soft edge between the stripes
      const edge = Math.min(xs % half, half - (xs % half));
      const t = Math.min(1, edge / 1.4);
      const n = fbm2((x / w) * 9, (y / p.h) * 9, seed, 3, 9, 9);
      let k =
        1 +
        (n - 0.5) * 0.05 +
        (hash2(x, y, seed + 1) - 0.5) * 0.014 +
        Math.sin(x * WEAVE) * Math.sin(y * WEAVE) * 0.012;
      if (spec.sheen) k += (Math.sin(fx * Math.PI) - 0.55) * 0.09;
      const base = inB ? b : a;
      const other = inB ? a : b;
      const c = mixRgb(other, base, 0.5 + 0.5 * t);
      let col: RGB = [c[0] * k, c[1] * k, c[2] * k];
      if (pin && edge < 1.2) col = mixRgb(col, pin, 0.65);
      const i = (y * w + x) * 4;
      p.data[i] = col[0];
      p.data[i + 1] = col[1];
      p.data[i + 2] = col[2];
    }
  return { pixels: p, tileW: w / ppm, tileH: 1 };
}

function dots(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 320;
  const p = makePixels(256, 256, rgb(spec.color));
  ground(p, rgb(spec.color), seed, 0.035, 0.01);
  const ink = rgb(spec.accent);
  const pitch = 64;
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 4; col++) {
      const cx = col * pitch + (row % 2) * (pitch / 2) + pitch / 4;
      const cy = row * pitch + pitch / 2;
      const r = 8.4 + (rand() - 0.5) * 0.8;
      const jx = (rand() - 0.5) * 0.8;
      // the print stands a hair proud: a shadow below and a light edge above
      ellipse(p, cx + jx + 1, cy + 1.2, r, r, 0, shadeRgb(rgb(spec.color), -0.2), 0.22, 1.2);
      ellipse(p, cx + jx, cy, r, r, 0, ink, 0.95, 1);
      ellipse(p, cx + jx - 1.4, cy - 1.8, r * 0.55, r * 0.4, 0, [255, 255, 255], 0.2, 1.4);
    }
  return { pixels: p, tileW: 256 / ppm, tileH: 256 / ppm };
}

function damaskFlower(p: Pixels, cx: number, cy: number, r: number, ink: RGB, bg: RGB): void {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const ox = cx + Math.cos(a) * r * 0.62;
    const oy = cy + Math.sin(a) * r * 0.62;
    ellipse(p, ox, oy, r * 0.62, r * 0.3, a, ink, 0.68, 1);
    ellipse(p, ox, oy, r * 0.4, r * 0.15, a, bg, 0.42, 1);
  }
  ellipse(p, cx, cy, r * 0.3, r * 0.3, 0, ink, 0.75, 1);
  ellipse(p, cx, cy, r * 0.15, r * 0.15, 0, bg, 0.55, 1);
  // a leaf above and below, along the trellis
  for (const dir of [-1, 1])
    ellipse(p, cx, cy + dir * r * 1.55, r * 0.22, r * 0.55, 0, ink, 0.5, 1);
}

function damask(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 200;
  const w = 180;
  const h = 240;
  const base = rgb(spec.color);
  const ink = rgb(spec.accent);
  const p = makePixels(w, h, base);
  ground(p, base, seed, 0.045, 0.012);
  const ribbon = (cx: number, shift: number, sign: number): void => {
    const pts: [number, number][] = [];
    for (let y = 0; y <= h + 3; y += 3)
      pts.push([cx + sign * 0.27 * w * Math.sin(((y - shift) / h) * Math.PI * 2), y]);
    polyline(p, pts, 3.4, ink, 0.62);
    polyline(p, pts, 1.2, base, 0.5);
  };
  for (const sign of [-1, 1]) {
    ribbon(w / 2, 0, sign);
    ribbon(0, h / 4, sign);
    ribbon(w, h / 4, sign);
  }
  // a flower in the middle of every cell the ribbons close
  for (const y of [h / 4, (h * 3) / 4]) damaskFlower(p, w / 2, y, 17, ink, base);
  for (const y of [0, h / 2, h]) damaskFlower(p, 0, y, 17, ink, base);
  for (const y of [0, h / 2, h]) damaskFlower(p, w, y, 17, ink, base);
  void rand;
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function botanical(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 160;
  const w = 192;
  const h = 216;
  const base = rgb(spec.color);
  const leaves = [
    rgb(spec.accent),
    shadeRgb(rgb(spec.accent), -0.16),
    shadeRgb(rgb(spec.accent), 0.16),
  ];
  const bloom: RGB = spec.extra ? rgb(spec.extra) : [255, 240, 205];
  const p = makePixels(w, h, base);
  ground(p, base, seed, 0.04, 0.01);
  const sprig = (x: number, y: number, ang: number, len: number, flip: number): void => {
    const pts: [number, number][] = [];
    for (let t = 0; t <= 1.001; t += 0.07) {
      const a = ang + Math.sin(t * 2.4) * 0.22 * flip;
      pts.push([
        x + Math.sin(a) * len * t + Math.sin(t * 3) * len * 0.05 * flip,
        y - Math.cos(a) * len * t,
      ]);
    }
    polyline(p, pts, 1.3, shadeRgb(leaves[0]!, -0.1), 0.75);
    for (let i = 1; i < pts.length - 1; i++) {
      const [lx, ly] = pts[i]!;
      const side = i % 2 === 0 ? 1 : -1;
      const la = ang + side * (0.95 + (rand() - 0.5) * 0.3);
      const r = (6.5 + (1 - i / pts.length) * 5.5) * (0.9 + rand() * 0.25);
      const col = leaves[Math.floor(rand() * 3)]!;
      ellipse(
        p,
        lx + Math.sin(la) * r * 0.55,
        ly - Math.cos(la) * r * 0.55,
        r,
        r * 0.4,
        la - Math.PI / 2,
        col,
        0.82,
        0.9,
      );
      ellipse(
        p,
        lx + Math.sin(la) * r * 0.55,
        ly - Math.cos(la) * r * 0.55,
        r * 0.8,
        r * 0.1,
        la - Math.PI / 2,
        shadeRgb(col, 0.3),
        0.35,
        0.8,
      );
    }
    const tip = pts[pts.length - 1]!;
    ellipse(p, tip[0], tip[1], 2.3, 2.3, 0, bloom, 0.9, 0.9);
  };
  // two sprigs a half drop apart, leaning opposite ways, so the repeat is not a column
  sprig(w * 0.3, h * 0.62, 0.18, h * 0.5, 1);
  sprig(w * 0.78, h * 1.08, -0.2, h * 0.5, -1);
  sprig(w * 0.78, 0.1 * h, -0.2, h * 0.5, -1);
  sprig(w * 0.3, h * 1.62 - h, 0.18, h * 0.3, 1);
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function brick(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 128;
  const pw = 29; // a brick and its joint, in pixels (0.227 m)
  const ph = 10; // a course (0.078 m)
  const cols = 12;
  const rows = 18;
  const w = pw * cols;
  const h = ph * rows;
  const baseC = rgb(spec.color);
  const mortarC = rgb(spec.accent);
  const weather = spec.weather ?? 0.5;
  const white: RGB = spec.extra ? rgb(spec.extra) : [236, 230, 218];
  const p = makePixels(w, h, mortarC);
  // per brick: a tone and a tint (a few burnt dark ones, a few pale)
  const tone: number[] = [];
  for (let i = 0; i < rows * cols; i++) {
    let t = (rand() - 0.5) * 0.2;
    const r = rand();
    if (r < 0.09) t -= 0.12;
    else if (r > 0.95) t += 0.1;
    tone.push(t);
  }
  for (let y = 0; y < h; y++) {
    const fromBottom = h - 1 - y;
    const row = Math.floor(fromBottom / ph);
    const vy = fromBottom % ph; // 0 is the bottom of the course
    const shift = row % 2 === 1 ? pw / 2 : 0;
    for (let x = 0; x < w; x++) {
      const xs = (x + shift) % w;
      const col = Math.floor(xs / pw);
      const ux = xs % pw;
      const i = (y * w + x) * 4;
      const inBrick = ux >= 1.5 && ux < pw && vy >= 1.5;
      const n = fbm2((x / w) * 14, (y / h) * 14, seed, 3, 14, 14);
      const g = hash2(x, y, seed + 5);
      let c: RGB;
      if (inBrick) {
        const t = tone[row * cols + col]!;
        const k = 1 + t + (n - 0.5) * 0.12 + (g - 0.5) * 0.07;
        c = [baseC[0] * k, baseC[1] * k + t * 6, baseC[2] * k + t * 8];
        // light from above: the top edge lit, the underside shaded, the left lit
        if (vy >= ph - 1.2) c = shadeRgb(c, 0.1);
        else if (vy < 2.4) c = shadeRgb(c, -0.1);
        if (ux < 2.6) c = shadeRgb(c, 0.05);
        else if (ux > pw - 1.6) c = shadeRgb(c, -0.07);
        if (g < 0.02) c = shadeRgb(c, -0.12);
      } else {
        const k = 1 + (n - 0.5) * 0.1 + (g - 0.5) * 0.08 - 0.03;
        c = [mortarC[0] * k, mortarC[1] * k, mortarC[2] * k];
      }
      // weather: dark streaks running down from the courses, soot toward the top of the tile
      const streak = noise2((x / w) * 72, (y / h) * 4, seed + 7, 72, 4);
      c = scaleRgb(c, 1 - Math.max(0, streak - 0.6) * weather * 0.3);
      if (spec.whitewash) {
        // old whitewash left in patches: hard-edged and ragged, thicker in the joints and along the
        // brick edges
        const wv =
          fbm2((x / w) * 5, (y / h) * 4, seed + 13, 4, 5, 4) + (g - 0.5) * 0.18 + (n - 0.5) * 0.3;
        const edgeBias = inBrick ? (ux < 2.6 || vy < 2.8 ? 0.06 : 0) : 0.1;
        const a = Math.max(0, Math.min(1, (wv + edgeBias - 0.58) * 9)) * (inBrick ? 0.55 : 0.85);
        c = mixRgb(c, white, a);
      }
      p.data[i] = c[0];
      p.data[i + 1] = c[1];
      p.data[i + 2] = c[2];
    }
  }
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function formed(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 128;
  const w = 308;
  const board = 32;
  const rows = 6;
  const h = board * rows;
  const baseC = rgb(spec.color);
  const seamC = rgb(spec.accent);
  const p = makePixels(w, h, baseC);
  const tone: number[] = [];
  for (let i = 0; i < rows; i++) tone.push((rand() - 0.5) * 0.07);
  for (let y = 0; y < h; y++) {
    const fromBottom = h - 1 - y;
    const row = Math.floor(fromBottom / board);
    const vy = fromBottom % board;
    for (let x = 0; x < w; x++) {
      const big = fbm2((x / w) * 4, (y / h) * 3, seed, 4, 4, 3);
      // the grain of the formwork boards printed in the concrete: long streaks along the board
      const grain = noise2((x / w) * 6, (y + row * 17) * 0.55, seed + 2, 6, 0) + 0 * row;
      const g = hash2(x, y, seed + 4);
      let k = 1 + tone[row]! + (big - 0.5) * 0.1 + (grain - 0.5) * 0.08 + (g - 0.5) * 0.04;
      // soft stains running down the face
      k -= Math.max(0, noise2((x / w) * 30, (y / h) * 2.5, seed + 8, 30, 3) - 0.62) * 0.09;
      let c: RGB = [baseC[0] * k, baseC[1] * k, baseC[2] * k];
      if (vy < 1.3) c = mixRgb(c, seamC, 0.55);
      else if (vy < 3) c = shadeRgb(c, -0.025);
      else if (vy > board - 2) c = shadeRgb(c, 0.035);
      // the joint between two formwork panels
      const jx = Math.min(x % (w / 2), w / 2 - (x % (w / 2)));
      if (jx < 1.1) c = mixRgb(c, seamC, 0.4);
      const i = (y * w + x) * 4;
      p.data[i] = c[0];
      p.data[i + 1] = c[1];
      p.data[i + 2] = c[2];
    }
  }
  // form-tie holes: a dark dimple with a lit rim, on every board seam row, every 0.6 m
  for (let r = 0; r < rows; r += 2) {
    const y = h - (r * board + board * 0.5);
    for (let x = 0.15 * w * 0.5; x < w; x += w / 4) {
      ellipse(p, x, y, 2.8, 2.8, 0, shadeRgb(seamC, -0.2), 0.55, 1.2);
      ellipse(p, x, y, 4.4, 4.4, 0, shadeRgb(baseC, 0.12), 0.1, 2);
    }
  }
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function slats(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 160;
  const pitch = 9;
  const count = 24;
  const w = pitch * count;
  const h = Math.round(spec.height * ppm);
  const woodC = rgb(spec.accent);
  const backC = shadeRgb(rgb(spec.color), -0.5);
  const p = makePixels(w, h, backC);
  for (let s = 0; s < count; s++) {
    const tone = 1 + (rand() - 0.5) * 0.16;
    const warm = (rand() - 0.5) * 6;
    const x0 = s * pitch + 1;
    for (let y = 0; y < h; y++)
      for (let u = 0; u < 7; u++) {
        const x = x0 + u;
        const grain = noise2(u * 0.9 + s * 3.1, y * 0.035, seed + s, 0, 0);
        const fine = noise2(u * 2.3 + s, y * 0.3, seed + 99, 0, 0);
        // a rounded slat: lit on its left, shaded on its right
        const round = 1.06 - u * 0.045 + (u === 0 ? 0.05 : 0) - (u === 6 ? 0.08 : 0);
        const k = tone * round * (1 + (grain - 0.5) * 0.22 + (fine - 0.5) * 0.06);
        const i = (y * w + x) * 4;
        p.data[i] = woodC[0] * k + warm;
        p.data[i + 1] = woodC[1] * k + warm * 0.4;
        p.data[i + 2] = woodC[2] * k - warm * 0.6;
      }
  }
  // the felt behind shows in the gaps; a soft shadow under the slats' lower end is left to the room
  // light
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function fluted(spec: WallSpec, seed: number): WallTile {
  const ppm = 160;
  const flute = 10;
  const count = 12;
  const w = flute * count;
  const h = Math.round(spec.height * ppm);
  const base = rgb(spec.color);
  const brass = spec.extra ? rgb(spec.extra) : null;
  const p = makePixels(w, h, base);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const fx = (x % flute) / flute;
      // a half-round flute lit from the left: bright rim, a deep valley between
      const k =
        0.7 +
        0.5 * Math.sin(Math.min(1, fx * 1.04) * Math.PI) * (1.08 - fx * 0.42) -
        (fx > 0.94 ? 0.16 : 0);
      const n = noise2(x * 0.3, y * 0.01, seed, 0, 0);
      const sheen = 0.04 * Math.sin((y / h) * Math.PI);
      const kk = k * (1 + (n - 0.5) * 0.05 + sheen);
      const i = (y * w + x) * 4;
      p.data[i] = base[0] * kk;
      p.data[i + 1] = base[1] * kk;
      p.data[i + 2] = base[2] * kk;
    }
  if (brass) {
    // a brass strip down the tile edge: a lit line, a body, a shaded line
    const hi = shadeRgb(brass, 0.4);
    const lo = shadeRgb(brass, -0.38);
    rect(p, 0, 0, 1.2, h, lo, 1);
    rect(p, 1.2, 0, 3.2, h, brass, 1);
    rect(p, 1.2, 0, 1.9, h, hi, 0.9);
  }
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

const SPINES: readonly string[] = [
  '#7A2E3A',
  '#8E4650',
  '#A8503F',
  '#B5714A',
  '#C9A36B',
  '#D8C7A0',
  '#3E5C58',
  '#4F6F8F',
  '#2F4468',
  '#6F8F5E',
  '#52684A',
  '#7A5C8C',
  '#5B3E2B',
  '#E0C98A',
  '#9A8A6A',
];

function books(spec: WallSpec, rand: () => number, seed: number): WallTile {
  const ppm = 140;
  const bay = 0.8;
  const bays = 6;
  const w = Math.round(bay * bays * ppm);
  const h = Math.round(spec.height * ppm);
  const woodC = rgb(spec.accent);
  const backC = shadeRgb(rgb(spec.color), -0.18);
  const p = makePixels(w, h, backC);
  const yOf = (metres: number): number => h - metres * ppm;
  // the back of the case: dark, with the grain of the boards, darker under each shelf above
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = noise2(x * 0.02, y * 0.4, seed, 0, 0);
      const k = 1 + (n - 0.5) * 0.14;
      const i = (y * w + x) * 4;
      p.data[i] = backC[0] * k;
      p.data[i + 1] = backC[1] * k;
      p.data[i + 2] = backC[2] * k;
    }
  const shelfTops = [0.9, 1.3, 1.7, 2.1, 2.5];
  const board = 0.034 * ppm;
  // books, row by row (the shelf boards are drawn over them afterwards so each book stands on its
  // board)
  for (let r = 0; r < shelfTops.length - 1; r++) {
    const baseY = yOf(shelfTops[r]! + 0.017);
    const room = (shelfTops[r + 1]! - shelfTops[r]! - 0.05) * ppm;
    for (let b = 0; b < bays; b++) {
      const x = (b * bay + 0.03) * ppm;
      const end = ((b + 1) * bay - 0.03) * ppm;
      // an occasional horizontal stack at the end of the row
      if (rand() < 0.22) {
        let sy = baseY;
        const stackW = (0.14 + rand() * 0.07) * ppm;
        const n = 2 + Math.floor(rand() * 3);
        for (let s = 0; s < n; s++) {
          const bh = (0.026 + rand() * 0.012) * ppm;
          const col = rgb(SPINES[Math.floor(rand() * SPINES.length)]!);
          const off = (rand() - 0.5) * 3;
          rectShaded(p, end - stackW + off, sy - bh, end + off, sy, (_u, v) => {
            let c = scaleRgb(col, 0.92 + (0.5 - v) * 0.2);
            if (v > 0.86) c = mixRgb(c, [240, 232, 212], 0.7);
            return c;
          });
          sy -= bh;
        }
        // (the books fill the rest of the bay)
        shelfFill(p, rand, x, end - stackW - 2, baseY, room, ppm, 1);
        continue;
      }
      shelfFill(p, rand, x, end, baseY, room, ppm, 0);
    }
  }
  // the shelf boards, the standards between the bays, and the cornice
  for (const top of shelfTops) {
    const y = yOf(top);
    rectShaded(p, 0, y - 0.017 * ppm, w, y + board - 0.017 * ppm, (_u, v) => {
      const k = v < 0.3 ? 1.12 : v > 0.75 ? 0.78 : 0.98;
      return scaleRgb(woodC, k);
    });
    // the shadow the board throws on what is under it
    for (let s = 0; s < 6; s++)
      rect(
        p,
        0,
        y + board - 0.017 * ppm + s,
        w,
        y + board - 0.017 * ppm + s + 1,
        [0, 0, 0],
        0.16 - s * 0.025,
      );
  }
  for (let b = 0; b <= bays; b++) {
    const x = b * bay * ppm;
    rectShaded(p, x - 2.5, yOf(2.52), x + 2.5, yOf(0.9), (u) =>
      scaleRgb(woodC, 0.7 + (1 - Math.abs(u - 0.4)) * 0.38),
    );
  }
  // cornice over the top shelf: a dark crown with small dentils, and a lit moulding line
  rectShaded(p, 0, 0, w, yOf(2.52) - 0.017 * ppm, (_u, v, x) => {
    const dent = x % 8 < 4 ? 0.86 : 1.0;
    const k = (0.62 + v * 0.5) * (v > 0.5 ? dent : 1);
    return scaleRgb(woodC, k);
  });
  rect(p, 0, yOf(2.52) - 0.05 * ppm, w, yOf(2.52) - 0.035 * ppm, shadeRgb(woodC, 0.28), 0.85);
  // the case below the first shelf
  rectShaded(p, 0, yOf(0.9), w, h, (_u, v, x) => {
    const col = Math.floor(x / ((bay * ppm) / 2));
    const lx = (x % ((bay * ppm) / 2)) / ((bay * ppm) / 2);
    const inset = lx > 0.07 && lx < 0.93 && v > 0.1 && v < 0.9;
    return scaleRgb(woodC, inset ? 0.9 + (col % 2) * 0.03 : 0.72);
  });
  return { pixels: p, tileW: w / ppm, tileH: h / ppm };
}

function shelfFill(
  p: Pixels,
  rand: () => number,
  x0: number,
  end: number,
  baseY: number,
  room: number,
  ppm: number,
  lean: number,
): void {
  let x = x0;
  while (x < end - 4) {
    const r = rand();
    if (r < 0.05) {
      x += (0.07 + rand() * 0.16) * ppm; // a gap
      continue;
    }
    if (r < 0.085 && end - x > 0.2 * ppm) {
      // an object: a vase, a small globe, or a framed picture standing on the shelf
      const kind = Math.floor(rand() * 3);
      const ow = (0.1 + rand() * 0.05) * ppm;
      const ox = x + ow / 2;
      if (kind === 0) {
        const col = rgb(['#3E5C58', '#A8503F', '#D8C7A0', '#4F6F8F'][Math.floor(rand() * 4)]!);
        ellipse(p, ox, baseY - 0.07 * ppm, ow * 0.42, 0.07 * ppm, 0, col, 1, 1);
        rect(
          p,
          ox - ow * 0.12,
          baseY - 0.19 * ppm,
          ox + ow * 0.12,
          baseY - 0.11 * ppm,
          shadeRgb(col, -0.1),
          1,
        );
        ellipse(
          p,
          ox - ow * 0.14,
          baseY - 0.08 * ppm,
          ow * 0.1,
          0.04 * ppm,
          0.4,
          shadeRgb(col, 0.35),
          0.5,
          1.2,
        );
      } else if (kind === 1) {
        ellipse(p, ox, baseY - 0.1 * ppm, ow * 0.46, ow * 0.46, 0, [70, 120, 150], 1, 1);
        ellipse(p, ox - 3, baseY - 0.11 * ppm, ow * 0.18, ow * 0.12, 0.5, [130, 168, 96], 0.9, 1);
        rect(p, ox - 2, baseY - 0.05 * ppm, ox + 2, baseY, [120, 86, 50], 1);
        line(
          p,
          ox - ow * 0.5,
          baseY - 0.1 * ppm,
          ox + ow * 0.5,
          baseY - 0.1 * ppm,
          1.2,
          [200, 160, 80],
          0.7,
        );
      } else {
        rotRect(p, ox, baseY - 0.09 * ppm, ow * 0.5, 0.09 * ppm, -0.08, (u, v) =>
          Math.abs(u) > 0.84 || Math.abs(v) > 0.88
            ? [200, 160, 90]
            : mixRgb([112, 150, 182], [236, 214, 160], (v + 1) / 2),
        );
      }
      x += ow + 2;
      continue;
    }
    const bw = (0.022 + rand() * 0.032) * ppm;
    const bh = Math.min(room, (0.2 + rand() * 0.15) * ppm);
    const col = rgb(SPINES[Math.floor(rand() * SPINES.length)]!);
    const tone = 0.9 + rand() * 0.2;
    const band = rand() < 0.6;
    const label = rand() < 0.3;
    const gold: RGB = [214, 178, 96];
    const cx = x + bw / 2;
    const tilt = lean > 0 && x + bw * 2 > end - 3 ? 0.18 + rand() * 0.14 : 0;
    rotRect(p, cx + (tilt ? bh * 0.08 : 0), baseY - bh / 2, bw / 2, bh / 2, tilt, (u, v) => {
      // the spine is round: lit on the left, darker on the right
      const k = tone * (1.12 - (u + 1) * 0.14);
      let c = scaleRgb(col, k);
      const along = (v + 1) / 2; // 0 at the top
      if (
        band &&
        (Math.abs(along - 0.1) < 0.025 ||
          Math.abs(along - 0.17) < 0.012 ||
          Math.abs(along - 0.9) < 0.025)
      )
        c = mixRgb(c, gold, 0.75);
      if (label && along > 0.3 && along < 0.5 && Math.abs(u) < 0.62)
        c = mixRgb(c, [232, 220, 188], 0.78);
      if (along < 0.03) c = shadeRgb(c, 0.1);
      if (Math.abs(u) > 0.92) c = shadeRgb(c, -0.18);
      return c;
    });
    x += bw + (tilt ? bh * 0.16 : 0) + 0.6;
  }
}

export type PanelKind = 'beadboard' | 'raised' | 'subway' | 'corrugated';

export interface PanelSpec {
  kind: PanelKind;
  color: string;
  accent: string;
  // Wood grain showing through (stained panelling), 0 for paint.
  grain?: number;
}

export const PANEL_HEIGHT = 0.9;

/** Draw a tile of the lower panelling */
export function paintPanelling(spec: PanelSpec, seedText: string): WallTile {
  const seed = hashText(`${seedText}|panel|${spec.kind}|${spec.color}`) & 0x7fffffff;
  const base = rgb(spec.color);
  const dark = rgb(spec.accent);
  const grain = spec.grain ?? 0;
  switch (spec.kind) {
    case 'beadboard': {
      const ppm = 200;
      const board = 15; // 0.075 m
      const w = board * 8;
      const h = Math.round(PANEL_HEIGHT * ppm);
      const p = makePixels(w, h, base);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const fx = x % board;
          const brush = noise2(x * 1.3, y * 0.03, seed, 0, 0);
          const wood = noise2(Math.floor(x / board) * 5 + x * 0.1, y * 0.015, seed + 3, 0, 0);
          const k = 1 + (brush - 0.5) * 0.045 + grain * (wood - 0.5) * 0.2;
          let c: RGB = [base[0] * k, base[1] * k, base[2] * k];
          // the bead: a rounded edge, a dark groove beside it
          if (fx < 1.6) c = mixRgb(c, dark, 0.7);
          else if (fx < 3.2) c = shadeRgb(c, 0.1);
          else if (fx < 4.8) c = shadeRgb(c, -0.05);
          else if (fx > board - 1.5) c = shadeRgb(c, -0.05);
          const i = (y * w + x) * 4;
          p.data[i] = c[0];
          p.data[i + 1] = c[1];
          p.data[i + 2] = c[2];
        }
      return { pixels: p, tileW: w / ppm, tileH: PANEL_HEIGHT };
    }
    case 'raised': {
      const ppm = 160;
      const w = 144;
      const h = Math.round(PANEL_HEIGHT * ppm);
      const p = makePixels(w, h, base);
      const rim = 14;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const wood = noise2(x * 0.05, y * 0.5, seed, 0, 0);
          const wood2 = noise2(x * 0.3, y * 0.02, seed + 5, 0, 0);
          const k =
            1 +
            grain * ((wood - 0.5) * 0.16 + (wood2 - 0.5) * 0.12) +
            (hash2(x, y, seed + 2) - 0.5) * 0.02;
          let c: RGB = [base[0] * k, base[1] * k, base[2] * k];
          // the panel field, bevelled all round: lit on the top and left, shaded on the bottom and
          // right
          const fx0 = rim;
          const fx1 = w - rim;
          const fy0 = rim;
          const fy1 = h - rim;
          const inside = x >= fx0 && x < fx1 && y >= fy0 && y < fy1;
          const bev = 5;
          if (inside) {
            const l = x - fx0;
            const r = fx1 - 1 - x;
            const t = y - fy0;
            const b = fy1 - 1 - y;
            const m = Math.min(l, r, t, b);
            if (m < bev) {
              if (m === t || m === l) c = shadeRgb(c, 0.1 - m * 0.012);
              else c = shadeRgb(c, -0.14 + m * 0.01);
            } else c = shadeRgb(c, 0.02);
          } else {
            // the groove where the frame meets the panel
            const dl = Math.min(
              Math.abs(x - fx0),
              Math.abs(x - fx1),
              Math.abs(y - fy0),
              Math.abs(y - fy1),
            );
            const near = x > fx0 - 3 && x < fx1 + 3 && y > fy0 - 3 && y < fy1 + 3;
            if (near && dl < 1.6) c = mixRgb(c, dark, 0.7);
          }
          const i = (y * w + x) * 4;
          p.data[i] = c[0];
          p.data[i + 1] = c[1];
          p.data[i + 2] = c[2];
        }
      return { pixels: p, tileW: w / ppm, tileH: PANEL_HEIGHT };
    }
    case 'subway': {
      const ppm = 128;
      const tw = 38; // 0.3 m
      const th = 19; // 0.15 m
      const rows = 6;
      const w = tw * 2;
      const h = th * rows;
      const p = makePixels(w, h, dark);
      for (let y = 0; y < h; y++) {
        const fromBottom = h - 1 - y;
        const row = Math.floor(fromBottom / th);
        const vy = fromBottom % th;
        const shift = row % 2 ? tw / 2 : 0;
        for (let x = 0; x < w; x++) {
          const xs = (x + shift) % w;
          const col = Math.floor(xs / tw);
          const ux = xs % tw;
          const i = (y * w + x) * 4;
          if (ux < 1.6 || vy < 1.6) {
            const g = 1 + (hash2(x, y, seed) - 0.5) * 0.06;
            p.data[i] = dark[0] * g;
            p.data[i + 1] = dark[1] * g;
            p.data[i + 2] = dark[2] * g;
            continue;
          }
          const tone = 1 + (hash2(row, col, seed + 4) - 0.5) * 0.05;
          // glossy glaze: a bright soft band along the top of every tile, deeper below
          const along = (vy - 1.6) / (th - 1.6);
          const k = tone * (0.96 + 0.1 * Math.max(0, along - 0.55) * 2 - 0.04 * (1 - along));
          let c: RGB = [base[0] * k, base[1] * k, base[2] * k];
          if (vy > th - 3) c = shadeRgb(c, 0.1);
          if (ux < 3) c = shadeRgb(c, 0.05);
          p.data[i] = c[0];
          p.data[i + 1] = c[1];
          p.data[i + 2] = c[2];
        }
      }
      return { pixels: p, tileW: w / ppm, tileH: h / ppm };
    }
    case 'corrugated': {
      const ppm = 160;
      const pitch = 12;
      const w = pitch * 10;
      const h = Math.round(PANEL_HEIGHT * ppm);
      const p = makePixels(w, h, base);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const t = (x % pitch) / pitch;
          const wave = Math.sin(t * Math.PI * 2);
          // lit on the crests that face the light, dark in the troughs
          const k =
            0.86 +
            0.2 * wave +
            (y / h) * 0.05 +
            (noise2(x * 0.2, y * 0.01, seed, 0, 0) - 0.5) * 0.06;
          const i = (y * w + x) * 4;
          p.data[i] = base[0] * k;
          p.data[i + 1] = base[1] * k;
          p.data[i + 2] = base[2] * k;
        }
      // a sheet joint with rivets part way up, and a slightly rust-streaked foot
      rect(p, 0, h * 0.5 - 1, w, h * 0.5 + 1, shadeRgb(dark, -0.2), 0.45);
      for (let x = 3; x < w; x += pitch * 2)
        ellipse(p, x, h * 0.5 + 3, 1.2, 1.2, 0, shadeRgb(base, 0.3), 0.8, 0.8);
      return { pixels: p, tileW: w / ppm, tileH: PANEL_HEIGHT };
    }
  }
}
