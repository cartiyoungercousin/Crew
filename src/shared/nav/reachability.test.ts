import { describe, expect, it } from 'vitest';
import { doorsOf, roomsOf } from '../home/blueprint';
import {
  flatBlueprint as deskBlueprint,
  lookup,
  placed,
  starterLayout,
  twoRoomBlueprint,
} from '../home/fixtures';
import { loadBlueprints } from '../home/blueprints';
import { buildFloorGrid, voidRects, wallSegments } from './floorGrid';
import { findPath } from './pathfinding';
import { buildReachTargets, checkReachability, floodFrom } from './reachability';
import type { Rect } from './navGrid';

const plan = (bp: typeof deskBlueprint) => ({
  lot: bp.lot,
  rooms: roomsOf(bp),
  doors: doorsOf(bp),
  groundWalkable: false,
});

describe('floor grid', () => {
  it('walls leave the door open and block everywhere else on the wall line', () => {
    const bp = twoRoomBlueprint;
    const floor = buildFloorGrid(plan(bp));
    // through the inner door (x = 12.25, z = 6): walkable on both sides
    expect(floor.grid.isWalkable({ x: 11.5, z: 6 })).toBe(true);
    expect(floor.grid.isWalkable({ x: 13, z: 6 })).toBe(true);
    // a point right on the wall away from the door is blocked
    expect(floor.grid.isWalkable({ x: 12.25, z: 9 })).toBe(false);
    const path = findPath(floor.grid, { x: 2, z: 6 }, { x: 15, z: 6 });
    expect(path.reachedTarget).toBe(true);
    const crossings = path.waypoints.slice(1).flatMap((b, i) => {
      const a = path.waypoints[i]!;
      if ((a.x - 12.25) * (b.x - 12.25) >= 0) return [];
      return [a.z + ((b.z - a.z) * (12.25 - a.x)) / (b.x - a.x)];
    });
    expect(crossings.length).toBe(1);
    expect(crossings[0]).toBeGreaterThan(5.54);
    expect(crossings[0]).toBeLessThan(6.46);
  });

  it('floor outside every room is void', () => {
    const floor = buildFloorGrid(plan(deskBlueprint));
    expect(floor.grid.isWalkable({ x: 18, z: 14 })).toBe(false);
    expect(voidRects(roomsOf(deskBlueprint), 20, 16).length).toBeGreaterThan(0);
  });

  it('yards have no walls of their own', () => {
    const house = loadBlueprints().house;
    const walls = wallSegments(roomsOf(house), doorsOf(house));
    const yard = roomsOf(house).find((r) => r.id === 'yard')!;
    // no wall piece lies along the yard's far (east) edge, which touches nothing indoors
    expect(
      walls.some(
        (w) =>
          w.minZ >= yard.rect.minZ + 0.1 &&
          w.maxX > yard.rect.maxX - 0.1 &&
          w.minX < yard.rect.maxX + 0.1,
      ),
    ).toBe(false);
  });

  it('the flood fill covers a whole open room', () => {
    const floor = buildFloorGrid(plan(deskBlueprint));
    const seen = floodFrom(floor.grid, deskBlueprint.entrance.at)!;
    let n = 0;
    for (const v of seen) n += v;
    expect(n).toBeGreaterThan(1500);
  });
});

describe('reachability', () => {
  const bp = deskBlueprint;

  it('the fixture starter home is fully reachable', () => {
    const layout = starterLayout();
    const { targets, items } = buildReachTargets(layout, plan(bp), lookup);
    expect(targets.some((t) => t.kind === 'seat')).toBe(true);
    expect(targets.some((t) => t.kind === 'door')).toBe(true);
    expect(checkReachability(plan(bp), items, bp.entrance.at, targets)).toEqual({ ok: true });
  });

  it('a wall of furniture cuts the desks off and names every blocker', () => {
    const a: Rect = { minX: 0.1, maxX: 6, minZ: 1.5, maxZ: 2 };
    const b: Rect = { minX: 6, maxX: 12.15, minZ: 1.5, maxZ: 2 };
    const layout = starterLayout();
    const { targets } = buildReachTargets(layout, plan(bp), lookup);
    const result = checkReachability(
      plan(bp),
      [
        { uid: 'a', rect: a },
        { uid: 'b', rect: b },
        ...buildReachTargets(layout, plan(bp), lookup).items.filter((i) => i.rect.minZ > 2.2),
      ],
      bp.entrance.at,
      targets.filter((t) => t.kind === 'seat'),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.unreachable.length).toBeGreaterThan(0);
    const blockers = new Set(result.unreachable.flatMap((u) => u.blockers));
    expect(blockers.has('a')).toBe(true);
    expect(blockers.has('b')).toBe(true);
  });

  it('an item standing in a doorway makes the door unreachable and is blamed', () => {
    const two = twoRoomBlueprint;
    const layout = starterLayout();
    layout.rooms[0]!.items = layout.rooms[0]!.items.filter((i) => i.itemId !== 'sofa');
    const { targets, items } = buildReachTargets(layout, plan(two), lookup);
    // a closet in front of the inner door, on the work side (as a footprint, bypassing the placer)
    const blocker = { uid: 'closet', rect: { minX: 11.3, maxX: 12.2, minZ: 5.2, maxZ: 6.8 } };
    const result = checkReachability(plan(two), [...items, blocker], two.entrance.at, targets);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const door = result.unreachable.find((u) => u.ref === 'inner');
    expect(door?.blockers).toContain('closet');
  });

  it('with no walkable cell at the entrance everything is unreachable', () => {
    const wall: Rect = { minX: 0, maxX: 12.25, minZ: 0, maxZ: 3 };
    const layout = starterLayout();
    const { targets } = buildReachTargets(layout, plan(bp), lookup);
    const result = checkReachability(plan(bp), [{ uid: 'w', rect: wall }], { x: 1, z: 1 }, targets);
    expect(result.ok).toBe(false);
  });

  it('placed() fixtures stay on their own uids (sanity)', () => {
    expect(placed('desk', 1, 1).uid).not.toBe(placed('desk', 1, 1).uid);
  });
});
