import {
  FLOOR_STEP,
  HOOKS_UNTIL,
  PLACE_TEXT,
  TOP_STEP,
  WALL_BAND,
  WALL_STEP_ALONG,
  WALL_Y_STEP,
  cleanAt,
  footprintSize,
  freeKindOf,
  hasTop,
  isFreeKey,
  isRug,
  nextFreeKey,
  surfaceAccepts,
  turnedSize,
  wallExtent,
  type FreeAt,
  type FreeKind,
  type PlaceCode,
  type SurfaceKind,
} from '@shared/roomStyle/free';
import { itemOf, topOf, type OfficeItem } from '@shared/roomStyle/shop';
import { TOP_SPOTS, slotInfo } from '@shared/roomStyle/slots';
import { placed, supportMet, type PlacedDecor } from '@shared/roomStyle/style';
import {
  WALL_CLEARANCE,
  decorSpots,
  gridFor,
  itemCentre,
  keepClearZones,
  reachableSpots,
  sideDoorPlacements,
  standingSpots,
  wallReservations,
  type DecorSpot,
  type WallBox,
} from './decorSlots';
import {
  DESK_SIZE,
  DESK_TOP_Y,
  POD_TABLE_LAMP,
  rectAround,
  rotateY,
  type OfficeLayout,
  type Placement,
} from './deskLayout';
import { rectsOverlap, type Rect, type Vec2 } from './navGrid';
import { WINDOW_WIDTH, WINDOW_Y0 } from './wallTrim';
import { planShell, shellFactsOf } from './themeDetail/plan';
import { extentsOf } from './themeDetail/parts';
import { BAND_FROM, FLAT_MAX } from './themeDetail/shellAssemblies';
import type { RoomTheme } from '@shared/roomStyle/themes';

const HALF_PI = Math.PI / 2;

const clean = (v: number): number => Math.round(v * 1e6) / 1e6;
const inflate = (r: Rect, by: number): Rect => ({
  minX: r.minX - by,
  maxX: r.maxX + by,
  minZ: r.minZ - by,
  maxZ: r.maxZ + by,
});
// two pieces that only touch do not overlap (a few millimetres of float noise is not an overlap
// either).
const TOUCH = 0.004;
const overlap = (a: Rect, b: Rect): boolean => rectsOverlap(a, b, TOUCH);
const yawOfQ = (q: number): number => q * HALF_PI;
export const qOfYaw = (yaw: number): number => (((Math.round(yaw / HALF_PI) % 4) + 4) % 4) as number;

export function floorRectOf(item: OfficeItem, at: Pick<FreeAt, 'x' | 'z' | 'q'>): Rect {
  const s = footprintSize(item);
  return rectAround(at.x, at.z, s.w, s.d, yawOfQ(at.q));
}

export interface Surface {
  id: string;
  kind: SurfaceKind;
  label: string;
  cx: number;
  cz: number;
  yaw: number;
  // The height of the top.
  y: number;
  hw: number;
  hd: number;
  /** What already stands on it (a monitor, a lamp), as rects in the surface's own frame */
  props: Rect[];
  natural: number;
}

export function toLocal(s: Pick<Surface, 'cx' | 'cz' | 'yaw'>, wx: number, wz: number): Vec2 {
  return rotateY(wx - s.cx, wz - s.cz, -s.yaw);
}
export function toWorld(s: Pick<Surface, 'cx' | 'cz' | 'yaw'>, lx: number, lz: number): Vec2 {
  const p = rotateY(lx, lz, s.yaw);
  return { x: s.cx + p.x, z: s.cz + p.z };
}

const DESK_PROPS: readonly Rect[] = [
  { minX: -0.34, maxX: -0.04, minZ: -0.36, maxZ: 0.36 }, // the monitor
  { minX: -0.01, maxX: 0.45, minZ: -0.44, maxZ: 0.44 }, // the mat, the keyboard and the mouse
  { minX: -0.47, maxX: -0.2, minZ: -0.9, maxZ: -0.54 },
  { minX: -0.1, maxX: 0.24, minZ: -0.9, maxZ: -0.62 }, // the in-tray
  { minX: 0.18, maxX: 0.45, minZ: 0.46, maxZ: 0.8 }, // the papers and the button
  { minX: 0.24, maxX: 0.45, minZ: 0.8, maxZ: 0.9 }, // the touch pad
];

const SHELF_TOP = 0.8;
const TABLE_TOP = 0.36;
// How far the lamp on a pod's table reaches round its spot (its shade).
const POD_LAMP_R = 0.12;
function podLampRect(yaw: number): Rect {
  const p = rotateY(POD_TABLE_LAMP.x, POD_TABLE_LAMP.z, yaw);
  return { minX: p.x - POD_LAMP_R, maxX: p.x + POD_LAMP_R, minZ: p.z - POD_LAMP_R, maxZ: p.z + POD_LAMP_R };
}
const SILL_DEPTH = 0.2;

