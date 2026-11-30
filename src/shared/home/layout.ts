// Room layouts (Crew House A4.2): what the user placed where. A HomeLayout is the saved state of
// build mode (tables home_rooms + home_items)

import {
  connectorBlockRects,
  doorClearanceRects,
  doorSpan,
  fixturesAt,
  levelOf,
  levelOfOpening,
  type Blueprint,
  type BlueprintRoom,
  type Connector,
  type Door,
  type TierId,
  type WindowSpec,
} from './blueprint';
import { MIN_WORK_SEATS } from './blueprint';
import { seatsOf, type CatalogItem } from './catalog';
import { checkRoomName, type RoomNames } from './roomNames';
import type { Fixture } from './overlap';
import { isCar, parkingSpotOf, parkingSpotsOf } from './parking';
import {
  GRID,
  IssueList,
  ROTATION_STEP_DEG,
  WALL_THICKNESS,
  degToYaw,
  isFiniteNumber,
  isId,
  isRecord,
  onGrid,
  rectAround,
  rectContains,
  rectsOverlap,
  rotateY,
  type Issue,
  type Rect,
  type Validated,
  type Vec2,
} from './geometry';

export interface PlacedItem {
  uid: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number;
  variant: string | null;
  mountY?: number;
  on?: string;
}

export interface RoomLayout {
  roomId: string;
  floorMat: string | null;
  wallMat: string | null;
  items: PlacedItem[];
}

export interface HomeLayout {
  schema: 2;
  tier: TierId;
  /** Bought expansion slot ids */
  expansions: string[];
  rooms: RoomLayout[];
  roomNames?: RoomNames;
  revision: number;
}

export type CatalogLookup = (itemId: string) => CatalogItem | undefined;

/** The floor rectangle an item blocks, or null (rugs, wall and surface items, unknown items) */
export function itemFootprint(item: PlacedItem, cat: CatalogItem | undefined): Rect | null {
  if (!cat || !cat.footprint || cat.walkable || cat.placeOn !== 'floor') return null;
  const f = cat.footprint;
  const yaw = degToYaw(item.rot);
  const o = rotateY(f.dx ?? 0, f.dz ?? 0, yaw);
  return rectAround(item.x + o.x, item.z + o.z, f.w, f.d, yaw);
}

// The area an item covers even if you can walk over it (rugs), for overlap among rugs.
function coverRect(item: PlacedItem, cat: CatalogItem): Rect | null {
  if (!cat.footprint) return null;
  const yaw = degToYaw(item.rot);
  const o = rotateY(cat.footprint.dx ?? 0, cat.footprint.dz ?? 0, yaw);
  return rectAround(item.x + o.x, item.z + o.z, cat.footprint.w, cat.footprint.d, yaw);
}

export function interior(room: BlueprintRoom): Rect {
  const h = WALL_THICKNESS / 2;
  return {
    minX: room.rect.minX + h,
    maxX: room.rect.maxX - h,
    minZ: room.rect.minZ + h,
    maxZ: room.rect.maxZ - h,
  };
}

export function wallUnder(room: BlueprintRoom, p: Vec2): { axis: 'x' | 'z'; at: number } | null {
  const r = room.rect;
  const near = 0.2;
  if (Math.abs(p.x - r.minX) <= near) return { axis: 'x', at: r.minX };
  if (Math.abs(p.x - r.maxX) <= near) return { axis: 'x', at: r.maxX };
  if (Math.abs(p.z - r.minZ) <= near) return { axis: 'z', at: r.minZ };
  if (Math.abs(p.z - r.maxZ) <= near) return { axis: 'z', at: r.maxZ };
  return null;
}

export interface PlacementContext {
  blueprint: Blueprint;
  /** Rooms of every level (base rooms plus bought expansions) */
  rooms: readonly BlueprintRoom[];
  /** Doors of every level; the level of each comes from levelOfOpening */
  doors: readonly Door[];
  windows: readonly WindowSpec[];
  connectors: readonly Connector[];
  catalog: CatalogLookup;
  fixtures?: readonly (Fixture & { level: number; y0: number; y1: number })[];
}

export function levelOfRoom(ctx: PlacementContext, roomId: string): number {
  return levelOf(ctx.blueprint, roomId) ?? 0;
}

