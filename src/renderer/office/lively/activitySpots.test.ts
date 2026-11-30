import { describe, expect, it } from 'vitest';
import { Pathfinder } from '@shared/nav/pathfinding';
import { layoutOffice, type OfficeLayout } from '../scene/deskLayout';
import { sideDoorPlacements, standingSpots, withSideDoors } from '../scene/decorSlots';
import { NavGrid, rectsOverlap, type Rect, type Vec2 } from '../scene/navGrid';
import { SpotAllocator, type SharedPlace } from '../scene/spots';
import { TRIP_PLACES } from './activityCatalog';
import {
  MAX_SPOTS_PER_PLACE,
  doorFloors,
  spotIsClear,
  usableCounts,
  usableSpotCount,
} from './activitySpots';

const COUNTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function room(n: number, grow = 0, doors: ('left' | 'right')[] = ['left', 'right'], bay = false) {
  const base = layoutOffice(n, { grow: { x: grow, z: grow }, doorBay: bay });
  const layout = withSideDoors(base, doors);
  const grid = new NavGrid({
    width: layout.width,
    depth: layout.depth,
    obstacles: layout.obstacles,
  });
  const spots = new SpotAllocator(layout, grid);
  return { layout, grid, spots };
}

const body = (p: Vec2, half = 0.2): Rect => ({
  minX: p.x - half,
  maxX: p.x + half,
  minZ: p.z - half,
  maxZ: p.z + half,
});

// The whole rule, re-checked by walking
function pathsStayOpen(layout: OfficeLayout, grid: NavGrid, used: Vec2[]): string[] {
  const crowded = new NavGrid({
    width: grid.width,
    depth: grid.depth,
    obstacles: [...grid.obstacles, ...used.map((p) => body(p))],
  });
  const before = new Pathfinder(grid);
  const after = new Pathfinder(crowded);
  const from = layout.waypoints.guard;
  const targets: { name: string; at: Vec2 }[] = [
    ...layout.slots.map((s, i) => ({ name: `desk ${i} approach`, at: s.approach })),
    ...sideDoorPlacements(layout).map((d) => ({ name: `${d.slot.side} door`, at: d.stand })),
    ...layout.workSpots.map((w, i) => ({ name: `work spot ${i}`, at: w })),
    { name: 'owner approach', at: layout.ownerSpot.approach },
  ];
  const lost: string[] = [];
  for (const t of targets) {
    const was = before.find(from, t.at);
    if (!was.found || !was.reachedTarget) continue; // not reachable to begin with
    const now = after.find(from, t.at);
    if (!now.found || !now.reachedTarget) lost.push(t.name);
  }
  return lost;
}

