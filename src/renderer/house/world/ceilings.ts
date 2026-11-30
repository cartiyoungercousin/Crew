import { OUTDOOR_KINDS, levelsOf, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { GRID, type Rect } from '@shared/home/geometry';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';

// The wall-top level of a storey above its finished floor
export const CEILING_HEIGHT = 3;
export const ANNEX_EAVE = 0.12;
export const ceilingY = (level: number): number => level * FLOOR_HEIGHT + CEILING_HEIGHT;

export type Closure = 'slab' | 'void' | 'head' | 'panel' | 'annex';

export interface CeilingRect {
  level: number;
  rect: Rect;
  closure: 'panel' | 'annex';
}

export interface CeilingPlan {
  rects: CeilingRect[];
  closure: Map<number, Map<string, Closure>>;
}

const cellOf = (v: number): number => Math.round(v / GRID);
const key = (cx: number, cz: number): string => `${cx},${cz}`;

function* cellsOf(r: Rect): Generator<[number, number]> {
  for (let cz = cellOf(r.minZ); cz < cellOf(r.maxZ); cz++)
    for (let cx = cellOf(r.minX); cx < cellOf(r.maxX); cx++) yield [cx, cz];
}

function voidsAt(bp: Blueprint, level: number): Rect[] {
  return bp.connectors
    .filter((c) => c.kind === 'stairs' && c.levels.includes(level) && level > Math.min(...c.levels))
    .map((c) => c.rect);
}

// The elevator shafts a level has (the shaft module is its own floor and ceiling).
function shaftsAt(bp: Blueprint, level: number): Rect[] {
  return bp.connectors
    .filter((c) => c.kind === 'elevator' && c.levels.includes(level))
    .map((c) => c.rect);
}

export function cellRects(cells: ReadonlySet<string>): Rect[] {
  const list = [...cells].map((k) => k.split(',').map(Number) as [number, number]);
  const byRow = new Map<number, number[]>();
  for (const [cx, cz] of list) byRow.set(cz, [...(byRow.get(cz) ?? []), cx]);
  type Run = { cz0: number; cz1: number; x0: number; x1: number };
  const open = new Map<string, Run>();
  const out: Run[] = [];
  for (const cz of [...byRow.keys()].sort((a, b) => a - b)) {
    const xs = (byRow.get(cz) ?? []).sort((a, b) => a - b);
    const runs: [number, number][] = [];
    for (const x of xs) {
      const last = runs[runs.length - 1];
      if (last && last[1] === x) last[1] = x + 1;
      else runs.push([x, x + 1]);
    }
    const seen = new Set<string>();
    for (const [x0, x1] of runs) {
      const k = `${x0}:${x1}`;
      seen.add(k);
      const run = open.get(k);
      if (run && run.cz1 === cz) run.cz1 = cz + 1;
      else open.set(k, { cz0: cz, cz1: cz + 1, x0, x1 });
    }
    for (const [k, run] of [...open]) {
      if (!seen.has(k) || run.cz1 !== cz + 1) {
        out.push(run);
        open.delete(k);
      }
    }
  }
  out.push(...open.values());
  return out.map((r) => ({
    minX: r.x0 * GRID,
    maxX: r.x1 * GRID,
    minZ: r.cz0 * GRID,
    maxZ: r.cz1 * GRID,
  }));
}

export function ceilingPlan(bp: Blueprint, expansions: readonly string[] = []): CeilingPlan {
  const levels = levelsOf(bp);
  const indoor = new Map<number, Set<string>>();
  const closedAbove = new Map<number, Set<string>>();
  for (const level of levels) {
    const set = new Set<string>();
    for (const room of roomsOf(bp, expansions, level)) {
      if (OUTDOOR_KINDS.includes(room.kind)) continue;
      for (const [cx, cz] of cellsOf(room.rect)) set.add(key(cx, cz));
    }
    indoor.set(level, set);
  }
  const wells = new Map<number, Set<string>>();
  for (const level of levels) {
    // the floor of the level above, as the plan lays it
    const above = new Set<string>();
    const holes = new Set<string>();
    const well = new Set<string>();
    for (const h of voidsAt(bp, level + 1))
      for (const [cx, cz] of cellsOf(h)) well.add(key(cx, cz));
    for (const h of [...voidsAt(bp, level + 1), ...shaftsAt(bp, level + 1)])
      for (const [cx, cz] of cellsOf(h)) holes.add(key(cx, cz));
    for (const room of roomsOf(bp, expansions, level + 1)) {
      if (room.kind === 'yard' || room.kind === 'pool') continue;
      for (const [cx, cz] of cellsOf(room.rect))
        if (!holes.has(key(cx, cz))) above.add(key(cx, cz));
    }
    // an elevator shaft closes itself on every level it serves
    for (const h of shaftsAt(bp, level)) for (const [cx, cz] of cellsOf(h)) above.add(key(cx, cz));
    // a flat roof of this level is a slab over its rectangle
    for (const roof of bp.roofs)
      if (roof.level === level && roof.kind === 'flat')
        for (const [cx, cz] of cellsOf(roof.rect)) above.add(key(cx, cz));
    closedAbove.set(level, above);
    wells.set(level, well);
  }
  const rects: CeilingRect[] = [];
  const closure = new Map<number, Map<string, Closure>>();
  for (const level of levels) {
    const cells = indoor.get(level) ?? new Set<string>();
    const above = closedAbove.get(level) ?? new Set<string>();
    const pitched = new Set<string>();
    for (const roof of bp.roofs)
      if (roof.level === level && (roof.kind === 'gable' || roof.kind === 'hip'))
        for (const [cx, cz] of cellsOf(roof.rect)) pitched.add(key(cx, cz));
    const how = new Map<string, Closure>();
    const panel = new Set<string>();
    const annex = new Set<string>();
    for (const c of cells) {
      if (above.has(c)) how.set(c, 'slab');
      else if (wells.get(level)?.has(c))
        how.set(c, indoor.get(level + 1)?.has(c) ? 'void' : 'head');
      else if (pitched.has(c)) {
        how.set(c, 'panel');
        panel.add(c);
      } else {
        how.set(c, 'annex');
        annex.add(c);
      }
    }
    closure.set(level, how);
    for (const rect of cellRects(panel)) rects.push({ level, rect, closure: 'panel' });
    for (const rect of cellRects(annex)) {
      // an eave on every side that faces the outdoors (no indoor cell of this level beyond it)
      const open = (cx: number, cz: number): boolean => !cells.has(key(cx, cz));
      const x0 = cellOf(rect.minX);
      const x1 = cellOf(rect.maxX);
      const z0 = cellOf(rect.minZ);
      const z1 = cellOf(rect.maxZ);
      let west = true;
      let east = true;
      let north = true;
      let south = true;
      for (let cz = z0; cz < z1; cz++) {
        if (!open(x0 - 1, cz)) west = false;
        if (!open(x1, cz)) east = false;
      }
      for (let cx = x0; cx < x1; cx++) {
        if (!open(cx, z0 - 1)) north = false;
        if (!open(cx, z1)) south = false;
      }
      rects.push({
        level,
        closure: 'annex',
        rect: {
          minX: rect.minX - (west ? ANNEX_EAVE : 0),
          maxX: rect.maxX + (east ? ANNEX_EAVE : 0),
          minZ: rect.minZ - (north ? ANNEX_EAVE : 0),
          maxZ: rect.maxZ + (south ? ANNEX_EAVE : 0),
        },
      });
    }
  }
  return { rects, closure };
}
