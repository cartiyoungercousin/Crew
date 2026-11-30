import type { RoomKind } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';

export type PieceKind =
  | 'art'
  | 'clock'
  | 'shelf'
  | 'floorLamp'
  | 'plantPot'
  | 'basket'
  | 'deskLamp'
  | 'mug'
  | 'books'
  | 'notes'
  | 'kettle'
  | 'fruit'
  | 'jars'
  | 'record';

export interface DressRoom {
  id: string;
  name: string;
  kind: RoomKind;
  level: number;
  rect: Rect;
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
  /** Footprint before the turn (w along local x, d along local z) and its offset */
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
];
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
const CLOCK_ROOMS: readonly RoomKind[] = ['kitchen', 'living'];
const RECORD_ROOMS: readonly RoomKind[] = ['living', 'lounge', 'basement', 'game'];
const COUNTERS = /^kitchen(Counter|Cabinet|Sink)/;
const LOW_SURFACES =
  /^(cabinetTelevision|bookcaseOpenLow|sideTable|sideTableDrawers|cabinetBedDrawer)$/;
const COFFEE = /^(tableCoffee|tableCoffeeGlass)$/;
export const WALL_FACE = 0.1;

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface Wall {
  axis: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  yaw: number;
  /** +1 / -1: which way is into the room along the other axis */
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

function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export function freeSpans(
  wall: Wall,
  openings: readonly DressOpening[],
  items: readonly DressItem[],
): [number, number][] {
  const blocked: [number, number][] = [];
  for (const o of openings) {
    if (o.axis !== wall.axis || Math.abs(o.at - wall.at) > 0.05) continue;
    blocked.push([o.center - o.width / 2 - 0.3, o.center + o.width / 2 + 0.3]);
  }
  for (const it of items) {
    const b = itemBox(it);
    const near =
      wall.axis === 'z'
        ? Math.min(Math.abs(b.minZ - wall.at), Math.abs(b.maxZ - wall.at)) < 0.7
        : Math.min(Math.abs(b.minX - wall.at), Math.abs(b.maxX - wall.at)) < 0.7;
    const tall = it.placeOn === 'wall' || it.height > 1.15;
    if (!near || !tall) continue;
    if (wall.axis === 'z') blocked.push([b.minX - 0.15, b.maxX + 0.15]);
    else blocked.push([b.minZ - 0.15, b.maxZ + 0.15]);
  }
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

// The floor in front of every door kept clear (a metre deep on both sides).
function doorClear(openings: readonly DressOpening[], level: number): Rect[] {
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

function onTop(it: DressItem, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(it.yaw);
  const s = Math.sin(it.yaw);
  const x = lx + it.dx;
  const z = lz + it.dz;
  return { x: it.x + x * c + z * s, z: it.z - x * s + z * c };
}

export function dressRooms(
  rooms: readonly DressRoom[],
  items: readonly DressItem[],
  openings: readonly DressOpening[],
): DressPiece[] {
  const out: DressPiece[] = [];
  let record = false;
  // the record player goes in the first living room that has a low cabinet (rooms in a stable
  // order)
  const ordered = [...rooms].sort((a, b) => a.level - b.level || a.id.localeCompare(b.id));
  for (const room of ordered) {
    if (!LIVED_IN.includes(room.kind)) continue;
    const r = room.rect;
    const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
    const mine = items.filter((it) => it.roomId === room.id && it.level === room.level);
    const floorItems = mine.filter((it) => it.placeOn === 'floor');
    const myOpenings = openings.filter((o) => o.level === room.level);
    const h = hash(room.id);
    const add = (p: Omit<DressPiece, 'roomId' | 'level'>): void => {
      out.push({ ...p, roomId: room.id, level: room.level });
    };

    const spans: { wall: Wall; a: number; b: number }[] = [];
    for (const wall of wallsOf(r))
      for (const [a, b] of freeSpans(wall, myOpenings, mine)) spans.push({ wall, a, b });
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
    // the clock and the shelf take the SMALLEST stretch that fits them, so the pictures keep the
    // big walls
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

    const artCount = Math.min(3, 1 + Math.floor(area / 14));
    let art = 0;
    for (let i = 0; i < spans.length && art < artCount; i++) {
      const s = spans[i] as (typeof spans)[number];
      const len = s.b - s.a;
      if (len < 0.65) continue;
      const wide = len >= 2.0;
      const p = wallAt(s, (s.a + s.b) / 2, wide ? 1.6 : 1.55, WALL_FACE);
      add({
        id: `${room.id}:art${art}`,
        kind: 'art',
        ...p,
        variant: (h + art * 7) % 997,
        width: wide ? Math.min(1.3, len - 0.4) : len >= 1 ? 0.62 : 0.44,
      });
      used.add(i);
      art++;
    }
    const clear = doorClear(myOpenings, room.level);
    const blocks = floorItems.map((it) => itemBox(it, 0.12));
    const corners = [
      { x: r.minX + 0.38, z: r.minZ + 0.38 },
      { x: r.maxX - 0.38, z: r.minZ + 0.38 },
      { x: r.minX + 0.38, z: r.maxZ - 0.38 },
      { x: r.maxX - 0.38, z: r.maxZ - 0.38 },
    ];
    const free = corners.filter((c) => {
      const box = { minX: c.x - 0.25, maxX: c.x + 0.25, minZ: c.z - 0.25, maxZ: c.z + 0.25 };
      return !blocks.some((b) => overlaps(b, box)) && !clear.some((d) => overlaps(d, box));
    });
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
      free.shift();
    }
    const hasPlant = mine.some((it) => it.category === 'plant');
    const plantCorner = free[free.length - 1];
    if (plantCorner && (!hasPlant || area > 20) && room.kind !== 'game') {
      add({
        id: `${room.id}:plant`,
        kind: 'plantPot',
        x: plantCorner.x,
        y: 0,
        z: plantCorner.z,
        yaw: faceIn(plantCorner),
        variant: (h >> 3) % 3,
      });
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
        variant: (h >> 5) % 3,
      });
    }

    for (const it of mine) {
      const top = it.height;
      const hx = it.w / 2;
      const hz = it.d / 2;
      const hv = hash(it.uid);
      if (it.work && it.category === 'desk' && it.w >= 0.9) {
        // the ends of the desk
        const lamp = onTop(it, hx - 0.16, -hz * 0.25);
        add({
          id: `${it.uid}:deskLamp`,
          kind: 'deskLamp',
          ...lamp,
          y: top,
          yaw: it.yaw + Math.PI,
          variant: hv % 3,
          host: it.uid,
        });
        const mug = onTop(it, -hx + 0.14, hz * 0.2);
        add({
          id: `${it.uid}:mug`,
          kind: 'mug',
          ...mug,
          y: top,
          yaw: it.yaw + (hv % 7),
          variant: hv % 4,
          host: it.uid,
        });
        const books = onTop(it, -hx + 0.16, -hz * 0.35);
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...books,
          y: top,
          yaw: it.yaw + 0.2,
          variant: hv % 5,
          host: it.uid,
        });
        if (hx > 0.6) {
          const notes = onTop(it, hx - 0.38, hz * 0.2);
          add({
            id: `${it.uid}:notes`,
            kind: 'notes',
            ...notes,
            y: top,
            yaw: it.yaw - 0.3,
            variant: hv % 4,
            host: it.uid,
          });
        }
        continue;
      }
      if (room.kind === 'kitchen' && COUNTERS.test(it.itemId) && top > 0.7 && top < 1.1) {
        const kettle = onTop(it, -hx * 0.45, 0);
        add({
          id: `${it.uid}:kettle`,
          kind: 'kettle',
          ...kettle,
          y: top,
          yaw: it.yaw + 0.5,
          variant: hv % 3,
          host: it.uid,
        });
        if (hx > 0.45) {
          const jars = onTop(it, hx * 0.5, -hz * 0.25);
          add({
            id: `${it.uid}:jars`,
            kind: 'jars',
            ...jars,
            y: top,
            yaw: it.yaw,
            variant: hv % 3,
            host: it.uid,
          });
        }
        continue;
      }
      if (it.category === 'table' && room.kind === 'kitchen' && top > 0.6) {
        add({
          id: `${it.uid}:fruit`,
          kind: 'fruit',
          ...onTop(it, 0, 0),
          y: top,
          yaw: it.yaw,
          variant: hv % 3,
          host: it.uid,
        });
        continue;
      }
      if (COFFEE.test(it.itemId)) {
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...onTop(it, hx * 0.4, 0),
          y: top,
          yaw: it.yaw + 0.4,
          variant: hv % 5,
          host: it.uid,
        });
        add({
          id: `${it.uid}:mug`,
          kind: 'mug',
          ...onTop(it, -hx * 0.35, hz * 0.2),
          y: top,
          yaw: it.yaw,
          variant: hv % 4,
          host: it.uid,
        });
        continue;
      }
      if (LOW_SURFACES.test(it.itemId) && top > 0.35 && top < 1.05) {
        if (!record && RECORD_ROOMS.includes(room.kind) && it.w >= 0.7) {
          record = true;
          add({
            id: 'house:record',
            kind: 'record',
            ...onTop(it, 0, 0),
            y: top,
            yaw: it.yaw,
            variant: 0,
            host: it.uid,
          });
          continue;
        }
        add({
          id: `${it.uid}:books`,
          kind: 'books',
          ...onTop(it, 0, 0),
          y: top,
          yaw: it.yaw + 0.3,
          variant: hv % 5,
          host: it.uid,
        });
      }
    }
  }
  return out.filter((p) => {
    // a floor piece never ends up outside its room
    if (p.kind !== 'floorLamp' && p.kind !== 'plantPot' && p.kind !== 'basket') return true;
    const room = rooms.find((q) => q.id === p.roomId);
    return !!room && inRect(room.rect, p.x, p.z);
  });
}

export function isLamp(kind: PieceKind): boolean {
  return kind === 'floorLamp' || kind === 'deskLamp';
}
