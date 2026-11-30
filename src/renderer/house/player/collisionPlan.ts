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
import { levelY, roomFloorY, type HousePlan, type PlacedModule } from '../world/plan';
import type { Fixture } from '@shared/home/overlap';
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
  | 'bound'
  | 'prop';

export interface Solid {
  /** Centre (world) */
  x: number;
  z: number;
  // half extents in the box's own frame.
  hx: number;
  hz: number;
  // three.js rotation.y, radians.
  yaw: number;
  y0: number;
  y1: number;
  tag: SolidTag;
}

/** A horizontal ground rectangle (axis aligned in world) */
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
  pieces: StairPiece[];
}

export interface StairPiece {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  hl: number;
  hw: number;
  y0: number;
  y1: number;
  kind: 'flight' | 'landing';
}

export interface LadderSpec {
  id: string;
  x: number;
  z: number;
  yaw: number;
  halfWidth: number;
  bottomY: number;
  topY: number;
  /** Where the climber steps off at the top (a walkable platform, absolute y), or null */
  exit: Vec3 | null;
}

export interface ShaftSpec {
  connectorId: string;
  levels: number[];
  x: number;
  z: number;
  yaw: number;
  // Unit vector from the shaft out through its doors (world).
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
  key?: string | null;
  exterior: boolean;
  y: number;
}

export interface GarageDoorSpec {
  id: string;
  x: number;
  z: number;
  yaw: number;
  width: number;
  y: number;
  groundY: number;
  /** Unit vector from the door out of the garage (world) */
  out: Vec2;
  roomId: string;
  // Does the yard outside it reach the street (false: the Castle's inner ward)?
  toStreet: boolean;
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
  garages?: GarageDoorSpec[];
  steps: StepSpec[];
  ladders?: LadderSpec[];
  bounds: Rect;
  levels: number[];
}

// A kit module's bounding box in its own frame (the def's `bbox`, metres; y from the module's
// origin)
export interface ModuleBox {
  min: readonly number[];
  max: readonly number[];
}

// A point a module's def names (module frame, metres; yaw in radians).
export interface ModuleAnchor {
  x: number;
  y: number;
  z: number;
  yaw?: number;
}

export interface LadderMeta {
  bottom: ModuleAnchor;
  top: ModuleAnchor;
  standBottom?: ModuleAnchor;
  standTop?: ModuleAnchor;
  width?: number;
  platform?: { kind: 'ring'; r0: number; r1: number; y: number; rail?: number };
}

export interface ModuleShape {
  bbox?: ModuleBox;
  anchors?: Readonly<Record<string, ModuleAnchor>>;
  meta?: { ladder?: LadderMeta };
}

export interface CollisionInput {
  moduleDef?: (key: string) => ModuleShape | null;
  blueprint: Blueprint;
  expansions: readonly string[];
  plan: HousePlan;
  /** Where the lot is in the world: the origin of lot (0, 0) and the lot's yaw in radians */
  frame: { x: number; z: number; yaw: number };
  stairPaths: ReadonlyMap<string, readonly Vec3[]>;
  street?: StreetPlan | null;
  bounds?: Rect;
  movingCars?: boolean;
  // Cut the garage doors' openings into the walls and list them (`garages`), for a world that puts
  // a gate in each.
  garageDoors?: boolean;
}

export const WALL_HEIGHT = 3;
const WALL_INFLATE = 0.04;
const GUARD_THICK = 0.12;
const STEP_RISE = 0.1;
const STEP_DEPTH = 0.4;
// A floor difference above this needs steps.
const STEP_AT = 0.14;
const DOOR_HEIGHT = 2.1;
/** A garage door's clear height, and how far its ramp runs out from the wall */
export const GARAGE_HEAD = 2.4;
export const GARAGE_RAMP = 1;
/** The ramp's flat strips: 5 cm a step, which wheels and feet both roll over */
const RAMP_STRIPS = 6;
export const STAIR_HALF_WIDTH = 0.55;
const MIN_BLOCK_HEIGHT = 0.2;
// Shaft module facts (assets/architecture/vertical/elevator.def.json)
const SHAFT_DOOR_HALF = 0.5;
const CAB_HALF = 0.75;
const DEFAULT_BOUNDS: Rect = { minX: -24, maxX: 186, minZ: -64, maxZ: 64 };