function roomSurfaces(layout: OfficeLayout): Surface[] {
  const out: Surface[] = [];
  layout.slots.forEach((s, i) => {
    out.push({
      id: `desk:${i}`,
      kind: 'desk',
      label: `Desk ${i + 1}`,
      cx: s.center.x,
      cz: s.center.z,
      yaw: s.rotation,
      y: DESK_TOP_Y,
      hw: DESK_SIZE.w / 2,
      hd: DESK_SIZE.d / 2,
      props: DESK_PROPS.map((r) => ({ ...r })),
      natural: 1,
    });
  });
  for (const f of layout.furniture) {
    const top = f.kind === 'shelf' ? SHELF_TOP : f.kind === 'coffeeTable' ? TABLE_TOP : null;
    if (top === null || !f.footprint) continue;
    const r = f.footprint;
    out.push({
      id: `furn:${f.id}`,
      kind: 'furniture',
      label: f.kind === 'shelf' ? 'the shelf' : 'the coffee table',
      cx: (r.minX + r.maxX) / 2,
      cz: (r.minZ + r.maxZ) / 2,
      yaw: 0,
      y: top,
      hw: (r.maxX - r.minX) / 2,
      hd: (r.maxZ - r.minZ) / 2,
      // (a pod's table has the pod's lamp on it: room.ts buildPodLamp)
      props: f.id.startsWith('pod-table-') ? [podLampRect(f.yaw)] : [],
      natural: 0,
    });
  }
  layout.windows.forEach((zc, w) => {
    out.push({
      id: `sill:${w}`,
      kind: 'sill',
      label: 'the window sill',
      cx: SILL_DEPTH / 2,
      cz: zc,
      yaw: 0,
      y: WINDOW_Y0,
      hw: SILL_DEPTH / 2,
      hd: WINDOW_WIDTH / 2,
      // the window's own pot plant stands at the east end of the ledge
      props: [{ minX: -SILL_DEPTH / 2, maxX: SILL_DEPTH / 2, minZ: 0.34, maxZ: WINDOW_WIDTH / 2 }],
      natural: 1,
    });
  });
  return out;
}

export interface PlaceWorld {
  layout: OfficeLayout;
  width: number;
  depth: number;
  blockers: Rect[];
  zones: Rect[];
  zonesAtWall: Rect[];
  /** What the zones are, for the words of a refusal */
  deskRects: Rect[];
  doorRects: Rect[];
  // the walls' reservations (decorSlots.wallReservations)
  wall: { z0: WallBox[]; x0: WallBox[] };
  // Where each wall's windows and doors are, for the words of a refusal.
  windowBoxes: { z0: WallBox[]; x0: WallBox[] };
  surfaces: Surface[];
  stops: Placement[];
  baseline: boolean[];
}

const worlds = new WeakMap<OfficeLayout, PlaceWorld>();

export function placeWorld(layout: OfficeLayout): PlaceWorld {
  const hit = worlds.get(layout);
  if (hit) return hit;
  const res = wallReservations(layout);
  const stops = standingSpots(layout);
  const doorRects: Rect[] = [
    {
      minX: layout.door.x - layout.door.w / 2 - 0.5,
      maxX: layout.door.x + layout.door.w / 2 + 0.5,
      minZ: 0,
      maxZ: 2.2,
    },
    ...sideDoorPlacements(layout).map((d) => d.rect),
  ];
  const windowBoxes: PlaceWorld['windowBoxes'] = { z0: [], x0: [] };
  for (const zc of layout.windows)
    windowBoxes.x0.push({ from: zc - WINDOW_WIDTH / 2 - 0.55, to: zc + WINDOW_WIDTH / 2 + 0.55, y0: 0.7, y1: 2.65 });
  const world: PlaceWorld = {
    layout,
    width: layout.width,
    depth: layout.depth,
    blockers: layout.obstacles.map((o) => inflate(o, 0.12)),
    zones: keepClearZones(layout),
    zonesAtWall: keepClearZones(layout, { workSpots: false }),
    deskRects: layout.slots.map((s) => s.footprint),
    doorRects,
    wall: res,
    windowBoxes,
    surfaces: roomSurfaces(layout),
    stops,
    baseline: reachableSpots(gridFor(layout, []), layout, stops),
  };
  worlds.set(layout, world);
  return world;
}

export interface Resolved {
  key: string;
  d: PlacedDecor;
  item: OfficeItem;
  at: FreeAt;
  /** True while it is still keyed by a spot of the old layout (it has not been migrated yet) */
  legacy: boolean;
  spot: DecorSpot;
  rect: Rect | null;
  top: number | null;
}

export interface Arrangement {
  pieces: Map<string, Resolved>;
  // The floor rects of the pieces that stand in the way (everything on the floor but rugs).
  floor: { key: string; rect: Rect; height: number }[];
  rugs: { key: string; rect: Rect }[];
  walls: { z0: (WallBox & { key: string })[]; x0: (WallBox & { key: string })[] };
  tops: Map<string, Surface>;
  onTop: Map<string, { key: string; rect: Rect }[]>;
  version: number;
}

export interface Resolution {
  arrangement: Arrangement;
  /** The pieces in the room, in the order they were given, the ones that can be shown */
  shown: Resolved[];
  hidden: { key: string; why: 'level' | 'nowhere' | 'support' | 'blocked' }[];
}

let arrangementVersion = 0;

const emptyArrangement = (): Arrangement => ({
  pieces: new Map(),
  floor: [],
  rugs: [],
  walls: { z0: [], x0: [] },
  tops: new Map(),
  onTop: new Map(),
  version: ++arrangementVersion,
});

const surfaceKindOf = (item: OfficeItem): SurfaceKind => (item.role === 'coffee' ? 'counter' : 'piece');

/** The top of a placed piece that carries one: its own frame, its footprint, at its own top */
function pieceSurface(r: Resolved): Surface | null {
  if (r.at.k !== 'floor' || !hasTop(r.item) || r.rect === null) return null;
  const s = footprintSize(r.item);
  return {
    id: r.key,
    kind: surfaceKindOf(r.item),
    label: `the ${r.item.name.toLowerCase()}`,
    cx: r.at.x,
    cz: r.at.z,
    yaw: yawOfQ(r.at.q),
    y: topOf(r.item),
    hw: s.w / 2,
    hd: s.d / 2,
    props: [],
    natural: 0,
  };
}

// the wall box a flush floor piece fills (it is against the wall when it stands within a hand of
// it).
const FLUSH_WITHIN = 0.14;
function flushBoxes(
  rect: Rect,
  height: number,
  key: string,
): { wall: 'z0' | 'x0'; box: WallBox & { key: string } }[] {
  const out: { wall: 'z0' | 'x0'; box: WallBox & { key: string } }[] = [];
  if (rect.minZ < FLUSH_WITHIN) out.push({ wall: 'z0', box: { key, from: rect.minX, to: rect.maxX, y0: 0, y1: height } });
  if (rect.minX < FLUSH_WITHIN) out.push({ wall: 'x0', box: { key, from: rect.minZ, to: rect.maxZ, y0: 0, y1: height } });
  return out;
}

