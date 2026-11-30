import type { CardLayout } from '@shared/wrapped/formats';
import { BEYOND } from './cardFieldRare';
import { SPECIAL } from './cardFieldSpecial';
import {
  TAU,
  backMug,
  clamp01,
  corners,
  curl,
  dot,
  fbm,
  hash,
  line,
  noise,
  smooth,
  type CardFaceSide,
  type Make,
  type Pt,
  type Spot,
  type Stroke,
} from './cardPattern';

export { MUG_ASPECT, backMug, type CardFaceSide } from './cardPattern';

export interface CardField {
  w: number;
  h: number;
  k: number;
  height: Float32Array;
  tone: Float32Array;
  inlay: Float32Array;
  foil: Float32Array;
  // How much of the pattern is left at each point (1, less under the words): the light scales its
  // slopes by this
  quiet: Float32Array;
  lean: Float32Array | null;
  shift: Float32Array | null;
  pane: Int8Array | null;
  // The least `quiet` gets, right under the words.
  calm: number;
}

/** Decaf, pewter: nothing but the skin of a casting */
const pewter: Make = () => ({
  calm: 0.8,
  shape: (x, y, o) => {
    o.h = noise(x / 2.6, y / 2.6) * 0.5 + noise(x / 9, y / 9) * 0.9;
    o.t = (fbm(x / 170, y / 170) - 0.5) * 0.16;
  },
});

const drops: Make = () => ({
  calm: 0.5,
  shape: (x, y, o) => {
    const CW = 74;
    const CH = 178;
    o.h = noise(x / 1.4, y / 90) * 0.55;
    o.t = (noise(x / 2.2, y / 260) - 0.5) * 0.1;
    const col = Math.floor(x / CW);
    const slip = hash(col, 11) * CH;
    const row = Math.floor((y + slip) / CH);
    const size = 9 + hash(col, row + 40) * 13;
    const dx = x - (col + 0.5) * CW - (hash(col, row) - 0.5) * 22;
    const dy = y + slip - (row + 0.74) * CH + hash(row, col) * 16;
    let d: number;
    if (dy > 0) d = Math.hypot(dx, dy) - size;
    else {
      const t = -dy / (size * 2.7);
      d = t > 1 ? 99 : Math.abs(dx) - size * Math.pow(1 - t, 1.25) * (1 + t * 0.35);
    }
    if (d < 1) {
      const inn = clamp01(-d / (size * 0.75));
      o.h -= smooth(0, 1, inn) * size * 0.55 + smooth(1, -2, d) * 1.4;
      o.t -= smooth(1, -2, d) * 0.2;
    } else if (dy < -size * 2.2 && dy > -112 && Math.abs(dx) < 3) {
      const g = (1 - Math.abs(dx) / 3) * (1 + dy / 112);
      o.h -= g * 1.5;
      o.t -= g * 0.14;
    }
  },
});

const rings: Make = (W, H, layout, side) => {
  const mug = backMug(W, H);
  const cx = side === 'back' ? mug.x : W * (layout === 'wide' ? 0.6 : 0.7);
  const cy = side === 'back' ? mug.y : H * (layout === 'wide' ? 0.36 : 0.4);
  return {
    calm: 0.4,
    shape: (x, y, o) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy) + (noise(x / 120, y / 120) - 0.5) * 9;
      const step = 19;
      const ring = r / step;
      const s = Math.sin(ring * TAU);
      const grow = 0.55 + 0.45 * Math.exp(-r / 420);
      o.h = s * 1.75 * grow + noise(x / 60, y / 1.6) * 0.45;
      o.t = s * 0.05 * grow + Math.exp(-(r * r) / 16000) * 0.2;
    },
  };
};

// Americano, blued steel: a map of high ground, cut in steps.
const contours: Make = () => ({
  calm: 0.45,
  shape: (x, y, o) => {
    const f = fbm(x / 300 + 3, y / 300 + 8) * 17;
    const c = f - Math.floor(f);
    const up = smooth(0.8, 1, c);
    o.h = (Math.floor(f) + up) * 3.4 + noise(x / 70, y / 1.5) * 0.3;
    o.t = (Math.floor(f) - 8.5) * 0.024 + smooth(0.82, 0.95, c) * smooth(1, 0.95, c) * 0.3;
    // every fifth line is heavier, as on a real map: bronze is laid into it
    if (Math.floor(f) % 4 === 0) o.i = smooth(0.8, 0.88, c) * smooth(1, 0.94, c) * 0.85;
  },
});

