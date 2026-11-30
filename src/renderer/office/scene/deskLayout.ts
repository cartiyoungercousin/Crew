import { deskDef, furnitureDef, footprintRect, interactSpot, snapAngle } from './furnitureDefs';
import { rectAround, rotateY } from './footprint';
import { rectsOverlap, type Rect, type Vec2 } from './navGrid';

export { rectAround, rotateY };

export const DESK_TOP_Y = 0.6;
// Where buildDesk() puts the desk centre (the one-agent layout).
export const DESK_TEMPLATE_CENTER: Vec2 = { x: 0.55, z: 2.2 };
/** Desk top size in the template frame (0.9 along x, 1.8 along z), from the desk def's footprint */
export const DESK_SIZE = (() => {
  const def = deskDef('desk');
  const f = def.footprint ?? { w: 0.9, d: 1.8 };
  const r = rectAround(0, 0, f.w, f.d, def.yaw);
  const clean = (v: number): number => Math.round(v * 1e6) / 1e6;
  return { w: clean(r.maxX - r.minX), d: clean(r.maxZ - r.minZ) };
})();

export const DESK_ROTATION = Math.PI;
const COLUMN_START = 1.8;

const MIN_ROOM = 8;
const FRONT_BAND = 2.1;
// Desks in a column sit 0.4 apart
const ROW_PITCH = 2.2;
const COLUMN_PITCH = 3.2;
// z of the first desk row
const FIRST_ROW_Z_ONE = 2.2;
const FIRST_ROW_Z_MANY = 2.8;
const SHARED_SHIFT = 4.2;
export const MAX_TESTED_AGENTS = 12;
export const LOUNGE_FROM_DESKS = 9;
const COFFEE_X_WIDE = DESK_TEMPLATE_CENTER.x + COLUMN_START + COLUMN_PITCH + DESK_SIZE.w / 2 + 0.55;
const COFFEE_X_THREE = COFFEE_X_WIDE + COLUMN_PITCH;
const COFFEE_STOOL_Z = 1.15;
const LOUNGE_SOFA_X = 6.0;

export interface Placement extends Vec2 {
  yaw: number;
}

export type LoungeKind = 'sofa' | 'beanbag' | 'coffee' | 'window';

/** A place a character without a desk sits */
export interface LoungeSpot {
  index: number;
  kind: LoungeKind;
  seat: Placement;
  // Where to stand next to it: a walkable spot to walk to before the final snap onto the seat.
  approach: Placement;
}

export interface DeskSlot {
  index: number;
  column: number;
  row: number;
  center: Vec2;
  // Yaw of the desk (0 = chair on the +x side, desk against the x = 0 wall
  rotation: number;
  // Desk-group transform for a desk modelled in template coordinates (see file header).
  transform: { x: number; z: number; yaw: number };
  seat: Placement;
  approach: Placement;
  deskPop: Placement;
  /** Nameplate position on the desk's front edge (y is height above the floor) */
  nameplate: { x: number; y: number; z: number };
  footprint: Rect;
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
  // Floor area that blocks walking, or null for things you can walk over (the rug).
  footprint: Rect | null;
}

export interface OfficeLayout {
  agentCount: number;
  /** Floor extent along x (0..width) */
  width: number;
  /** Floor extent along z (0..depth) */
  depth: number;
  baseWidth: number;
  baseDepth: number;
  grow: { x: number; z: number };
  slots: DeskSlot[];
  // Everything except the desks.
  furniture: FurnitureItem[];
  // standing spots at the shared furniture.
  waypoints: {
    globe: Placement;
    whiteboard: Placement;
    filingCabinet: Placement;
    inbox: Placement;
    /** Idle social spot at the coffee counter (not used by movement yet) */
    coffee: Placement;
    review: Placement;
    guard: Placement;
    mail: Placement;
  };
  /** window centres along the x = 0 wall (z), 1.4 wide each */
  windows: number[];
  sideDoors: readonly DoorOpening[];
  door: { x: number; w: number };
  ownerSpot: { seat: Placement; approach: Placement };
  lounge: LoungeSpot[];
  workSpots: Placement[];
  obstacles: Rect[];
}

