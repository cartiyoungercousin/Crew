// What the first-person player collides with, as plain data (Crew House C6).

import {
  OUTDOOR_KINDS,
  doorsOf,
  levelsOf,
  roomsOf,
  type Blueprint,
  type BlueprintRoom,
  type Connector,
} from '@shared/home/blueprint';
import { degToYaw, rotateY, type Rect, type Vec2 } from '@shared/home/geometry';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { wallSegments } from '@shared/nav/floorGrid';
import { TERRAIN_Y } from '../world/moduleIndex';
import { levelY, roomFloorY, type HousePlan } from '../world/plan';
import type { StreetPlan } from '../world/streetPlan';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SolidTag =
  | 'wall'
  | 'furniture'
  | 'fence'
  | 'rail'
  | 'pool'
  | 'guard'
  | 'shaft'
  | 'step'
  | 'street'
  | 'bound';

export interface Solid {
  x: number;
  z: number;
  /** Half extents in the box's own frame */
  hx: number;
  hz: number;
  // three.js rotation.y, radians.
  yaw: number;
  y0: number;
  y1: number;
  tag: SolidTag;
}

export interface Quad {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  tag: 'floor' | 'deck' | 'terrain' | 'shaft' | 'pool';
}

export interface StairGround {
  connectorId: string;
  rect: Rect;
  /** The walker path from the foot to the top, world x / z, absolute y */
  path: Vec3[];
  lowLevel: number;
  highLevel: number;
  lowY: number;
  highY: number;
  halfWidth: number;
}

export interface ShaftSpec {
  connectorId: string;
  levels: number[];
  x: number;
  z: number;
  yaw: number;
  /** Unit vector from the shaft out through its doors (world) */
  door: Vec2;
  rect: Rect;
  cabHalf: Vec2;
}

export interface DoorSpec {
  id: string;
  level: number;
  x: number;
  z: number;
  yaw: number;
  width: number;
  module: 'd100' | 'd200';
  exterior: boolean;
  // The floor under the door.
  y: number;
}

export interface StepSpec {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
  y0: number;
  y1: number;
}

export interface CollisionPlan {
  solids: Solid[];
  quads: Quad[];
  stairs: StairGround[];
  shafts: ShaftSpec[];
  doors: DoorSpec[];
  steps: StepSpec[];
  bounds: Rect;
  /** Heights of the levels the plan knows (for level-from-y) */
  levels: number[];
}

export interface CollisionInput {
  blueprint: Blueprint;
  expansions: readonly string[];
  plan: HousePlan;
  frame: { x: number; z: number; yaw: number };
  stairPaths: ReadonlyMap<string, readonly Vec3[]>;
  street?: StreetPlan | null;
  bounds?: Rect;
}

export const WALL_HEIGHT = 3;
const WALL_INFLATE = 0.04;
const GUARD_THICK = 0.12;
const STEP_RISE = 0.1;
const STEP_DEPTH = 0.4;
const STEP_AT = 0.14;
const DOOR_HEIGHT = 2.1;
export const STAIR_HALF_WIDTH = 0.55;
const MIN_BLOCK_HEIGHT = 0.2;
const SHAFT_DOOR_HALF = 0.5;
const CAB_HALF = 0.75;
const DEFAULT_BOUNDS: Rect = { minX: -24, maxX: 186, minZ: -64, maxZ: 64 };

const hasArea = (r: Rect): boolean => r.maxX - r.minX > 1e-6 && r.maxZ - r.minZ > 1e-6;

