import { describe, expect, it } from 'vitest';
import { NavGrid, distanceToRect, rectsOverlap } from './navGrid';

const box = { minX: 2, maxX: 3, minZ: 2, maxZ: 3 };

describe('NavGrid', () => {
  const grid = new NavGrid({
    width: 8,
    depth: 6,
    cellSize: 0.25,
    agentRadius: 0.2,
    obstacles: [box],
  });

  it('has the expected dimensions', () => {
    expect(grid.cols).toBe(32);
    expect(grid.rows).toBe(24);
  });

  it('converts between world and cells', () => {
    expect(grid.worldToCell({ x: 0.1, z: 0.1 })).toEqual({ col: 0, row: 0 });
    expect(grid.worldToCell({ x: 1.0, z: 0.99 })).toEqual({ col: 4, row: 3 });
    expect(grid.cellToWorld({ col: 4, row: 3 })).toEqual({ x: 1.125, z: 0.875 });
    const p = grid.indexToWorld(grid.cellIndex(7, 5));
    expect(p).toEqual(grid.cellToWorld({ col: 7, row: 5 }));
  });

  it('blocks furniture inflated by the agent radius and the walls', () => {
    expect(grid.isWalkable({ x: 2.5, z: 2.5 })).toBe(false); // inside the box
    expect(grid.isWalkable({ x: 3.1, z: 2.5 })).toBe(false); // within the inflation
    expect(grid.isWalkable({ x: 3.6, z: 2.5 })).toBe(true);
    expect(grid.isWalkable({ x: 0.1, z: 3 })).toBe(false);
    expect(grid.isWalkable({ x: -1, z: 3 })).toBe(false); // outside
    expect(grid.isWalkable({ x: 4, z: 3 })).toBe(true);
  });

  it('never leaves a point in a walkable cell inside a real footprint', () => {
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        if (!grid.isWalkableCell(col, row)) continue;
        // Worst-case corner of the cell
        const cs = grid.cellSize;
        for (const [ox, oz] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          expect(distanceToRect((col + ox) * cs, (row + oz) * cs, box)).toBeGreaterThan(0);
        }
      }
    }
  });

  it('finds the nearest walkable position', () => {
    const open = { x: 4, z: 3 };
    expect(grid.nearestWalkable(open)).toEqual(open);
    const inside = grid.nearestWalkable({ x: 2.5, z: 2.5 })!;
    expect(grid.isWalkable(inside)).toBe(true);
    // Nearest is on the box border, not across the room
    expect(distanceToRect(inside.x, inside.z, box)).toBeLessThan(0.6);
    const outside = grid.nearestWalkable({ x: -3, z: 3 })!;
    expect(grid.isWalkable(outside)).toBe(true);
    expect(outside.x).toBeLessThan(1);
  });

  it('returns null when nothing is walkable', () => {
    const solid = new NavGrid({
      width: 2,
      depth: 2,
      obstacles: [{ minX: 0, maxX: 2, minZ: 0, maxZ: 2 }],
    });
    expect(solid.nearestWalkable({ x: 1, z: 1 })).toBeNull();
  });

  it('checks line of sight cell by cell', () => {
    expect(grid.hasLineOfSight({ x: 4, z: 1 }, { x: 7, z: 5 })).toBe(true);
    expect(grid.hasLineOfSight({ x: 1.5, z: 2.5 }, { x: 4.5, z: 2.5 })).toBe(false);
    // Just grazing the inflated corner: blocked on one side, clear on the other.
    expect(grid.hasLineOfSight({ x: 1.5, z: 1.0 }, { x: 4.5, z: 1.0 })).toBe(true);
    // From a blocked cell there is no line of sight
    expect(grid.hasLineOfSight({ x: 2.5, z: 2.5 }, { x: 4, z: 4 })).toBe(false);
  });

  it('rebuilds when obstacles change', () => {
    const g = new NavGrid({ width: 4, depth: 4 });
    expect(g.isWalkable({ x: 2, z: 2 })).toBe(true);
    g.setObstacles([{ minX: 1.5, maxX: 2.5, minZ: 1.5, maxZ: 2.5 }]);
    expect(g.isWalkable({ x: 2, z: 2 })).toBe(false);
    g.setObstacles([]);
    expect(g.isWalkable({ x: 2, z: 2 })).toBe(true);
  });
});

describe('rect helpers', () => {
  it('measures distance and overlap', () => {
    expect(distanceToRect(5, 2.5, box)).toBe(2);
    expect(distanceToRect(2.5, 2.5, box)).toBe(0);
    expect(rectsOverlap(box, { minX: 2.5, maxX: 4, minZ: 2.5, maxZ: 4 })).toBe(true);
    expect(rectsOverlap(box, { minX: 3, maxX: 4, minZ: 2, maxZ: 3 })).toBe(false); // touching only
  });
});
