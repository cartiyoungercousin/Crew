// Highmoor Castle's own pieces as plain data (the Castle tier)

import {
  OUTDOOR_KINDS,
  doorsOf,
  levelsOf,
  roomsOf,
  windowsOf,
  type Blueprint,
  type BlueprintRoom,
  type Fixture,
} from '@shared/home/blueprint';
import type { CatalogItem } from '@shared/home/catalog';
import { rectsOverlap, type Rect } from '@shared/home/geometry';
import { itemCover, type PlacedItem } from '@shared/home/layout';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { TERRAIN_Y } from '../moduleIndex';
import type { LightSource } from '../plan';

/** A box the player collides with, in lot metres (axis aligned in the lot frame) */
export interface CastleSolid {
  rect: Rect;
  y0: number;
  y1: number;
  what: string;
}

export interface MoatPlan {
  strips: Rect[];
  waterY: number;
  floorY: number;
}

export interface BridgePlan {
  x0: number;
  x1: number;
  // The far (street) end and the hinge at the gate.
  zOuter: number;
  zHinge: number;
  y: number;
  thickness: number;
  anchors: { x: number; y: number; z: number }[];
  surround: SurroundPlan;
}

export interface SurroundPlan {
  zFront: number;
  zBack: number;
  // the jambs' width, and the air between the deck and the stone.
  jamb: number;
  gap: number;
  /** The underside of the head, and its height */
  yHead: number;
  head: number;
}

export interface PortcullisPlan {
  x0: number;
  x1: number;
  // The plane it slides in (inside the facade layer of the gate wall).
  z: number;
  y0: number;
  y1: number;
  lift: number;
}

export interface SpirePlan {
  x: number;
  z: number;
  /** Base radius (the octagon's corners overhang the tower's walls a little) and height */
  r: number;
  y: number;
  h: number;
  level: number;
}

export interface FlagPlan {
  x: number;
  z: number;
  // Foot of the pole (absolute y) and its height.
  y: number;
  h: number;
  level: number;
  w: number;
  fh: number;
  color: string;
}

export interface WallPiece {
  x: number;
  z: number;
  y: number;
  yaw: 0 | 90 | 180 | 270;
  w: number;
  h: number;
  level: number;
  color: string;
}

export interface ChandelierPlan {
  x: number;
  z: number;
  y: number;
  ceilingY: number;
  r: number;
  level: number;
}

export interface BeamPlan {
  x: number;
  z: number;
  sx: number;
  sz: number;
  y: number;
  level: number;
}

export const BEAM = { spacing: 2.0, depth: 0.2, width: 0.18 } as const;

export interface TorchPlan {
  x: number;
  y: number;
  z: number;
  yaw: 0 | 90 | 180 | 270;
  level: number;
}

export interface CastlePlan {
  moat: MoatPlan;
  bridge: BridgePlan;
  portcullis: PortcullisPlan;
  spires: SpirePlan[];
  flags: FlagPlan[];
  torches: TorchPlan[];
  chandeliers: ChandelierPlan[];
  beams: BeamPlan[];
  tapestries: WallPiece[];
  banners: WallPiece[];
  fixtures: Fixture[];
  // Always solid: the moat's banks, the bridge's side rails, the fixtures.
  solids: CastleSolid[];
  gateSolids: CastleSolid[];
  /** Where the player works the gate (E): a winch beside the arch, inside and outside */
  winches: { x: number; z: number; y: number; level: number }[];
  /** The lamps the house lights at night (torches, chandeliers), for HousePlan.lights */
  lights: LightSource[];
}

const TALL_FIXTURES: readonly Fixture['kind'][] = [
  'fireplace',
  'hearth',
  'barrels',
  'forge',
  'coppers',
  'still',
  'toolrack',
];
// How high a fixture is solid (metres); the rest as high as a person.
const FIXTURE_HEIGHT: Partial<Record<Fixture['kind'], number>> = {
  fireplace: 3.0,
  hearth: 3.0,
  forge: 3.0,
  coppers: 2.2,
  barrels: 1.6,
  still: 1.6,
  grindstone: 1.1,
  anvil: 0.95,
  trough: 0.6,
  bath: 0.6,
};

