import { deskDef, furnitureDef, footprintRect, interactSpot, snapAngle } from './furnitureDefs';
import { rectAround, rotateY } from './footprint';
import { rectsOverlap, type Rect, type Vec2 } from './navGrid';

export { rectAround, rotateY };

export const DESK_TOP_Y = 0.6;
export const DESK_TEMPLATE_CENTER: Vec2 = { x: 0.55, z: 2.2 };
// Desk top size in the template frame (0.9 along x, 1.8 along z), from the desk def's footprint.
export const DESK_SIZE = (() => {
  const def = deskDef('desk');
  const f = def.footprint ?? { w: 0.9, d: 1.8 };
  const r = rectAround(0, 0, f.w, f.d, def.yaw);
  const clean = (v: number): number => Math.round(v * 1e6) / 1e6;
  return { w: clean(r.maxX - r.minX), d: clean(r.maxZ - r.minZ) };
})();

export const DESK_ROTATION = Math.PI;
export const DESK_ROTATION_SIDE = Math.PI / 2;

const MIN_ROOM = 8;
export const MAX_TESTED_AGENTS = 12;
export const LOUNGE_FROM_DESKS = 9;
// Desks in a pod.
export const POD_SIZE = 4;

const CORNER_X0 = 2.8;
/** The top pods' inner corner along z */
const CORNER_Z0 = 3.3;
const ARM_PITCH = 1.9;
// how far an arm of two desks reaches from the corner (a hand's breadth at the corner, then the two
// desks).
const ARM_LEN = 0.05 + ARM_PITCH + DESK_SIZE.d;
const CHAIR_BACK = 1.4;
const POD_AISLE = 1.6;
// Corner to corner, side by side.
const POD_PITCH = ARM_LEN + POD_AISLE + CHAIR_BACK;
const COMMONS = (ARM_LEN + 0.15) / 2;
/** How far past the middle of the first pod's commons (toward its open corner) the globe stands */
const GLOBE_OUT = 0.65;
const GLOBE_OUT_TWO = 0.15;
const END_CAP_GAP = 0.8;
const POD_ORDER: readonly (readonly ['A' | 'B', number])[][] = [
  [
    ['B', 0],
    ['B', 1],
    ['A', 0],
    ['A', 1],
  ],
  [
    ['A', 0],
    ['B', 0],
    ['A', 1],
    ['B', 1],
  ],
  [
    ['A', 0],
    ['B', 0],
    ['B', 1],
    ['A', 1],
  ],
];

export const POD_TABLE_LAMP: Vec2 = { x: -0.32, z: -0.08 };

/** z of the lounge's coffee stool (in front of the counter, beside the standing spot) */
const COFFEE_STOOL_Z = 1.15;
const COFFEE_STOOL_DX = 0.6;

export interface Placement extends Vec2 {
  yaw: number;
}

export type LoungeKind = 'sofa' | 'beanbag' | 'coffee' | 'window';

export interface LoungeSpot {
  index: number;
  kind: LoungeKind;
  seat: Placement;
  approach: Placement;
}

export interface DeskSlot {
  index: number;
  column: number;
  // Its place in the pod, in the order the pod fills (POD_ORDER).
  row: number;
  center: Vec2;
  rotation: number;
  // Desk-group transform for a desk modelled in template coordinates (see file header).
  transform: { x: number; z: number; yaw: number };
  // On the chair, facing the monitor. Inside the desk's inflated footprint, so not walkable.
  seat: Placement;
  approach: Placement;
  /** Where a subagent mini steps out from the desk */
  deskPop: Placement;
  /** Nameplate position on the desk's front edge (y is height above the floor) */
  nameplate: { x: number; y: number; z: number };
  footprint: Rect;
  /** Set when this is a lounge place dressed as a desk (loungeSlot): what the character sits on */
  lounge?: LoungeKind;
}

export type FurnitureKind =
  | 'whiteboard'
  | 'filingCabinet'
  | 'inbox'
  | 'globe'
  | 'rug'
  | 'plant'
  | 'reviewDesk'
  | 'coffeeCounter'
  | 'coffeeStool'
  | 'sofa'
  | 'beanbag'
  | 'windowSeat'
  | 'coffeeTable'
  | 'box'
  | 'shelf'
  | 'guardPost'
  | 'coatRack'
  | 'floorLamp'
  | 'bin'
  | 'corkboard'
  | 'clock'
  | 'wallArt'
  | 'mailSlot';

export interface FurnitureItem {
  id: string;
  kind: FurnitureKind;
  position: Vec2;
  yaw: number;
  scale: number;
  y?: number;
  variant?: number;
  radius?: number;
  // A pod's area rug: its size about `position` (w along x, d along z).
  extent?: { w: number; d: number };
  // Floor area that blocks walking, or null for things you can walk over (the rug).
  footprint: Rect | null;
}