export function wallBoxOf(item: OfficeItem, at: FreeAt): WallBox {
  const e = wallExtent(item);
  const y = at.y ?? 1.5;
  return { from: at.x - e.along / 2, to: at.x + e.along / 2, y0: y - e.high / 2, y1: y + e.high / 2 };
}

// The rect of a small piece on a top, in the top's own frame.
export function topRectOf(item: OfficeItem, at: Pick<FreeAt, 'x' | 'z' | 'q'>): Rect {
  const s = footprintSize(item);
  return rectAround(at.x, at.z, s.w, s.d, yawOfQ(at.q));
}

function addToArrangement(arr: Arrangement, r: Resolved): void {
  arr.pieces.set(r.key, r);
  if (r.at.k === 'floor' && r.rect) {
    if (isRug(r.item)) arr.rugs.push({ key: r.key, rect: r.rect });
    else {
      arr.floor.push({ key: r.key, rect: r.rect, height: r.item.height });
      for (const f of flushBoxes(r.rect, r.item.height, r.key)) arr.walls[f.wall].push(f.box);
      const surface = pieceSurface(r);
      if (surface) arr.tops.set(r.key, surface);
    }
  } else if (r.at.k === 'wall' && r.at.wall) {
    arr.walls[r.at.wall].push({ ...wallBoxOf(r.item, r.at), key: r.key });
  } else if (r.at.k === 'top' && r.at.on) {
    const list = arr.onTop.get(r.at.on) ?? [];
    list.push({ key: r.key, rect: topRectOf(r.item, r.at) });
    arr.onTop.set(r.at.on, list);
  }
}

export function withoutPiece(arr: Arrangement, key: string): Arrangement {
  if (!arr.pieces.has(key)) return arr;
  const next = emptyArrangement();
  for (const r of arr.pieces.values()) if (r.key !== key) addToArrangement(next, r);
  return next;
}

const slotKindOfAt = (item: OfficeItem, at: FreeAt): 'floor' | 'rug' | 'wall' | 'surface' =>
  at.k === 'wall' ? 'wall' : at.k === 'top' ? 'surface' : isRug(item) ? 'rug' : 'floor';

function poseOf(key: string, item: OfficeItem, at: FreeAt, y: number, rect: Rect | null, surface: Surface | null): DecorSpot {
  const kind = slotKindOfAt(item, at);
  const size = footprintSize(item);
  const e = wallExtent(item);
  const base = {
    id: key,
    kind,
    label: item.name,
    minLevel: 1,
    y,
    rect,
    // (a hung piece's width is how far along the wall it reaches)
    bounds: at.k === 'wall' ? { w: e.along, d: e.out, h: item.height } : { w: size.w, d: size.d, h: item.height },
    support: null,
    focus: null,
  };
  if (at.k === 'wall') {
    const wall = at.wall as 'z0' | 'x0';
    return {
      ...base,
      x: wall === 'z0' ? clean(at.x) : 0,
      z: wall === 'z0' ? 0 : clean(at.x),
      yaw: wall === 'z0' ? 0 : HALF_PI,
      wall,
    };
  }
  if (at.k === 'top' && surface) {
    const w = toWorld(surface, at.x, at.z);
    return { ...base, x: clean(w.x), z: clean(w.z), yaw: surface.yaw + yawOfQ(at.q) };
  }
  return { ...base, x: clean(at.x), z: clean(at.z), yaw: yawOfQ(at.q) };
}

function legacyAt(
  world: PlaceWorld,
  spots: ReadonlyMap<string, DecorSpot>,
  key: string,
  d: PlacedDecor,
  item: OfficeItem,
  decor: Readonly<Record<string, PlacedDecor>>,
): FreeAt | null {
  const spot = spots.get(key);
  const info = slotInfo(key);
  if (!spot || !info) return null;
  if (!supportMet(spot.support, decor as Record<string, PlacedDecor>)) return null;
  const turn = d.turn ?? 0;
  let yaw = spot.yaw + turn * HALF_PI;
  if (spot.kind === 'rug' && item.size) {
    const direct = item.size.w <= spot.bounds.w + 1e-9 && item.size.d <= spot.bounds.d + 1e-9;
    const turned = item.size.d <= spot.bounds.w + 1e-9 && item.size.w <= spot.bounds.d + 1e-9;
    if (!direct && turned && turn === 0) yaw += HALF_PI;
  }
  if (spot.kind === 'wall')
    return { k: 'wall', wall: spot.wall as 'z0' | 'x0', x: spot.wall === 'z0' ? spot.x : spot.z, z: 0, y: spot.y, q: 0 };
  if (spot.kind === 'floor' || spot.kind === 'rug') {
    const c = spot.kind === 'floor' ? itemCentre(spot, footprintSize(item).d) : { x: spot.x, z: spot.z };
    return { k: 'floor', x: clean(c.x), z: clean(c.z), q: qOfYaw(yaw) };
  }
  // a surface: on a desk, the shelf, the coffee table, a sill, or the top of the piece the spot is
  // anchored to
  const surfaceId = legacySurfaceId(world, key);
  if (!surfaceId) return null;
  const surface =
    world.surfaces.find((s) => s.id === surfaceId) ?? legacyAnchorSurface(world, spots, surfaceId, decor);
  if (!surface) return null;
  const local = toLocal(surface, spot.x, spot.z);
  return { k: 'top', on: surfaceId, x: clean(local.x), z: clean(local.z), q: qOfYaw(yaw - surface.yaw) };
}