export const MOAT = {
  depth: 0.6,
  front: [6, 8],
  sideIn: 2.5,
  sideOut: 0.4,
  back: [47, 47.9],
} as const;
// the bridge deck's hinge stands a quarter metre in front of the gate wall's line
export const HINGE_SETBACK = 0.25;
export const GATE_FACE = 0.135;
export const GATE_ARCH_H = 2.6;

export const BANNER_COLORS = ['#7d2a2e', '#2f4a7a', '#2f6a4a'] as const;
export const GOLD = '#d9a93a';

const rect = (minX: number, minZ: number, maxX: number, maxZ: number): Rect => ({
  minX,
  minZ,
  maxX,
  maxZ,
});

const levelY = (level: number): number => level * FLOOR_HEIGHT;

export function isCastle(bp: Pick<Blueprint, 'style'>): boolean {
  return bp.style === 'castle';
}

// The bounding box of the ground floor's indoor rooms (the castle's walls).
export function castleFootprint(bp: Blueprint): Rect {
  const rs = roomsOf(bp, [], 0).filter((r) => !OUTDOOR_KINDS.includes(r.kind));
  return {
    minX: Math.min(...rs.map((r) => r.rect.minX)),
    maxX: Math.max(...rs.map((r) => r.rect.maxX)),
    minZ: Math.min(...rs.map((r) => r.rect.minZ)),
    maxZ: Math.max(...rs.map((r) => r.rect.maxZ)),
  };
}

const room = (bp: Blueprint, id: string): BlueprintRoom | undefined =>
  roomsOf(bp).find((r) => r.id === id);
const levelOfRoom = (bp: Blueprint, id: string): number =>
  bp.floors.find((f) => f.rooms.some((r) => r.id === id))?.level ?? 0;

export function freeSpans(
  bp: Blueprint,
  r: BlueprintRoom,
  side: 'N' | 'S' | 'W' | 'E',
  margin = 0.4,
): [number, number][] {
  const level = levelOfRoom(bp, r.id);
  const axis = side === 'N' || side === 'S' ? 'z' : 'x';
  const at =
    side === 'N'
      ? r.rect.minZ
      : side === 'S'
        ? r.rect.maxZ
        : side === 'W'
          ? r.rect.minX
          : r.rect.maxX;
  const lo = axis === 'z' ? r.rect.minX : r.rect.minZ;
  const hi = axis === 'z' ? r.rect.maxX : r.rect.maxZ;
  const blocked: [number, number][] = [...doorsOf(bp, [], level), ...windowsOf(bp, level)]
    .filter((o) => o.axis === axis && Math.abs(o.at - at) < 1e-6)
    .map((o) => [o.center - o.width / 2 - margin, o.center + o.width / 2 + margin]);
  // the stairs standing against this wall (in this room) block it too
  const inRoom = (q: Rect): boolean =>
    q.minX >= r.rect.minX - 1e-6 &&
    q.maxX <= r.rect.maxX + 1e-6 &&
    q.minZ >= r.rect.minZ - 1e-6 &&
    q.maxZ <= r.rect.maxZ + 1e-6;
  for (const c of bp.connectors) {
    if (!c.levels.includes(level) || !inRoom(c.rect)) continue;
    const near =
      axis === 'z'
        ? Math.min(Math.abs(c.rect.minZ - at), Math.abs(c.rect.maxZ - at)) < 0.8
        : Math.min(Math.abs(c.rect.minX - at), Math.abs(c.rect.maxX - at)) < 0.8;
    if (near)
      blocked.push(
        axis === 'z'
          ? [c.rect.minX - margin, c.rect.maxX + margin]
          : [c.rect.minZ - margin, c.rect.maxZ + margin],
      );
  }
  for (const f of bp.fixtures ?? []) {
    // only what rises up the wall blocks it (a fireplace's hood, a barrel rack)
    if (f.level !== level || !TALL_FIXTURES.includes(f.kind) || !inRoom(f.rect)) continue;
    blocked.push(
      axis === 'z'
        ? [f.rect.minX - margin, f.rect.maxX + margin]
        : [f.rect.minZ - margin, f.rect.maxZ + margin],
    );
  }
  blocked.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cur = lo + margin;
  for (const [a, b] of blocked) {
    if (a > cur) out.push([cur, Math.min(a, hi - margin)]);
    cur = Math.max(cur, b);
  }
  if (cur < hi - margin) out.push([cur, hi - margin]);
  return out.filter(([a, b]) => b - a > 0.05);
}

