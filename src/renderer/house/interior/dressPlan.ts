import type { RoomKind } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { OPENABLES, openReach, type OpenSpec } from './openables';

export type PieceKind =
  | 'art'
  | 'clock'
  | 'shelf'
  | 'mirror'
  | 'sconce'
  | 'floorLamp'
  | 'plantPot'
  | 'basket'
  | 'guitar'
  | 'runner'
  | 'areaRug'
  | 'deskLamp'
  | 'mug'
  | 'books'
  | 'notes'
  | 'penCup'
  | 'papers'
  | 'succulent'
  | 'kettle'
  | 'fruit'
  | 'jars'
  | 'utensils'
  | 'cuttingBoard'
  | 'toaster'
  | 'soap'
  | 'pot'
  | 'magnets'
  | 'vase'
  | 'saltPepper'
  | 'record'
  | 'tv'
  | 'console'
  | 'remote'
  | 'album'
  | 'cushion'
  | 'throw'
  | 'blanket'
  | 'alarm'
  | 'waterGlass'
  | 'photoFrame'
  | 'candle'
  | 'toilet'
  | 'basin'
  | 'bath'
  | 'towelRail'
  | 'bathMat'
  | 'dumbbells'
  | 'yogaMat'
  | 'exerciseBall'
  | 'chandelier'
  | 'consoleTable'
  | 'grandClock'
  | 'urn'
  | 'piano'
  | 'wineRack'
  | 'telescope'
  | 'barShelf'
  | 'citrusTree'
  | 'woodStove'
  | 'toolboard'
  | 'tap'
  | 'opening';

export interface DressRoom {
  id: string;
  name: string;
  kind: RoomKind;
  level: number;
  rect: Rect;
  seed?: string;
}

export interface DressItem {
  uid: string;
  itemId: string;
  category: string;
  roomId: string;
  level: number;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  dx: number;
  dz: number;
  height: number;
  placeOn: 'floor' | 'wall' | 'surface' | 'none';
  work: boolean;
}

export interface DressOpening {
  level: number;
  axis: 'x' | 'z';
  at: number;
  center: number;
  width: number;
  kind: 'door' | 'window';
}

export interface DressBlock {
  level: number;
  rect: Rect;
}

export interface DressPiece {
  id: string;
  kind: PieceKind;
  roomId: string;
  level: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Which look (picture, colour) of its kind */
  variant: number;
  host?: string;
  width?: number;
  length?: number;
  fine?: boolean;
  // An opening: the catalog id of its furniture (OPENABLES key).
  item?: string;
}

const LIVED_IN: readonly RoomKind[] = [
  'living',
  'lounge',
  'office',
  'work',
  'bedroom',
  'kitchen',
  'nook',
  'game',
  'meeting',
  'basement',
  'gym',
];
const HALLS: readonly RoomKind[] = ['hall', 'lobby'];
const SITTING: readonly RoomKind[] = [
  'living',
  'lounge',
  'office',
  'work',
  'bedroom',
  'nook',
  'basement',
];
const SHELF_ROOMS: readonly RoomKind[] = ['office', 'work', 'lounge', 'bedroom', 'nook'];
const CLOCK_ROOMS: readonly RoomKind[] = ['kitchen', 'living', 'meeting'];
const RECORD_ROOMS: readonly RoomKind[] = ['living', 'lounge', 'basement', 'game'];
const MIRROR_ROOMS: readonly RoomKind[] = ['hall', 'lobby', 'bedroom', 'bathroom', 'gym'];
export const CASTLE_PAINTINGS: readonly number[] = [0, 2, 3, 7, 9];
const SCONCE_ROOMS: readonly RoomKind[] = ['living', 'lounge', 'hall', 'lobby', 'bedroom'];
const GUITAR_ROOMS: readonly RoomKind[] = ['lounge', 'bedroom', 'nook', 'basement'];
const LOW_SURFACES =
  /^(bookcaseOpenLow|sideTable|sideTableDrawers|cabinetBedDrawer|nightstandLamp)$/;
const COFFEE = /^(tableCoffee|tableCoffeeGlass)$/;
// The room side of a wall is half the 0.15 core plus the panelling off the room's edge line.
export const WALL_FACE = 0.1;

interface SeatShape {
  seat: number;
  back: number;
  arm: number;
  armTop: number;
  edge: number;
  chair?: boolean;
  corner?: boolean;
}
export const SEAT_SHAPES: Readonly<Record<string, SeatShape>> = {
  loungeSofa: { seat: 0.37, back: -0.14, arm: 0.64, armTop: 0.6, edge: 0.8 },
  loungeDesignSofa: { seat: 0.39, back: -0.14, arm: 0.76, armTop: 0.56, edge: 0.95 },
  loungeSofaLong: { seat: 0.45, back: -0.47, arm: 0.76, armTop: 0.72, edge: 0.95 },
  loungeDesignSofaCorner: {
    seat: 0.39,
    back: -0.92,
    arm: 0.92,
    armTop: 0.68,
    edge: 1.15,
    corner: true,
  },
  loungeChair: { seat: 0.45, back: -0.16, arm: 0.28, armTop: 0.72, edge: 0.47, chair: true },
  loungeChairRelax: {
    seat: 0.42,
    back: -0.37,
    arm: 0.36,
    armTop: 0.68,
    edge: 0.45,
    chair: true,
  },
};
// Which local axis a desk's front (its chairs' side) is on, from its seat anchors (the rest: the
// short axis)
export const DESK_FRONT: Readonly<Record<string, 'x' | 'z'>> = {
  desk: 'x',
  benchDesk: 'z',
  deskCorner: 'z',
};
export const BED_SHAPES: Readonly<Record<string, { top: number; half: number; foot: number }>> = {
  bedDouble: { top: 0.48, half: 0.86, foot: 0.72 },
  bedSingle: { top: 0.45, half: 0.49, foot: 0.68 },
};
export const SINK_TAP = { x: 0.006, y: 0.845, z: -0.219, basin: 0.6 };

// A small stable hash of a string: picks the look of a piece so the same house looks the same every
// time.
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface Wall {
  // 'x' = the wall line x = at (it runs along z); 'z' = the line z = at (runs along x).
  axis: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  yaw: number;
  inward: 1 | -1;
}

