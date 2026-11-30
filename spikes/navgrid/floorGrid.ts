import { NavGrid, type Rect, type Vec2 } from '../../src/renderer/office/scene/navGrid';

export interface SpikeRoom {
  id: string;
  rect: Rect;
}

export interface SpikeDoor {
  id: string;
  /** The wall line: axis 'x' = a wall at x = at, running along z; axis 'z' = a wall at z = at */
  axis: 'x' | 'z';
  at: number;
  center: number;
  width: number;
}

export const WALL_T = 0.15;

// The wall segments of a set of rooms (shared edges once), with door openings cut out.
export function wallSegments(rooms: readonly SpikeRoom[], doors: readonly SpikeDoor[]): Rect[] {
  // Collect every room edge as a 1-D interval on its line
  const lines = new Map<string, { axis: 'x' | 'z'; at: number; spans: [number, number][] }>();
  const add = (axis: 'x' | 'z', at: number, a: number, b: number): void => {
    const key = `${axis}:${at.toFixed(4)}`;
    const line = lines.get(key) ?? { axis, at, spans: [] };
    line.spans.push([Math.min(a, b), Math.max(a, b)]);
    lines.set(key, line);
  };
  for (const { rect: r } of rooms) {
    add('x', r.minX, r.minZ, r.maxZ);
    add('x', r.maxX, r.minZ, r.maxZ);
    add('z', r.minZ, r.minX, r.maxX);
    add('z', r.maxZ, r.minX, r.maxX);
  }
  const out: Rect[] = [];
  for (const line of lines.values()) {
    // Union the spans, then subtract the door openings on this line.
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
        const h = WALL_T / 2;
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
  rooms: readonly SpikeRoom[],
  width: number,
  depth: number,
  cs: number,
): Rect[] {
  const out: Rect[] = [];
  const inRoom = (x: number, z: number): boolean =>
    rooms.some((r) => x >= r.rect.minX && x <= r.rect.maxX && z >= r.rect.minZ && z <= r.rect.maxZ);
  for (let z = 0; z < depth; z += cs) {
    let runStart = -1;
    for (let x = 0; x <= width; x += cs) {
      const empty = x < width && !inRoom(x + cs / 2, z + cs / 2);
      if (empty && runStart < 0) runStart = x;
      if (!empty && runStart >= 0) {
        out.push({ minX: runStart, maxX: x, minZ: z, maxZ: z + cs });
        runStart = -1;
      }
    }
  }
  return out;
}

export interface FloorGrid {
  grid: NavGrid;
  walls: Rect[];
  roomAt(p: Vec2): string | null;
}

export function buildFloorGrid(
  rooms: readonly SpikeRoom[],
  doors: readonly SpikeDoor[],
  furniture: readonly Rect[],
  cellSize = 0.25,
): FloorGrid {
  const width = Math.max(...rooms.map((r) => r.rect.maxX));
  const depth = Math.max(...rooms.map((r) => r.rect.maxZ));
  const walls = wallSegments(rooms, doors);
  const voids = voidRects(rooms, width, depth, cellSize);
  const grid = new NavGrid({
    width,
    depth,
    cellSize,
    obstacles: [...walls, ...voids, ...furniture],
  });
  return {
    grid,
    walls,
    roomAt: (p) =>
      rooms.find(
        (r) => p.x >= r.rect.minX && p.x < r.rect.maxX && p.z >= r.rect.minZ && p.z < r.rect.maxZ,
      )?.id ?? null,
  };
}

export function doorClearance(door: SpikeDoor, depth = 0.9): Rect[] {
  const h0 = door.center - door.width / 2;
  const h1 = door.center + door.width / 2;
  return door.axis === 'x'
    ? [
        { minX: door.at - depth, maxX: door.at, minZ: h0, maxZ: h1 },
        { minX: door.at, maxX: door.at + depth, minZ: h0, maxZ: h1 },
      ]
    : [
        { minX: h0, maxX: h1, minZ: door.at - depth, maxZ: door.at },
        { minX: h0, maxX: h1, minZ: door.at, maxZ: door.at + depth },
      ];
}