export interface OfficeLayout {
  agentCount: number;
  /** Floor extent along x (0..width) */
  width: number;
  depth: number;
  baseWidth: number;
  baseDepth: number;
  grow: { x: number; z: number };
  slots: DeskSlot[];
  furniture: FurnitureItem[];
  waypoints: {
    globe: Placement;
    whiteboard: Placement;
    filingCabinet: Placement;
    inbox: Placement;
    coffee: Placement;
    /** Where an agent stands at the review desk (reserved for the review feature) */
    review: Placement;
    guard: Placement;
    mail: Placement;
  };
  windows: number[];
  sideDoors: readonly DoorOpening[];
  // The door in the z = 0 wall: centre x and width.
  door: { x: number; w: number };
  ownerSpot: { seat: Placement; approach: Placement };
  lounge: LoungeSpot[];
  // Free spots where subagent minis work.
  workSpots: Placement[];
  // Every blocking footprint (desks and furniture) for the nav grid.
  obstacles: Rect[];
}

const place = (x: number, z: number, yaw: number): Placement => ({ x, z, yaw });
const clean = (v: number): number => Math.round(v * 1e6) / 1e6;

function makeSlot(
  index: number,
  pod: number,
  row: number,
  rotation: number,
  center: Vec2,
): DeskSlot {
  // Offsets are given in the template frame relative to the desk centre, then rotated and moved.
  const at = (dx: number, dz: number): Vec2 => {
    const r = rotateY(dx, dz, rotation);
    return { x: clean(center.x + r.x), z: clean(center.z + r.z) };
  };
  const seat = at(0.65, 0);
  const approach = at(1.15, 0);
  const pop = at(0.6, -1.0);
  const plate = at(0.4, -0.48);
  const origin = rotateY(DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z, rotation);
  return {
    index,
    column: pod,
    row,
    center,
    rotation,
    transform: { x: clean(center.x - origin.x), z: clean(center.z - origin.z), yaw: rotation },
    seat: place(seat.x, seat.z, -Math.PI / 2 + rotation),
    approach: place(approach.x, approach.z, -Math.PI / 2 + rotation),
    deskPop: place(pop.x, pop.z, Math.PI / 2 + rotation),
    nameplate: { x: plate.x, y: DESK_TOP_Y + 0.055, z: plate.z },
    footprint: rectAround(center.x, center.z, DESK_SIZE.w, DESK_SIZE.d, rotation),
  };
}

function podDesk(
  index: number,
  pod: number,
  row: number,
  corner: Vec2,
  which?: readonly ['A' | 'B', number],
): DeskSlot {
  const [arm, k] = which ?? POD_ORDER[pod]?.[row] ?? ['A', 0];
  const along = 0.05 + DESK_SIZE.d / 2 + k * ARM_PITCH;
  if (arm === 'A')
    return makeSlot(index, pod, row, DESK_ROTATION, {
      x: clean(corner.x - DESK_SIZE.w / 2),
      z: clean(corner.z + along),
    });
  return makeSlot(index, pod, row, DESK_ROTATION_SIDE, {
    x: clean(corner.x + along),
    z: clean(corner.z - DESK_SIZE.w / 2),
  });
}

export function chairLane(s: Pick<DeskSlot, 'seat' | 'approach' | 'footprint'>): Rect {
  const alongZ = Math.abs(s.approach.x - s.seat.x) > Math.abs(s.approach.z - s.seat.z);
  if (alongZ) {
    const far = s.approach.x - 0.5;
    return {
      minX: far < 1.0 ? 0 : far,
      maxX: s.seat.x + 0.5,
      minZ: s.footprint.minZ - 0.4,
      maxZ: s.footprint.maxZ + 0.4,
    };
  }
  const far = s.approach.z - 0.5;
  return {
    minX: s.footprint.minX - 0.4,
    maxX: s.footprint.maxX + 0.4,
    minZ: far < 1.0 ? 0 : far,
    maxZ: s.seat.z + 0.5,
  };
}

export function windowCenters(depth: number): number[] {
  const out: number[] = [];
  for (let z = depth - 2.4; z - 0.7 >= 0.9; z -= 4.4) out.push(z);
  return out.reverse();
}

const DOOR_X = 1.31;
// The mail slot on the z = 0 wall, left of the door: its x and the height of the slot.
export const MAIL_X = 0.42;
export const MAIL_Y = 1.1;
const DOOR_WIDTH = 0.92;

function furniture(
  id: string,
  kind: FurnitureKind,
  role: string,
  x: number,
  z: number,
  extra: { radius?: number; scale?: number; yaw?: number; y?: number; variant?: number } = {},
): FurnitureItem {
  const def = furnitureDef(role);
  const scale = extra.scale ?? 1;
  const yaw = extra.yaw ?? 0;
  return {
    id,
    kind,
    position: { x: clean(x), z: clean(z) },
    yaw,
    scale,
    y: extra.y,
    variant: extra.variant,
    radius: extra.radius,
    footprint: footprintRect(def, clean(x), clean(z), yaw, scale),
  };
}

function blocker(
  id: string,
  kind: FurnitureKind,
  x: number,
  z: number,
  w: number,
  d: number,
): FurnitureItem {
  return {
    id,
    kind,
    position: { x, z },
    yaw: 0,
    scale: 1,
    footprint: rectAround(x, z, w, d),
  };
}

