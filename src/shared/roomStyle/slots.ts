// Decor slots: the predefined places a room can be dressed (no free-form editor).

export const SLOT_KINDS = ['wall', 'floor', 'rug', 'surface'] as const;
export type SlotKind = (typeof SLOT_KINDS)[number];

export const ITEM_ROLES = [
  'plant',
  'smallPlant',
  'lamp',
  'side',
  'chair',
  'sofa',
  'sofaLong',
  'pouf',
  'table',
  'storage',
  'coat',
  'coffee',
  'pet',
  'aquarium',
  'rug',
  'mat',
  'art',
  'wallShelf',
  'wallLamp',
  'hooks',
  'deskware',
  'appliance',
  // A small ornament, toy or gadget: stands on any desk, shelf, table top or window sill.
  'desktoy',
  'sillware',
  // A statement piece that looks right in the open: a cat tree, a tall clock, an arcade cabinet, a
  // tree
  'feature',
  /** Bowls and toys for the pet corner, on the floor beside the pet bed */
  'petware',
] as const;
export type ItemRole = (typeof ITEM_ROLES)[number];

// The most an item may take in a slot: floor size (w along the slot's x, d along its z, before yaw)
// and height.
export interface SlotBounds {
  w: number;
  d: number;
  h: number;
}

export const KIND_NAMES: Readonly<Record<SlotKind, string>> = {
  wall: 'Walls',
  floor: 'Furniture',
  rug: 'Rugs',
  surface: 'Desks and tables',
};

export interface SlotInfo {
  id: string;
  kind: SlotKind;
  /** The room level that opens it */
  minLevel: number;
  bounds: SlotBounds;
  accepts: readonly ItemRole[];
  label: string;
  /** A floor spot that stands with its back against a wall: it cannot turn */
  flush?: boolean;
  support: { slot: string; role: ItemRole | null; y: number } | null;
}

export type ZoneFrame =
  // Right wall run: x = W0 + u, z = v (the door wall, z = 0), the spot faces +z when `turn` is 0.
  | 'ne'
  | 'sw'
  // The open corner of the grown floor
  | 'plaza';

export interface ZoneSpot {
  id: string;
  frame: ZoneFrame;
  kind: SlotKind;
  accepts: readonly ItemRole[];
  u: number;
  v: number;
  /** Size and height an item may take (w across, d front to back) */
  w: number;
  d: number;
  h: number;
  turn: number;
  flush: boolean;
  label: string;
  focus: string | null;
  /** The spot whose piece this one belongs with */
  needs?: { slot: string; role?: ItemRole };
  from?: number;
  late?: boolean;
}

const H_LOW = 1.0;
const H_TALL = 1.9;

const cell = (
  id: string,
  frame: 'ne' | 'sw',
  u: number,
  accepts: readonly ItemRole[],
  label: string,
  opts: { w?: number; d?: number; h?: number } = {},
): ZoneSpot => ({
  id,
  frame,
  kind: 'floor',
  accepts,
  u,
  v: 0,
  w: opts.w ?? 0.9,
  d: opts.d ?? 0.5,
  h: opts.h ?? H_TALL,
  turn: 0,
  flush: true,
  label,
  focus: null,
});

const free = (
  id: string,
  frame: ZoneFrame,
  u: number,
  v: number,
  turn: number,
  w: number,
  d: number,
  h: number,
  accepts: readonly ItemRole[],
  label: string,
  focus: string | null = null,
): ZoneSpot => ({
  id,
  frame,
  kind: 'floor',
  accepts,
  u,
  v,
  w,
  d,
  h,
  turn,
  flush: false,
  label,
  focus,
});

const HALF_PI = Math.PI / 2;
const late = (z: ZoneSpot): ZoneSpot => ({ ...z, late: true });

