import { describe, expect, it } from 'vitest';
import { Pathfinder } from './pathfinding';
import { OFFICE_ITEMS, fitProblem, itemOf, type OfficeItem } from '@shared/roomStyle/shop';
import { MAX_ROOM_LEVEL, growthMetres } from '@shared/roomStyle/levels';
import {
  MAX_SILL_WINDOWS,
  ROLE_CAPS,
  TOP_SPOTS,
  ZONE_SPOTS,
  allSlotIds,
  plantBudget,
  slotInfo,
  type ItemRole,
} from '@shared/roomStyle/slots';
import {
  WALL_CLEARANCE,
  decorSpots,
  doorFramePoints,
  doorGeometry,
  itemFloorRect,
  keepClearZones,
  loftRect,
  sideDoorPlacements,
  reachableSpots,
  standingSpots,
  wallReservations,
  withSideDoors,
  type DecorSpot,
} from './decorSlots';
import {
  DOOR_BAY,
  MAX_GROW,
  MAX_TESTED_AGENTS,
  POD_SIZE,
  layoutOffice,
  type OfficeLayout,
} from './deskLayout';
import { footprintRect, resolveDef } from './furnitureDefs';
import { homeFrameFor, homeRegion, homeZoom } from './homeView';
import { NavGrid, rectsOverlap, type Rect } from './navGrid';
import { SIDE_DOOR_LEVEL, sideDoorSlots } from '@shared/roomStyle/slots';
import { WINDOW_WIDTH, WINDOW_Y0, doorSpan } from './wallTrim';

const NS = Array.from({ length: MAX_TESTED_AGENTS + 1 }, (_, i) => i);
const GROWS = Array.from({ length: MAX_GROW + 1 }, (_, i) => i);
const LEVELS = Array.from({ length: MAX_ROOM_LEVEL - 1 }, (_, i) => i + 2);
const floorSpots = (spots: readonly DecorSpot[]): DecorSpot[] =>
  spots.filter((s) => s.kind === 'floor');
const layoutOf = (n: number, g: number): OfficeLayout => layoutOffice(n, { grow: { x: g, z: g } });
const atLevel = (level: number, n: number): DecorSpot[] =>
  decorSpots(layoutOf(n, growthMetres(level))).filter((s) => s.minLevel <= level);
const inside = (r: Rect, l: OfficeLayout): boolean =>
  r.minX >= -1e-6 && r.minZ >= -1e-6 && r.maxX <= l.width + 1e-6 && r.maxZ <= l.depth + 1e-6;
const around = (p: { x: number; z: number }, by: number): Rect => ({
  minX: p.x - by,
  maxX: p.x + by,
  minZ: p.z - by,
  maxZ: p.z + by,
});
const inflate = (r: Rect, by: number): Rect => ({
  minX: r.minX - by,
  maxX: r.maxX + by,
  minZ: r.minZ - by,
  maxZ: r.maxZ + by,
});
const isEdgePlant = (id: string): boolean => id.startsWith('planter-') || id === 'plant-front';

function worstItem(spot: DecorSpot): { item: OfficeItem; rect: Rect } | null {
  const info = slotInfo(spot.id)!;
  let best: { item: OfficeItem; rect: Rect } | null = null;
  let area = -1;
  for (const item of OFFICE_ITEMS) {
    if (item.retired || !item.size || fitProblem(item, info) !== null) continue;
    const rect = itemFloorRect(spot, item.size);
    const a = (rect.maxX - rect.minX) * (rect.maxZ - rect.minZ);
    if (a > area) {
      area = a;
      best = { item, rect };
    }
  }
  return best;
}

describe('room growth keeps the room as it was', () => {
  it('grows the floor east and south by the metres asked, and nothing that matters moves', () => {
    for (const n of NS) {
      const base = layoutOffice(n);
      const keep = base.furniture.filter((f) => !isEdgePlant(f.id));
      for (const g of GROWS) {
        const l = layoutOf(n, g);
        expect(l.width, `${n}/${g}`).toBeCloseTo(base.width + g);
        expect(l.depth).toBeCloseTo(base.depth + g);
        expect(l.baseWidth).toBeCloseTo(base.width);
        expect(l.baseDepth).toBeCloseTo(base.depth);
        expect(l.grow).toEqual({ x: g, z: g });
        // The pods spread out over the new floor and the shared corners move into it with them
        expect(l.slots.filter((s) => s.column === 0)).toEqual(base.slots.filter((s) => s.column === 0));
        if (base.slots.length <= POD_SIZE) expect(l.slots).toEqual(base.slots);
        expect(l.windows).toEqual(base.windows);
        expect(l.door).toEqual(base.door);
        for (const id of ['guard', 'whiteboard', 'filingCabinet'] as const)
          expect(l.waypoints[id], id).toEqual(base.waypoints[id]);
        const onWall = (f: { id: string; position: { x: number; z: number } }): boolean =>
          !isEdgePlant(f.id) && (f.position.z < 0.7 || f.position.x < 0.2);
        expect(l.furniture.filter(onWall)).toEqual(keep.filter(onWall));
      }
    }
  });

  it('drops the edge planters and the old corner plant once the floor grows past them, and not before', () => {
    for (const n of NS) {
      const base = layoutOffice(n);
      for (const g of GROWS) {
        const l = layoutOf(n, g);
        const edge = l.furniture.filter((f) => isEdgePlant(f.id));
        if (g === 0)
          expect(edge.length, `${n}/0`).toBe(
            base.furniture.filter((f) => isEdgePlant(f.id)).length,
          );
        else expect(edge, `${n}/${g}`).toEqual([]);
      }
    }
    // no row of planters along the open front edges at any size (user
    for (const n of NS) {
      const base = layoutOffice(n);
      expect(base.furniture.filter((f) => f.id.startsWith('planter-'))).toEqual([]);
      expect(base.furniture.filter((f) => f.kind === 'plant').length).toBeLessThanOrEqual(4);
    }
    // the corner plants of the walls stay
    const grown = layoutOf(4, 3);
    for (const id of ['plant-1', 'plant-tall'])
      expect(grown.furniture.some((f) => f.id === id)).toBe(true);
  });

  it('is the old room with no growth, and clamps nonsense', () => {
    const base = layoutOffice(4);
    expect(base.grow).toEqual({ x: 0, z: 0 });
    expect(layoutOffice(4, { grow: { x: 99, z: -3 } }).grow).toEqual({ x: MAX_GROW, z: 0 });
    expect(layoutOffice(4, { grow: { x: Number.NaN, z: 1.4 } }).grow).toEqual({ x: 0, z: 1 });
  });

  it('keeps the seat plan valid: the same desks, seats and lounge places at every level', () => {
    for (let level = 1; level <= MAX_ROOM_LEVEL; level++) {
      const g = growthMetres(level);
      for (const n of [1, 2, 5, 9, 12]) {
        const l = layoutOffice(n, { grow: { x: g, z: g } });
        const base = layoutOffice(n);
        // the same desks in the same pods, facing the same way (where a pod stands grows with the
        // room)
        expect(l.slots.map((s) => [s.index, s.column, s.row, s.rotation, s.seat.yaw])).toEqual(
          base.slots.map((s) => [s.index, s.column, s.row, s.rotation, s.seat.yaw]),
        );
        expect(l.lounge.map((s) => [s.index, s.kind])).toEqual(base.lounge.map((s) => [s.index, s.kind]));
        expect(l.agentCount).toBe(base.agentCount);
      }
    }
  });
});

