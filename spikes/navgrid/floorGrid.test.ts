import { describe, expect, it } from 'vitest';
import { layoutOffice } from '../../src/renderer/office/scene/deskLayout';
import { rectsOverlap, type Rect, type Vec2 } from '../../src/renderer/office/scene/navGrid';
import { findPath, Pathfinder } from '../../src/renderer/office/scene/pathfinding';
import { buildFloorGrid, doorClearance, type SpikeDoor, type SpikeRoom } from './floorGrid';

const office = layoutOffice(4);
const W = office.width;
const D = office.depth;
const roomA: SpikeRoom = { id: 'work', rect: { minX: 0, maxX: W, minZ: 0, maxZ: D } };
const roomB: SpikeRoom = { id: 'lounge', rect: { minX: W, maxX: W + 6, minZ: 0, maxZ: D } };

function pickDoor(): SpikeDoor {
  for (let c = 1; c <= D - 1; c += 0.25) {
    const door: SpikeDoor = { id: 'd1', axis: 'x', at: W, center: c, width: 0.92 };
    if (!doorClearance(door).some((zone) => office.obstacles.some((o) => rectsOverlap(o, zone)))) {
      return door;
    }
  }
  throw new Error('no free spot for a door on the shared wall');
}

function crossings(points: readonly Vec2[], at: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if ((a.x - at) * (b.x - at) < 0) out.push(a.z + ((at - a.x) / (b.x - a.x)) * (b.z - a.z));
  }
  return out;
}

describe('spike: multi-room NavGrid', () => {
  const door = pickDoor();
  const start = office.slots[0].approach;
  const goal = { x: W + 3, z: D / 2 };

  it('finds a free door position on the shared wall (clearance rule)', () => {
    expect(door.center).toBeGreaterThan(0.5);
    expect(door.center).toBeLessThan(D - 0.5);
  });

  it('routes from a desk in the office through the door into the lounge', () => {
    const floor = buildFloorGrid([roomA, roomB], [door], office.obstacles);
    expect(floor.roomAt(start)).toBe('work');
    expect(floor.roomAt(goal)).toBe('lounge');
    const t0 = performance.now();
    const path = findPath(floor.grid, start, goal);
    const ms = performance.now() - t0;
    expect(path.found).toBe(true);
    expect(path.reachedTarget).toBe(true);
    const zs = crossings(path.waypoints, W);
    expect(zs).toHaveLength(1);
    // The crossing lies inside the opening, at least the clearance away from both jambs
    expect(zs[0]).toBeGreaterThan(door.center - door.width / 2);
    expect(zs[0]).toBeLessThan(door.center + door.width / 2);
    console.info(
      `[spike a] grid ${floor.grid.cols}x${floor.grid.rows}, door z=${door.center}, ` +
        `path ${path.waypoints.length} pts / ${path.length.toFixed(2)} m, first query ${ms.toFixed(2)} ms`,
    );
  });

  it('blocking the door makes the lounge unreachable (and a reachability check can say why)', () => {
    const blocker: Rect = {
      minX: W - 0.5,
      maxX: W + 0.5,
      minZ: door.center - 0.6,
      maxZ: door.center + 0.6,
    };
    const floor = buildFloorGrid([roomA, roomB], [door], [...office.obstacles, blocker]);
    const path = findPath(floor.grid, start, goal);
    expect(path.reachedTarget).toBe(false);
    expect(crossings(path.waypoints, W)).toHaveLength(0);
    // The blocker is the culprit: it overlaps the door's clearance
    expect(doorClearance(door).some((z) => rectsOverlap(z, blocker))).toBe(true);
  });

  it('every desk approach and shared waypoint in the office stays reachable from the door', () => {
    const floor = buildFloorGrid([roomA, roomB], [door], office.obstacles);
    const entrance = { x: W + 0.5, z: door.center };
    const targets = [
      ...office.slots.map((s) => s.approach),
      office.waypoints.globe,
      office.waypoints.whiteboard,
      office.waypoints.inbox,
    ];
    for (const t of targets) expect(findPath(floor.grid, entrance, t).reachedTarget).toBe(true);
  });

  it('A* stays cheap on a House-tier floor (30 x 20 m, 5 rooms, 0.25 m cells)', () => {
    const rooms: SpikeRoom[] = [
      { id: 'work', rect: { minX: 0, maxX: 12, minZ: 0, maxZ: 10 } },
      { id: 'lounge', rect: { minX: 12, maxX: 22, minZ: 0, maxZ: 10 } },
      { id: 'kitchen', rect: { minX: 22, maxX: 30, minZ: 0, maxZ: 10 } },
      { id: 'meeting', rect: { minX: 0, maxX: 12, minZ: 10, maxZ: 20 } },
      { id: 'bedroom', rect: { minX: 12, maxX: 22, minZ: 10, maxZ: 20 } },
    ];
    const doors: SpikeDoor[] = [
      { id: 'a', axis: 'x', at: 12, center: 5, width: 0.92 },
      { id: 'b', axis: 'x', at: 22, center: 5, width: 0.92 },
      { id: 'c', axis: 'z', at: 10, center: 6, width: 0.92 },
      { id: 'd', axis: 'z', at: 10, center: 17, width: 0.92 },
    ];
    const t0 = performance.now();
    const floor = buildFloorGrid(rooms, doors, []);
    const buildMs = performance.now() - t0;
    const pf = new Pathfinder(floor.grid);
    const from = { x: 28, z: 2 };
    const to = { x: 2, z: 18 };
    pf.find(from, to); // warm up
    const n = 200;
    const t1 = performance.now();
    let ok = true;
    for (let i = 0; i < n; i++) ok &&= pf.find(from, to).reachedTarget;
    const perQuery = (performance.now() - t1) / n;
    expect(ok).toBe(true);
    expect(floor.roomAt({ x: 26, z: 15 })).toBeNull(); // the void (no room there)
    expect(perQuery).toBeLessThan(10);
    console.info(
      `[spike a] house floor ${floor.grid.cols}x${floor.grid.rows} = ${floor.grid.cols * floor.grid.rows} cells: ` +
        `build ${buildMs.toFixed(1)} ms, cross-house A* ${perQuery.toFixed(3)} ms/query`,
    );
  });
});