function legacySurfaceId(world: PlaceWorld, key: string): string | null {
  let m = /^surf\.desk-(\d{1,2})$/.exec(key);
  if (m) return `desk:${m[1]}`;
  m = /^sill\.(\d)-\d$/.exec(key);
  if (m) return `sill:${m[1]}`;
  if (key === 'surf.shelf') return world.surfaces.find((s) => s.id === 'furn:shelf-cabinet') ? 'furn:shelf-cabinet' : null;
  if (key === 'surf.table') return world.surfaces.find((s) => s.id === 'furn:coffee-table') ? 'furn:coffee-table' : null;
  if (key === 'surf.coffee') return 'ne.2';
  const top = TOP_SPOTS.find((t) => t.id === key);
  return top ? top.anchor : null;
}

// The top of a legacy anchor piece (a spot of the old layout that carries a top), as it stands
function legacyAnchorSurface(
  world: PlaceWorld,
  spots: ReadonlyMap<string, DecorSpot>,
  anchorKey: string,
  decor: Readonly<Record<string, PlacedDecor>>,
): Surface | null {
  const d = decor[anchorKey];
  const item = d ? itemOf(d.item) : null;
  if (!d || !item || d.at) return null;
  const at = legacyAt(world, spots, anchorKey, d, item, decor);
  if (!at || at.k !== 'floor') return null;
  const rect = floorRectOf(item, at);
  return pieceSurface({ key: anchorKey, d, item, at, legacy: true, spot: spots.get(anchorKey) as DecorSpot, rect, top: topOf(item) });
}

export interface PlaceCheck {
  ok: boolean;
  code: 'ok' | PlaceCode;
  text: string;
}
const OK: PlaceCheck = { ok: true, code: 'ok', text: '' };
const refuse = (code: PlaceCode): PlaceCheck => ({ ok: false, code, text: PLACE_TEXT[code] });

const spanOverlap = (a0: number, a1: number, b0: number, b1: number, by: number): boolean =>
  Math.min(a1, b1) - Math.max(a0, b0) > by;

function insideRoom(world: PlaceWorld, r: Rect, margin: number): boolean {
  return (
    r.minX >= margin - 1e-6 &&
    r.minZ >= margin - 1e-6 &&
    r.maxX <= world.width - margin + 1e-6 &&
    r.maxZ <= world.depth - margin + 1e-6
  );
}

/** A floor piece against the room: inside, off the furniture and desks, off every keep-clear zone */
function floorVsRoom(world: PlaceWorld, rect: Rect): PlaceCheck {
  if (!insideRoom(world, rect, 0.02)) return refuse('outside');
  if (world.blockers.some((o) => overlap(o, rect))) return refuse('furniture');
  // a piece against a wall may stand by a work spot (the reachability check keeps the way to it
  // open)
  const flush = rect.minX < 0.06 || rect.minZ < 0.06;
  const zones = flush ? world.zonesAtWall : world.zones;
  const zone = zones.find((z) => overlap(z, rect));
  if (zone) {
    if (world.doorRects.some((d) => overlap(d, rect))) return refuse('door');
    if (world.deskRects.some((d) => overlap(inflate(d, 0.35), rect))) return refuse('desk');
    return refuse('walkway');
  }
  return OK;
}

function wallVsRoom(world: PlaceWorld, item: OfficeItem, at: FreeAt, shell: readonly (WallBox & { wall: 'z0' | 'x0' })[]): PlaceCheck {
  const wall = at.wall as 'z0' | 'x0';
  const box = wallBoxOf(item, at);
  const length = wall === 'z0' ? world.width : world.depth;
  if (box.from < 0.1 || box.to > length - 0.1) return refuse('outside');
  if (box.y0 < WALL_BAND.bottom - 1e-6) return refuse('too_low');
  if (box.y1 > WALL_BAND.top + 1e-6) return refuse('too_high');
  if (item.role === 'hooks' && (wall !== 'z0' || box.to > HOOKS_UNTIL)) return refuse('wrong_wall');
  for (const b of world.wall[wall]) {
    if (spanOverlap(box.from, box.to, b.from, b.to, 0.03) && spanOverlap(box.y0, box.y1, b.y0, b.y1, 0.03)) {
      if (world.windowBoxes[wall].some((w) => w.from === b.from && w.to === b.to)) return refuse('window');
      return refuse('wall_busy');
    }
  }
  for (const b of shell)
    if (b.wall === wall && spanOverlap(box.from, box.to, b.from, b.to, 0.03) && spanOverlap(box.y0, box.y1, b.y0, b.y1, 0.03))
      return refuse('wall_busy');
  return OK;
}

function topVsRoom(surface: Surface | undefined, item: OfficeItem, at: FreeAt, strict: boolean): PlaceCheck {
  if (!surface) return refuse('no_support');
  if (!surfaceAccepts(surface.kind).includes(item.role) && !(item.role === 'sillware' && surface.kind === 'sill'))
    return refuse('no_surface');
  const r = topRectOf(item, at);
  const inset = strict ? 0.005 : -0.05;
  const inside =
    strict
      ? r.minX >= -surface.hw + inset - 1e-6 && r.maxX <= surface.hw - inset + 1e-6 && r.minZ >= -surface.hd + inset - 1e-6 && r.maxZ <= surface.hd - inset + 1e-6
      : Math.abs(at.x) <= surface.hw + 0.05 && Math.abs(at.z) <= surface.hd + 0.05;
  if (!inside) return refuse('off_top');
  if (strict && surface.props.some((p) => overlap(p, r))) return refuse('piece');
  return OK;
}

export const TOP_CLEARANCE = 1.9;

export const NAV_PAD = 0.03;

// The one flood fill of a room's reachability
function stillReachable(world: PlaceWorld, rects: readonly Rect[]): boolean {
  const ok = reachableSpots(gridFor(world.layout, rects.map((r) => inflate(r, NAV_PAD))), world.layout, world.stops);
  return !ok.some((reached, i) => world.baseline[i] && !reached);
}