describe.each(NS)('the decor spots of a room for %i desks', (n) => {
  for (const g of GROWS) {
    describe(`grown ${g} m`, () => {
      const layout = layoutOf(n, g);
      const spots = decorSpots(layout);
      const floor = floorSpots(spots);

      it('offers only known slots, once, of the kind the table says', () => {
        const known = new Set(allSlotIds());
        const seen = new Set<string>();
        for (const s of spots) {
          expect(known.has(s.id), s.id).toBe(true);
          expect(seen.has(s.id), `${s.id} twice`).toBe(false);
          seen.add(s.id);
          const info = slotInfo(s.id)!;
          expect(s.kind).toBe(info.kind);
          expect(s.minLevel).toBe(info.minLevel);
        }
      });

      it('keeps every floor spot inside the room and off desks, furniture and the aisles', () => {
        const zones = keepClearZones(layout);
        const zonesAtWall = keepClearZones(layout, { workSpots: false });
        for (const s of floor) {
          const r = s.rect!;
          expect(inside(r, layout), `${s.id} inside`).toBe(true);
          for (const o of layout.obstacles)
            expect(rectsOverlap(o, r), `${s.id} overlaps furniture`).toBe(false);
          for (const z of s.flush ? zonesAtWall : zones)
            expect(rectsOverlap(z, r), `${s.id} in a keep-clear zone`).toBe(false);
        }
        // no two floor spots overlap (the cells of a wall run touch, they do not overlap)
        for (let i = 0; i < floor.length; i++)
          for (let j = i + 1; j < floor.length; j++)
            expect(
              rectsOverlap(floor[i]!.rect!, floor[j]!.rect!),
              `${floor[i]!.id} / ${floor[j]!.id}`,
            ).toBe(false);
      });

      it('keeps every floor spot clear of the loft (so Level 9 takes no spot away)', () => {
        const loft = loftRect(layout);
        const zone = {
          minX: loft.minX - 0.1,
          maxX: loft.maxX + 0.1,
          minZ: loft.minZ - 1.0,
          maxZ: loft.maxZ + 0.1,
        };
        for (const s of floor)
          expect(rectsOverlap(zone, s.rect!), `${s.id} is under the loft`).toBe(false);
      });

      it('leaves the lane in front of the door empty', () => {
        const door = doorSpan(layout);
        const lane: Rect = { minX: door.from - 0.3, maxX: door.to + 0.3, minZ: 0, maxZ: 1.6 };
        for (const s of floor)
          expect(rectsOverlap(lane, s.rect!), `${s.id} in the door lane`).toBe(false);
        for (const s of spots.filter((x) => x.kind === 'wall' && x.wall === 'z0'))
          expect(s.x + 0.65 <= door.from || s.x - 0.65 >= door.to, `${s.id} over the door`).toBe(
            true,
          );
      });

      it('keeps every standing spot reachable from the door with every spot filled', () => {
        const stops = standingSpots(layout);
        const before = reachableSpots(
          new NavGrid({ width: layout.width, depth: layout.depth, obstacles: layout.obstacles }),
          layout,
          stops,
        );
        const full = new NavGrid({
          width: layout.width,
          depth: layout.depth,
          obstacles: [...layout.obstacles, ...floor.map((s) => s.rect!)],
        });
        const after = reachableSpots(full, layout, stops);
        stops.forEach((p, i) => {
          if (before[i]) expect(after[i], `stop ${i} at ${p.x},${p.z} was cut off`).toBe(true);
        });
        // and the path finder (what the crowd walks) agrees
        const pf = new Pathfinder(full);
        const door = layout.waypoints.guard;
        for (const s of layout.slots) {
          const r = pf.find(door, s.approach);
          expect(r.reachedTarget, `door -> seat ${s.index}`).toBe(true);
        }
        for (const l of layout.lounge) expect(pf.find(door, l.approach).reachedTarget).toBe(true);
        for (const w of Object.values(layout.waypoints))
          expect(pf.find(door, w).reachedTarget, 'a waypoint').toBe(true);
      });

      it('hangs wall things clear of the door, the windows and what is already on the wall', () => {
        const res = wallReservations(layout);
        for (const s of spots.filter((x) => x.kind === 'wall')) {
          const c = s.wall === 'z0' ? s.x : s.z;
          const boxes = s.wall === 'z0' ? res.z0 : res.x0;
          for (const b of boxes) {
            const along = Math.min(c + 0.65, b.to) - Math.max(c - 0.65, b.from) > 0.05;
            const high = Math.min(s.y + 0.45, b.y1) - Math.max(s.y - 0.45, b.y0) > 0.05;
            expect(along && high, `${s.id} hits something on the wall`).toBe(false);
          }
          expect(c + 0.65).toBeLessThanOrEqual(
            (s.wall === 'z0' ? layout.width : layout.depth) - 0.1 + 1e-9,
          );
        }
        for (const zc of layout.windows)
          for (const s of spots.filter((x) => x.kind === 'wall' && x.wall === 'x0'))
            expect(Math.abs(s.z - zc), `${s.id} by a window`).toBeGreaterThanOrEqual(
              0.65 + WINDOW_WIDTH / 2,
            );
      });

      it('has a desk spot per desk, a shelf top, and the coffee table when there is one', () => {
        const desks = spots.filter((s) => s.id.startsWith('surf.desk-'));
        expect(desks.map((s) => s.id).sort()).toEqual(
          layout.slots.map((_, i) => `surf.desk-${i}`).sort(),
        );
        expect(spots.some((s) => s.id === 'surf.shelf')).toBe(true);
        expect(spots.some((s) => s.id === 'surf.table')).toBe(
          layout.furniture.some((f) => f.id === 'coffee-table'),
        );
        // a desk spot is on the desk top
        layout.slots.forEach((slot, i) => {
          const s = spots.find((x) => x.id === `surf.desk-${i}`)!;
          expect(s.x).toBeGreaterThan(slot.footprint.minX - 1e-6);
          expect(s.x).toBeLessThan(slot.footprint.maxX + 1e-6);
          expect(s.z).toBeGreaterThan(slot.footprint.minZ - 1e-6);
          expect(s.z).toBeLessThan(slot.footprint.maxZ + 1e-6);
          expect(s.y).toBeCloseTo(0.6);
        });
      });
    });
  }
});