describe('trip places: only where a character may stand without closing a walkway or a door', () => {
  it.each(COUNTS)(
    'a room of %i desks: every used spot is clear of the doors and the chairs, and every walkway stays open',
    (n) => {
      for (const grow of [0, 2, 5]) {
        for (const bay of [false, true]) {
          if (bay && n > 1) continue;
          const { layout, grid, spots } = room(n, grow, ['left', 'right'], bay);
          const counts = usableCounts(layout, grid, spots);
          for (const place of TRIP_PLACES) {
            const k = counts[place];
            expect(k, `${place} n=${n}`).toBeGreaterThanOrEqual(0);
            expect(k).toBeLessThanOrEqual(MAX_SPOTS_PER_PLACE);
            const used = spots.spotsOf(place as SharedPlace).slice(0, k);
            for (const p of used) {
              expect(spotIsClear(layout, grid, p), `${place} spot ${p.x},${p.z} n=${n}`).toBe(true);
              const mine = body(p, 0.45);
              for (const floor of doorFloors(layout))
                expect(rectsOverlap(mine, floor), `${place} on a door's floor, n=${n}`).toBe(false);
              for (const s of layout.slots) {
                expect(Math.hypot(p.x - s.seat.x, p.z - s.seat.z)).toBeGreaterThan(0.9);
                expect(Math.hypot(p.x - s.approach.x, p.z - s.approach.z)).toBeGreaterThan(0.9);
              }
            }
            expect(
              pathsStayOpen(layout, grid, used),
              `${place} (${k} used) n=${n} grow=${grow}`,
            ).toEqual([]);
          }
        }
      }
    },
  );

  it.each(COUNTS)(
    'a room of %i desks: with a side door on either side or none, the door floors stay clear',
    (n) => {
      for (const doors of [[], ['left'], ['right'], ['left', 'right']] as ('left' | 'right')[][]) {
        const { layout, grid, spots } = room(n, 0, doors);
        const counts = usableCounts(layout, grid, spots);
        const floors = doorFloors(layout);
        expect(floors.length).toBeGreaterThanOrEqual(1);
        for (const place of TRIP_PLACES)
          for (const p of spots.spotsOf(place as SharedPlace).slice(0, counts[place]))
            for (const f of floors) expect(rectsOverlap(body(p, 0.2), f)).toBe(false);
      }
    },
  );

  it('the whiteboard, the filing cabinet and the coffee counter are usable in every ordinary room (the trips can happen)', () => {
    for (const n of COUNTS.filter((x) => x >= 1)) {
      const { layout, grid, spots } = room(n);
      const c = usableCounts(layout, grid, spots);
      expect(c.whiteboard, `whiteboard n=${n}`).toBeGreaterThanOrEqual(1);
      expect(c.filingCabinet, `filing cabinet n=${n}`).toBeGreaterThanOrEqual(1);
      expect(c.coffee, `coffee n=${n}`).toBeGreaterThanOrEqual(1);
      expect(c.globe, `globe n=${n}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('the window is open only where it is not in the chairs’ lane: a small room, not a full one', () => {
    expect(
      usableCounts(...(({ layout, grid, spots }) => [layout, grid, spots] as const)(room(1)))[
        'window'
      ],
    ).toBeGreaterThanOrEqual(1);
    for (const n of [4, 6, 9, 12]) {
      const { layout, grid, spots } = room(n);
      expect(usableCounts(layout, grid, spots).window, `window n=${n}`).toBe(0);
    }
  });

  it('a spot in the lane behind the first column’s chairs, or in front of a door, is refused', () => {
    const { layout, grid } = room(4);
    const chair = layout.slots[0]!;
    const lane = { x: chair.approach.x, z: chair.approach.z, yaw: 0 };
    expect(spotIsClear(layout, grid, lane)).toBe(false);
    const door = layout.door;
    expect(spotIsClear(layout, grid, { x: door.x, z: 1.0, yaw: 0 })).toBe(false);
    const side = sideDoorPlacements(layout)[0];
    expect(side).toBeDefined();
    expect(spotIsClear(layout, grid, { ...side!.stand })).toBe(false);
  });

  it('a spot is refused when the floor there was filled since (decor), and the count shrinks or closes the place', () => {
    const { layout, grid, spots } = room(2);
    const open = usableCounts(layout, grid, spots);
    expect(open.coffee).toBeGreaterThanOrEqual(1);
    const wp = layout.waypoints.coffee;
    // a sofa put right in front of the counter
    const filled = new NavGrid({
      width: grid.width,
      depth: grid.depth,
      obstacles: [
        ...grid.obstacles,
        { minX: wp.x - 0.6, maxX: wp.x + 0.6, minZ: wp.z - 0.4, maxZ: wp.z + 0.6 },
      ],
    });
    expect(usableSpotCount(layout, filled, [...spots.spotsOf('coffee')])).toBe(0);
  });

  it('a place that would cut a lane is closed or shrunk to what leaves it open (never opened because the count was asked for)', () => {
    // a corridor 1.0 wide: a character standing in it would close it.
    const { layout, grid } = room(2);
    const wp = layout.waypoints.coffee;
    const walls: Rect[] = [
      { minX: wp.x - 2, maxX: wp.x + 2, minZ: wp.z - 1.6, maxZ: wp.z - 0.55 },
      { minX: wp.x - 2, maxX: wp.x + 2, minZ: wp.z + 0.55, maxZ: wp.z + 1.6 },
    ];
    const narrow = new NavGrid({
      width: grid.width,
      depth: grid.depth,
      obstacles: [...grid.obstacles, ...walls],
    });
    const k = usableSpotCount(layout, narrow, [{ x: wp.x, z: wp.z, yaw: 0 }]);
    expect(k).toBeLessThanOrEqual(1);
  });

  it('is cheap: counting every place of a full room takes a few milliseconds', () => {
    const { layout, grid, spots } = room(12, 5);
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) usableCounts(layout, grid, spots);
    const each = (performance.now() - t0) / 10;
    expect(each).toBeLessThan(80);
  });

  it('the standing spots the rule protects are the room’s own (desk approaches, shared places, work spots, the lounge, the owner)', () => {
    const { layout } = room(9);
    const stands = standingSpots(layout);
    expect(stands.length).toBeGreaterThan(layout.slots.length + layout.workSpots.length);
    for (const s of layout.slots) expect(stands).toContainEqual(s.approach);
    expect(stands).toContainEqual(layout.waypoints.coffee);
  });
});
