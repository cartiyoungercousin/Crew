import { OUTDOOR_KINDS, type BlueprintRoom, type Door } from '../home/blueprint';
import { WALL_THICKNESS } from '../home/geometry';
import { NavGrid, type Rect, type Vec2 } from './navGrid';

export const FLOOR_CELL_SIZE = 0.25;

export function wallSegments(rooms: readonly BlueprintRoom[], doors: readonly Door[]): Rect[] {
  const lines = new Map<string, { axis: 'x' | 'z'; at: number; spans: [number, number][] }>();
  const add = (axis: 'x' | 'z', at: number, a: number, b: number): void => {
    const key = `${axis}:${at.toFixed(4)}`;
    const line = lines.get(key) ?? { axis, at, spans: [] };
    line.spans.push([Math.min(a, b), Math.max(a, b)]);
    lines.set(key, line);
  };
  for (const { rect: r, kind } of rooms) {
    if (OUTDOOR_KINDS.includes(kind)) continue; // yards have no walls
    add('x', r.minX, r.minZ, r.maxZ);
    add('x', r.maxX, r.minZ, r.maxZ);
    add('z', r.minZ, r.minX, r.maxX);
    add('z', r.maxZ, r.minX, r.maxX);
  }
  const out: Rect[] = [];
  const h = WALL_THICKNESS / 2;
  for (const line of lines.values()) {
    const spans = line.spans.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], s[1]);
      else merged.push([s[0], s[1]]);
    }
    const holes = doors
      .filter((d) => d.axis === line.axis && Math.abs(d.at - line.at) < 1e-6)
      .map((d) => [d.center - d.width / 2, d.center + d.width / 2] as [number, number]);
    for (const [a, b] of merged) {
      let pieces: [number, number][] = [[a, b]];
      for (const [h0, h1] of holes) {
        pieces = pieces.flatMap(([p0, p1]) => {
          if (h1 <= p0 || h0 >= p1) return [[p0, p1]];
          const res: [number, number][] = [];
          if (h0 > p0) res.push([p0, h0]);
          if (h1 < p1) res.push([h1, p1]);
          return res;
        });
      }
      for (const [p0, p1] of pieces) {
        out.push(
          line.axis === 'x'
            ? { minX: line.at - h, maxX: line.at + h, minZ: p0, maxZ: p1 }
            : { minX: p0, maxX: p1, minZ: line.at - h, maxZ: line.at + h },
        );
      }
    }
  }
  return out;
}

export function voidRects(
  rooms: readonly Pick<BlueprintRoom, 'rect'>[],
  width: number,
  depth: number,
  cs = FLOOR_CELL_SIZE,
): Rect[] {
  const out: Rect[] = [];
  const inRoom = (x: number, z: number): boolean =>
    rooms.some((r) => x >= r.rect.minX && x <= r.rect.maxX && z >= r.rect.minZ && z <= r.rect.maxZ);
  const cols = Math.ceil(width / cs - 1e-9);
  const rows = Math.ceil(depth / cs - 1e-9);
  for (let row = 0; row < rows; row++) {
    const z = row * cs;
    let runStart = -1;
    for (let col = 0; col <= cols; col++) {
      const empty = col < cols && !inRoom((col + 0.5) * cs, z + cs / 2);
      if (empty && runStart < 0) runStart = col;
      if (!empty && runStart >= 0) {
        out.push({ minX: runStart * cs, maxX: col * cs, minZ: z, maxZ: z + cs });
        runStart = -1;
      }
    }
  }
  return out;
}

export interface FloorGrid {
  grid: NavGrid;
  walls: Rect[];
  voids: Rect[];
  setFurniture(footprints: readonly Rect[]): void;
  roomAt(p: Vec2): string | null;
}

export interface FloorPlan {
  lot: { w: number; d: number };
  rooms: readonly BlueprintRoom[];
  doors: readonly Door[];
  groundWalkable?: boolean;
  extraObstacles?: readonly Rect[];
}

export function buildFloorGrid(plan: FloorPlan, furniture: readonly Rect[] = []): FloorGrid {
  const walls = wallSegments(plan.rooms, plan.doors);
  const voids = plan.groundWalkable ? [] : voidRects(plan.rooms, plan.lot.w, plan.lot.d);
  const fixed = [...walls, ...voids, ...(plan.extraObstacles ?? [])];
  const grid = new NavGrid({
    width: plan.lot.w,
    depth: plan.lot.d,
    cellSize: FLOOR_CELL_SIZE,
    obstacles: [...fixed, ...furniture],
  });
  return {
    grid,
    walls,
    voids,
    setFurniture: (footprints) => grid.setObstacles([...fixed, ...footprints]),
    roomAt: (p) =>
      plan.rooms.find(
        (r) => p.x >= r.rect.minX && p.x < r.rect.maxX && p.z >= r.rect.minZ && p.z < r.rect.maxZ,
      )?.id ?? null,
  };
}