const hammered: Make = (W, H) => ({
  calm: 0.44,
  shape: (x, y, o) => {
    const S = 47;
    const gx = x / S;
    const gy = y / S;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    let best = 9;
    let next = 9;
    let id = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const px = cx + i + 0.15 + hash(cx + i, cy + j) * 0.7;
        const py = cy + j + 0.15 + hash(cy + j + 90, cx + i) * 0.7;
        const d = (gx - px) * (gx - px) + (gy - py) * (gy - py);
        if (d < best) {
          next = best;
          best = d;
          id = hash(cx + i + 31, cy + j + 17);
        } else if (d < next) next = d;
      }
    // where two dents meet the ridge is rolled over, not sharp
    const near = next - best;
    o.h = (best - Math.max(0, 0.2 - near) ** 2 * 1.4) * 27;
    o.t = (id - 0.5) * 0.17;
    const gdx = (x - W * 0.72) / (W * 0.62);
    const gdy = (y - H * 0.3) / (H * 0.62);
    o.f = clamp01(1 - Math.hypot(gdx, gdy)) * 0.9;
  },
});

export function splitLine(
  W: number,
  H: number,
  layout: CardLayout,
  side: CardFaceSide,
): { x: number; y: number; a: number } {
  // on the back the words lie wholly on the copper
  if (side === 'back' && layout === 'wide')
    return { x: W * 0.475, y: H * 0.5, a: Math.atan2(H, -W * 0.05) };
  if (layout === 'wide') return { x: W * 0.595, y: H * 0.5, a: Math.atan2(H, -W * 0.17) };
  return { x: W * 0.64, y: H * 0.5, a: Math.atan2(H, -W * 0.62) };
}

/** Double shot: black steel and copper, met on the diagonal under an engine-turned band */
const split: Make = (W, H, layout, side) => {
  const l = splitLine(W, H, layout, side);
  const ux = Math.cos(l.a);
  const uy = Math.sin(l.a);
  const half = layout === 'wide' ? 38 : 46;
  return {
    calm: 0.36,
    halves: true,
    shape: (x, y, o) => {
      const along = (x - l.x) * ux + (y - l.y) * uy;
      const across = (x - l.x) * uy - (y - l.y) * ux;
      const a = Math.abs(across);
      if (a > half + 5) {
        const copper = across > 0;
        o.i = copper ? 1 : 0;
        const brush = copper ? noise(across / 1.5, along / 130) : noise(along / 1.5, across / 130);
        o.h = brush * 0.6;
        o.t = (brush - 0.5) * 0.08;
        return;
      }
      if (a > half) {
        // the two beads that hold the band
        const e = 1 - Math.abs(a - half - 2.5) / 2.5;
        o.h = 3 + e * 3.4;
        o.i = 1;
        o.f = 1;
        return;
      }
      let ridge = 0;
      for (let i = 0; i < 7; i++) {
        const p = along / 27 + (i * Math.PI) / 7;
        const wave = Math.sin(p) * (half - 5);
        const slope = (Math.cos(p) * (half - 5)) / 27;
        const d = Math.abs(across - wave) / Math.sqrt(1 + slope * slope);
        if (d < 2) ridge = Math.max(ridge, 1 - d / 2);
      }
      o.h = ridge * 2.4;
      o.i = smooth(0.1, 0.5, ridge);
      o.f = o.i;
      o.t = -0.1;
    },
  };
};