export function resolveArrangement(world: PlaceWorld, decor: Readonly<Record<string, PlacedDecor>>, level: number): Resolution {
  const layout = world.layout;
  const arr = emptyArrangement();
  const shown: Resolved[] = [];
  const hidden: Resolution['hidden'] = [];
  const entries = Object.entries(decor);
  const hasLegacy = entries.some(([, d]) => !d.at);
  const spots = hasLegacy ? new Map(decorSpots(layout).map((s) => [s.id, s])) : new Map<string, DecorSpot>();

  const cands: { key: string; d: PlacedDecor; item: OfficeItem; at: FreeAt; legacy: boolean }[] = [];
  for (const [key, d] of entries) {
    const item = itemOf(d.item);
    if (!item) continue;
    if (item.minLevel > level) {
      hidden.push({ key, why: 'level' });
      continue;
    }
    if (d.at) {
      cands.push({ key, d, item, at: d.at, legacy: false });
      continue;
    }
    const info = slotInfo(key);
    if (info && info.minLevel > level) {
      hidden.push({ key, why: 'level' });
      continue;
    }
    const at = legacyAt(world, spots, key, d, item, decor);
    if (!at) {
      hidden.push({ key, why: spots.has(key) ? 'support' : 'nowhere' });
      continue;
    }
    cands.push({ key, d, item, at, legacy: true });
  }
  const order = (k: FreeKind): number => (k === 'top' ? 1 : 0);
  cands.sort((a, b) => order(a.at.k) - order(b.at.k));

  const accepted: Resolved[] = [];
  const surfaceOf = (on: string): Surface | undefined =>
    world.surfaces.find((s) => s.id === on) ?? arr.tops.get(on);
  for (const c of cands) {
    const { key, d, item, at, legacy } = c;
    let rect: Rect | null = null;
    let y = 0;
    let top: number | null = null;
    let surface: Surface | null = null;
    if (at.k === 'floor') {
      rect = floorRectOf(item, at);
      if (!legacy) {
        const check = isRug(item) ? rugVsRoom(world, rect) : floorVsRoom(world, rect);
        if (!check.ok) {
          hidden.push({ key, why: 'blocked' });
          continue;
        }
      }
      top = hasTop(item) ? topOf(item) : null;
    } else if (at.k === 'wall') {
      // (the layout's own reservations keep a piece off
      if (!legacy && !wallVsRoom(world, item, at, []).ok) {
        hidden.push({ key, why: 'blocked' });
        continue;
      }
      y = at.y ?? 1.5;
    } else {
      const found = at.on ? surfaceOf(at.on) : undefined;
      if (!found) {
        hidden.push({ key, why: 'support' });
        continue;
      }
      surface = found;
      if (!legacy) {
        const check = topVsRoom(found, item, at, false);
        if (!check.ok) {
          hidden.push({ key, why: check.code === 'no_support' ? 'support' : 'blocked' });
          continue;
        }
      }
      y = found.y;
    }
    const resolved: Resolved = {
      key,
      d,
      item,
      at,
      legacy,
      spot: poseOf(key, item, at, y, rect, surface),
      rect,
      top,
    };
    accepted.push(resolved);
    addToArrangement(arr, resolved);
  }

  // reachability across the whole room, once
  const blocking = accepted.filter((r) => r.at.k === 'floor' && r.rect && !isRug(r.item));
  if (blocking.length > 0 && !stillReachable(world, blocking.map((r) => r.rect as Rect))) {
    const kept: Rect[] = [];
    const drop = new Set<string>();
    // legacy pieces first (the old layout's own spots keep the guarantee), then free ones in the
    // order of their keys
    const ordered = [...blocking].sort((a, b) => Number(!a.legacy) - Number(!b.legacy) || (a.key < b.key ? -1 : 1));
    for (const r of ordered) {
      if (stillReachable(world, [...kept, r.rect as Rect])) kept.push(r.rect as Rect);
      else drop.add(r.key);
    }
    if (drop.size > 0) {
      for (const key of drop) hidden.push({ key, why: 'blocked' });
      const next = emptyArrangement();
      for (const r of accepted) if (!drop.has(r.key)) addToArrangement(next, r);
      shown.push(...accepted.filter((r) => !drop.has(r.key)));
      return { arrangement: next, shown: dropOrphans(next, shown, hidden), hidden };
    }
  }
  shown.push(...accepted);
  return { arrangement: arr, shown: dropOrphans(arr, shown, hidden), hidden };
}

function dropOrphans(arr: Arrangement, shown: Resolved[], hidden: Resolution['hidden']): Resolved[] {
  let out = shown;
  for (let again = true; again; ) {
    again = false;
    const keys = new Set(out.map((r) => r.key));
    const next = out.filter((r) => {
      if (r.at.k !== 'top' || !r.at.on || /^(desk:|furn:|sill:)/.test(r.at.on)) return true;
      if (keys.has(r.at.on)) return true;
      hidden.push({ key: r.key, why: 'support' });
      arr.pieces.delete(r.key);
      again = true;
      return false;
    });
    out = next;
  }
  return out;
}

function rugVsRoom(world: PlaceWorld, rect: Rect): PlaceCheck {
  if (!insideRoom(world, rect, 0.05)) return refuse('outside');
  if (world.deskRects.some((d) => overlap(inflate(d, 0.1), rect))) return refuse('rug_desk');
  return OK;
}

export interface CheckOptions {
  // The pieces the room's theme hangs on its walls (shellBoxes)
  shell?: readonly (WallBox & { wall: 'z0' | 'x0' })[];
}

const memo = new Map<string, boolean>();
const memoKey = (world: PlaceWorld, arr: Arrangement, rect: Rect): string =>
  `${arr.version}|${world.layout.agentCount}:${world.width}:${world.depth}|${rect.minX.toFixed(3)},${rect.minZ.toFixed(3)},${rect.maxX.toFixed(3)},${rect.maxZ.toFixed(3)}`;