function wallsOf(r: Rect): Wall[] {
  return [
    { axis: 'z', at: r.minZ, from: r.minX, to: r.maxX, yaw: 0, inward: 1 },
    { axis: 'z', at: r.maxZ, from: r.minX, to: r.maxX, yaw: Math.PI, inward: -1 },
    { axis: 'x', at: r.minX, from: r.minZ, to: r.maxZ, yaw: Math.PI / 2, inward: 1 },
    { axis: 'x', at: r.maxX, from: r.minZ, to: r.maxZ, yaw: -Math.PI / 2, inward: -1 },
  ];
}

export function itemBox(it: DressItem, pad = 0): Rect {
  const c = Math.cos(it.yaw);
  const s = Math.sin(it.yaw);
  // three.js rotation.y: local (x, z) -> (x c + z s, -x s + z c)
  const ox = it.dx * c + it.dz * s;
  const oz = -it.dx * s + it.dz * c;
  const hw = (Math.abs(c) * it.w + Math.abs(s) * it.d) / 2 + pad;
  const hd = (Math.abs(s) * it.w + Math.abs(c) * it.d) / 2 + pad;
  return {
    minX: it.x + ox - hw,
    maxX: it.x + ox + hw,
    minZ: it.z + oz - hd,
    maxZ: it.z + oz + hd,
  };
}

function inRect(r: Rect, x: number, z: number): boolean {
  return x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export function freeSpans(
  wall: Wall,
  openings: readonly DressOpening[],
  items: readonly DressItem[],
  blocks: readonly Rect[] = [],
): [number, number][] {
  const blocked: [number, number][] = [];
  for (const o of openings) {
    if (o.axis !== wall.axis || Math.abs(o.at - wall.at) > 0.05) continue;
    blocked.push([o.center - o.width / 2 - 0.3, o.center + o.width / 2 + 0.3]);
  }
  const near = (b: Rect): boolean =>
    wall.axis === 'z'
      ? Math.min(Math.abs(b.minZ - wall.at), Math.abs(b.maxZ - wall.at)) < 0.7 ||
        (b.minZ < wall.at && b.maxZ > wall.at)
      : Math.min(Math.abs(b.minX - wall.at), Math.abs(b.maxX - wall.at)) < 0.7 ||
        (b.minX < wall.at && b.maxX > wall.at);
  const push = (b: Rect): void => {
    if (wall.axis === 'z') blocked.push([b.minX - 0.15, b.maxX + 0.15]);
    else blocked.push([b.minZ - 0.15, b.maxZ + 0.15]);
  };
  for (const it of items) {
    const b = itemBox(it);
    const tall = it.placeOn === 'wall' || it.height > 1.15;
    if (near(b) && tall) push(b);
  }
  // a stair or a lift against the wall hides it
  for (const b of blocks) if (near(b)) push(b);
  blocked.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cur = wall.from + 0.3;
  for (const [a, b] of blocked) {
    if (a > cur) out.push([cur, Math.min(a, wall.to - 0.3)]);
    cur = Math.max(cur, b);
  }
  if (cur < wall.to - 0.3) out.push([cur, wall.to - 0.3]);
  return out.filter(([a, b]) => b - a >= 0.6);
}

/** The floor in front of every door kept clear (a metre deep on both sides) */
export function doorClear(openings: readonly DressOpening[], level: number): Rect[] {
  return openings
    .filter((o) => o.kind === 'door' && o.level === level)
    .map((o) =>
      o.axis === 'x'
        ? {
            minX: o.at - 1.1,
            maxX: o.at + 1.1,
            minZ: o.center - o.width / 2 - 0.2,
            maxZ: o.center + o.width / 2 + 0.2,
          }
        : {
            minX: o.center - o.width / 2 - 0.2,
            maxX: o.center + o.width / 2 + 0.2,
            minZ: o.at - 1.1,
            maxZ: o.at + 1.1,
          },
    );
}

export function onTop(it: DressItem, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(it.yaw);
  const s = Math.sin(it.yaw);
  const x = lx + it.dx;
  const z = lz + it.dz;
  return { x: it.x + x * c + z * s, z: it.z - x * s + z * c };
}

// A box in an item's own frame (x0..x1 across, z0..z1 front-back) as a world-aligned box (lot
// metres).
export function localBox(it: DressItem, x0: number, x1: number, z0: number, z1: number): Rect {
  const pts = [onTop(it, x0, z0), onTop(it, x1, z0), onTop(it, x0, z1), onTop(it, x1, z1)];
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minZ: Math.min(...pts.map((p) => p.z)),
    maxZ: Math.max(...pts.map((p) => p.z)),
  };
}

export function openClearance(it: DressItem, spec: OpenSpec): Rect {
  const reach = openReach(spec);
  return localBox(it, spec.x0 + 0.02, spec.x1 - 0.02, spec.face + 0.01, spec.face + reach);
}

const RUGGED: readonly RoomKind[] = [
  'living',
  'lounge',
  'office',
  'work',
  'bedroom',
  'nook',
  'game',
  'meeting',
];

export function areaRug(
  r: Rect,
  floorItems: readonly DressItem[],
  blocks: readonly Rect[],
): Rect | null {
  const rw = r.maxX - r.minX;
  const rd = r.maxZ - r.minZ;
  const wide = rw >= rd;
  let w = Math.min(rw - 1.1, wide ? 3.2 : 2.4);
  let d = Math.min(rd - 1.1, wide ? 2.4 : 3.2);
  const focusOn = floorItems.filter((it) => ['seating', 'table', 'bed'].includes(it.category));
  let cx = (r.minX + r.maxX) / 2;
  let cz = (r.minZ + r.maxZ) / 2;
  if (focusOn.length) {
    const boxes = focusOn.map((it) => itemBox(it));
    cx = (Math.min(...boxes.map((b) => b.minX)) + Math.max(...boxes.map((b) => b.maxX))) / 2;
    cz = (Math.min(...boxes.map((b) => b.minZ)) + Math.max(...boxes.map((b) => b.maxZ))) / 2;
  }
  for (let k = 0; k < 6; k++) {
    if (w < 1.3 || d < 1.0) return null;
    const x = Math.min(r.maxX - 0.55 - w / 2, Math.max(r.minX + 0.55 + w / 2, cx));
    const z = Math.min(r.maxZ - 0.55 - d / 2, Math.max(r.minZ + 0.55 + d / 2, cz));
    const box = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
    if (!blocks.some((b) => overlaps(b, box))) return box;
    w -= 0.3;
    d -= 0.2;
  }
  return null;
}

