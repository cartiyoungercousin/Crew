// Where the lanes (road, runway, path, pond, rail, the sky) go

import type { LaneDef } from './theme';
import { PLATFORM_STYLE, zoneHalf } from './platform';
import { STAGES, type LaneWorld, type StageId } from './theme';
import type { Rect } from './zoneGeometry';

export interface Vec2 {
  x: number;
  y: number;
}

export interface FitView {
  width: number;
  height: number;
  /** pixels at the top that belong to the toolbar (nothing is placed there) */
  top: number;
  project: (x: number, y: number, z: number) => Vec2;
}

export interface FitRoom {
  width: number;
  depth: number;
  wallHeight: number;
  plinthMargin: number;
  plinthBottom: number;
  outline: readonly { x: number; y: number; z: number }[];
}

// Which margin of the window a lane sits in: beyond the back-right wall, the back-left wall, or the
// front edges.
export type Side = 'far' | 'near' | 'left' | 'right';

// A lane is parallel to a room axis: 'x' runs along the back-right wall, 'z' along the back-left
// one.
type Axis = 'x' | 'z';

export interface PlacedLane {
  stage: StageId;
  side: Side;
  offset: number;
  chord: number;
  world: LaneWorld;
}

const PREFERENCE: Record<StageId, readonly Side[]> = {
  sky: ['far', 'left', 'near'],
  runway: ['far', 'left', 'near'],
  road: ['near', 'left', 'far'],
  path: ['near', 'left', 'far'],
  rail: ['far', 'left', 'near'],
  pond: ['left', 'near', 'far', 'right'],
};
// The order lanes claim space in: the ones that need the longest run come first.
const ORDER: readonly StageId[] = ['sky', 'pond', 'runway', 'road', 'path', 'rail'];
// A lane's run is this many times its visible length, centred on it (actors enter and leave
// unseen).
const RUN = 1.6;
const EXTRA_GAP: Partial<Record<StageId, number>> = { sky: 34 };
const HEADROOM = 56;
/** Gap between lanes, px, and between the room and the first lane */
const GAP = 18;

const OUTWARD: Record<Side, { x: number; z: number }> = {
  far: { x: 0, z: -1 },
  near: { x: 0, z: 1 },
  left: { x: -1, z: 0 },
  right: { x: 1, z: 0 },
};

interface Basis {
  // Screen vector of one world unit along x and z at the lane's height, and the origin of that
  // plane.
  ex: Vec2;
  ez: Vec2;
  o: Vec2;
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
const len = (a: Vec2): number => Math.hypot(a.x, a.y);
const unit = (a: Vec2): Vec2 => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });

function basisAt(view: FitView, y: number): Basis {
  const o = view.project(0, y, 0);
  return { o, ex: sub(view.project(1, y, 0), o), ez: sub(view.project(0, y, 1), o) };
}

function unproject(b: Basis, p: Vec2): { x: number; z: number } {
  const d = sub(p, b.o);
  const det = b.ex.x * b.ez.y - b.ex.y * b.ez.x || 1e-9;
  return {
    x: (d.x * b.ez.y - d.y * b.ez.x) / det,
    z: (b.ex.x * d.y - b.ex.y * d.x) / det,
  };
}

function hull(points: readonly Vec2[]): Vec2[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0)
      lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0)
      upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function silhouette(view: FitView, room: FitRoom): Vec2[] {
  const { width: W, depth: D, wallHeight: H, plinthMargin: m, plinthBottom: pb } = room;
  const pts: Vec2[] = [];
  for (const x of [-m, W + m])
    for (const z of [-m, D + m]) {
      pts.push(view.project(x, 0, z), view.project(x, pb, z));
    }
  // the two back walls (x = 0 and z = 0) reach up to the wall height
  for (const [x, z] of [
    [0, 0],
    [0, D],
    [W, 0],
  ] as const)
    pts.push(view.project(x, H, z));
  for (const p of room.outline) pts.push(view.project(p.x, p.y, p.z));
  return hull(pts);
}