function onWall(
  bp: Blueprint,
  r: BlueprintRoom,
  side: 'N' | 'S' | 'W' | 'E',
  w: number,
  h: number,
  y: number,
  color: string,
  inset = 0.09,
): WallPiece | null {
  const spans = freeSpans(bp, r, side).filter(([a, b]) => b - a >= w);
  if (spans.length === 0) return null;
  const [a, b] = spans.reduce((best, s) => (s[1] - s[0] > best[1] - best[0] ? s : best));
  const c = (a + b) / 2;
  const level = levelOfRoom(bp, r.id);
  const yaw = ({ N: 0, S: 180, W: 90, E: 270 } as const)[side];
  const x = side === 'W' ? r.rect.minX + inset : side === 'E' ? r.rect.maxX - inset : c;
  const z = side === 'N' ? r.rect.minZ + inset : side === 'S' ? r.rect.maxZ - inset : c;
  return { x, z, y: levelY(level) + y, yaw, w, h, level, color };
}

export function castlePlan(bp: Blueprint): CastlePlan | null {
  if (!isCastle(bp)) return null;
  const fp = castleFootprint(bp);
  const solids: CastleSolid[] = [];
  const gateSolids: CastleSolid[] = [];
  const lights: LightSource[] = [];

  // ---- the moat: front, both sides, the back of the lot
  const [f0, f1] = MOAT.front;
  const [b0, b1] = MOAT.back;
  const xL0 = MOAT.sideOut;
  const xL1 = MOAT.sideIn;
  const xR0 = 40 - MOAT.sideIn;
  const xR1 = 40 - MOAT.sideOut;
  const strips = [
    rect(xL0, f0, xR1, f1),
    rect(xL0, f1, xL1, b0),
    rect(xR0, f1, xR1, b0),
    rect(xL0, b0, xR1, b1),
  ];
  const waterY = TERRAIN_Y - MOAT.depth;
  const moat: MoatPlan = { strips, waterY, floorY: waterY - 0.6 };

  // ---- the drawbridge over the front channel, hinged at the gate
  const bridgeRoom = room(bp, 'drawbridge');
  const front = doorsOf(bp, [], 0).find((d) => d.id === 'front');
  const gateZ = front?.at ?? 9.5;
  const gx = front?.center ?? 20;
  const gw = front?.width ?? 2;
  const bx0 = bridgeRoom?.rect.minX ?? gx - 2;
  const bx1 = bridgeRoom?.rect.maxX ?? gx + 2;
  const deckY = TERRAIN_Y + 0.14;
  const zOuter = bridgeRoom?.rect.minZ ?? f0;
  const zHinge = gateZ - HINGE_SETBACK;
  const surround: SurroundPlan = {
    zFront: zHinge - 0.27,
    zBack: gateZ - GATE_FACE + 0.01,
    jamb: 0.34,
    gap: 0.02,
    yHead: deckY + (zHinge - zOuter) + 0.06,
    head: 0.4,
  };
  const bridge: BridgePlan = {
    x0: bx0,
    x1: bx1,
    zOuter,
    zHinge,
    y: deckY,
    thickness: 0.22,
    anchors: [bx0 + 0.3, bx1 - 0.3].map((x) => ({
      x,
      y: surround.yHead + surround.head - 0.09,
      z: surround.zFront + 0.1,
    })),
    surround,
  };
  const portcullis: PortcullisPlan = {
    x0: gx - gw / 2,
    x1: gx + gw / 2,
    z: gateZ - 0.095,
    y0: 0,
    y1: GATE_ARCH_H,
    lift: GATE_ARCH_H - 0.12,
  };

  // the banks (outer and inner edge of every channel), open where the bridge crosses the front one
  const bank = (r: Rect, what: string): void => {
    solids.push({ rect: r, y0: TERRAIN_Y - 2, y1: TERRAIN_Y + 1.1, what });
  };
  const t = 0.12;
  // front: the street-side bank and the castle-side bank, each in two pieces round the bridge
  for (const [a, c] of [
    [xL0, bx0],
    [bx1, xR1],
  ] as const) {
    bank(rect(a, f0 - t, c, f0 + t), 'moat bank (front, outer)');
    bank(rect(a, f1 - t, c, f1 + t), 'moat bank (front, inner)');
  }
  bank(rect(xL0 - t, f0, xL0 + t, b1), 'moat bank (west, outer)');
  bank(rect(xL1 - t, f1, xL1 + t, b0), 'moat bank (west, inner)');
  bank(rect(xR1 - t, f0, xR1 + t, b1), 'moat bank (east, outer)');
  bank(rect(xR0 - t, f1, xR0 + t, b0), 'moat bank (east, inner)');
  bank(rect(xL0, b1 - t, xR1, b1 + t), 'moat bank (back, outer)');
  bank(rect(xL1, b0 - t, xR0, b0 + t), 'moat bank (back, inner)');
  // the bridge's side rails over the water
  solids.push({
    rect: rect(bx0 - 0.1, f0, bx0 + 0.06, f1 + 0.2),
    y0: TERRAIN_Y - 2,
    y1: TERRAIN_Y + 1.1,
    what: 'bridge rail (west)',
  });
  solids.push({
    rect: rect(bx1 - 0.06, f0, bx1 + 0.1, f1 + 0.2),
    y0: TERRAIN_Y - 2,
    y1: TERRAIN_Y + 1.1,
    what: 'bridge rail (east)',
  });
  // the surround's jambs
  for (const [a, c] of [
    [bx0 - surround.gap - surround.jamb, bx0 - surround.gap],
    [bx1 + surround.gap, bx1 + surround.gap + surround.jamb],
  ] as const)
    solids.push({
      rect: rect(a, surround.zFront, c, gateZ),
      y0: TERRAIN_Y - 2,
      y1: surround.yHead,
      what: 'gate jamb',
    });
  gateSolids.push({
    rect: rect(bx0, f0 - t, bx1, f0 + t),
    y0: TERRAIN_Y - 2,
    y1: TERRAIN_Y + 1.1,
    what: 'raised bridge (street bank)',
  });
  gateSolids.push({
    rect: rect(bx0, f1 - t, bx1, zHinge),
    y0: TERRAIN_Y - 2,
    y1: deckY + (zHinge - zOuter),
    what: 'raised bridge (castle bank)',
  });
  gateSolids.push({
    rect: rect(gx - gw / 2, gateZ - 0.14, gx + gw / 2, gateZ - 0.05),
    y0: 0,
    y1: GATE_ARCH_H,
    what: 'portcullis',
  });

  // the winches (E) either side of the arch: outside on the bank past the surround, inside in the
  // gate passage
  const winches = [
    { x: bx1 + 0.85, z: gateZ - 0.45, y: TERRAIN_Y, level: 0 },
    { x: gx + gw / 2 + 0.55, z: gateZ + 0.7, y: 0, level: 0 },
  ];
  for (const w of winches)
    solids.push({
      rect: rect(w.x - 0.33, w.z - 0.18, w.x + 0.33, w.z + 0.18),
      y0: w.y,
      y1: w.y + 0.95,
      what: 'winch',
    });

  const spires: SpirePlan[] = [];
  for (const rf of bp.roofs.filter((r) => r.kind === 'flat')) {
    const w = rf.rect.maxX - rf.rect.minX;
    const d = rf.rect.maxZ - rf.rect.minZ;
    if (Math.abs(w - d) > 1e-6 || w > 12) continue; // the square towers only
    spires.push({
      x: (rf.rect.minX + rf.rect.maxX) / 2,
      z: (rf.rect.minZ + rf.rect.maxZ) / 2,
      r: (w / 2) * 1.16,
      y: levelY(rf.level + 1) + 1.5,
      h: w * 0.85,
      level: rf.level,
    });
  }
  const flags: FlagPlan[] = [];
  const top = Math.max(...levelsOf(bp));
  roomsOf(bp)
    .filter((r) => r.kind === 'terrace')
    .forEach((r) => {
      const level = levelOfRoom(bp, r.id);
      const w = r.rect.maxX - r.rect.minX;
      const d = r.rect.maxZ - r.rect.minZ;
      // the open tower tops (square terraces with nothing over them, above the wall-walk) and the
      // lookout
      if (Math.abs(w - d) > 1e-6 || level < 5) return;
      // the corner away from the stair turret
      const stair = bp.connectors.find(
        (c) =>
          c.kind === 'stairs' &&
          c.levels.includes(level) &&
          c.rect.minX >= r.rect.minX &&
          c.rect.maxX <= r.rect.maxX &&
          c.rect.minZ >= r.rect.minZ &&
          c.rect.maxZ <= r.rect.maxZ,
      );
      const sx = stair
        ? (stair.rect.minX + stair.rect.maxX) / 2 < (r.rect.minX + r.rect.maxX) / 2
          ? 1
          : -1
        : 1;
      const sz = stair
        ? (stair.rect.minZ + stair.rect.maxZ) / 2 < (r.rect.minZ + r.rect.maxZ) / 2
          ? 1
          : -1
        : 1;
      const cx = (r.rect.minX + r.rect.maxX) / 2 + sx * (w / 2 - 0.55);
      const cz = (r.rect.minZ + r.rect.maxZ) / 2 + sz * (d / 2 - 0.55);
      const lookout = level === top;
      flags.push({
        x: cx,
        z: cz,
        y: levelY(level),
        h: lookout ? 7.5 : 5,
        level,
        w: lookout ? 2.6 : 1.8,
        fh: lookout ? 1.6 : 1.1,
        color: lookout
          ? BANNER_COLORS[0]
          : BANNER_COLORS[(flags.length + 1) % BANNER_COLORS.length]!,
      });
    });
  for (const s of spires)
    flags.push({
      x: s.x,
      z: s.z,
      y: s.y + s.h - 0.2,
      h: 2.2,
      level: s.level,
      w: 1.1,
      fh: 0.6,
      color: BANNER_COLORS[1],
    });

  // ---- torches: on the gate's jambs and in the passage, on the bridge's piers, round the
  // courtyard
  const torches: TorchPlan[] = [];
  const jambMid = surround.gap + surround.jamb / 2;
  for (const x of [bx0 - jambMid, bx1 + jambMid])
    torches.push({ x, y: 2.2, z: surround.zFront - 0.13, yaw: 180, level: 0 });
  const passage = room(bp, 'gatehall');
  if (passage) {
    const midZ = (passage.rect.minZ + passage.rect.maxZ) / 2;
    torches.push({ x: passage.rect.minX + 0.12, y: 2.0, z: midZ, yaw: 90, level: 0 });
    torches.push({ x: passage.rect.maxX - 0.12, y: 2.0, z: midZ, yaw: 270, level: 0 });
  }
  torches.push({ x: bx0 - 0.25, y: TERRAIN_Y + 1.6, z: f0 - 0.35, yaw: 0, level: 0 });
  torches.push({ x: bx1 + 0.25, y: TERRAIN_Y + 1.6, z: f0 - 0.35, yaw: 0, level: 0 });
  // round the courtyard: on the free stretches of the ranges' courtyard walls, about every 6 m
  for (const id of ['hall', 'playroom', 'cardroom', 'garage']) {
    const r = room(bp, id);
    if (!r) continue;
    const side: 'E' | 'W' | 'N' = id === 'hall' ? 'E' : id === 'garage' ? 'N' : 'W';
    for (const [a, b] of freeSpans(bp, r, side, 0.6)) {
      if (b - a < 0.6) continue;
      const c = (a + b) / 2;
      const out = 0.25;
      const t: TorchPlan =
        side === 'E'
          ? { x: r.rect.maxX + out, y: 2.2, z: c, yaw: 90, level: 0 }
          : side === 'W'
            ? { x: r.rect.minX - out, y: 2.2, z: c, yaw: 270, level: 0 }
            : { x: c, y: 2.2, z: r.rect.minZ - out, yaw: 180, level: 0 };
      // only where the wall faces the courtyard (the hall's east wall also has the coach house
      // behind its north end)
      const indoor = roomsOf(bp, [], 0).some(
        (q) =>
          !OUTDOOR_KINDS.includes(q.kind) &&
          t.x > q.rect.minX &&
          t.x < q.rect.maxX &&
          t.z > q.rect.minZ &&
          t.z < q.rect.maxZ,
      );
      if (!indoor) torches.push(t);
    }
  }
  for (const t0 of torches)
    lights.push({ x: t0.x, y: t0.y + 0.25, z: t0.z, level: t0.level, kind: 'lantern' });

  // the forge lights the smithy
  for (const f of bp.fixtures ?? [])
    if (f.kind === 'forge')
      lights.push({
        x: (f.rect.minX + f.rect.maxX) / 2,
        y: levelY(f.level) + 1.3,
        z: (f.rect.minZ + f.rect.maxZ) / 2,
        level: f.level,
        kind: 'lantern',
      });

  const chandeliers: ChandelierPlan[] = [];
  const overStair = (level: number, x: number, z: number): boolean =>
    bp.connectors.some(
      (c) =>
        c.levels.includes(level) &&
        x > c.rect.minX - 1 &&
        x < c.rect.maxX + 1 &&
        z > c.rect.minZ - 1 &&
        z < c.rect.maxZ + 1,
    );
  for (const f of bp.floors)
    for (const r of f.rooms) {
      const w = r.rect.maxX - r.rect.minX;
      const d = r.rect.maxZ - r.rect.minZ;
      if (OUTDOOR_KINDS.includes(r.kind) || w < 2.5 || d < 2.5) continue;
      const level = f.level;
      const long = d >= w;
      const len = long ? d : w;
      const n = Math.max(1, Math.floor(len / 7.5));
      const ring = Math.min(0.7, Math.min(w, d) / 6);
      const ceilingY = levelY(level) + 3.0;
      let hung = 0;
      // the even spots down the room
      const spots: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        spots.push(
          long
            ? [(r.rect.minX + r.rect.maxX) / 2, r.rect.minZ + len * u]
            : [r.rect.minX + len * u, (r.rect.minZ + r.rect.maxZ) / 2],
        );
      }
      const spare: [number, number][] = [
        [r.rect.minX + w * 0.65, r.rect.minZ + d * 0.35],
        [r.rect.minX + w * 0.35, r.rect.minZ + d * 0.35],
        [r.rect.minX + w * 0.65, r.rect.minZ + d * 0.65],
        [r.rect.minX + w * 0.35, r.rect.minZ + d * 0.65],
      ];
      for (const [x, z] of [...spots, ...spare]) {
        if (hung >= n || overStair(level, x, z)) continue;
        chandeliers.push({ x, z, y: ceilingY - 0.62, ceilingY, r: ring, level });
        lights.push({ x, y: ceilingY - 0.6, z, level, kind: 'chandelier', ceilingY, rod: 0.6 });
        hung++;
      }
    }

  // ---- timber beams across every indoor room's ceiling, spanning the short way, none over a stair
  // well
  const beams: BeamPlan[] = [];
  for (const f of bp.floors)
    for (const r of f.rooms) {
      if (OUTDOOR_KINDS.includes(r.kind)) continue;
      const level = f.level;
      const w = r.rect.maxX - r.rect.minX;
      const d = r.rect.maxZ - r.rect.minZ;
      const long = d >= w;
      const len = long ? d : w;
      const span = long ? w : d;
      const n = Math.floor(len / BEAM.spacing);
      const y = levelY(level) + 3.0 - BEAM.depth / 2;
      for (let i = 0; i < n; i++) {
        const t = (long ? r.rect.minZ : r.rect.minX) + (len * (i + 0.5)) / n;
        const b: BeamPlan = long
          ? { x: (r.rect.minX + r.rect.maxX) / 2, z: t, sx: span, sz: BEAM.width, y, level }
          : { x: t, z: (r.rect.minZ + r.rect.maxZ) / 2, sx: BEAM.width, sz: span, y, level };
        const g = 0.35;
        const hitsStair = bp.connectors.some(
          (c) =>
            c.levels.includes(level) &&
            c.levels.includes(level + 1) &&
            b.x + b.sx / 2 > c.rect.minX - g &&
            b.x - b.sx / 2 < c.rect.maxX + g &&
            b.z + b.sz / 2 > c.rect.minZ - g &&
            b.z - b.sz / 2 < c.rect.maxZ + g,
        );
        if (!hitsStair) beams.push(b);
      }
    }

  // ---- tapestries in the great hall (behind the throne, along the walls) and the long gallery
  const tapestries: WallPiece[] = [];
  const hall = room(bp, 'hall');
  if (hall) {
    const t1 = onWall(bp, hall, 'S', 3.2, 2.2, 0.55, BANNER_COLORS[0]);
    if (t1) tapestries.push(t1);
    for (const [side, color] of [
      ['W', BANNER_COLORS[2]],
      ['E', BANNER_COLORS[1]],
    ] as const) {
      const p = onWall(bp, hall, side, 1.4, 2.0, 0.65, color);
      if (p) tapestries.push(p);
    }
  }
  const gallery = room(bp, 'skylobby');
  if (gallery) {
    const p = onWall(bp, gallery, 'W', 1.4, 1.9, 0.7, BANNER_COLORS[1]);
    if (p) tapestries.push(p);
  }
  let ti = 0;
  for (const f of bp.floors)
    for (const r of f.rooms) {
      if (OUTDOOR_KINDS.includes(r.kind) || ['hall', 'skylobby'].includes(r.id)) continue;
      if (['garage', 'basement', 'hall'].includes(r.kind)) continue;
      const area = (r.rect.maxX - r.rect.minX) * (r.rect.maxZ - r.rect.minZ);
      if (area < 30) continue;
      let best: WallPiece | null = null;
      for (const side of ['N', 'S', 'W', 'E'] as const) {
        const p = onWall(bp, r, side, 1.3, 1.7, 0.75, BANNER_COLORS[ti % BANNER_COLORS.length]!);
        if (p && (!best || p.w > best.w)) best = p;
      }
      if (best) {
        tapestries.push(best);
        ti++;
      }
    }
  const banners: WallPiece[] = [];
  for (const dx of [-3.6, 3.6]) {
    banners.push({
      x: gx + dx,
      z: gateZ - 0.24,
      y: levelY(1) + 2.6,
      yaw: 180,
      w: 1.1,
      h: 3.6,
      level: 1,
      color: BANNER_COLORS[0],
    });
  }

  // ---- fixtures: solid, from the floor up
  const fixtures = bp.fixtures ?? [];
  for (const f of fixtures) {
    const h = FIXTURE_HEIGHT[f.kind] ?? 1.8;
    solids.push({
      rect: f.rect,
      y0: levelY(f.level) - (f.level === 0 && isYard(bp, f) ? 0.3 : 0),
      y1: levelY(f.level) + h,
      what: `fixture ${f.id}`,
    });
  }
  void fp;
  return {
    moat,
    bridge,
    portcullis,
    spires,
    flags,
    torches,
    chandeliers,
    beams,
    tapestries,
    banners,
    fixtures,
    solids,
    gateSolids,
    winches,
    lights,
  };
}