describe('spots never move or vanish as the room grows (but where the desks spread to)', () => {
  // The pods spread out over the floor a room grows
  const movesWithFurniture = (id: string): boolean =>
    id.startsWith('surf.desk-') || id === 'surf.table' || id === 'rug.lounge';
  for (const n of NS) {
    it(`for ${n} desks: growing only adds spots, exactly where they were`, () => {
      let before = decorSpots(layoutOf(n, 1));
      for (let g = 2; g <= MAX_GROW; g++) {
        const layout = layoutOf(n, g);
        const after = decorSpots(layout);
        // a desk with its chair and the lane behind it
        const desks = layout.slots.map((s) => inflate(s.footprint, 1.3));
        for (const s of before) {
          const same = after.find((x) => x.id === s.id);
          if (!same) {
            expect(s.kind, `${s.id} vanished going from ${g - 1} to ${g} m`).toBe('floor');
            expect(
              desks.some((d) => rectsOverlap(d, s.rect!)),
              `${s.id} vanished going from ${g - 1} to ${g} m, and no desk is near it`,
            ).toBe(true);
            continue;
          }
          if (movesWithFurniture(s.id)) continue;
          expect([same.x, same.z, same.yaw, same.y], s.id).toEqual([s.x, s.z, s.yaw, s.y]);
          expect(same.rect).toEqual(s.rect);
        }
        before = after;
      }
    });
  }
});