function decor(
  id: string,
  kind: FurnitureKind,
  x: number,
  z: number,
  extra: {
    yaw?: number;
    y?: number;
    variant?: number;
    scale?: number;
    radius?: number;
    extent?: { w: number; d: number };
  } = {},
): FurnitureItem {
  return {
    id,
    kind,
    position: { x: clean(x), z: clean(z) },
    yaw: extra.yaw ?? 0,
    scale: extra.scale ?? 1,
    y: extra.y,
    variant: extra.variant,
    radius: extra.radius,
    ...(extra.extent ? { extent: extra.extent } : {}),
    footprint: null,
  };
}

const RUG_RADIUS = 1.7;
const rug = (id: string, x: number, z: number, radius: number): FurnitureItem =>
  decor(id, 'rug', x, z, { scale: clean(radius / RUG_RADIUS), radius });

export const POD_RUG_TUCK = 0.32;
/** How far short of the arms' far ends the area rug stops on its two open sides */
const POD_RUG_INSET = 0.4;

function podRug(id: string, corner: Vec2): FurnitureItem {
  const size = clean(ARM_LEN - POD_RUG_INSET + POD_RUG_TUCK);
  const min = { x: corner.x - POD_RUG_TUCK, z: corner.z - POD_RUG_TUCK };
  return decor(id, 'rug', min.x + size / 2, min.z + size / 2, {
    radius: clean(size / 2),
    extent: { w: size, d: size },
  });
}

interface Corner {
  id: string;
  yaws: readonly number[];
  build: (x: number, z: number, yaw: number) => FurnitureItem[];
}

const at = (x: number, z: number, yaw: number, dx: number, dz: number): Vec2 => {
  const r = rotateY(dx, dz, yaw);
  return { x: x + r.x, z: z + r.z };
};

const MAIL_CORNER: Corner = {
  id: 'mail',
  yaws: [0, Math.PI / 2],
  build: (x, z, yaw) => {
    const p = (dx: number, dz: number): Vec2 => at(x, z, yaw, dx, dz);
    const review = p(-1.1, 0);
    const inbox = p(1.1, 0);
    const rugAt = p(0, 0.35);
    const box = p(2.4, 0.1);
    return [
      furniture('review-desk', 'reviewDesk', 'reviewDesk', review.x, review.z, { yaw }),
      furniture('inbox', 'inbox', 'inbox', inbox.x, inbox.z, { yaw }),
      decor('mail-rug', 'rug', rugAt.x, rugAt.z, { variant: 1, yaw }),
      furniture('box', 'box', 'box', box.x, box.z, { yaw }),
    ];
  },
};

const NOOK_CORNER: Corner = {
  id: 'nook',
  yaws: [0],
  build: (x, z) => [
    furniture('sofa', 'sofa', 'sofa', x, z, { yaw: Math.PI }),
    decor('pillow-1', 'sofa', x - 0.5, z - 0.05, { yaw: Math.PI, y: 0.36, variant: 1 }),
    decor('pillow-2', 'sofa', x + 0.5, z - 0.05, { yaw: Math.PI, y: 0.36, variant: 2 }),
    furniture('coffee-table', 'coffeeTable', 'coffeeTable', x, z - 1.0),
    furniture('beanbag', 'beanbag', 'beanbag', x + 1.05, z - 0.75, { yaw: Math.PI / 4 }),
    // a low floor lamp against the end of the sofa (under 1.1 tall
    furniture('nook-lamp', 'floorLamp', 'floorLamp', x + 0.95, z + 0.1, { scale: 0.8 }),
  ],
};

const COFFEE_CORNER: Corner = {
  id: 'coffee',
  yaws: [0],
  build: (x, z) => [
    furniture('coffee-counter', 'coffeeCounter', 'coffeeCounter', x, z),
    furniture('coffee-stool', 'coffeeStool', 'coffeeStool', x - 0.45, z + 0.7),
    furniture('bin', 'bin', 'bin', x + 0.75, z),
    furniture('floor-lamp', 'floorLamp', 'floorLamp', x + 0.85, z - 0.85),
  ],
};

const LOUNGE_CORNER: Corner = {
  id: 'lounge',
  yaws: [0],
  build: (x, z) => [
    furniture('sofa', 'sofa', 'sofa', x, z + 0.95, { yaw: Math.PI }),
    decor('pillow-1', 'sofa', x - 0.5, z + 0.9, { yaw: Math.PI, y: 0.36, variant: 1 }),
    decor('pillow-2', 'sofa', x + 0.5, z + 0.9, { yaw: Math.PI, y: 0.36, variant: 2 }),
    furniture('coffee-table', 'coffeeTable', 'coffeeTable', x, z),
    furniture('lounge-sofa', 'sofa', 'sofa', x, z - 0.95, { yaw: 0 }),
    decor('pillow-lounge', 'sofa', x + 0.55, z - 1.0, { yaw: 0, y: 0.36, variant: 1 }),
    furniture('beanbag', 'beanbag', 'beanbag', x + 1.55, z + 0.7, { yaw: Math.PI / 4 }),
    furniture('lounge-beanbag', 'beanbag', 'beanbag', x + 1.5, z - 0.95, { yaw: Math.PI / 4 }),
    furniture('nook-lamp', 'floorLamp', 'floorLamp', x - 1.3, z + 0.95, { scale: 0.8 }),
  ],
};
const LOUNGE_SOFA_APPROACH: Vec2 = { x: -1.25, z: 0.35 };

