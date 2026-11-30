// The build plan of a house (Crew House C5): everything the world builder will draw, as plain data

import {
  OUTDOOR_KINDS,
  levelOf,
  levelsOf,
  roomsOf,
  type Blueprint,
  type BlueprintRoom,
  type Connector,
  type Roof,
} from '@shared/home/blueprint';
import { poolBasin } from '@shared/home/yard';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { GRID, degToYaw, rotateY, type Rect } from '@shared/home/geometry';
import { snugShift } from '@shared/home/interiorRules';
import type { CatalogLookup, HomeLayout, PlacedItem } from '@shared/home/layout';
import { fitWalls, type WallModule } from '@shared/house/modules';
import { CONNECTOR_MODULES, FLOOR_HEIGHT, openingWidth } from '@shared/house/moduleTable';
import { itemBox } from '@shared/home/overlap';
import { buildAttachments } from './attach';
import { castleLights } from './castle/castlePlan';
import { ceilingPlan, ceilingY } from './ceilings';
import {
  TERRAIN_Y,
  firstExisting,
  hasModule,
  moduleKey,
  resolveFacade,
  resolveStyled,
} from './moduleIndex';

export type PlanClass =
  | 'wall'
  | 'door'
  | 'window'
  | 'corner'
  | 'floor'
  | 'roof'
  | 'parapet'
  | 'deck'
  | 'rail'
  | 'ceiling'
  | 'pool'
  | 'attach'
  | 'stairs';

export interface Paint {
  wallA?: string;
  wainA?: string;
  wallB?: string;
  wainB?: string;
  floorA?: string;
  floorB?: string;
  /** A nameplate's accent strip: the agent's colour */
  accent?: string;
  // A window's curtains and their darker folds (attach.ts, by the wall they hang on).
  curtain?: string;
  curtainFold?: string;
}

export interface CutInfo {
  exterior: boolean;
  /** Outward horizontal direction (exterior walls and corners); zero for interior walls */
  nx: number;
  nz: number;
}

export interface PlacedModule {
  key: string | null;
  // The module id the plan asked for (`w200`, `wall2`...), kept for placeholders and tests.
  id: string;
  cls: PlanClass;
  level: number;
  // Drawn only with the whole house showing (the roof of the top storey, parapets).
  roof: boolean;
  x: number;
  y: number;
  z: number;
  // three.js rotation.y in degrees.
  yaw: number;
  size: { w: number; h: number; d: number };
  paint?: Paint;
  cut?: CutInfo;
  when?: 'always' | 'fullOnly' | 'cutOnly';
  chunk?: string;
  dress?: Dress;
  /** A scale along the module's own axes (a window mask is a 1 x 1 m sheet fitted to its opening) */
  scale?: { x: number; y: number; z: number };
  cast?: boolean;
}

export type Dress = 'interior' | 'shell' | 'mask' | 'roof' | 'ground';

export interface LightSource {
  x: number;
  y: number;
  z: number;
  level: number;
  kind: 'pendant' | 'sconce' | 'lantern' | 'canopy' | 'string' | 'chandelier';
  ceilingY?: number;
  rod?: number;
}

export interface PlanItem {
  item: PlacedItem;
  cat: CatalogItem;
  level: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  roomKind: BlueprintRoom['kind'];
}

export interface PlanConnector {
  connector: Connector;
  key: string | null;
  x: number;
  z: number;
  y: number;
  hidden?: string[];
}

export interface PoolPlan {
  room: Rect;
  basin: Rect;
  // Water plane: centre and size at y = -0.15.
  water: { x: number; z: number; w: number; d: number; y: number };
}

export interface HousePlan {
  levels: number[];
  modules: PlacedModule[];
  items: PlanItem[];
  connectors: PlanConnector[];
  pool: PoolPlan | null;
  /** Stair voids per level (the slab is open here) */
  voids: Map<number, Rect[]>;
  pit: Rect | null;
  indoor: Map<number, Rect[]>;
  lights: LightSource[];
  porch: PorchPlan | null;
  wellPlugs?: WellPlug[];
}

export interface WellPlug {
  /** The level whose slab has the opening (the stair's upper level) */
  level: number;
  rect: Rect;
  modules: PlacedModule[];
}

/** The porch in front of the front door, in lot coordinates */
export interface PorchPlan {
  x0: number;
  x1: number;
  zFront: number;
  zWall: number;
  doorX: number;
}

export const levelY = (level: number): number => level * FLOOR_HEIGHT;

const cell = (v: number): number => Math.round(v / GRID);

export function isOutdoor(room: Pick<BlueprintRoom, 'kind'>): boolean {
  return OUTDOOR_KINDS.includes(room.kind);
}

export const TERRACE_DECK_TOP = 0.045;

export function roomFloorY(room: Pick<BlueprintRoom, 'kind'>, level: number): number {
  if (room.kind === 'terrace' && level >= 1) return levelY(level) + TERRACE_DECK_TOP;
  return level === 0 && room.kind === 'yard' ? TERRAIN_Y : levelY(level);
}

