import { describe, expect, it } from 'vitest';
import { NavGrid, type Rect, type Vec2 } from './navGrid';
import { Pathfinder, findPath, polylineLength } from './pathfinding';

// A grid with agentRadius small enough that only the cells under an obstacle are blocked.
function makeGrid(width: number, depth: number, obstacles: Rect[] = []): NavGrid {
  return new NavGrid({ width, depth, cellSize: 1, agentRadius: 0.5, clearance: 0.01, obstacles });
}

function cellRect(col: number, row: number): Rect {
  return { minX: col + 0.2, maxX: col + 0.8, minZ: row + 0.2, maxZ: row + 0.8 };
}

function centre(col: number, row: number): Vec2 {
  return { x: col + 0.5, z: row + 0.5 };
}

/** Sample a polyline densely and confirm every sample is in a walkable cell */
function polylineIsWalkable(grid: NavGrid, pts: Vec2[], samples = 40): boolean {
  for (let i = 1; i < pts.length; i++) {
    for (let s = 0; s <= samples; s++) {
      const t = s / samples;
      const p = {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
        z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t,
      };
      if (!grid.isWalkable(p)) return false;
    }
  }
  return true;
}

describe('A*', () => {
  it('walks an open grid with octile length', () => {
    const grid = makeGrid(12, 12);
    const r = new Pathfinder(grid).find(centre(2, 2), centre(7, 5), { smooth: false });
    expect(r.found).toBe(true);
    expect(r.reachedTarget).toBe(true);
    // 3 diagonal + 2 straight steps.
    expect(r.length).toBeCloseTo(3 * Math.SQRT2 + 2, 6);
    expect(r.waypoints[0]).toEqual(centre(2, 2));
    expect(r.waypoints[r.waypoints.length - 1]).toEqual(centre(7, 5));
  });

  it('returns a single point when already there', () => {
    const grid = makeGrid(6, 6);
    const r = findPath(grid, centre(2, 2), centre(2, 2));
    expect(r.found).toBe(true);
    expect(r.length).toBeLessThan(1e-9);
  });

  it('goes around a wall', () => {
    // A vertical wall at col 5 with a gap at the top (row 0).
    const wall: Rect[] = [];
    for (let row = 1; row < 10; row++) wall.push(cellRect(5, row));
    const grid = makeGrid(10, 10, wall);
    const r = new Pathfinder(grid).find(centre(2, 5), centre(8, 5));
    expect(r.reachedTarget).toBe(true);
    expect(r.length).toBeGreaterThan(6.5);
    expect(polylineIsWalkable(grid, r.waypoints)).toBe(true);
    // It had to climb to row 0 to pass
    expect(Math.min(...r.waypoints.map((p) => p.z))).toBeLessThan(1);
  });

  it('does not cut corners between two diagonal blocked cells', () => {
    // Blocked cells at (3,2) and (2,3) touch at a corner; moving (2,2) -> (3,3) would slip through.
    const grid = makeGrid(8, 8, [cellRect(3, 2), cellRect(2, 3)]);
    const r = new Pathfinder(grid).find(centre(2, 2), centre(3, 3), { smooth: false });
    expect(r.reachedTarget).toBe(true);
    expect(r.waypoints.length).toBeGreaterThan(2);
    expect(r.length).toBeGreaterThan(Math.SQRT2 + 1e-6);
    expect(polylineIsWalkable(grid, r.waypoints)).toBe(true);
  });

  it('does not cut a single blocked corner either', () => {
    // Moving (2,2) -> (3,3) with only (3,2) blocked would graze its corner
    const grid = makeGrid(8, 8, [cellRect(3, 2)]);
    const r = new Pathfinder(grid).find(centre(2, 2), centre(3, 3), { smooth: false });
    expect(r.length).toBeCloseTo(2, 6); // two straight steps via (2,3)
  });

  it('finds the optimal length on a small maze compared with a brute-force search', () => {
    const blocked = [
      cellRect(1, 1),
      cellRect(2, 1),
      cellRect(3, 1),
      cellRect(3, 2),
      cellRect(1, 3),
    ];
    const grid = makeGrid(6, 5, blocked);
    const r = new Pathfinder(grid).find(centre(0, 0), centre(5, 4), { smooth: false });
    expect(r.length).toBeCloseTo(bruteForce(grid, [0, 0], [5, 4]), 6);
  });

  it('falls back to the nearest reachable cell when the target is walled off', () => {
    // A closed ring around (6,6)
    const ring: Rect[] = [];
    for (let c = 5; c <= 7; c++)
      for (let r = 5; r <= 7; r++) if (c !== 6 || r !== 6) ring.push(cellRect(c, r));
    const grid = makeGrid(12, 12, ring);
    const r = new Pathfinder(grid).find(centre(1, 6), centre(6, 6));
    expect(r.found).toBe(true);
    expect(r.reachedTarget).toBe(false);
    const end = r.waypoints[r.waypoints.length - 1];
    expect(Math.hypot(end.x - 6.5, end.z - 6.5)).toBeLessThan(3);
    expect(grid.isWalkable(end)).toBe(true);
    // The walk is real: it starts at the start and gets close to the ring.
    expect(r.length).toBeGreaterThan(2);
  });

  it('reports not found when there is no open cell at all', () => {
    const grid = new NavGrid({
      width: 3,
      depth: 3,
      obstacles: [{ minX: 0, maxX: 3, minZ: 0, maxZ: 3 }],
    });
    const r = findPath(grid, { x: 1, z: 1 }, { x: 2, z: 2 });
    expect(r.found).toBe(false);
    expect(r.waypoints).toHaveLength(1);
  });

  it('ends at the nearest walkable cell then snaps onto a target inside furniture', () => {
    const desk: Rect = { minX: 2, maxX: 4, minZ: 2, maxZ: 4 };
    const grid = new NavGrid({
      width: 8,
      depth: 8,
      cellSize: 0.25,
      agentRadius: 0.2,
      obstacles: [desk],
    });
    const seat = { x: 3, z: 3 }; // inside the desk
    const r = new Pathfinder(grid).find({ x: 6, z: 6 }, seat);
    expect(r.reachedTarget).toBe(false);
    const nearSeat = { x: 4.1, z: 3 }; // inside the inflated ring but outside the desk
    const r2 = new Pathfinder(grid).find({ x: 6, z: 6 }, nearSeat);
    expect(r2.reachedTarget).toBe(true);
    expect(r2.waypoints[r2.waypoints.length - 1]).toEqual(nearSeat);
    // The second-last waypoint is a walkable standing spot.
    expect(grid.isWalkable(r2.waypoints[r2.waypoints.length - 2])).toBe(true);
  });

  it('honours extra cell costs and blocked cells', () => {
    const grid = makeGrid(10, 5);
    const pf = new Pathfinder(grid);
    const direct = pf.find(centre(0, 2), centre(9, 2), { smooth: false });
    expect(direct.length).toBeCloseTo(9, 6);
    const cost = new Float32Array(grid.cols * grid.rows);
    for (let r = 1; r <= 3; r++) cost[grid.cellIndex(5, r)] = 50;
    const detour = pf.find(centre(0, 2), centre(9, 2), { smooth: false, cost });
    expect(detour.length).toBeGreaterThan(direct.length);
    expect(detour.waypoints.some((p) => p.z < 1 || p.z > 4)).toBe(true);
    for (let r = 0; r < 5; r++) cost[grid.cellIndex(5, r)] = Infinity;
    const cut = pf.find(centre(0, 2), centre(9, 2), { cost });
    expect(cut.reachedTarget).toBe(false);
  });
});