/** `rect` minus `hole`: up to four rectangles */
export function subtractRect(rect: Rect, hole: Rect): Rect[] {
  const ix0 = Math.max(rect.minX, hole.minX);
  const ix1 = Math.min(rect.maxX, hole.maxX);
  const iz0 = Math.max(rect.minZ, hole.minZ);
  const iz1 = Math.min(rect.maxZ, hole.maxZ);
  if (ix0 >= ix1 || iz0 >= iz1) return [rect];
  const out: Rect[] = [
    { minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: iz0 },
    { minX: rect.minX, maxX: rect.maxX, minZ: iz1, maxZ: rect.maxZ },
    { minX: rect.minX, maxX: ix0, minZ: iz0, maxZ: iz1 },
    { minX: ix1, maxX: rect.maxX, minZ: iz0, maxZ: iz1 },
  ];
  return out.filter(hasArea);
}

export function subtractRects(rect: Rect, holes: readonly Rect[]): Rect[] {
  let pieces: Rect[] = [rect];
  for (const h of holes) pieces = pieces.flatMap((p) => subtractRect(p, h));
  return pieces;
}

class Builder {
  readonly solids: Solid[] = [];
  readonly quads: Quad[] = [];
  readonly steps: StepSpec[] = [];

  constructor(readonly frame: { x: number; z: number; yaw: number }) {}

  // A lot point in the world.
  at(x: number, z: number): Vec2 {
    const r = rotateY(x, z, this.frame.yaw);
    return { x: this.frame.x + r.x, z: this.frame.z + r.z };
  }

  rect(r: Rect): Rect {
    const a = this.at(r.minX, r.minZ);
    const b = this.at(r.maxX, r.maxZ);
    return {
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z),
      maxZ: Math.max(a.z, b.z),
    };
  }

  rectSolid(r: Rect, y0: number, y1: number, tag: SolidTag): void {
    const w = this.rect(r);
    this.solids.push({
      x: (w.minX + w.maxX) / 2,
      z: (w.minZ + w.maxZ) / 2,
      hx: (w.maxX - w.minX) / 2,
      hz: (w.maxZ - w.minZ) / 2,
      yaw: 0,
      y0,
      y1,
      tag,
    });
  }

  // A box centred on a LOT point with half extents and a LOT yaw (radians).
  boxSolid(
    x: number,
    z: number,
    hx: number,
    hz: number,
    yaw: number,
    y0: number,
    y1: number,
    tag: SolidTag,
  ): void {
    const p = this.at(x, z);
    this.solids.push({ x: p.x, z: p.z, hx, hz, yaw: yaw + this.frame.yaw, y0, y1, tag });
  }

  quad(r: Rect, y: number, tag: Quad['tag']): void {
    if (!hasArea(r)) return;
    this.quads.push({ ...this.rect(r), y, tag });
  }
}

function floorYOfRoom(room: Pick<BlueprintRoom, 'kind'>, level: number): number {
  if (room.kind === 'terrace' && level >= 1) return levelY(level) - 0.2;
  return roomFloorY(room, level);
}

function holesAt(bp: Blueprint, level: number): Rect[] {
  const out: Rect[] = [];
  for (const c of bp.connectors) {
    if (!c.levels.includes(level)) continue;
    if (c.kind === 'elevator' || level > Math.min(...c.levels)) out.push(c.rect);
  }
  return out;
}

function addFloorsAndWalls(b: Builder, bp: Blueprint, expansions: readonly string[]): void {
  for (const level of levelsOf(bp)) {
    const y = levelY(level);
    const rooms = roomsOf(bp, expansions, level);
    const holes = holesAt(bp, level);
    for (const room of rooms) {
      const outdoor = OUTDOOR_KINDS.includes(room.kind);
      if (outdoor && room.kind === 'yard') continue; // the lawn is the terrain
      const tag: Quad['tag'] = room.kind === 'pool' ? 'pool' : outdoor ? 'deck' : 'floor';
      for (const piece of subtractRects(room.rect, holes))
        b.quad(piece, floorYOfRoom(room, level), tag);
    }
    // Walls: the navigation grid's wall segments (door openings cut out), a little fatter than the
    // grid's 0.15 m.
    const doors = doorsOf(bp, expansions, level).filter((d) => d.module !== 'g300');
    for (const s of wallSegments(rooms, doors)) {
      b.rectSolid(
        {
          minX: s.minX - WALL_INFLATE,
          maxX: s.maxX + WALL_INFLATE,
          minZ: s.minZ - WALL_INFLATE,
          maxZ: s.maxZ + WALL_INFLATE,
        },
        y,
        y + WALL_HEIGHT,
        'wall',
      );
    }
  }
}