const sunburst: Make = (W, H, layout) => {
  const cx = W * 0.5;
  const cy = layout === 'wide' ? H * 1.06 : H * 1.02;
  const n = layout === 'wide' ? 56 : 64;
  return {
    calm: 0.36,
    shape: (x, y, o) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const a = (Math.atan2(dx, -dy) / TAU) * n + 0.5;
      const sector = Math.floor(a);
      const f = a - sector;
      const wide = (r * TAU) / n;
      const edge = Math.min(f, 1 - f) * wide;
      const odd = (sector & 1) === 0;
      // every other ray is a roof that catches the lamp on one side only; the ones between are flat
      // and satin
      o.h = odd ? (0.5 - Math.abs(f - 0.5)) * wide * 0.36 : noise(x / 1.6, y / 60) * 0.5;
      o.t = odd ? 0.05 : -0.09;
      if (edge < 1.9) {
        o.i = smooth(1.9, 0.9, edge);
        o.h -= o.i * 1.2;
      }
      o.f = odd ? 0.8 : 0.15;
      // the fan's foot
      const foot = H * 0.17;
      if (r < foot * 2.1) {
        const c = Math.abs(((r + 500) % foot) - foot / 2);
        if (c < 2.6) o.i = Math.max(o.i, smooth(2.6, 1.6, c));
      }
    },
  };
};

const CUP: Readonly<Record<CardLayout, { x: number; y: number; r: number }>> = {
  wide: { x: 0.835, y: 0.4, r: 0.45 },
  tall: { x: 0.8, y: 0.2, r: 0.235 },
  story: { x: 0.74, y: 0.17, r: 0.165 },
  square: { x: 0.8, y: 0.25, r: 0.27 },
};

const rosetta: Make = (W, H, layout, face) => {
  const cup = CUP[layout];
  const back = face === 'back' && layout !== 'wide';
  const cx = W * (back ? 0.5 : cup.x);
  const cy = H * (back ? 0.72 : cup.y);
  const R = H * (back ? 0.24 : cup.r);
  const lean = 0.42;
  const c = Math.cos(lean);
  const s = Math.sin(lean);
  return {
    calm: 0.5,
    shape: (x, y, o) => {
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      const r = Math.hypot(dx, dy);
      o.t = (fbm(x / 210, y / 210) - 0.5) * 0.05;
      o.f = 0.5;
      if (r > 1) {
        // the glaze: soft rings, fading out from the cup
        const far = r - 1;
        if (far < 0.16) {
          // the rim of the cup, a round bead with rose gold on its crest
          const m = Math.abs(far - 0.08) / 0.08;
          o.h = Math.sqrt(1 - m * m) * 15;
          o.i = smooth(0.42, 0.3, m);
          o.f = 0.5;
          return;
        }
        o.h = Math.sin(far * 26) * 1.9 * Math.exp(-far * 1.1);
        o.f = 0.5 + 0.2 * Math.sin(far * 26);
        return;
      }
      // the coffee: latte brown, darker towards the wall where the crema gathers
      const u = dx * c + dy * s;
      const v = -dx * s + dy * c;
      const t = (v / 0.88 + 1) / 2; // 0 at the heart on top, 1 at the foot
      const crema = 0.34 + 0.34 * smooth(0.72, 1, r) + (fbm(x / 24, y / 24) - 0.5) * 0.16;
      let foam = 0;
      const a = Math.abs(u);
      if (t > 0 && t < 1) {
        const wide = 0.7 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.6);
        const side = a / Math.max(0.02, wide);
        // seven leaves, each a wide crescent hanging from the stem with its tips drawn up
        const p = t * 7.2 + side * side * 1.5 - 0.35;
        const wave = 0.5 - 0.5 * Math.cos(p * TAU);
        const tip = 0.8 + 0.26 * wave;
        foam = smooth(0.24, 0.5, wave) * smooth(tip, tip - 0.07, side) * smooth(0.0, 0.03, a);
        // the heart that ends the pour
        const hx = a / 0.3;
        const hy = (t - 0.115) / 0.115;
        const heart = hx * hx + (hy + 0.45 * Math.sqrt(hx)) ** 2 * 0.8;
        foam = Math.max(foam * smooth(0.17, 0.215, t), smooth(1.05, 0.9, heart));
      }
      o.i = crema * (1 - foam);
      o.t += foam * 0.5;
      o.h = foam * 6 - 4 * smooth(0.93, 1, r);
      o.f = 0.12 + foam * 0.6;
    },
  };
};