export function rectCenter(r: Rect): { x: number; z: number } {
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

const SIZES = [2, 1, 0.5, 0.25] as const;

export interface Tile {
  size: number;
  // Centre.
  x: number;
  z: number;
}

export function tileRect(rect: Rect, holes: readonly Rect[] = []): Tile[] {
  const x0 = cell(rect.minX);
  const x1 = cell(rect.maxX);
  const z0 = cell(rect.minZ);
  const z1 = cell(rect.maxZ);
  const w = x1 - x0;
  const h = z1 - z0;
  if (w <= 0 || h <= 0) return [];
  const taken = new Uint8Array(w * h);
  for (const hole of holes) {
    for (let z = Math.max(z0, cell(hole.minZ)); z < Math.min(z1, cell(hole.maxZ)); z++)
      for (let x = Math.max(x0, cell(hole.minX)); x < Math.min(x1, cell(hole.maxX)); x++)
        taken[(z - z0) * w + (x - x0)] = 1;
  }
  const out: Tile[] = [];
  for (const size of SIZES) {
    const n = Math.round(size / GRID);
    for (let z = z0; z + n <= z1; z++) {
      if (((z % n) + n) % n !== 0) continue;
      for (let x = x0; x + n <= x1; x++) {
        if (((x % n) + n) % n !== 0) continue;
        let free = true;
        for (let dz = 0; dz < n && free; dz++)
          for (let dx = 0; dx < n; dx++)
            if (taken[(z + dz - z0) * w + (x + dx - x0)]) {
              free = false;
              break;
            }
        if (!free) continue;
        for (let dz = 0; dz < n; dz++)
          for (let dx = 0; dx < n; dx++) taken[(z + dz - z0) * w + (x + dx - x0)] = 1;
        out.push({ size, x: (x + n / 2) * GRID, z: (z + n / 2) * GRID });
      }
    }
  }
  return out;
}

export function runPieces(
  length: number,
  sizes: readonly number[] = SIZES,
): { size: number; at: number }[] {
  let remaining = Math.round(length / GRID);
  let at = 0;
  const out: { size: number; at: number }[] = [];
  for (const size of sizes) {
    const n = Math.round(size / GRID);
    while (remaining >= n) {
      out.push({ size, at: at + size / 2 });
      at += size;
      remaining -= n;
    }
  }
  return out;
}

type PaintLookup = (roomId: string) => { floor: string[]; wall: string[] };

function paintLookup(
  bp: Blueprint,
  layout: HomeLayout,
  catalog: CatalogLookup,
  expansions: readonly string[],
): PaintLookup {
  const rooms = new Map(roomsOf(bp, expansions).map((r) => [r.id, r]));
  const painted = new Map(layout.rooms.map((r) => [r.roomId, r]));
  const colors = (id: string | null | undefined, kind: 'floor' | 'wall'): string[] => {
    const p = id ? catalog(id)?.paint : undefined;
    return p && p.kind === kind ? p.colors : [];
  };
  return (roomId) => {
    const room = rooms.get(roomId);
    const layoutRoom = painted.get(roomId);
    return {
      floor: colors(layoutRoom?.floorMat ?? room?.floorMat, 'floor'),
      wall: colors(layoutRoom?.wallMat ?? room?.wallMat, 'wall'),
    };
  };
}

// An inside wall piece's module
export function insideKey(style: string, id: string): string | null {
  return firstExisting([
    ...(style === 'castle' ? [moduleKey('castle', `i${id}`)] : []),
    moduleKey('interior', id),
  ]);
}

/** A floor tile's module */
export function floorKey(style: string, family: string, sizeId: string): string | null {
  return firstExisting([
    ...(style === 'castle' && family === 'fTile' ? [moduleKey('castle', `fStone${sizeId}`)] : []),
    moduleKey('interior', `${family}${sizeId}`),
    moduleKey('interior', `fWood${sizeId}`),
  ]);
}

const TILED: ReadonlySet<string> = new Set(['floorSlate', 'floorTerracotta', 'floorMarble']);
const CARPETED: ReadonlySet<string> = new Set([
  'floorBlush',
  'floorSage',
  'floorLinen',
  'floorCharcoal',
]);
export function floorFamily(floorMat: string | null | undefined): 'fTile' | 'fCarpet' | 'fWood' {
  if (floorMat && TILED.has(floorMat)) return 'fTile';
  if (floorMat && CARPETED.has(floorMat)) return 'fCarpet';
  return 'fWood';
}

export interface PlanInput {
  blueprint: Blueprint;
  layout: HomeLayout;
  catalog: CatalogLookup;
}

function voidRectsAt(bp: Blueprint, level: number): Rect[] {
  const out: Rect[] = [];
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    const lowest = Math.min(...c.levels);
    if (c.levels.includes(level) && level > lowest) out.push(c.rect);
  }
  return out;
}

/** Elevator shafts stand on every level they serve (the shaft module has its own floor and ceiling) */
function shaftRectsAt(bp: Blueprint, level: number): Rect[] {
  return bp.connectors
    .filter((c) => c.kind === 'elevator' && c.levels.includes(level))
    .map((c) => c.rect);
}

const rectOf = (x0: number, z0: number, x1: number, z1: number): Rect => ({
  minX: x0,
  minZ: z0,
  maxX: x1,
  maxZ: z1,
});

function inset(r: Rect, d: number): Rect {
  return rectOf(r.minX + d, r.minZ + d, r.maxX - d, r.maxZ - d);
}

function placeholderSize(id: string, cls: PlanClass): { w: number; h: number; d: number } {
  const wall = /^wall(\d+)$/.exec(id);
  if (wall) {
    const n = wall[1] as string;
    return { w: n === '2' ? 2 : n === '1' ? 1 : n === '05' ? 0.5 : 0.25, h: 3, d: 0.15 };
  }
  const m = /^[a-z]+(\d+)$/.exec(id);
  const w = m ? Number(m[1]) / 100 : 1;
  return cls === 'floor' || cls === 'deck' || cls === 'roof'
    ? { w, h: 0.2, d: w }
    : { w, h: 3, d: 0.15 };
}

