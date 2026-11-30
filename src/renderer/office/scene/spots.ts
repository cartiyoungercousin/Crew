import type { NavGrid, Vec2 } from './navGrid';
import type { OfficeLayout, Placement } from './deskLayout';
import type { PlaceId } from './places';

export type SharedPlace = Exclude<PlaceId, 'desk'>;

const ROW_SPACING = 0.62;
const ROW_STEPS = [0, 1, -1, 2, -2, 3, -3];
const RING_ANGLES = [0, 45, -45, 90, -90, 135, -135, 180].map((d) => (d * Math.PI) / 180);
const RING_RADIUS = 0.78;

function facing(from: Vec2, to: Vec2): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

// Spots in a row along x through the waypoint (walls: whiteboard, filing cabinet, inbox).
function rowSpots(wp: Placement): Placement[] {
  return ROW_STEPS.map((k) => ({ x: wp.x + k * ROW_SPACING, z: wp.z, yaw: wp.yaw }));
}

function ringSpots(wp: Placement, focus: Vec2): Placement[] {
  const base = Math.atan2(wp.x - focus.x, wp.z - focus.z);
  const out: Placement[] = [{ ...wp, yaw: facing(wp, focus) }];
  for (const a of RING_ANGLES.slice(1)) {
    const x = focus.x + Math.sin(base + a) * RING_RADIUS;
    const z = focus.z + Math.cos(base + a) * RING_RADIUS;
    out.push({ x, z, yaw: facing({ x, z }, focus) });
  }
  return out;
}

const WINDOW_STAND_X = 0.85;
const WINDOW_YAW = -Math.PI / 2;

/** One spot in front of each window of the x = 0 wall (the lively office's "look out of the window" */
function windowSpots(layout: OfficeLayout): Placement[] {
  return layout.windows.map((z) => ({ x: WINDOW_STAND_X, z, yaw: WINDOW_YAW }));
}

export function spotsAt(place: SharedPlace, layout: OfficeLayout, grid: NavGrid): Placement[] {
  let all: Placement[];
  if (place === 'work') {
    all = layout.workSpots;
  } else if (place === 'globe') {
    const globe = layout.furniture.find((f) => f.kind === 'globe');
    all = globe ? ringSpots(layout.waypoints.globe, globe.position) : [layout.waypoints.globe];
  } else if (place === 'window') {
    all = windowSpots(layout);
  } else {
    all = rowSpots(layout.waypoints[place]);
  }
  const walkable = all.filter((p) => grid.isWalkable(p));
  return walkable.length > 0 ? walkable : all.slice(0, 1);
}

interface Claim {
  place: SharedPlace;
  index: number;
}

export class SpotAllocator {
  private readonly cache = new Map<SharedPlace, Placement[]>();
  private readonly claims = new Map<string, Claim>();

  constructor(
    private readonly layout: OfficeLayout,
    private readonly grid: NavGrid,
  ) {}

  spotsOf(place: SharedPlace): readonly Placement[] {
    let list = this.cache.get(place);
    if (!list) {
      list = spotsAt(place, this.layout, this.grid);
      this.cache.set(place, list);
    }
    return list;
  }

  claim(owner: string, place: SharedPlace): Placement {
    const list = this.spotsOf(place);
    const held = this.claims.get(owner);
    if (held && held.place === place) return list[held.index] as Placement;
    this.claims.delete(owner);
    const taken = new Set<number>();
    for (const c of this.claims.values()) if (c.place === place) taken.add(c.index);
    let index = 0;
    while (index < list.length && taken.has(index)) index++;
    if (index >= list.length) return list[0] as Placement; // full: share, but do not hold
    this.claims.set(owner, { place, index });
    return list[index] as Placement;
  }

  release(owner: string): void {
    this.claims.delete(owner);
  }

  firstFree(place: SharedPlace): number {
    const list = this.spotsOf(place);
    const taken = new Set<number>();
    for (const c of this.claims.values()) if (c.place === place) taken.add(c.index);
    let index = 0;
    while (index < list.length && taken.has(index)) index++;
    return index;
  }

  heldPlace(owner: string): SharedPlace | null {
    return this.claims.get(owner)?.place ?? null;
  }

  occupied(place: SharedPlace): number {
    let n = 0;
    for (const c of this.claims.values()) if (c.place === place) n++;
    return n;
  }
}
