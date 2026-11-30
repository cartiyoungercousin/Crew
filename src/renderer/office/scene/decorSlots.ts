import { floodFrom, pointReached } from '@shared/nav/reachability';
import {
  ALL_SIDE_DOORS,
  MAX_SILL_WINDOWS,
  SILL_SPOTS_PER_WINDOW,
  TOP_SPOTS,
  WALL_SLOT_COUNT,
  WALL_START,
  WALL_STEP,
  ZONE_SPOTS,
  slotInfo,
  zoneLevel,
  type SlotBounds,
  type SideDoorSlot,
  type SlotInfo,
  type SlotKind,
  type ZoneSpot,
} from '@shared/roomStyle/slots';
import {
  DESK_TOP_Y,
  rectAround,
  rotateY,
  type DoorOpening,
  type OfficeLayout,
  type Placement,
} from './deskLayout';
import { homeRegion } from './homeView';
import { NavGrid, rectsOverlap, type Rect, type Vec2 } from './navGrid';
import { CASING_WIDTH, WINDOW_WIDTH, WINDOW_Y0 } from './wallTrim';

export interface DecorSpot {
  id: string;
  kind: SlotKind;
  label: string;
  minLevel: number;
  x: number;
  z: number;
  /** Floor kinds: 0 */
  y: number;
  // The way the item faces (yaw 0 faces +z, PI/2 faces +x).
  yaw: number;
  wall?: 'z0' | 'x0';
  flush?: 'z0' | 'x0';
  rect: Rect | null;
  bounds: SlotBounds;
  support: SlotInfo['support'];
  // The spot this seat faces (its group's focus), or null.
  focus: string | null;
}

// Centre to centre: wider than the widest item (1.25) by a hand's breadth.
const WALL_GAP = 1.5;
const WALL_HALF = 0.65;
const WALL_Y = 1.5;
const WALL_Y_RUN = 2.1;
// The gap between a flush piece and its wall (the wall plane is a few centimetres in front of the
// wall's face)
export const WALL_CLEARANCE = 0.03;
/** The spot on a desk (in the desk's own frame) */
export const DESK_ACCESSORY_LOCAL: Vec2 = { x: 0.3, z: 2.95 };

const inflate = (r: Rect, by: number): Rect => ({
  minX: r.minX - by,
  maxX: r.maxX + by,
  minZ: r.minZ - by,
  maxZ: r.maxZ + by,
});
const around = (p: Vec2, by: number): Rect => ({
  minX: p.x - by,
  maxX: p.x + by,
  minZ: p.z - by,
  maxZ: p.z + by,
});
const clean = (v: number): number => Math.round(v * 1e6) / 1e6;

export function loftRect(layout: Pick<OfficeLayout, 'baseWidth' | 'baseDepth'>): Rect {
  return {
    minX: layout.baseWidth + 1.0,
    maxX: layout.baseWidth + 4.0,
    minZ: 3.4,
    maxZ: 5.6,
  };
}

function loftZone(layout: OfficeLayout): Rect {
  const r = loftRect(layout);
  return { minX: r.minX - 0.1, maxX: r.maxX + 0.1, minZ: r.minZ - 1.0, maxZ: r.maxZ + 0.1 };
}

export interface SideDoorPlacement {
  slot: SideDoorSlot;
  along: number;
  // The opening in the wall: the door's span along it.
  from: number;
  to: number;
  // The opening and its casing (the trim round the door).
  casingFrom: number;
  casingTo: number;
  // The floor in front of the door, door-wide plus a hand's breadth, `clearDepth` deep: nothing
  // stands in it
  rect: Rect;
  stand: Placement;
  through: Vec2;
  signWidth: number;
}

const DOOR_WALL_MARGIN = 0.4;
const SIGN_Y0 = 2.05;
const DOOR_BLOCK_Y = 2.45;
const STAND_DEPTH_RATIO = 0.6;
const SIGN_WIDTH_MAX = 1.6;