function mod(
  m: Omit<PlacedModule, 'size' | 'roof' | 'yaw'> & {
    size?: PlacedModule['size'];
    roof?: boolean;
    yaw?: number;
  },
): PlacedModule {
  return {
    ...m,
    roof: m.roof ?? false,
    yaw: m.yaw ?? 0,
    size: m.size ?? placeholderSize(m.id, m.cls),
  };
}

function wallModules(
  bp: Blueprint,
  paint: PaintLookup,
  expansions: readonly string[],
): PlacedModule[] {
  const out: PlacedModule[] = [];
  const indoor = new Map<number, BlueprintRoom[]>();
  for (const level of levelsOf(bp))
    indoor.set(
      level,
      roomsOf(bp, expansions, level).filter((r) => !isOutdoor(r)),
    );
  const roomAtPoint = (level: number, x: number, z: number): BlueprintRoom | null =>
    (indoor.get(level) ?? []).find(
      (r) => x >= r.rect.minX && x < r.rect.maxX && z >= r.rect.minZ && z < r.rect.maxZ,
    ) ?? null;

  const HALF: Record<string, string> = { wall2: 'wall1', wall1: 'wall05', wall05: 'wall025' };
  const splitAtRooms = (w0: ReturnType<typeof fitWalls>[number]): (typeof w0)[] => {
    if (w0.class !== 'wall' || !HALF[w0.moduleId]) return [w0];
    const rad0 = degToYaw(w0.yaw);
    const fx0 = Math.sin(rad0);
    const fz0 = Math.cos(rad0);
    const dx0 = Math.cos(rad0);
    const dz0 = -Math.sin(rad0);
    const sides = (t: number): string => {
      const px = w0.x + dx0 * t;
      const pz = w0.z + dz0 * t;
      const a = roomAtPoint(w0.level, px + fx0 * 0.2, pz + fz0 * 0.2);
      const b = roomAtPoint(w0.level, px - fx0 * 0.2, pz - fz0 * 0.2);
      return `${a?.id ?? ''}|${b?.id ?? ''}`;
    };
    const out0: (typeof w0)[] = [];
    const split = (id: string, off: number): void => {
      const size = placeholderSize(id, 'wall').w;
      const half = HALF[id];
      const first = sides(off - size / 2 + GRID / 2);
      let uniform = true;
      for (let t = off - size / 2 + GRID * 1.5; t < off + size / 2; t += GRID)
        if (sides(t) !== first) {
          uniform = false;
          break;
        }
      if (half && !uniform) {
        split(half, off - size / 4);
        split(half, off + size / 4);
      } else out0.push({ ...w0, moduleId: id, x: w0.x + dx0 * off, z: w0.z + dz0 * off });
    };
    split(w0.moduleId, 0);
    return out0;
  };

  for (const w of fitWalls(bp, expansions).flatMap(splitAtRooms)) {
    const exterior = w.style !== 'interior';
    const key =
      w.class === 'corner'
        ? resolveFacade(bp.style, w.moduleId)
        : exterior
          ? resolveFacade(bp.style, w.moduleId)
          : insideKey(bp.style, w.moduleId);
    const rad = degToYaw(w.yaw);
    const fx = Math.sin(rad);
    const fz = Math.cos(rad);
    const cls: PlanClass = w.class === 'wall' ? 'wall' : w.class;
    const placed: PlacedModule = mod({
      key,
      id: w.moduleId,
      cls,
      level: w.level,
      x: w.x,
      y: levelY(w.level),
      z: w.z,
      yaw: w.yaw,
    });
    if (w.class === 'corner') {
      // Outer corners face away from the building along their diagonal; inner corners are never cut
      const o = rotateY(-1, -1, rad);
      placed.cut = { exterior: w.moduleId === 'cornerOuter', nx: o.x, nz: o.z };
    } else {
      placed.cut = exterior
        ? { exterior: true, nx: -fx, nz: -fz }
        : { exterior: false, nx: 0, nz: 0 };
      // the wall's two faces take the paint of the rooms on either side (A = the +z side).
      const a = roomAtPoint(w.level, w.x + fx * 0.2, w.z + fz * 0.2);
      const b = roomAtPoint(w.level, w.x - fx * 0.2, w.z - fz * 0.2);
      const pa = a ? paint(a.id).wall : [];
      const pb = b ? paint(b.id).wall : [];
      const p: Paint = {};
      if (pa[0]) p.wallA = pa[0];
      if (pa[1]) p.wainA = pa[1];
      if (pb[0]) p.wallB = pb[0];
      if (pb[1]) p.wainB = pb[1];
      if (Object.keys(p).length > 0) placed.paint = p;
    }
    out.push(placed);
    // A window or an outside door is replaced by plain low wall while its wall is cut; an inside
    // door is a gap
    if (w.class === 'door' || w.class === 'window') {
      placed.when = 'fullOnly';
      if (exterior || w.class === 'window') {
        const width = openingWidth(w.moduleId) ?? 1;
        const dx = Math.cos(rad);
        const dz = -Math.sin(rad);
        for (const piece of runPieces(width, [2, 1, 0.5, 0.25])) {
          const id = `wall${piece.size === 2 ? '2' : piece.size === 1 ? '1' : piece.size === 0.5 ? '05' : '025'}`;
          const off = piece.at - width / 2;
          out.push({
            ...placed,
            key: exterior ? resolveFacade(bp.style, id) : insideKey(bp.style, id),
            id,
            cls: 'wall',
            x: w.x + dx * off,
            z: w.z + dz * off,
            size: placeholderSize(id, 'wall'),
            when: 'cutOnly',
          });
        }
      }
    }
  }
  return out;
}

