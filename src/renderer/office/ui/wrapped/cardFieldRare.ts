// the patterns of the cards beyond the ranks and of the special ones (cardField.ts has the first
// ten).

import {
  TAU,
  backMug,
  clamp01,
  dot,
  fbm,
  hash,
  line,
  noise,
  smooth,
  type CardFaceSide,
  type Make,
  type Pt,
  type Stroke,
} from './cardPattern';
import type { CardLayout } from '@shared/wrapped/formats';

export function heart(
  W: number,
  H: number,
  layout: CardLayout,
  side: CardFaceSide,
): { x: number; y: number } {
  if (side === 'back') return backMug(W, H);
  return layout === 'wide' ? { x: W * 0.6, y: H * 0.4 } : { x: W * 0.66, y: H * 0.42 };
}

interface Cell {
  near: number;
  next: number;
  id: number;
  other: number;
}
const cell: Cell = { near: 0, next: 0, id: 0, other: 0 };
export function cells(x: number, y: number, spread: number, salt: number): Cell {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let near = 99;
  let next = 99;
  let id = 0;
  let other = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const px = cx + i + 0.5 + (hash(cx + i + salt, cy + j) - 0.5) * spread;
      const py = cy + j + 0.5 + (hash(cy + j + 90, cx + i + salt) - 0.5) * spread;
      const d = Math.hypot(x - px, y - py);
      const me = hash(cx + i + 31 + salt, cy + j + 17);
      if (d < near) {
        next = near;
        other = id;
        near = d;
        id = me;
      } else if (d < next) {
        next = d;
        other = me;
      }
    }
  cell.near = near;
  cell.next = next;
  cell.id = id;
  cell.other = other;
  return cell;
}

const meteorite: Make = (W, H, layout) => {
  const dirs = [0.28, 0.28 + Math.PI / 3, 0.28 + (2 * Math.PI) / 3].map(
    (a) => [Math.cos(a), Math.sin(a)] as const,
  );
  // the seam: a crack closed with gold, from the top edge to the bottom
  const seam: Pt[] = [];
  const twigs: Stroke[] = [];
  const from = layout === 'wide' ? 0.66 : 0.9;
  const to = layout === 'wide' ? 0.55 : 0.5;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x =
      W * (from + (to - from) * t) +
      (noise(t * 9 + 2, 4) - 0.5) * W * 0.07 +
      (noise(t * 31, 8) - 0.5) * 16;
    seam.push([x, H * t]);
    if (i % 11 === 6) {
      const turn = i % 2 ? 1 : -1;
      const twig: Pt[] = [];
      for (let j = 0; j <= 7; j++)
        twig.push([x + turn * j * 13, H * t + j * 9 + (hash(i, j) - 0.5) * 16]);
      twigs.push(line(twig, 1.7, 2.4));
    }
  }
  return {
    calm: 0.42,
    strokes: [line(seam, 4.6, 5), ...twigs],
    shape: (x, y, o) => {
      const bend = (fbm(x / 420, y / 420) - 0.5) * 50;
      for (let i = 0; i < 3; i++) {
        const [dx, dy] = dirs[i]!;
        const across = (x * dx + y * dy + bend) / 25;
        const along = (y * dx - x * dy) / 210;
        const n = Math.floor(across);
        const m = Math.floor(along + hash(n, i * 7 + 3) * 5);
        const there = hash(n + i * 53, m + 11);
        if (there < 0.52 && i < 2) continue;
        const f = across - n;
        const edge = Math.min(f, 1 - f) * 25;
        const kind = hash(n + 9, m + i * 31);
        // the bright seam of nickel between two blades
        o.t = (kind - 0.5) * 0.34 + smooth(2, 0.6, edge) * 0.42;
        o.h = smooth(0, 2.4, edge) * 1.3;
        const lean = [-0.62, 0.05, 0.6][i]! + (kind - 0.5) * 0.3;
        o.a = lean;
        o.b = (kind - 0.5) * 0.4;
        break;
      }
      o.t += (noise(x / 2.1, y / 2.1) - 0.5) * 0.07;
    },
  };
};