function addItems(b: Builder, plan: HousePlan): void {
  for (const p of plan.items) {
    const cat = p.cat;
    if (cat.placeOn !== 'floor' || cat.walkable || !cat.footprint) continue;
    if (cat.height < MIN_BLOCK_HEIGHT) continue;
    if (cat.activity === 'swim') continue; // a float in the water
    let { w, d } = cat.footprint;
    let dx = cat.footprint.dx ?? 0;
    let dz = cat.footprint.dz ?? 0;
    if (cat.category === 'plant' && cat.height > 2) {
      // a tree blocks at its trunk, not its crown
      w = Math.min(w, 0.6);
      d = Math.min(d, 0.6);
      dx = 0;
      dz = 0;
    }
    const o = rotateY(dx, dz, p.yaw);
    b.boxSolid(p.x + o.x, p.z + o.z, w / 2, d / 2, p.yaw, p.y, p.y + cat.height, 'furniture');
  }
}

function addPool(b: Builder, plan: HousePlan): void {
  const pool = plan.pool;
  if (!pool) return;
  const r = pool.basin;
  const t = 0.3;
  const y0 = -2;
  const y1 = 1.2;
  // Four edge blockers on the coping: nobody wades in.
  b.rectSolid(
    {
      minX: r.minX - 0.25,
      maxX: r.maxX + 0.25,
      minZ: r.minZ - 0.25 - t / 2,
      maxZ: r.minZ - 0.25 + t / 2,
    },
    y0,
    y1,
    'pool',
  );
  b.rectSolid(
    {
      minX: r.minX - 0.25,
      maxX: r.maxX + 0.25,
      minZ: r.maxZ + 0.25 - t / 2,
      maxZ: r.maxZ + 0.25 + t / 2,
    },
    y0,
    y1,
    'pool',
  );
  b.rectSolid(
    {
      minX: r.minX - 0.25 - t / 2,
      maxX: r.minX - 0.25 + t / 2,
      minZ: r.minZ - 0.25,
      maxZ: r.maxZ + 0.25,
    },
    y0,
    y1,
    'pool',
  );
  b.rectSolid(
    {
      minX: r.maxX + 0.25 - t / 2,
      maxX: r.maxX + 0.25 + t / 2,
      minZ: r.minZ - 0.25,
      maxZ: r.maxZ + 0.25,
    },
    y0,
    y1,
    'pool',
  );
}

function addRails(b: Builder, plan: HousePlan): void {
  for (const m of plan.modules) {
    if (m.cls !== 'rail') continue;
    b.boxSolid(
      m.x,
      m.z,
      m.size.w / 2,
      0.07,
      degToYaw(m.yaw),
      m.y,
      m.y + Math.max(1, m.size.h),
      'rail',
    );
  }
}