function floorModules(
  bp: Blueprint,
  paint: PaintLookup,
  expansions: readonly string[],
  layout: HomeLayout,
): PlacedModule[] {
  const out: PlacedModule[] = [];
  const matOf = new Map(layout.rooms.map((r) => [r.roomId, r.floorMat]));
  for (const level of levelsOf(bp)) {
    const holes = [...voidRectsAt(bp, level), ...shaftRectsAt(bp, level)];
    const rooms = roomsOf(bp, expansions, level);
    for (const room of rooms) {
      const col = paint(room.id).floor;
      const p: Paint = {};
      if (col[0]) p.floorA = col[0];
      if (col[1]) p.floorB = col[1];
      if (!isOutdoor(room)) {
        const family = floorFamily(matOf.get(room.id) ?? room.floorMat);
        for (const t of tileRect(room.rect, holes)) {
          const sizeId = t.size === 2 ? '2' : t.size === 1 ? '1' : t.size === 0.5 ? '05' : '025';
          const modId = `${family}${sizeId}`;
          out.push(
            mod({
              key: floorKey(bp.style, family, sizeId),
              id: modId,
              cls: 'floor',
              level,
              x: t.x,
              y: levelY(level),
              z: t.z,
              paint: p,
            }),
          );
        }
      } else if (room.kind === 'terrace' && level >= 1) {
        // A terrace over a lower roof: timber deck on the slab (the deck sits 0.2 below the floor
        // line).
        for (const t of tileRect(room.rect, holes)) {
          const sizeId =
            t.size === 2 ? '200' : t.size === 1 ? '100' : t.size === 0.5 ? '050' : '025';
          const modId = `roofDeck${sizeId}`;
          out.push(
            mod({
              key: resolveStyled(bp.style, modId),
              id: modId,
              cls: 'deck',
              level,
              x: t.x,
              y: levelY(level) - 0.2,
              z: t.z,
            }),
          );
        }
        out.push(...railsAround(bp, room, level, expansions));
      }
    }
  }
  return out;
}

function wellPlugs(bp: Blueprint, paint: PaintLookup, layout: HomeLayout): WellPlug[] {
  const out: WellPlug[] = [];
  const matOf = new Map(layout.rooms.map((r) => [r.roomId, r.floorMat]));
  for (const level of levelsOf(bp)) {
    for (const rect of voidRectsAt(bp, level)) {
      const cx = (rect.minX + rect.maxX) / 2;
      const cz = (rect.minZ + rect.maxZ) / 2;
      const room = roomsOf(bp, layout.expansions, level).find(
        (r) =>
          !isOutdoor(r) &&
          cx > r.rect.minX &&
          cx < r.rect.maxX &&
          cz > r.rect.minZ &&
          cz < r.rect.maxZ,
      );
      if (!room) continue;
      const col = paint(room.id).floor;
      const p: Paint = {};
      if (col[0]) p.floorA = col[0];
      if (col[1]) p.floorB = col[1];
      const family = floorFamily(matOf.get(room.id) ?? room.floorMat);
      const modules = tileRect(rect).map((t) => {
        const sizeId = t.size === 2 ? '2' : t.size === 1 ? '1' : t.size === 0.5 ? '05' : '025';
        const modId = `${family}${sizeId}`;
        return mod({
          key: floorKey(bp.style, family, sizeId),
          id: modId,
          cls: 'floor',
          level,
          x: t.x,
          y: levelY(level),
          z: t.z,
          paint: p,
        });
      });
      out.push({ level, rect, modules });
    }
  }
  return out;
}