/** where a door of this slot stands when its middle is `along` */
export function doorGeometry(slot: SideDoorSlot, along: number): SideDoorPlacement {
  const c = clean(along);
  const from = clean(c - slot.width / 2);
  const to = clean(c + slot.width / 2);
  const casingFrom = clean(from - CASING_WIDTH);
  const casingTo = clean(to + CASING_WIDTH);
  const pad = 0.04;
  const standDepth = clean(slot.clearDepth * STAND_DEPTH_RATIO);
  if (slot.wall === 'z0')
    return {
      slot,
      along: c,
      from,
      to,
      casingFrom,
      casingTo,
      rect: { minX: from - pad, maxX: to + pad, minZ: 0, maxZ: slot.clearDepth },
      stand: { x: c, z: standDepth, yaw: Math.PI },
      through: { x: c, z: -0.3 },
      signWidth: SIGN_WIDTH_MAX,
    };
  return {
    slot,
    along: c,
    from,
    to,
    casingFrom,
    casingTo,
    rect: { minX: 0, maxX: slot.clearDepth, minZ: from - pad, maxZ: to + pad },
    stand: { x: standDepth, z: c, yaw: -Math.PI / 2 },
    through: { x: -0.3, z: c },
    signWidth: SIGN_WIDTH_MAX,
  };
}

function signWidthAt(
  boxes: readonly WallBox[],
  along: number,
  length: number,
  slot: SideDoorSlot,
): number {
  const floor = slot.width + 2 * CASING_WIDTH;
  let half = Math.min(SIGN_WIDTH_MAX / 2, along - 0.05, length - along - 0.05);
  for (const b of boxes) {
    if (b.y1 <= SIGN_Y0 || b.y0 >= DOOR_BLOCK_Y) continue;
    if (b.to <= along) half = Math.min(half, along - b.to - 0.04);
    else if (b.from >= along) half = Math.min(half, b.from - along - 0.04);
  }
  return Math.round(Math.min(SIGN_WIDTH_MAX, Math.max(floor, 2 * half)) * 100) / 100;
}

function homeLimit(layout: OfficeLayout, wall: 'z0' | 'x0'): number {
  const r = homeRegion(layout);
  return wall === 'z0' ? r.maxX + 0.6 : r.maxZ + 0.6;
}

const doorCache = new WeakMap<object, SideDoorPlacement[]>();

export function sideDoorPlacements(layout: OfficeLayout): SideDoorPlacement[] {
  const hit = doorCache.get(layout.obstacles);
  if (hit) return hit;
  const out: SideDoorPlacement[] = [];
  const res = baseWallReservations(layout);
  const avoid: Rect[] = [
    ...layout.obstacles.map((o) => inflate(o, 0.04)),
    ...layout.slots.flatMap((s) => [around(s.seat, 0.5), around(s.approach, 0.5)]),
    ...Object.values(layout.waypoints).map((w) => around(w, 0.55)),
    ...layout.workSpots.map((w) => around(w, 0.45)),
    ...layout.lounge.flatMap((l) => [around(l.seat, 0.5), around(l.approach, 0.5)]),
    around(layout.ownerSpot.seat, 0.6),
    around(layout.ownerSpot.approach, 0.6),
  ];
  const grid = new NavGrid({
    width: layout.baseWidth,
    depth: layout.baseDepth,
    obstacles: layout.obstacles,
  });
  const seen = floodFrom(grid, layout.waypoints.guard);
  for (const slot of ALL_SIDE_DOORS) {
    const length = slot.wall === 'z0' ? layout.baseWidth : layout.baseDepth;
    const half = slot.width / 2 + CASING_WIDTH;
    const boxes = res[slot.wall].filter((b) => b.y0 < DOOR_BLOCK_Y);
    const valid: number[] = [];
    for (let c = 0.5; c <= length - 0.5 + 1e-9; c += 0.02) {
      if (c - half < 0.12 || c + half > length - 0.12) continue;
      if (boxes.some((b) => spanOverlap(c - half, c + half, b.from, b.to))) continue;
      const g = doorGeometry(slot, c);
      if (avoid.some((r) => rectsOverlap(r, g.rect))) continue;
      if (seen === null || !pointReached(grid, seen, g.stand, 0.7)) continue;
      valid.push(c);
    }
    if (valid.length === 0) continue;
    // runs of neighbouring centres; the door goes in the middle of one
    const runs: number[][] = [[valid[0] as number]];
    for (let i = 1; i < valid.length; i++) {
      const v = valid[i] as number;
      const run = runs[runs.length - 1] as number[];
      if (v - (run[run.length - 1] as number) <= 0.021) run.push(v);
      else runs.push([v]);
    }
    const limit = homeLimit(layout, slot.wall);
    const inView = runs.filter((r) => (r[0] as number) <= limit);
    const run = inView.length > 0 ? (inView[inView.length - 1] as number[]) : (runs[0] as number[]);
    const usable = run.filter((c) => c <= limit);
    const pickFrom = usable.length > 0 ? usable : run;
    const middle =
      Math.round(
        (((pickFrom[0] as number) + (pickFrom[pickFrom.length - 1] as number)) / 2) * 100,
      ) / 100;
    out.push({
      ...doorGeometry(slot, middle),
      signWidth: signWidthAt(res[slot.wall], middle, length, slot),
    });
  }
  doorCache.set(layout.obstacles, out);
  return out;
}

