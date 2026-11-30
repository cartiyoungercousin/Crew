// Interior placement rules (Crew House)

import {
  connectorBlockRects,
  doorSpan,
  fixturesAt,
  levelOfOpening,
  type Blueprint,
  type BlueprintRoom,
  type TierId,
  type WindowSpec,
} from './blueprint';
import { WINDOW_MODULES } from '../house/moduleTable';
import { BOARD_MOUNT_Y, boardPlacement, boardWall } from './boardPlacement';
import { seatsOf, type CatalogItem } from './catalog';
import { degToYaw, rectsOverlap, type Rect, type Vec2 } from './geometry';
import { levelOfRoom, type PlacedItem, type PlacementContext } from './layout';
import { boxesOverlap, itemBox, type SolidBox } from './overlap';

export type InteriorProblem =
  | 'overlap'
  | 'rug_overlap'
  | 'wall_overlap'
  | 'wall_hidden'
  | 'off_wall'
  | 'loose_chair'
  | 'crowded_table'
  | 'lone_seat'
  | 'door_blocked'
  | 'stray'
  | 'bare_rug'
  | 'no_front'
  | 'board_hidden'
  | 'window_blocked'
  | 'walkway';

export interface InteriorIssue {
  code: InteriorProblem;
  roomId: string;
  level: number;
  // The pieces involved, the one to move first (the last placed, the less important).
  uids: string[];
  detail: string;
}

export const MIN_WALKWAY: Readonly<Record<TierId, number>> = {
  cabin: 0.7,
  cottage: 0.9,
  house: 0.9,
  villa: 0.8,
  tower: 0.8,
  skyscraper: 0.8,
  estate: 0.9,
  castle: 0.9,
};

const SMALL: ReadonlySet<TierId> = new Set(['cabin', 'cottage', 'house']);

export const DOOR_FREE_DEPTH = 1.0;

const OUTSIDE = new Set(['yard', 'pool', 'terrace', 'garage']);
export function isInterior(room: Pick<BlueprintRoom, 'kind'>): boolean {
  return !OUTSIDE.has(room.kind);
}

export const OWN_RUG = new Set(['gameNook', 'readingNook']);
// Rugs that lie on their own at a door (a mat may lie on a runner's end).
const MATS = new Set(['rugDoormat']);

export const WALL_BACKED = new Set([
  'bookcaseClosedDoors',
  'bookcaseClosedWide',
  'bookcaseOpen',
  'bookcaseOpenLow',
  'libraryWall',
  'cabinetTelevision',
  'cabinetBedDrawer',
  'wardrobe',
  'shoeRack',
  'nightstandLamp',
  'retroFridge',
  'kitchenFridge',
  'kitchenSink',
  'kitchenStove',
  'kitchenCabinet',
  'fireplace',
  'grandfatherClock',
  'aquarium',
  'arcadeCabinet',
  'jukebox',
  'bedDouble',
  'bedSingle',
  'canopyBed',
  'gameNook',
  'readingNook',
  'grandPiano',
  'desk',
  'oakBookcase',
  'oakSideboard',
  'armoire',
  'backBar',
  'dressingTable',
  'weaponRack',
  'slatCabinet',
  'openShelving',
  'platformBed',
]);
const FRONT_TURN: Readonly<Record<string, number>> = { desk: 90 };
const HAS_FRONT = new Set([
  'bookcaseClosedDoors',
  'bookcaseClosedWide',
  'bookcaseOpen',
  'bookcaseOpenLow',
  'libraryWall',
  'wardrobe',
  'shoeRack',
  'retroFridge',
  'kitchenFridge',
  'kitchenSink',
  'kitchenStove',
  'fireplace',
  'arcadeCabinet',
  'clawMachine',
  'jukebox',
  'oakBookcase',
  'oakSideboard',
  'armoire',
  'backBar',
  'slatCabinet',
  'openShelving',
]);
export const FRONT_DEPTH = 0.5;
// ... and before a fire in a small room: the seats look at it, none stands right in front (metres).
const HEARTH_DEPTH = 1.2;
export const BESIDE =
  /^(lampRoundFloor|lampSquareFloor|arcLamp|pottedPlant|fernBig|cactusTall|cactusShort|fiddleFig|monstera|oliveTree|plantStand|trashcan|quiltBasket|bookPile|cardboardBoxClosed|cardboardBoxOpen|coatRackStanding|marbleBust|candelabra|armillary|suitOfArmour|lectern|harp|statusBoard|sideTable|sideTableDrawers|globeBar|holidayTree|catBed|dogBed|radio|loungeSofaOttoman)$/;