const flinque: Make = (W, H, layout, side) => {
  const mug = backMug(W, H);
  const cx = side === 'back' ? mug.x : W * (layout === 'wide' ? 0.6 : 0.62);
  const cy = side === 'back' ? mug.y : H * (layout === 'wide' ? 0.4 : 0.42);
  const one: Stroke[] = [];
  const reach = layout === 'wide' ? 250 : 270;
  // a vine along the border: one waving stem, and in each bend a curl with a bead at its heart
  const vine = (along: (d: number, off: number) => Pt): void => {
    const P = 27;
    const mid = 33;
    const stem: Pt[] = [];
    const last = Math.round((reach - 44) / P) * P;
    for (let d = 0; d <= last; d += 3)
      stem.push(along(44 + d, mid + Math.sin((d / P) * Math.PI) * 10.5));
    one.push(line(stem, 1.7, 2.8));
    for (let i = 0; i * P < last; i++) {
      const up = i % 2 === 0 ? 1 : -1;
      const cx = 44 + (i + 0.5) * P;
      const pts = curl(10.5, (up * Math.PI) / 2, up === 1 ? -1 : 1, 1.45);
      one.push(
        line(
          pts.map(([a, b]) => along(cx + a, mid + b)),
          1.35,
          2.6,
        ),
      );
      const [bx, by] = along(cx, mid);
      one.push(dot(bx, by, 2.5, 3.6));
      const [lx, ly] = along(cx + 6, mid + up * 15);
      one.push(dot(lx, ly, 1.8, 2.4));
    }
  };
  vine((d, off) => [d, off]);
  vine((d, off) => [off, d]);
  // the corner: two curls back to back on a boss
  for (const turn of [1, -1] as const)
    one.push(
      line(
        curl(12, Math.PI * 0.25, turn, 1.3).map(([a, b]) => [33 + a, 33 + b] as const),
        1.8,
        3.2,
      ),
    );
  one.push(dot(33, 33, 4.4, 5));
  return {
    calm: 0.42,
    strokes: corners(W, H, one),
    shape: (x, y, o) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      // the engine works in rings: at each gold line the waves double, so they stay fine all the
      // way out
      const zone = Math.max(0, Math.floor(Math.log2(Math.max(1, r / 92))) + 1);
      const n = 44 * Math.pow(2, zone);
      const start = zone === 0 ? 0 : 92 * Math.pow(2, zone - 1);
      const a = Math.atan2(dy, dx) + (Math.sin(r / 15) * 0.42 * TAU) / n;
      const ray = Math.sin(a * n);
      const near = smooth(6, 40, r);
      o.h = ray * Math.min(2.2, (r / n) * 0.62) * near;
      o.t = ray * 0.05 * near + Math.exp(-(r * r) / 60000) * 0.2 - smooth(300, 760, r) * 0.2;
      o.f = clamp01(ray) * 0.1 * near;
      const gold = zone === 0 ? 9 : Math.abs(r - start);
      if (gold < 2) {
        o.i = smooth(2, 1.1, gold);
        o.f = o.i;
        o.h += o.i * 1.8;
      }
    },
  };
};

export const SEAL: Readonly<Record<CardLayout, { x: number; y: number; r: number }>> = {
  wide: { x: 0.6, y: 0.4, r: 0.36 },
  tall: { x: 0.66, y: 0.42, r: 0.27 },
  story: { x: 0.64, y: 0.44, r: 0.2 },
  square: { x: 0.66, y: 0.42, r: 0.32 },
};