export function doorFramePoints(
  doors: readonly DoorOpening[],
): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (const d of doors) {
    const mid = (d.from + d.to) / 2;
    const half = d.signWidth / 2 + 0.15;
    if (d.wall === 'z0')
      out.push(
        { x: mid - half, y: 2.5, z: 0 },
        { x: mid + half, y: 2.5, z: 0 },
        { x: mid + 0.5, y: 0, z: 1.2 },
      );
    else
      out.push(
        { x: 0, y: 2.5, z: mid - half },
        { x: 0, y: 2.5, z: mid + half },
        { x: 1.2, y: 0, z: mid + 0.5 },
      );
  }
  return out;
}

export function withSideDoors(
  layout: OfficeLayout,
  sides: readonly ('left' | 'right')[],
): OfficeLayout {
  const sideDoors: DoorOpening[] = sideDoorPlacements(layout)
    .filter((p) => sides.includes(p.slot.side))
    .map((p) => ({
      side: p.slot.side,
      wall: p.slot.wall,
      from: p.from,
      to: p.to,
      signWidth: p.signWidth,
    }));
  return { ...layout, sideDoors };
}

export function keepClearZones(
  layout: OfficeLayout,
  options: { workSpots?: boolean } = {},
): Rect[] {
  const out: Rect[] = [];
  for (const s of layout.slots) {
    out.push(inflate(s.footprint, 0.3));
    out.push(around(s.seat, 0.6), around(s.approach, 0.65), around(s.deskPop, 0.45));
    // the lane behind the chairs of the first column (along the wall) is the only way to those
    // chairs
    if (s.column === 0) {
      out.push({
        minX: 0,
        maxX: s.seat.x + 0.5,
        minZ: s.footprint.minZ - 0.4,
        maxZ: s.footprint.maxZ + 0.4,
      });
    }
  }
  const door = layout.door;
  out.push({
    minX: door.x - door.w / 2 - 0.5,
    maxX: door.x + door.w / 2 + 0.5,
    minZ: 0,
    maxZ: 2.2,
  });
  for (const w of Object.values(layout.waypoints)) out.push(around(w, 0.8));
  // (a piece flush against a wall may stand by a work spot: the reachability check still keeps the
  // way to it open)
  if (options.workSpots !== false) for (const w of layout.workSpots) out.push(around(w, 0.7));
  for (const l of layout.lounge) out.push(around(l.seat, 0.8), around(l.approach, 0.8));
  out.push(around(layout.ownerSpot.seat, 0.8), around(layout.ownerSpot.approach, 0.8));
  out.push(loftZone(layout));
  // the way to each side door (a room with a neighbour has the door
  for (const d of sideDoorPlacements(layout)) out.push(d.rect);
  return out;
}

/** The standing spots the room needs (every one of them must stay reachable from the door) */
export function standingSpots(layout: OfficeLayout): Placement[] {
  return [
    ...layout.slots.map((s) => s.approach),
    ...Object.values(layout.waypoints),
    ...layout.workSpots,
    ...layout.lounge.map((l) => l.approach),
    layout.ownerSpot.approach,
  ];
}

export function gridFor(layout: OfficeLayout, extra: readonly Rect[]): NavGrid {
  return new NavGrid({
    width: layout.width,
    depth: layout.depth,
    obstacles: [...layout.obstacles, ...extra],
  });
}

