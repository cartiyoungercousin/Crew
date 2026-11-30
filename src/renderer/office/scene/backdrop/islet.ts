import type { Poly, Rect, Vec2 } from './zoneGeometry';
import { containsPoint, polysOverlap } from './zoneGeometry';
import { clamp, hash01, lerp } from './rng';

// The art's own canvas, in design px (the painter draws it at twice this), y down.
export const ISLET_W = 280;
export const ISLET_H = 220;
export const ISLET_SCALE = 1.4;

export const ART = {
  grass: { cx: 132, cy: 74, rx: 120, ry: 36 },
  pond: { cx: 98, cy: 82, rx: 50, ry: 15 },
  stream: [
    [146, 87],
    [170, 91],
    [198, 89],
    [226, 96],
  ] as readonly (readonly [number, number])[],
  lip: { x: 230, y: 95 },
  fallBottom: 204,
  fallWidth: 17,
  pool: { cx: 232, cy: 206, rx: 30, ry: 7 },
  chimney: { x: 152, y: 22 },
  flag: { x: 138, y: 6 },
  window: { x: 128, y: 44 },
  // Tree feet (where the trunk meets the grass) and which tile they are.
  trees: [
    { x: 46, y: 72, kind: 'a' },
    { x: 192, y: 58, kind: 'b' },
    { x: 78, y: 54, kind: 'b' },
  ] as readonly { x: number; y: number; kind: 'a' | 'b' }[],
} as const;

export const ISLET_RECTS = {
  body: { x: 4, y: 4, w: 560, h: 440 },
  'tree-a-spring': { x: 4, y: 452, w: 120, h: 152 },
  'tree-a-summer': { x: 128, y: 452, w: 120, h: 152 },
  'tree-a-autumn': { x: 252, y: 452, w: 120, h: 152 },
  'tree-a-winter': { x: 376, y: 452, w: 120, h: 152 },
  'tree-b-spring': { x: 4, y: 612, w: 92, h: 116 },
  'tree-b-summer': { x: 100, y: 612, w: 92, h: 116 },
  'tree-b-autumn': { x: 196, y: 612, w: 92, h: 116 },
  'tree-b-winter': { x: 292, y: 612, w: 92, h: 116 },
  'flag-0': { x: 4, y: 736, w: 32, h: 20 },
  'flag-1': { x: 40, y: 736, w: 32, h: 20 },
  'flag-2': { x: 76, y: 736, w: 32, h: 20 },
  mist: { x: 120, y: 736, w: 96, h: 68 },
  glint: { x: 224, y: 736, w: 32, h: 32 },
  snow: { x: 4, y: 812, w: 560, h: 168 },
  'snow-roof': { x: 400, y: 736, w: 104, h: 60 },
  // the small life that flies by (life.ts): two wing frames each, white masks painted in the
  // critter's colour
  'butterfly-0': { x: 510, y: 452, w: 40, h: 28 },
  'butterfly-1': { x: 556, y: 452, w: 40, h: 28 },
  'bat-0': { x: 510, y: 490, w: 48, h: 28 },
  'bat-1': { x: 564, y: 490, w: 48, h: 28 },
  'dragonfly-0': { x: 510, y: 528, w: 56, h: 28 },
  'dragonfly-1': { x: 572, y: 528, w: 56, h: 28 },
} as const;
export type IsletTileName = keyof typeof ISLET_RECTS;

export const ISLET_ATLAS = { w: 640, h: 1024 } as const;

export interface IsletPlacement {
  // the islet's rectangle in window px NOW (it follows the camera).
  rect: Rect;
  scale: number;
  // The islet mirrored (its waterfall on the left)?
  flip: boolean;
  /** where it was fitted (the home view) and at what scale: the zones it holds are cut from this */
  home: Rect;
  homeScale: number;
  // How much of the catalog's scenes it would block (0..1) and how much of it the window shows at
  // home (0..1).
  blocked: number;
  visible: number;
  crossed: number;
  score: number;
  held: boolean;
}