const RAW_ZONE_SPOTS: readonly ZoneSpot[] = [
  // ---- the right wall run (the door wall, grown east
  cell('ne.2', 'ne', 1.5, ['coffee', 'storage'], 'Right run: coffee cell', { d: 0.75, h: 1.9 }),
  cell('ne.3', 'ne', 2.5, ['storage', 'plant'], 'Right run: bookcase cell'),
  cell('ne.4', 'ne', 3.5, ['aquarium', 'storage'], 'Right run: aquarium cell'),
  cell('ne.5', 'ne', 4.5, ['storage'], 'Right run: end cell'),
  free('coffee.stool', 'ne', 1.5, 1.45, Math.PI, 0.8, 0.8, 0.6, ['pouf'], 'Coffee stool', 'ne.2'),
  // ---- the left wall run (the window wall, grown south
  cell('sw.2', 'sw', 1.5, ['storage', 'plant'], 'Left run: plant cell'),
  cell('sw.3', 'sw', 2.5, ['storage'], 'Left run: bookcase cell'),
  cell('sw.4', 'sw', 3.5, ['pet', 'plant'], 'Left run: pet cell'),
  cell('sw.5', 'sw', 4.5, ['storage'], 'Left run: end cell'),
  free('read.chair', 'sw', 1.7, 1.5, 0, 1.0, 1.25, 1.2, ['chair'], 'Reading chair'),
  free(
    'read.side',
    'sw',
    2.55,
    1.2,
    0,
    0.8,
    0.6,
    1.3,
    ['side', 'lamp'],
    'Reading corner: table or lamp',
  ),
  // ---- the conversation corner
  free(
    'talk.chair-a',
    'sw',
    3.0,
    5.6,
    0,
    1.0,
    0.8,
    1.2,
    ['chair'],
    'Talk corner: armchair',
    'talk.table',
  ),
  free('talk.table', 'sw', 3.0, 6.7, 0, 1.25, 0.75, 0.45, ['table'], 'Talk corner: table'),
  free(
    'talk.chair-b',
    'sw',
    3.0,
    7.8,
    Math.PI,
    1.0,
    0.8,
    1.2,
    ['chair'],
    'Talk corner: second armchair',
    'talk.table',
  ),
  free(
    'island.sofa',
    'plaza',
    1.7,
    0.75,
    0,
    2.0,
    0.8,
    H_LOW,
    ['sofa'],
    'Lounge: sofa',
    'island.table',
  ),
  free('island.table', 'plaza', 1.7, 1.95, 0, 1.25, 0.75, 0.45, ['table'], 'Lounge: coffee table'),
  free(
    'island.chair-w',
    'plaza',
    0.5,
    1.95,
    HALF_PI,
    1.0,
    0.8,
    1.2,
    ['chair'],
    'Lounge: armchair',
    'island.table',
  ),
  free(
    'island.chair-e',
    'plaza',
    2.95,
    1.95,
    -HALF_PI,
    1.0,
    0.8,
    1.2,
    ['chair'],
    'Lounge: second armchair',
    'island.table',
  ),
  {
    ...free('island.lamp', 'plaza', 0.4, 0.5, 0, 0.5, 0.5, 1.4, ['lamp'], 'Lounge: lamp'),
    from: 6,
  },
  free(
    'island.pouf',
    'plaza',
    1.7,
    3.0,
    Math.PI,
    1.0,
    1.0,
    0.5,
    ['pouf'],
    'Lounge: footstool',
    'island.table',
  ),
  free('island.side', 'plaza', 3.4, 0.6, 0, 0.8, 0.5, 1.0, ['side'], 'Lounge: side table'),
  // a big plant by the island's end (the top level's one more plant)
  free('plaza.fern', 'plaza', 4.4, 2.5, 0, 1.0, 1.0, 1.4, ['plant'], 'Lounge: big plant'),
  // the L-shaped sofa of the top level, turned to face the island's table
  free(
    'plaza.corner',
    'plaza',
    3.95,
    4.05,
    Math.PI,
    2.0,
    1.75,
    0.95,
    ['sofaLong'],
    'Corner sofa',
    'island.table',
  ),
  // ---- added later (Cosmetics v2)
  late(free('feature.a', 'sw', 1.7, 3.6, 0, 1.2, 1.2, 2.1, ['feature'], 'Feature corner')),
  late(free('feature.b', 'plaza', 4.5, 0.7, 0, 0.8, 0.8, 1.9, ['feature'], 'Corner piece')),
  // the pet corner: bowls and a toy on the floor in front of the pet bed
  late(free('pet.bowls', 'sw', 3.5, 1.0, 0, 0.5, 0.4, 0.3, ['petware'], 'Pet corner: bowls')),
  late(free('pet.toy', 'sw', 4.15, 1.05, 0, 0.5, 0.4, 0.4, ['petware'], 'Pet corner: toy')),
  // a lamp beside the talk corner's first armchair
  late({
    ...free('talk.lamp', 'sw', 2.35, 4.75, 0, 0.5, 0.5, 1.4, ['lamp'], 'Talk corner: lamp'),
    from: 8,
  }),
];