export type PlacementProblem =
  | 'unknown_item'
  | 'bad_position'
  | 'bad_rotation'
  | 'wrong_room'
  | 'outside_room'
  | 'overlap'
  | 'blocks_door'
  | 'blocks_connector'
  | 'blocks_fixture'
  | 'not_on_wall'
  | 'over_opening'
  | 'no_surface'
  | 'not_parked'
  | 'not_placeable';

export interface PlacementCheck {
  ok: boolean;
  problems: {
    code: PlacementProblem;
    otherUid?: string;
    doorId?: string;
    connectorId?: string;
    fixtureId?: string;
  }[];
}

export function checkPlacement(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacementCheck {
  const problems: PlacementCheck['problems'] = [];
  const cat = ctx.catalog(item.itemId);
  if (!cat) return { ok: false, problems: [{ code: 'unknown_item' }] };
  if (cat.placeOn === 'none') return { ok: false, problems: [{ code: 'not_placeable' }] };
  if (!isFiniteNumber(item.x) || !isFiniteNumber(item.z) || !onGrid(item.x) || !onGrid(item.z)) {
    problems.push({ code: 'bad_position' });
  }
  if (
    !isFiniteNumber(item.rot) ||
    item.rot < 0 ||
    item.rot >= 360 ||
    item.rot % ROTATION_STEP_DEG !== 0
  ) {
    problems.push({ code: 'bad_rotation' });
  }
  const room = ctx.rooms.find((r) => r.id === item.roomId);
  if (!room) return { ok: false, problems: [...problems, { code: 'wrong_room' }] };
  const level = levelOfRoom(ctx, room.id);
  // Openings, other items and connectors only count on the item's own level.
  const doors = ctx.doors.filter((d) => levelOfOpening(ctx.blueprint, d.id) === level);
  const windows = ctx.windows.filter((w) => levelOfOpening(ctx.blueprint, w.id) === level);
  const sameLevel = (o: PlacedItem): boolean => levelOfRoom(ctx, o.roomId) === level;
  if (cat.rooms && !cat.rooms.includes(room.kind)) problems.push({ code: 'wrong_room' });

  if (cat.placeOn === 'wall') {
    const wall = wallUnder(room, item);
    if (!wall) problems.push({ code: 'not_on_wall' });
    else {
      const w = cat.footprint?.w ?? 0.6;
      const along = wall.axis === 'x' ? item.z : item.x;
      const lo = along - w / 2;
      const hi = along + w / 2;
      const openings = [
        ...doors.filter((d) => d.axis === wall.axis && Math.abs(d.at - wall.at) < 1e-6),
        ...windows.filter((o) => o.axis === wall.axis && Math.abs(o.at - wall.at) < 1e-6),
      ];
      if (
        openings.some((o) => {
          const [a, b] = doorSpan(o);
          return lo < b && hi > a;
        })
      )
        problems.push({ code: 'over_opening' });
    }
  } else if (cat.placeOn === 'surface') {
    const host = others.find((o) => o.uid === item.on && sameLevel(o));
    const hostCat = host ? ctx.catalog(host.itemId) : undefined;
    const hostRect = host && hostCat ? coverRect(host, hostCat) : null;
    if (
      !hostRect ||
      !['desk', 'table', 'storage'].includes(hostCat?.category ?? '') ||
      !(
        item.x >= hostRect.minX &&
        item.x <= hostRect.maxX &&
        item.z >= hostRect.minZ &&
        item.z <= hostRect.maxZ
      )
    ) {
      problems.push({ code: 'no_surface' });
    }
  } else {
    // Floor items. A car stands in a parking spot (the driveway, the garage), nowhere else.
    if (isCar(cat) && !parkingSpotOf(item, cat, parkingSpotsOf(ctx.blueprint)))
      problems.push({ code: 'not_parked' });
    const cover = coverRect(item, cat);
    if (cover && !rectContains(interior(room), cover)) problems.push({ code: 'outside_room' });
    const mine = itemFootprint(item, cat);
    if (mine) {
      for (const o of others) {
        if (o.uid === item.uid || !sameLevel(o)) continue;
        const theirs = itemFootprint(o, ctx.catalog(o.itemId));
        if (theirs && rectsOverlap(mine, theirs))
          problems.push({ code: 'overlap', otherUid: o.uid });
      }
      for (const d of doors) {
        if (doorClearanceRects(d).some((z) => rectsOverlap(z, mine)))
          problems.push({ code: 'blocks_door', doorId: d.id });
      }
      // Stairs and elevators: no footprint over a stair body or upper-floor void, an elevator shaft
      // or a landing
      for (const c of ctx.connectors) {
        if (connectorBlockRects(c, level).some((z) => rectsOverlap(z, mine)))
          problems.push({ code: 'blocks_connector', connectorId: c.id });
      }
      // Built-in fixtures (a castle's hearth, its well): nothing stands on them
      for (const f of fixturesAt(ctx.blueprint, level)) {
        if (rectsOverlap(f.rect, mine)) problems.push({ code: 'blocks_fixture', fixtureId: f.id });
      }
    } else if (cat.walkable && cover) {
      // Rugs may lie under furniture but not on top of each other.
      for (const o of others) {
        const oc = ctx.catalog(o.itemId);
        if (o.uid === item.uid || !oc?.walkable || !sameLevel(o)) continue;
        const r = coverRect(o, oc);
        if (r && rectsOverlap(cover, r)) problems.push({ code: 'overlap', otherUid: o.uid });
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

export function validateLayout(input: unknown, ctx: PlacementContext): Validated<HomeLayout> {
  const issues = new IssueList();
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as unknown as HomeLayout);
  }
  const l = input as unknown as HomeLayout;
  if (l.schema !== 2) issues.add('schema', 'must be 2');
  if (l.tier !== ctx.blueprint.tier) issues.add('tier', "doesn't match the blueprint");
  if (!Number.isInteger(l.revision) || l.revision < 0) issues.add('revision', 'whole number >= 0');
  if (
    !Array.isArray(l.expansions) ||
    !l.expansions.every((e) => ctx.blueprint.expansionSlots.some((s) => s.id === e))
  ) {
    issues.add('expansions', 'unknown expansion slot');
  }
  if (!Array.isArray(l.rooms)) {
    issues.add('rooms', 'must be an array');
    return issues.result(l);
  }
  if (l.roomNames !== undefined) {
    if (!isRecord(l.roomNames)) issues.add('roomNames', 'must be an object');
    else
      for (const [id, name] of Object.entries(l.roomNames)) {
        const checked = checkRoomName(name);
        if (!ctx.rooms.some((b) => b.id === id)) issues.add(`roomNames.${id}`, 'unknown room');
        else if (!checked.ok) issues.add(`roomNames.${id}`, checked.error);
        else if (checked.name === null) issues.add(`roomNames.${id}`, 'must not be empty');
      }
  }
  const all: PlacedItem[] = [];
  const uids = new Set<string>();
  l.rooms.forEach((r, i) => {
    if (!isRecord(r) || !ctx.rooms.some((b) => b.id === r.roomId))
      return issues.add(`rooms[${i}].roomId`, 'unknown room');
    if (!Array.isArray(r.items)) return issues.add(`rooms[${i}].items`, 'must be an array');
    r.items.forEach((it, j) => {
      const p = `rooms[${i}].items[${j}]`;
      if (!isRecord(it) || !isId(it.uid) || !isId(it.itemId))
        return issues.add(p, 'needs uid and itemId');
      if (it.roomId !== r.roomId) issues.add(`${p}.roomId`, 'must match its room');
      if (uids.has(it.uid)) issues.add(`${p}.uid`, 'duplicate uid');
      uids.add(it.uid);
      all.push(it);
    });
  });
  all.forEach((it) => {
    const check = checkPlacement(it, all, ctx);
    for (const pr of check.problems) {
      // Report each overlapping pair once
      if (pr.code === 'overlap' && pr.otherUid && pr.otherUid < it.uid) continue;
      issues.add(
        `items.${it.uid}`,
        describeProblem(pr.code, pr.otherUid ?? pr.doorId ?? pr.connectorId ?? pr.fixtureId),
      );
    }
  });
  return issues.result(l);
}

export function describeProblem(code: PlacementProblem, other?: string): string {
  switch (code) {
    case 'unknown_item':
      return 'unknown item';
    case 'bad_position':
      return `position must be on the ${GRID} m grid`;
    case 'bad_rotation':
      return `rotation must be a multiple of ${ROTATION_STEP_DEG} degrees`;
    case 'wrong_room':
      return "can't go in this room";
    case 'outside_room':
      return 'sticks out of the room';
    case 'overlap':
      return `overlaps ${other ?? 'another item'}`;
    case 'blocks_door':
      return `blocks the door${other ? ` ${other}` : ''}`;
    case 'blocks_connector':
      return `blocks the ${other ? other : 'stairs or elevator'}`;
    case 'blocks_fixture':
      return `stands on the ${other ?? 'fireplace'}`;
    case 'not_on_wall':
      return 'must hang on a wall';
    case 'over_opening':
      return 'covers a door or window';
    case 'no_surface':
      return 'must stand on a desk, table or shelf';
    case 'not_parked':
      return 'parks on the driveway or in the garage';
    case 'not_placeable':
      return "isn't placed in the room";
  }
}

/** What the layout rules warn about without refusing the layout */
export interface LayoutWarning {
  code: 'few_work_seats';
  message: string;
}

// work seats in a layout (the seats of every placed work-spot item).
export function workSeatsOf(layout: HomeLayout, catalog: CatalogLookup): number {
  let n = 0;
  for (const r of layout.rooms) for (const it of r.items) n += seatsOf(catalog(it.itemId));
  return n;
}

// Fewer than MIN_WORK_SEATS seats means extra working agents use sofa seats: a warning, not an
// error
export function layoutWarnings(layout: HomeLayout, catalog: CatalogLookup): LayoutWarning[] {
  const seats = workSeatsOf(layout, catalog);
  return seats < MIN_WORK_SEATS
    ? [
        {
          code: 'few_work_seats',
          message: `Only ${seats} work seat${seats === 1 ? '' : 's'}: extra working agents will use the sofa.`,
        },
      ]
    : [];
}

export function layoutByFloor(
  layout: HomeLayout,
  bp: Blueprint,
): { level: number; rooms: RoomLayout[] }[] {
  const byLevel = new Map<number, RoomLayout[]>();
  for (const r of layout.rooms) {
    const level = levelOf(bp, r.roomId) ?? 0;
    const list = byLevel.get(level) ?? [];
    list.push(r);
    byLevel.set(level, list);
  }
  return [...byLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([level, rooms]) => ({ level, rooms }));
}

export interface ReachTarget {
  kind: 'seat' | 'station' | 'bed' | 'door' | 'connector' | 'gate';
  ref: string;
  at: Vec2;
  level: number;
}

export function reachabilityTargets(
  layout: HomeLayout,
  bp: Blueprint,
  doors: readonly Door[],
  catalog: CatalogLookup,
  standSpot: (item: PlacedItem, cat: CatalogItem) => Vec2 | null,
): ReachTarget[] {
  const out: ReachTarget[] = [];
  for (const d of doors) {
    const c = d.axis === 'x' ? { x: d.at, z: d.center } : { x: d.center, z: d.at };
    out.push({ kind: 'door', ref: d.id, at: c, level: levelOfOpening(bp, d.id) ?? 0 });
  }
  for (const room of layout.rooms) {
    const level = levelOf(bp, room.roomId) ?? 0;
    for (const it of room.items) {
      const cat = catalog(it.itemId);
      if (!cat) continue;
      const kind: ReachTarget['kind'] | null = cat.workSpot
        ? 'seat'
        : cat.activity
          ? 'station'
          : cat.rest === 'bed'
            ? 'bed'
            : null;
      if (!kind) continue;
      const at = standSpot(it, cat);
      if (at) out.push({ kind, ref: it.uid, at, level });
    }
  }
  for (const c of bp.connectors) {
    for (const e of c.entries)
      out.push({ kind: 'connector', ref: `${c.id}:${e.level}`, at: e.at, level: e.level });
  }
  out.push({ kind: 'gate', ref: 'gate', at: bp.gate.at, level: 0 });
  return out;
}

export function issuesByItem(issues: readonly Issue[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const i of issues) {
    const m = /^items\.(.+)$/.exec(i.path);
    if (!m) continue;
    const list = out.get(m[1]) ?? [];
    list.push(i.message);
    out.set(m[1], list);
  }
  return out;
}

export function itemCover(item: PlacedItem, cat: CatalogItem | undefined): Rect | null {
  if (!cat?.footprint) return null;
  const f = cat.footprint;
  const yaw = degToYaw(item.rot);
  const o = rotateY(f.dx ?? 0, f.dz ?? 0, yaw);
  return rectAround(item.x + o.x, item.z + o.z, f.w, f.d, yaw);
}
