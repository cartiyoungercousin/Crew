import type { Door } from '../home/blueprint';
import type { Blueprint } from '../home/blueprint';
import {
  itemFootprint,
  reachabilityTargets,
  type CatalogLookup,
  type HomeLayout,
} from '../home/layout';
import { buildFloorGrid, type FloorPlan } from './floorGrid';
import { distanceToRect, type NavGrid, type Rect, type Vec2 } from './navGrid';

export const USE_RADIUS = 0.9;
export const DOOR_SNAP = 0.6;
/** where the two sides of a door are probed (metres from the opening along the wall's normal) */
const DOOR_SIDE = 0.55;
/** At most this many candidate items are tried per blame pass */
const MAX_BLAME_CANDIDATES = 200;

export interface FloorReachTarget {
  kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate';
  ref: string;
  points?: Vec2[];
  near?: Rect;
}

export interface ReachItem {
  uid: string;
  rect: Rect;
}

export interface Unreachable {
  kind: FloorReachTarget['kind'];
  ref: string;
  blockers: string[];
}

export type ReachResult =
  { ok: true } | { ok: false; entranceBlocked: boolean; unreachable: Unreachable[] };

// Cells reachable from `start` (1 = reachable), or null when `start` has no walkable cell.
export function floodFrom(grid: NavGrid, start: Vec2): Uint8Array | null {
  return floodFromMany(grid, [start]);
}

// Cells reachable from any of `starts` (those without a walkable cell are ignored); null when none
// has one
export function floodFromMany(grid: NavGrid, starts: readonly Vec2[]): Uint8Array | null {
  const { cols, rows } = grid;
  const seen = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  let any = false;
  for (const start of starts) {
    const cell = grid.nearestWalkableCell(start);
    if (!cell) continue;
    const first = cell.row * cols + cell.col;
    if (seen[first]) {
      any = true;
      continue;
    }
    any = true;
    seen[first] = 1;
    queue[tail++] = first;
  }
  if (!any) return null;
  while (head < tail) {
    const idx = queue[head++] as number;
    const row = Math.floor(idx / cols);
    const col = idx - row * cols;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const c = col + dc;
        const r = row + dr;
        if (!grid.isWalkableCell(c, r)) continue;
        const n = r * cols + c;
        if (seen[n]) continue;
        // No corner cutting: a diagonal step needs both orthogonal neighbours open.
        if (
          dr !== 0 &&
          dc !== 0 &&
          (!grid.isWalkableCell(col + dc, row) || !grid.isWalkableCell(col, row + dr))
        ) {
          continue;
        }
        seen[n] = 1;
        queue[tail++] = n;
      }
    }
  }
  return seen;
}

export function pointReached(grid: NavGrid, seen: Uint8Array, p: Vec2, radius: number): boolean {
  const cell = grid.nearestWalkableCell(p);
  if (!cell) return false;
  const w = grid.cellToWorld(cell);
  if (Math.hypot(w.x - p.x, w.z - p.z) > radius) return false;
  return seen[cell.row * grid.cols + cell.col] === 1;
}

export function nearReached(grid: NavGrid, seen: Uint8Array, rect: Rect): boolean {
  const cs = grid.cellSize;
  const c0 = Math.max(0, Math.floor((rect.minX - USE_RADIUS) / cs));
  const c1 = Math.min(grid.cols - 1, Math.floor((rect.maxX + USE_RADIUS) / cs));
  const r0 = Math.max(0, Math.floor((rect.minZ - USE_RADIUS) / cs));
  const r1 = Math.min(grid.rows - 1, Math.floor((rect.maxZ + USE_RADIUS) / cs));
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      if (seen[row * grid.cols + col] !== 1) continue;
      if (distanceToRect((col + 0.5) * cs, (row + 0.5) * cs, rect) <= USE_RADIUS) return true;
    }
  }
  return false;
}

export function targetReached(grid: NavGrid, seen: Uint8Array, t: FloorReachTarget): boolean {
  if (t.near) return nearReached(grid, seen, t.near);
  return (t.points ?? []).every((p) => pointReached(grid, seen, p, DOOR_SNAP));
}

export function checkReachability(
  plan: FloorPlan,
  items: readonly ReachItem[],
  entrance: Vec2,
  targets: readonly FloorReachTarget[],
): ReachResult {
  const floor = buildFloorGrid(
    plan,
    items.map((i) => i.rect),
  );
  const seen = floodFrom(floor.grid, entrance);
  const missing = seen ? targets.filter((t) => !targetReached(floor.grid, seen, t)) : [...targets];
  if (missing.length === 0) return { ok: true };
  const unreachable: Unreachable[] = missing.map((t) => ({
    kind: t.kind,
    ref: t.ref,
    blockers: [],
  }));
  // Blame: take each candidate away on its own and see which missing targets come back
  for (const item of items.slice(0, MAX_BLAME_CANDIDATES)) {
    floor.setFurniture(items.filter((i) => i.uid !== item.uid).map((i) => i.rect));
    const after = floodFrom(floor.grid, entrance);
    if (!after) continue;
    missing.forEach((t, i) => {
      if (t.ref !== item.uid && targetReached(floor.grid, after, t)) {
        (unreachable[i] as Unreachable).blockers.push(item.uid);
      }
    });
  }
  return { ok: false, entranceBlocked: seen === null, unreachable };
}

export function doorPoints(door: Door, lot: { w: number; d: number }): Vec2[] {
  const mk = (n: number): Vec2 =>
    door.axis === 'x' ? { x: door.at + n, z: door.center } : { x: door.center, z: door.at + n };
  return [mk(-DOOR_SIDE), mk(DOOR_SIDE)].filter(
    (p) => p.x > 0 && p.z > 0 && p.x < lot.w && p.z < lot.d,
  );
}

export function buildReachTargets(
  layout: HomeLayout,
  plan: FloorPlan,
  catalog: CatalogLookup,
  bp?: Blueprint,
): { targets: FloorReachTarget[]; items: ReachItem[] } {
  const roomIds = new Set(plan.rooms.map((r) => r.id));
  const level: HomeLayout = { ...layout, rooms: layout.rooms.filter((r) => roomIds.has(r.roomId)) };
  const rects = new Map<string, Rect>();
  const items: ReachItem[] = [];
  for (const room of level.rooms) {
    for (const it of room.items) {
      const rect = itemFootprint(it, catalog(it.itemId));
      if (rect) {
        rects.set(it.uid, rect);
        items.push({ uid: it.uid, rect });
      }
    }
  }
  const raw = reachabilityTargets(
    level,
    bp ??
      ({
        connectors: [],
        gate: { at: { x: 0, z: 0 } },
        floors: [],
        expansionSlots: [],
      } as unknown as Blueprint),
    plan.doors,
    catalog,
    (it) => {
      const r = rects.get(it.uid);
      return r ? { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 } : null;
    },
  );
  const targets: FloorReachTarget[] = [];
  for (const t of raw) {
    if (t.kind === 'door') {
      const door = plan.doors.find((d) => d.id === t.ref);
      if (door) targets.push({ kind: 'door', ref: door.id, points: doorPoints(door, plan.lot) });
    } else if (t.kind === 'seat' || t.kind === 'station' || t.kind === 'bed') {
      const near = rects.get(t.ref);
      if (near) targets.push({ kind: t.kind, ref: t.ref, near });
    }
  }
  return { targets, items };
}