const lacquer: Make = (W, H, layout, side) => {
  const at = heart(W, H, layout, side);
  return {
    calm: 0.3,
    shape: (x, y, o) => {
      // three long waves across the card, wider away from the words
      const far = (x - at.x) / W;
      let best = 99;
      for (let i = 0; i < 4; i++) {
        const mid =
          H * (0.06 + i * 0.3) +
          Math.sin(x / (W * 0.155) + i * 1.9) * H * 0.075 +
          (x / W - 0.5) * H * -0.22;
        const half = H * (0.045 + 0.035 * Math.sin(x / (W * 0.21) + i * 2.4 + 1));
        best = Math.min(best, Math.abs(y - mid) - Math.max(7, half));
      }
      o.t = (noise(x / 2, y / 2) - 0.5) * 0.02 - Math.abs(far) * 0.1;
      if (best < 0) {
        const c = cells(x / 21, y / 21, 0.95, 5);
        const gap = (c.next - c.near) * 21;
        const chip = smooth(1.2, 2.8, gap);
        const grain = fbm(x / 34 + c.id * 40, y / 15 + c.id * 9);
        o.s = chip * (0.72 + 0.28 * c.id) * smooth(0, -3, best);
        o.p = c.id * 0.5 + grain * 1.3 + x / 900;
        o.h = chip * 1.6;
        o.a = (c.id - 0.5) * 0.5;
        o.b = (c.other - 0.5) * 0.3;
        o.t = chip * 0.1;
      }
      const rim = Math.abs(best - 3.2);
      if (rim < 2.6) {
        o.i = smooth(2.6, 1.4, rim);
        o.f = o.i;
        o.h = o.i * 2.6;
      }
    },
  };
};

const window: Make = (W, H, layout, side) => {
  const at = heart(W, H, layout, side);
  const R = Math.min(W, H);
  const rings = [0, 0.1, 0.2, 0.33, 0.47, 0.63, 0.82, 1.05, 1.35, 1.8, 2.6].map((v) => v * R);
  const parts = [6, 6, 12, 12, 24, 24, 24, 36, 36, 48];
  const tints = [2, 1, 3, 1, 5, 2, 1, 4, 2, 3];
  return {
    calm: 0.36,
    shape: (x, y, o) => {
      const dx = x - at.x;
      const dy = y - at.y;
      const r = Math.hypot(dx, dy);
      let ring = 0;
      while (ring < parts.length - 1 && r > rings[ring + 1]!) ring++;
      const n = parts[ring]!;
      const lo = rings[ring]!;
      const hi = rings[ring + 1]!;
      const turn = (Math.atan2(dy, dx) / TAU + 1.25) * n + (ring % 2 ? 0.5 : 0);
      const s = Math.floor(turn);
      const f = turn - s;
      const wide = (r * TAU) / n;
      const mid = (r - lo) / (hi - lo);
      // petals in every other ring: the panes there have a rounded head, and small panes fill the
      // corners
      const bow = ring % 2 === 1 ? Math.sqrt(Math.max(0, 1 - (f * 2 - 1) ** 2)) * 0.42 + 0.56 : 1;
      const edge = Math.min(
        f * wide,
        (1 - f) * wide,
        r - lo,
        hi - r,
        Math.abs(mid - bow) * (hi - lo) * 0.8,
      );
      const head = mid > bow;
      const id = hash((s % n) % (ring < 4 ? 2 : 6), ring * 3 + (head ? 40 : 0));
      // a colour for the ring, now and then its neighbour's
      let c = head ? 1 : tints[ring]!;
      if (!head && (s + ring) % 3 === 0) c = tints[(ring + 3) % tints.length]!;
      const lead = smooth(4.1, 2.9, edge);
      if (lead > 0.5) {
        o.c = 0;
        o.h = Math.sqrt(clamp01(1 - (edge / 4.1) ** 2)) * 4.4;
        o.t = 0.06;
        return;
      }
      o.c = c;
      const seeds = fbm(x / 26 + id * 30, y / 26);
      o.t = (id - 0.5) * 0.3 + (seeds - 0.5) * 0.24;
      o.h = seeds * 3;
      o.s = 0.75 + 0.25 * id;
      o.a = (id - 0.5) * 0.24;
    },
  };
};