export interface IsletFitInput {
  width: number;
  height: number;
  top: number;
  /** the room as the home camera sees it (floor, plinth and back walls): the islet stays off it */
  silhouette: readonly Vec2[];
  scale: number;
  zonesByStage: Readonly<Record<string, readonly (readonly Poly[])[]>>;
  avoid?: readonly Rect[];
  keepClear?: readonly Rect[];
  // The lanes' ribbons on the window (`ribbonPolys`): the picture keeps off them where it can.
  ribbons?: readonly Poly[];
}

export function hudChipCorner(width: number, top: number): Rect {
  return { x0: 0, y0: top, x1: Math.min(width * 0.3, 400), y1: top + 92 };
}

export const MIN_WINDOW: Readonly<[number, number]> = [640, 460];
export const MAX_BLOCKED_STAGE = 0.45;
export const MAX_BLOCKED_ALL = 0.3;
export const MAX_BEHIND_ROOM = 0.1;
export const MAX_TUCKED = 0.3;
export const ROOM_GAP = 14;
export const SIZE_STEPS: readonly number[] = [1, 0.9, 0.8, 0.7, 0.62, 0.55];
export const MIN_ISLET_PX = 150;

const SHAPE: readonly Vec2[] = [
  { x: 14, y: 50 },
  { x: 24, y: 4 },
  { x: 220, y: 4 },
  { x: 252, y: 66 },
  { x: 252, y: 96 },
  { x: 263, y: 206 },
  { x: 263, y: 216 },
  { x: 130, y: 216 },
  { x: 12, y: 80 },
];

function insidePolygon(poly: readonly Vec2[], p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

// Points inside the picture (design px), on a grid, sampled once: what the room's edge is tested
// against.
const SHAPE_POINTS: readonly Vec2[] = (() => {
  const pts: Vec2[] = [];
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < 15; i++) {
      const p = { x: ((i + 0.5) / 15) * ISLET_W, y: ((j + 0.5) / 12) * ISLET_H };
      if (insidePolygon(SHAPE, p)) pts.push(p);
    }
  return pts;
})();

const KEY_POINTS: readonly Vec2[] = [
  { x: ART.lip.x, y: ART.lip.y },
  { x: ART.lip.x, y: 150 },
  { x: ART.pool.cx, y: ART.pool.cy },
  { x: ART.pond.cx, y: ART.pond.cy },
  { x: 132, y: 40 },
];

function artPoint(rect: Rect, scale: number, flip: boolean, p: Vec2): Vec2 {
  return { x: rect.x0 + (flip ? ISLET_W - p.x : p.x) * scale, y: rect.y0 + p.y * scale };
}

function rectPoly(r: Rect): Poly {
  return [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x1, y: r.y1 },
    { x: r.x0, y: r.y1 },
  ];
}

/** the share of a rectangle's area that lies inside the room's silhouette (sampled on a grid) */
export function behindRoom(r: Rect, silhouette: readonly Vec2[]): number {
  if (silhouette.length < 3) return 0;
  let inside = 0;
  const n = 7;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const p = { x: lerp(r.x0, r.x1, (i + 0.5) / n), y: lerp(r.y0, r.y1, (j + 0.5) / n) };
      if (containsPoint(silhouette, p, 6)) inside++;
    }
  return inside / (n * n);
}

/** The share of a rectangle that is on the window below the toolbar */
export function onWindow(r: Rect, width: number, top: number, height: number): number {
  const w = Math.min(r.x1, width) - Math.max(r.x0, 0);
  const h = Math.min(r.y1, height) - Math.max(r.y0, top);
  return w > 0 && h > 0 ? (w * h) / ((r.x1 - r.x0) * (r.y1 - r.y0)) : 0;
}