// which standing spots are reachable from the door in this grid.
export function reachableSpots(
  grid: NavGrid,
  layout: OfficeLayout,
  spots: readonly Placement[],
): boolean[] {
  const seen = floodFrom(grid, layout.waypoints.guard);
  return spots.map((p) => seen !== null && pointReached(grid, seen, p, 0.7));
}

interface FloorCandidate {
  zone: ZoneSpot;
  x: number;
  z: number;
  yaw: number;
  rect: Rect;
  flush: 'z0' | 'x0' | undefined;
}

export function zoneCandidate(layout: OfficeLayout, zone: ZoneSpot): FloorCandidate {
  const { baseWidth: W0, baseDepth: D0 } = layout;
  // a piece against a wall stands a few centimetres off it, so its spot reaches that far too
  const depth = zone.flush ? zone.d + WALL_CLEARANCE : zone.d;
  const half = (yaw: number): { x: number; z: number } => {
    const r = rectAround(0, 0, zone.w, depth, yaw);
    return { x: (r.maxX - r.minX) / 2, z: (r.maxZ - r.minZ) / 2 };
  };
  let x: number;
  let z: number;
  let yaw: number;
  let flush: 'z0' | 'x0' | undefined;
  switch (zone.frame) {
    case 'ne': {
      yaw = zone.turn;
      const h = half(yaw);
      x = W0 + zone.u;
      z = zone.flush ? h.z : zone.v;
      flush = zone.flush ? 'z0' : undefined;
      break;
    }
    case 'sw': {
      yaw = Math.PI / 2 - zone.turn;
      const h = half(yaw);
      x = zone.flush ? h.x : zone.v;
      z = D0 + zone.u;
      flush = zone.flush ? 'x0' : undefined;
      break;
    }
    case 'plaza': {
      yaw = zone.turn;
      x = W0 + zone.u;
      z = D0 + zone.v;
      flush = undefined;
      break;
    }
  }
  const cx = clean(x);
  const cz = clean(z);
  return { zone, x: cx, z: cz, yaw, rect: rectAround(cx, cz, zone.w, depth, yaw), flush };
}

function floorCandidates(layout: OfficeLayout): FloorCandidate[] {
  const order = (zones: readonly ZoneSpot[]): ZoneSpot[] =>
    zones
      .map((zone, i) => ({ zone, i, level: zoneLevel(zone) }))
      .sort((a, b) => a.level - b.level || a.i - b.i)
      .map(({ zone }) => zone);
  return [
    ...order(ZONE_SPOTS.filter((z) => !z.late)),
    ...order(ZONE_SPOTS.filter((z) => z.late === true)),
  ].map((zone) => zoneCandidate(layout, zone));
}

export interface WallBox {
  from: number;
  to: number;
  y0: number;
  y1: number;
}

export function wallReservations(layout: OfficeLayout): { z0: WallBox[]; x0: WallBox[] } {
  const res = baseWallReservations(layout);
  // the side doors: a door-sized stretch of each wall stays bare, from the floor to above the sign
  for (const d of sideDoorPlacements(layout)) {
    res[d.slot.wall].push({
      from: d.from - DOOR_WALL_MARGIN,
      to: d.to + DOOR_WALL_MARGIN,
      y0: 0,
      y1: 2.6,
    });
  }
  return res;
}

function baseWallReservations(layout: OfficeLayout): { z0: WallBox[]; x0: WallBox[] } {
  const z0: WallBox[] = [];
  const x0: WallBox[] = [];
  const door = layout.door;
  z0.push({ from: door.x - door.w / 2 - 0.4, to: door.x + door.w / 2 + 0.4, y0: 0, y1: 2.6 });
  for (const zc of layout.windows) {
    // the window, its curtains on both sides and the rod above
    x0.push({
      from: zc - WINDOW_WIDTH / 2 - 0.55,
      to: zc + WINDOW_WIDTH / 2 + 0.55,
      y0: 0.7,
      y1: 2.65,
    });
  }
  const WIDTH: Partial<Record<string, number>> = {
    wallArt: 0.75,
    corkboard: 1.2,
    whiteboard: 2.5,
    clock: 0.7,
    mailSlot: 0.6,
    coffeeCounter: 1.7,
  };
  for (const f of layout.furniture) {
    const w = WIDTH[f.kind];
    if (w !== undefined) {
      // wall things sit on a wall plane: z about 0 for the right wall, x about 0 for the left
      const y0 = f.kind === 'coffeeCounter' ? 0.9 : (f.y ?? 1.5) - 0.5;
      const y1 = f.kind === 'coffeeCounter' ? 1.5 : (f.y ?? 1.5) + 0.5;
      if (f.position.z < 0.5 && f.position.x >= 0.2)
        z0.push({ from: f.position.x - w / 2, to: f.position.x + w / 2, y0, y1 });
      else if (f.position.x < 0.2)
        x0.push({ from: f.position.z - w / 2, to: f.position.z + w / 2, y0, y1 });
      continue;
    }
    // tall floor pieces beside a wall
    if (f.kind === 'plant' || f.kind === 'coatRack' || f.kind === 'floorLamp') {
      if (f.position.z < 1.0)
        z0.push({ from: f.position.x - 0.5, to: f.position.x + 0.5, y0: 0, y1: 2.3 });
      if (f.position.x < 1.0)
        x0.push({ from: f.position.z - 0.5, to: f.position.z + 0.5, y0: 0, y1: 2.3 });
    }
  }
  return { z0, x0 };
}