const hasArea = (r: Rect): boolean => r.maxX - r.minX > 1e-6 && r.maxZ - r.minZ > 1e-6;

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

  /** A lot point in the world */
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

function addFloorsAndWalls(
  b: Builder,
  bp: Blueprint,
  expansions: readonly string[],
  pit: Rect | null = null,
  openGarages = false,
): void {
  for (const level of levelsOf(bp)) {
    const y = levelY(level);
    const rooms = roomsOf(bp, expansions, level);
    const holes = holesAt(bp, level);
    for (const room of rooms) {
      const outdoor = OUTDOOR_KINDS.includes(room.kind);
      if (outdoor && room.kind === 'yard') {
        if (
          level === 0 &&
          pit &&
          room.rect.minX < pit.maxX &&
          room.rect.maxX > pit.minX &&
          room.rect.minZ < pit.maxZ &&
          room.rect.maxZ > pit.minZ
        )
          b.quad(room.rect, TERRAIN_Y, 'terrain');
        continue;
      }
      const tag: Quad['tag'] = room.kind === 'pool' ? 'pool' : outdoor ? 'deck' : 'floor';
      for (const piece of subtractRects(room.rect, holes))
        b.quad(piece, floorYOfRoom(room, level), tag);
    }
    // Walls: the navigation grid's wall segments (door openings cut out), a little fatter than the
    // grid's 0.15 m.
    const doors = doorsOf(bp, expansions, level).filter((d) => openGarages || d.module !== 'g300');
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

function addItems(b: Builder, plan: HousePlan, movingCars = false): void {
  for (const p of plan.items) {
    const cat = p.cat;
    if (movingCars && cat.category === 'car') continue;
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

interface DressRule {
  maxHalf?: number;
  boxes?: readonly {
    x: number;
    z: number;
    hx: number;
    hz: number;
    y0: number;
    y1: number;
    // Turned in the module's frame (radians).
    yaw?: number;
  }[];
}

function posts(x: number, z: number, half: number, h: number): NonNullable<DressRule['boxes']> {
  return [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => ({ x: sx * x, z: sz * z, hx: half, hz: half, y0: 0, y1: h })),
  );
}

const DRESS_RULES: readonly [RegExp, DressRule][] = [
  [/^porchPost$/, { maxHalf: 0.13 }],
  [/^(plantPot[AB]|porchSwing|bay300)$/, {}],
  [
    /^(planterWall\d+|terracePlanter\d+|planter\d+|planterBox\d+|ledgePlanter\d+|flowerBox\d+)$/,
    {},
  ],
  [/^(acUnit|solarArray|skylight|roofHatch|hotTub|greenhouse|cafeTerrace400|marquee)$/, {}],
  [/^(aframe|bikeRack200|cornerSign|briseF\d+|pilaster|podium(\d+|W\d+|Corner)|downspout)$/, {}],
  [/^roofTree$/, { maxHalf: 0.45 }],
  [/^antenna$/, { maxHalf: 0.5 }],
  // posts you walk between (the kit recipes in tools/blender/architecture)
  [/^pergola$/, { boxes: posts(2.35, 1.45, 0.075, 2.6) }],
  [
    /^crownGarden$/,
    {
      boxes: [
        ...posts(2.4, 1.9, 0.07, 2.55),
        { x: -0.6, z: 1.375, hx: 1.0, hz: 0.325, y0: 0, y1: 0.85 },
        { x: 1.0, z: 0, hx: 0.46, hz: 0.46, y0: 0, y1: 0.38 },
      ],
    },
  ],
  [
    /^lights600$/,
    {
      boxes: [-3, 3].map((x) => ({ x, z: 0, hx: 0.12, hz: 0.12, y0: 0, y1: 2.75 })),
    },
  ],
  [
    // the Tower's water tower (tools/blender/architecture/tower.py)
    /^waterTower$/,
    {
      boxes: [
        { x: 0, z: 0, hx: 0.87, hz: 0.87, y0: 0, y1: 1.9 },
        { x: 0, z: 0, hx: 1.0, hz: 1.0, y0: 1.9, y1: 4.1 },
        { x: 1.045, z: 0, hx: 0.03, hz: 0.18, y0: 0, y1: 2.8 },
      ],
    },
  ],
];

const LADDER_MARKERS: Readonly<Record<string, readonly Omit<LadderSpec, 'id'>[]>> = {
  waterTower: [
    {
      x: 1.34,
      z: 0,
      yaw: -Math.PI / 2,
      halfWidth: 0.22,
      bottomY: 0,
      topY: 2.1,
      exit: null,
    },
  ],
};

export function ladderOfDef(def: ModuleShape | null | undefined): Omit<LadderSpec, 'id'> | null {
  const meta = def?.meta?.ladder;
  if (meta?.bottom && meta.top) {
    const stand = meta.standBottom ?? meta.bottom;
    const fx = meta.bottom.x - stand.x;
    const fz = meta.bottom.z - stand.z;
    const exit = meta.standTop ?? null;
    return {
      x: stand.x,
      z: stand.z,
      yaw: Math.hypot(fx, fz) > 1e-6 ? Math.atan2(fx, fz) : (stand.yaw ?? 0),
      halfWidth: (meta.width ?? 0.5) / 2,
      bottomY: stand.y,
      topY: exit?.y ?? meta.top.y,
      exit: exit ? { x: exit.x, y: exit.y, z: exit.z } : null,
    };
  }
  const a = def?.anchors;
  const lb = a?.ladder_bottom ?? a?.ladderBottom;
  const lt = a?.ladder_top ?? a?.ladderTop;
  if (!lb || !lt) return null;
  const dx = lt.x - lb.x;
  const dz = lt.z - lb.z;
  const beside = Math.hypot(dx, dz) > 0.2;
  const le = a?.ladder_exit ?? a?.ladderExit ?? (beside ? lt : null);
  return {
    x: lb.x,
    z: lb.z,
    yaw: beside ? Math.atan2(dx, dz) : (lb.yaw ?? 0),
    halfWidth: 0.25,
    bottomY: lb.y,
    topY: lt.y,
    exit: le ? { x: le.x, y: le.y, z: le.z } : null,
  };
}

function ringPlatformBoxes(
  l: LadderMeta,
  box: ModuleBox | undefined,
): NonNullable<DressRule['boxes']> {
  const p = l.platform!;
  const top = Math.max(p.y + 1, (box?.max[1] ?? p.y + 2) - 0.15);
  // the ring is about half a metre wide
  const tank = p.r0 * Math.cos(Math.PI / 8);
  const out: {
    x: number;
    z: number;
    hx: number;
    hz: number;
    y0: number;
    y1: number;
    yaw?: number;
  }[] = [
    { x: 0, z: 0, hx: p.r0 * 0.9, hz: p.r0 * 0.9, y0: 0, y1: p.y },
    // an octagon inscribed in the round tank (its corners on the staves)
    ...[0, 1, 2, 3].map((i) => ({
      x: 0,
      z: 0,
      hx: tank,
      hz: tank * Math.tan(Math.PI / 8),
      y0: p.y,
      y1: top,
      yaw: (i * Math.PI) / 4,
    })),
  ];
  const gapAt = Math.atan2(l.top.x, l.top.z);
  const gap = (l.width ?? 0.5) / 2 + 0.15;
  const apothem = p.r1 + 0.05;
  const side = 2 * apothem * Math.tan(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const cx = Math.sin(a) * apothem;
    const cz = Math.cos(a) * apothem;
    const rail = { y0: p.y, y1: p.y + (p.rail ?? 1), hz: 0.03, yaw: a };
    const diff = Math.abs(Math.atan2(Math.sin(a - gapAt), Math.cos(a - gapAt)));
    if (diff > Math.PI / 8) {
      out.push({ x: cx, z: cz, hx: side / 2, ...rail });
      continue;
    }
    // split round the gap: two pieces, each from the gap's edge to the side's end
    const half = (side / 2 - gap) / 2;
    if (half <= 0.02) continue;
    for (const k of [-1, 1]) {
      const along = k * (gap + half);
      // the side's own +x direction is (cos a, -sin a) for a box turned by a (three.js yaw)
      out.push({
        x: cx + Math.cos(a) * along,
        z: cz - Math.sin(a) * along,
        hx: half,
        ...rail,
      });
    }
  }
  return out;
}

function addDressing(
  b: Builder,
  plan: HousePlan,
  moduleDef: CollisionInput['moduleDef'],
  onModule?: (m: PlacedModule, solids: Solid[]) => void,
): LadderSpec[] {
  const ladders: LadderSpec[] = [];
  if (!moduleDef) return ladders;
  for (const m of plan.modules) {
    if (!m.key) continue;
    const id = m.key.slice(m.key.indexOf('/') + 1);
    const def = moduleDef(m.key);
    const yaw = degToYaw(m.yaw);
    const s = m.scale ?? { x: 1, y: 1, z: 1 };
    // ladders: the def's meta or anchors, else the table above
    const own = ladderOfDef(def);
    const marks: Omit<LadderSpec, 'id'>[] = own
      ? [own]
      : m.dress
        ? [...(LADDER_MARKERS[id] ?? [])]
        : [];
    marks.forEach((k, i) => {
      const p = rotateY(k.x * s.x, k.z * s.z, yaw);
      const w = b.at(m.x + p.x, m.z + p.z);
      let exit: Vec3 | null = null;
      if (k.exit) {
        const e = rotateY(k.exit.x * s.x, k.exit.z * s.z, yaw);
        const we = b.at(m.x + e.x, m.z + e.z);
        exit = { x: we.x, y: m.y + k.exit.y * s.y, z: we.z };
      }
      ladders.push({
        id: `ladder:${m.key}:${m.level}:${m.x}:${m.z}:${i}`,
        x: w.x,
        z: w.z,
        yaw: k.yaw + yaw + b.frame.yaw,
        halfWidth: k.halfWidth,
        bottomY: m.y + k.bottomY * s.y,
        topY: m.y + k.topY * s.y,
        exit,
      });
    });
    if (!m.dress) continue;
    const platform = def?.meta?.ladder?.platform;
    const box = def?.bbox;
    const rule = platform
      ? { boxes: ringPlatformBoxes(def!.meta!.ladder!, box) }
      : DRESS_RULES.find(([re]) => re.test(id))?.[1];
    if (!rule || !box) continue;
    if (platform) {
      const r = platform.r1;
      const q = platform.r0 * 0.85;
      for (const [x0, x1, z0, z1] of [
        [-r, r, -r, -q],
        [-r, r, q, r],
        [-r, -q, -q, q],
        [q, r, -q, q],
      ] as const) {
        const a = rotateY(x0 * s.x, z0 * s.z, yaw);
        const c = rotateY(x1 * s.x, z1 * s.z, yaw);
        b.quad(
          {
            minX: m.x + Math.min(a.x, c.x),
            maxX: m.x + Math.max(a.x, c.x),
            minZ: m.z + Math.min(a.z, c.z),
            maxZ: m.z + Math.max(a.z, c.z),
          },
          m.y + platform.y * s.y,
          'deck',
        );
      }
    }
    const first = b.solids.length;
    const [x0 = 0, y0 = 0, z0 = 0] = box.min;
    const [x1 = 0, y1 = 0, z1 = 0] = box.max;
    const put = (
      lx: number,
      lz: number,
      hx: number,
      hz: number,
      ly0: number,
      ly1: number,
      turn = 0,
    ): void => {
      // flat things (and things whose top is barely over the floor they stand on) are walked over
      if ((ly1 - ly0) * s.y < MIN_BLOCK_HEIGHT || ly1 * s.y < MIN_BLOCK_HEIGHT) return;
      const o = rotateY(lx * s.x, lz * s.z, yaw);
      b.boxSolid(
        m.x + o.x,
        m.z + o.z,
        hx * s.x,
        hz * s.z,
        yaw + turn,
        m.y + ly0 * s.y,
        m.y + ly1 * s.y,
        'prop',
      );
    };
    if (rule.boxes) {
      for (const q of rule.boxes) put(q.x, q.z, q.hx, q.hz, q.y0, q.y1, q.yaw);
    } else {
      const k = rule.maxHalf ?? Infinity;
      put(
        (x0 + x1) / 2,
        (z0 + z1) / 2,
        Math.min((x1 - x0) / 2, k),
        Math.min((z1 - z0) / 2, k),
        y0,
        y1,
      );
    }
    onModule?.(m, b.solids.slice(first));
  }
  return ladders;
}

export interface DressingFixture extends Fixture {
  level: number;
  key: string;
  y0: number;
  y1: number;
}

export function dressingFixtures(
  plan: HousePlan,
  moduleDef: NonNullable<CollisionInput['moduleDef']>,
): DressingFixture[] {
  const b = new Builder({ x: 0, z: 0, yaw: 0 });
  const out: DressingFixture[] = [];
  addDressing(b, plan, moduleDef, (m, solids) => {
    solids.forEach((s, i) =>
      out.push({
        id: `${m.key}:${m.level}:${m.x}:${m.z}:${i}`,
        key: m.key ?? '',
        level: m.level,
        x: s.x,
        z: s.z,
        hx: s.hx,
        hz: s.hz,
        yaw: s.yaw,
        y0: s.y0,
        y1: s.y1,
      }),
    );
  });
  return out;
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

// Wall pieces round a rectangle, leaving openings (a side and a lateral interval each) free.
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
    // the side minus its openings, as spans along the side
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
    const rect = b.rect(c.rect);
    const path = local.map((p) => {
      const w = b.at(p.x, p.z);
      return { x: w.x, y: p.y, z: w.z };
    });
    out.push({
      connectorId: c.id,
      rect,
      path,
      lowLevel: lo,
      highLevel: hi,
      lowY: levelY(lo),
      highY: levelY(hi),
      halfWidth: STAIR_HALF_WIDTH,
      pieces: stairPieces(path, rect),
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
      // Three walls and the two jambs of the door wall (module frame: +z is the door side).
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
      key: m.key,
      exterior: m.cut?.exterior !== false,
      y: m.y,
    });
  }
  return out;
}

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

// the garage doors of the ground floor
function addGarageDoors(
  b: Builder,
  bp: Blueprint,
  expansions: readonly string[],
): GarageDoorSpec[] {
  const out: GarageDoorSpec[] = [];
  const rooms = roomsOf(bp, expansions, 0);
  for (const door of doorsOf(bp, expansions, 0)) {
    if (door.module !== 'g300') continue;
    const garage = rooms.find((r) => door.rooms.includes(r.id) && !OUTDOOR_KINDS.includes(r.kind));
    if (!garage) continue;
    const across = door.axis === 'z';
    const mid = across
      ? (garage.rect.minZ + garage.rect.maxZ) / 2
      : (garage.rect.minX + garage.rect.maxX) / 2;
    const sign = mid > door.at ? -1 : 1;
    const span = (from: number, to: number): Rect => {
      const lo = Math.min(door.at + sign * from, door.at + sign * to);
      const hi = Math.max(door.at + sign * from, door.at + sign * to);
      const a = door.center - door.width / 2;
      const c = door.center + door.width / 2;
      return across
        ? { minX: a, maxX: c, minZ: lo, maxZ: hi }
        : { minX: lo, maxX: hi, minZ: a, maxZ: c };
    };
    const floor = floorYOfRoom(garage, 0);
    const half = 0.075 + WALL_INFLATE;
    b.rectSolid(span(-half, half), floor + GARAGE_HEAD, floor + WALL_HEIGHT, 'wall');
    for (let i = 0; i < RAMP_STRIPS; i++) {
      const y = floor + ((TERRAIN_Y - floor) * (i + 0.5)) / RAMP_STRIPS;
      b.quad(
        span((GARAGE_RAMP * i) / RAMP_STRIPS, (GARAGE_RAMP * (i + 1)) / RAMP_STRIPS),
        y,
        'deck',
      );
    }
    // the yard outside it (its rectangle touches the wall there): does it run out to the lot's
    // front?
    const outside = {
      x: across ? door.center : door.at + sign * 0.5,
      z: across ? door.at + sign * 0.5 : door.center,
    };
    const yard = rooms.find(
      (r) =>
        OUTDOOR_KINDS.includes(r.kind) &&
        outside.x >= r.rect.minX &&
        outside.x <= r.rect.maxX &&
        outside.z >= r.rect.minZ &&
        outside.z <= r.rect.maxZ,
    );
    const p = across ? b.at(door.center, door.at) : b.at(door.at, door.center);
    const d = across ? rotateY(0, sign, b.frame.yaw) : rotateY(sign, 0, b.frame.yaw);
    out.push({
      id: `garage:${door.id}`,
      x: p.x,
      z: p.z,
      yaw: (across ? 0 : Math.PI / 2) + b.frame.yaw,
      width: door.width,
      y: floor,
      groundY: TERRAIN_Y,
      out: { x: d.x, z: d.z },
      roomId: garage.id,
      toStreet: !yard || yard.rect.minZ < 1,
    });
  }
  return out;
}

export function garageGate(d: GarageDoorSpec): Solid {
  return {
    x: d.x,
    z: d.z,
    hx: d.width / 2,
    hz: 0.08,
    yaw: d.yaw,
    y0: d.groundY,
    y1: d.y + GARAGE_HEAD,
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
  addFloorsAndWalls(b, bp, expansions, plan.pit, input.garageDoors);
  const garages = input.garageDoors ? addGarageDoors(b, bp, expansions) : undefined;
  addItems(b, plan, input.movingCars);
  addPool(b, plan);
  addRails(b, plan);
  const ladders = addDressing(b, plan, input.moduleDef);
  addPorch(b, plan);
  const steps = addThresholds(b, bp, expansions, plan.porch);
  const stairs = addStairs(b, bp, input.stairPaths);
  const shafts = addShafts(b, bp);
  const doors = doorSpecs(b, plan);
  const bounds = input.bounds ?? DEFAULT_BOUNDS;
  const solids = [...b.solids];
  if (input.street) addStreet(solids, input.street);
  // The lawn: one big quad at the terrain height, with a hole over the basement (the stairs go down
  // under it).
  const lawn = {
    minX: bounds.minX - 2,
    maxX: bounds.maxX + 2,
    minZ: bounds.minZ - 2,
    maxZ: bounds.maxZ + 2,
  };
  const pit = plan.pit ? [b.rect(plan.pit)] : [];
  if (plan.pit) {
    const cellars = levelsOf(bp)
      .filter((l) => l < 0)
      .flatMap((l) => roomsOf(bp, expansions, l).map((r) => r.rect));
    for (const r of subtractRects(plan.pit, cellars)) b.quad(r, TERRAIN_Y, 'terrain');
  }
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
    ...(garages ? { garages } : {}),
    steps,
    ladders,
    bounds,
    levels: levelsOf(bp),
  };
}

export function levelOfY(y: number): number {
  return Math.round((y - 0.1) / FLOOR_HEIGHT) + 0;
}

const FLIGHT_HALF_WIDTH = 0.8;
const SAME_DIR = 0.995;

export function stairPieces(path: readonly Vec3[], rect: Rect): StairPiece[] {
  type Seg = { a: Vec3; b: Vec3; ux: number; uz: number; len: number; slope: number };
  const segs: Seg[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Vec3;
    const b = path[i] as Vec3;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-6) continue;
    segs.push({
      a,
      b,
      ux: (b.x - a.x) / len,
      uz: (b.z - a.z) / len,
      len,
      slope: (b.y - a.y) / len,
    });
  }
  const runs: Seg[][] = [];
  for (const s of segs) {
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    if (
      last &&
      prev &&
      prev.ux * s.ux + prev.uz * s.uz > SAME_DIR &&
      Math.abs(prev.slope - s.slope) < 0.05
    )
      last.push(s);
    else runs.push([s]);
  }
  const flights = runs.filter((r) => r.length >= 2 || runs.length === 1);
  const out: StairPiece[] = [];
  let floorY = path[0]?.y ?? 0;
  for (let i = 0; i < flights.length; i++) {
    const f = flights[i] as Seg[];
    const first = f[0] as Seg;
    const last = f[f.length - 1] as Seg;
    const { ux, uz, slope } = first;
    // carry the ramp back down to the height it starts from (the floor, or the landing before it)
    const back = slope > 1e-6 ? Math.max(0, (first.a.y - floorY) / slope) : 0;
    const sx = first.a.x - ux * back;
    const sz = first.a.z - uz * back;
    const ex = last.b.x;
    const ez = last.b.z;
    const hl = Math.hypot(ex - sx, ez - sz) / 2;
    out.push({
      cx: (sx + ex) / 2,
      cz: (sz + ez) / 2,
      ux,
      uz,
      hl,
      hw: FLIGHT_HALF_WIDTH,
      y0: Math.min(floorY, first.a.y),
      y1: last.b.y,
      kind: 'flight',
    });
    const next = flights[i + 1];
    if (!next) break;
    // the landing: the footprint past this flight's end and before the next flight's start
    const n0 = next[0] as Seg;
    const land = halfPlaneRect(
      halfPlaneRect(rect, last.b.x, last.b.z, ux, uz),
      n0.a.x,
      n0.a.z,
      -n0.ux,
      -n0.uz,
    );
    if (land) {
      out.push({
        cx: (land.minX + land.maxX) / 2,
        cz: (land.minZ + land.maxZ) / 2,
        ux: 1,
        uz: 0,
        hl: (land.maxX - land.minX) / 2,
        hw: (land.maxZ - land.minZ) / 2,
        y0: last.b.y,
        y1: last.b.y,
        kind: 'landing',
      });
    }
    floorY = last.b.y;
  }
  return out;
}

function halfPlaneRect(
  r: Rect | null,
  px: number,
  pz: number,
  nx: number,
  nz: number,
): Rect | null {
  if (!r) return null;
  const out = { ...r };
  if (Math.abs(nx) > 0.9) {
    if (nx > 0) out.minX = Math.max(out.minX, px);
    else out.maxX = Math.min(out.maxX, px);
  } else if (Math.abs(nz) > 0.9) {
    if (nz > 0) out.minZ = Math.max(out.minZ, pz);
    else out.maxZ = Math.min(out.maxZ, pz);
  } else return null;
  return out.maxX - out.minX > 1e-3 && out.maxZ - out.minZ > 1e-3 ? out : null;
}

export function pieceHeightAt(p: StairPiece, x: number, z: number, eps = 0.03): number | null {
  const dx = x - p.cx;
  const dz = z - p.cz;
  const a = dx * p.ux + dz * p.uz;
  const l = -dx * p.uz + dz * p.ux;
  if (Math.abs(a) > p.hl + eps || Math.abs(l) > p.hw + eps) return null;
  if (p.y0 === p.y1 || p.hl < 1e-6) return p.y1;
  const t = Math.max(0, Math.min(1, (a + p.hl) / (2 * p.hl)));
  return p.y0 + (p.y1 - p.y0) * t;
}

export function stairHeightAt(
  s: StairGround,
  x: number,
  z: number,
  below = Infinity,
  near?: number,
): number | null {
  const r = s.rect;
  const eps = 0.02;
  if (x < r.minX - eps || x > r.maxX + eps || z < r.minZ - eps || z > r.maxZ + eps) return null;
  let best: number | null = null;
  for (const p of s.pieces) {
    const h = pieceHeightAt(p, x, z);
    if (h === null || h > below) continue;
    if (
      best === null ||
      (near === undefined ? h > best : Math.abs(h - near) < Math.abs(best - near))
    )
      best = h;
  }
  return best;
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