export function checkPlacement(
  world: PlaceWorld,
  arr: Arrangement,
  item: OfficeItem,
  at: FreeAt,
  options: CheckOptions = {},
): PlaceCheck {
  const kind = freeKindOf(item);
  if (kind !== at.k) return refuse(kind === 'wall' ? 'not_wall' : kind === 'top' ? 'no_surface' : 'not_floor');
  if (at.k === 'wall') {
    const room = wallVsRoom(world, item, at, options.shell ?? []);
    if (!room.ok) return room;
    const box = wallBoxOf(item, at);
    const wall = at.wall as 'z0' | 'x0';
    for (const b of arr.walls[wall])
      if (spanOverlap(box.from, box.to, b.from, b.to, 0.02) && spanOverlap(box.y0, box.y1, b.y0, b.y1, 0.02)) return refuse('piece');
    return OK;
  }
  if (at.k === 'top') {
    const surface = at.on ? (world.surfaces.find((s) => s.id === at.on) ?? arr.tops.get(at.on)) : undefined;
    const room = topVsRoom(surface, item, at, true);
    if (!room.ok) return room;
    const r = topRectOf(item, at);
    if ((arr.onTop.get(at.on as string) ?? []).some((o) => overlap(o.rect, r))) return refuse('piece');
    return OK;
  }
  const rect = floorRectOf(item, at);
  if (isRug(item)) {
    const room = rugVsRoom(world, rect);
    if (!room.ok) return room;
    if (arr.rugs.some((o) => overlap(o.rect, rect))) return refuse('piece');
    return OK;
  }
  const room = floorVsRoom(world, rect);
  if (!room.ok) return room;
  if (arr.floor.some((o) => overlap(o.rect, rect))) return refuse('piece');
  // a tall piece against a wall hides what the wall holds there: the window, the board, the clock
  for (const f of flushBoxes(rect, item.height, '')) {
    const hit = world.wall[f.wall].find(
      (b) => b.y0 > 0.05 && item.height > b.y0 + 0.02 && spanOverlap(f.box.from, f.box.to, b.from, b.to, 0.05),
    );
    if (hit) return refuse(world.windowBoxes[f.wall].some((w) => w.from === hit.from) ? 'window' : 'wall_busy');
    // ... and a piece already hung there
    const hung = arr.walls[f.wall].find((b) => b.y0 > 0.05 && spanOverlap(f.box.from, f.box.to, b.from, b.to, 0.03) && item.height > b.y0 + 0.02);
    if (hung) return refuse('piece');
  }
  // last, the flood fill: with this standing, every place a person stands is still reachable from
  // the door
  const key = memoKey(world, arr, rect);
  let reach = memo.get(key);
  if (reach === undefined) {
    reach = stillReachable(world, [...arr.floor.map((f) => f.rect), rect]);
    if (memo.size > 4000) memo.clear();
    memo.set(key, reach);
  }
  return reach ? OK : refuse('blocks_way');
}

