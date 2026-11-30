// Where the lively office's trips may stand

import { floodFromMany, pointReached } from '@shared/nav/reachability';
import type { OfficeLayout, Placement } from '../scene/deskLayout';
import { NavGrid, rectsOverlap, type Rect, type Vec2 } from '../scene/navGrid';
import { sideDoorPlacements, standingSpots } from '../scene/decorSlots';
import type { SharedPlace, SpotAllocator } from '../scene/spots';
import { TRIP_PLACES, type TripPlace } from './activityCatalog';

export const MAX_SPOTS_PER_PLACE = 3;
const BODY = 0.2;
/** A passing character needs this much clear floor beside a door's floor and a standing character */
const DOOR_MARGIN = 0.25;
const SEAT_KEEP = 0.95;
const POP_KEEP = 0.7;
const OWN_WAYPOINT = 0.62;
// A target must be reached to within this distance of its own spot (the nav grid snaps to a cell
// centre)
const REACH = 0.7;

const body = (p: Vec2): Rect => ({
  minX: p.x - BODY,
  maxX: p.x + BODY,
  minZ: p.z - BODY,
  maxZ: p.z + BODY,
});
const grow = (r: Rect, by: number): Rect => ({
  minX: r.minX - by,
  maxX: r.maxX + by,
  minZ: r.minZ - by,
  maxZ: r.maxZ + by,
});
const near = (a: Vec2, b: Vec2, d: number): boolean => Math.hypot(a.x - b.x, a.z - b.z) < d;

export function doorFloors(layout: OfficeLayout): Rect[] {
  const door = layout.door;
  const out: Rect[] = [
    { minX: door.x - door.w / 2 - 0.5, maxX: door.x + door.w / 2 + 0.5, minZ: 0, maxZ: 2.2 },
  ];
  for (const d of sideDoorPlacements(layout)) out.push(d.rect);
  return out;
}

function chairLane(s: OfficeLayout['slots'][number]): Rect {
  return {
    minX: 0,
    maxX: s.seat.x + 0.5,
    minZ: s.footprint.minZ - 0.4,
    maxZ: s.footprint.maxZ + 0.4,
  };
}

function mustReach(layout: OfficeLayout): Vec2[] {
  return [...standingSpots(layout), ...sideDoorPlacements(layout).map((d) => d.stand)];
}

export function spotIsClear(layout: OfficeLayout, grid: NavGrid, p: Placement): boolean {
  if (!grid.isWalkable(p)) return false;
  const me = grow(body(p), DOOR_MARGIN);
  if (doorFloors(layout).some((r) => rectsOverlap(me, r))) return false;
  for (const s of layout.slots) {
    if (near(p, s.seat, SEAT_KEEP) || near(p, s.approach, SEAT_KEEP)) return false;
    if (near(p, s.deskPop, POP_KEEP)) return false;
    if (s.column === 0 && rectsOverlap(body(p), chairLane(s))) return false;
  }
  // (the lounge's coffee stool is the counter's own: the director keeps a trip away while somebody
  // sits on it)
  for (const l of layout.lounge)
    if (l.kind !== 'coffee' && (near(p, l.seat, SEAT_KEEP) || near(p, l.approach, SEAT_KEEP)))
      return false;
  if (near(p, layout.ownerSpot.seat, SEAT_KEEP) || near(p, layout.ownerSpot.approach, SEAT_KEEP))
    return false;
  return true;
}

export function usableSpotCount(
  layout: OfficeLayout,
  grid: NavGrid,
  spots: readonly Placement[],
): number {
  const targets = mustReach(layout);
  const base = floodFromMany(grid, [layout.waypoints.guard]);
  if (!base) return 0;
  const wasReachable = targets.map((t) => pointReached(grid, base, t, REACH));
  for (let k = Math.min(MAX_SPOTS_PER_PLACE, spots.length); k > 0; k--) {
    const used = spots.slice(0, k);
    if (!used.every((p) => spotIsClear(layout, grid, p))) continue;
    const crowded = new NavGrid({
      width: grid.width,
      depth: grid.depth,
      cellSize: grid.cellSize,
      agentRadius: grid.agentRadius,
      obstacles: [...grid.obstacles, ...used.map(body)],
    });
    const seen = floodFromMany(crowded, [layout.waypoints.guard]);
    if (!seen) continue;
    const ok = targets.every((t, i) => {
      if (!wasReachable[i]) return true;
      // the place being stood at is allowed to be crowded out
      if (used.some((p) => near(p, t, OWN_WAYPOINT)) && isSharedWaypoint(layout, t)) return true;
      return pointReached(crowded, seen, t, REACH);
    });
    if (ok) return k;
  }
  return 0;
}

function isSharedWaypoint(layout: OfficeLayout, t: Vec2): boolean {
  return Object.values(layout.waypoints).some((w) => w.x === t.x && w.z === t.z);
}

// The usable spot count of every trip place of this room (`spots.spotsOf` is the order the
// allocator uses).
export function usableCounts(
  layout: OfficeLayout,
  grid: NavGrid,
  spots: Pick<SpotAllocator, 'spotsOf'>,
): Record<TripPlace, number> {
  const out = {} as Record<TripPlace, number>;
  for (const place of TRIP_PLACES)
    out[place] = usableSpotCount(layout, grid, [...spots.spotsOf(place as SharedPlace)]);
  return out;
}