const READING_CORNER = (k: number): Corner => ({
  id: `reading-${k}`,
  yaws: [0, Math.PI / 2],
  build: (x, z, yaw) => {
    const p = (dx: number, dz: number): Vec2 => at(x, z, yaw, dx, dz);
    const shelf = p(0, 0);
    const big = p(-0.8, 0.05);
    const small = p(0.75, 0.1);
    const rugAt = p(0, 1.15);
    const bag = p(0.25, 1.2);
    return [
      furniture(`reading-shelf-${k}`, 'shelf', 'shelf', shelf.x, shelf.z, { yaw }),
      furniture(`reading-plant-${k}`, 'plant', 'plant', big.x, big.z, {
        radius: 0.26,
        scale: 1.3,
        variant: k % 4,
      }),
      furniture(`reading-lamp-${k}`, 'floorLamp', 'floorLamp', small.x, small.z, { scale: 0.8 }),
      rug(`reading-rug-${k}`, rugAt.x, rugAt.z, 0.85),
      furniture(`reading-bag-${k}`, 'beanbag', 'beanbag', bag.x, bag.z, { yaw: Math.PI / 4 }),
    ];
  },
});

const MEETING_CORNER: Corner = {
  id: 'meeting',
  yaws: [0],
  build: (x, z) => [
    furniture('globe', 'globe', 'globe', x, z, { radius: 0.25 }),
    rug('rug', x, z + 0.3, 1.7),
  ],
};

// The floor a placed piece takes, for the shared corners' spacing (rugs count: nothing else is put
// on them).
function itemRect(f: FurnitureItem): Rect | null {
  if (f.footprint) return f.footprint;
  if (f.kind !== 'rug') return null;
  if (f.variant === 1) return rectAround(f.position.x, f.position.z, 4.0, 1.8, f.yaw);
  if (f.extent) return rectAround(f.position.x, f.position.z, f.extent.w, f.extent.d);
  const r = f.radius ?? RUG_RADIUS;
  return {
    minX: f.position.x - r,
    maxX: f.position.x + r,
    minZ: f.position.z - r,
    maxZ: f.position.z + r,
  };
}

const ROLE_OF: Partial<Record<FurnitureKind, string>> = {
  inbox: 'inbox',
  reviewDesk: 'reviewDesk',
  coffeeCounter: 'coffeeCounter',
  globe: 'globe',
};

function cornerBody(items: readonly FurnitureItem[]): Rect {
  const rects: Rect[] = [];
  for (const f of items) {
    const r = itemRect(f);
    if (r) rects.push(r);
    const role = ROLE_OF[f.kind];
    const s = role ? interactSpot(furnitureDef(role), f.position.x, f.position.z, f.yaw) : null;
    if (s) rects.push({ minX: s.x - 0.35, maxX: s.x + 0.35, minZ: s.z - 0.35, maxZ: s.z + 0.35 });
    if (f.kind === 'sofa' && f.footprint) {
      // a sofa is sat on from the side it faces
      const front = at(f.position.x, f.position.z, f.yaw, 0, 0.95);
      rects.push({
        minX: front.x - 0.6,
        maxX: front.x + 0.6,
        minZ: front.z - 0.35,
        maxZ: front.z + 0.35,
      });
    }
    if (f.kind === 'beanbag') {
      const front = at(f.position.x, f.position.z, f.yaw, 0, 1.0);
      rects.push({
        minX: front.x - 0.35,
        maxX: front.x + 0.35,
        minZ: front.z - 0.35,
        maxZ: front.z + 0.35,
      });
    }
  }
  return rects.reduce((a, b) => ({
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minZ: Math.min(a.minZ, b.minZ),
    maxZ: Math.max(a.maxZ, b.maxZ),
  }));
}

function gap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return Math.hypot(dx, dz);
}

const shift = (r: Rect, x: number, z: number): Rect => ({
  minX: r.minX + x,
  maxX: r.maxX + x,
  minZ: r.minZ + z,
  maxZ: r.maxZ + z,
});

const CORNER_STEP = 0.25;