export interface Ray3 {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface Aim {
  at: FreeAt;
  natural: number;
}

export function naturalOf(rect: Rect): number {
  const nearX = rect.minX < FLUSH_SNAP;
  const nearZ = rect.minZ < FLUSH_SNAP;
  return nearX && (!nearZ || rect.minX <= rect.minZ) ? 1 : 0;
}

export type AimResult = { aim: Aim } | { none: PlaceCode };

/** How close to a wall a floor piece comes before it is drawn up flush against it */
export const FLUSH_SNAP = 0.3;
const snap = (v: number, step: number): number => Math.round(v / step) * step;

function aimFloor(item: OfficeItem, ray: Ray3, turn: number): AimResult {
  if (ray.dy >= -1e-6) return { none: 'not_floor' };
  const t = -ray.oy / ray.dy;
  const px = ray.ox + ray.dx * t;
  const pz = ray.oz + ray.dz * t;
  const x0 = snap(px, FLOOR_STEP);
  const z0 = snap(pz, FLOOR_STEP);
  if (isRug(item)) return { aim: { at: { k: 'floor', x: clean(x0), z: clean(z0), q: turn % 4 }, natural: 0 } };
  // flush against the nearer wall when the footprint comes within a hand of it
  const size = turnedSize(footprintSize(item), turn);
  let x = x0;
  let z = z0;
  let natural = 0;
  const gapX = x0 - size.w / 2;
  const gapZ = z0 - size.d / 2;
  const nearX = gapX < FLUSH_SNAP;
  const nearZ = gapZ < FLUSH_SNAP;
  if (nearX || nearZ) {
    // the nearer of the two walls wins (a corner piece sits against the one the pointer is closer
    // to)
    if (nearX && (!nearZ || gapX <= gapZ)) {
      natural = 1;
      const s = turnedSize(footprintSize(item), (turn + natural) % 4);
      x = WALL_CLEARANCE + s.w / 2;
    } else {
      natural = 0;
      const s = turnedSize(footprintSize(item), (turn + natural) % 4);
      z = WALL_CLEARANCE + s.d / 2;
    }
  }
  // (a round piece looks the same every way: the place's own facing, with no turn of the user's on
  // top)
  return { aim: { at: { k: 'floor', x: clean(x), z: clean(z), q: item.round === true ? natural : (turn + natural) % 4 }, natural } };
}

/** A wall piece where the ray meets a wall */
function aimWall(world: PlaceWorld, item: OfficeItem, ray: Ray3): AimResult {
  const e = wallExtent(item);
  let best: { wall: 'z0' | 'x0'; along: number; y: number; t: number } | null = null;
  const WALL_H = 2.7;
  // the wall z = 0 (along x) and the wall x = 0 (along z)
  if (Math.abs(ray.dz) > 1e-6) {
    const t = -ray.oz / ray.dz;
    const x = ray.ox + ray.dx * t;
    const y = ray.oy + ray.dy * t;
    if (t > 0 && x >= 0 && x <= world.width && y >= 0 && y <= WALL_H) best = { wall: 'z0', along: x, y, t };
  }
  if (Math.abs(ray.dx) > 1e-6) {
    const t = -ray.ox / ray.dx;
    const z = ray.oz + ray.dz * t;
    const y = ray.oy + ray.dy * t;
    if (t > 0 && z >= 0 && z <= world.depth && y >= 0 && y <= WALL_H && (best === null || t < best.t)) best = { wall: 'x0', along: z, y, t };
  }
  if (!best) return { none: 'no_wall' };
  const length = best.wall === 'z0' ? world.width : world.depth;
  const along = Math.min(length - 0.1 - e.along / 2, Math.max(0.1 + e.along / 2, snap(best.along, WALL_STEP_ALONG)));
  const lo = WALL_BAND.bottom + e.high / 2;
  const hi = WALL_BAND.top - e.high / 2;
  const y = Math.min(hi, Math.max(lo, snap(best.y, WALL_Y_STEP)));
  return { aim: { at: { k: 'wall', wall: best.wall, x: clean(along), z: 0, y: clean(y), q: 0 }, natural: 0 } };
}

function aimTop(world: PlaceWorld, arr: Arrangement, item: OfficeItem, ray: Ray3, turn: number): AimResult {
  let best: { surface: Surface; lx: number; lz: number; dist: number } | null = null;
  const candidates = [...world.surfaces, ...arr.tops.values()];
  for (const s of candidates) {
    if (!surfaceAccepts(s.kind).includes(item.role) && !(item.role === 'sillware' && s.kind === 'sill')) continue;
    if (Math.abs(ray.dy) < 1e-6) continue;
    const t = (s.y - ray.oy) / ray.dy;
    if (t <= 0) continue;
    const local = toLocal(s, ray.ox + ray.dx * t, ray.oz + ray.dz * t);
    const dx = Math.max(Math.abs(local.x) - s.hw, 0);
    const dz = Math.max(Math.abs(local.z) - s.hd, 0);
    const dist = Math.hypot(dx, dz);
    // (a surface the pointer is over beats one it is merely near
    if (best === null || dist < best.dist - 1e-6 || (Math.abs(dist - best.dist) < 1e-6 && s.y > best.surface.y))
      best = { surface: s, lx: local.x, lz: local.z, dist };
  }
  if (!best || best.dist > 0.7) return { none: 'no_surface' };
  const s = best.surface;
  // (a piece on a desk or a sill faces the chair, into the room
  const q = item.round === true ? s.natural : (s.natural + turn) % 4;
  const size = turnedSize(footprintSize(item), q);
  const maxX = Math.max(0, s.hw - size.w / 2 - 0.01);
  const maxZ = Math.max(0, s.hd - size.d / 2 - 0.01);
  const lx = Math.min(maxX, Math.max(-maxX, snap(best.lx, TOP_STEP)));
  const lz = Math.min(maxZ, Math.max(-maxZ, snap(best.lz, TOP_STEP)));
  return { aim: { at: { k: 'top', on: s.id, x: clean(lx), z: clean(lz), q }, natural: s.natural } };
}

export function aimAt(world: PlaceWorld, arr: Arrangement, item: OfficeItem, ray: Ray3, turn: number): AimResult {
  const kind = freeKindOf(item);
  if (kind === 'wall') return aimWall(world, item, ray);
  if (kind === 'top') return aimTop(world, arr, item, ray, turn);
  return aimFloor(item, ray, turn);
}

export function fitNear(
  world: PlaceWorld,
  arr: Arrangement,
  item: OfficeItem,
  at: FreeAt,
  radius = 0.6,
  options: CheckOptions = {},
): FreeAt | null {
  if (at.k !== 'floor') return checkPlacement(world, arr, item, at, options).ok ? at : null;
  const offsets: { dx: number; dz: number; d: number }[] = [];
  const n = Math.round(radius / FLOOR_STEP);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) offsets.push({ dx: i * FLOOR_STEP, dz: j * FLOOR_STEP, d: Math.hypot(i, j) });
  offsets.sort((a, b) => a.d - b.d);
  for (const o of offsets) {
    if (o.d * FLOOR_STEP > radius + 1e-9) break;
    const next: FreeAt = { ...at, x: clean(at.x + o.dx), z: clean(at.z + o.dz) };
    if (checkPlacement(world, arr, item, next, options).ok) return next;
  }
  return null;
}

export const SLIDE_RADIUS = 0.6;
// the flood fill is the dear part of a check
const SLIDE_FLOODS = 10;

export function slideToFit(
  world: PlaceWorld,
  arr: Arrangement,
  item: OfficeItem,
  at: FreeAt,
  options: CheckOptions = {},
): FreeAt | null {
  const step = at.k === 'floor' ? FLOOR_STEP : at.k === 'wall' ? 0.1 : TOP_STEP;
  // (on a top the whole of a desk is within reach: a small piece dropped on the monitor goes to the
  // free corner)
  const radius = at.k === 'top' ? 0.9 : SLIDE_RADIUS;
  let floods = 0;
  for (const o of slideOffsets(step, radius)) {
    const next: FreeAt =
      at.k === 'wall' ? { ...at, x: clean(at.x + o.a), y: clean((at.y ?? 1.5) + o.b) } : { ...at, x: clean(at.x + o.a), z: clean(at.z + o.b) };
    const check = checkPlacement(world, arr, item, next, options);
    if (check.ok) return next;
    if (check.code === 'blocks_way' && ++floods >= SLIDE_FLOODS) return null;
  }
  return null;
}

