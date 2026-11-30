// Where the ground-level light of the room goes

import {
  DESK_TEMPLATE_CENTER,
  DESK_SIZE,
  DESK_TOP_Y,
  rotateY,
  type FurnitureItem,
  type FurnitureKind,
  type OfficeLayout,
} from '../deskLayout';

// A desk as the scene has it: its group's place on the floor and how it is turned.
export interface DeskPose {
  x: number;
  z: number;
  yaw: number;
}

// A soft rounded rectangle on the floor
export interface Footprint {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
  /** corner radius: equal to the smaller half size makes a pill (a circle when the sides are equal) */
  round: number;
  strength: number;
}

export interface Pool {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  yaw: number;
  strength: number;
}

/** how dark the contact shadow of a kind of furniture is */
const FURNITURE_SHADOW: Partial<Record<FurnitureKind, number>> = {
  sofa: 0.55,
  beanbag: 0.5,
  coffeeCounter: 0.55,
  coffeeTable: 0.5,
  coffeeStool: 0.4,
  inbox: 0.5,
  reviewDesk: 0.5,
  shelf: 0.5,
  filingCabinet: 0.5,
  windowSeat: 0.4,
  box: 0.45,
  bin: 0.4,
  plant: 0.4,
  floorLamp: 0.3,
  coatRack: 0.35,
  guardPost: 0.45,
  globe: 0.3,
};

const ROUND_KINDS: ReadonlySet<FurnitureKind> = new Set([
  'plant',
  'floorLamp',
  'coatRack',
  'globe',
  'bin',
  'coffeeStool',
  'beanbag',
]);

// the contact shadows of the room's furniture (everything but the desks and chairs
export function furnitureFootprints(layout: Pick<OfficeLayout, 'furniture'>): Footprint[] {
  const out: Footprint[] = [];
  for (const item of layout.furniture) {
    const strength = FURNITURE_SHADOW[item.kind];
    if (strength === undefined || !item.footprint) continue;
    out.push(footprintOf(item, strength));
  }
  return out;
}

function footprintOf(item: FurnitureItem, strength: number): Footprint {
  const r = item.footprint as NonNullable<FurnitureItem['footprint']>;
  const hx = (r.maxX - r.minX) / 2;
  const hz = (r.maxZ - r.minZ) / 2;
  const round = ROUND_KINDS.has(item.kind) ? Math.min(hx, hz) : Math.min(0.08, hx, hz);
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2, hx, hz, yaw: 0, round, strength };
}

/** The place in the world of a point given in a desk's own (template) frame */
export function deskPoint(desk: DeskPose, lx: number, lz: number): { x: number; z: number } {
  const p = rotateY(lx, lz, desk.yaw);
  return { x: desk.x + p.x, z: desk.z + p.z };
}

/** The contact shadow of one desk: its top, turned as the desk is */
export function deskFootprint(desk: DeskPose): Footprint {
  const c = deskPoint(desk, DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z);
  return {
    x: c.x,
    z: c.z,
    hx: DESK_SIZE.w / 2,
    hz: DESK_SIZE.d / 2,
    yaw: desk.yaw,
    round: 0.06,
    strength: 0.6,
  };
}

export function chairFootprint(x: number, z: number): Footprint {
  return { x, z, hx: 0.3, hz: 0.3, yaw: 0, round: 0.3, strength: 0.5 };
}

// The desk lamp's place on a desk (SPOT.lamp of furniture.ts, in the desk's frame).
const LAMP_LOCAL = { x: 0.2, z: 1.52 };
const SCREEN_LOCAL = { x: 0.82, z: 2.2 };
const CHAIR_LOCAL = { x: 1.25, z: 2.2 };

export function lampPool(desk: DeskPose): Pool {
  const c = deskPoint(desk, LAMP_LOCAL.x + 0.45, LAMP_LOCAL.z + 0.35);
  return { x: c.x, y: 0.024, z: c.z, rx: 1.45, rz: 1.65, yaw: desk.yaw, strength: 1 };
}

// The cool glow of an occupied desk's monitor on the desk top (a flat oval in front of the screen).
export function monitorDeskGlow(desk: DeskPose): Pool {
  const c = deskPoint(desk, SCREEN_LOCAL.x, SCREEN_LOCAL.z);
  return { x: c.x, y: DESK_TOP_Y + 0.016, z: c.z, rx: 0.34, rz: 0.62, yaw: desk.yaw, strength: 1 };
}

export function monitorFloorGlow(desk: DeskPose): Pool {
  const c = deskPoint(desk, CHAIR_LOCAL.x, CHAIR_LOCAL.z);
  return { x: c.x, y: 0.028, z: c.z, rx: 0.7, rz: 0.9, yaw: desk.yaw, strength: 0.7 };
}

// The warm pool of each floor lamp of the room (a lamp standing on the floor lights a round patch
// around it)
export function floorLampPools(layout: Pick<OfficeLayout, 'furniture'>): Pool[] {
  return layout.furniture
    .filter((f) => f.kind === 'floorLamp')
    .map((f) => ({
      x: f.position.x,
      y: 0.024,
      z: f.position.z,
      rx: 1.5 * f.scale,
      rz: 1.5 * f.scale,
      yaw: 0,
      strength: 1,
    }));
}