export function floorBox(p: DressPiece): Rect | null {
  const half = (w: number, d: number): Rect => {
    const c = Math.abs(Math.cos(p.yaw));
    const s = Math.abs(Math.sin(p.yaw));
    const hw = (c * w + s * d) / 2;
    const hd = (s * w + c * d) / 2;
    return { minX: p.x - hw, maxX: p.x + hw, minZ: p.z - hd, maxZ: p.z + hd };
  };
  // round pieces (a lamp's base, a pot, a basket) take the same square whichever way they face
  const round = (r: number): Rect => ({
    minX: p.x - r,
    maxX: p.x + r,
    minZ: p.z - r,
    maxZ: p.z + r,
  });
  switch (p.kind) {
    case 'floorLamp':
      return round(0.18);
    case 'plantPot':
    case 'basket':
      return round(0.21);
    case 'guitar':
      return half(0.42, 0.3);
    case 'toilet':
      return half(0.42, 0.68);
    case 'basin':
      return half(0.56, 0.46);
    case 'bath':
      return half(p.width ?? 0.78, p.length ?? 1.6);
    case 'dumbbells':
      return half(1.0, 0.34);
    case 'exerciseBall':
      return round(0.31);
    case 'consoleTable':
      return half(1.2, 0.42);
    case 'grandClock':
      return half(0.52, 0.34);
    case 'urn':
      return round(0.2);
    case 'piano':
      return half(1.5, 0.62);
    case 'wineRack':
      return half(1.0, 0.42);
    case 'telescope':
      return round(0.36);
    case 'citrusTree':
      return round(0.26);
    case 'woodStove':
      return half(0.72, 0.62);
    default:
      return null;
  }
}

export function isLamp(kind: PieceKind): boolean {
  return kind === 'floorLamp' || kind === 'deskLamp';
}