const place = (x: number, z: number, yaw: number): Placement => ({ x, z, yaw });

function makeSlot(
  index: number,
  column: number,
  row: number,
  rotation: number,
  firstRowZ: number,
): DeskSlot {
  const center: Vec2 = {
    x: DESK_TEMPLATE_CENTER.x + COLUMN_START + column * COLUMN_PITCH,
    z: firstRowZ + row * ROW_PITCH,
  };
  // Offsets are given in the template frame relative to the desk centre, then rotated and moved.
  const at = (dx: number, dz: number): Vec2 => {
    const r = rotateY(dx, dz, rotation);
    return { x: center.x + r.x, z: center.z + r.z };
  };
  const seat = at(0.65, 0);
  const approach = at(1.15, 0);
  const pop = at(0.6, -1.0);
  const plate = at(0.4, -0.48);
  const origin = rotateY(DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z, rotation);
  return {
    index,
    column,
    row,
    center,
    rotation,
    transform: { x: center.x - origin.x, z: center.z - origin.z, yaw: rotation },
    seat: place(seat.x, seat.z, -Math.PI / 2 + rotation),
    approach: place(approach.x, approach.z, -Math.PI / 2 + rotation),
    deskPop: place(pop.x, pop.z, Math.PI / 2 + rotation),
    nameplate: { x: plate.x, y: DESK_TOP_Y + 0.055, z: plate.z },
    footprint: rectAround(center.x, center.z, DESK_SIZE.w, DESK_SIZE.d, rotation),
  };
}

export function windowCenters(depth: number): number[] {
  const out: number[] = [];
  for (let z = depth - 2.4; z - 0.7 >= 0.9; z -= 4.4) out.push(z);
  return out.reverse();
}

const DOOR_X = 1.31;
export const MAIL_X = 0.42;
export const MAIL_Y = 1.1;
const DOOR_WIDTH = 0.92;

// An item whose floor footprint (and standing spot) come from its def.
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
    position: { x, z },
    yaw,
    scale,
    y: extra.y,
    variant: extra.variant,
    radius: extra.radius,
    footprint: footprintRect(def, x, z, yaw, scale),
  };
}

// A procedural piece (no def) that blocks a w x d floor rectangle centred on (x, z).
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
  extra: { yaw?: number; y?: number; variant?: number; scale?: number } = {},
): FurnitureItem {
  return {
    id,
    kind,
    position: { x, z },
    yaw: extra.yaw ?? 0,
    scale: extra.scale ?? 1,
    y: extra.y,
    variant: extra.variant,
    footprint: null,
  };
}

export const MAX_GROW = 5;

export interface LayoutOptions {
  grow?: { x: number; z: number };
  doorBay?: boolean;
}

export const DOOR_BAY = 1.4;

export interface DoorOpening {
  side: 'left' | 'right';
  // `z0` (the right wall, runs along x) or `x0` (the left wall, runs along z).
  wall: 'z0' | 'x0';
  from: number;
  to: number;
  // How wide the sign over the door is (it can reach past the casing where the wall above is free).
  signWidth: number;
}

const clampGrow = (v: number | undefined): number =>
  Number.isFinite(v) ? Math.min(MAX_GROW, Math.max(0, Math.round(v as number))) : 0;