const BESIDE_WALL = 0.6;
const BESIDE_PIECE = 0.35;
const AREA_RUGS =
  /^(rugRectangle|rugSquare|rugRound|rugRounded|persianRug|shagRug|grandRug|woolRug|atelierRug)$/;
/** A window's sill (WINDOW_MODULES): nothing taller stands in front of it */
export const SILL = 0.9;
/** How deep the floor in front of a window or a glass door counts as "in front of it" (metres) */
const WINDOW_DEPTH = 0.7;
const COVER_HEIGHT: Readonly<Record<string, number>> = {
  cabinetTelevision: 1.2,
  barCounter: 1.38,
  oakSideboard: 1.32,
  slatCabinet: 1.2,
  dressingTable: 1.48,
  writingDesk: 0.98,
  workbench: 1.13,
  kitchenCounterDressed: 0.9,
};
const TALL_PART: Readonly<Record<string, { x: number; z: number; hx: number; hz: number }>> = {
  readingNook: { x: 0.23, z: -0.97, hx: 0.72, hz: 0.17 },
  gameNook: { x: -0.2, z: -0.98, hx: 0.96, hz: 0.24 },
};

// How far a window's curtain hangs beside its opening (metres).
const CURTAIN = 0.25;

export const WALL_GAP = 0.45;

// Chairs that belong at a table or a desk.
export const CHAIRS = new Set([
  'chair',
  'chairCushion',
  'chairDesk',
  'chairModernCushion',
  'chairRounded',
  'stoolBar',
  'stoolBarSquare',
  'carverChair',
  'oakStool',
  'tavernStool',
  'studioChair',
]);
const ARMCHAIRS = new Set([
  'loungeChair',
  'loungeChairRelax',
  'eggChair',
  'wingChair',
  'shellChair',
]);
const COMPANY = 1.0;
const COMPANY_OPEN = 0.7;
const TABLE_LIKE =
  /^(table|tableCloth|tableCross|tableRound|desk|benchDesk|commandDesk|deskCorner|espressoBar|globeBar|sideTable|sideTableDrawers|grandPiano|poolTable|pingPongTable|kitchenCounterDressed|kitchenCabinet|chessTable|barCounter|oakBarrel)$/;
const CHAIR_REACH = 0.75;

export const WALL_MOUNT = 1.2;

interface Piece {
  item: PlacedItem;
  cat: CatalogItem;
  level: number;
  room: BlueprintRoom;
  box: SolidBox;
  rect: Rect;
}

function rectOf(b: SolidBox): Rect {
  const c = Math.abs(Math.cos(b.yaw));
  const s = Math.abs(Math.sin(b.yaw));
  const hw = c * b.hx + s * b.hz;
  const hd = s * b.hx + c * b.hz;
  return { minX: b.x - hw, maxX: b.x + hw, minZ: b.z - hd, maxZ: b.z + hd };
}

export function interiorPieces(items: readonly PlacedItem[], ctx: PlacementContext): Piece[] {
  const rooms = new Map(ctx.rooms.map((r) => [r.id, r]));
  const out: Piece[] = [];
  for (const item of items) {
    const cat = ctx.catalog(item.itemId);
    const room = rooms.get(item.roomId);
    if (!cat || !room || !isInterior(room) || cat.placeOn === 'none' || cat.placeOn === 'surface')
      continue;
    const y0 = cat.placeOn === 'wall' ? (item.mountY ?? WALL_MOUNT) : 0;
    const box = itemBox(item, cat, y0);
    if (!box) continue;
    out.push({ item, cat, level: levelOfRoom(ctx, item.roomId), room, box, rect: rectOf(box) });
  }
  return out;
}