function addThresholds(
  b: Builder,
  bp: Blueprint,
  expansions: readonly string[],
  porch: HousePlan['porch'] = null,
): StepSpec[] {
  const out: StepSpec[] = [];
  const rooms = new Map(roomsOf(bp, expansions).map((r) => [r.id, r]));
  for (const level of levelsOf(bp)) {
    for (const door of doorsOf(bp, expansions, level)) {
      if (door.module === 'g300') continue;
      const [ia, ib] = door.rooms;
      const ra = ia === 'outside' ? null : (rooms.get(ia) ?? null);
      const rb = ib === 'outside' ? null : (rooms.get(ib) ?? null);
      const known = ra ?? rb;
      if (!known) continue;
      const ya = ra ? floorYOfRoom(ra, level) : level === 0 ? TERRAIN_Y : levelY(level) - 0.2;
      const yb = rb ? floorYOfRoom(rb, level) : level === 0 ? TERRAIN_Y : levelY(level) - 0.2;
      const dy = Math.abs(ya - yb);
      if (dy < STEP_AT) continue;
      // Which side is the lower one, and which way is "away from the door" there?
      const lowIsA = ya < yb;
      const lowRoom = lowIsA ? ra : rb;
      const highRoom = lowIsA ? rb : ra;
      const lowY = Math.min(ya, yb);
      const centerOf = (r: BlueprintRoom): number =>
        door.axis === 'z' ? (r.rect.minZ + r.rect.maxZ) / 2 : (r.rect.minX + r.rect.maxX) / 2;
      let sign: 1 | -1;
      if (lowRoom) sign = centerOf(lowRoom) > door.at ? 1 : -1;
      else sign = highRoom && centerOf(highRoom) > door.at ? -1 : 1;
      const n = Math.max(1, Math.ceil(dy / STEP_RISE - 1e-6));
      // A porch carries the floor level out to its front edge
      const onPorch =
        !!porch &&
        door.axis === 'z' &&
        Math.abs(door.at - porch.zWall) < 1e-6 &&
        Math.abs(door.center - porch.doorX) < 1e-6;
      const stepsAt = onPorch && porch ? porch.zFront : door.at;
      const width = onPorch ? 2 : door.width + (door.module.startsWith('a') ? 0 : 0.3);
      for (let i = 1; i <= n; i++) {
        const along = stepsAt + sign * ((i - 0.5) * STEP_DEPTH);
        const top = lowY + (dy * (n - i + 1)) / n;
        const hx = door.axis === 'z' ? width / 2 : STEP_DEPTH / 2;
        const hz = door.axis === 'z' ? STEP_DEPTH / 2 : width / 2;
        const cx = door.axis === 'z' ? door.center : along;
        const cz = door.axis === 'z' ? along : door.center;
        b.boxSolid(cx, cz, hx, hz, 0, lowY - 0.1, top, 'step');
        const w = b.at(cx, cz);
        if (!onPorch)
          out.push({ x: w.x, z: w.z, hx, hz, yaw: b.frame.yaw, y0: lowY - 0.1, y1: top });
      }
    }
  }
  return out;
}

function addPorch(b: Builder, plan: HousePlan): void {
  const p = plan.porch;
  if (!p) return;
  b.quad({ minX: p.x0, maxX: p.x1, minZ: p.zFront, maxZ: p.zWall }, 0, 'deck');
  const t = 0.05;
  const h = 0.9;
  // the rail along the front, either side of the 2 m of steps, and along the two ends
  for (const [a, c] of [
    [p.x0, p.doorX - 1],
    [p.doorX + 1, p.x1],
  ] as const)
    if (c - a > 0.1)
      b.rectSolid(
        { minX: a, maxX: c, minZ: p.zFront + 0.12 - t, maxZ: p.zFront + 0.12 + t },
        0,
        h,
        'rail',
      );
  for (const x of [p.x0 + 0.12, p.x1 - 0.12])
    b.rectSolid({ minX: x - t, maxX: x + t, minZ: p.zFront, maxZ: p.zWall }, 0, h, 'rail');
}

type Side = 'minX' | 'maxX' | 'minZ' | 'maxZ';

function sideOfEntry(r: Rect, p: Vec2): Side {
  const beyond: [Side, number][] = [
    ['minX', r.minX - p.x],
    ['maxX', p.x - r.maxX],
    ['minZ', r.minZ - p.z],
    ['maxZ', p.z - r.maxZ],
  ];
  return beyond.sort((a, c) => c[1] - a[1])[0]![0];
}

type Opening = { side: Side; from: number; to: number };