export function ribbonPolys(
  lanes: Readonly<
    Record<
      string,
      {
        ax: number;
        az: number;
        bx: number;
        bz: number;
        y: number;
        width: number;
        dx: number;
        dz: number;
      }
    >
  >,
  defs: Readonly<Record<string, { color?: string; disc?: boolean }>>,
  project: (x: number, y: number, z: number) => Vec2,
): Poly[] {
  const polys: Poly[] = [];
  for (const [stage, l] of Object.entries(lanes)) {
    const def = defs[stage];
    if (!def?.color || l.width <= 0) continue;
    const hw = l.width / 2;
    if (def.disc) {
      const cx = (l.ax + l.bx) / 2;
      const cz = (l.az + l.bz) / 2;
      const ring: Vec2[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ring.push(project(cx + Math.cos(a) * hw, l.y, cz + Math.sin(a) * hw));
      }
      polys.push(ring);
    } else {
      // (the lane's run is longer than what the window shows: the strip goes on past both ends)
      const px = -l.dz * hw;
      const pz = l.dx * hw;
      polys.push([
        project(l.ax + px, l.y, l.az + pz),
        project(l.bx + px, l.y, l.bz + pz),
        project(l.bx - px, l.y, l.bz - pz),
        project(l.ax - px, l.y, l.az - pz),
      ]);
    }
  }
  return polys;
}

function shapeCrossed(
  ribbons: readonly Poly[],
  rect: Rect,
  scale: number,
  flip: boolean,
  every = 1,
): number {
  if (ribbons.length === 0) return 0;
  let under = 0;
  let n = 0;
  for (let i = 0; i < SHAPE_POINTS.length; i += every) {
    n++;
    const p = artPoint(rect, scale, flip, SHAPE_POINTS[i]!);
    if (ribbons.some((poly) => containsPoint(poly, p, 8))) under++;
  }
  return n ? under / n : 0;
}

function keysCrossed(ribbons: readonly Poly[], rect: Rect, scale: number, flip: boolean): number {
  if (ribbons.length === 0) return 0;
  let under = 0;
  for (const k of KEY_POINTS) {
    const p = artPoint(rect, scale, flip, k);
    if (ribbons.some((poly) => containsPoint(poly, p, 8))) under++;
  }
  return under / KEY_POINTS.length;
}

