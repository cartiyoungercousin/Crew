import type { OfficeItem } from './shop';
import type { ItemRole, SlotKind } from './slots';

// The three kinds of place there are: the floor (rugs and furniture), a wall, and the top of
// something.
export type FreeKind = 'floor' | 'wall' | 'top';

export interface FreeAt {
  k: FreeKind;
  x: number;
  z: number;
  y?: number;
  wall?: 'z0' | 'x0';
  on?: string;
  q: number;
}

export const FREE_KEY = /^p\d{1,4}$/;
export const isFreeKey = (key: string): boolean => FREE_KEY.test(key);

// The ids a surface may have
export const SURFACE_ID = /^[A-Za-z0-9.:_-]{1,24}$/;
export const SURFACE_PREFIXES: readonly string[] = ['desk:', 'furn:', 'sill:'];
export const isRoomSurface = (on: string): boolean => SURFACE_PREFIXES.some((p) => on.startsWith(p));

export const FLOOR_STEP = 0.1;
export const WALL_STEP_ALONG = 0.05;
export const WALL_Y_STEP = 0.1;
export const TOP_STEP = 0.05;
export const WALL_BAND = { bottom: 0.85, top: 2.55 } as const;
export const HOOKS_UNTIL = 4.3;

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? round3(v) : null;

/** read a stored position defensively; null when it is not a sane one (the file came from disk) */
export function normalizeAt(raw: unknown): FreeAt | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const q = r.q;
  if (typeof q !== 'number' || !Number.isInteger(q) || q < 0 || q > 3) return null;
  if (r.k === 'floor') {
    const x = num(r.x, -2, 80);
    const z = num(r.z, -2, 80);
    return x === null || z === null ? null : { k: 'floor', x, z, q };
  }
  if (r.k === 'wall') {
    const x = num(r.x, 0, 80);
    const y = num(r.y, 0.2, 2.8);
    if (x === null || y === null || (r.wall !== 'z0' && r.wall !== 'x0')) return null;
    return { k: 'wall', wall: r.wall, x, z: 0, y, q };
  }
  if (r.k === 'top') {
    const x = num(r.x, -4, 4);
    const z = num(r.z, -4, 4);
    if (x === null || z === null || typeof r.on !== 'string' || !SURFACE_ID.test(r.on)) return null;
    return { k: 'top', x, z, on: r.on, q };
  }
  return null;
}

// The same position, as a plain object with only the fields its kind uses (what is stored).
export function cleanAt(at: FreeAt): FreeAt {
  if (at.k === 'wall') return { k: 'wall', wall: at.wall as 'z0' | 'x0', x: round3(at.x), z: 0, y: round3(at.y ?? 1.5), q: at.q };
  if (at.k === 'top') return { k: 'top', on: at.on as string, x: round3(at.x), z: round3(at.z), q: at.q };
  return { k: 'floor', x: round3(at.x), z: round3(at.z), q: at.q };
}

export const sameAt = (a: FreeAt, b: FreeAt): boolean =>
  a.k === b.k &&
  a.q === b.q &&
  Math.abs(a.x - b.x) < 1e-6 &&
  Math.abs(a.z - b.z) < 1e-6 &&
  Math.abs((a.y ?? 0) - (b.y ?? 0)) < 1e-6 &&
  a.wall === b.wall &&
  a.on === b.on;

export function freeKindOf(item: OfficeItem): FreeKind {
  if (item.kinds.includes('wall')) return 'wall';
  if (item.kinds.includes('surface') && !item.kinds.includes('floor') && !item.kinds.includes('rug')) return 'top';
  return 'floor';
}

// The slot kind the old tables use for it (rug, floor, wall, surface), for words and the shop's
// categories
export function slotKindOf(item: OfficeItem): SlotKind {
  if (item.kinds.includes('wall')) return 'wall';
  if (item.kinds.includes('rug')) return 'rug';
  if (item.kinds.includes('floor')) return 'floor';
  return 'surface';
}

export const isRug = (item: OfficeItem): boolean => item.kinds.includes('rug');

export interface Size2 {
  w: number;
  d: number;
}

const TOP_DEFAULT: Readonly<Partial<Record<string, Size2>>> = {
  books: { w: 0.3, d: 0.24 },
  plantSmall1: { w: 0.26, d: 0.26 },
  plantSmall3: { w: 0.26, d: 0.26 },
  lampSquareTable: { w: 0.24, d: 0.24 },
  kitchenCoffeeMachine: { w: 0.4, d: 0.32 },
  radio: { w: 0.3, d: 0.16 },
};

export function footprintSize(item: OfficeItem): Size2 {
  if (item.size) return item.size;
  return TOP_DEFAULT[item.id] ?? { w: 0.3, d: 0.3 };
}

export function turnedSize(size: Size2, q: number): Size2 {
  return q % 2 === 1 ? { w: size.d, d: size.w } : size;
}

/** What a wall piece covers on the wall */
export function wallExtent(item: OfficeItem): { along: number; high: number; out: number } {
  const s = item.size;
  return { along: s ? s.w : 0.5, high: item.height, out: s ? s.d : 0.1 };
}

export function freeTurns(item: OfficeItem, at: Pick<FreeAt, 'k'>): number[] {
  if (at.k === 'wall' || item.round === true) return [0];
  return [0, 1, 2, 3];
}

export type SurfaceKind = 'desk' | 'furniture' | 'sill' | 'counter' | 'piece';

/** The item roles a top takes */
export function surfaceAccepts(kind: SurfaceKind): readonly ItemRole[] {
  switch (kind) {
    case 'desk':
      return ['deskware', 'desktoy', 'smallPlant'];
    case 'sill':
      return ['sillware', 'desktoy', 'smallPlant'];
    case 'counter':
      return ['appliance', 'desktoy'];
    default:
      return ['deskware', 'desktoy', 'smallPlant', 'appliance'];
  }
}

export function hasTop(item: OfficeItem): boolean {
  if (!item.kinds.includes('floor')) return false;
  return item.role === 'table' || item.role === 'side' || item.role === 'storage' || item.role === 'coffee';
}

export const PLACE_TEXT = {
  outside: 'Keep it inside the room.',
  furniture: 'Furniture is in the way.',
  desk: 'Leave room around the desks.',
  walkway: 'Keep the walkway clear.',
  door: 'Keep the door clear.',
  piece: 'Something is there already.',
  blocks_way: 'That would block the way.',
  wall_busy: 'The wall is taken there.',
  window: 'The window is there.',
  too_low: 'Hang it a little higher.',
  too_high: 'Hang it a little lower.',
  wrong_wall: 'Coat hooks go by the door.',
  off_top: 'It does not fit on that top.',
  no_support: 'There is nothing to stand it on.',
  no_surface: 'This goes on a desk, a shelf or a sill.',
  not_wall: 'This hangs on a wall.',
  not_floor: 'This goes on the floor.',
  no_wall: 'Point at a wall to hang it.',
  rug_desk: 'Keep rugs off the desks.',
  cannot_turn: 'There is no room to turn it here.',
} as const;
export type PlaceCode = keyof typeof PLACE_TEXT;

export function homeText(item: OfficeItem): string {
  const k = freeKindOf(item);
  return k === 'wall' ? PLACE_TEXT.not_wall : k === 'top' ? PLACE_TEXT.no_surface : PLACE_TEXT.not_floor;
}

export function nextFreeKey(decor: Readonly<Record<string, unknown>>): string {
  let max = 0;
  for (const key of Object.keys(decor)) {
    const m = /^p(\d{1,4})$/.exec(key);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `p${max + 1}`;
}