// Glass railings along the open edges of a terrace (not where an indoor room's wall stands).
function railsAround(
  bp: Blueprint,
  room: BlueprintRoom,
  level: number,
  expansions: readonly string[],
): PlacedModule[] {
  const out: PlacedModule[] = [];
  const indoor = roomsOf(bp, expansions, level).filter((r) => !isOutdoor(r));
  const r = room.rect;
  const edges: { axis: 'x' | 'z'; at: number; from: number; to: number; out: 1 | -1 }[] = [
    { axis: 'z', at: r.minZ, from: r.minX, to: r.maxX, out: -1 },
    { axis: 'z', at: r.maxZ, from: r.minX, to: r.maxX, out: 1 },
    { axis: 'x', at: r.minX, from: r.minZ, to: r.maxZ, out: -1 },
    { axis: 'x', at: r.maxX, from: r.minZ, to: r.maxZ, out: 1 },
  ];
  for (const e of edges) {
    // Cut the edge into open cells (not touching an indoor room), then rail each open stretch.
    const cells: boolean[] = [];
    for (let i = cell(e.from); i < cell(e.to); i++) {
      const c = (i + 0.5) * GRID;
      const px = e.axis === 'z' ? c : e.at + e.out * 0.1;
      const pz = e.axis === 'z' ? e.at + e.out * 0.1 : c;
      const blocked = indoor.some(
        (ir) => px >= ir.rect.minX && px < ir.rect.maxX && pz >= ir.rect.minZ && pz < ir.rect.maxZ,
      );
      cells.push(!blocked);
    }
    let i = 0;
    while (i < cells.length) {
      if (!cells[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < cells.length && cells[j]) j++;
      const start = e.from + i * GRID;
      for (const piece of runPieces((j - i) * GRID, [2, 1])) {
        const id = `glassRail${piece.size === 2 ? '200' : '100'}`;
        const c = start + piece.at;
        out.push(
          mod({
            key: resolveStyled(bp.style, id),
            id,
            cls: 'rail',
            level,
            x: e.axis === 'z' ? c : e.at,
            y: levelY(level),
            z: e.axis === 'z' ? e.at : c,
            yaw: e.axis === 'z' ? 0 : 90,
            size: { w: piece.size, h: 1.1, d: 0.06 },
          }),
        );
      }
      i = j;
    }
  }
  return out;
}

export const VOID_RAIL_SETBACK = 0.04;

const NEWEL_HALF = 0.08;

function voidRails(bp: Blueprint): PlacedModule[] {
  const out: PlacedModule[] = [];
  const s = VOID_RAIL_SETBACK;
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    const upper = Math.max(...c.levels);
    const r = c.rect;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const indoorAbove = roomsOf(bp, [], upper).some(
      (room) =>
        !isOutdoor(room) &&
        cx > room.rect.minX &&
        cx < room.rect.maxX &&
        cz > room.rect.minZ &&
        cz < room.rect.maxZ,
    );
    if (!indoorAbove) continue;
    // The side of the void the top entry is on stays open
    const top = c.entries.find((e) => e.level === upper);
    const open = top ? sideOfEntry(r, top.at) : null;
    // A U stair arrives on one half of its open side.
    const acrossX = open === 'minZ' || open === 'maxZ';
    const off = !top ? 0 : acrossX ? top.at.x - cx : top.at.z - cz;
    const half =
      open !== null && Math.abs(off) > 0.3 && !stairAbove(bp, c) ? (off > 0 ? -1 : 1) : 0;
    /** The corner of the open side that this half rail starts from (it closes there like the others) */
    const halfSide =
      half === 0 ? null : acrossX ? (half < 0 ? 'minX' : 'maxX') : half < 0 ? 'minZ' : 'maxZ';
    // Each railed side runs from corner to corner of the void
    const end = (corner: Side, of: Side): number => (corner === open && of !== halfSide ? 0 : 0.02);
    const edges: { side: Side; axis: 'x' | 'z'; at: number; from: number; to: number }[] = (
      ['minZ', 'maxZ', 'minX', 'maxX'] as const
    ).map((side) => {
      const alongX = side === 'minZ' || side === 'maxZ';
      const [a, b] = alongX ? (['minX', 'maxX'] as const) : (['minZ', 'maxZ'] as const);
      return {
        side,
        axis: alongX ? 'z' : 'x',
        at: r[side] + (side === 'minZ' || side === 'minX' ? -s : s),
        from: r[a] - end(a, side),
        to: r[b] + end(b, side),
      };
    });
    for (const e of edges) {
      if (e.side === open) {
        if (half === 0) continue;
        const mid = acrossX ? cx : cz;
        if (half < 0) e.to = mid - NEWEL_HALF;
        else e.from = mid + NEWEL_HALF;
      }
      for (const piece of railPieces(e.to - e.from)) {
        const id = piece.module === 2 ? 'rail200' : 'rail100';
        const cc = e.from + piece.at;
        out.push(
          mod({
            key: firstExisting([moduleKey(bp.style, id), moduleKey('interior', id)]),
            id,
            cls: 'rail',
            level: upper,
            x: e.axis === 'z' ? cc : e.at,
            y: levelY(upper),
            z: e.axis === 'z' ? e.at : cc,
            yaw: e.axis === 'z' ? 0 : 90,
            size: { w: piece.size, h: 1, d: 0.07 },
            ...(Math.abs(piece.size - piece.module) > 1e-9
              ? { scale: { x: piece.size / piece.module, y: 1, z: 1 } }
              : {}),
          }),
        );
      }
    }
    // (a finger further out than the rails
    const p = s + 0.015;
    // A post at each corner, except where the stair arrives (its own newel takes the balustrade's
    // end there)
    for (const sx of ['minX', 'maxX'] as const)
      for (const sz of ['minZ', 'maxZ'] as const) {
        if ((sx === open || sz === open) && sx !== halfSide && sz !== halfSide) continue;
        out.push(
          mod({
            key: firstExisting([
              moduleKey(bp.style, 'railPost'),
              moduleKey('interior', 'railPost'),
            ]),
            id: 'railPost',
            cls: 'rail',
            level: upper,
            x: r[sx] + (sx === 'minX' ? -p : p),
            y: levelY(upper),
            z: r[sz] + (sz === 'minZ' ? -p : p),
            size: { w: 0.11, h: 1.08, d: 0.11 },
          }),
        );
      }
  }
  return out;
}

export function railPieces(length: number): { module: 1 | 2; size: number; at: number }[] {
  const out: { module: 1 | 2; size: number; at: number }[] = [];
  if (length <= 0.04) return out;
  let units = Math.max(1, Math.round(length));
  const unit = length / units;
  let at = 0;
  while (units > 0) {
    const m = units >= 2 ? 2 : 1;
    out.push({ module: m, size: m * unit, at: at + (m * unit) / 2 });
    at += m * unit;
    units -= m;
  }
  return out;
}

type Side = 'minX' | 'maxX' | 'minZ' | 'maxZ';

function sideOfEntry(r: Rect, p: { x: number; z: number }): Side {
  const beyond = { minX: r.minX - p.x, maxX: p.x - r.maxX, minZ: r.minZ - p.z, maxZ: p.z - r.maxZ };
  return (Object.entries(beyond) as [Side, number][]).sort((a, b) => b[1] - a[1])[0]![0];
}

const GABLE_SPANS = [6, 8, 10, 12, 14] as const;