describe('the layout composes at every level, with every spot filled', () => {
  for (const level of LEVELS) {
    describe(`Level ${level}`, () => {
      for (const n of [0, 1, 2, 4, 6, 9, 12]) {
        const layout = layoutOf(n, growthMetres(level));
        const spots = atLevel(level, n);
        const floor = floorSpots(spots);
        // every floor spot filled with the biggest thing that may stand in it (the worst case)
        const filled = floor.flatMap((spot) => {
          const w = worstItem(spot);
          return w ? [{ spot, ...w }] : [];
        });

        it(`${n} desks: no two items overlap (the real footprints), and none stands on the furniture`, () => {
          for (let i = 0; i < filled.length; i++) {
            for (const o of layout.obstacles)
              expect(rectsOverlap(o, filled[i]!.rect), `${filled[i]!.spot.id} on furniture`).toBe(
                false,
              );
            for (let j = i + 1; j < filled.length; j++)
              expect(
                rectsOverlap(filled[i]!.rect, filled[j]!.rect),
                `${filled[i]!.spot.id} (${filled[i]!.item.id}) / ${filled[j]!.spot.id} (${filled[j]!.item.id})`,
              ).toBe(false);
          }
        });

        it(`${n} desks: the walkways from the door to the desks, the lounge and the room's places stay open`, () => {
          const grid = new NavGrid({
            width: layout.width,
            depth: layout.depth,
            obstacles: [...layout.obstacles, ...filled.map((f) => f.rect)],
          });
          const pf = new Pathfinder(grid);
          const door = layout.waypoints.guard;
          for (const s of layout.slots)
            expect(pf.find(door, s.approach).reachedTarget, `door -> desk ${s.index}`).toBe(true);
          for (const l of layout.lounge)
            expect(pf.find(door, l.approach).reachedTarget, 'door -> lounge').toBe(true);
          expect(pf.find(door, layout.ownerSpot.approach).reachedTarget, 'door -> beanbag').toBe(
            true,
          );
          for (const [name, w] of Object.entries(layout.waypoints))
            expect(pf.find(door, w).reachedTarget, `door -> ${name}`).toBe(true);
          const stops = standingSpots(layout);
          const before = reachableSpots(
            new NavGrid({ width: layout.width, depth: layout.depth, obstacles: layout.obstacles }),
            layout,
            stops,
          );
          const after = reachableSpots(grid, layout, stops);
          stops.forEach((_, i) => {
            if (before[i]) expect(after[i], `stop ${i}`).toBe(true);
          });
        });

        it(`${n} desks: wall pieces touch their wall, and nothing stands in the middle of the open floor`, () => {
          for (const f of filled) {
            if (f.spot.flush === 'z0')
              expect(f.rect.minZ, `${f.spot.id} (${f.item.id}) against the wall`).toBeCloseTo(
                WALL_CLEARANCE,
                5,
              );
            if (f.spot.flush === 'x0')
              expect(f.rect.minX, `${f.spot.id} (${f.item.id}) against the wall`).toBeCloseTo(
                WALL_CLEARANCE,
                5,
              );
            // a piece that is not flush belongs to a group
            if (!f.spot.flush) {
              const zone = ZONE_SPOTS.find((z) => z.id === f.spot.id)!;
              const group = zone.id.split('.')[0]!;
              const mates = floor.filter((o) => o.id !== f.spot.id && o.id.split('.')[0] === group);
              const near = floor.some(
                (o) =>
                  o.id !== f.spot.id &&
                  o.rect !== null &&
                  rectsOverlap(inflate(f.spot.rect!, 1.6), o.rect),
              );
              expect(mates.length > 0 || near, `${f.spot.id} stands alone`).toBe(true);
            }
          }
          for (const s of spots.filter((x) => x.kind === 'wall'))
            expect(s.wall, s.id).toBeDefined();
        });

        it(`${n} desks: each rug lies under a group, and the group stands whole`, () => {
          const rugs = spots.filter((s) => s.kind === 'rug' && s.id !== 'rug.door');
          for (const rug of rugs) {
            const under: string[] = [];
            for (const f of filled)
              if (
                ['sofa', 'sofaLong', 'chair', 'table', 'pouf'].includes(f.item.role) &&
                rectsOverlap(rug.rect!, f.rect)
              )
                under.push(f.spot.id);
            // the old lounge's own furniture counts too (the sofa, the beanbag, the table of the
            // room)
            for (const f of layout.furniture)
              if (
                ['sofa', 'beanbag', 'coffeeTable'].includes(f.kind) &&
                f.footprint &&
                rectsOverlap(rug.rect!, f.footprint)
              )
                under.push(f.id);
            expect(under.length, `${rug.id} lies under nothing`).toBeGreaterThan(0);
          }
          // the island is whole or absent: its rug, sofa and table come and go together
          const ids = new Set(spots.map((s) => s.id));
          expect(ids.has('rug.island'), 'island rug').toBe(
            ids.has('island.table') || ids.has('island.sofa'),
          );
          if (level >= 6) {
            for (const id of ['island.sofa', 'island.table', 'island.chair-w'])
              expect(ids.has(id), `${id} at Level ${level} for ${n} desks`).toBe(true);
          }
        });

        it(`${n} desks: seats face their table or their group, and nothing faces a wall`, () => {
          for (const s of floor) {
            const info = slotInfo(s.id)!;
            const seat = info.accepts.some((r) =>
              ['sofa', 'sofaLong', 'chair', 'pouf'].includes(r),
            );
            if (!seat) continue;
            const face = { x: Math.sin(s.yaw), z: Math.cos(s.yaw) };
            if (s.focus) {
              const target = spots.find((o) => o.id === s.focus);
              if (!target) continue;
              const dx = target.x - s.x;
              const dz = target.z - s.z;
              const len = Math.hypot(dx, dz);
              const cos = (face.x * dx + face.z * dz) / len;
              // within 50 degrees of the line to what it faces
              expect(cos, `${s.id} does not face ${s.focus}`).toBeGreaterThan(
                Math.cos((50 * Math.PI) / 180),
              );
            } else {
              // no wall within a step and a half in front of it
              const ahead = { x: s.x + face.x * 1.5, z: s.z + face.z * 1.5 };
              expect(ahead.x > 0.05 && ahead.z > 0.05, `${s.id} faces a wall`).toBe(true);
            }
          }
        });
      }
    });
  }
});

describe('plants and clutter are held to a budget', () => {
  it('offers at most the plant budget of spots that take a plant at every level, for every desk count', () => {
    for (const level of LEVELS)
      for (const n of NS) {
        const plants = atLevel(level, n).filter((s) =>
          slotInfo(s.id)!.accepts.some((r) => r === 'plant' || r === 'smallPlant'),
        );
        expect(plants.length, `Level ${level}, ${n} desks`).toBeLessThanOrEqual(plantBudget(level));
      }
  });

  it('never has two identical kinds of thing side by side: each role has a small cap of spots', () => {
    for (const role of Object.keys(ROLE_CAPS) as ItemRole[]) {
      const takes = allSlotIds().filter((id) => slotInfo(id)!.accepts.includes(role));
      expect(takes.length, role).toBeLessThanOrEqual(ROLE_CAPS[role]!);
    }
  });

  it('keeps the whole floor of the top level to under thirty pieces', () => {
    for (const n of NS) {
      const spots = atLevel(10, n);
      expect(floorSpots(spots).length, `${n} desks`).toBeLessThanOrEqual(28);
      expect(
        spots.filter((s) => s.kind === 'wall').length,
        `${n} desks, walls`,
      ).toBeLessThanOrEqual(20);
    }
  });
});