const damascus: Make = (W, H, layout, side) => {
  const at = SEAL[layout];
  const mug = backMug(W, H);
  const cx = side === 'back' ? mug.x : W * at.x;
  const cy = side === 'back' ? mug.y : H * at.y;
  const R = side === 'back' ? mug.w * 0.66 : H * at.r;
  const strokes: Stroke[] = [];
  // the seal: one long line around a rose engine, three times
  for (const [radius, depth, petals, turns] of [
    [0.8, 0.2, 17, 1],
    [0.52, 0.17, 13, 1],
    [0.25, 0.13, 7, 1],
    [0.09, 0.05, 5, 1],
  ] as const) {
    for (let ring = 0; ring < 5; ring++) {
      const pts: Pt[] = [];
      const steps = 420 * turns;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * TAU * turns;
        const r = R * (radius + depth * Math.sin(a * petals + (ring * TAU) / 5) * 0.9);
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      strokes.push({ pts, r: 1.5, height: 1.5, inlay: 0, foil: 1 });
    }
  }
  // the branch: a stem along the border with pairs of leaves, and cherries at the joints
  const one: Stroke[] = [];
  const branch = (along: (d: number, off: number) => Pt, length: number): void => {
    const stem: Pt[] = [];
    for (let d = 24; d <= length; d += 5) stem.push(along(d, 33 + Math.sin(d / 23) * 3));
    one.push(line(stem, 1.7, 2.4, 0));
    for (let d = 52, i = 0; d < length - 10; d += 31, i++) {
      const size = 27 * (1 - (d / length) * 0.45);
      for (const side of [-1, 1] as const) {
        const off = 33 + Math.sin(d / 23) * 3;
        const leaf: Pt[] = [];
        const back: Pt[] = [];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          const belly = Math.sin(Math.PI * t) * size * 0.2;
          const lx = d + t * size;
          const ly = off + side * (t * size * 0.42);
          leaf.push(along(lx - belly * 0.4, ly + side * belly));
          back.push(along(lx + belly * 0.4, ly - side * belly));
        }
        one.push(line(leaf, 1.25, 2.2, 0), line(back, 1.25, 2.2, 0));
        one.push(
          line([along(d, off), along(d + size * 0.85, off + side * size * 0.36)], 0.8, 1.4, 0),
        );
      }
      if (i % 2 === 0) {
        const [bx, by] = along(d - 3, 33 + Math.sin(d / 23) * 3 + 7);
        one.push(dot(bx, by, 4.2, 5, 0));
      }
    }
  };
  const long = layout === 'wide' ? 300 : 330;
  branch((d, off) => [d, off], long);
  branch((d, off) => [off, d], layout === 'wide' ? 215 : 330);
  strokes.push(...corners(W, H, one));
  return {
    calm: 0.4,
    strokes,
    shape: (x, y, o) => {
      const s =
        (y * 0.95 + x * 0.22) / 15 +
        fbm(x / 230, y / 140) * 17 +
        noise(x / 62 + 5, y / 47) * 2.2 +
        noise(x / 19, y / 15) * 0.4;
      const wave = Math.sin(s * Math.PI);
      const band = smooth(-0.35, 0.35, wave);
      const seam = smooth(0.28, 0.02, Math.abs(wave));
      o.h = band * 1.7;
      o.t = band * 0.15 - 0.12 + seam * 0.12;
      o.f = seam * 0.3 + band * 0.05;
    },
  };
};

export const PATTERNS: readonly Make[] = [
  pewter,
  drops,
  rings,
  contours,
  hammered,
  split,
  sunburst,
  rosetta,
  flinque,
  damascus,
  ...BEYOND,
  ...SPECIAL,
];

export interface Zone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function wordZones(W: number, H: number, layout: CardLayout, side: CardFaceSide): Zone[] {
  if (side === 'back')
    return layout === 'wide'
      ? [{ x0: W * 0.52, y0: H * 0.16, x1: W - 60, y1: H * 0.84 }]
      : [{ x0: 78, y0: H * (H > W ? 0.5 : 0.46), x1: W - 78, y1: H * 0.96 }];
  if (layout === 'wide')
    return [
      { x0: 54, y0: 48, x1: W - 54, y1: 100 },
      { x0: 54, y0: 100, x1: 660, y1: H - 185 },
      { x0: 752, y0: 118, x1: W - 54, y1: H - 185 },
    ];
  if (layout === 'story') return [{ x0: 66, y0: 256, x1: W - 66, y1: H - 252 }];
  return [{ x0: 58, y0: 54, x1: W - 58, y1: H - 52 }];
}

