// home tiers and blueprints (Crew House A4.1, blueprint v2)

import {
  CONNECTOR_MODULES,
  DOOR_MODULES,
  FACADE_STYLES,
  FLOOR_TEMPLATES,
  ROOF_KINDS,
  WINDOW_MODULES,
  type ConnectorModuleId,
  type DoorModuleId,
  type FacadeStyleId,
  type FloorTemplate,
  type RoofKind,
  type WindowModuleId,
} from '../house/moduleTable';
import {
  GRID,
  IssueList,
  MIN_DOOR_WIDTH,
  WALL_THICKNESS,
  isFiniteNumber,
  isId,
  isRecord,
  isValidRect,
  onGrid,
  pointInRect,
  rectContains,
  rectCoveredByUnion,
  rectsOverlap,
  type Rect,
  type Validated,
  type Vec2,
} from './geometry';

export const TIER_IDS = [
  'cabin',
  'cottage',
  'house',
  'villa',
  'tower',
  'skyscraper',
  'estate',
  'castle',
] as const;
export type TierId = (typeof TIER_IDS)[number];

// The tier a brand-new home starts at (price 0).
export const STARTER_TIER: TierId = TIER_IDS[0];

export function tierRank(tier: TierId): number {
  return TIER_IDS.indexOf(tier);
}

export const TIER_STYLE: Readonly<Record<TierId, FacadeStyleId>> = {
  cabin: 'cottage',
  cottage: 'cottage',
  house: 'house',
  villa: 'villa',
  tower: 'tower',
  skyscraper: 'skyscraper',
  estate: 'villa',
  castle: 'castle',
};

export function tierUnlocked(tier: TierId, unlock: TierId): boolean {
  return Math.max(tierRank(tier), tierRank('cottage')) >= tierRank(unlock);
}