function placeCorner(
  corner: Corner,
  width: number,
  depth: number,
  taken: readonly Rect[],
  mode: 'spread' | 'pack',
  clear: number,
  minScore = -Infinity,
): FurnitureItem[] | null {
  let best: { score: number; items: FurnitureItem[] } | null = null;
  // (packing searches finer: a tight room may have only a few centimetres to spare)
  const step = mode === 'pack' ? CORNER_STEP / 5 : CORNER_STEP;
  for (const yaw of corner.yaws) {
    const local = cornerBody(corner.build(0, 0, yaw));
    for (let iz = 0; iz * step <= depth + 1e-9; iz++) {
      for (let ix = 0; ix * step <= width + 1e-9; ix++) {
        const x = ix * step;
        const z = iz * step;
        const body = shift(local, x, z);
        // (the front edges are open floor, no wall: a corner may come close to them)
        if (
          body.minX < 0.3 ||
          body.minZ < 0.3 ||
          body.maxX > width - 0.15 ||
          body.maxZ > depth - 0.15
        )
          continue;
        // (the open front edges count half: a corner may stand nearer them than to a wall or a pod)
        let score = Math.min(
          body.minX,
          body.minZ,
          2 * (width - body.maxX),
          2 * (depth - body.maxZ),
        );
        let ok = true;
        for (const t of taken) {
          const g = gap(body, t);
          if (g < clear - 1e-9) {
            ok = false;
            break;
          }
          score = Math.min(score, g);
        }
        if (!ok || score < minScore) continue;
        if (mode === 'pack') score = -Math.round(body.maxZ * 100) * 1000 - body.maxX;
        if (!best || score > best.score + 1e-6)
          best = { score, items: corner.build(clean(x), clean(z), yaw) };
      }
    }
  }
  return best ? best.items : null;
}

const CORNER_TRIES: readonly ['spread' | 'pack', number][] = [
  ['spread', 1.1],
  ['spread', 0.85],
  ['pack', 1.1],
  ['pack', 0.85],
  ['spread', 0.6],
  ['pack', 0.6],
];
function placeCorners(
  list: readonly Corner[],
  width: number,
  depth: number,
  taken: readonly Rect[],
): { items: FurnitureItem[]; bodies: Rect[] } {
  for (const [mode, clear] of CORNER_TRIES) {
    const items: FurnitureItem[] = [];
    const bodies: Rect[] = [];
    let ok = true;
    for (const corner of list) {
      const placed = placeCorner(corner, width, depth, [...taken, ...bodies], mode, clear);
      if (!placed) {
        ok = false;
        break;
      }
      items.push(...placed);
      bodies.push(cornerBody(placed));
    }
    if (ok) return { items, bodies };
  }
  throw new Error(`no room for the shared corners (${width} x ${depth})`);
}

function fixedCorners(list: readonly FurnitureItem[][]): {
  items: FurnitureItem[];
  bodies: Rect[];
} {
  return { items: list.flat(), bodies: list.map((c) => cornerBody(c)) };
}

const READING_CORNERS_MAX = 2;
const READING_ROOM = 1.4;

// The most metres a room grows in each direction (room level 10 grows five).
export const MAX_GROW = 5;

export interface LayoutOptions {
  grow?: { x: number; z: number };
  doorBay?: boolean;
}

export const DOOR_BAY = 1.4;

/** A side door that is built in this layout */
export interface DoorOpening {
  side: 'left' | 'right';
  wall: 'z0' | 'x0';
  from: number;
  to: number;
  signWidth: number;
}

const clampGrow = (v: number | undefined): number =>
  Number.isFinite(v) ? Math.min(MAX_GROW, Math.max(0, Math.round(v as number))) : 0;

/** The room before it grows, for this many desks: as big as its pods and the shared corners need */
function baseRoom(n: number): { width: number; depth: number } {
  if (n <= 1) return { width: MIN_ROOM, depth: MIN_ROOM };
  if (n < POD_SIZE) return { width: 12, depth: 8 };
  if (n === POD_SIZE) return { width: 11.5, depth: 11.5 };
  if (n <= 2 * POD_SIZE) return { width: 14, depth: 12.5 };
  return { width: 14, depth: 15.5 };
}

const POD1_STAGGER = 1.0;

const SNUG_CORNER: Vec2 = { x: CORNER_X0, z: 1.25 };

function onNavGrid(v: number, down = false): number {
  const k = (v - CORNER_GRID) / 0.25;
  return clean(CORNER_GRID + (down ? Math.floor(k + 1e-9) : Math.round(k)) * 0.25);
}
const CORNER_GRID = 0.05;

function podCorners(pods: number, base: { width: number }, grow: { x: number; z: number }): Vec2[] {
  if (pods === 0) return [];
  const out: Vec2[] = [{ x: CORNER_X0, z: CORNER_Z0 }];
  if (pods >= 2) {
    // (the first metre of growth leaves the second pod where it is
    let x = CORNER_X0 + POD_PITCH + 0.6 * Math.max(0, grow.x - 1);
    const z = CORNER_Z0 + POD1_STAGGER + (pods === 2 ? 0.9 : 0.35) * grow.z;
    const loft = grow.x >= 4 && grow.z >= 4;
    if (loft && z - CHAIR_BACK - 0.7 < 5.8)
      x = Math.min(x, onNavGrid(base.width + 0.8 - ARM_LEN - 0.1, true));
    out.push({ x: onNavGrid(x), z: onNavGrid(z) });
  }
  if (pods >= 3)
    out.push({
      x: onNavGrid(CORNER_X0 + 0.45 * grow.x),
      z: onNavGrid(CORNER_Z0 + POD_PITCH + 0.6 * grow.z),
    });
  return out;
}