function isYard(bp: Blueprint, f: Fixture): boolean {
  return roomsOf(bp, [], f.level).some(
    (r) =>
      r.kind === 'yard' &&
      f.rect.minX >= r.rect.minX &&
      f.rect.maxX <= r.rect.maxX &&
      f.rect.minZ >= r.rect.minZ &&
      f.rect.maxZ <= r.rect.maxZ,
  );
}

export function fixtureFloorY(bp: Blueprint, f: Fixture): number {
  return isYard(bp, f) ? TERRAIN_Y : levelY(f.level);
}

export function tapestryWallPieces(
  bp: Blueprint,
  plan: Pick<CastlePlan, 'tapestries'>,
): { roomId: string; level: number; x: number; z: number; yaw: number; width: number }[] {
  const out: { roomId: string; level: number; x: number; z: number; yaw: number; width: number }[] =
    [];
  for (const t of plan.tapestries) {
    const yaw = (t.yaw * Math.PI) / 180;
    const px = t.x + Math.sin(yaw) * 0.3;
    const pz = t.z + Math.cos(yaw) * 0.3;
    const room = roomsOf(bp, [], t.level).find(
      (r) =>
        !OUTDOOR_KINDS.includes(r.kind) &&
        px > r.rect.minX &&
        px < r.rect.maxX &&
        pz > r.rect.minZ &&
        pz < r.rect.maxZ,
    );
    if (room) out.push({ roomId: room.id, level: t.level, x: t.x, z: t.z, yaw, width: t.w });
  }
  return out;
}