function guardAround(
  b: Builder,
  r: Rect,
  y0: number,
  y1: number,
  openings: readonly Opening[],
  tag: SolidTag,
): void {
  const t = GUARD_THICK / 2;
  const sides: { side: Side; axis: 'x' | 'z'; at: number; from: number; to: number }[] = [
    { side: 'minZ', axis: 'z', at: r.minZ, from: r.minX, to: r.maxX },
    { side: 'maxZ', axis: 'z', at: r.maxZ, from: r.minX, to: r.maxX },
    { side: 'minX', axis: 'x', at: r.minX, from: r.minZ, to: r.maxZ },
    { side: 'maxX', axis: 'x', at: r.maxX, from: r.minZ, to: r.maxZ },
  ];
  for (const s of sides) {
    // the side minus its openings, as spans along the side.
    let spans: [number, number][] = [[s.from - t, s.to + t]];
    for (const o of openings) {
      if (o.side !== s.side) continue;
      spans = spans.flatMap(([a, c]): [number, number][] => {
        if (o.to <= a || o.from >= c) return [[a, c]];
        const out: [number, number][] = [];
        if (o.from > a) out.push([a, o.from]);
        if (o.to < c) out.push([o.to, c]);
        return out;
      });
    }
    for (const [a, c] of spans) {
      if (c - a < 0.02) continue;
      b.rectSolid(
        s.axis === 'z'
          ? { minX: a, maxX: c, minZ: s.at - t, maxZ: s.at + t }
          : { minX: s.at - t, maxX: s.at + t, minZ: a, maxZ: c },
        y0,
        y1,
        tag,
      );
    }
  }
}

const rectKey = (r: Rect): string => `${r.minX},${r.minZ},${r.maxX},${r.maxZ}`;

function addStairs(b: Builder, bp: Blueprint, paths: CollisionInput['stairPaths']): StairGround[] {
  const out: StairGround[] = [];
  // Stairs stack in one footprint (a tower's core)
  const groups = new Map<string, Connector[]>();
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    groups.set(rectKey(c.rect), [...(groups.get(rectKey(c.rect)) ?? []), c]);
  }
  for (const list of groups.values()) {
    const rect = (list[0] as Connector).rect;
    const levels = [...new Set(list.flatMap((c) => c.levels))];
    for (const level of levels) {
      const openings: Opening[] = [];
      for (const c of list) {
        const entry = c.entries.find((e) => e.level === level);
        if (!entry) continue;
        const side = sideOfEntry(c.rect, entry.at);
        const lateral = side === 'minX' || side === 'maxX' ? entry.at.z : entry.at.x;
        openings.push({ side, from: lateral - 0.7, to: lateral + 0.7 });
      }
      const y = levelY(level);
      guardAround(b, rect, y - 0.3, y + 1.7, openings, 'guard');
    }
  }
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    const lo = Math.min(...c.levels);
    const hi = Math.max(...c.levels);
    if (c.module === 'stairU') {
      // The partition between the two flights (module frame
      const centre = rotateY(0, 0.75, degToYaw(c.yaw));
      const cx = (c.rect.minX + c.rect.maxX) / 2;
      const cz = (c.rect.minZ + c.rect.maxZ) / 2;
      b.boxSolid(
        cx + centre.x,
        cz + centre.z,
        0.2,
        0.75,
        degToYaw(c.yaw),
        levelY(lo) - 0.05,
        levelY(hi) + 1.25,
        'guard',
      );
    }
    const local = paths.get(c.id);
    if (!local || local.length < 2) continue;
    out.push({
      connectorId: c.id,
      rect: b.rect(c.rect),
      path: local.map((p) => {
        const w = b.at(p.x, p.z);
        return { x: w.x, y: p.y, z: w.z };
      }),
      lowLevel: lo,
      highLevel: hi,
      lowY: levelY(lo),
      highY: levelY(hi),
      halfWidth: STAIR_HALF_WIDTH,
    });
  }
  return out;
}