const kintsugi: Make = () => ({
  calm: 0.5,
  shape: (x, y, o) => {
    const wx = x + (fbm(x / 90, y / 90) - 0.5) * 62;
    const wy = y + (fbm(x / 90 + 40, y / 90 + 9) - 0.5) * 62;
    const c = cells(wx / 205 + 0.3, wy / 205 + 0.1, 1.05, 23);
    const gap = (c.next - c.near) * 205;
    const width =
      2.2 + noise(x / 46, y / 46) * 6.4 + Math.max(0, noise(x / 130 + 8, y / 130) - 0.6) * 18;
    // each piece is a shell-shaped break: ripples round the point it was struck at, and a tilt of
    // its own
    const ripple = Math.sin((c.near * 205) / (8 + c.id * 7) + c.id * 20);
    o.h = ripple * 0.9 * smooth(0.1, 0.5, c.near);
    o.t = (c.id - 0.5) * 0.12;
    o.a = (c.id - 0.5) * 0.8;
    o.b = (c.other - 0.5) * 0.3;
    if (gap < width + 3) {
      const g = smooth(width, width - 1.4, gap);
      o.i = g;
      o.f = g;
      if (g > 0) {
        o.a = o.b = 0;
        o.h = Math.sqrt(clamp01(1 - (gap / width) ** 2)) * 6 + noise(x / 7, y / 7) * 1.6;
      } else o.h -= smooth(width + 3, width, gap) * 2;
    }
  },
});

const night: Make = (W, H, layout, side) => {
  const at = heart(W, H, layout, side);
  const u =
    (side === 'back' ? backMug(W, H).w * 0.86 : Math.min(W, H) * (layout === 'wide' ? 0.56 : 0.5)) /
    10;
  const P = (x: number, y: number): Pt => [at.x + (x - 5) * u, at.y + (y - 5.6) * u];
  const strokes: Stroke[] = [];
  const draw = (pts: readonly Pt[], big: readonly number[] = []): void => {
    strokes.push(line(pts, 1.25, 1.2));
    pts.forEach(([x, y], i) => {
      const r = big.includes(i) ? 6.2 : 3.6;
      strokes.push(dot(x, y, r, r * 0.9));
      // a star's ring on the map
      if (big.includes(i)) {
        const ring: Pt[] = [];
        for (let a = 0; a <= 24; a++)
          ring.push([x + Math.cos((a / 24) * TAU) * 12, y + Math.sin((a / 24) * TAU) * 12]);
        strokes.push(line(ring, 0.8, 0.8));
      }
    });
  };
  draw(
    [
      P(1.6, 4),
      P(2.1, 7.8),
      P(3.2, 9.6),
      P(5.6, 9.7),
      P(6.8, 7.9),
      P(7.4, 4),
      P(4.6, 4.5),
      P(1.6, 4),
    ],
    [0, 5],
  );
  draw([P(7.3, 4.9), P(9.2, 5), P(9.4, 6.6), P(7, 7.4)], [2]);
  draw([P(3.1, 3.2), P(2.7, 1.9), P(3.5, 0.9), P(3.2, -0.4)], [3]);
  draw([P(5.4, 3.3), P(5.9, 2), P(5.2, 0.8), P(5.8, -0.7)], []);
  // the circles of the map: the sky's own grid
  for (const [r, thick] of [
    [6.6, 0.7],
    [9.2, 0.9],
    [12.4, 0.7],
  ] as const) {
    const ring: Pt[] = [];
    for (let a = 0; a <= 120; a++)
      ring.push([
        at.x + Math.cos((a / 120) * TAU) * r * u,
        at.y + Math.sin((a / 120) * TAU) * r * u,
      ]);
    strokes.push(line(ring, thick, 0.7));
  }
  for (let a = 0; a < 48; a++) {
    const t = (a / 48) * TAU;
    const r = a % 4 === 0 ? 0.42 : 0.2;
    strokes.push(
      line(
        [
          [at.x + Math.cos(t) * 9.2 * u, at.y + Math.sin(t) * 9.2 * u],
          [at.x + Math.cos(t) * (9.2 - r) * u, at.y + Math.sin(t) * (9.2 - r) * u],
        ],
        0.8,
        0.7,
      ),
    );
  }
  return {
    calm: 0.5,
    strokes,
    shape: (x, y, o) => {
      // the river of the sky, corner to corner, where the flakes lie thickest
      const across = (x / W - 0.5) * 0.75 + (y / H - 0.5) + (fbm(x / 260, y / 260) - 0.5) * 0.5;
      const river = Math.exp(-across * across * 13);
      const cloud = fbm(x / 120 + 3, y / 120);
      o.t = river * cloud * 0.26;
      o.i = river * smooth(0.45, 0.8, cloud) * 0.16;
      const gx = x / 5.2;
      const gy = y / 5.2;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      const there = hash(cx * 3 + (cy >> 8), cy * 7 + (cx >> 8) * 13);
      if (there < 0.2 + river * 0.5) {
        const px = hash(cx + 77, cy + 5);
        const py = hash(cy + 41, cx + 9);
        const size = 0.16 + 0.26 * hash(cx + 13, cy + 200);
        const d = Math.hypot(gx - cx - 0.3 - px * 0.4, gy - cy - 0.3 - py * 0.4);
        if (d < size) {
          const m = 1 - d / size;
          // a flake is a tiny mirror: it shows only from the one side it leans to
          o.s = m > 0.25 ? 1 : m * 4;
          o.p = hash(cx + 160, cy + 88);
          o.t += 0.05;
        }
      }
    },
  };
};