export function tapestryRect(t: Pick<WallPiece, 'x' | 'z' | 'yaw' | 'w'>): Rect {
  const a = t.w / 2 + 0.1;
  // (never through the wall: what stands on its other side is in another room)
  const yaw = (t.yaw * Math.PI) / 180;
  const u = Math.round(Math.sin(yaw)) * 0.45;
  const v = Math.round(Math.cos(yaw)) * 0.45;
  return v !== 0
    ? { minX: t.x - a, maxX: t.x + a, minZ: Math.min(t.z, t.z + v), maxZ: Math.max(t.z, t.z + v) }
    : { minX: Math.min(t.x, t.x + u), maxX: Math.max(t.x, t.x + u), minZ: t.z - a, maxZ: t.z + a };
}

export function freeTapestries(
  tapestries: readonly WallPiece[],
  items: readonly { item: PlacedItem; cat: CatalogItem; level: number }[],
): WallPiece[] {
  return tapestries.filter((t) => {
    const rect = tapestryRect(t);
    return !items.some((i) => {
      if (i.level !== t.level || i.cat.walkable) return false;
      if (i.cat.placeOn !== 'wall' && (i.cat.placeOn !== 'floor' || i.cat.height < 1.3))
        return false;
      const cover = itemCover(i.item, i.cat);
      return cover !== null && rectsOverlap(cover, rect);
    });
  });
}

export function castleLights(bp: Blueprint): LightSource[] {
  return castlePlan(bp)?.lights ?? [];
}