const spanOverlap = (a0: number, a1: number, b0: number, b1: number): boolean =>
  Math.min(a1, b1) - Math.max(a0, b0) > 0.05;

function wallSpots(layout: OfficeLayout): DecorSpot[] {
  const res = wallReservations(layout);
  const out: DecorSpot[] = [];
  const free = (boxes: WallBox[], c: number, y0: number, y1: number): boolean =>
    !boxes.some(
      (b) =>
        spanOverlap(c - WALL_HALF, c + WALL_HALF, b.from, b.to) && spanOverlap(y0, y1, b.y0, b.y1),
    );
  for (const wall of ['z0', 'x0'] as const) {
    const length = wall === 'z0' ? layout.width : layout.depth;
    // where the old wall ended: past it the wall is a run of cells, so pieces hang above the
    // bookcases
    const oldEnd = wall === 'z0' ? layout.baseWidth : layout.baseDepth;
    // A quarter-metre grid, taken from the start of the wall
    let last = Number.NEGATIVE_INFINITY;
    for (let k = 0; k < WALL_SLOT_COUNT; k++) {
      const c = WALL_START + WALL_STEP * k;
      const y = c > oldEnd + 0.1 ? WALL_Y_RUN : WALL_Y;
      if (!free(res[wall], c, y - 0.45, y + 0.45) || c - last < WALL_GAP - 1e-9) continue;
      last = c;
      if (c + WALL_HALF > length - 0.1) continue;
      const id = `wall.${wall === 'z0' ? 'z' : 'x'}-${k}`;
      const info = slotInfo(id);
      if (!info) continue;
      out.push({
        id,
        kind: 'wall',
        label: info.label,
        minLevel: info.minLevel,
        x: wall === 'z0' ? clean(c) : 0,
        z: wall === 'z0' ? 0 : clean(c),
        y,
        yaw: wall === 'z0' ? 0 : Math.PI / 2,
        wall,
        rect: null,
        bounds: info.bounds,
        support: null,
        focus: null,
      });
    }
  }
  return out;
}

/** The slots on desks, the shelf and the coffee table: small things on a surface */
function surfaceSpots(layout: OfficeLayout): DecorSpot[] {
  const out: DecorSpot[] = [];
  const add = (id: string, x: number, z: number, y: number, yaw: number): void => {
    const info = slotInfo(id);
    if (!info) return;
    out.push({
      id,
      kind: 'surface',
      label: info.label,
      minLevel: info.minLevel,
      x: clean(x),
      z: clean(z),
      y,
      yaw,
      rect: null,
      bounds: info.bounds,
      support: info.support,
      focus: null,
    });
  };
  layout.slots.forEach((s, i) => {
    const p = rotateY(DESK_ACCESSORY_LOCAL.x, DESK_ACCESSORY_LOCAL.z, s.transform.yaw);
    add(
      `surf.desk-${i}`,
      s.transform.x + p.x,
      s.transform.z + p.z,
      DESK_TOP_Y,
      s.rotation + Math.PI / 2,
    );
  });
  const shelf = layout.furniture.find((f) => f.id === 'shelf-cabinet');
  if (shelf) add('surf.shelf', shelf.position.x, shelf.position.z, 0.8, shelf.yaw);
  const table = layout.furniture.find((f) => f.id === 'coffee-table');
  if (table) add('surf.table', table.position.x, table.position.z, 0.36, table.yaw);
  // the espresso machine on the coffee station of the right wall run (it shows once the station
  // stands there)
  const coffee = slotInfo('surf.coffee');
  const cell = ZONE_SPOTS.find((z) => z.id === 'ne.2');
  if (coffee?.support && cell) {
    const c = zoneCandidate(layout, cell);
    add('surf.coffee', c.x, WALL_CLEARANCE + 0.375, coffee.support.y, 0);
  }
  return out;
}