function addShafts(b: Builder, bp: Blueprint): ShaftSpec[] {
  const out: ShaftSpec[] = [];
  for (const c of bp.connectors) {
    if (c.kind !== 'elevator') continue;
    const yaw = degToYaw(c.yaw);
    const cx = (c.rect.minX + c.rect.maxX) / 2;
    const cz = (c.rect.minZ + c.rect.maxZ) / 2;
    const center = b.at(cx, cz);
    const doorLot = rotateY(0, 1, yaw);
    const doorWorld = rotateY(doorLot.x, doorLot.z, b.frame.yaw);
    out.push({
      connectorId: c.id,
      levels: [...c.levels],
      x: center.x,
      z: center.z,
      yaw: yaw + b.frame.yaw,
      door: { x: doorWorld.x, z: doorWorld.z },
      rect: b.rect(c.rect),
      cabHalf: { x: CAB_HALF, z: CAB_HALF },
    });
    const half = (c.rect.maxX - c.rect.minX) / 2;
    const side = Math.max(...[half, (c.rect.maxZ - c.rect.minZ) / 2]);
    for (const level of c.levels) {
      const y = levelY(level);
      b.quad(c.rect, y, 'shaft');
      // Three walls and the two jambs of the door wall (module frame: +z is the door side)
      const t = GUARD_THICK / 2;
      const wall = (lx: number, lz: number, hx: number, hz: number): void =>
        b.boxSolid(
          cx + rotateY(lx, lz, yaw).x,
          cz + rotateY(lx, lz, yaw).z,
          hx,
          hz,
          yaw,
          y,
          y + FLOOR_HEIGHT - 0.2,
          'shaft',
        );
      wall(0, -side, side + t, t);
      wall(-side, 0, t, side + t);
      wall(side, 0, t, side + t);
      const jamb = (side - SHAFT_DOOR_HALF) / 2;
      wall(-(SHAFT_DOOR_HALF + jamb), side, jamb + t, t);
      wall(SHAFT_DOOR_HALF + jamb, side, jamb + t, t);
    }
  }
  return out;
}

function doorSpecs(b: Builder, plan: HousePlan): DoorSpec[] {
  const out: DoorSpec[] = [];
  for (const m of plan.modules) {
    if (m.cls !== 'door' || (m.id !== 'd100' && m.id !== 'd200')) continue;
    if (m.when === 'cutOnly') continue;
    const p = b.at(m.x, m.z);
    out.push({
      id: `door:${m.level}:${m.x}:${m.z}`,
      level: m.level,
      x: p.x,
      z: p.z,
      yaw: degToYaw(m.yaw) + b.frame.yaw,
      width: m.id === 'd200' ? 2 : 1,
      module: m.id,
      exterior: m.cut?.exterior !== false,
      y: m.y,
    });
  }
  return out;
}

/** The door's closed leaf as a box in the opening (the player's world turns it on and off) */
export function doorGate(d: DoorSpec): Solid {
  return {
    x: d.x,
    z: d.z,
    hx: d.width / 2 - 0.04,
    hz: 0.05,
    yaw: d.yaw,
    y0: d.y,
    y1: d.y + DOOR_HEIGHT,
    tag: 'wall',
  };
}

const STREET_BOXES: Record<string, { hx: number; hz: number; h: number }> = {
  fence200: { hx: 1, hz: 0.07, h: 1 },
  fence100: { hx: 0.5, hz: 0.07, h: 1 },
  fencePost: { hx: 0.08, hz: 0.08, h: 1.1 },
  lampPost: { hx: 0.12, hz: 0.12, h: 3.3 },
  lotSign: { hx: 0.45, hz: 0.1, h: 1.3 },
  hedge100: { hx: 0.5, hz: 0.3, h: 1 },
  hedge200: { hx: 1, hz: 0.3, h: 1 },
};