describe('there is always somewhere to put things', () => {
  it("opens a rug place, the shelf top and desk tops at level 2 for every desk count (the new metre is the side doors')", () => {
    for (const n of NS) {
      const spots = atLevel(2, n);
      expect(
        spots.some((s) => s.id === 'surf.shelf'),
        `${n} desks, the shelf`,
      ).toBe(true);
      expect(
        spots.some((s) => s.kind === 'rug'),
        `${n} desks, a rug`,
      ).toBe(true);
    }
  });

  it('opens at least two wall spots at level 3 for every room of two desks or more, and one for the empty and the one-desk room (their one free stretch of left wall is where the left door goes)', () => {
    for (const n of NS)
      expect(
        atLevel(3, n).filter((s) => s.kind === 'wall').length,
        `${n} desks`,
      ).toBeGreaterThanOrEqual(n <= 1 ? 1 : 2);
  });

  it('opens the lounge island at level 6 and more of its seats at 8, for every desk count', () => {
    for (const n of NS) {
      const ids6 = new Set(atLevel(6, n).map((s) => s.id));
      for (const id of [
        'island.sofa',
        'island.table',
        'island.chair-w',
        'island.lamp',
        'rug.island',
      ])
        expect(ids6.has(id), `${id}, ${n} desks`).toBe(true);
      const ids8 = new Set(atLevel(8, n).map((s) => s.id));
      for (const id of ['island.chair-e', 'island.pouf', 'sw.4', 'ne.4'])
        expect(ids8.has(id), `${id}, ${n} desks`).toBe(true);
      expect(
        new Set(atLevel(10, n).map((s) => s.id)).has('plaza.corner'),
        `corner sofa, ${n} desks`,
      ).toBe(true);
    }
  });

  it("opens each wall run cell with its metre of floor (the first metre is the door's), and the coffee corner at Level 4", () => {
    for (const n of NS) {
      for (const level of [2, 4, 6, 8, 10]) {
        const ids = new Set(atLevel(level, n).map((s) => s.id));
        for (let k = 2; k <= level / 2; k++) {
          expect(ids.has(`ne.${k}`), `ne.${k} at Level ${level}, ${n} desks`).toBe(true);
          expect(ids.has(`sw.${k}`), `sw.${k} at Level ${level}, ${n} desks`).toBe(true);
        }
      }
      expect(new Set(atLevel(4, n).map((s) => s.id)).has('coffee.stool'), `stool, ${n} desks`).toBe(
        true,
      );
    }
  });

  it('has a dozen or so floor spots by the top level', () => {
    for (const n of NS)
      expect(floorSpots(atLevel(10, n)).length, `${n} desks`).toBeGreaterThanOrEqual(15);
  });
});

describe('what the shop sells really fits the spots it goes in (real model sizes)', () => {
  const floorItems = OFFICE_ITEMS.filter((i) => i.model && i.kinds.includes('floor') && !i.retired);

  it('keeps the real footprint of every floor item inside its spot, at every spot yaw', () => {
    for (const item of floorItems) {
      const def = resolveDef(item.model!)!;
      expect(def, item.id).not.toBeNull();
      for (const n of [2, 9]) {
        for (const spot of floorSpots(decorSpots(layoutOf(n, MAX_GROW)))) {
          const info = slotInfo(spot.id)!;
          if (fitProblem(item, info) !== null || !item.size) continue;
          const at = { x: spot.x, z: spot.z, flush: spot.flush };
          // where the piece really stands: its back on the wall for a flush spot
          const c =
            spot.flush === 'z0'
              ? { x: at.x, z: WALL_CLEARANCE + item.size.d / 2 }
              : spot.flush === 'x0'
                ? { x: WALL_CLEARANCE + item.size.d / 2, z: at.z }
                : { x: at.x, z: at.z };
          const fp = footprintRect(def, c.x, c.z, spot.yaw);
          if (!fp) continue;
          const r = spot.rect!;
          const ok =
            fp.minX >= r.minX - 0.011 &&
            fp.maxX <= r.maxX + 0.011 &&
            fp.minZ >= r.minZ - 0.011 &&
            fp.maxZ <= r.maxZ + 0.011;
          expect(ok, `${item.id} spills out of ${spot.id} (${n} desks)`).toBe(true);
        }
      }
    }
  });

  it('keeps every walkway open with the biggest real item in every floor spot', () => {
    for (const n of [1, 4, 9, 12]) {
      const layout = layoutOf(n, MAX_GROW);
      const rects: Rect[] = [];
      for (const spot of floorSpots(decorSpots(layout))) {
        const w = worstItem(spot);
        if (w) rects.push(w.rect);
      }
      const stops = standingSpots(layout);
      const before = reachableSpots(
        new NavGrid({ width: layout.width, depth: layout.depth, obstacles: layout.obstacles }),
        layout,
        stops,
      );
      const after = reachableSpots(
        new NavGrid({
          width: layout.width,
          depth: layout.depth,
          obstacles: [...layout.obstacles, ...rects],
        }),
        layout,
        stops,
      );
      stops.forEach((_, i) => {
        if (before[i]) expect(after[i], `${n} desks, stop ${i}`).toBe(true);
      });
      for (const r of rects) {
        for (const o of layout.obstacles) expect(rectsOverlap(inflate(o, 0.01), r)).toBe(false);
      }
    }
  });

  it('knows every item by its table entry', () => {
    for (const z of ZONE_SPOTS) expect(slotInfo(z.id), z.id).not.toBeNull();
    expect(itemOf('loungeSofa')).not.toBeNull();
  });
});