const SILL_X = 0.09;
const SILL_Z_OFFSETS: readonly number[] = [-0.46, 0.0];
function sillSpots(layout: OfficeLayout): DecorSpot[] {
  const out: DecorSpot[] = [];
  layout.windows.slice(0, MAX_SILL_WINDOWS).forEach((zc, w) => {
    for (let k = 0; k < SILL_SPOTS_PER_WINDOW; k++) {
      const id = `sill.${w}-${k}`;
      const info = slotInfo(id);
      if (!info) continue;
      out.push({
        id,
        kind: 'surface',
        label: info.label,
        minLevel: info.minLevel,
        x: SILL_X,
        z: clean(zc + (SILL_Z_OFFSETS[k] ?? 0)),
        y: WINDOW_Y0,
        yaw: Math.PI / 2,
        rect: null,
        bounds: info.bounds,
        support: null,
        focus: null,
      });
    }
  });
  return out;
}

function topSpots(floor: ReadonlyMap<string, DecorSpot>): DecorSpot[] {
  const out: DecorSpot[] = [];
  for (const top of TOP_SPOTS) {
    const base = floor.get(top.anchor);
    const info = slotInfo(top.id);
    if (!base || !info) continue;
    const at = base.flush ? itemCentre(base, base.bounds.d) : { x: base.x, z: base.z };
    out.push({
      id: top.id,
      kind: 'surface',
      label: info.label,
      minLevel: info.minLevel,
      x: at.x,
      z: at.z,
      y: 0,
      yaw: base.yaw,
      rect: null,
      bounds: info.bounds,
      support: info.support,
      focus: null,
    });
  }
  return out;
}

function rugSpots(layout: OfficeLayout, floor: ReadonlySet<string>): DecorSpot[] {
  const out: DecorSpot[] = [];
  const deskRects = layout.slots.map((s) => s.footprint);
  const taken: Rect[] = [];
  const add = (id: string, cx: number, cz: number, yaw: number): boolean => {
    const info = slotInfo(id);
    if (!info) return false;
    const rect = rectAround(cx, cz, info.bounds.w, info.bounds.d, yaw);
    const inside =
      rect.minX >= 0.05 &&
      rect.minZ >= 0.05 &&
      rect.maxX <= layout.width - 0.05 &&
      rect.maxZ <= layout.depth - 0.05;
    if (!inside) return false;
    if (deskRects.some((d) => rectsOverlap(inflate(d, 0.1), rect))) return false;
    if (taken.some((t) => rectsOverlap(t, rect))) return false;
    taken.push(rect);
    out.push({
      id,
      kind: 'rug',
      label: info.label,
      minLevel: info.minLevel,
      x: clean(cx),
      z: clean(cz),
      y: 0,
      yaw,
      rect,
      bounds: info.bounds,
      support: info.support,
      focus: null,
    });
    return true;
  };
  const D0 = layout.baseDepth;
  const nook: [number, number, number][] = [
    [2.4, D0 - 1.9, 0],
    [2.4, D0 - 1.6, 0],
    [2.4, D0 - 1.3, 0],
    [4.2, D0 - 1.6, 0],
    [3.95, D0 - 1.6, Math.PI / 2],
    [3.95, D0 - 1.9, Math.PI / 2],
    [3.95, D0 - 1.45, Math.PI / 2],
  ];
  for (const [x, z, yaw] of nook) if (add('rug.lounge', x, z, yaw)) break;
  // under the island: centred on its coffee table, the sofa at its back and the armchairs at its
  // ends
  if (floor.has('island.table') || floor.has('island.sofa'))
    add('rug.island', layout.baseWidth + ISLAND_RUG.u, layout.baseDepth + ISLAND_RUG.v, 0);
  // under the talk corner: centred on its table, the armchairs at both ends on its edge
  if (floor.has('talk.table')) add('rug.talk', TALK_RUG.x, layout.baseDepth + TALK_RUG.u, 0);
  // the mat sits where the room's own door mat lies (the new one covers it)
  add('rug.door', layout.door.x, DOOR_MAT_Z, 0);
  return out;
}