export function layoutOffice(agentCount: number, options: LayoutOptions = {}): OfficeLayout {
  const n = Math.min(MAX_TESTED_AGENTS, Math.max(0, Math.floor(agentCount)));
  const grow = { x: clampGrow(options.grow?.x), z: clampGrow(options.grow?.z) };
  // (the one-desk room is the old snug office
  const pods = n === 1 ? 0 : Math.ceil(n / POD_SIZE);
  const hasLounge = n >= LOUNGE_FROM_DESKS;
  const base = baseRoom(n);
  // a room of up to one desk with a right-hand door
  const bay = options.doorBay === true && n <= 1 ? DOOR_BAY : 0;
  const baseWidth = base.width + bay;
  const baseDepth = base.depth;
  const width = baseWidth + grow.x;
  const depth = baseDepth + grow.z;
  const windows = windowCenters(baseDepth);

  const corners = podCorners(pods, base, grow);
  const slots: DeskSlot[] = [];
  if (n === 1) slots.push(podDesk(0, 0, 0, SNUG_CORNER, ['A', 0]));
  else
    for (let i = 0; i < n; i++) {
      const pod = Math.floor(i / POD_SIZE);
      slots.push(podDesk(i, pod, i % POD_SIZE, corners[pod] as Vec2));
    }

  const items: FurnitureItem[] = [];
  const c0 = corners[0] as Vec2;
  // (the things on the door wall stand where the second pod is in a room that has not grown
  const w1 = podCorners(pods, base, { x: 0, z: 0 })[1];

  const boardX = pods >= 1 ? c0.x + COMMONS : 4.5;
  items.push(furniture('whiteboard', 'whiteboard', 'whiteboard', boardX, 0.03));
  items.push(furniture('filing-cabinet', 'filingCabinet', 'filingCabinet', baseWidth - 1.0, 0.35));
  items.push(furniture('shelf-cabinet', 'shelf', 'shelf', baseWidth - 1.9, 0.3));
  items.push(blocker('guard-post', 'guardPost', 1.98, 0.3, 0.34, 0.28));
  items.push(furniture('coat-rack', 'coatRack', 'coatRack', 2.6, 0.32));
  items.push(decor('clock', 'clock', boardX, 0.03, { y: 2.42 }));
  items.push(decor('corkboard', 'corkboard', w1 ? w1.x + COMMONS : 2.7, 0.03, { y: 1.5 }));
  items.push(decor('art-1', 'wallArt', 2.05, 0.03, { y: 1.55, variant: 0 }));
  items.push(decor('art-2', 'wallArt', DOOR_X, 0.03, { y: 2.32, variant: 1 }));
  // the mail slot: where a Room handoff's folder goes in and comes out (left of the door).
  items.push(decor('mail-slot', 'mailSlot', MAIL_X, 0.03, { y: MAIL_Y }));

  let counterX: number | null = null;
  if (pods === 1) {
    // (clear of the end of the north arm by more than a passage: the way east from the commons runs
    // between them)
    const at =
      n < POD_SIZE
        ? { x: c0.x + ARM_LEN + 1.0, z: c0.z - 0.7 }
        : { x: c0.x + ARM_LEN + 1.5, z: c0.z + 1.2 };
    items.push(...COFFEE_CORNER.build(at.x, at.z, 0));
  }
  if (pods >= 2) {
    counterX = clean((c0.x + ARM_LEN + (w1 as Vec2).x - CHAIR_BACK) / 2);
    items.push(furniture('coffee-counter', 'coffeeCounter', 'coffeeCounter', counterX, 0.3));
    items.push(furniture('bin', 'bin', 'bin', counterX + 0.75, 0.3));
    if (hasLounge)
      items.push(
        furniture(
          'coffee-stool',
          'coffeeStool',
          'coffeeStool',
          counterX - COFFEE_STOOL_DX,
          COFFEE_STOOL_Z,
        ),
      );
  }

  const plants: [string, number, number, number, number][] = [['plant-tall', 0.42, 0.42, 1.25, 2]];
  if (pods <= 2) plants.push(['plant-1', 0.55, baseDepth - 0.7, 1, 0]);
  if (pods === 0) plants.push(['plant-2', baseWidth - 0.35, 0.5, 0.8, 1]);
  for (const [id, x, z, scale, variant] of plants) {
    items.push(furniture(id, 'plant', 'plant', x, z, { radius: 0.2 * scale, scale, variant }));
  }

  corners.forEach((c, p) => {
    items.push(
      furniture(`pod-plant-${p}`, 'plant', 'plant', c.x - DESK_SIZE.w / 2, c.z - DESK_SIZE.w / 2, {
        radius: 0.24,
        scale: 1.2,
        variant: (p + 2) % 4,
      }),
    );
    const mid = { x: c.x + COMMONS, z: c.z + COMMONS };
    if (p === 0) {
      const out = n <= 2 ? GLOBE_OUT_TWO : GLOBE_OUT;
      items.push(furniture('globe', 'globe', 'globe', mid.x + out, mid.z + out, { radius: 0.25 }));
      items.push(podRug('rug', c));
    } else {
      items.push(podRug(`pod-rug-${p}`, c));
      items.push(
        furniture(`pod-table-${p}`, 'coffeeTable', 'coffeeTable', mid.x, mid.z, {
          yaw: Math.PI / 4,
        }),
      );
    }
  });

  corners.forEach((c, p) => {
    const ends = slots
      .filter((s) => s.column === p && s.rotation !== DESK_ROTATION)
      .map((s) => s.center.x + DESK_SIZE.d / 2);
    if (ends.length === 0) return;
    const end = Math.max(...ends);
    if (width - end > END_CAP_GAP) return;
    items.push(
      furniture(`arm-shelf-${p}`, 'shelf', 'shelf', end + 0.27, c.z - DESK_SIZE.w / 2, {
        yaw: Math.PI / 2,
      }),
    );
  });

  // A picture above each west-arm desk of the first pod (not beside a window
  slots.forEach((slot, i) => {
    if (slot.rotation !== DESK_ROTATION || slot.column !== 0) return;
    const z = slot.center.z;
    if (windows.some((w) => Math.abs(w - z) < 1.45)) return;
    items.push(
      decor(`art-desk-${i}`, 'wallArt', 0.03, z, { yaw: Math.PI / 2, y: 1.72, variant: i }),
    );
  });

  if (n <= 1 && windows.length > 0) {
    const free = windows.find((w) => slots.every((s) => Math.abs(s.seat.z - w) > 1.6));
    if (free !== undefined)
      items.push(furniture('shelf-window', 'shelf', 'shelf', 0.3, free, { yaw: Math.PI / 2 }));
  }

  // The full room's lounge needs a seat under a window
  let seatAt: Vec2 | null = null;
  if (hasLounge) {
    // (between where the pods stand in a room that has not grown
    const c2 = podCorners(pods, base, { x: 0, z: 0 })[2] as Vec2;
    const from = c0.z + ARM_LEN + 0.6;
    const to = c2.z - CHAIR_BACK - 0.6;
    const w = windows.find((z) => z >= from && z <= to);
    seatAt = { x: 0.3, z: clean(w ?? (from + to) / 2) };
    items.push(
      furniture('window-seat', 'windowSeat', 'benchCushion', seatAt.x, seatAt.z, {
        yaw: Math.PI / 2,
      }),
    );
  }

  // The shared corners go where the floor is emptiest
  const taken: Rect[] = [];
  for (const c of corners) {
    const reach = n === 1 ? COMMONS + 1.45 : ARM_LEN + 0.1;
    taken.push({
      minX: Math.max(0, c.x - CHAIR_BACK - 0.7),
      maxX: c.x + reach,
      minZ: Math.max(0, c.z - CHAIR_BACK - 0.7),
      maxZ: c.z + reach,
    });
  }
  taken.push({ minX: 0, maxX: width, minZ: 0, maxZ: 1.9 });
  taken.push({ minX: 0, maxX: 1.5, minZ: 0, maxZ: depth });
  if (grow.x >= 4 && grow.z >= 4)
    taken.push({ minX: base.width + 0.9, maxX: base.width + 4.1, minZ: 2.4, maxZ: 5.7 });
  if (grow.z > 0) {
    taken.push({ minX: 0.9, maxX: 4.3, minZ: baseDepth + 1.0, maxZ: baseDepth + 2.4 });
    taken.push({ minX: 4.5, maxX: 8.4, minZ: baseDepth + 2.2, maxZ: baseDepth + 3.9 });
  }
  if (grow.x > 0 && grow.z > 0)
    taken.push({
      minX: baseWidth - 0.1,
      maxX: baseWidth + 3.9,
      minZ: baseDepth,
      maxZ: baseDepth + 3.7,
    });
  for (const f of items) {
    const r = itemRect(f);
    if (r && f.kind !== 'rug') taken.push(r);
  }
  const placedShared =
    pods === 0
      ? fixedCorners([
          MEETING_CORNER.build(3.7, 3.3, 0),
          MAIL_CORNER.build(5.1, 5.8, 0),
          NOOK_CORNER.build(1.95, baseDepth - 0.8, 0),
          COFFEE_CORNER.build(baseWidth - 1.2, 2.3, 0),
        ])
      : n < POD_SIZE
        ? fixedCorners([
            MAIL_CORNER.build(c0.x + 6.6, baseDepth - 2.2, 0),
            NOOK_CORNER.build(1.95, baseDepth - 0.8, 0),
          ])
        : placeCorners([MAIL_CORNER, hasLounge ? LOUNGE_CORNER : NOOK_CORNER], width, depth, taken);
  items.push(...placedShared.items);
  const filled = [...taken, ...placedShared.bodies];
  for (let k = 0; k < READING_CORNERS_MAX; k++) {
    const reading = placeCorner(
      READING_CORNER(k),
      width,
      depth,
      filled,
      'spread',
      1.2,
      READING_ROOM,
    );
    if (!reading) break;
    items.push(...reading);
    filled.push(cornerBody(reading));
  }

  const itemAt = (id: string): Vec2 => {
    const f = items.find((it) => it.id === id);
    if (!f) throw new Error(`no ${id}`);
    return f.position;
  };

  // The lounge of a full room (nine desks or more)
  let lounge: LoungeSpot[] = [];
  if (hasLounge && seatAt && counterX !== null) {
    const sofaAt = itemAt('lounge-sofa');
    const bagAt = itemAt('lounge-beanbag');
    const stoolAt = { x: counterX - COFFEE_STOOL_DX, z: COFFEE_STOOL_Z };
    const facing = Math.PI / 4;
    lounge = [
      {
        index: 0,
        kind: 'sofa',
        seat: place(clean(sofaAt.x - 0.29), clean(sofaAt.z + 0.03), 0),
        approach: place(
          clean(sofaAt.x + LOUNGE_SOFA_APPROACH.x),
          clean(sofaAt.z + LOUNGE_SOFA_APPROACH.z),
          Math.PI / 2,
        ),
      },
      {
        index: 1,
        kind: 'beanbag',
        seat: place(bagAt.x, bagAt.z, facing),
        approach: place(
          clean(bagAt.x + Math.sin(facing) * 1.0),
          clean(bagAt.z + Math.cos(facing) * 1.0),
          facing + Math.PI,
        ),
      },
      {
        index: 2,
        kind: 'coffee',
        seat: place(clean(stoolAt.x), stoolAt.z, facing),
        approach: place(clean(stoolAt.x + 0.1), clean(stoolAt.z + 0.75), Math.PI),
      },
      {
        index: 3,
        kind: 'window',
        seat: place(seatAt.x, seatAt.z, Math.PI / 2),
        approach: place(clean(seatAt.x + 0.8), seatAt.z, -Math.PI / 2),
      },
    ];
  }

  const workSpots: Placement[] = [];
  corners.forEach((c, p) => {
    workSpots.push(
      place(clean(c.x + 0.8), clean(c.z + 0.8), 0.6 + p * 0.1),
      place(clean(c.x + ARM_LEN - 0.65), clean(c.z + 0.85), 0.4),
      place(clean(c.x + 0.85), clean(c.z + ARM_LEN - 0.65), 0.8),
    );
  });
  if (corners.length === 0)
    workSpots.push(place(2.6, 0.9, 0.6), place(3.4, 1.35, 0.4), place(2.2, 3.9, 0.8));

  const obstacles: Rect[] = [
    ...slots.map((s) => s.footprint),
    ...items.flatMap((f) => (f.footprint ? [f.footprint] : [])),
  ];

  const spot = (role: string, id: string): Placement => {
    const item = items.find((f) => f.id === id);
    const s = item
      ? interactSpot(furnitureDef(role), item.position.x, item.position.z, item.yaw)
      : null;
    if (!s) throw new Error(`no interact spot for ${role}`);
    return place(clean(s.x), clean(s.z), snapAngle(s.yaw));
  };

  // The user's beanbag, beside the nook's table, turned toward the camera
  const beanbagYaw = Math.PI / 4;
  const beanbagAt = itemAt('beanbag');

  return {
    agentCount: n,
    width,
    depth,
    baseWidth,
    baseDepth,
    grow,
    slots,
    furniture: items,
    waypoints: {
      globe: spot('globe', 'globe'),
      whiteboard: spot('whiteboard', 'whiteboard'),
      filingCabinet: spot('filingCabinet', 'filing-cabinet'),
      inbox: spot('inbox', 'inbox'),
      coffee: spot('coffeeCounter', 'coffee-counter'),
      review: spot('reviewDesk', 'review-desk'),
      guard: place(DOOR_X, 0.8, 0),
      mail: place(MAIL_X, 0.78, Math.PI),
    },
    windows,
    sideDoors: [],
    door: { x: DOOR_X, w: DOOR_WIDTH },
    ownerSpot: {
      seat: place(beanbagAt.x, beanbagAt.z, beanbagYaw),
      approach: place(
        clean(beanbagAt.x + Math.sin(beanbagYaw) * 1.0),
        clean(beanbagAt.z + Math.cos(beanbagYaw) * 1.0),
        beanbagYaw + Math.PI,
      ),
    },
    lounge,
    workSpots,
    obstacles,
  };
}

export function loungeSlot(spot: LoungeSpot): DeskSlot {
  const { seat, approach } = spot;
  return {
    index: -1 - spot.index,
    column: -1,
    row: -1,
    center: { x: seat.x, z: seat.z },
    rotation: 0,
    transform: { x: 0, z: 0, yaw: 0 },
    seat,
    approach,
    deskPop: approach,
    nameplate: { x: seat.x, y: 0, z: seat.z },
    footprint: { minX: seat.x, maxX: seat.x, minZ: seat.z, maxZ: seat.z },
    lounge: spot.kind,
  };
}

export function ungrownLayout(layout: OfficeLayout): OfficeLayout {
  const n = layout.agentCount;
  const doorBay = n <= 1 && Math.abs(layout.baseWidth - baseRoom(n).width) > 1e-6;
  return layoutOffice(n, { doorBay });
}

export function findOverlaps(layout: OfficeLayout): [number, number][] {
  const out: [number, number][] = [];
  const o = layout.obstacles;
  for (let i = 0; i < o.length; i++) {
    for (let j = i + 1; j < o.length; j++) if (rectsOverlap(o[i], o[j])) out.push([i, j]);
  }
  return out;
}