function nearestSpan(style: string, span: number): number | null {
  const have = GABLE_SPANS.filter((s) => hasModule(moduleKey(style, `roofBay${s}`)));
  const pool =
    have.length > 0
      ? have
      : GABLE_SPANS.filter((s) => hasModule(moduleKey('cottage', `roofBay${s}`)));
  if (pool.length === 0) return null;
  return pool.reduce(
    (best, s) => (Math.abs(s - span) < Math.abs(best - span) ? s : best),
    pool[0] as number,
  );
}

function gableRoof(bp: Blueprint, roof: Roof): PlacedModule[] {
  const r = roof.rect;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  const ridge = roof.ridge ?? (d >= w ? 'z' : 'x');
  const across = ridge === 'z' ? w : d;
  const length = ridge === 'z' ? d : w;
  const span = nearestSpan(bp.style, across);
  const c = rectCenter(r);
  const y = levelY(roof.level) + 3;
  const out: PlacedModule[] = [];
  if (span === null) return out;
  const style = hasModule(moduleKey(bp.style, `roofBay${span}`)) ? bp.style : 'cottage';
  const bays = Math.max(1, Math.ceil(length / 2));
  for (let i = 0; i < bays; i++) {
    const along = -((bays - 1) * 2) / 2 + i * 2;
    out.push(
      mod({
        key: moduleKey(style, `roofBay${span}`),
        id: `roofBay${span}`,
        cls: 'roof',
        level: roof.level,
        roof: true,
        x: ridge === 'z' ? c.x : c.x + along,
        y,
        z: ridge === 'z' ? c.z + along : c.z,
        yaw: ridge === 'z' ? 90 : 0,
        size: { w: 2, h: 3, d: span },
      }),
    );
  }
  const endId = `gableEnd${span}`;
  const endKey = firstExisting([moduleKey(style, endId), moduleKey('cottage', endId)]);
  const ends: { x: number; z: number; yaw: number }[] =
    ridge === 'z'
      ? [
          { x: c.x, z: r.minZ, yaw: 0 },
          { x: c.x, z: r.maxZ, yaw: 180 },
        ]
      : [
          { x: r.minX, z: c.z, yaw: 90 },
          { x: r.maxX, z: c.z, yaw: 270 },
        ];
  for (const e of ends) {
    out.push(
      mod({
        key: endKey,
        id: endId,
        cls: 'roof',
        level: roof.level,
        roof: true,
        x: e.x,
        y,
        z: e.z,
        yaw: e.yaw,
        size: { w: span, h: 3, d: 0.12 },
      }),
    );
  }
  return out;
}

function flatRoof(bp: Blueprint, roof: Roof): PlacedModule[] {
  const out: PlacedModule[] = [];
  const y = levelY(roof.level) + 3;
  for (const t of tileRect(roof.rect)) {
    const sizeId = t.size === 2 ? '200' : t.size === 1 ? '100' : t.size === 0.5 ? '050' : '025';
    const id = `roofTile${sizeId}`;
    out.push(
      mod({
        key: resolveStyled(bp.style, id),
        id,
        cls: 'roof',
        level: roof.level,
        roof: true,
        x: t.x,
        y,
        z: t.z,
      }),
    );
  }
  // Parapets stand on the roof edge; +z of a parapet faces the roof.
  const r = roof.rect;
  const edges: { axis: 'x' | 'z'; at: number; from: number; to: number; yaw: number }[] = [
    { axis: 'z', at: r.minZ, from: r.minX, to: r.maxX, yaw: 0 },
    { axis: 'z', at: r.maxZ, from: r.minX, to: r.maxX, yaw: 180 },
    { axis: 'x', at: r.minX, from: r.minZ, to: r.maxZ, yaw: 90 },
    { axis: 'x', at: r.maxX, from: r.minZ, to: r.maxZ, yaw: 270 },
  ];
  for (const e of edges) {
    for (const piece of runPieces(e.to - e.from)) {
      const id = `parapet${piece.size === 2 ? '200' : piece.size === 1 ? '100' : piece.size === 0.5 ? '050' : '025'}`;
      const cc = e.from + piece.at;
      out.push(
        mod({
          key: resolveStyled(bp.style, id),
          id,
          cls: 'parapet',
          level: roof.level,
          roof: true,
          x: e.axis === 'z' ? cc : e.at,
          y,
          z: e.axis === 'z' ? e.at : cc,
          yaw: e.yaw,
          size: { w: piece.size, h: 0.84, d: 0.2 },
        }),
      );
    }
  }
  const corners: { x: number; z: number; yaw: number }[] = [
    { x: r.minX, z: r.minZ, yaw: 0 },
    { x: r.maxX, z: r.minZ, yaw: 270 },
    { x: r.maxX, z: r.maxZ, yaw: 180 },
    { x: r.minX, z: r.maxZ, yaw: 90 },
  ];
  for (const c of corners) {
    out.push(
      mod({
        key: resolveStyled(bp.style, 'parapetCorner'),
        id: 'parapetCorner',
        cls: 'parapet',
        level: roof.level,
        roof: true,
        x: c.x,
        y,
        z: c.z,
        yaw: c.yaw,
        size: { w: 0.2, h: 0.84, d: 0.2 },
      }),
    );
  }
  return out;
}

function roofModules(bp: Blueprint): PlacedModule[] {
  const out: PlacedModule[] = [];
  for (const roof of bp.roofs) {
    // The Family House's hip roof is the dressing's (attach.ts
    if (roof.kind === 'hip' && hasModule(moduleKey(bp.style, 'hipEnd6'))) continue;
    if (roof.kind === 'gable' || roof.kind === 'hip') out.push(...gableRoof(bp, roof));
    else if (roof.kind === 'flat') out.push(...flatRoof(bp, roof));
    // `terrace` roofs are the deck of the terrace room above them (floorModules).
  }
  return out;
}