function addStreet(solids: Solid[], street: StreetPlan): void {
  for (const m of street.modules) {
    const box = STREET_BOXES[m.id];
    if (!box) continue;
    const yaw = degToYaw(m.yaw);
    solids.push({
      x: m.x,
      z: m.z,
      hx: box.hx,
      hz: box.hz,
      yaw,
      y0: m.y,
      y1: m.y + box.h,
      tag: 'fence',
    });
  }
  for (const p of street.items) {
    const cat = p.cat;
    if (cat.placeOn !== 'floor' || cat.walkable || !cat.footprint || cat.height < MIN_BLOCK_HEIGHT)
      continue;
    let { w, d } = cat.footprint;
    if (cat.category === 'plant') {
      w = Math.min(w, cat.height > 2 ? 0.5 : w);
      d = Math.min(d, cat.height > 2 ? 0.5 : d);
    }
    solids.push({
      x: p.x,
      z: p.z,
      hx: w / 2,
      hz: d / 2,
      yaw: p.yaw,
      y0: p.y,
      y1: p.y + cat.height,
      tag: 'street',
    });
  }
}

export function buildCollisionPlan(input: CollisionInput): CollisionPlan {
  const { blueprint: bp, expansions, plan } = input;
  const b = new Builder(input.frame);
  addFloorsAndWalls(b, bp, expansions);
  addItems(b, plan);
  addPool(b, plan);
  addRails(b, plan);
  addPorch(b, plan);
  const steps = addThresholds(b, bp, expansions, plan.porch);
  const stairs = addStairs(b, bp, input.stairPaths);
  const shafts = addShafts(b, bp);
  const doors = doorSpecs(b, plan);
  const bounds = input.bounds ?? DEFAULT_BOUNDS;
  const solids = [...b.solids];
  if (input.street) addStreet(solids, input.street);
  // The lawn: one big quad at the terrain height, with a hole over the basement (the stairs go down
  // under it)
  const lawn = {
    minX: bounds.minX - 2,
    maxX: bounds.maxX + 2,
    minZ: bounds.minZ - 2,
    maxZ: bounds.maxZ + 2,
  };
  const pit = plan.pit ? [b.rect(plan.pit)] : [];
  const quads: Quad[] = [
    ...subtractRects(lawn, pit).map((r): Quad => ({ ...r, y: TERRAIN_Y, tag: 'terrain' })),
    ...b.quads,
  ];
  return {
    solids,
    quads,
    stairs,
    shafts,
    doors,
    steps,
    bounds,
    levels: levelsOf(bp),
  };
}

export function levelOfY(y: number): number {
  return Math.round((y - 0.1) / FLOOR_HEIGHT) + 0;
}

/** The stair ramp's height under (x, z), or null when the point is off the stair or beyond its tread */
export function stairHeightAt(s: StairGround, x: number, z: number): number | null {
  const r = s.rect;
  const eps = 0.02;
  if (x < r.minX - eps || x > r.maxX + eps || z < r.minZ - eps || z > r.maxZ + eps) return null;
  let best = Infinity;
  let bestY = 0;
  for (let i = 1; i < s.path.length; i++) {
    const a = s.path[i - 1] as Vec3;
    const c = s.path[i] as Vec3;
    const dx = c.x - a.x;
    const dz = c.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      bestY = a.y + (c.y - a.y) * t;
    }
  }
  // Anywhere inside the footprint is on the stair (corners of a landing included): the nearest
  // tread decides.
  return best <= Math.max(s.halfWidth + 0.35, 0.9) ? bestY : null;
}

export function stairPathOf(
  local: readonly { x: number; y: number; z: number }[],
  connector: { rect: Rect; yaw: number; levels: readonly number[] },
): Vec3[] {
  const yaw = degToYaw(connector.yaw);
  const cx = (connector.rect.minX + connector.rect.maxX) / 2;
  const cz = (connector.rect.minZ + connector.rect.maxZ) / 2;
  const base = levelY(Math.min(...connector.levels));
  return local.map((p) => {
    const o = rotateY(p.x, p.z, yaw);
    return { x: cx + o.x, y: base + p.y, z: cz + o.z };
  });
}