// The island rug's centre, from where the old room ended (the island's table is at 1.7, 1.95).
const ISLAND_RUG = { u: 1.65, v: 1.75 };
// The talk corner rug's centre
const TALK_RUG = { x: 6.7, u: 3.0 };
const DOOR_MAT_Z = 0.31;

const cache = new Map<string, readonly DecorSpot[]>();

export function decorSpots(layout: OfficeLayout): readonly DecorSpot[] {
  const key = `${layout.agentCount}:${layout.grow.x}:${layout.grow.z}:${layout.baseWidth}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const spots: DecorSpot[] = [];
  spots.push(...surfaceSpots(layout), ...wallSpots(layout));

  // The floor spots, in the order they open
  const zones = keepClearZones(layout);
  const zonesAtWall = keepClearZones(layout, { workSpots: false });
  const inflated = layout.obstacles.map((o) => inflate(o, 0.12));
  const stops = standingSpots(layout);
  const baseline = reachableSpots(gridFor(layout, []), layout, stops);
  const kept: Rect[] = [];
  const keptFlush: boolean[] = [];
  const keptIds = new Set<string>();
  for (const c of floorCandidates(layout)) {
    const info = slotInfo(c.zone.id);
    const r = c.rect;
    if (!info) continue;
    if (inflated.some((o) => rectsOverlap(o, r))) continue;
    if ((c.flush ? zonesAtWall : zones).some((z) => rectsOverlap(z, r))) continue;
    // (the cells of a wall run abut: two flush pieces may touch, anything else keeps a hand's
    // breadth apart)
    if (kept.some((k, i) => rectsOverlap(inflate(k, c.flush && keptFlush[i] ? -0.005 : 0.04), r)))
      continue;
    // inside the floor; a piece against a wall may touch it
    if (
      r.minX < (c.flush === 'x0' ? -1e-6 : 0.02) ||
      r.minZ < (c.flush === 'z0' ? -1e-6 : 0.02) ||
      r.maxX > layout.width - 0.02 ||
      r.maxZ > layout.depth - 0.02
    )
      continue;
    const ok = reachableSpots(gridFor(layout, [...kept, r]), layout, stops);
    if (ok.some((reached, i) => baseline[i] && !reached)) continue;
    kept.push(r);
    keptFlush.push(c.flush !== undefined);
    keptIds.add(c.zone.id);
    spots.push({
      id: c.zone.id,
      kind: info.kind,
      label: info.label,
      minLevel: info.minLevel,
      x: c.x,
      z: c.z,
      y: 0,
      yaw: c.yaw,
      flush: c.flush,
      rect: r,
      bounds: info.bounds,
      support: info.support,
      focus: c.zone.focus,
    });
  }
  spots.push(...rugSpots(layout, keptIds));
  spots.push(...sillSpots(layout));
  spots.push(...topSpots(new Map(spots.filter((s) => s.kind === 'floor').map((s) => [s.id, s]))));

  if (cache.size > 80) cache.clear();
  cache.set(key, spots);
  return spots;
}

export function itemCentre(spot: Pick<DecorSpot, 'x' | 'z' | 'flush'>, depth: number): Vec2 {
  if (spot.flush === 'z0') return { x: spot.x, z: clean(WALL_CLEARANCE + depth / 2) };
  if (spot.flush === 'x0') return { x: clean(WALL_CLEARANCE + depth / 2), z: spot.z };
  return { x: spot.x, z: spot.z };
}

export function itemFloorRect(spot: DecorSpot, size: { w: number; d: number }): Rect {
  const c = itemCentre(spot, size.d);
  return rectAround(c.x, c.z, size.w, size.d, spot.yaw);
}

export function spotOf(layout: OfficeLayout, id: string): DecorSpot | null {
  return decorSpots(layout).find((s) => s.id === id) ?? null;
}