// The visible length of the line through `p` along `u` inside the window (below the toolbar), px.
export function chordOf(view: FitView, p: Vec2, u: Vec2): { length: number; mid: Vec2 } {
  let t0 = -Infinity;
  let t1 = Infinity;
  const slab = (pos: number, dir: number, lo: number, hi: number) => {
    if (Math.abs(dir) < 1e-9) {
      if (pos < lo || pos > hi) t1 = -Infinity;
      return;
    }
    const a = (lo - pos) / dir;
    const b = (hi - pos) / dir;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  };
  slab(p.x, u.x, 0, view.width);
  slab(p.y, u.y, view.top + HEADROOM, view.height);
  if (!(t1 > t0)) return { length: 0, mid: p };
  const tm = (t0 + t1) / 2;
  return { length: t1 - t0, mid: { x: p.x + u.x * tm, y: p.y + u.y * tm } };
}

interface SideGeometry {
  axis: Axis;
  n: Vec2;
}

function sideGeometry(side: Side, ground: Basis): SideGeometry {
  const away = (dir: Vec2, toward: Vec2): Vec2 => {
    const n = unit(perp(dir));
    return dot(n, toward) >= 0 ? n : { x: -n.x, y: -n.y };
  };
  switch (side) {
    case 'far':
      return { axis: 'x', n: away(ground.ex, { x: -ground.ez.x, y: -ground.ez.y }) };
    case 'near':
      return { axis: 'x', n: away(ground.ex, ground.ez) };
    case 'left':
      return { axis: 'z', n: away(ground.ez, { x: -ground.ex.x, y: -ground.ex.y }) };
    case 'right':
      return { axis: 'z', n: away(ground.ez, ground.ex) };
  }
}

/** How wide a lane looks on the screen, perpendicular to its direction, px */
function screenWidth(lane: LaneDef, axis: Axis, b: Basis): number {
  const along = axis === 'x' ? b.ex : b.ez;
  const across = axis === 'x' ? b.ez : b.ex;
  const cross = Math.abs(along.x * across.y - along.y * across.x) / (len(along) || 1);
  return lane.width * (lane.disc ? Math.max(len(b.ex), len(b.ez)) : cross);
}

function platformExtent(
  stage: StageId,
  lane: LaneDef,
  axis: Axis,
  b: Basis,
  n: Vec2,
  up: Vec2,
): { toward: number; away: number } {
  const style = PLATFORM_STYLE[stage];
  if (!style) {
    const h = screenWidth(lane, axis, b) / 2;
    return { toward: h, away: h };
  }
  const across = axis === 'x' ? b.ez : b.ex;
  const along = axis === 'x' ? b.ex : b.ez;
  // (the reservation's width
  const half = Math.max(zoneHalf(stage), lane.width / 2);
  const reach = lane.disc ? half : 0;
  let toward = 0;
  let away = 0;
  for (const sa of [-1, 1])
    for (const sl of [-1, 1])
      for (const h of [-0.05, style.roof]) {
        const v = {
          x: across.x * half * sa + along.x * reach * sl + up.x * h,
          y: across.y * half * sa + along.y * reach * sl + up.y * h,
        };
        const d = dot(n, v);
        away = Math.max(away, d);
        toward = Math.max(toward, -d);
      }
  return { toward, away };
}

const RESERVED_KEEP = 0.06;

function touchesReserved(
  mid: Vec2,
  u: Vec2,
  chord: number,
  half: number,
  disc: boolean,
  reserved: readonly Rect[],
): boolean {
  if (reserved.length === 0) return false;
  const steps = disc ? 1 : Math.max(2, Math.ceil(chord / 24));
  for (let i = 0; i < steps; i++) {
    const t = disc ? 0 : (i / (steps - 1) - 0.5) * chord;
    const p = { x: mid.x + u.x * t, y: mid.y + u.y * t };
    for (const r of reserved) {
      const dx = Math.max(r.x0 - p.x, 0, p.x - r.x1);
      const dy = Math.max(r.y0 - p.y, 0, p.y - r.y1);
      if (Math.hypot(dx, dy) < half) return true;
    }
  }
  return false;
}