const shrink = (r: Rect, by: number): Rect => ({
  minX: r.minX + by,
  maxX: r.maxX - by,
  minZ: r.minZ + by,
  maxZ: r.maxZ - by,
});
const flat = (b: SolidBox): SolidBox => ({ ...b, y0: undefined, y1: undefined });
export function weightOf(cat: CatalogItem): number {
  if (cat.workSpot) return 9;
  if (cat.category === 'station' || cat.rest === 'bed') return 8;
  if (cat.category === 'storage' || cat.category === 'table') return 6;
  if (CHAIRS.has(cat.id)) return 5;
  if (cat.category === 'seating') return 6;
  if (cat.category === 'rug') return 1;
  if (cat.placeOn === 'wall') return 2;
  return 3;
}

const pair = (a: Piece, b: Piece): string[] =>
  weightOf(a.cat) < weightOf(b.cat) ? [a.item.uid, b.item.uid] : [b.item.uid, a.item.uid];

export function sillOf(w: WindowSpec, ctx: PlacementContext): number {
  if (!WINDOW_MODULES[w.module].floorToCeiling) return WINDOW_MODULES[w.module].sill;
  const known = sills.get(w);
  if (known !== undefined) return known;
  const door = ctx.blueprint.style !== 'skyscraper' && levelOfOpening(ctx.blueprint, w.id) === 0;
  const sill = door ? 0 : SILL;
  sills.set(w, sill);
  return sill;
}
const sills = new WeakMap<WindowSpec, number>();

// the wall the house board hangs on in this house, with nothing in its way.
function boardOf(bp: Blueprint): { roomId: string; wall: Rect } | null {
  const known = boards.get(bp);
  if (known !== undefined) return known;
  const spot = boardPlacement(bp);
  const at = spot && { roomId: spot.roomId, wall: boardWall(spot) };
  boards.set(bp, at);
  return at;
}
const boards = new WeakMap<Blueprint, { roomId: string; wall: Rect } | null>();

// The floor under the part of a piece that hides what is behind it.
function coverRect(p: Piece): Rect {
  const t = TALL_PART[p.cat.id];
  if (!t) return p.rect;
  const c = Math.cos(degToYaw(p.item.rot));
  const s = Math.sin(degToYaw(p.item.rot));
  return rectOf({
    ...p.box,
    x: p.item.x + t.x * c + t.z * s,
    z: p.item.z - t.x * s + t.z * c,
    hx: t.hx,
    hz: t.hz,
  });
}

/** The edge distance from a point to a rectangle */
export function edgeDistance(p: Vec2, r: Rect): number {
  return Math.hypot(
    Math.max(r.minX - p.x, 0, p.x - r.maxX),
    Math.max(r.minZ - p.z, 0, p.z - r.maxZ),
  );
}

export function rectGap(a: Rect, b: Rect): number {
  return Math.hypot(
    Math.max(a.minX - b.maxX, 0, b.minX - a.maxX),
    Math.max(a.minZ - b.maxZ, 0, b.minZ - a.maxZ),
  );
}

// How far a rectangle stands from the nearest wall of its room.
function wallGap(b: Rect, r: Rect): number {
  return Math.min(b.minX - r.minX, r.maxX - b.maxX, b.minZ - r.minZ, r.maxZ - b.maxZ);
}

function frontStrip(p: Piece, depth: number): Rect | null {
  const rot = ((p.item.rot % 360) + 360) % 360;
  const b = p.rect;
  switch (rot) {
    case 0:
      return { ...b, minZ: b.maxZ, maxZ: b.maxZ + depth };
    case 90:
      return { ...b, minX: b.maxX, maxX: b.maxX + depth };
    case 180:
      return { ...b, minZ: b.minZ - depth, maxZ: b.minZ };
    case 270:
      return { ...b, minX: b.minX - depth, maxX: b.minX };
    default:
      return null;
  }
}

export function backGap(piece: Pick<Piece, 'item' | 'box' | 'room'>): number | null {
  const rot = (((piece.item.rot + (FRONT_TURN[piece.item.itemId] ?? 0)) % 360) + 360) % 360;
  if (rot % 90 !== 0) return null;
  const r = piece.room.rect;
  const b = rectOf(piece.box);
  // local -z is the back: at rot 0 the piece faces +z, so its back is toward minZ
  switch (rot) {
    case 0:
      return b.minZ - r.minZ;
    case 90:
      return b.minX - r.minX;
    case 180:
      return r.maxZ - b.maxZ;
    default:
      return r.maxX - b.maxX;
  }
}