export function layoutOffice(agentCount: number, options: LayoutOptions = {}): OfficeLayout {
  const n = Math.min(MAX_TESTED_AGENTS, Math.max(0, Math.floor(agentCount)));
  // the room level's extra floor and wall (east and south)
  const grow = { x: clampGrow(options.grow?.x), z: clampGrow(options.grow?.z) };
  const twoColumns = n >= 2;
  const columns = n >= LOUNGE_FROM_DESKS ? 3 : twoColumns ? 2 : 1;
  const hasLounge = n >= LOUNGE_FROM_DESKS;
  const rowCount = Math.max(1, Math.ceil(n / columns));
  const shift = columns === 3 ? SHARED_SHIFT + COLUMN_PITCH : twoColumns ? SHARED_SHIFT : 0;

  const firstRowZ = twoColumns ? FIRST_ROW_Z_MANY : FIRST_ROW_Z_ONE;
  const slots: DeskSlot[] = [];
  for (let i = 0; i < n; i++)
    slots.push(makeSlot(i, i % columns, Math.floor(i / columns), DESK_ROTATION, firstRowZ));

  const lastDeskEdge = firstRowZ + (rowCount - 1) * ROW_PITCH + DESK_SIZE.d / 2;
  // a room of up to one desk with a right-hand door
  const bay = options.doorBay === true && !twoColumns ? DOOR_BAY : 0;
  const width = MIN_ROOM + shift + bay;
  const depth = Math.max(MIN_ROOM, Math.ceil((lastDeskEdge + FRONT_BAND) * 2) / 2);
  const windows = windowCenters(depth);

  const items: FurnitureItem[] = [];
  const sx = (x: number): number => x + shift;

  // The z = 0 wall, left to right
  items.push(furniture('whiteboard', 'whiteboard', 'whiteboard', sx(4.5), 0.03));
  items.push(furniture('filing-cabinet', 'filingCabinet', 'filingCabinet', sx(7.0) + bay, 0.35));
  items.push(furniture('shelf-cabinet', 'shelf', 'shelf', sx(6.1) + bay, 0.3));
  items.push(blocker('guard-post', 'guardPost', 1.98, 0.3, 0.34, 0.28));
  items.push(furniture('coat-rack', 'coatRack', 'coatRack', 2.6, 0.32));
  items.push(decor('clock', 'clock', sx(4.5), 0.03, { y: 2.42 }));
  items.push(decor('corkboard', 'corkboard', sx(2.7), 0.03, { y: 1.5 }));
  items.push(decor('art-1', 'wallArt', 2.05, 0.03, { y: 1.55, variant: 0 }));
  items.push(decor('art-2', 'wallArt', DOOR_X, 0.03, { y: 2.32, variant: 1 }));
  // The mail slot: where a Room handoff's folder goes in and comes out (left of the door)
  items.push(decor('mail-slot', 'mailSlot', MAIL_X, 0.03, { y: MAIL_Y }));

  // Middle of the room
  items.push(furniture('inbox', 'inbox', 'inbox', sx(6.2), 5.8));
  // the review desk sits beside the inbox, and a long rug ties the two together into a mail corner
  items.push(furniture('review-desk', 'reviewDesk', 'reviewDesk', sx(4.0), 5.8));
  items.push(decor('mail-rug', 'rug', sx(5.1), 6.15, { variant: 1 }));
  items.push(furniture('globe', 'globe', 'globe', sx(3.7), 3.3, { radius: 0.25 }));
  items.push(decor('rug', 'rug', sx(3.7), 3.6, { scale: 1 }));
  (items[items.length - 1] as { radius?: number }).radius = 1.7;

  // Coffee corner
  if (twoColumns) {
    const counterX = columns === 3 ? COFFEE_X_THREE : COFFEE_X_WIDE;
    items.push(furniture('coffee-counter', 'coffeeCounter', 'coffeeCounter', counterX, 0.3));
    items.push(furniture('bin', 'bin', 'bin', counterX + 0.75, 0.3));
    // A stool at the bar: the coffee-bar place of the lounge.
    if (hasLounge)
      items.push(
        furniture('coffee-stool', 'coffeeStool', 'coffeeStool', counterX - 0.3, COFFEE_STOOL_Z),
      );
  } else {
    const counterX = width - 1.2;
    items.push(furniture('coffee-counter', 'coffeeCounter', 'coffeeCounter', counterX, 2.3));
    items.push(furniture('coffee-stool', 'coffeeStool', 'coffeeStool', counterX - 0.45, 3.0));
    items.push(furniture('bin', 'bin', 'bin', width - 0.45, 2.3));
    items.push(furniture('floor-lamp', 'floorLamp', 'floorLamp', width - 0.35, 1.45));
  }

  // Plants: two floor plants and a tall one in the corner where the two walls meet
  const plants: [string, number, number, number, number][] = [
    ['plant-1', 0.55, depth - 0.7, 1, 0],
    ['plant-2', width - 0.35, 0.5, 0.8, 1],
    ['plant-tall', 0.42, 0.42, 1.25, 2],
  ];
  // the plant of the old front corner stands in the open once the floor grows past it
  if (grow.x === 0 && grow.z === 0) plants.push(['plant-front', width - 0.5, depth - 0.55, 0.9, 3]);
  for (const [id, x, z, scale, variant] of plants) {
    items.push(furniture(id, 'plant', 'plant', x, z, { radius: 0.2 * scale, scale, variant }));
  }

  // A picture above each desk of the first column, on the x = 0 wall (not beside a window).
  slots.forEach((slot, i) => {
    if (slot.column !== 0) return;
    const z = slot.center.z;
    if (windows.some((w) => Math.abs(w - z) < 1.45)) return;
    items.push(
      decor(`art-desk-${i}`, 'wallArt', 0.03, z, { yaw: Math.PI / 2, y: 1.72, variant: i }),
    );
  });

  const frontBand = depth - lastDeskEdge;
  items.push(furniture('sofa', 'sofa', 'sofa', 1.95, depth - 0.8, { yaw: Math.PI }));
  items.push(decor('pillow-1', 'sofa', 1.45, depth - 0.85, { yaw: Math.PI, y: 0.36, variant: 1 }));
  items.push(decor('pillow-2', 'sofa', 2.45, depth - 0.85, { yaw: Math.PI, y: 0.36, variant: 2 }));
  if (frontBand >= 2.4) {
    items.push(furniture('coffee-table', 'coffeeTable', 'coffeeTable', 1.95, depth - 1.8));
  }
  // The user's beanbag, beside the coffee table, turned toward the camera
  const beanbagYaw = Math.PI / 4;
  const beanbagAt = { x: 3.0, z: depth - 1.55 };
  items.push(
    furniture('beanbag', 'beanbag', 'beanbag', beanbagAt.x, beanbagAt.z, { yaw: beanbagYaw }),
  );
  // the lounge of a full room (nine desks or more)
  let lounge: LoungeSpot[] = [];
  if (hasLounge) {
    const sofaAt = { x: LOUNGE_SOFA_X, z: depth - 1.3 };
    items.push(furniture('lounge-sofa', 'sofa', 'sofa', sofaAt.x, sofaAt.z, { yaw: 0 }));
    items.push(
      decor('pillow-lounge', 'sofa', sofaAt.x + 0.55, sofaAt.z - 0.05, {
        yaw: 0,
        y: 0.36,
        variant: 1,
      }),
    );
    const bagAt = { x: LOUNGE_SOFA_X + 2.6, z: depth - 1.5 };
    items.push(
      furniture('lounge-beanbag', 'beanbag', 'beanbag', bagAt.x, bagAt.z, { yaw: Math.PI / 4 }),
    );
    // Under the last window of the x = 0 wall, behind the last desk row's chair lane
    const windowZ = windows.length > 0 ? (windows[windows.length - 1] ?? depth - 2.4) : depth - 2.4;
    const seatAt = { x: 0.3, z: windowZ };
    items.push(
      furniture('window-seat', 'windowSeat', 'benchCushion', seatAt.x, seatAt.z, {
        yaw: Math.PI / 2,
      }),
    );
    const stoolAt = { x: COFFEE_X_THREE - 0.3, z: COFFEE_STOOL_Z };
    const facing = Math.PI / 4;
    lounge = [
      {
        index: 0,
        kind: 'sofa',
        seat: place(sofaAt.x - 0.29, sofaAt.z + 0.03, 0),
        approach: place(sofaAt.x - 0.29, sofaAt.z + 0.95, Math.PI),
      },
      {
        index: 1,
        kind: 'beanbag',
        seat: place(bagAt.x, bagAt.z, facing),
        approach: place(
          bagAt.x + Math.sin(facing) * 1.0,
          bagAt.z + Math.cos(facing) * 1.0,
          facing + Math.PI,
        ),
      },
      {
        index: 2,
        kind: 'coffee',
        seat: place(stoolAt.x, stoolAt.z, facing),
        approach: place(stoolAt.x + 0.1, stoolAt.z + 0.75, Math.PI),
      },
      {
        index: 3,
        kind: 'window',
        seat: place(seatAt.x, seatAt.z, Math.PI / 2),
        approach: place(seatAt.x + 0.8, seatAt.z, -Math.PI / 2),
      },
    ];
  }
  items.push(furniture('box', 'box', 'box', sx(7.5) + bay, 5.9));
  // A low floor lamp by the sofa (under 1.1 tall, like everything in the front half).
  items.push(furniture('nook-lamp', 'floorLamp', 'floorLamp', 3.3, depth - 0.7, { scale: 0.8 }));

  // One-agent room: the wall beside the desk is free, so a low shelf sits under the window
  if (!twoColumns && windows.length > 0) {
    items.push(
      furniture('shelf-window', 'shelf', 'shelf', 0.3, windows[0] ?? 5.6, { yaw: Math.PI / 2 }),
    );
  }

  const workSpots: Placement[] = [
    place(sx(2.6), twoColumns ? 1.75 : 0.9, 0.6),
    place(sx(3.4), 1.35, 0.4),
    place(sx(2.2), 3.9, 0.8),
  ];
  if (twoColumns) {
    // Between the first column's desks and the second column's chairs
    const firstDeskEdge = DESK_TEMPLATE_CENTER.x + COLUMN_START + DESK_SIZE.w / 2;
    const secondChairEdge = DESK_TEMPLATE_CENTER.x + COLUMN_START + COLUMN_PITCH - 0.65 - 0.3;
    const aisleX = (firstDeskEdge + secondChairEdge) / 2;
    workSpots.push(place(aisleX, 0.9, 0.5));
    // One between each pair of rows; none in front of the last row (that is the open corridor to
    // the lounge)
    for (let r = 0; r < rowCount - 1; r++) {
      workSpots.push(place(aisleX, firstRowZ + r * ROW_PITCH + ROW_PITCH / 2, 0.3 + r * 0.2));
    }
    // The same between the second and third column
    if (columns === 3) {
      const aisle2 = aisleX + COLUMN_PITCH;
      workSpots.push(place(aisle2, 0.9, 0.5));
      for (let r = 0; r < rowCount - 1; r++) {
        workSpots.push(place(aisle2, firstRowZ + r * ROW_PITCH + ROW_PITCH / 2, 0.5 + r * 0.2));
      }
    }
  }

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
    const clean = (v: number): number => Math.round(v * 1e6) / 1e6;
    return place(clean(s.x), clean(s.z), snapAngle(s.yaw));
  };

  return {
    agentCount: n,
    width: width + grow.x,
    depth: depth + grow.z,
    baseWidth: width,
    baseDepth: depth,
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
        beanbagAt.x + Math.sin(beanbagYaw) * 1.0,
        beanbagAt.z + Math.cos(beanbagYaw) * 1.0,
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
  };
}

export function findOverlaps(layout: OfficeLayout): [number, number][] {
  const out: [number, number][] = [];
  const o = layout.obstacles;
  for (let i = 0; i < o.length; i++) {
    for (let j = i + 1; j < o.length; j++) if (rectsOverlap(o[i], o[j])) out.push([i, j]);
  }
  return out;
}