/** A room with both neighbours */
const withDoors = (n: number, g: number): OfficeLayout =>
  layoutOffice(n, { grow: { x: g, z: g }, doorBay: true });

describe('the side doors of the connected rooms', () => {
  it('exposes the two door slots from the pure model: both, from Level 1 to the top', () => {
    expect(SIDE_DOOR_LEVEL).toBe(1);
    for (let level = 1; level <= MAX_ROOM_LEVEL; level++) {
      const slots = sideDoorSlots(level);
      expect(slots.map((d) => [d.id, d.side, d.wall])).toEqual([
        ['door.left', 'left', 'x0'],
        ['door.right', 'right', 'z0'],
      ]);
      for (const d of slots) {
        expect(d.width).toBeCloseTo(0.92);
        expect(d.height).toBeCloseTo(1.92);
        expect(d.minLevel).toBe(1);
      }
    }
    expect(sideDoorSlots(0)).toEqual([]);
    expect(sideDoorSlots(1)).toEqual(sideDoorSlots(10));
  });

  it('finds a left door in every room, and a right door in every room of two or more desks', () => {
    for (const n of NS) {
      const doors = sideDoorPlacements(layoutOffice(n));
      expect(doors.map((d) => d.slot.side).includes('left'), `${n} desks, left`).toBe(true);
      if (n >= 2)
        expect(
          doors.map((d) => d.slot.side),
          `${n} desks`,
        ).toEqual(['left', 'right']);
    }
  });

  it('gives the empty and the one-desk room their right door with the door bay, and nothing else changes', () => {
    for (const n of [0, 1]) {
      const plain = layoutOffice(n);
      expect(sideDoorPlacements(plain).map((d) => d.slot.side)).toEqual(['left']);
      const bay = layoutOffice(n, { doorBay: true });
      expect(sideDoorPlacements(bay).map((d) => d.slot.side)).toEqual(['left', 'right']);
      expect(bay.width).toBeCloseTo(plain.width + DOOR_BAY);
      expect(bay.depth).toBe(plain.depth);
      // the desk, the lounge, the windows and every waypoint but the filing cabinet's stay where
      // they were
      expect(bay.slots).toEqual(plain.slots);
      expect(bay.windows).toEqual(plain.windows);
      expect(bay.waypoints.guard).toEqual(plain.waypoints.guard);
      expect(bay.waypoints.whiteboard).toEqual(plain.waypoints.whiteboard);
      expect(bay.waypoints.globe).toEqual(plain.waypoints.globe);
      const was = new Map(plain.furniture.map((f) => [f.id, f]));
      const moved = bay.furniture
        .filter((f) => {
          const old = was.get(f.id);
          return (
            old !== undefined &&
            (f.position.x !== old.position.x || f.position.z !== old.position.z)
          );
        })
        .map((f) => f.id)
        .sort();
      // only the east end moves (the edge planters are re-spaced to the wider room, so they are not
      // counted)
      expect(moved.filter((id) => !id.startsWith('planter-'))).toEqual(
        [
          'bin',
          'coffee-counter',
          'coffee-stool',
          'filing-cabinet',
          'floor-lamp',
          'plant-2',
          'shelf-cabinet',
        ].sort(),
      );
      // everything else is where it was
      for (const f of plain.furniture) {
        if (moved.includes(f.id) || f.id.startsWith('planter-')) continue;
        const now = bay.furniture.find((g) => g.id === f.id);
        expect(now?.position, f.id).toEqual(f.position);
      }
      // the left door is where it was
      expect(sideDoorPlacements(bay)[0]?.along).toBe(sideDoorPlacements(plain)[0]?.along);
    }
  });

  it('does not change a room with no right neighbour, nor any room of two or more desks (the flag is for the one-desk room only)', () => {
    for (const n of [2, 5, 9, 12]) {
      const a = layoutOffice(n);
      const b = layoutOffice(n, { doorBay: true });
      expect(b.width).toBe(a.width);
      expect(b.obstacles).toEqual(a.obstacles);
    }
  });

  it('puts each door in a free span of its own wall at Level 1: nothing on the wall at its height, nothing on the floor in front', () => {
    for (const n of NS) {
      const layout = withDoors(n, 0);
      for (const d of sideDoorPlacements(layout)) {
        const length = d.slot.wall === 'z0' ? layout.baseWidth : layout.baseDepth;
        // inside the room's own wall, not on a corner
        expect(d.casingFrom, `${n} desks ${d.slot.id}`).toBeGreaterThan(0.1);
        expect(d.casingTo, `${n} desks ${d.slot.id}`).toBeLessThan(length - 0.1);
        expect(d.to - d.from).toBeCloseTo(0.92);
        // the wall: no window or curtain, no front door, no picture, no mail slot, no board, no
        // clock, no tall piece
        const res = wallReservations(layout)[d.slot.wall];
        const mine = res.filter((b) => Math.abs((b.from + b.to) / 2 - d.along) < 0.001);
        expect(mine.length, 'only its own reservation is centred on it').toBeLessThanOrEqual(1);
        const others = res.filter(
          (b) => !(b.y0 === 0 && b.y1 === 2.6 && Math.abs(b.from - (d.from - 0.4)) < 1e-6),
        );
        for (const b of others) {
          if (b.y1 <= 0 || b.y0 >= 2.45) continue;
          expect(
            Math.min(d.casingTo, b.to) - Math.max(d.casingFrom, b.from) <= 0.05,
            `${n} desks: ${d.slot.id} (${d.casingFrom}..${d.casingTo}) hits a wall piece ${b.from}..${b.to}`,
          ).toBe(true);
        }
        if (d.slot.wall === 'x0')
          for (const zc of layout.windows)
            expect(Math.abs(zc - d.along)).toBeGreaterThan(WINDOW_WIDTH / 2 + 0.46);
        // the floor: no desk, no piece of furniture, no seat in the doorway
        for (const o of layout.obstacles)
          expect(rectsOverlap(o, d.rect), `${n} desks, ${d.slot.id} floor`).toBe(false);
        for (const s of layout.slots)
          expect(rectsOverlap(d.rect, around(s.seat, 0.4)), `${d.slot.id} on a seat`).toBe(false);
        // the doorway is on the floor: the door's stand is inside the room, in front of the wall
        expect(d.stand.x).toBeGreaterThan(0);
        expect(d.stand.z).toBeGreaterThan(0);
        expect(d.through.x < 0 || d.through.z < 0, 'the doorway is behind the wall').toBe(true);
      }
    }
  });

  it('puts every door where the home view looks: the home frame takes the doors in, and a room of a whole pod or more keeps its zoom', () => {
    for (const n of NS) {
      const layout = withSideDoors(layoutOffice(n, { doorBay: true }), ['left', 'right']);
      expect(layout.sideDoors, `${n} desks`).toHaveLength(2);
      for (const [w, h] of [
        [15.04, 9.4],
        [16.7, 9.4],
      ] as const) {
        const before = homeZoom(homeFrameFor(layout), w, h);
        const after = homeZoom(homeFrameFor(layout, null, doorFramePoints(layout.sideDoors)), w, h);
        expect(after, `${n} desks at ${w}x${h}`).toBeLessThanOrEqual(before + 1e-9);
        // a room of a whole pod or more keeps its zoom
        if (n >= POD_SIZE) expect(after / before, `${n} desks at ${w}x${h}`).toBeGreaterThan(0.95);
        else expect(after, `${n} desks at ${w}x${h}`).toBeGreaterThan(before * 0.75);
      }
      // and the doors are where a door can be seen
      const region = homeRegion(layout);
      for (const d of layout.sideDoors) {
        const mid = (d.from + d.to) / 2;
        if (n >= 2)
          expect(mid, `${n} desks ${d.side}`).toBeLessThanOrEqual(
            (d.wall === 'z0' ? region.maxX : region.maxZ) + 0.6,
          );
      }
    }
  });

  it('keeps the door in the same place at every grown size and every level', () => {
    for (const n of NS) {
      const base = sideDoorPlacements(withDoors(n, 0));
      for (const g of GROWS) {
        const grown = sideDoorPlacements(withDoors(n, g));
        expect(grown.map((d) => [d.slot.id, d.along, d.signWidth])).toEqual(
          base.map((d) => [d.slot.id, d.along, d.signWidth]),
        );
      }
    }
  });

  it('gives the sign over each door as much of the free wall as there is, between the casing and 1.6 m', () => {
    for (const n of NS) {
      const layout = withDoors(n, 0);
      for (const d of sideDoorPlacements(layout)) {
        expect(d.signWidth, `${n} desks ${d.slot.id}`).toBeGreaterThanOrEqual(
          0.92 + 2 * 0.075 - 1e-9,
        );
        expect(d.signWidth).toBeLessThanOrEqual(1.6);
        // the sign touches no wall piece at its height
        const half = d.signWidth / 2;
        const length = d.slot.wall === 'z0' ? layout.baseWidth : layout.baseDepth;
        expect(d.along - half).toBeGreaterThanOrEqual(0);
        expect(d.along + half).toBeLessThanOrEqual(length);
      }
    }
  });

  it('builds only the sides asked for, and only the doors the layout has', () => {
    const layout = layoutOffice(4);
    expect(layout.sideDoors).toEqual([]);
    expect(withSideDoors(layout, []).sideDoors).toEqual([]);
    const left = withSideDoors(layout, ['left']);
    expect(left.sideDoors.map((d) => [d.side, d.wall])).toEqual([['left', 'x0']]);
    const both = withSideDoors(layout, ['left', 'right']);
    expect(both.sideDoors.map((d) => [d.side, d.wall])).toEqual([
      ['left', 'x0'],
      ['right', 'z0'],
    ]);
    const door = sideDoorPlacements(layout).find((d) => d.slot.side === 'left')!;
    expect(both.sideDoors[0]).toMatchObject({ from: door.from, to: door.to });
    // a copy of the layout: nothing else changed (the same desks, the same obstacle list)
    expect(both.obstacles).toBe(layout.obstacles);
    expect(both.slots).toBe(layout.slots);
    // a side the room has no wall for is simply not built (a one-desk room without the bay has no
    // right door)
    expect(withSideDoors(layoutOffice(1), ['right']).sideDoors).toEqual([]);
  });

  it('describes a door geometry: the opening, its casing, the clear floor, where to stand and the doorway', () => {
    const slot = sideDoorSlots(1)[1]!;
    const g = doorGeometry(slot, 4.5);
    expect(g.from).toBeCloseTo(4.04);
    expect(g.to).toBeCloseTo(4.96);
    expect(g.casingFrom).toBeCloseTo(4.04 - 0.075);
    expect(g.casingTo).toBeCloseTo(4.96 + 0.075);
    expect(g.rect.minZ).toBe(0);
    expect(g.rect.maxZ).toBeCloseTo(1.4);
    expect(g.stand).toMatchObject({ x: 4.5, yaw: Math.PI });
    expect(g.stand.z).toBeCloseTo(0.84);
    expect(g.through).toEqual({ x: 4.5, z: -0.3 });
    const left = doorGeometry(sideDoorSlots(1)[0]!, 3.5);
    expect(left.rect.minX).toBe(0);
    expect(left.stand.x).toBeCloseTo(0.84);
    expect(left.stand.yaw).toBeCloseTo(-Math.PI / 2);
    expect(left.through).toEqual({ x: -0.3, z: 3.5 });
  });

  for (const level of [1, ...LEVELS]) {
    for (const n of [0, 1, 2, 4, 6, 9, 12]) {
      it(`Level ${level}, ${n} desks: no wall piece, shelf, aquarium or floor piece stands at a door, and the way to each door is open`, () => {
        const layout = withDoors(n, growthMetres(level));
        const doors = sideDoorPlacements(layout);
        expect(doors.map((d) => d.slot.side)).toEqual(['left', 'right']);
        const spots = decorSpots(layout).filter((s) => s.minLevel <= level);
        const floor = floorSpots(spots);
        // wall pieces: not over a door span (nor within a hand's breadth of it)
        for (const d of doors)
          for (const w of spots.filter((x) => x.kind === 'wall' && x.wall === d.slot.wall)) {
            const c = w.wall === 'z0' ? w.x : w.z;
            expect(c + 0.65 <= d.from || c - 0.65 >= d.to, `${w.id} hangs over ${d.slot.id}`).toBe(
              true,
            );
          }
        // floor pieces, the biggest thing that may stand in each spot: not in the doorway's floor
        const filled = floor.flatMap((spot) => {
          const w = worstItem(spot);
          return w ? [w.rect] : [];
        });
        for (const d of doors)
          for (const r of filled) expect(rectsOverlap(d.rect, r), `${d.slot.id}`).toBe(false);
        // and the door can be walked up to from the front door, with every spot filled
        const grid = new NavGrid({
          width: layout.width,
          depth: layout.depth,
          obstacles: [...layout.obstacles, ...filled],
        });
        const pf = new Pathfinder(grid);
        for (const d of doors) {
          expect(
            pf.find(layout.waypoints.guard, d.stand).reachedTarget,
            `front door -> ${d.slot.id}`,
          ).toBe(true);
          // from the desks and the middle of the room too
          for (const slot of layout.slots)
            expect(
              pf.find(slot.approach, d.stand).reachedTarget,
              `desk ${slot.index} -> ${d.slot.id}`,
            ).toBe(true);
          expect(
            pf.find(layout.waypoints.globe, d.stand).reachedTarget,
            `middle -> ${d.slot.id}`,
          ).toBe(true);
        }
      });
    }
  }
});