function ceilingModules(bp: Blueprint, expansions: readonly string[]): PlacedModule[] {
  const out: PlacedModule[] = [];
  for (const c of ceilingPlan(bp, expansions).rects) {
    const w = c.rect.maxX - c.rect.minX;
    const d = c.rect.maxZ - c.rect.minZ;
    const id = c.closure === 'panel' ? 'ceil' : 'roofSlab';
    out.push(
      mod({
        key: firstExisting([moduleKey('interior', id)]),
        id,
        cls: c.closure === 'panel' ? 'ceiling' : 'roof',
        level: c.level,
        roof: true,
        x: (c.rect.minX + c.rect.maxX) / 2,
        y: ceilingY(c.level),
        z: (c.rect.minZ + c.rect.maxZ) / 2,
        scale: { x: w, y: 1, z: d },
        size: { w, h: c.closure === 'panel' ? 0.01 : 0.2, d },
      }),
    );
  }
  return out;
}

const CORNER_BOARD_Y = -0.015;

function poolModules(
  bp: Blueprint,
  expansions: readonly string[],
): { modules: PlacedModule[]; pool: PoolPlan | null } {
  const room = roomsOf(bp, expansions, 0).find((r) => r.kind === 'pool');
  if (!room) return { modules: [], pool: null };
  const basin = poolBasin(room.rect);
  const bw = Math.round(basin.maxX - basin.minX);
  const bd = Math.round(basin.maxZ - basin.minZ);
  const out: PlacedModule[] = [];
  const put = (id: string, x: number, z: number, yaw: number, size: PlacedModule['size']): void => {
    out.push(
      mod({
        key: firstExisting([moduleKey('pool', id)]),
        id,
        cls: 'pool',
        level: 0,
        x,
        y: 0,
        z,
        yaw,
        size,
      }),
    );
  };
  const skip = new Set<string>();
  // Steps: two edge cells in the middle of the west end (outside = -x, yaw 90)
  const stepZ = basin.minZ + Math.floor(bd / 2) - 1;
  if (bw >= 4 && bd >= 4) {
    put('basinSteps', basin.minX + 0.5, stepZ + 1, 90, { w: 2, h: 1.45, d: 1.25 });
    skip.add(`0,${stepZ - Math.round(basin.minZ)}`);
    skip.add(`0,${stepZ - Math.round(basin.minZ) + 1}`);
  }
  for (let ix = 0; ix < bw; ix++) {
    for (let iz = 0; iz < bd; iz++) {
      if (skip.has(`${ix},${iz}`)) continue;
      const x = basin.minX + ix + 0.5;
      const z = basin.minZ + iz + 0.5;
      const west = ix === 0;
      const east = ix === bw - 1;
      const north = iz === 0;
      const south = iz === bd - 1;
      if ((west || east) && (north || south)) {
        // Corner: authored with walls toward -z and -x
        const yaw = west && north ? 0 : east && north ? 270 : east && south ? 180 : 90;
        put('basinCorner', x, z, yaw, { w: 1.25, h: 1.4, d: 1.25 });
      } else if (north || south || west || east) {
        // Edge: authored with the wall toward -z
        const yaw = north ? 0 : south ? 180 : west ? 90 : 270;
        put('basinEdge', x, z, yaw, { w: 1, h: 1.4, d: 1.25 });
      } else {
        put('basinFloor', x, z, 0, { w: 1, h: 0.05, d: 1 });
      }
    }
  }
  // A ladder on the east end, in the middle (outside = +x).
  if (bd >= 3)
    put('ladder', basin.maxX - 0.5, basin.minZ + bd / 2 - 0.5 + 0.5, 270, {
      w: 0.58,
      h: 2,
      d: 0.7,
    });
  // The deck around the basin: the room minus the basin and its 0.25 coping.
  const hole = inset(basin, -0.25);
  for (const t of tileRect(room.rect, [hole])) {
    const sizeId = t.size === 2 ? '200' : t.size === 1 ? '100' : t.size === 0.5 ? '050' : '025';
    const id = `deck${sizeId}`;
    out.push(
      mod({
        key: firstExisting([moduleKey('pool', id)]),
        id,
        cls: 'deck',
        level: 0,
        x: t.x,
        y: 0,
        z: t.z,
      }),
    );
  }
  // The coping's corners are rounded: a board a finger lower fills the notch, or the lawn shows
  // through it
  for (const x of [basin.minX - 0.125, basin.maxX + 0.125])
    for (const z of [basin.minZ - 0.125, basin.maxZ + 0.125])
      out.push(
        mod({
          key: firstExisting([moduleKey('pool', 'deck025')]),
          id: 'deck025',
          cls: 'deck',
          level: 0,
          x,
          y: CORNER_BOARD_Y,
          z,
        }),
      );
  const c = rectCenter(basin);
  return {
    modules: out,
    pool: {
      room: room.rect,
      basin,
      water: { x: c.x, z: c.z, w: basin.maxX - basin.minX, d: basin.maxZ - basin.minZ, y: -0.15 },
    },
  };
}

function stackedStair(bp: Blueprint, c: Connector, is: (other: Connector) => boolean): boolean {
  return bp.connectors.some(
    (o) =>
      o !== c &&
      o.kind === 'stairs' &&
      Math.abs(o.rect.minX - c.rect.minX) < 1e-6 &&
      Math.abs(o.rect.maxX - c.rect.maxX) < 1e-6 &&
      Math.abs(o.rect.minZ - c.rect.minZ) < 1e-6 &&
      Math.abs(o.rect.maxZ - c.rect.maxZ) < 1e-6 &&
      is(o),
  );
}