describe('smoothing', () => {
  it('straightens a staircase when the way is clear', () => {
    const grid = makeGrid(20, 20);
    const pf = new Pathfinder(grid);
    const raw = pf.find(centre(1, 1), centre(15, 9), { smooth: false });
    const smooth = pf.find(centre(1, 1), centre(15, 9));
    expect(smooth.waypoints).toHaveLength(2);
    expect(smooth.length).toBeLessThan(raw.length);
    expect(smooth.length).toBeCloseTo(Math.hypot(14, 8), 6);
  });

  it('never crosses a blocked cell on random obstacle fields', () => {
    let seed = 12345;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let trial = 0; trial < 25; trial++) {
      const obstacles: Rect[] = [];
      for (let i = 0; i < 40; i++)
        obstacles.push(cellRect(Math.floor(rand() * 24), Math.floor(rand() * 24)));
      const grid = makeGrid(24, 24, obstacles);
      const pf = new Pathfinder(grid);
      for (let q = 0; q < 8; q++) {
        const a = { x: rand() * 24, z: rand() * 24 };
        const b = { x: rand() * 24, z: rand() * 24 };
        if (!grid.isWalkable(a) || !grid.isWalkable(b)) continue;
        const raw = pf.find(a, b, { smooth: false });
        const smooth = pf.find(a, b);
        expect(polylineIsWalkable(grid, raw.waypoints, 20)).toBe(true);
        expect(polylineIsWalkable(grid, smooth.waypoints, 60)).toBe(true);
        expect(smooth.length).toBeLessThanOrEqual(raw.length + 1e-9);
        expect(smooth.length).toBeCloseTo(polylineLength(smooth.waypoints), 9);
      }
    }
  });
});