export function dressRooms(
  rooms: readonly DressRoom[],
  items: readonly DressItem[],
  openings: readonly DressOpening[],
  blocksIn: readonly DressBlock[] = [],
): DressPiece[] {
  const out: DressPiece[] = [];
  let record = false;
  let album = false;
  let guitars = 0;
  const ordered = [...rooms].sort((a, b) => a.level - b.level || a.id.localeCompare(b.id));
  const albumRoom =
    ordered.find(
      (r) =>
        r.kind === 'living' &&
        items.some((it) => it.roomId === r.id && it.level === r.level && COFFEE.test(it.itemId)),
    ) ??
    ordered.find((r) =>
      items.some((it) => it.roomId === r.id && it.level === r.level && COFFEE.test(it.itemId)),
    );
  for (const room of ordered) {
    const hall = HALLS.includes(room.kind);
    const bath = room.kind === 'bathroom';
    if (!LIVED_IN.includes(room.kind) && !hall && !bath) continue;
    const r = room.rect;
    const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
    const mine = items.filter((it) => it.roomId === room.id && it.level === room.level);
    const floorItems = mine.filter((it) => it.placeOn === 'floor');
    const myOpenings = openings.filter((o) => o.level === room.level);
    const blocks = blocksIn.filter((b) => b.level === room.level).map((b) => b.rect);
    const h = hash(room.seed ?? room.id);
    const add = (p: Omit<DressPiece, 'roomId' | 'level'>): void => {
      out.push({ ...p, roomId: room.id, level: room.level });
    };
    const clear = doorClear(myOpenings, room.level);
    const itemBlocks = floorItems.map((it) => itemBox(it, 0.12));
    const taken: Rect[] = [];
    const freeFloor = (box: Rect): boolean =>
      box.minX > r.minX + 0.08 &&
      box.maxX < r.maxX - 0.08 &&
      box.minZ > r.minZ + 0.08 &&
      box.maxZ < r.maxZ - 0.08 &&
      !itemBlocks.some((b) => overlaps(b, box)) &&
      !clear.some((d) => overlaps(d, box)) &&
      !blocks.some((b) => overlaps(b, box)) &&
      !taken.some((b) => overlaps(b, box));

    const spans: { wall: Wall; a: number; b: number }[] = [];
    for (const wall of wallsOf(r))
      for (const [a, b] of freeSpans(wall, myOpenings, mine, blocks)) spans.push({ wall, a, b });
    spans.sort((p, q) => q.b - q.a - (p.b - p.a) || p.a - q.a);
    const wallAt = (
      s: { wall: Wall; a: number; b: number },
      along: number,
      y: number,
      inset: number,
    ) => {
      const w = s.wall;
      return w.axis === 'z'
        ? { x: along, y, z: w.at + w.inward * inset, yaw: w.yaw }
        : { x: w.at + w.inward * inset, y, z: along, yaw: w.yaw };
    };
    const used = new Set<number>();
    // the clock, the shelf and the mirror take the SMALLEST stretch that fits them
    const nextSpan = (min: number): number => {
      for (let i = spans.length - 1; i >= 0; i--) {
        const sp = spans[i] as (typeof spans)[number];
        if (!used.has(i) && sp.b - sp.a >= min) return i;
      }
      return -1;
    };
    if (CLOCK_ROOMS.includes(room.kind)) {
      const i = nextSpan(0.6);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:clock`,
          kind: 'clock',
          ...wallAt(s, (s.a + s.b) / 2, 2.15, WALL_FACE),
          variant: h % 3,
        });
        used.add(i);
      }
    }
    if (SHELF_ROOMS.includes(room.kind)) {
      const i = nextSpan(1.1);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:shelf`,
          kind: 'shelf',
          ...wallAt(s, (s.a + s.b) / 2, 1.72, WALL_FACE + 0.11),
          variant: h % 5,
        });
        used.add(i);
      }
    }
    if (MIRROR_ROOMS.includes(room.kind)) {
      const i = nextSpan(0.8);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:mirror`,
          kind: 'mirror',
          ...wallAt(s, (s.a + s.b) / 2, bath ? 1.55 : 1.45, WALL_FACE),
          variant: (h >>> 2) % 3,
          width: bath ? 0.6 : 0.52,
        });
        used.add(i);
      }
    }

    const artCount = hall
      ? Math.min(4, 1 + Math.floor(area / 16))
      : bath
        ? 1
        : Math.min(3, 1 + Math.floor(area / 14));
    let art = 0;
    let sconced = false;
    for (let i = 0; i < spans.length && art < artCount; i++) {
      if (used.has(i)) continue;
      const s = spans[i] as (typeof spans)[number];
      const len = s.b - s.a;
      if (len < 0.65) continue;
      const wide = len >= 2.0;
      const width = wide ? Math.min(1.3, len - 0.4) : len >= 1 ? 0.62 : 0.44;
      const mid = (s.a + s.b) / 2;
      const p = wallAt(s, mid, wide ? 1.6 : 1.55, WALL_FACE);
      add({
        id: `${room.id}:art${art}`,
        kind: 'art',
        ...p,
        variant: (room.seed ?? '').startsWith('castle:')
          ? (CASTLE_PAINTINGS[(h + art * 7) % CASTLE_PAINTINGS.length] as number)
          : (h + art * 7) % 997,
        width,
      });
      // a pair of sconces beside the room's biggest picture, when the wall has room for them
      if (!sconced && SCONCE_ROOMS.includes(room.kind) && wide && len >= width + 1.1) {
        sconced = true;
        for (const side of [-1, 1] as const)
          add({
            id: `${room.id}:sconce${side < 0 ? 'L' : 'R'}`,
            kind: 'sconce',
            ...wallAt(s, mid + side * (width / 2 + 0.33), 1.78, WALL_FACE),
            variant: (h >>> 4) % 3,
          });
      }
      used.add(i);
      art++;
    }

    const wallFloorSpot = (
      w: number,
      d: number,
      from: 'small' | 'big' = 'small',
    ): { x: number; z: number; yaw: number } | null => {
      const order = from === 'small' ? [...spans].reverse() : spans;
      for (const s of order) {
        if (s.b - s.a < w + 0.1) continue;
        for (const t of [0.5, 0.2, 0.8]) {
          const along = s.a + w / 2 + 0.05 + (s.b - s.a - w - 0.1) * t;
          const p = wallAt(s, along, 0, WALL_FACE + d / 2 + 0.02);
          const ww = s.wall.axis === 'z' ? w : d;
          const dd = s.wall.axis === 'z' ? d : w;
          const box = {
            minX: p.x - ww / 2,
            maxX: p.x + ww / 2,
            minZ: p.z - dd / 2,
            maxZ: p.z + dd / 2,
          };
          if (!freeFloor(box)) continue;
          taken.push(box);
          return { x: p.x, z: p.z, yaw: p.yaw };
        }
      }
      return null;
    };
    if (bath) {
      const tub = wallFloorSpot(1.62, 0.8, 'big');
      if (tub)
        add({
          id: `${room.id}:bath`,
          kind: 'bath',
          ...tub,
          // the tub runs along its wall: its long side is local x
          y: 0,
          variant: h % 3,
          width: 1.6,
          length: 0.78,
        });
      const basin = wallFloorSpot(0.56, 0.46);
      if (basin) add({ id: `${room.id}:basin`, kind: 'basin', ...basin, y: 0, variant: h % 3 });
      const loo = wallFloorSpot(0.44, 0.7);
      if (loo) add({ id: `${room.id}:toilet`, kind: 'toilet', ...loo, y: 0, variant: 0 });
      const rail = nextSpan(0.7);
      const rs = spans[rail];
      if (rs) {
        add({
          id: `${room.id}:towels`,
          kind: 'towelRail',
          ...wallAt(rs, (rs.a + rs.b) / 2, 1.05, WALL_FACE),
          variant: (h >>> 3) % 3,
        });
        used.add(rail);
      }
      const mat = { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
      add({
        id: `${room.id}:mat`,
        kind: 'bathMat',
        ...mat,
        y: 0,
        yaw: r.maxX - r.minX > r.maxZ - r.minZ ? 0 : Math.PI / 2,
        variant: h % 3,
      });
    }

    const corners = [
      { x: r.minX + 0.38, z: r.minZ + 0.38 },
      { x: r.maxX - 0.38, z: r.minZ + 0.38 },
      { x: r.minX + 0.38, z: r.maxZ - 0.38 },
      { x: r.maxX - 0.38, z: r.maxZ - 0.38 },
    ];
    const free = corners.filter((c) =>
      freeFloor({ minX: c.x - 0.25, maxX: c.x + 0.25, minZ: c.z - 0.25, maxZ: c.z + 0.25 }),
    );
    const claim = (c: { x: number; z: number }): void => {
      taken.push({ minX: c.x - 0.25, maxX: c.x + 0.25, minZ: c.z - 0.25, maxZ: c.z + 0.25 });
    };
    // the lamp goes to the free corner nearest a seat (sofa, armchair, bed, desk), the plant to the
    // farthest from it
    const seats = mine.filter((it) => it.category === 'seating' || it.work);
    const nearSeat = (c: { x: number; z: number }): number =>
      seats.length === 0 ? 0 : Math.min(...seats.map((s) => Math.hypot(s.x - c.x, s.z - c.z)));
    free.sort((a, b) => nearSeat(a) - nearSeat(b) || a.x - b.x || a.z - b.z);
    const faceIn = (c: { x: number; z: number }): number =>
      Math.atan2((r.minX + r.maxX) / 2 - c.x, (r.minZ + r.maxZ) / 2 - c.z);
    if (SITTING.includes(room.kind) && free[0]) {
      const c = free[0];
      add({
        id: `${room.id}:floorLamp`,
        kind: 'floorLamp',
        x: c.x,
        y: 0,
        z: c.z,
        yaw: faceIn(c),
        variant: h % 3,
      });
      claim(c);
      free.shift();
    }
    const hasPlant = mine.some((it) => it.category === 'plant');
    const plantCorner = free[free.length - 1];
    if (plantCorner && (!hasPlant || area > 20) && room.kind !== 'game' && !bath) {
      add({
        id: `${room.id}:plant`,
        kind: 'plantPot',
        x: plantCorner.x,
        y: 0,
        z: plantCorner.z,
        yaw: faceIn(plantCorner),
        variant: (h >>> 3) % 5,
      });
      claim(plantCorner);
      free.pop();
    }
    // a basket with a folded throw in a corner still free of a room people sit in
    const basketCorner = free[0];
    if (basketCorner && SITTING.includes(room.kind) && room.kind !== 'office') {
      add({
        id: `${room.id}:basket`,
        kind: 'basket',
        x: basketCorner.x,
        y: 0,
        z: basketCorner.z,
        yaw: faceIn(basketCorner),
        variant: (h >>> 5) % 3,
      });
      claim(basketCorner);
    }
    // a guitar leaning on a wall of a den or a bedroom (two in a house at most)
    if (GUITAR_ROOMS.includes(room.kind) && guitars < 2 && (h >>> 7) % 3 !== 0) {
      const g = wallFloorSpot(0.42, 0.3);
      if (g) {
        guitars++;
        add({ id: `${room.id}:guitar`, kind: 'guitar', ...g, y: 0, variant: (h >>> 9) % 3 });
      }
    }

    const tag = `${room.id} ${room.name}`.toLowerCase();
    const centreX = (r.minX + r.maxX) / 2;
    const centreZ = (r.minZ + r.maxZ) / 2;
    const clearOverhead = (x: number, z: number): boolean =>
      !blocks.some(
        (b) => x > b.minX - 0.6 && x < b.maxX + 0.6 && z > b.minZ - 0.6 && z < b.maxZ + 0.6,
      );
    if (hall && area >= 120) {
      const longX = r.maxX - r.minX >= r.maxZ - r.minZ;
      const q = (longX ? r.maxX - r.minX : r.maxZ - r.minZ) / 4;
      [-1, 1].forEach((s, i) => {
        const x = longX ? centreX + s * q : centreX;
        const z = longX ? centreZ : centreZ + s * q;
        if (clearOverhead(x, z))
          add({
            id: `${room.id}:chandelier${i}`,
            kind: 'chandelier',
            x,
            y: 3,
            z,
            yaw: 0,
            variant: h % 3,
          });
      });
    }
    for (const it of mine) {
      if (!/^(tableCross|tableRound|tableCloth)$/.test(it.itemId)) continue;
      if (room.kind === 'kitchen' || Math.hypot(it.x - centreX, it.z - centreZ) < 0.9) continue;
      if (!clearOverhead(it.x, it.z)) continue;
      add({
        id: `${it.uid}:chandelier`,
        kind: 'chandelier',
        x: it.x,
        y: 3,
        z: it.z,
        yaw: 0,
        variant: (h >>> 1) % 3,
      });
      break;
    }
    // a grand hall's furniture against its walls
    if (hall && area >= 40) {
      for (let i = 0; i < (area >= 100 ? 2 : 1); i++) {
        const c = wallFloorSpot(1.2, 0.42, 'big');
        if (c)
          add({
            id: `${room.id}:console${i}`,
            kind: 'consoleTable',
            ...c,
            y: 0,
            variant: (h >>> i) % 4,
          });
      }
      if (area >= 60) {
        const c = wallFloorSpot(0.52, 0.34);
        if (c) add({ id: `${room.id}:clock`, kind: 'grandClock', ...c, y: 0, variant: h % 3 });
      }
      const urnSpots = free
        .filter((c) =>
          freeFloor({ minX: c.x - 0.25, maxX: c.x + 0.25, minZ: c.z - 0.25, maxZ: c.z + 0.25 }),
        )
        .slice(0, 2);
      for (const [i, c] of urnSpots.entries()) {
        free.splice(free.indexOf(c), 1);
        add({
          id: `${room.id}:urn${i}`,
          kind: 'urn',
          x: c.x,
          y: 0,
          z: c.z,
          yaw: faceIn(c),
          variant: (h >>> (2 + i)) % 3,
        });
        claim(c);
      }
    }
    if (/music/.test(tag)) {
      const c = wallFloorSpot(1.5, 0.62, 'big');
      if (c) add({ id: `${room.id}:piano`, kind: 'piano', ...c, y: 0, variant: h % 3 });
    }
    if (/wine|cellar/.test(tag))
      for (let i = 0; i < 2; i++) {
        const c = wallFloorSpot(1.0, 0.42, 'big');
        if (c) add({ id: `${room.id}:wine${i}`, kind: 'wineRack', ...c, y: 0, variant: i });
      }
    if (/observ/.test(tag)) {
      const c = free.shift() ?? null;
      if (c) {
        add({
          id: `${room.id}:telescope`,
          kind: 'telescope',
          x: c.x,
          y: 0,
          z: c.z,
          yaw: faceIn(c) + Math.PI,
          variant: h % 3,
        });
        claim(c);
      } else {
        // no corner left: against a free stretch of wall, looking out from it
        const w = wallFloorSpot(0.74, 0.74, 'big');
        if (w) add({ id: `${room.id}:telescope`, kind: 'telescope', ...w, y: 0, variant: h % 3 });
      }
    }
    if (/orangery|garden|conserv/.test(tag)) {
      for (const [i, c] of free.splice(0, 3).entries()) {
        add({
          id: `${room.id}:citrus${i}`,
          kind: 'citrusTree',
          x: c.x,
          y: 0,
          z: c.z,
          yaw: faceIn(c),
          variant: i,
        });
        claim(c);
      }
      for (let i = 0; i < 2; i++) {
        const c = wallFloorSpot(0.52, 0.52, 'big');
        if (c)
          add({ id: `${room.id}:citrusW${i}`, kind: 'citrusTree', ...c, y: 0, variant: i + 3 });
      }
    }
    if (/bar|poolhouse/.test(tag)) {
      const i = nextSpan(1.2);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:barShelf`,
          kind: 'barShelf',
          ...wallAt(s, (s.a + s.b) / 2, 1.5, WALL_FACE),
          variant: h % 3,
        });
        used.add(i);
      }
    }
    if (/spa|sauna/.test(tag)) {
      // towels on a rail, and a citrus tree for the scent
      const i = nextSpan(0.7);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:towels`,
          kind: 'towelRail',
          ...wallAt(s, (s.a + s.b) / 2, 1.05, WALL_FACE),
          variant: h % 3,
        });
        used.add(i);
      }
      const c = free.shift();
      if (c) {
        add({
          id: `${room.id}:citrus`,
          kind: 'citrusTree',
          x: c.x,
          y: 0,
          z: c.z,
          yaw: faceIn(c),
          variant: 1,
        });
        claim(c);
      }
    }
    if (/workshop|lab/.test(tag) || room.kind === 'work') {
      const i = nextSpan(1.3);
      const s = spans[i];
      if (s) {
        add({
          id: `${room.id}:toolboard`,
          kind: 'toolboard',
          ...wallAt(s, (s.a + s.b) / 2, 1.45, WALL_FACE),
          variant: h % 3,
        });
        used.add(i);
      }
    }
    // a cabin's living room has a wood stove (it glows after dark)
    if ((room.seed ?? '').startsWith('cabin:') && room.kind === 'living') {
      const c = wallFloorSpot(0.72, 0.62, 'big');
      if (c) add({ id: `${room.id}:stove`, kind: 'woodStove', ...c, y: 0, variant: h % 3 });
    }

    if (room.kind === 'gym') {
      const rack = wallFloorSpot(1.0, 0.34, 'big');
      if (rack)
        add({ id: `${room.id}:dumbbells`, kind: 'dumbbells', ...rack, y: 0, variant: h % 3 });
      const ball = free[0];
      if (ball) {
        add({
          id: `${room.id}:ball`,
          kind: 'exerciseBall',
          ...ball,
          y: 0,
          yaw: 0,
          variant: (h >>> 2) % 3,
        });
        claim(ball);
      }
      // two mats side by side on open floor (flat: walked over), along the room's long side, clear
      // of doors and stairs
      const longX = r.maxX - r.minX >= r.maxZ - r.minZ;
      const cx = (r.minX + r.maxX) / 2;
      const cz = (r.minZ + r.maxZ) / 2;
      let mats = 0;
      for (const off of [-2.2, 2.2, -1.4, 1.4, 0]) {
        if (mats >= 2) break;
        const x = longX ? cx + off : cx + ((r.maxX - r.minX) / 2 - 1.3);
        const z = longX ? cz + ((r.maxZ - r.minZ) / 2 - 1.3) : cz + off;
        const box = longX
          ? { minX: x - 0.31, maxX: x + 0.31, minZ: z - 0.88, maxZ: z + 0.88 }
          : { minX: x - 0.88, maxX: x + 0.88, minZ: z - 0.31, maxZ: z + 0.31 };
        if (!freeFloor(box)) continue;
        taken.push(box);
        add({
          id: `${room.id}:mat${mats}`,
          kind: 'yogaMat',
          x,
          y: 0,
          z,
          yaw: longX ? 0 : Math.PI / 2,
          variant: (h >>> (3 + mats)) % 4,
        });
        mats++;
      }
    }

    if (hall && !mine.some((it) => it.category === 'rug' && it.itemId !== 'rugDoormat')) {
      const along: 'x' | 'z' = r.maxX - r.minX >= r.maxZ - r.minZ ? 'x' : 'z';
      const centre = along === 'x' ? (r.minZ + r.maxZ) / 2 : (r.minX + r.maxX) / 2;
      const across = (along === 'x' ? r.maxZ - r.minZ : r.maxX - r.minX) / 2;
      const lo = (along === 'x' ? r.minX : r.minZ) + 0.45;
      const hi = (along === 'x' ? r.maxX : r.maxZ) - 0.45;
      const half = 0.42;
      // down the middle, or beside a stair that stands in it: the longest clear run of the lines a
      // runner could follow
      let best: [number, number] | null = null;
      let mid = centre;
      for (const off of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2]) {
        const m = centre + off;
        if (Math.abs(off) + half > across - 0.3) continue;
        const cellFree = (t: number): boolean => {
          const box =
            along === 'x'
              ? { minX: t, maxX: t + 0.25, minZ: m - half, maxZ: m + half }
              : { minX: m - half, maxX: m + half, minZ: t, maxZ: t + 0.25 };
          return (
            !blocks.some((q) => overlaps(q, box)) &&
            !floorItems.some((it) => it.category !== 'rug' && overlaps(itemBox(it), box))
          );
        };
        let line: [number, number] | null = null;
        let start: number | null = null;
        for (let t = lo; t <= hi - 0.25 + 1e-9; t += 0.25) {
          if (cellFree(t)) start ??= t;
          else start = null;
          if (start !== null && (!line || t + 0.25 - start > line[1] - line[0]))
            line = [start, t + 0.25];
        }
        // a line off the middle has to be clearly longer to win
        if (line && (!best || line[1] - line[0] > best[1] - best[0] + 0.3)) {
          best = line;
          mid = m;
        }
      }
      if (best && best[1] - best[0] >= 2) {
        const c = (best[0] + best[1]) / 2;
        add({
          id: `${room.id}:runner`,
          kind: 'runner',
          x: along === 'x' ? c : mid,
          y: 0,
          z: along === 'x' ? mid : c,
          yaw: along === 'x' ? Math.PI / 2 : 0,
          variant: h % 4,
          width: half * 2,
          length: best[1] - best[0],
        });
      }
    }

    if (
      RUGGED.includes(room.kind) &&
      !mine.some((it) => it.category === 'rug' && it.itemId !== 'rugDoormat')
    ) {
      const rug = areaRug(r, floorItems, blocks);
      if (rug)
        add({
          id: `${room.id}:areaRug`,
          kind: 'areaRug',
          x: (rug.minX + rug.maxX) / 2,
          y: 0,
          z: (rug.minZ + rug.maxZ) / 2,
          yaw: 0,
          variant: (h >>> 7) % 6,
          width: rug.maxX - rug.minX,
          length: rug.maxZ - rug.minZ,
        });
    }

    const tvRoom = mine.some((it) => it.itemId === 'cabinetTelevision');
    for (const it of mine) {
      const top = it.height;
      const hx = it.w / 2;
      const hz = it.d / 2;
      const hv = hash(it.uid + (room.seed ?? ''));
      const at = (lx: number, lz: number) => onTop(it, lx, lz);

      // the drawers and doors that open (each needs the floor in front of it, or it stays shut)
      const specs = OPENABLES[it.itemId];
      if (specs)
        specs.forEach((spec, i) => {
          const swing = openClearance(it, spec);
          const inside =
            swing.minX > r.minX - 0.02 &&
            swing.maxX < r.maxX + 0.02 &&
            swing.minZ > r.minZ - 0.02 &&
            swing.maxZ < r.maxZ + 0.02;
          if (!inside) return;
          if (
            floorItems.some(
              (o) =>
                o.uid !== it.uid &&
                o.category !== 'rug' &&
                o.height > spec.y0 &&
                overlaps(itemBox(o), swing),
            ) ||
            blocks.some((b) => overlaps(b, swing))
          )
            return;
          add({
            id: `${it.uid}:open${i}`,
            kind: 'opening',
            x: it.x,
            y: 0,
            z: it.z,
            yaw: it.yaw,
            variant: hv % 7,
            host: it.uid,
            width: i,
            item: it.itemId,
          });
        });

      const sofa = SEAT_SHAPES[it.itemId];
      if (sofa) {
        const colours = (hv >>> 3) % 997;
        if (sofa.corner) {
          for (const [i, lx] of [-0.78, 0.2].entries())
            add({
              id: `${it.uid}:cushion${i}`,
              kind: 'cushion',
              ...at(lx, sofa.back + 0.1),
              y: sofa.seat,
              yaw: it.yaw + (i === 0 ? 0.25 : -0.15),
              variant: colours + i,
              host: it.uid,
            });
          add({
            id: `${it.uid}:cushion2`,
            kind: 'cushion',
            ...at(sofa.arm - 0.1, 0.1),
            y: sofa.seat,
            yaw: it.yaw - Math.PI / 2 + 0.2,
            variant: colours + 2,
            host: it.uid,
          });
          continue;
        }
        if (sofa.chair) {
          add({
            id: `${it.uid}:cushion0`,
            kind: 'cushion',
            ...at(0, sofa.back + 0.09),
            y: sofa.seat,
            yaw: it.yaw + ((hv % 5) - 2) * 0.06,
            variant: colours,
            host: it.uid,
            width: 0.34,
          });
          continue;
        }
        // a cushion in each corner, leaning on the arm and the back; a third in the middle of a
        // long sofa
        for (const side of [-1, 1] as const)
          add({
            id: `${it.uid}:cushion${side < 0 ? 0 : 1}`,
            kind: 'cushion',
            ...at(side * (sofa.arm - 0.17), sofa.back + 0.1),
            y: sofa.seat,
            yaw: it.yaw - side * 0.32,
            variant: colours + (side < 0 ? 0 : (hv >>> 9) % 2),
            host: it.uid,
          });
        if (sofa.arm > 0.7 && (hv >>> 11) % 2 === 0)
          add({
            id: `${it.uid}:cushion2`,
            kind: 'cushion',
            ...at(0.04, sofa.back + 0.1),
            y: sofa.seat,
            yaw: it.yaw + 0.08,
            variant: colours + 3,
            host: it.uid,
            width: 0.36,
          });
        // a throw over one arm
        const side = (hv >>> 13) % 2 === 0 ? 1 : -1;
        add({
          id: `${it.uid}:throw`,
          kind: 'throw',
          ...at(side * ((sofa.arm + sofa.edge) / 2), 0.02),
          y: sofa.armTop,
          yaw: it.yaw + (side > 0 ? 0 : Math.PI),
          variant: (hv >>> 5) % 997,
          host: it.uid,
          width: sofa.edge - sofa.arm,
          length: sofa.armTop - sofa.seat,
        });
        continue;
      }

      const bed = BED_SHAPES[it.itemId];
      if (bed) {
        add({
          id: `${it.uid}:blanket`,
          kind: 'blanket',
          ...at(0, bed.foot),
          y: bed.top,
          yaw: it.yaw,
          variant: (hv >>> 4) % 997,
          host: it.uid,
          width: bed.half * 2,
        });
        continue;
      }

      if (it.itemId === 'cabinetTelevision') {
        // the record player stands beside the TV of the first living room with one; the TV moves
        // over to make room
        const withRecord = !record && RECORD_ROOMS.includes(room.kind) && it.w >= 1.3;
        const big = room.kind === 'lounge' && /cinema/.test(room.id + room.name.toLowerCase());
        const tvW = withRecord ? 0.8 : big ? 1.3 : 0.95;
        const tvX = withRecord ? -0.27 : 0;
        add({
          id: `${it.uid}:tv`,
          kind: 'tv',
          ...at(tvX, -0.06),
          y: top,
          yaw: it.yaw,
          variant: hv % 3,
          host: it.uid,
          width: tvW,
        });
        if (withRecord) {
          record = true;
          add({
            id: 'house:record',
            kind: 'record',
            ...at(0.44, 0),
            y: top,
            yaw: it.yaw,
            variant: 1,
            host: it.uid,
          });
        } else if (tvW < 1.2) {
          add({
            id: `${it.uid}:console`,
            kind: 'console',
            ...at(0.58, 0.04),
            y: top,
            yaw: it.yaw - 0.1,
            variant: hv % 3,
            host: it.uid,
          });
        }
        continue;
      }

      if (it.work && it.category === 'desk' && Math.max(it.w, it.d) >= 0.9) {
        const frontX = (DESK_FRONT[it.itemId] ?? (it.w < it.d ? 'x' : 'z')) === 'x';
        const ha = frontX ? hx : hz;
        const hl = frontX ? hz : hx;
        const pt = (across: number, along: number) =>
          frontX ? at(across * ha, along * hl) : at(along * hl, across * ha);
        const faceFront = it.yaw + (frontX ? Math.PI / 2 : 0);
        add({
          id: `${it.uid}:deskLamp`,
          kind: 'deskLamp',
          ...pt(-0.55, 0.78),
          y: top,
          yaw: faceFront - 0.5,
          variant: hv % 3,
          host: it.uid,
        });
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...pt(-0.5, -0.74),
          y: top,
          yaw: it.yaw + 0.2,
          variant: hv % 5,
          host: it.uid,
        });
        add({
          id: `${it.uid}:mug`,
          kind: 'mug',
          ...pt(-0.1, -0.55),
          y: top,
          yaw: it.yaw + (hv % 7),
          variant: hv % 4,
          host: it.uid,
          fine: true,
        });
        add({
          id: `${it.uid}:penCup`,
          kind: 'penCup',
          ...pt(-0.6, 0.4),
          y: top,
          yaw: it.yaw + (hv % 5),
          variant: (hv >>> 2) % 4,
          host: it.uid,
          fine: true,
        });
        add({
          id: `${it.uid}:papers`,
          kind: 'papers',
          ...pt(0.3, -0.72),
          y: top,
          yaw: faceFront + 0.15 - ((hv >>> 3) % 3) * 0.1,
          variant: (hv >>> 4) % 3,
          host: it.uid,
          fine: true,
        });
        add({
          id: `${it.uid}:succulent`,
          kind: 'succulent',
          ...pt(-0.6, -0.35),
          y: top,
          yaw: it.yaw + (hv % 3),
          variant: (hv >>> 5) % 3,
          host: it.uid,
          fine: true,
        });
        if (hl > 0.85)
          add({
            id: `${it.uid}:notes`,
            kind: 'notes',
            ...pt(0.2, 0.55),
            y: top,
            yaw: it.yaw - 0.3,
            variant: hv % 4,
            host: it.uid,
            fine: true,
          });
        continue;
      }
      if (room.kind === 'kitchen') {
        if (it.itemId === 'kitchenCabinet') {
          // a used counter: a kettle and a crock of utensils, or a cutting board and a toaster,
          // with jars at the back
          const set = (hv + hash(room.seed ?? '')) % 3;
          if (set !== 2)
            add({
              id: `${it.uid}:kettle`,
              kind: 'kettle',
              ...at(-0.2, -0.08),
              y: top,
              yaw: it.yaw + 0.5,
              variant: hv % 3,
              host: it.uid,
            });
          else
            add({
              id: `${it.uid}:toaster`,
              kind: 'toaster',
              ...at(-0.18, -0.12),
              y: top,
              yaw: it.yaw + 0.1,
              variant: hv % 3,
              host: it.uid,
            });
          add({
            id: `${it.uid}:utensils`,
            kind: 'utensils',
            ...at(0.26, -0.18),
            y: top,
            yaw: it.yaw + hv,
            variant: (hv >>> 2) % 3,
            host: it.uid,
          });
          if (set !== 1)
            add({
              id: `${it.uid}:board`,
              kind: 'cuttingBoard',
              ...at(0.06, 0.1),
              y: top,
              yaw: it.yaw - 0.2,
              variant: (hv >>> 3) % 3,
              host: it.uid,
            });
          else
            add({
              id: `${it.uid}:jars`,
              kind: 'jars',
              ...at(0.02, -0.16),
              y: top,
              yaw: it.yaw,
              variant: hv % 3,
              host: it.uid,
            });
          continue;
        }
        if (it.itemId === 'kitchenSink') {
          add({
            id: `${it.uid}:soap`,
            kind: 'soap',
            ...at(0.33, -0.22),
            y: top,
            yaw: it.yaw,
            variant: hv % 3,
            host: it.uid,
            fine: true,
          });
          add({
            id: `${it.uid}:tap`,
            kind: 'tap',
            ...at(SINK_TAP.x, SINK_TAP.z),
            y: SINK_TAP.y,
            yaw: it.yaw,
            variant: 0,
            host: it.uid,
          });
          continue;
        }
        if (it.itemId === 'kitchenStove') {
          add({
            id: `${it.uid}:pot`,
            kind: 'pot',
            ...at(-0.17, -0.13),
            y: top,
            yaw: it.yaw + 0.4,
            variant: hv % 3,
            host: it.uid,
          });
          continue;
        }
        if (it.itemId === 'kitchenFridge') {
          add({
            id: `${it.uid}:magnets`,
            kind: 'magnets',
            ...at(-0.08, 0.256),
            y: 1.05,
            yaw: it.yaw,
            variant: hv % 5,
            host: it.uid,
            fine: true,
          });
          continue;
        }
        if (it.category === 'table' && top > 0.6) {
          add({
            id: `${it.uid}:fruit`,
            kind: 'fruit',
            ...at(0, 0),
            y: top,
            yaw: it.yaw,
            variant: hv % 3,
            host: it.uid,
          });
          if (hx > 0.6) {
            add({
              id: `${it.uid}:vase`,
              kind: 'vase',
              ...at(hx * 0.5, -0.05),
              y: top,
              yaw: it.yaw,
              variant: (hv >>> 2) % 4,
              host: it.uid,
            });
            add({
              id: `${it.uid}:saltPepper`,
              kind: 'saltPepper',
              ...at(-hx * 0.45, 0.04),
              y: top,
              yaw: it.yaw + 0.3,
              variant: 0,
              host: it.uid,
              fine: true,
            });
          }
          continue;
        }
      }

      if (it.category === 'table' && room.kind === 'meeting' && top > 0.6 && hx > 0.6) {
        add({
          id: `${it.uid}:vase`,
          kind: 'vase',
          ...at(0, 0),
          y: top,
          yaw: it.yaw,
          variant: (hv >>> 2) % 4,
          host: it.uid,
        });
        continue;
      }

      if (COFFEE.test(it.itemId)) {
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...at(hx * 0.4, 0),
          y: top,
          yaw: it.yaw + 0.4,
          variant: hv % 5,
          host: it.uid,
        });
        add({
          id: `${it.uid}:mug`,
          kind: 'mug',
          ...at(-hx * 0.35, hz * 0.2),
          y: top,
          yaw: it.yaw,
          variant: hv % 4,
          host: it.uid,
          fine: true,
        });
        if (!album && albumRoom?.id === room.id && albumRoom.level === room.level) {
          album = true;
          add({
            id: 'house:album',
            kind: 'album',
            ...at(-hx * 0.05, -hz * 0.3),
            y: top,
            yaw: it.yaw - 0.12,
            variant: 0,
            host: it.uid,
          });
        }
        if (tvRoom)
          add({
            id: `${it.uid}:remote`,
            kind: 'remote',
            ...at(-hx * 0.6, -hz * 0.25),
            y: top,
            yaw: it.yaw + 0.6,
            variant: 0,
            host: it.uid,
            fine: true,
          });
        continue;
      }

      if (LOW_SURFACES.test(it.itemId) && top > 0.35 && top < 1.05) {
        if (!record && RECORD_ROOMS.includes(room.kind) && it.w >= 0.7) {
          record = true;
          add({
            id: 'house:record',
            kind: 'record',
            ...at(0, 0),
            y: top,
            yaw: it.yaw,
            variant: 0,
            host: it.uid,
          });
          continue;
        }
        if (it.itemId === 'cabinetBedDrawer') {
          // the bedside: an alarm clock, a glass of water and the book being read
          add({
            id: `${it.uid}:alarm`,
            kind: 'alarm',
            ...at(-0.12, 0.02),
            y: top,
            yaw: it.yaw + 0.25,
            variant: hv % 3,
            host: it.uid,
            fine: true,
          });
          add({
            id: `${it.uid}:glass`,
            kind: 'waterGlass',
            ...at(0.13, 0.06),
            y: top,
            yaw: it.yaw,
            variant: 0,
            host: it.uid,
            fine: true,
          });
          add({
            id: `${it.uid}:books`,
            kind: 'books',
            ...at(0.06, -0.1),
            y: top,
            yaw: it.yaw + 0.3,
            variant: hv % 5,
            host: it.uid,
          });
          continue;
        }
        if (it.itemId === 'nightstandLamp') continue;
        // a low shelf or a side table: books and a trinket that differs from one to the next
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...at(-hx * 0.4, 0),
          y: top,
          yaw: it.yaw + 0.3,
          variant: hv % 5,
          host: it.uid,
        });
        const trinket = (['vase', 'photoFrame', 'candle'] as const)[(hv >>> 3) % 3] as PieceKind;
        add({
          id: `${it.uid}:${trinket}`,
          kind: trinket,
          ...at(hx * 0.45, 0),
          y: top,
          yaw: it.yaw - 0.25,
          variant: (hv >>> 5) % 4,
          host: it.uid,
          fine: trinket === 'candle',
        });
      }
    }
  }
  return out.filter((p) => {
    // a floor piece never ends up outside its room
    if (!floorBox(p) && p.kind !== 'runner' && p.kind !== 'areaRug' && p.kind !== 'bathMat') return true;
    const room = rooms.find((q) => q.id === p.roomId && q.level === p.level);
    return !!room && inRect(room.rect, p.x, p.z);
  });
}