export function fitLanes(
  view: FitView,
  room: FitRoom,
  lanes: Record<StageId, LaneDef>,
  gap = GAP,
  reserved: readonly Rect[] = [],
): Record<StageId, PlacedLane> {
  const sil = silhouette(view, room);
  const ground = basisAt(view, lanes.road.y);
  const used = new Map<Side, number>();
  const count = new Map<Side, number>();
  const placed = {} as Record<StageId, PlacedLane>;

  const lengthOf = (axis: Axis, b: Basis) => len(axis === 'x' ? b.ex : b.ez);
  const world = (
    stage: StageId,
    side: Side,
    mid: Vec2,
    chord: number,
    axis: Axis,
    basis: Basis,
  ): LaneWorld => {
    const lane = lanes[stage];
    const c = unproject(basis, mid);
    // a pond is a disc crossed by a small boat or a whale: its lane is just a little wider than the
    // disc
    const run = lane.disc ? lane.width * 1.25 : Math.max(6, (chord / lengthOf(axis, basis)) * RUN);
    const ax = axis === 'x' ? c.x - run / 2 : c.x;
    const bx = axis === 'x' ? c.x + run / 2 : c.x;
    const az = axis === 'z' ? c.z - run / 2 : c.z;
    const bz = axis === 'z' ? c.z + run / 2 : c.z;
    const length = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / length;
    const dz = (bz - az) / length;
    // a positive `lat` points (-dz, dx) in the floor plane
    const out = OUTWARD[side];
    const latSign: 1 | -1 = -dz * out.x + dx * out.z >= 0 ? 1 : -1;
    return {
      ax,
      az,
      bx,
      bz,
      y: lane.y,
      width: lane.width,
      latSign,
      dx,
      dz,
      length,
    };
  };

  const bestPlace = (stage: StageId, stacked: boolean) => {
    const lane = lanes[stage];
    const basis = basisAt(view, lane.y);
    interface Candidate {
      side: Side;
      s: number;
      half: number;
      // how far the platform reaches beyond the centre line, away from the room.
      away: number;
      chord: number;
      mid: Vec2;
      axis: Axis;
      score: number;
      touches: boolean;
    }
    const candidates: Candidate[] = [];
    for (const side of PREFERENCE[stage]) {
      const g = sideGeometry(side, ground);
      const u = unit(g.axis === 'x' ? basis.ex : basis.ez);
      const upVec = sub(view.project(0, lane.y + 1, 0), view.project(0, lane.y, 0));
      const ext = platformExtent(stage, lane, g.axis, basis, g.n, upVec);
      const half = Math.max(ext.toward, ext.away);
      // the silhouette's support line in this direction, then the lane beyond everything already
      // stacked there
      let support = -Infinity;
      for (const p of sil) support = Math.max(support, dot(g.n, p));
      const s = (stacked ? (used.get(side) ?? 0) : 0) + gap + (EXTRA_GAP[stage] ?? 0) + ext.toward;
      const { length, mid } = chordOf(
        view,
        { x: g.n.x * (support + s), y: g.n.y * (support + s) },
        u,
      );
      // prefer the side with the longest run, but spread the lanes: each lane already on a side
      // counts against it
      const score = length * 0.78 ** (count.get(side) ?? 0);
      candidates.push({
        side,
        s,
        half,
        away: ext.away,
        chord: length,
        mid,
        axis: g.axis,
        score,
        touches: touchesReserved(mid, u, length, half, !!lane.disc, reserved),
      });
    }
    let best: Candidate | null = null;
    let bestScore = -Infinity;
    for (const c of candidates) {
      const score = c.touches ? c.score * RESERVED_KEEP : c.score;
      if (!best || score > bestScore * 1.05) {
        best = c;
        bestScore = score;
      }
    }
    return { best: best!, basis };
  };
  const useful = Math.max(150, view.width * 0.12);

  for (const stage of ORDER) {
    let { best: pick, basis } = bestPlace(stage, true);
    let overlaid = false;
    if (pick.chord < useful) {
      // No room left to stack it: it shares a line with a lane already there
      const fresh = bestPlace(stage, false);
      if (fresh.best.chord > pick.chord * 1.2) {
        pick = fresh.best;
        basis = fresh.basis;
        overlaid = true;
      }
    }
    if (!overlaid) used.set(pick.side, pick.s + pick.away);
    count.set(pick.side, (count.get(pick.side) ?? 0) + 1);
    placed[stage] = {
      stage,
      side: pick.side,
      offset: pick.s,
      chord: pick.chord,
      world: world(stage, pick.side, pick.mid, pick.chord, pick.axis, basis),
    };
  }

  // a stage missing from ORDER (a theme with more) keeps its stage list order
  for (const stage of STAGES) if (!placed[stage]) throw new Error(`lane ${stage} was not placed`);
  return placed;
}