describe('performance', () => {
  it('answers typical queries on a 60x60 grid in well under a millisecond', () => {
    const obstacles: Rect[] = [];
    for (let i = 0; i < 14; i++) {
      obstacles.push({
        minX: 3 + (i % 5) * 2.7,
        maxX: 4.8 + (i % 5) * 2.7,
        minZ: 2 + i * 0.95,
        maxZ: 2.9 + i * 0.95,
      });
    }
    const grid = new NavGrid({ width: 15, depth: 15, cellSize: 0.25, agentRadius: 0.2, obstacles });
    expect(grid.cols * grid.rows).toBe(3600);
    const pf = new Pathfinder(grid);
    const queries: [Vec2, Vec2][] = [];
    for (let i = 0; i < 100; i++) {
      queries.push([
        { x: 0.6 + (i % 7) * 0.2, z: 0.6 + (i % 11) * 1.2 },
        { x: 14.2 - (i % 5) * 0.4, z: 14 - (i % 13) * 1.0 },
      ]);
    }
    for (const [a, b] of queries) pf.find(a, b); // warm up the JIT
    const rounds = 5;
    const t0 = performance.now();
    for (let k = 0; k < rounds; k++) for (const [a, b] of queries) pf.find(a, b);
    const avgMs = (performance.now() - t0) / (rounds * queries.length);
    expect(avgMs).toBeLessThan(1);
  });
});

// dijkstra over the 8-connected no-corner-cutting graph; slow but obviously correct.
function bruteForce(grid: NavGrid, from: [number, number], to: [number, number]): number {
  const dist = new Map<string, number>();
  const key = (c: number, r: number): string => `${c},${r}`;
  const queue: [number, number, number][] = [[from[0], from[1], 0]];
  dist.set(key(from[0], from[1]), 0);
  while (queue.length) {
    queue.sort((a, b) => a[2] - b[2]);
    const [c, r, d] = queue.shift()!;
    if (d > (dist.get(key(c, r)) ?? Infinity)) continue;
    if (c === to[0] && r === to[1]) return d;
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!dc && !dr) continue;
        if (!grid.isWalkableCell(c + dc, r + dr)) continue;
        if (dc && dr && (!grid.isWalkableCell(c + dc, r) || !grid.isWalkableCell(c, r + dr)))
          continue;
        const nd = d + (dc && dr ? Math.SQRT2 : 1);
        if (nd < (dist.get(key(c + dc, r + dr)) ?? Infinity)) {
          dist.set(key(c + dc, r + dr), nd);
          queue.push([c + dc, r + dr, nd]);
        }
      }
    }
  }
  return Infinity;
}