// the next stair of a stacked core starts where this one arrives.
function stairAbove(bp: Blueprint, c: Connector): boolean {
  return stackedStair(bp, c, (o) => Math.min(...o.levels) === Math.max(...c.levels));
}

function connectorPlans(bp: Blueprint): PlanConnector[] {
  return bp.connectors.map((c) => {
    const centre = rectCenter(c.rect);
    const hidden: string[] = [];
    if (c.kind === 'stairs') {
      if (stairAbove(bp, c)) hidden.push('newel_top');
      if (stackedStair(bp, c, (o) => Math.max(...o.levels) === Math.min(...c.levels)))
        hidden.push('under');
    }
    return {
      ...(hidden.length > 0 ? { hidden } : {}),
      connector: c,
      key: firstExisting([moduleKey(bp.style, c.module), moduleKey('vertical', c.module)]),
      x: centre.x,
      z: centre.z,
      y: levelY(Math.min(...c.levels)),
    };
  });
}

export function planItems(
  bp: Blueprint,
  layout: HomeLayout,
  catalog: CatalogLookup,
  expansions: readonly string[],
): PlanItem[] {
  const rooms = new Map(roomsOf(bp, expansions).map((r) => [r.id, r]));
  const all: PlanItem[] = [];
  const byUid = new Map<string, PlanItem>();
  const pending: PlanItem[] = [];
  for (const room of layout.rooms) {
    const def = rooms.get(room.roomId);
    const level = levelOf(bp, room.roomId);
    if (!def || level === null) continue;
    for (const item of room.items) {
      const cat = catalog(item.itemId);
      if (!cat || cat.placeOn === 'none' || !cat.def) continue;
      const base = roomFloorY(def, level);
      const snug = snugShift(item, cat, def);
      const planned: PlanItem = {
        item,
        cat,
        level,
        x: item.x + snug.x,
        y: base + (cat.placeOn === 'wall' ? (item.mountY ?? 1.2) : 0),
        z: item.z + snug.z,
        yaw: degToYaw(item.rot),
        roomKind: def.kind,
      };
      byUid.set(item.uid, planned);
      if (cat.placeOn === 'surface') pending.push(planned);
      all.push(planned);
    }
  }
  // Surface items stand on the top of the item they sit on
  for (const s of pending) {
    const host = s.item.on ? byUid.get(s.item.on) : undefined;
    if (!host) continue;
    s.x += host.x - host.item.x;
    s.y = host.y + host.cat.height;
    s.z += host.z - host.item.z;
  }
  return all;
}

export function buildPlan(input: PlanInput): HousePlan {
  const { blueprint: bp, layout, catalog } = input;
  const expansions = layout.expansions;
  const paint = paintLookup(bp, layout, catalog, expansions);
  const levels = levelsOf(bp);
  const pool = poolModules(bp, expansions);
  const modules: PlacedModule[] = [
    ...wallModules(bp, paint, expansions),
    ...floorModules(bp, paint, expansions, layout),
    ...voidRails(bp),
    ...roofModules(bp),
    ...ceilingModules(bp, expansions),
    ...pool.modules,
  ];
  const voids = new Map<number, Rect[]>(levels.map((l) => [l, voidRectsAt(bp, l)]));
  const indoor = new Map<number, Rect[]>(
    levels.map((l) => [
      l,
      roomsOf(bp, expansions, l)
        .filter((r) => !isOutdoor(r))
        .map((r) => r.rect),
    ]),
  );
  const lowest = levels[0] ?? 0;
  let pit: Rect | null = null;
  if (lowest < 0) {
    const rects = indoor.get(lowest) ?? [];
    if (rects.length > 0) {
      pit = rectOf(
        Math.min(...rects.map((r) => r.minX)),
        Math.min(...rects.map((r) => r.minZ)),
        Math.max(...rects.map((r) => r.maxX)),
        Math.max(...rects.map((r) => r.maxZ)),
      );
    }
  }
  const planned = planItems(bp, layout, catalog, expansions);
  const dressing = buildAttachments({
    blueprint: bp,
    expansions,
    modules,
    indoor,
    tables: planned.flatMap((i) =>
      i.roomKind === 'kitchen' && i.cat.category === 'table' && seatsOf(i.cat) >= 4
        ? [{ x: i.x, z: i.z, level: i.level }]
        : [],
    ),
    // (no baked lamp pools: a bought lamp's pool shows only while it is on, gadgets/lampFx.ts)
    furniture: planned.flatMap((i) => {
      if (i.cat.placeOn !== 'floor' || i.cat.walkable) return [];
      const box = itemBox({ x: i.x, z: i.z, rot: i.item.rot }, i.cat, i.y);
      return box ? [{ ...box, level: i.level }] : [];
    }),
  });
  return {
    levels,
    modules: [...modules, ...dressing.modules],
    items: planned,
    connectors: connectorPlans(bp),
    pool: pool.pool,
    voids,
    pit,
    indoor,
    lights: [...dressing.lights, ...castleLights(bp)],
    porch: dressing.porch,
    wellPlugs: wellPlugs(bp, paint, layout),
  };
}

export function connectorFootprint(c: Connector): { w: number; d: number } {
  const m = CONNECTOR_MODULES[c.module];
  return c.yaw === 90 || c.yaw === 270 ? { w: m.d, d: m.w } : { w: m.w, d: m.d };
}

export type { WallModule };