export const ROOM_KINDS = [
  'work',
  'lounge',
  'meeting',
  'kitchen',
  'bedroom',
  'nook',
  'hall',
  'garage',
  'yard',
  'living',
  'office',
  'basement',
  'bathroom',
  'game',
  'gym',
  'lobby',
  'pool',
  'terrace',
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

/** Rooms of these kinds have no walls or ceiling and use outdoor footsteps/ambience */
export const OUTDOOR_KINDS: readonly RoomKind[] = ['yard', 'pool', 'terrace'];

/** Rooms that carry the building: a room on level n > 0 must stand on these of level n-1 */
export function isSupportKind(kind: RoomKind): boolean {
  return kind !== 'yard' && kind !== 'pool';
}

export const LOT = { w: 40, d: 48 } as const;
export const MIN_LEVEL = -1;
export const MAX_LEVEL = 10;
export const MAX_FLOORS = 12;
export const MIN_ROOM_SIDE = 2;
export const MIN_WORK_SEATS = 8;

export interface BlueprintRoom {
  id: string;
  name: string;
  kind: RoomKind;
  rect: Rect;
  floorMat: string;
  wallMat: string;
}

export interface Door {
  id: string;
  rooms: [string, string];
  axis: 'x' | 'z';
  at: number;
  center: number;
  width: number;
  module: DoorModuleId;
}

export interface WindowSpec {
  id: string;
  roomId: string;
  axis: 'x' | 'z';
  at: number;
  center: number;
  width: number;
  module: WindowModuleId;
}

export type Opening = Pick<Door, 'axis' | 'at' | 'center' | 'width'>;

export interface Roof {
  rect: Rect;
  kind: RoofKind;
  level: number;
  ridge?: 'x' | 'z';
}

export interface ConnectorEntry {
  level: number;
  at: Vec2;
  roomId: string;
}

export interface Connector {
  id: string;
  kind: 'stairs' | 'elevator';
  module: ConnectorModuleId;
  levels: number[];
  rect: Rect;
  yaw: 0 | 90 | 180 | 270;
  entries: ConnectorEntry[];
}

export interface StarterEntry {
  key: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number;
  variant?: string;
}

export interface ExpansionSlot {
  id: string;
  level: number;
  room?: BlueprintRoom;
  door?: Door;
  /** Set on a fit-out of a `shell` level */
  floorTemplate?: FloorTemplate;
  price: number;
}

export const MAX_GARAGE_BAYS = 4;

export interface GarageSpec {
  roomId: string;
  bays: Rect[];
}

/** What a built-in fixture is (the world draws each kind; see world/castle/CastleFixtures.ts) */
export const FIXTURE_KINDS = [
  'fireplace',
  'hearth',
  'throne',
  'well',
  'butts',
  'dummy',
  'barrels',
  'altar',
  'forge',
  'anvil',
  'trough',
  'grindstone',
  'toolrack',
  'bath',
  'coppers',
  'still',
] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

export interface Fixture {
  id: string;
  kind: FixtureKind;
  level: number;
  rect: Rect;
  yaw: 0 | 90 | 180 | 270;
}

export interface DrivewaySpot {
  id: string;
  rect: Rect;
  rot: number;
  size: 'car' | 'bike';
}

export const MAX_DRIVEWAYS = 4;

export interface BlueprintFloor {
  level: number;
  // `shell` = a Skyscraper floor waiting for a fit-out (walkable, no rooms but `hall`).
  kind: 'fitted' | 'shell';
  rooms: BlueprintRoom[];
  doors: Door[];
  windows: WindowSpec[];
}

export interface Blueprint {
  schema: 2;
  tier: TierId;
  name: string;
  price: number;
  style: FacadeStyleId;
  lot: { w: number; d: number };
  floors: BlueprintFloor[];
  connectors: Connector[];
  roofs: Roof[];
  /** Where the user's avatar appears and where reachability starts (level 0) */
  entrance: { roomId: string; at: Vec2 };
  gate: { at: Vec2 };
  workSeats: number;
  starter: StarterEntry[];
  garage?: GarageSpec;
  // Driveway spots on the lot (see DrivewaySpot); none on a tier without a paved place to park.
  driveways?: DrivewaySpot[];
  expansionSlots: ExpansionSlot[];
  unlocks: string[];
  refurnish?: string[];
  fixtures?: Fixture[];
}

/** the fixtures standing on a level */
export function fixturesAt(bp: Pick<Blueprint, 'fixtures'>, level: number): Fixture[] {
  return (bp.fixtures ?? []).filter((f) => f.level === level);
}

// The levels of a blueprint, ascending.
export function levelsOf(bp: Blueprint): number[] {
  return bp.floors.map((f) => f.level).sort((a, b) => a - b);
}

export function isOutdoorKind(kind: string): boolean {
  return (OUTDOOR_KINDS as readonly string[]).includes(kind);
}

export function drivewaysOf(bp: Pick<Blueprint, 'driveways'>): readonly DrivewaySpot[] {
  return bp.driveways ?? [];
}

function groundOutdoorRects(input: Partial<Blueprint>): Rect[] {
  const out: Rect[] = [];
  for (const f of Array.isArray(input.floors) ? input.floors : []) {
    if (!isRecord(f) || f.level !== 0 || !Array.isArray(f.rooms)) continue;
    for (const r of f.rooms)
      if (
        isRecord(r) &&
        OUTDOOR_KINDS.includes(r.kind as RoomKind) &&
        isRecord(r.rect) &&
        isValidRect(r.rect as Rect)
      )
        out.push(r.rect as Rect);
  }
  return out;
}

export function floorAt(bp: Blueprint, level: number): BlueprintFloor | undefined {
  return bp.floors.find((f) => f.level === level);
}

// Rooms, including bought expansions; only those of `level` when it is given.
export function roomsOf(
  bp: Blueprint,
  expansions: readonly string[] = [],
  level?: number,
): BlueprintRoom[] {
  const out: BlueprintRoom[] = [];
  for (const f of bp.floors) {
    if (level === undefined || f.level === level) out.push(...f.rooms);
  }
  for (const s of bp.expansionSlots) {
    if (!s.room || !expansions.includes(s.id)) continue;
    if (level === undefined || s.level === level) out.push(s.room);
  }
  return out;
}

export function doorsOf(bp: Blueprint, expansions: readonly string[] = [], level?: number): Door[] {
  const out: Door[] = [];
  for (const f of bp.floors) {
    if (level === undefined || f.level === level) out.push(...f.doors);
  }
  for (const s of bp.expansionSlots) {
    if (!s.door || !expansions.includes(s.id)) continue;
    if (level === undefined || s.level === level) out.push(s.door);
  }
  return out;
}

export function windowsOf(bp: Blueprint, level?: number): WindowSpec[] {
  return bp.floors.flatMap((f) => (level === undefined || f.level === level ? f.windows : []));
}

export function connectorsAt(bp: Blueprint, level: number): Connector[] {
  return bp.connectors.filter((c) => c.levels.includes(level));
}

export function levelOf(bp: Blueprint, roomId: string): number | null {
  for (const f of bp.floors) if (f.rooms.some((r) => r.id === roomId)) return f.level;
  for (const s of bp.expansionSlots) if (s.room?.id === roomId) return s.level;
  return null;
}

/** The level a door or window sits on (base openings and slot doors), or null */
export function levelOfOpening(bp: Blueprint, id: string): number | null {
  for (const f of bp.floors) {
    if (f.doors.some((d) => d.id === id) || f.windows.some((w) => w.id === id)) return f.level;
  }
  for (const s of bp.expansionSlots) if (s.door?.id === id) return s.level;
  return null;
}

// Room ids per level (fitted or shell), for the HomeView.
export function levelRooms(
  bp: Blueprint,
  expansions: readonly string[] = [],
): { level: number; kind: 'fitted' | 'shell'; rooms: string[] }[] {
  return bp.floors
    .map((f) => ({
      level: f.level,
      kind: fittedKind(bp, f, expansions),
      rooms: roomsOf(bp, expansions, f.level).map((r) => r.id),
    }))
    .sort((a, b) => a.level - b.level);
}

function fittedKind(
  bp: Blueprint,
  floor: BlueprintFloor,
  expansions: readonly string[],
): 'fitted' | 'shell' {
  if (floor.kind === 'fitted') return 'fitted';
  return bp.expansionSlots.some(
    (s) => s.level === floor.level && s.floorTemplate && expansions.includes(s.id),
  )
    ? 'fitted'
    : 'shell';
}

export function roomAt(rooms: readonly BlueprintRoom[], p: Vec2): BlueprintRoom | null {
  return rooms.find((r) => pointInRect(p, r.rect)) ?? null;
}

/** The span [lo, hi] of a room edge on a wall line, or null when the room has no edge there */
function edgeSpan(rect: Rect, axis: 'x' | 'z', at: number): [number, number] | null {
  const e = 1e-6;
  if (axis === 'x' && (Math.abs(rect.minX - at) < e || Math.abs(rect.maxX - at) < e)) {
    return [rect.minZ, rect.maxZ];
  }
  if (axis === 'z' && (Math.abs(rect.minZ - at) < e || Math.abs(rect.maxZ - at) < e)) {
    return [rect.minX, rect.maxX];
  }
  return null;
}

export function doorSpan(door: Pick<Door, 'center' | 'width'>): [number, number] {
  return [door.center - door.width / 2, door.center + door.width / 2];
}

export const DOOR_APPROACH_DEPTH = 2.0;
export const DOOR_APPROACH_WIDEN = 0.1;

export function doorApproachRects(
  door: Pick<Door, 'axis' | 'at' | 'center' | 'width'>,
  depth = DOOR_APPROACH_DEPTH,
  widen = DOOR_APPROACH_WIDEN,
): Rect[] {
  const [a, b] = doorSpan(door);
  const h0 = a - widen;
  const h1 = b + widen;
  return door.axis === 'x'
    ? [
        { minX: door.at - depth, maxX: door.at, minZ: h0, maxZ: h1 },
        { minX: door.at, maxX: door.at + depth, minZ: h0, maxZ: h1 },
      ]
    : [
        { minX: h0, maxX: h1, minZ: door.at - depth, maxZ: door.at },
        { minX: h0, maxX: h1, minZ: door.at, maxZ: door.at + depth },
      ];
}

export function doorClearanceRects(door: Door, depth = 0.9): Rect[] {
  const [h0, h1] = doorSpan(door);
  return door.axis === 'x'
    ? [
        { minX: door.at - depth, maxX: door.at, minZ: h0, maxZ: h1 },
        { minX: door.at, maxX: door.at + depth, minZ: h0, maxZ: h1 },
      ]
    : [
        { minX: h0, maxX: h1, minZ: door.at - depth, maxZ: door.at },
        { minX: h0, maxX: h1, minZ: door.at, maxZ: door.at + depth },
      ];
}

/** Rooms reachable from `start` through doors on one level ('outside' is not a room) */
export function connectedRooms(
  rooms: readonly BlueprintRoom[],
  doors: readonly Door[],
  start: string,
): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    for (const d of doors) {
      const [a, b] = d.rooms;
      const other = a === cur ? b : b === cur ? a : null;
      if (other && other !== 'outside' && !seen.has(other) && rooms.some((r) => r.id === other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return seen;
}

/** Rooms reachable from `start` through doors AND vertical connectors, across every level */
export function connectedAcross(
  rooms: readonly BlueprintRoom[],
  doors: readonly Door[],
  connectors: readonly Connector[],
  start: string,
): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  const known = new Set(rooms.map((r) => r.id));
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    const next: string[] = [];
    for (const d of doors) {
      const [a, b] = d.rooms;
      const other = a === cur ? b : b === cur ? a : null;
      if (other && other !== 'outside') next.push(other);
    }
    for (const c of connectors) {
      if (!c.entries.some((e) => e.roomId === cur)) continue;
      for (const e of c.entries) next.push(e.roomId);
    }
    for (const n of next) {
      if (known.has(n) && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

export function entryClearance(c: Connector, entry: ConnectorEntry): Rect {
  const r = c.rect;
  const len = CONNECTOR_MODULES[c.module].landing;
  const p = entry.at;
  // Which side of the rect is the entry on? Compare how far it lies beyond each edge.
  const beyond = {
    minX: r.minX - p.x,
    maxX: p.x - r.maxX,
    minZ: r.minZ - p.z,
    maxZ: p.z - r.maxZ,
  };
  const side = (Object.entries(beyond) as [keyof typeof beyond, number][]).sort(
    (a, b) => b[1] - a[1],
  )[0][0];
  switch (side) {
    case 'minX':
      return { minX: r.minX - len, maxX: r.minX, minZ: r.minZ, maxZ: r.maxZ };
    case 'maxX':
      return { minX: r.maxX, maxX: r.maxX + len, minZ: r.minZ, maxZ: r.maxZ };
    case 'minZ':
      return { minX: r.minX, maxX: r.maxX, minZ: r.minZ - len, maxZ: r.minZ };
    case 'maxZ':
      return { minX: r.minX, maxX: r.maxX, minZ: r.maxZ, maxZ: r.maxZ + len };
  }
}

export function connectorBlockRects(c: Connector, level: number): Rect[] {
  if (!c.levels.includes(level)) return [];
  return [c.rect, ...c.entries.filter((e) => e.level === level).map((e) => entryClearance(c, e))];
}

export function starterWorkSeats(
  bp: Pick<Blueprint, 'starter'>,
  seatsOf: (itemId: string) => number,
): number {
  return bp.starter.reduce((n, s) => n + seatsOf(s.itemId), 0);
}

export interface BlueprintValidateOptions {
  seatsOf?: (itemId: string) => number | undefined;
  knownItem?: (itemId: string) => boolean;
}

function checkRoom(
  room: unknown,
  path: string,
  lot: Rect,
  issues: IssueList,
): room is BlueprintRoom {
  if (!isRecord(room)) {
    issues.add(path, 'must be an object');
    return false;
  }
  if (!isId(room.id)) issues.add(`${path}.id`, 'must be an id');
  if (typeof room.name !== 'string' || room.name.length === 0 || room.name.length > 40) {
    issues.add(`${path}.name`, 'must be 1-40 characters');
  }
  if (!ROOM_KINDS.includes(room.kind as RoomKind)) issues.add(`${path}.kind`, 'unknown room kind');
  if (!isId(room.floorMat)) issues.add(`${path}.floorMat`, 'must be a material id');
  if (!isId(room.wallMat)) issues.add(`${path}.wallMat`, 'must be a material id');
  const r = room.rect as Rect;
  if (!isRecord(r) || !isValidRect(r)) {
    issues.add(`${path}.rect`, 'must be a rectangle with min < max');
    return false;
  }
  for (const k of ['minX', 'maxX', 'minZ', 'maxZ'] as const) {
    if (!onGrid(r[k])) issues.add(`${path}.rect.${k}`, `must be on the ${GRID} m grid`);
  }
  if (r.maxX - r.minX < MIN_ROOM_SIDE || r.maxZ - r.minZ < MIN_ROOM_SIDE) {
    issues.add(`${path}.rect`, `rooms are at least ${MIN_ROOM_SIDE} m on each side`);
  }
  if (!rectContains(lot, r)) issues.add(`${path}.rect`, 'must lie inside the lot');
  return true;
}

function checkDoor(
  door: unknown,
  path: string,
  rooms: readonly BlueprintRoom[],
  issues: IssueList,
): door is Door {
  if (!isRecord(door)) {
    issues.add(path, 'must be an object');
    return false;
  }
  if (!isId(door.id)) issues.add(`${path}.id`, 'must be an id');
  if (door.axis !== 'x' && door.axis !== 'z') issues.add(`${path}.axis`, "must be 'x' or 'z'");
  for (const k of ['at', 'center', 'width'] as const) {
    if (!isFiniteNumber(door[k])) issues.add(`${path}.${k}`, 'must be a number');
  }
  if (!Array.isArray(door.rooms) || door.rooms.length !== 2) {
    issues.add(`${path}.rooms`, 'must name two rooms');
    return false;
  }
  if (typeof door.module !== 'string' || !(door.module in DOOR_MODULES)) {
    issues.add(`${path}.module`, 'unknown door module');
    return false;
  }
  if (issues.issues.some((i) => i.path.startsWith(path))) return false;
  const d = door as unknown as Door;
  const mod = DOOR_MODULES[d.module];
  if (Math.abs(d.width - mod.width) > 1e-6) {
    issues.add(`${path}.width`, `module ${d.module} is ${mod.width} m wide`);
  }
  if (mod.width < MIN_DOOR_WIDTH)
    issues.add(`${path}.width`, `doors are at least ${MIN_DOOR_WIDTH} m`);
  if (mod.exteriorOnly && !d.rooms.includes('outside')) {
    issues.add(`${path}.module`, `${d.module} is an exterior door`);
  }
  if (!onGrid(d.center - mod.width / 2)) {
    issues.add(`${path}.center`, `the module edges must be on the ${GRID} m grid`);
  }
  const [lo, hi] = doorSpan({ center: d.center, width: mod.width });
  const ends = d.rooms.filter((id) => id !== 'outside');
  if (ends.length === 0) issues.add(`${path}.rooms`, "a door can't join the outside to itself");
  if (d.rooms[0] === d.rooms[1]) issues.add(`${path}.rooms`, 'a door joins two different rooms');
  for (const id of ends) {
    const room = rooms.find((r) => r.id === id);
    if (!room) {
      issues.add(`${path}.rooms`, `unknown room "${id}"`);
      continue;
    }
    const span = edgeSpan(room.rect, d.axis, d.at);
    if (!span) {
      issues.add(`${path}.at`, `is not on a wall of room "${id}"`);
      continue;
    }
    // keep a jamb (one wall thickness) at both ends of the opening
    if (lo < span[0] + WALL_THICKNESS - 1e-6 || hi > span[1] - WALL_THICKNESS + 1e-6) {
      issues.add(`${path}.center`, `the opening runs past the wall of room "${id}"`);
    }
  }
  return true;
}

function checkWindow(
  w: unknown,
  path: string,
  rooms: readonly BlueprintRoom[],
  tier: TierId | null,
  issues: IssueList,
): w is WindowSpec {
  if (!isRecord(w)) {
    issues.add(path, 'must be an object');
    return false;
  }
  if (!isId(w.id)) issues.add(`${path}.id`, 'must be an id');
  const room = rooms.find((r) => r.id === w.roomId);
  if (!room) {
    issues.add(`${path}.roomId`, 'unknown room');
    return false;
  }
  if (w.axis !== 'x' && w.axis !== 'z') {
    issues.add(`${path}.axis`, "must be 'x' or 'z'");
    return false;
  }
  if (!isFiniteNumber(w.at) || !isFiniteNumber(w.center) || !isFiniteNumber(w.width)) {
    issues.add(path, 'at, center and width must be numbers');
    return false;
  }
  if (typeof w.module !== 'string' || !(w.module in WINDOW_MODULES)) {
    issues.add(`${path}.module`, 'unknown window module');
    return false;
  }
  const win = w as unknown as WindowSpec;
  const mod = WINDOW_MODULES[win.module];
  if (Math.abs(win.width - mod.width) > 1e-6)
    issues.add(`${path}.width`, `module ${win.module} is ${mod.width} m wide`);
  if (mod.floorToCeiling && tier !== null && tierRank(tier) < tierRank('villa')) {
    issues.add(`${path}.module`, 'floor-to-ceiling glass starts at the Villa');
  }
  if (!onGrid(win.center - mod.width / 2)) {
    issues.add(`${path}.center`, `the module edges must be on the ${GRID} m grid`);
  }
  const span = edgeSpan(room.rect, win.axis, win.at);
  if (!span) {
    issues.add(`${path}.at`, 'is not on a wall of its room');
    return true;
  }
  const [lo, hi] = doorSpan({ center: win.center, width: mod.width });
  if (lo < span[0] + WALL_THICKNESS - 1e-6 || hi > span[1] - WALL_THICKNESS + 1e-6) {
    issues.add(`${path}.center`, 'runs past the wall');
  }
  return true;
}

function checkOpeningOverlaps(
  openings: { id: string; axis: 'x' | 'z'; at: number; center: number; width: number }[],
  path: string,
  issues: IssueList,
): void {
  for (let i = 0; i < openings.length; i++) {
    for (let j = i + 1; j < openings.length; j++) {
      const a = openings[i];
      const b = openings[j];
      if (a.axis !== b.axis || Math.abs(a.at - b.at) > 1e-6) continue;
      const [a0, a1] = doorSpan(a);
      const [b0, b1] = doorSpan(b);
      if (a0 < b1 - 1e-6 && b0 < a1 - 1e-6) {
        issues.add(path, `openings "${a.id}" and "${b.id}" overlap`);
      }
    }
  }
}

const YAWS = [0, 90, 180, 270];

export function validateBlueprint(
  input: unknown,
  opts: BlueprintValidateOptions = {},
): Validated<Blueprint> {
  const issues = new IssueList();
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as Blueprint);
  }
  if (input.schema !== 2) issues.add('schema', 'must be 2');
  const tier = TIER_IDS.includes(input.tier as TierId) ? (input.tier as TierId) : null;
  if (!tier) issues.add('tier', 'unknown tier');
  if (typeof input.name !== 'string' || input.name.length === 0) issues.add('name', 'required');
  if (!isFiniteNumber(input.price) || input.price < 0 || !Number.isInteger(input.price)) {
    issues.add('price', 'must be a whole number >= 0');
  }
  if (
    !FACADE_STYLES.includes(input.style as FacadeStyleId) ||
    (tier && input.style !== TIER_STYLE[tier])
  ) {
    issues.add('style', "must be the tier's facade set (TIER_STYLE)");
  }
  const lotIn = input.lot as { w: unknown; d: unknown } | undefined;
  if (!isRecord(lotIn) || lotIn.w !== LOT.w || lotIn.d !== LOT.d) {
    issues.add('lot', `every tier stands on the same ${LOT.w} x ${LOT.d} m lot`);
    return issues.result(input as unknown as Blueprint);
  }
  const lot: Rect = { minX: 0, maxX: LOT.w, minZ: 0, maxZ: LOT.d };

  if (!Array.isArray(input.floors) || input.floors.length < 1 || input.floors.length > MAX_FLOORS) {
    issues.add('floors', `needs 1-${MAX_FLOORS} floors`);
    return issues.result(input as unknown as Blueprint);
  }
  const levels: number[] = [];
  const floorKind = new Map<number, 'fitted' | 'shell'>();
  const roomsByLevel = new Map<number, BlueprintRoom[]>();
  const allRooms: BlueprintRoom[] = [];
  const allDoors: Door[] = [];
  const levelOfRoomId = new Map<string, number>();
  const ids = new Set<string>();
  (input.floors as unknown[]).forEach((f, fi) => {
    const fp = `floors[${fi}]`;
    if (!isRecord(f)) return issues.add(fp, 'must be an object');
    if (
      !Number.isInteger(f.level) ||
      (f.level as number) < MIN_LEVEL ||
      (f.level as number) > MAX_LEVEL
    ) {
      return issues.add(`${fp}.level`, `must be a whole number ${MIN_LEVEL}..${MAX_LEVEL}`);
    }
    const level = f.level as number;
    if (levels.includes(level)) issues.add(`${fp}.level`, `duplicate level ${level}`);
    if (levels.length > 0 && level < (levels[levels.length - 1] as number)) {
      issues.add(`${fp}.level`, 'floors must be sorted ascending');
    }
    levels.push(level);
    if (f.kind !== 'fitted' && f.kind !== 'shell') issues.add(`${fp}.kind`, "'fitted' or 'shell'");
    else floorKind.set(level, f.kind);
    const roomsIn = Array.isArray(f.rooms) ? f.rooms : [];
    if (roomsIn.length === 0) issues.add(`${fp}.rooms`, 'needs at least one room');
    const rooms: BlueprintRoom[] = [];
    roomsIn.forEach((r, i) => {
      if (checkRoom(r, `${fp}.rooms[${i}]`, lot, issues)) {
        rooms.push(r);
        if (ids.has(r.id)) issues.add(`${fp}.rooms`, `duplicate room id "${r.id}"`);
        ids.add(r.id);
        levelOfRoomId.set(r.id, level);
        if (f.kind === 'shell' && r.kind !== 'hall') {
          issues.add(`${fp}.rooms[${i}].kind`, "a shell floor has only 'hall' rooms");
        }
      }
    });
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        if (rectsOverlap(rooms[i].rect, rooms[j].rect)) {
          issues.add(`${fp}.rooms`, `rooms "${rooms[i].id}" and "${rooms[j].id}" overlap`);
        }
      }
    }
    roomsByLevel.set(level, rooms);
    allRooms.push(...rooms);
    const doors: Door[] = [];
    (Array.isArray(f.doors) ? f.doors : []).forEach((d, i) => {
      if (checkDoor(d, `${fp}.doors[${i}]`, rooms, issues)) doors.push(d);
    });
    allDoors.push(...doors);
    const windows: WindowSpec[] = [];
    (Array.isArray(f.windows) ? f.windows : []).forEach((w, i) => {
      if (checkWindow(w, `${fp}.windows[${i}]`, rooms, tier, issues)) windows.push(w);
    });
    checkOpeningOverlaps([...doors, ...windows], `${fp}.doors`, issues);
  });
  if (!levels.includes(0)) issues.add('floors', 'must include level 0');
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] !== (levels[i - 1] as number) + 1)
      issues.add('floors', 'levels must be contiguous');
  }

  for (const level of levels) {
    if (level === 0) continue;
    const below = level > 0 ? level - 1 : 0;
    const support = (roomsByLevel.get(below) ?? []).filter((r) => isSupportKind(r.kind));
    for (const r of roomsByLevel.get(level) ?? []) {
      if (
        !rectCoveredByUnion(
          r.rect,
          support.map((s) => s.rect),
        )
      ) {
        issues.add(
          `rooms.${r.id}`,
          level > 0
            ? `is not supported by the rooms of level ${below}`
            : 'the basement must lie inside the ground floor',
        );
      }
    }
  }

  const connectors: Connector[] = [];
  const connectorIds = new Set<string>();
  if (!Array.isArray(input.connectors)) issues.add('connectors', 'must be an array');
  (Array.isArray(input.connectors) ? input.connectors : []).forEach((c: unknown, i) => {
    const p = `connectors[${i}]`;
    if (!isRecord(c)) return issues.add(p, 'must be an object');
    if (!isId(c.id)) issues.add(`${p}.id`, 'must be an id');
    else if (connectorIds.has(c.id)) issues.add(`${p}.id`, 'duplicate connector id');
    else connectorIds.add(c.id);
    if (c.kind !== 'stairs' && c.kind !== 'elevator')
      return issues.add(`${p}.kind`, 'unknown kind');
    if (typeof c.module !== 'string' || !(c.module in CONNECTOR_MODULES))
      return issues.add(`${p}.module`, 'unknown connector module');
    const mod = CONNECTOR_MODULES[c.module as ConnectorModuleId];
    if (mod.kind !== c.kind) issues.add(`${p}.module`, `${c.module} is not a ${c.kind} module`);
    if (!YAWS.includes(c.yaw as number)) issues.add(`${p}.yaw`, 'must be 0, 90, 180 or 270');
    const lv = c.levels;
    if (
      !Array.isArray(lv) ||
      !lv.every((n) => Number.isInteger(n) && levels.includes(n as number))
    ) {
      return issues.add(`${p}.levels`, 'must list levels of this blueprint');
    }
    const served = lv as number[];
    if (served.length < 2) issues.add(`${p}.levels`, 'a connector serves at least two levels');
    if (c.kind === 'stairs' && served.length !== 2)
      issues.add(`${p}.levels`, 'stairs join exactly two levels');
    for (let k = 1; k < served.length; k++) {
      if (served[k] !== served[k - 1] + 1) issues.add(`${p}.levels`, 'levels must be adjacent');
    }
    const rect = c.rect as Rect;
    if (!isRecord(rect) || !isValidRect(rect))
      return issues.add(`${p}.rect`, 'must be a rectangle');
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ'] as const) {
      if (!onGrid(rect[k])) issues.add(`${p}.rect.${k}`, `must be on the ${GRID} m grid`);
    }
    const swap = c.yaw === 90 || c.yaw === 270;
    const w = swap ? mod.d : mod.w;
    const d = swap ? mod.w : mod.d;
    if (Math.abs(rect.maxX - rect.minX - w) > 1e-6 || Math.abs(rect.maxZ - rect.minZ - d) > 1e-6) {
      issues.add(`${p}.rect`, `${c.module} is ${w} x ${d} m at yaw ${String(c.yaw)}`);
    }
    // The rect lies inside one room on every served level.
    for (const level of served) {
      const host = (roomsByLevel.get(level) ?? []).find((r) => rectContains(r.rect, rect));
      if (!host) issues.add(`${p}.rect`, `must lie inside one room of level ${level}`);
    }
    const entries = Array.isArray(c.entries) ? (c.entries as ConnectorEntry[]) : null;
    if (!entries) return issues.add(`${p}.entries`, 'must be an array');
    for (const level of served) {
      if (!entries.some((e) => isRecord(e) && e.level === level)) {
        issues.add(`${p}.entries`, `needs an entry on level ${level}`);
      }
    }
    entries.forEach((e, k) => {
      const q = `${p}.entries[${k}]`;
      if (!isRecord(e) || !served.includes(e.level as number))
        return issues.add(q, 'level not served');
      const room = (roomsByLevel.get(e.level) ?? []).find((r) => r.id === e.roomId);
      if (!room) return issues.add(`${q}.roomId`, `no such room on level ${e.level}`);
      const at = e.at as Vec2;
      if (
        !isRecord(at) ||
        !isFiniteNumber(at.x) ||
        !isFiniteNumber(at.z) ||
        !pointInRect(at, room.rect)
      ) {
        return issues.add(`${q}.at`, 'must be inside its room');
      }
      if (at.x > rect.minX && at.x < rect.maxX && at.z > rect.minZ && at.z < rect.maxZ) {
        issues.add(`${q}.at`, 'must be outside the connector');
      }
    });
    connectors.push(c as unknown as Connector);
  });

  const level0 = roomsByLevel.get(0) ?? [];
  const entrance = input.entrance as Blueprint['entrance'] | undefined;
  const entranceRoom = isRecord(entrance)
    ? level0.find((r) => r.id === entrance.roomId)
    : undefined;
  if (!entranceRoom) {
    issues.add('entrance.roomId', 'must name a room on level 0');
  } else if (!isRecord(entrance?.at) || !pointInRect(entrance.at, entranceRoom.rect)) {
    issues.add('entrance.at', 'must be inside the entrance room');
  }
  const gate = input.gate as Blueprint['gate'] | undefined;
  if (
    !isRecord(gate) ||
    !isRecord(gate.at) ||
    !isFiniteNumber(gate.at.x) ||
    gate.at.z !== 0 ||
    gate.at.x <= 1 ||
    gate.at.x >= LOT.w - 1
  ) {
    issues.add('gate.at', 'must be a point on the lot front (z = 0), away from the corners');
  }

  const slotRooms: BlueprintRoom[] = [];
  const slotDoors: Door[] = [];
  const slots = Array.isArray(input.expansionSlots) ? input.expansionSlots : null;
  if (!slots) issues.add('expansionSlots', 'must be an array');
  const slotIds = new Set<string>();
  slots?.forEach((s: unknown, i) => {
    const p = `expansionSlots[${i}]`;
    if (!isRecord(s) || !isId(s.id)) return issues.add(p, 'needs an id');
    if (slotIds.has(s.id)) issues.add(`${p}.id`, 'duplicate slot id');
    slotIds.add(s.id);
    if (!isFiniteNumber(s.price) || s.price < 0) issues.add(`${p}.price`, 'must be >= 0');
    if (!Number.isInteger(s.level) || !levels.includes(s.level as number)) {
      return issues.add(`${p}.level`, 'must be a level of this blueprint');
    }
    const level = s.level as number;
    const fit = s.floorTemplate;
    if (fit !== undefined) {
      if (!FLOOR_TEMPLATES.includes(fit as FloorTemplate))
        issues.add(`${p}.floorTemplate`, 'unknown template');
      if (floorKind.get(level) !== 'shell')
        issues.add(`${p}.level`, 'a fit-out needs a shell floor');
    } else if (floorKind.get(level) === 'shell') {
      issues.add(`${p}.floorTemplate`, 'a slot on a shell floor is a fit-out and needs a template');
    }
    if (s.room === undefined && fit === undefined)
      issues.add(p, 'needs a room or a floor template');
    if (s.room !== undefined) {
      const levelRooms = roomsByLevel.get(level) ?? [];
      if (checkRoom(s.room, `${p}.room`, lot, issues)) {
        const room = s.room as BlueprintRoom;
        if (ids.has(room.id)) issues.add(`${p}.room.id`, 'clashes with a room id');
        ids.add(room.id);
        levelOfRoomId.set(room.id, level);
        for (const r of [
          ...levelRooms,
          ...slotRooms.filter((x) => levelOfRoomId.get(x.id) === level),
        ]) {
          if (rectsOverlap(r.rect, room.rect)) issues.add(`${p}.room`, `overlaps room "${r.id}"`);
        }
        if (level > 0) {
          const below = (roomsByLevel.get(level - 1) ?? []).filter((r) => isSupportKind(r.kind));
          if (
            !rectCoveredByUnion(
              room.rect,
              below.map((b) => b.rect),
            )
          )
            issues.add(`${p}.room`, `is not supported by the rooms of level ${level - 1}`);
        }
        slotRooms.push(room);
        if (!isRecord(s.door)) issues.add(`${p}.door`, 'a slot room needs a door');
        else if (checkDoor(s.door, `${p}.door`, [...levelRooms, room], issues)) {
          slotDoors.push(s.door);
        }
      }
    }
  });
  allRooms.push(...slotRooms);
  allDoors.push(...slotDoors);

  if (entranceRoom) {
    const reach = connectedAcross(allRooms, allDoors, connectors, entranceRoom.id);
    for (const r of allRooms) {
      if (!reach.has(r.id))
        issues.add('floors', `room "${r.id}" has no door path from the entrance`);
    }
  }

  if (!Array.isArray(input.roofs)) issues.add('roofs', 'must be an array');
  (Array.isArray(input.roofs) ? input.roofs : []).forEach((rf: unknown, i) => {
    const p = `roofs[${i}]`;
    if (!isRecord(rf)) return issues.add(p, 'must be an object');
    if (!ROOF_KINDS.includes(rf.kind as RoofKind)) issues.add(`${p}.kind`, 'unknown roof kind');
    if (!Number.isInteger(rf.level) || !levels.includes(rf.level as number))
      return issues.add(`${p}.level`, 'must be a level of this blueprint');
    const r = rf.rect as Rect;
    if (!isRecord(r) || !isValidRect(r)) return issues.add(`${p}.rect`, 'must be a rectangle');
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ'] as const) {
      if (!onGrid(r[k])) issues.add(`${p}.rect.${k}`, `must be on the ${GRID} m grid`);
    }
    if (rf.ridge !== undefined && rf.ridge !== 'x' && rf.ridge !== 'z')
      issues.add(`${p}.ridge`, "'x' or 'z'");
    if (rf.ridge !== undefined && rf.kind !== 'gable' && rf.kind !== 'hip')
      issues.add(`${p}.ridge`, 'only gable and hip roofs have a ridge');
    const under = (roomsByLevel.get(rf.level as number) ?? [])
      .filter((x) => isSupportKind(x.kind) && x.kind !== 'terrace')
      .map((x) => x.rect);
    if (!rectCoveredByUnion(r, under))
      issues.add(`${p}.rect`, 'must lie over indoor rooms of its level');
    if (rf.kind !== 'terrace') {
      for (const above of roomsByLevel.get((rf.level as number) + 1) ?? []) {
        if (rectsOverlap(above.rect, r))
          issues.add(`${p}.rect`, `room "${above.id}" stands on this roof`);
      }
    }
  });

  const roomIds = new Set(allRooms.map((r) => r.id));
  if (!Array.isArray(input.starter)) issues.add('starter', 'must be an array');
  const keys = new Set<string>();
  (Array.isArray(input.starter) ? input.starter : []).forEach((s: unknown, i) => {
    const p = `starter[${i}]`;
    if (!isRecord(s) || !isId(s.key) || !isId(s.itemId))
      return issues.add(p, 'needs key and itemId');
    if (keys.has(s.key)) issues.add(`${p}.key`, 'duplicate key');
    keys.add(s.key);
    if (!isId(s.roomId) || !roomIds.has(s.roomId)) issues.add(`${p}.roomId`, 'unknown room');
    if (!isFiniteNumber(s.x) || !isFiniteNumber(s.z) || !onGrid(s.x) || !onGrid(s.z))
      issues.add(`${p}.x`, `position must be on the ${GRID} m grid`);
    if (!isFiniteNumber(s.rot) || s.rot < 0 || s.rot >= 360)
      issues.add(`${p}.rot`, 'must be 0-359');
    if (s.variant !== undefined && !isId(s.variant)) issues.add(`${p}.variant`, 'must be an id');
    if (opts.knownItem && !opts.knownItem(s.itemId))
      issues.add(`${p}.itemId`, `unknown item "${s.itemId}"`);
  });
  if (!Number.isInteger(input.workSeats) || (input.workSeats as number) < MIN_WORK_SEATS) {
    issues.add('workSeats', `every tier seats at least ${MIN_WORK_SEATS} working agents`);
  } else if (opts.seatsOf && Array.isArray(input.starter)) {
    const seats = (input.starter as StarterEntry[]).reduce(
      (n, s) => n + (opts.seatsOf?.(s.itemId) ?? 0),
      0,
    );
    if (seats !== input.workSeats) {
      issues.add(
        'workSeats',
        `is ${String(input.workSeats)} but the starter furnishing seats ${seats}`,
      );
    }
  }

  if (input.garage !== undefined) {
    const g = input.garage as GarageSpec;
    const room = isRecord(g) ? allRooms.find((r) => r.id === g.roomId) : undefined;
    if (!room || room.kind !== 'garage') issues.add('garage.roomId', 'must name a garage room');
    if (
      !isRecord(g) ||
      !Array.isArray(g.bays) ||
      g.bays.length < 1 ||
      g.bays.length > MAX_GARAGE_BAYS
    ) {
      issues.add('garage.bays', `needs 1-${MAX_GARAGE_BAYS} bays`);
    } else if (room) {
      g.bays.forEach((b, i) => {
        if (!isValidRect(b) || !rectContains(room.rect, b))
          issues.add(`garage.bays[${i}]`, 'must lie inside the garage');
      });
    }
  }
  if (input.driveways !== undefined) {
    const list = input.driveways as unknown;
    if (!Array.isArray(list) || list.length > MAX_DRIVEWAYS) {
      issues.add('driveways', `must be a list of at most ${MAX_DRIVEWAYS} spots`);
    } else {
      const ground = groundOutdoorRects(input as Partial<Blueprint>);
      const seen = new Set<string>();
      const spots = list as unknown[];
      spots.forEach((raw, i) => {
        const at = `driveways[${i}]`;
        const d = (isRecord(raw) ? raw : {}) as Partial<DrivewaySpot>;
        if (!isId(d.id) || seen.has(d.id as string)) issues.add(`${at}.id`, 'needs a unique id');
        else seen.add(d.id as string);
        const rect = isRecord(d.rect) && isValidRect(d.rect as Rect) ? (d.rect as Rect) : null;
        if (!rect || !ground.some((r) => rectContains(r, rect)))
          issues.add(`${at}.rect`, 'must lie inside an outdoor room on the ground floor');
        if (![0, 90, 180, 270].includes(d.rot as number))
          issues.add(`${at}.rot`, 'must be 0, 90, 180 or 270');
        if (d.size !== 'car' && d.size !== 'bike')
          issues.add(`${at}.size`, "must be 'car' or 'bike'");
        spots.slice(0, i).forEach((o, j) => {
          const other =
            isRecord(o) && isRecord(o.rect) && isValidRect(o.rect as unknown as Rect)
              ? (o.rect as unknown as Rect)
              : null;
          if (rect && other && rectsOverlap(rect, other))
            issues.add(`${at}.rect`, `overlaps driveways[${j}]`);
        });
      });
    }
  }
  if (!Array.isArray(input.unlocks) || !input.unlocks.every((t) => typeof t === 'string')) {
    issues.add('unlocks', 'must be a list of tags');
  }
  if (input.refurnish !== undefined) {
    if (
      !Array.isArray(input.refurnish) ||
      !input.refurnish.every((id) => roomIds.has(id as string))
    )
      issues.add('refurnish', 'must list rooms of this blueprint');
  }
  if (input.fixtures !== undefined) {
    if (!Array.isArray(input.fixtures)) issues.add('fixtures', 'must be an array');
    const fixtureIds = new Set<string>();
    (Array.isArray(input.fixtures) ? input.fixtures : []).forEach((f: unknown, i) => {
      const p = `fixtures[${i}]`;
      if (!isRecord(f) || !isId(f.id)) return issues.add(p, 'needs an id');
      if (fixtureIds.has(f.id)) issues.add(`${p}.id`, 'duplicate fixture id');
      fixtureIds.add(f.id);
      if (!FIXTURE_KINDS.includes(f.kind as FixtureKind)) issues.add(`${p}.kind`, 'unknown kind');
      if (!YAWS.includes(f.yaw as number)) issues.add(`${p}.yaw`, 'must be 0, 90, 180 or 270');
      const r = f.rect as Rect;
      if (!isRecord(r) || !isValidRect(r)) return issues.add(`${p}.rect`, 'must be a rectangle');
      const host = (roomsByLevel.get(f.level as number) ?? []).find((room) =>
        rectContains(room.rect, r),
      );
      if (!host) issues.add(`${p}.rect`, `must lie inside one room of level ${String(f.level)}`);
      for (const c of connectors)
        if (connectorBlockRects(c, f.level as number).some((z) => rectsOverlap(z, r)))
          issues.add(`${p}.rect`, `stands on connector "${c.id}"`);
      for (const d of allDoors)
        if (
          levelOfRoomId.get(d.rooms[0]) === f.level &&
          doorClearanceRects(d).some((z) => rectsOverlap(z, r))
        )
          issues.add(`${p}.rect`, `blocks door "${d.id}"`);
    });
  }
  return issues.result(input as unknown as Blueprint);
}