interface PreparedZones {
  zones: readonly Poly[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function prepareZones(zonesByStage: IsletFitInput['zonesByStage']): PreparedZones[][] {
  return Object.values(zonesByStage)
    .filter((list) => list.length > 0)
    .map((list) =>
      list.map((zones) => {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const poly of zones)
          for (const p of poly) {
            x0 = Math.min(x0, p.x);
            y0 = Math.min(y0, p.y);
            x1 = Math.max(x1, p.x);
            y1 = Math.max(y1, p.y);
          }
        return { zones, x0, y0, x1, y1 };
      }),
    );
}

// What a rectangle on the window would block
function blocking(
  rect: Rect,
  prepared: readonly (readonly PreparedZones[])[],
): { all: number; worst: number } {
  let poly: Poly | null = null;
  let hits = 0;
  let total = 0;
  let worst = 0;
  for (const list of prepared) {
    let hit = 0;
    for (const z of list) {
      if (z.x1 < rect.x0 || z.x0 > rect.x1 || z.y1 < rect.y0 || z.y0 > rect.y1) continue;
      poly ??= rectPoly(rect);
      if (polysOverlap(z.zones, [poly])) hit++;
    }
    hits += hit;
    total += list.length;
    worst = Math.max(worst, hit / list.length);
  }
  return { all: total ? hits / total : 0, worst };
}

export function shapeBehind(
  sil: readonly Vec2[],
  rect: Rect,
  scale: number,
  flip: boolean,
  every = 1,
): number {
  if (sil.length < 3) return 0;
  let inside = 0;
  let n = 0;
  for (let i = 0; i < SHAPE_POINTS.length; i += every) {
    n++;
    if (containsPoint(sil, artPoint(rect, scale, flip, SHAPE_POINTS[i]!), ROOM_GAP)) inside++;
  }
  return n ? inside / n : 0;
}

export function keysClear(sil: readonly Vec2[], rect: Rect, scale: number, flip: boolean): boolean {
  if (sil.length < 3) return true;
  return KEY_POINTS.every(
    (p) => !containsPoint(sil, artPoint(rect, scale, flip, p), ROOM_GAP * 0.6),
  );
}

function touches(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

export function fitIslet(input: IsletFitInput): IsletPlacement {
  return fitIsletOptions(input)[0]!;
}

export function fitIsletOptions(input: IsletFitInput): IsletPlacement[] {
  const { width: W, height: H, top, silhouette: sil, scale } = input;
  const prepared = prepareZones(input.zonesByStage);
  const avoid = input.avoid ?? [];
  const keepClear = input.keepClear ?? [];
  const pad = 10;
  const yMin = top + 14;
  interface Pick {
    rect: Rect;
    scale: number;
    flip: boolean;
    behind: number;
    crossed: number;
    blocked: { all: number; worst: number };
    score: number;
  }
  const ribbons = input.ribbons ?? [];
  const search = (avoidList: readonly Rect[]): Pick[] => {
    // the best place in each half of the window, at each of the sizes: the planner picks among them
    const bestBy: (Pick | null)[] = Array.from({ length: SIZE_STEPS.length * 2 }, () => null);
    if (W < MIN_WINDOW[0] || H < MIN_WINDOW[1]) return [];
    for (const [mi, m] of SIZE_STEPS.entries()) {
      const s = scale * m;
      const w = ISLET_W * s;
      const h = ISLET_H * s;
      if (w < MIN_ISLET_PX) break;
      if (W - 2 * pad < w || H - yMin - pad < h) continue;
      const step = clamp(w / 7, 18, 44);
      for (let y = yMin; y <= H - pad - h + 0.5; y += step)
        for (let x = pad; x <= W - pad - w + 0.5; x += step) {
          const rect: Rect = { x0: x, y0: y, x1: x + w, y1: y + h };
          const cx = x + w / 2;
          const cy = y + h / 2;
          // (most of the window is the room: one test rules those out)
          if (sil.length >= 3 && containsPoint(sil, { x: cx, y: cy }, 0)) continue;
          if (keepClear.some((a) => touches(a, rect)) || avoidList.some((a) => touches(a, rect)))
            continue;
          // the way round that hides less of it behind the room; on a tie the fall on the outer
          // side, away from the room
          let flip = cx < W / 2;
          let behind = shapeBehind(sil, rect, s, flip, 3);
          if (behind > 0) {
            const other = shapeBehind(sil, rect, s, !flip, 3);
            if (other < behind) {
              behind = other;
              flip = !flip;
            }
          }
          if (behind > MAX_TUCKED) continue;
          if (!keysClear(sil, rect, s, flip)) continue;
          const crossed = shapeCrossed(ribbons, rect, s, flip, 3);
          const keyCrossed = keysCrossed(ribbons, rect, s, flip);
          const b = blocking(rect, prepared);
          const held =
            behind <= MAX_BEHIND_ROOM && b.worst <= MAX_BLOCKED_STAGE && b.all <= MAX_BLOCKED_ALL;
          const edge = Math.min(cx, W - cx, cy - top, H - cy) / Math.max(W, H);
          const score =
            m * 2 -
            behind * 5 -
            crossed * 0.8 -
            keyCrossed * 0.8 -
            b.all * 0.6 -
            b.worst * 0.3 -
            ((cy - top) / (H - top)) * 0.7 +
            edge * 0.4 +
            (held ? 0.25 : 0);
          const slot = (cx < W / 2 ? 0 : 1) * SIZE_STEPS.length + mi;
          const cur = bestBy[slot];
          if (!cur || score > cur.score)
            bestBy[slot] = { rect, scale: s, flip, behind, crossed, blocked: b, score };
        }
    }
    return bestBy.filter((p): p is Pick => p !== null).sort((a, b) => b.score - a.score);
  };
  // (the moon is kept clear where there is room to
  const found = search(avoid);
  const picks = found.length > 0 ? found : search([]);
  if (picks.length > 0)
    return picks.map((best) => {
      const exact = shapeBehind(sil, best.rect, best.scale, best.flip);
      const held =
        exact <= MAX_BEHIND_ROOM &&
        best.blocked.worst <= MAX_BLOCKED_STAGE &&
        best.blocked.all <= MAX_BLOCKED_ALL;
      return {
        rect: { ...best.rect },
        scale: best.scale,
        flip: best.flip,
        home: best.rect,
        homeScale: best.scale,
        blocked: best.blocked.all,
        visible: onWindow(best.rect, W, top, H),
        crossed: shapeCrossed(ribbons, best.rect, best.scale, best.flip),
        score: best.score,
        held,
      };
    });
  const w = ISLET_W * scale;
  const h = ISLET_H * scale;
  const xs = sil.map((p) => p.x);
  const left = xs.length ? Math.min(...xs) : 0;
  const right = xs.length ? Math.max(...xs) : W;
  const options: { rect: Rect; left: boolean; b: { all: number; worst: number }; score: number }[] =
    [];
  for (const isLeft of [true, false])
    for (const [di, gap] of [0.1, 0.55, 1.1, 1.7].entries())
      for (const [yi, fy] of [0.18, 0.34, 0.52, 0.7].entries()) {
        const x0 = isLeft ? left - w - 12 - gap * w : right + 12 + gap * w;
        const rect: Rect = {
          x0,
          y0: top + (H - top) * fy,
          x1: x0 + w,
          y1: top + (H - top) * fy + h,
        };
        if (behindRoom(rect, sil) > 0.05) continue;
        if (keepClear.some((q) => touches(q, rect)) || avoid.some((q) => touches(q, rect)))
          continue;
        const bl = blocking(rect, prepared);
        const score =
          onWindow(rect, W, top, H) * 1.2 -
          bl.all * 3 -
          bl.worst * 1.5 -
          di * 0.08 -
          yi * 0.01 +
          (isLeft ? 0.001 : 0);
        options.push({ rect, left: isLeft, b: bl, score });
      }
  const pick = options.sort((x, y) => y.score - x.score)[0];
  if (!pick) {
    // (nothing is clear of the room: far to the left, the simplest place that always exists)
    const rect: Rect = {
      x0: left - w * 2,
      y0: top + (H - top) * 0.3,
      x1: left - w,
      y1: top + (H - top) * 0.3 + h,
    };
    return [
      {
        rect: { ...rect },
        scale,
        flip: true,
        home: rect,
        homeScale: scale,
        blocked: blocking(rect, prepared).all,
        visible: onWindow(rect, W, top, H),
        crossed: 0,
        score: -10,
        held: false,
      },
    ];
  }
  return [
    {
      rect: { ...pick.rect },
      scale,
      flip: pick.left,
      home: pick.rect,
      homeScale: scale,
      blocked: pick.b.all,
      visible: onWindow(pick.rect, W, top, H),
      crossed: 0,
      score: pick.score - 10,
      held: false,
    },
  ];
}

// how far around the islet the lanes keep clear of it, px (the pond's disc, the strips of road and
// rail)
export const ISLET_LANE_GAP = 10;

export function inflateRect(r: Rect, by: number): Rect {
  return { x0: r.x0 - by, y0: r.y0 - by, x1: r.x1 + by, y1: r.y1 + by };
}

export function settlePlacement(
  p: IsletPlacement,
  zonesByStage: IsletFitInput['zonesByStage'],
  ribbons: readonly Poly[],
  silhouette: readonly Vec2[],
): IsletPlacement {
  const b = blocking(p.home, prepareZones(zonesByStage));
  const behind = shapeBehind(silhouette, p.home, p.homeScale, p.flip);
  return {
    ...p,
    rect: { ...p.home },
    blocked: b.all,
    crossed: shapeCrossed(ribbons, p.home, p.homeScale, p.flip),
    held:
      p.visible >= 1 &&
      behind <= MAX_BEHIND_ROOM &&
      b.worst <= MAX_BLOCKED_STAGE &&
      b.all <= MAX_BLOCKED_ALL,
  };
}

export function wind(t: number): number {
  return 1 + 0.3 * Math.sin(t * 0.37) + 0.15 * Math.sin(t * 0.91 + 1.3);
}

/** A tree's lean in radians: a gentle sway about its foot, each tree on its own beat */
export function treeSway(t: number, i: number): number {
  return 0.034 * wind(t) * Math.sin(t * (0.9 + 0.17 * i) + i * 2.1);
}

export interface Puff {
  /** Offset from the puff's source in design px, a scale multiplier and an alpha */
  dx: number;
  dy: number;
  scale: number;
  alpha: number;
}

/** A puff of mist rising from the foot of the waterfall: i of n, looping every few seconds */
export function mistPuff(i: number, n: number, t: number, out: Puff): Puff {
  const period = 4.2 + hash01(i, 11) * 2.4;
  const p = (t / period + i / n + hash01(i, 12)) % 1;
  out.dx = (hash01(i, 13) - 0.5) * 46 + Math.sin(t * 0.5 + i) * 3 + p * 10;
  out.dy = -p * (26 + hash01(i, 14) * 16);
  out.scale = 0.55 + p * 0.9;
  out.alpha = Math.sin(Math.PI * p) * (0.42 + hash01(i, 15) * 0.2);
  return out;
}

/** A puff of chimney smoke: it drifts up and to the side with the wind, grows and fades */
export function smokePuff(i: number, n: number, t: number, out: Puff): Puff {
  const p = (t / 6.5 + i / n) % 1;
  out.dx = p * 22 * wind(t * 0.5) + Math.sin(p * 6 + i) * 2.5;
  out.dy = -p * 40;
  out.scale = 0.35 + p * 0.65;
  out.alpha = Math.sin(Math.PI * Math.min(1, p * 1.15)) * 0.5;
  return out;
}

export function glint(i: number, t: number, out: { x: number; y: number; a: number }): void {
  const cycle = 1.8 + hash01(i, 21) * 2.2;
  const p = (t / cycle + hash01(i, 22)) % 1;
  // each pass of the cycle sparkles at a new spot
  const k = Math.floor(t / cycle + hash01(i, 22));
  const onStream = hash01(i, 23) > 0.55;
  if (onStream) {
    const s = ART.stream[Math.floor(hash01(i, 24 + k) * (ART.stream.length - 1))]!;
    out.x = s[0] + (hash01(i, 25 + k) - 0.5) * 14;
    out.y = s[1] + (hash01(i, 26 + k) - 0.5) * 4;
  } else {
    const a = hash01(i, 27 + k) * Math.PI * 2;
    const r = Math.sqrt(hash01(i, 28 + k)) * 0.82;
    out.x = ART.pond.cx + Math.cos(a) * ART.pond.rx * r;
    out.y = ART.pond.cy + Math.sin(a) * ART.pond.ry * r;
  }
  out.a = Math.max(0, Math.sin(Math.PI * p)) ** 3;
}

export function flagFrame(t: number): number {
  return Math.floor(t * (3 + 3 * Math.min(1, wind(t) / 1.3))) % 3;
}

export interface IsletSound {
  kind: 'waterfall' | 'stream';
  level: number;
  pan: number;
}

export function isletSounds(
  placement: IsletPlacement | null,
  width: number,
  top: number,
  height: number,
  alpha: number,
  frozen: number,
): IsletSound[] {
  if (!placement || alpha <= 0.02) return [];
  const r = placement.rect;
  const visW = clamp((Math.min(r.x1, width) - Math.max(r.x0, 0)) / (r.x1 - r.x0), 0, 1);
  const visH = clamp((Math.min(r.y1, height) - Math.max(r.y0, top)) / (r.y1 - r.y0), 0, 1);
  const visible = visW * visH * alpha;
  if (visible <= 0.02) return [];
  // where the water is: the lip (the fall) and the middle of the stream
  const s = placement.scale;
  const fx = (dx: number) => r.x0 + (placement.flip ? ISLET_W - dx : dx) * s;
  const pan = (x: number) => clamp(((x / width) * 2 - 1) * 0.9, -1, 1);
  const thaw = 1 - 0.7 * clamp(frozen, 0, 1);
  return [
    { kind: 'waterfall', level: clamp(0.85 * visible, 0, 1), pan: pan(fx(ART.lip.x)) },
    { kind: 'stream', level: clamp(0.5 * visible * thaw, 0, 1), pan: pan(fx(ART.stream[1]![0])) },
  ];
}