/** Crystal: a clear slab cut like a stone seen from above, about the mug that floats inside it */
const crystal: Make = (W, H, layout, side) => {
  const at = heart(W, H, layout, side);
  const R = Math.min(W, H) * (layout === 'wide' ? 0.44 : 0.4);
  return {
    calm: 0.44,
    shape: (x, y, o) => {
      const dx = x - at.x;
      const dy = y - at.y;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx) / TAU + 1;
      const n = 16;
      const wedge = (r > R ? a * n : a * n + 0.5) % 1;
      const s = Math.floor(r > R ? a * n : a * n + 0.5) % n;
      // the table is a flat polygon
      const out = r * Math.cos((Math.abs(wedge - 0.5) * TAU) / n);
      let lean: number;
      let edge: number;
      let dir = ((s + 0.5) / n) * TAU;
      if (out < R * 0.8) {
        lean = 0;
        edge = R * 0.8 - out;
        dir = 0;
      } else {
        const zone = Math.floor(Math.log2(out / (R * 0.8)) * 1.7);
        const low = R * 0.8 * Math.pow(2, zone / 1.7);
        const high = R * 0.8 * Math.pow(2, (zone + 1) / 1.7);
        // two triangles to a facet
        const t = (out - low) / (high - low);
        const f = Math.abs(wedge - 0.5) * 2;
        const upper = t > f;
        const half = wedge > 0.5 ? 1 : -1;
        dir += upper ? 0 : (half * TAU) / n / 1.4;
        lean = 0.35 + 0.3 * hash(zone + 4, s) + (upper ? 0.14 : 0);
        const wide = (r * TAU) / n;
        edge = Math.min(
          Math.abs(t - f) * (high - low) * 0.75,
          (1 - f) * wide * 0.5,
          upper ? high - out : out - low,
        );
        if (!upper) edge = Math.min(edge, f * wide * 0.5 + 3);
        o.t = (hash(s * 3 + zone * 11, upper ? 3 : half + 5) - 0.72) * 0.5;
      }
      // (the frame's sign: a facet falls away from the middle)
      const phase = hash(s, 3) * 0.6;
      o.a = Math.cos(dir) * lean;
      o.b = Math.sin(dir) * lean;
      const cut = smooth(2.6, 0.9, edge);
      o.h = -cut * 1.4;
      o.t += cut * 0.5;
      // fire: the light splits into its colours along the cuts
      o.s = smooth(8, 1.5, edge) * 0.8 + (lean > 0.55 ? 0.1 : 0);
      o.p = edge / 24 + phase + r / 900;
    },
  };
};

export const BEYOND: readonly Make[] = [meteorite, lacquer, window, kintsugi, night, crystal];