// The room side of a wall, from its line: half its core and the panelling (metres).
const WALL_FACE = 0.1;
const SNUG = WALL_FACE + 0.03;
export function snugShift(
  item: Pick<PlacedItem, 'x' | 'z' | 'rot' | 'itemId'>,
  cat: CatalogItem,
  room: BlueprintRoom,
): Vec2 {
  const none = { x: 0, z: 0 };
  // (a picture's model is drawn centred on its spot, the wall's line
  if (cat.placeOn === 'wall' && (cat.footprint?.dz ?? 0) > 0 && isInterior(room)) {
    const f = frontOf(item);
    const out = WALL_FACE + (cat.footprint?.dz ?? 0);
    return { x: f.x * out, z: f.z * out };
  }
  if (!WALL_BACKED.has(cat.id) || cat.workSpot || cat.activity || cat.rest || !isInterior(room))
    return none;
  const box = itemBox(item, cat);
  if (!box) return none;
  const gap = backGap({ item: item as PlacedItem, box, room });
  if (gap === null || gap > WALL_GAP || gap <= SNUG) return none;
  const f = frontOf(item);
  return { x: -Math.round(f.x) * (gap - SNUG), z: -Math.round(f.z) * (gap - SNUG) };
}

export function pieceIssues(
  pieces: readonly Piece[],
  ctx: PlacementContext,
  // Only the issues of this piece (the movers ask about one piece at a time).
  only: string | null = null,
): InteriorIssue[] {
  const out: InteriorIssue[] = [];
  const add = (code: InteriorProblem, p: Piece, uids: string[], detail: string): void => {
    out.push({ code, roomId: p.room.id, level: p.level, uids, detail });
  };
  const small = SMALL.has(ctx.blueprint.tier);
  const name = (p: Piece): string => `${p.cat.id} (${p.item.x}, ${p.item.z})`;
  // (pairs inside one room: a picture on the other side of a wall is no neighbour)
  const byRoom = new Map<string, Piece[]>();
  for (const p of pieces) byRoom.set(p.room.id, [...(byRoom.get(p.room.id) ?? []), p]);
  for (const mates of byRoom.values())
    for (let i = 0; i < mates.length; i++) {
      const a = mates[i] as Piece;
      for (let k = i + 1; k < mates.length; k++) {
        const b = mates[k] as Piece;
        if (only !== null && a.item.uid !== only && b.item.uid !== only) continue;
        const aRug = a.cat.category === 'rug';
        const bRug = b.cat.category === 'rug';
        const aWall = a.cat.placeOn === 'wall';
        const bWall = b.cat.placeOn === 'wall';
        if (aRug || bRug) {
          const mats = MATS.has(a.cat.id) || MATS.has(b.cat.id);
          const both = aRug && bRug;
          const ownRug = (aRug && OWN_RUG.has(b.cat.id)) || (bRug && OWN_RUG.has(a.cat.id));
          if ((both && !mats) || ownRug)
            if (boxesOverlap(flat(a.box), flat(b.box), 0.05))
              add(
                'rug_overlap',
                a,
                aRug ? [a.item.uid, b.item.uid] : [b.item.uid, a.item.uid],
                `${name(a)} and ${name(b)}`,
              );
          continue;
        }
        if (aWall && bWall) {
          if (boxesOverlap(a.box, b.box, 0.02))
            add('wall_overlap', a, pair(a, b), `${name(a)} and ${name(b)}`);
          continue;
        }
        if (aWall || bWall) {
          const w = aWall ? a : b;
          const f = aWall ? b : a;
          // (the wall piece's box pushed out to the furniture standing in front of it)
          const reach = { ...w.box, hz: w.box.hz + 0.3 };
          const top = f.box.y1 ?? 0;
          if (top > (w.box.y0 ?? 0) + 0.05 && boxesOverlap(flat(reach), flat(f.box), 0.02))
            add('wall_hidden', w, [w.item.uid, f.item.uid], `${name(w)} behind ${name(f)}`);
          continue;
        }
        if (boxesOverlap(a.box, b.box, 0.02))
          add('overlap', a, pair(a, b), `${name(a)} and ${name(b)}`);
        for (const [f, other] of [
          [a, b],
          [b, a],
        ] as const) {
          if (!HAS_FRONT.has(f.cat.id) || other.cat.walkable) continue;
          const strip = frontStrip(
            f,
            small && f.cat.id === 'fireplace' ? HEARTH_DEPTH : FRONT_DEPTH,
          );
          if (strip && rectsOverlap(shrink(strip, 0.05), other.rect))
            add('no_front', f, [other.item.uid, f.item.uid], `${name(other)} before ${name(f)}`);
        }
      }
    }

  for (const p of pieces) {
    if (only !== null && p.item.uid !== only) continue;
    if (p.cat.category === 'rug') {
      // (a gym's mats lie in the open)
      if (!AREA_RUGS.test(p.cat.id) || p.room.kind === 'gym') continue;
      const by = pieces.some(
        (o) =>
          o.room.id === p.room.id &&
          o.cat.placeOn === 'floor' &&
          !o.cat.walkable &&
          !BESIDE.test(o.cat.id) &&
          rectGap(o.rect, p.rect) < 0.3,
      );
      if (!by) add('bare_rug', p, [p.item.uid], name(p));
      continue;
    }
    if (p.cat.placeOn === 'wall') {
      for (const w of ctx.windows) {
        if (w.roomId !== p.room.id) continue;
        const a = w.center - w.width / 2 - CURTAIN;
        const b = w.center + w.width / 2 + CURTAIN;
        const zone: Rect =
          w.axis === 'x'
            ? { minX: w.at - 0.3, maxX: w.at + 0.3, minZ: a, maxZ: b }
            : { minX: a, maxX: b, minZ: w.at - 0.3, maxZ: w.at + 0.3 };
        // (the piece's middle says which wall it hangs on: one round the corner is not at the
        // window)
        const along = w.axis === 'x' ? p.rect.maxX - p.rect.minX : p.rect.maxZ - p.rect.minZ;
        if (along < 0.6 && rectsOverlap(zone, shrink(p.rect, 0.02)))
          add('wall_overlap', p, [p.item.uid], `${name(p)} at the curtain of ${w.id}`);
      }
      continue;
    }
    if (p.cat.placeOn !== 'floor' || p.cat.walkable) continue;
    if (BESIDE.test(p.cat.id) && wallGap(p.rect, p.room.rect) > BESIDE_WALL) {
      const by = pieces.some(
        (o) =>
          o !== p &&
          o.room.id === p.room.id &&
          o.cat.placeOn === 'floor' &&
          !o.cat.walkable &&
          !BESIDE.test(o.cat.id) &&
          !CHAIRS.has(o.cat.id) &&
          // (a plant beside a dining table stands in the way of whoever sits down)
          !(small && p.cat.category === 'plant' && o.cat.workSpot) &&
          rectGap(o.rect, p.rect) <= BESIDE_PIECE,
      );
      if (!by) add('stray', p, [p.item.uid], name(p));
    }
    if (ARMCHAIRS.has(p.cat.id)) {
      const reach = small && wallGap(p.rect, p.room.rect) > BESIDE_WALL ? COMPANY_OPEN : COMPANY;
      const by = pieces.some(
        (o) =>
          o !== p &&
          o.room.id === p.room.id &&
          o.cat.placeOn === 'floor' &&
          (o.cat.category === 'table' ||
            o.cat.category === 'light' ||
            o.cat.id === 'nightstandLamp' ||
            o.cat.rest === 'sofa' ||
            ARMCHAIRS.has(o.cat.id)) &&
          rectGap(o.rect, p.rect) <= reach,
      );
      if (!by) add('lone_seat', p, [p.item.uid], name(p));
    }
    const top = COVER_HEIGHT[p.cat.id] ?? p.box.y1 ?? 0;
    for (const w of ctx.windows) {
      if (w.roomId !== p.room.id || top <= sillOf(w, ctx) + 0.07) continue;
      const a = w.center - w.width / 2 + 0.1;
      const b = w.center + w.width / 2 - 0.1;
      const zone: Rect =
        w.axis === 'x'
          ? { minX: w.at - WINDOW_DEPTH, maxX: w.at + WINDOW_DEPTH, minZ: a, maxZ: b }
          : { minX: a, maxX: b, minZ: w.at - WINDOW_DEPTH, maxZ: w.at + WINDOW_DEPTH };
      if (rectsOverlap(zone, coverRect(p)))
        add('window_blocked', p, [p.item.uid], `${name(p)} at ${w.id}`);
    }
  }

  const board = boardOf(ctx.blueprint);
  for (const p of pieces) {
    if (!board || p.room.id !== board.roomId || (only !== null && p.item.uid !== only)) continue;
    const tall = p.cat.placeOn === 'wall' || (!p.cat.walkable && (p.box.y1 ?? 0) > BOARD_MOUNT_Y);
    if (tall && rectsOverlap(p.rect, board.wall))
      add('board_hidden', p, [p.item.uid], `${name(p)} on the board's wall`);
  }

  const doors = ctx.doors.map((d) => ({ d, level: levelOfOpening(ctx.blueprint, d.id) }));
  const tables = pieces.filter((p) => TABLE_LIKE.test(p.cat.id) || p.cat.workSpot);
  const chairs = new Map<string, string[]>();
  for (const p of pieces) {
    if (p.cat.placeOn !== 'floor' || p.cat.walkable) continue;
    if (only !== null && p.item.uid !== only && !CHAIRS.has(p.cat.id)) continue;
    if (WALL_BACKED.has(p.cat.id)) {
      const gap = backGap(p);
      if (gap === null || gap > WALL_GAP || gap < -0.05)
        add('off_wall', p, [p.item.uid], `${name(p)} rot ${p.item.rot}`);
    }
    for (const { d, level } of doors) {
      if (level !== p.level || !d.rooms.includes(p.room.id)) continue;
      const [a, b] = doorSpan(d);
      const zone: Rect =
        d.axis === 'x'
          ? { minX: d.at - DOOR_FREE_DEPTH, maxX: d.at + DOOR_FREE_DEPTH, minZ: a, maxZ: b }
          : { minX: a, maxX: b, minZ: d.at - DOOR_FREE_DEPTH, maxZ: d.at + DOOR_FREE_DEPTH };
      if (rectsOverlap(zone, p.rect)) add('door_blocked', p, [p.item.uid], `${name(p)} at ${d.id}`);
    }
    if (CHAIRS.has(p.cat.id)) {
      let best: Piece | null = null;
      let bestD = Infinity;
      for (const t of tables) {
        if (t.level !== p.level || t.room.id !== p.room.id) continue;
        const d = edgeDistance({ x: p.box.x, z: p.box.z }, t.rect);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (!best || bestD > CHAIR_REACH) add('loose_chair', p, [p.item.uid], name(p));
      else chairs.set(best.item.uid, [...(chairs.get(best.item.uid) ?? []), p.item.uid]);
    }
  }
  for (const t of tables) {
    const mine = chairs.get(t.item.uid) ?? [];
    const seats = seatsOf(t.cat);
    const cap =
      seats > 0
        ? seats
        : /^(table|tableCloth|tableCross|tableRound)$/.test(t.cat.id)
          ? 6
          : /^(barCounter|oakBarrel)$/.test(t.cat.id)
            ? 4
            : 2;
    if (mine.length > cap)
      add(
        'crowded_table',
        t,
        [...mine.slice(cap), t.item.uid],
        `${name(t)} has ${mine.length} chairs`,
      );
  }
  return out;
}

const CELL = 0.1;
// Slack on a walker's width, so a row of furniture exactly that far from the wall still counts as a
// way through
const SLACK = 0.05;

export class RoomFloor {
  readonly level: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly half: number;
  private readonly base: Uint8Array;
  readonly ways: { id: string; at: Vec2 }[] = [];
  /** Ways the house itself does not connect (a stair in the middle of a hall) */
  private readonly own: ReadonlySet<string>;

  constructor(
    private readonly room: BlueprintRoom,
    ctx: PlacementContext,
    width = MIN_WALKWAY[ctx.blueprint.tier],
  ) {
    const r = room.rect;
    this.level = levelOfRoom(ctx, room.id);
    this.nx = Math.round((r.maxX - r.minX) / CELL);
    this.nz = Math.round((r.maxZ - r.minZ) / CELL);
    this.half = width / 2 - SLACK;
    this.base = new Uint8Array(this.nx * this.nz);
    const edge = 0.075 + this.half;
    for (let ix = 0; ix < this.nx; ix++)
      for (let iz = 0; iz < this.nz; iz++) {
        const x = r.minX + (ix + 0.5) * CELL;
        const z = r.minZ + (iz + 0.5) * CELL;
        if (x > r.minX + edge && x < r.maxX - edge && z > r.minZ + edge && z < r.maxZ - edge)
          this.base[ix * this.nz + iz] = 1;
      }
    for (const c of ctx.connectors)
      if (c.levels.includes(this.level)) this.block(this.base, c.rect);
    for (const f of fixturesAt(ctx.blueprint, this.level)) this.block(this.base, f.rect);
    for (const d of ctx.doors) {
      if (!d.rooms.includes(room.id) || levelOfOpening(ctx.blueprint, d.id) !== this.level)
        continue;
      const inX = Math.abs(d.at - r.minX) < 1e-6 ? 0.55 : -0.55;
      const inZ = Math.abs(d.at - r.minZ) < 1e-6 ? 0.55 : -0.55;
      this.ways.push({
        id: d.id,
        at: d.axis === 'x' ? { x: d.at + inX, z: d.center } : { x: d.center, z: d.at + inZ },
      });
    }
    for (const c of ctx.connectors)
      for (const e of c.entries)
        if (e.level === this.level && e.roomId === room.id) this.ways.push({ id: c.id, at: e.at });
    this.own = new Set(this.cut(this.base));
  }

  private block(mask: Uint8Array, rect: Rect): void {
    const r = this.room.rect;
    const h = this.half;
    const x0 = Math.max(0, Math.floor((rect.minX - h - r.minX) / CELL));
    const x1 = Math.min(this.nx - 1, Math.ceil((rect.maxX + h - r.minX) / CELL));
    const z0 = Math.max(0, Math.floor((rect.minZ - h - r.minZ) / CELL));
    const z1 = Math.min(this.nz - 1, Math.ceil((rect.maxZ + h - r.minZ) / CELL));
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const p = { x: r.minX + (ix + 0.5) * CELL, z: r.minZ + (iz + 0.5) * CELL };
        if (edgeDistance(p, rect) < h) mask[ix * this.nz + iz] = 0;
      }
  }

  private cut(mask: Uint8Array): string[] {
    if (this.ways.length < 2) return [];
    const { nx, nz } = this;
    const comp = new Int32Array(nx * nz).fill(-1);
    const stack: number[] = [];
    let n = 0;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || comp[i] !== -1) continue;
      comp[i] = n;
      stack.push(i);
      while (stack.length > 0) {
        const cur = stack.pop() as number;
        const cz = cur % nz;
        const next = [cur + nz, cur - nz, cz + 1 < nz ? cur + 1 : -1, cz > 0 ? cur - 1 : -1];
        for (const k of next)
          if (k >= 0 && k < mask.length && mask[k] && comp[k] === -1) {
            comp[k] = n;
            stack.push(k);
          }
      }
      n++;
    }
    const r = this.room.rect;
    // a way in stands on the nearest free cell within 0.55 m of it
    const at = this.ways.map((w) => {
      const cx = Math.round((w.at.x - r.minX) / CELL - 0.5);
      const cz = Math.round((w.at.z - r.minZ) / CELL - 0.5);
      const reach = Math.ceil(0.55 / CELL);
      let best = -1;
      let bestD = 0.55;
      for (let ix = Math.max(0, cx - reach); ix <= Math.min(nx - 1, cx + reach); ix++)
        for (let iz = Math.max(0, cz - reach); iz <= Math.min(nz - 1, cz + reach); iz++) {
          if (!mask[ix * nz + iz]) continue;
          const d = Math.hypot(
            r.minX + (ix + 0.5) * CELL - w.at.x,
            r.minZ + (iz + 0.5) * CELL - w.at.z,
          );
          if (d < bestD) {
            bestD = d;
            best = comp[ix * nz + iz] as number;
          }
        }
      return best;
    });
    const main = at.find((c) => c !== -1) ?? -1;
    return this.ways.filter((_w, i) => at[i] !== main || main === -1).map((w) => w.id);
  }

  reach(rects: readonly Rect[], target: Rect): number {
    const mask = Uint8Array.from(this.base);
    for (const rect of rects) this.block(mask, rect);
    const { nx, nz } = this;
    const r = this.room.rect;
    const mid = (i: number): Vec2 => ({
      x: r.minX + (Math.floor(i / nz) + 0.5) * CELL,
      z: r.minZ + ((i % nz) + 0.5) * CELL,
    });
    const seen = new Uint8Array(mask.length);
    const stack: number[] = [];
    for (let i = 0; i < mask.length; i++) {
      const p = mid(i);
      if (mask[i] && this.ways.some((w) => Math.hypot(w.at.x - p.x, w.at.z - p.z) < 0.3)) {
        seen[i] = 1;
        stack.push(i);
      }
    }
    let best = Infinity;
    while (stack.length > 0) {
      const cur = stack.pop() as number;
      best = Math.min(best, edgeDistance(mid(cur), target) - this.half);
      const cz = cur % nz;
      for (const k of [cur + nz, cur - nz, cz + 1 < nz ? cur + 1 : -1, cz > 0 ? cur - 1 : -1])
        if (k >= 0 && k < nx * nz && mask[k] && !seen[k]) {
          seen[k] = 1;
          stack.push(k);
        }
    }
    return best;
  }

  missing(rects: readonly Rect[]): { id: string; at: Vec2 }[] {
    if (this.ways.length < 2) return [];
    const mask = Uint8Array.from(this.base);
    for (const rect of rects) this.block(mask, rect);
    const cut = new Set(this.cut(mask));
    return this.ways.filter((w) => cut.has(w.id) && !this.own.has(w.id));
  }
}