const NEEDS: Readonly<Record<string, { slot: string; role?: ItemRole }>> = {
  'coffee.stool': { slot: 'ne.2', role: 'coffee' },
  'read.side': { slot: 'read.chair' },
  'talk.table': { slot: 'rug.talk' },
  'talk.chair-a': { slot: 'talk.table' },
  'talk.chair-b': { slot: 'talk.table' },
  'island.table': { slot: 'rug.island' },
  'island.sofa': { slot: 'island.table' },
  'island.chair-w': { slot: 'island.table' },
  'island.chair-e': { slot: 'island.table' },
  'island.pouf': { slot: 'island.table' },
  'island.lamp': { slot: 'island.sofa' },
  'island.side': { slot: 'island.sofa' },
  'plaza.corner': { slot: 'island.table' },
  'pet.bowls': { slot: 'sw.4', role: 'pet' },
  'pet.toy': { slot: 'sw.4', role: 'pet' },
  'talk.lamp': { slot: 'talk.chair-a' },
};

export const ZONE_SPOTS: readonly ZoneSpot[] = RAW_ZONE_SPOTS.map((z) => {
  const needs = NEEDS[z.id];
  return needs ? { ...z, needs } : z;
});

const ZONE_BY_ID = new Map(ZONE_SPOTS.map((z) => [z.id, z]));

export function zoneSpot(id: string): ZoneSpot | null {
  return ZONE_BY_ID.get(id) ?? null;
}

export function zoneHalfExtents(z: ZoneSpot): { u: number; v: number } {
  // a spot turned a quarter circle (along the wall, or to face east) swaps its width and depth
  const turned = Math.abs(Math.sin(z.turn)) > 0.7;
  const halfW = (turned ? z.d : z.w) / 2;
  const halfD = (turned ? z.w : z.d) / 2;
  return { u: halfW, v: halfD };
}

export function zoneNeed(z: ZoneSpot): number {
  const half = zoneHalfExtents(z);
  const along = z.u + half.u;
  if (z.frame === 'plaza') return Math.max(along, z.v + half.v);
  return along;
}

export function zoneLevel(z: ZoneSpot): number {
  const need = zoneNeed(z);
  const floor = need <= 0 ? 2 : Math.max(2, 2 * Math.ceil(need - 1e-9));
  return Math.max(floor, z.from ?? 0);
}

const WALL_BOUNDS: SlotBounds = { w: 1.3, d: 0.3, h: 0.8 };
const SURFACE_BOUNDS: SlotBounds = { w: 0.5, d: 0.5, h: 0.6 };
const COUNTER_BOUNDS: SlotBounds = { w: 0.5, d: 0.5, h: 0.6 };
const RUG_BOUNDS: Readonly<Record<string, SlotBounds>> = {
  // under the lounge of the old room (its sofa, beanbag and coffee table)
  lounge: { w: 2.6, d: 1.8, h: 0.05 },
  // under the lounge island
  island: { w: 2.5, d: 1.8, h: 0.05 },
  // under the talk corner
  talk: { w: 2.5, d: 1.8, h: 0.05 },
  // inside the door
  door: { w: 1.0, d: 0.5, h: 0.05 },
};

const WALL_ART: readonly ItemRole[] = ['art', 'wallShelf', 'wallLamp'];
const DESK_ITEMS: readonly ItemRole[] = ['deskware', 'desktoy'];
const SHELF_ITEMS: readonly ItemRole[] = ['smallPlant', 'deskware', 'appliance', 'desktoy'];
const TABLE_ITEMS: readonly ItemRole[] = ['deskware', 'appliance', 'desktoy'];
// the top of a bookcase or a table the room put out: small things, never a plant (plants have their
// own budget)
const TOP_ITEMS: readonly ItemRole[] = ['deskware', 'desktoy'];
const SILL_ITEMS: readonly ItemRole[] = ['sillware', 'desktoy'];
/** The ledge of a window is about 18 cm deep; a piece on it is small */
const SILL_BOUNDS: SlotBounds = { w: 0.4, d: 0.2, h: 0.5 };
const TOP_BOUNDS: SlotBounds = { w: 0.55, d: 0.45, h: 0.55 };

export const MAX_SILL_WINDOWS = 4;
export const SILL_SPOTS_PER_WINDOW = 2;
export const WALL_SLOT_COUNT = 80;
export const WALL_STEP = 0.25;
export const WALL_START = 0.8;
export const MAX_DESK_SLOTS = 12;
export const HOOKS_UNTIL_K = 14;

