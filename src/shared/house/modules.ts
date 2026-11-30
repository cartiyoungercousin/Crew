import { OUTDOOR_KINDS, doorsOf, roomsOf, windowsOf, type Blueprint } from '../home/blueprint';
import { GRID } from '../home/geometry';
import { WALL_MODULES, type FacadeStyleId } from './moduleTable';

export type ModuleClass = 'wall' | 'door' | 'window' | 'corner';

export interface WallModule {
  moduleId: string;
  class: ModuleClass;
  style: 'interior' | FacadeStyleId;
  level: number;
  x: number;
  z: number;
  yaw: 0 | 90 | 180 | 270;
}

interface EdgeCell {
  neg?: string;
  pos?: string;
  opening?: { id: string; moduleId: string; cls: 'door' | 'window'; first: boolean };
}

const idx = (v: number): number => Math.round(v / GRID);

function fitLevel(bp: Blueprint, expansions: readonly string[], level: number): WallModule[] {
  const rooms = roomsOf(bp, expansions, level).filter((r) => !OUTDOOR_KINDS.includes(r.kind));
  const lines = new Map<string, Map<number, EdgeCell>>();
  const cell = (axis: 'x' | 'z', line: number, i: number): EdgeCell => {
    const key = `${axis}|${line}`;
    let m = lines.get(key);
    if (!m) {
      m = new Map();
      lines.set(key, m);
    }
    let c = m.get(i);
    if (!c) {
      c = {};
      m.set(i, c);
    }
    return c;
  };
  const occupied = new Set<string>();
  for (const room of rooms) {
    const r = room.rect;
    for (let iz = idx(r.minZ); iz < idx(r.maxZ); iz++) {
      cell('x', idx(r.minX), iz).pos = room.id;
      cell('x', idx(r.maxX), iz).neg = room.id;
      for (let ix = idx(r.minX); ix < idx(r.maxX); ix++) occupied.add(`${ix},${iz}`);
    }
    for (let ix = idx(r.minX); ix < idx(r.maxX); ix++) {
      cell('z', idx(r.minZ), ix).pos = room.id;
      cell('z', idx(r.maxZ), ix).neg = room.id;
    }
  }
  // Openings take their cells
  const place = (
    id: string,
    moduleId: string,
    cls: 'door' | 'window',
    axis: 'x' | 'z',
    at: number,
    center: number,
    width: number,
  ): void => {
    const m = lines.get(`${axis}|${idx(at)}`);
    if (!m) return;
    const from = idx(center - width / 2);
    const to = idx(center + width / 2);
    for (let i = from; i < to; i++) {
      const c = m.get(i);
      if (c) c.opening = { id, moduleId, cls, first: i === from };
    }
  };
  for (const d of doorsOf(bp, expansions, level))
    place(d.id, d.module, 'door', d.axis, d.at, d.center, d.width);
  for (const w of windowsOf(bp, level))
    place(w.id, w.module, 'window', w.axis, w.at, w.center, w.width);

  const out: WallModule[] = [];
  const emit = (
    axis: 'x' | 'z',
    line: number,
    from: number,
    to: number,
    cls: ModuleClass,
    moduleId: string,
    exterior: boolean,
    side: 'neg' | 'pos',
  ): void => {
    const center = ((from + to) / 2) * GRID;
    const at = line * GRID;
    const yaw: WallModule['yaw'] =
      axis === 'z' ? (side === 'pos' ? 0 : 180) : side === 'pos' ? 90 : 270;
    out.push({
      moduleId,
      class: cls,
      style: exterior ? bp.style : 'interior',
      level,
      x: axis === 'z' ? center : at,
      z: axis === 'z' ? at : center,
      yaw,
    });
  };

  for (const [key, cells] of [...lines.entries()].sort()) {
    const [axisRaw, lineRaw] = key.split('|');
    const axis = axisRaw as 'x' | 'z';
    const line = Number(lineRaw);
    const ids = [...cells.keys()].sort((a, b) => a - b);
    // Split into runs of plain wall cells with the same classification; openings are their own
    // pieces.
    let run: { from: number; to: number; exterior: boolean; side: 'neg' | 'pos' } | null = null;
    const flush = (): void => {
      if (!run) return;
      let remaining = run.to - run.from;
      let at = run.from;
      for (const mod of WALL_MODULES) {
        const units = Math.round(mod.width / GRID);
        while (remaining >= units) {
          emit(axis, line, at, at + units, 'wall', mod.id, run.exterior, run.side);
          at += units;
          remaining -= units;
        }
      }
      run = null;
    };
    for (const i of ids) {
      const c = cells.get(i) as EdgeCell;
      const exterior = !(c.neg && c.pos);
      const side: 'neg' | 'pos' = c.pos ? 'pos' : 'neg';
      if (c.opening) {
        flush();
        if (c.opening.first) {
          // Width in cells = how many consecutive cells carry this opening.
          let n = 0;
          while ((cells.get(i + n) as EdgeCell | undefined)?.opening?.id === c.opening.id) n++;
          emit(axis, line, i, i + n, c.opening.cls, c.opening.moduleId, exterior, side);
        }
        continue;
      }
      if (run && run.to === i && run.exterior === exterior && run.side === side) run.to = i + 1;
      else {
        flush();
        run = { from: i, to: i + 1, exterior, side };
      }
    }
    flush();
  }

  const seen = new Set<string>();
  for (const key of occupied) {
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    for (const [vx, vz] of [
      [cx, cz],
      [cx + 1, cz],
      [cx, cz + 1],
      [cx + 1, cz + 1],
    ] as const) {
      const vk = `${vx},${vz}`;
      if (seen.has(vk)) continue;
      seen.add(vk);
      const quad = {
        mm: occupied.has(`${vx - 1},${vz - 1}`), // -x,-z
        pm: occupied.has(`${vx},${vz - 1}`), // +x,-z
        mp: occupied.has(`${vx - 1},${vz}`), // -x,+z
        pp: occupied.has(`${vx},${vz}`),
      };
      const n = Number(quad.mm) + Number(quad.pm) + Number(quad.mp) + Number(quad.pp);
      let moduleId: string | null = null;
      let yaw: WallModule['yaw'] = 0;
      const yawOf = (qx: 1 | -1, qz: 1 | -1): WallModule['yaw'] =>
        qx === 1 ? (qz === 1 ? 0 : 90) : qz === 1 ? 270 : 180;
      if (n === 1 || (n === 2 && quad.mm === quad.pp)) {
        moduleId = 'cornerOuter';
        yaw = quad.pp ? 0 : quad.pm ? yawOf(1, -1) : quad.mp ? yawOf(-1, 1) : yawOf(-1, -1);
      } else if (n === 3) {
        moduleId = 'cornerInner';
        yaw = !quad.pp ? 0 : !quad.pm ? yawOf(1, -1) : !quad.mp ? yawOf(-1, 1) : yawOf(-1, -1);
      }
      if (moduleId) {
        out.push({
          moduleId,
          class: 'corner',
          style: bp.style,
          level,
          x: vx * GRID,
          z: vz * GRID,
          yaw,
        });
      }
    }
  }
  return out;
}

/** The modules of every level (or one), in a stable order: level, then position */
export function fitWalls(
  bp: Blueprint,
  expansions: readonly string[] = [],
  level?: number,
): WallModule[] {
  const levels = bp.floors.map((f) => f.level).sort((a, b) => a - b);
  return levels
    .filter((l) => level === undefined || l === level)
    .flatMap((l) => fitLevel(bp, expansions, l));
}