function takesFloor(p: Piece): boolean {
  return p.cat.placeOn === 'floor' && !p.cat.walkable && !CHAIRS.has(p.cat.id);
}

export function walkwayIssues(
  pieces: readonly Piece[],
  ctx: PlacementContext,
  // Only this room (default: every indoor room).
  roomId: string | null = null,
): InteriorIssue[] {
  const out: InteriorIssue[] = [];
  for (const room of ctx.rooms) {
    if (!isInterior(room) || (roomId !== null && room.id !== roomId)) continue;
    const mine = pieces.filter((p) => p.room.id === room.id && takesFloor(p));
    if (mine.length === 0) continue;
    const floor = new RoomFloor(room, ctx);
    for (const w of floor.missing(mine.map((p) => p.rect)))
      out.push({
        code: 'walkway',
        roomId: room.id,
        level: floor.level,
        uids: [...mine]
          .sort((a, b) => edgeDistance(w.at, a.rect) - edgeDistance(w.at, b.rect))
          .slice(0, 4)
          .map((p) => p.item.uid),
        detail: `no ${MIN_WALKWAY[ctx.blueprint.tier]} m wide way to ${w.id}`,
      });
  }
  return out;
}

export function interiorIssues(
  items: readonly PlacedItem[],
  ctx: PlacementContext,
  roomId: string | null = null,
): InteriorIssue[] {
  const pieces = interiorPieces(items, ctx);
  return [...pieceIssues(pieces, ctx), ...walkwayIssues(pieces, ctx, roomId)];
}