const offsetCache = new Map<string, { a: number; b: number }[]>();
function slideOffsets(step: number, radius: number): { a: number; b: number }[] {
  const key = `${step}|${radius}`;
  const hit = offsetCache.get(key);
  if (hit) return hit;
  const n = Math.round(radius / step);
  const out: { a: number; b: number; d: number }[] = [];
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const d = Math.hypot(i, j);
      if (d > 0 && d * step <= radius + 1e-9) out.push({ a: i * step, b: j * step, d });
    }
  out.sort((p, q) => p.d - q.d);
  offsetCache.set(key, out);
  return out;
}

/** about how tall the room's own furniture is, for telling what the pointer is on */
const FURNITURE_REACH = 0.95;

export function onRoomFurniture(world: PlaceWorld, ray: Ray3): boolean {
  return world.layout.furniture.some((f) => {
    const r = f.footprint;
    if (!r) return false;
    let from = 0;
    let to = Infinity;
    for (const [o, d, lo, hi] of [
      [ray.ox, ray.dx, r.minX, r.maxX],
      [ray.oy, ray.dy, 0, FURNITURE_REACH],
      [ray.oz, ray.dz, r.minZ, r.maxZ],
    ] as const) {
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) return false;
        continue;
      }
      const a = (lo - o) / d;
      const b = (hi - o) / d;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    return from <= to;
  });
}

export function poseAt(world: PlaceWorld, arr: Arrangement, key: string, item: OfficeItem, at: FreeAt): DecorSpot | null {
  if (at.k === 'floor') return poseOf(key, item, at, 0, floorRectOf(item, at), null);
  if (at.k === 'wall') return poseOf(key, item, at, at.y ?? 1.5, null, null);
  const surface = at.on ? (world.surfaces.find((s) => s.id === at.on) ?? arr.tops.get(at.on)) : undefined;
  return surface ? poseOf(key, item, at, surface.y, null, surface) : null;
}

/** "On the floor", "On the right wall", "On Desk 2", "On the shelf" */
export function placeLabel(world: PlaceWorld, arr: Arrangement, at: FreeAt): string {
  if (at.k === 'wall') return at.wall === 'z0' ? 'On the right wall' : 'On the left wall';
  if (at.k === 'top') {
    const s = at.on ? (world.surfaces.find((x) => x.id === at.on) ?? arr.tops.get(at.on)) : undefined;
    return s ? `On ${s.label}` : 'On a top';
  }
  return 'On the floor';
}

const shellCache = new WeakMap<OfficeLayout, Map<string, (WallBox & { wall: 'z0' | 'x0' })[]>>();

export function shellBoxes(layout: OfficeLayout, theme: RoomTheme): (WallBox & { wall: 'z0' | 'x0' })[] {
  const perLayout = shellCache.get(layout) ?? new Map<string, (WallBox & { wall: 'z0' | 'x0' })[]>();
  shellCache.set(layout, perLayout);
  const hit = perLayout.get(theme.id);
  if (hit) return hit;
  const out: (WallBox & { wall: 'z0' | 'x0' })[] = [];
  const plan = planShell(theme, shellFactsOf(layout));
  for (const t of plan.parts) {
    if (t.zone !== 'hanging' && t.zone !== 'relief') continue;
    const e = extentsOf(t.part);
    if (!e) continue;
    const cx = (e.x0 + e.x1) / 2;
    const cz = (e.z0 + e.z1) / 2;
    const wall: 'z0' | 'x0' = cx < cz ? 'x0' : 'z0';
    const g =
      wall === 'x0'
        ? { a0: e.z0, a1: e.z1, d1: e.x1, y0: e.y0, y1: e.y1 }
        : { a0: e.x0, a1: e.x1, d1: e.z1, y0: e.y0, y1: e.y1 };
    if (g.y0 >= BAND_FROM - 0.05 || g.d1 <= FLAT_MAX + 0.002) continue;
    out.push({ wall, from: g.a0, to: g.a1, y0: g.y0, y1: g.y1 });
  }
  perLayout.set(theme.id, out);
  return out;
}

export function migrateDecor(
  world: PlaceWorld,
  decor: Readonly<Record<string, PlacedDecor>>,
  level: number,
): { decor: Record<string, PlacedDecor>; changed: boolean; left: string[] } {
  const legacy = Object.keys(decor).filter((k) => !decor[k]?.at && !isFreeKey(k));
  if (legacy.length === 0) return { decor: { ...decor }, changed: false, left: [] };
  const spots = new Map(decorSpots(world.layout).map((s) => [s.id, s]));
  const out: Record<string, PlacedDecor> = { ...decor };
  const renamed = new Map<string, string>();
  const left: string[] = [];
  const ats = new Map<string, FreeAt>();
  const sorted = [...legacy].sort();
  for (const key of sorted) {
    const d = decor[key] as PlacedDecor;
    const item = itemOf(d.item);
    const info = slotInfo(key);
    if (!item || !info || info.minLevel > level || item.minLevel > level) {
      left.push(key);
      continue;
    }
    const at = legacyAt(world, spots, key, d, item, decor);
    if (at) ats.set(key, at);
    else left.push(key);
  }
  for (const key of sorted) {
    const at = ats.get(key);
    if (!at) continue;
    const d = decor[key] as PlacedDecor;
    const fresh = nextFreeKey(out);
    renamed.set(key, fresh);
    delete out[key];
    out[fresh] = placed(d.item, d.variant, 0, at);
  }
  // what stood on a piece (a lamp on a table of the old layout) now stands on the piece's new key
  for (const [k, d] of Object.entries(out)) {
    if (d.at?.k === 'top' && d.at.on && renamed.has(d.at.on)) out[k] = placed(d.item, d.variant, 0, { ...d.at, on: renamed.get(d.at.on) as string });
  }
  for (const [k, d] of Object.entries(out)) if (d.at) out[k] = { ...d, at: cleanAt(d.at) };
  return { decor: out, changed: renamed.size > 0, left };
}

export function hasLegacyPieces(decor: Readonly<Record<string, PlacedDecor>>): boolean {
  return Object.entries(decor).some(([k, d]) => !d.at && !isFreeKey(k));
}