export interface TopSpot {
  id: string;
  anchor: string;
  role: ItemRole | null;
  label: string;
}
export const TOP_SPOTS: readonly TopSpot[] = [
  { id: 'top.island-table', anchor: 'island.table', role: null, label: 'Lounge table top' },
  { id: 'top.talk-table', anchor: 'talk.table', role: null, label: 'Talk table top' },
  { id: 'top.island-side', anchor: 'island.side', role: null, label: 'Side table top' },
  { id: 'top.read-side', anchor: 'read.side', role: 'side', label: 'Reading table top' },
  { id: 'top.ne-3', anchor: 'ne.3', role: 'storage', label: 'Right run: top of cell 3' },
  { id: 'top.ne-4', anchor: 'ne.4', role: 'storage', label: 'Right run: top of cell 4' },
  { id: 'top.ne-5', anchor: 'ne.5', role: 'storage', label: 'Right run: top of cell 5' },
  { id: 'top.sw-2', anchor: 'sw.2', role: 'storage', label: 'Left run: top of cell 2' },
  { id: 'top.sw-3', anchor: 'sw.3', role: 'storage', label: 'Left run: top of cell 3' },
  { id: 'top.sw-5', anchor: 'sw.5', role: 'storage', label: 'Left run: top of cell 5' },
];
const TOP_BY_ID = new Map(TOP_SPOTS.map((t) => [t.id, t]));
export const topSpot = (id: string): TopSpot | null => TOP_BY_ID.get(id) ?? null;

const ID = {
  sill: /^sill.([0-3])-([01])$/,
  wall: /^wall\.([zx])-(\d{1,2})$/,
  rug: /^rug\.(lounge|island|talk|door)$/,
  desk: /^surf\.desk-(\d{1,2})$/,
  surface: /^surf\.(shelf|table|coffee)$/,
} as const;

// The ids the old grid layout used: they no longer exist, and style.ts moves what stood there (or
// stashes it)
export const LEGACY_SLOT =
  /^(corner\.[es][1-5]-[0-5]|lounge\.(s0|s1|e0|e1)|rug\.(e0|s0)|(ne|sw)\.1)$/;
export const isLegacySlot = (id: string): boolean => typeof id === 'string' && LEGACY_SLOT.test(id);

/** the static facts of a slot id, or null when it is not one */
export function slotInfo(id: string): SlotInfo | null {
  if (typeof id !== 'string' || id.length > 24) return null;
  const zone = ZONE_BY_ID.get(id);
  if (zone) {
    return {
      id,
      kind: 'floor',
      minLevel: zoneLevel(zone),
      bounds: { w: zone.w, d: zone.d, h: zone.h },
      accepts: zone.accepts,
      label: zone.label,
      flush: zone.flush,
      support: zone.needs ? { slot: zone.needs.slot, role: zone.needs.role ?? null, y: 0 } : null,
    };
  }
  const top = TOP_BY_ID.get(id);
  if (top) {
    return {
      id,
      kind: 'surface',
      minLevel: Math.max(2, zoneLevel(zoneSpot(top.anchor) as ZoneSpot)),
      bounds: TOP_BOUNDS,
      accepts: TOP_ITEMS,
      label: top.label,
      // y 0: the height is the supporting piece's own top
      support: { slot: top.anchor, role: top.role, y: 0 },
    };
  }
  let m = ID.sill.exec(id);
  if (m) {
    return {
      id,
      kind: 'surface',
      minLevel: 2,
      bounds: SILL_BOUNDS,
      accepts: SILL_ITEMS,
      label: `Window ${Number(m[1]) + 1} sill, ${m[2] === '0' ? 'end' : 'middle'}`,
      support: null,
    };
  }
  m = ID.wall.exec(id);
  if (m) {
    const k = Number(m[2]);
    if (k >= WALL_SLOT_COUNT) return null;
    const side = m[1] === 'z' ? 'Right wall' : 'Left wall';
    const hooks = m[1] === 'z' && k < HOOKS_UNTIL_K;
    return {
      id,
      kind: 'wall',
      minLevel: 3,
      bounds: WALL_BOUNDS,
      accepts: hooks ? [...WALL_ART, 'hooks'] : WALL_ART,
      label: `${side} ${k + 1}`,
      support: null,
    };
  }
  m = ID.rug.exec(id);
  if (m) {
    const name = m[1] as string;
    const bounds = RUG_BOUNDS[name];
    if (!bounds) return null;
    const label =
      name === 'lounge'
        ? 'Lounge rug'
        : name === 'island'
          ? 'Island rug'
          : name === 'talk'
            ? 'Talk corner rug'
            : 'Doormat';
    return {
      id,
      kind: 'rug',
      minLevel: name === 'island' ? 6 : name === 'talk' ? 8 : 2,
      bounds,
      accepts: name === 'door' ? ['mat'] : ['rug'],
      label,
      support: null,
    };
  }
  m = ID.desk.exec(id);
  if (m) {
    const k = Number(m[1]);
    if (k >= MAX_DESK_SLOTS) return null;
    return {
      id,
      kind: 'surface',
      minLevel: 2,
      bounds: SURFACE_BOUNDS,
      accepts: DESK_ITEMS,
      label: `Desk ${k + 1}`,
      support: null,
    };
  }
  m = ID.surface.exec(id);
  if (m) {
    const name = m[1] as string;
    if (name === 'coffee') {
      return {
        id,
        kind: 'surface',
        minLevel: 4,
        bounds: COUNTER_BOUNDS,
        accepts: ['appliance'],
        label: 'Coffee station top',
        support: { slot: 'ne.2', role: 'coffee', y: 1.11 },
      };
    }
    return {
      id,
      kind: 'surface',
      minLevel: 2,
      bounds: SURFACE_BOUNDS,
      accepts: name === 'shelf' ? SHELF_ITEMS : TABLE_ITEMS,
      label: name === 'shelf' ? 'Shelf top' : 'Coffee table',
      support: null,
    };
  }
  return null;
}