function wordsAt(zones: readonly Zone[], x: number, y: number): number {
  let most = 0;
  for (const z of zones) {
    const dx = Math.max(z.x0 - x, x - z.x1, 0);
    const dy = Math.max(z.y0 - y, y - z.y1, 0);
    const d = dx + dy;
    if (d < 30) most = Math.max(most, 1 - d / 30);
  }
  return most;
}

/** Lay a stroke onto the field: a rounded bead along its points */
function lay(f: CardField, s: Stroke, bead: Float32Array, calm: Float32Array): void {
  const { w, h, k } = f;
  const r = Math.max(s.r * k, 0.6);
  for (let i = 1; i < s.pts.length; i++) {
    const [ax, ay] = [s.pts[i - 1]![0] * k, s.pts[i - 1]![1] * k];
    const [bx, by] = [s.pts[i]![0] * k, s.pts[i]![1] * k];
    const vx = bx - ax;
    const vy = by - ay;
    const len = vx * vx + vy * vy || 1;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r + 1));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = clamp01(((x - ax) * vx + (y - ay) * vy) / len);
        const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
        const cover = clamp01(r + 0.5 - d);
        if (cover <= 0) continue;
        const at = y * w + x;
        const quiet = calm[at]!;
        const dome = Math.sqrt(Math.max(0, 1 - (d / (r + 0.5)) ** 2)) * s.height;
        if (dome > bead[at]!) bead[at] = dome;
        f.inlay[at] = Math.max(f.inlay[at]!, cover * s.inlay * quiet);
        f.foil[at] = Math.max(f.foil[at]!, cover * s.foil * quiet);
      }
  }
}

const FIRST_RICH = 10;

export function* fieldOf(
  index: number,
  W: number,
  H: number,
  layout: CardLayout,
  side: CardFaceSide,
  k: number,
): Generator<void, CardField> {
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const n = w * h;
  const rich = index >= FIRST_RICH;
  const p = PATTERNS[index]!(W, H, layout, side);
  const f: CardField = {
    calm: p.calm,
    w,
    h,
    k,
    height: new Float32Array(n),
    tone: new Float32Array(n),
    inlay: new Float32Array(n),
    foil: new Float32Array(n),
    quiet: new Float32Array(n),
    lean: rich ? new Float32Array(n * 2) : null,
    shift: rich ? new Float32Array(n * 2) : null,
    pane: rich ? new Int8Array(n) : null,
  };
  const { quiet } = f;
  const words = wordZones(W, H, layout, side);
  const zones =
    p.even && side === 'front' && layout === 'wide'
      ? [{ x0: 54, y0: 48, x1: W - 54, y1: H - 60 }]
      : words;
  const o: Spot = { h: 0, t: 0, i: 0, f: 0, a: 0, b: 0, s: 0, p: 0, c: -1 };
  let at = 0;
  for (let j = 0; j < h; j++) {
    const y = (j + 0.5) / k;
    for (let i = 0; i < w; i++, at++) {
      const x = (i + 0.5) / k;
      o.h = o.t = o.i = o.f = o.a = o.b = o.s = o.p = 0;
      o.c = -1;
      p.shape(x, y, o);
      const c = 1 - (1 - p.calm) * wordsAt(zones, x, y);
      quiet[at] = c;
      f.height[at] = o.h;
      f.tone[at] = o.t;
      f.inlay[at] = p.halves ? o.i : o.i * c;
      f.foil[at] = o.f * c;
      if (rich) {
        f.lean![at * 2] = o.a * c;
        f.lean![at * 2 + 1] = o.b * c;
        f.shift![at * 2] = o.s * c;
        f.shift![at * 2 + 1] = o.p;
        f.pane![at] = o.c;
      }
    }
    if (j % 12 === 11) yield;
  }
  if (p.strokes) {
    const bead = new Float32Array(n);
    let since = 0;
    for (const s of p.strokes) {
      lay(f, s, bead, quiet);
      if ((since += s.pts.length) > 260) {
        since = 0;
        yield;
      }
    }
    for (let i = 0; i < n; i++) f.height[i]! += bead[i]!;
    yield;
  }
  return f;
}