export function roomFitter(
  item: Pick<PlacedItem, 'uid' | 'roomId'>,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
  company = false,
): (candidate: PlacedItem) => boolean {
  const mates = interiorPieces(
    others.filter((o) => o.roomId === item.roomId && o.uid !== item.uid),
    ctx,
  );
  const room = ctx.rooms.find((r) => r.id === item.roomId);
  if (!room || !isInterior(room)) return () => true;
  const taken = mates.filter(takesFloor).map((p) => p.rect);
  let floor: RoomFloor | null = null;
  let before = 0;
  return (candidate) => {
    const me = interiorPieces([candidate], ctx)[0];
    if (!me) return true;
    if (
      pieceIssues([...mates, me], ctx, candidate.uid).some(
        (i) => i.uids.includes(candidate.uid) && (company || i.code !== 'lone_seat'),
      )
    )
      return false;
    if (!takesFloor(me)) return true;
    if (!floor) {
      floor = new RoomFloor(room, ctx);
      before = floor.missing(taken).length;
    }
    return floor.missing([...taken, me.rect]).length <= before;
  };
}

export function frontOf(item: Pick<PlacedItem, 'rot'>): Vec2 {
  const y = degToYaw(item.rot);
  return { x: Math.sin(y), z: Math.cos(y) };
}

export function connectorFloor(ctx: PlacementContext, level: number): Rect[] {
  return ctx.connectors.flatMap((c) => connectorBlockRects(c, level));
}