export function isSlotId(id: unknown): id is string {
  return typeof id === 'string' && slotInfo(id) !== null;
}

/** every slot id there can ever be (the renderer offers the ones a room has space for) */
export function allSlotIds(): string[] {
  const out: string[] = [];
  for (let k = 0; k < WALL_SLOT_COUNT; k++) out.push(`wall.z-${k}`, `wall.x-${k}`);
  for (const z of ZONE_SPOTS) out.push(z.id);
  out.push('rug.lounge', 'rug.island', 'rug.talk', 'rug.door');
  for (let k = 0; k < MAX_DESK_SLOTS; k++) out.push(`surf.desk-${k}`);
  out.push('surf.shelf', 'surf.table', 'surf.coffee');
  for (const t of TOP_SPOTS) out.push(t.id);
  for (let w = 0; w < MAX_SILL_WINDOWS; w++)
    for (let k = 0; k < SILL_SPOTS_PER_WINDOW; k++) out.push(`sill.${w}-${k}`);
  return out;
}

export function openSlots(ids: readonly string[], level: number): string[] {
  return ids.filter((id) => (slotInfo(id)?.minLevel ?? 99) <= level);
}

export const ROLE_CAPS: Readonly<Partial<Record<ItemRole, number>>> = {
  plant: 5,
  smallPlant: 1,
  lamp: 3,
  side: 2,
  chair: 5,
  sofa: 1,
  sofaLong: 1,
  pouf: 2,
  table: 2,
  storage: 10,
  coffee: 1,
  pet: 1,
  aquarium: 1,
  feature: 3,
  petware: 2,
};

export const SIDE_DOOR_WIDTH = 0.92;
export const SIDE_DOOR_HEIGHT = 1.92;
export const SIDE_DOOR_CLEAR = 1.4;
export const SIDE_DOOR_LEVEL = 1;

export interface SideDoorSlot {
  id: 'door.left' | 'door.right';
  side: 'left' | 'right';
  wall: 'x0' | 'z0';
  width: number;
  height: number;
  minLevel: number;
  // How deep the floor in front of it that stays clear reaches, in metres from the wall.
  clearDepth: number;
}

const SIDE_DOORS: readonly SideDoorSlot[] = [
  {
    id: 'door.left',
    side: 'left',
    wall: 'x0',
    width: SIDE_DOOR_WIDTH,
    height: SIDE_DOOR_HEIGHT,
    minLevel: SIDE_DOOR_LEVEL,
    clearDepth: SIDE_DOOR_CLEAR,
  },
  {
    id: 'door.right',
    side: 'right',
    wall: 'z0',
    width: SIDE_DOOR_WIDTH,
    height: SIDE_DOOR_HEIGHT,
    minLevel: SIDE_DOOR_LEVEL,
    clearDepth: SIDE_DOOR_CLEAR,
  },
];

export function sideDoorSlots(level: number): SideDoorSlot[] {
  return SIDE_DOORS.filter((d) => level >= d.minLevel);
}

export const ALL_SIDE_DOORS: readonly SideDoorSlot[] = SIDE_DOORS;

export function plantBudget(level: number): number {
  const at = Math.min(10, Math.max(1, Math.floor(level)));
  if (at < 2) return 0;
  return Math.min(6, 2 + Math.floor((at - 2) / 2));
}

const PLANT_ROLES: readonly ItemRole[] = ['plant', 'smallPlant'];

export function plantSpotCount(ids: readonly string[], level: number): number {
  let n = 0;
  for (const id of openSlots(ids, level)) {
    const info = slotInfo(id);
    if (info?.accepts.some((r) => PLANT_ROLES.includes(r))) n++;
  }
  return n;
}