describe('the window sills, the tops of tables and bookcases, and the spots added later (Cosmetics v2)', () => {
  it('gives every window of every room two sill spots on its ledge, facing into the room', () => {
    for (const n of NS) {
      const layout = layoutOf(n, 5);
      const sills = decorSpots(layout).filter((s) => s.id.startsWith('sill.'));
      expect(sills.length, `${n} desks`).toBe(Math.min(layout.windows.length, MAX_SILL_WINDOWS) * 2);
      sills.forEach((s) => {
        const w = Number(s.id.slice(5, 6));
        const zc = layout.windows[w]!;
        expect(s.kind).toBe('surface');
        expect(s.y).toBeCloseTo(WINDOW_Y0, 5);
        expect(s.x).toBeGreaterThan(0);
        expect(s.x).toBeLessThan(0.2);
        expect(Math.abs(s.z - zc), s.id).toBeLessThan(WINDOW_WIDTH / 2);
        expect(s.yaw).toBeCloseTo(Math.PI / 2, 5);
        expect(s.minLevel).toBe(2);
        expect(s.rect).toBeNull(); // nothing on a sill blocks the floor
      });
    }
  });

  it('offers the top of a piece only where that piece can stand, standing on that piece’s own top', () => {
    for (const n of [0, 2, 4, 8]) {
      const spots = decorSpots(layoutOf(n, 5));
      const ids = new Set(spots.map((s) => s.id));
      const tops = spots.filter((s) => s.id.startsWith('top.'));
      for (const t of tops) {
        const anchor = TOP_SPOTS.find((x) => x.id === t.id)!.anchor;
        expect(ids.has(anchor), `${t.id} needs ${anchor}`).toBe(true);
        expect(t.support).toMatchObject({ slot: anchor, y: 0 });
        expect(t.kind).toBe('surface');
        const base = spots.find((s) => s.id === anchor)!;
        // it stands on the piece: inside the floor the piece's spot reserves
        expect(base.rect).not.toBeNull();
        expect(t.x).toBeGreaterThanOrEqual(base.rect!.minX - 0.05);
        expect(t.x).toBeLessThanOrEqual(base.rect!.maxX + 0.05);
        expect(t.z).toBeGreaterThanOrEqual(base.rect!.minZ - 0.05);
        expect(t.z).toBeLessThanOrEqual(base.rect!.maxZ + 0.05);
      }
    }
  });

  it('decides the added floor spots after every older one, so a room dressed before them keeps every spot it had', () => {
    const late = ZONE_SPOTS.filter((z) => z.late === true).map((z) => z.id);
    expect(late.length).toBeGreaterThanOrEqual(4);
    for (const n of NS) {
      const spots = floorSpots(atLevel(10, n));
      const ids = spots.map((s) => s.id);
      const lateRects = spots.filter((s) => late.includes(s.id)).map((s) => s.rect!);
      const older = spots.filter((s) => !late.includes(s.id)).map((s) => s.rect!);
      // an added spot never overlaps an older one
      for (const l of lateRects)
        for (const o of older) expect(rectsOverlap(inflate(l, 0.02), o)).toBe(false);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
