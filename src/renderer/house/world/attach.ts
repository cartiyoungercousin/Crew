// The dressing of the architecture (Crew House housefx)

import {
  OUTDOOR_KINDS,
  drivewaysOf,
  levelsOf,
  roomsOf,
  type Blueprint,
  type Roof,
} from '@shared/home/blueprint';
import { degToYaw, pointInRect, type Rect } from '@shared/home/geometry';
import { boxesOverlap, type SolidBox } from '@shared/home/overlap';
import { FLOOR_HEIGHT, openingWidth } from '@shared/house/moduleTable';
import { CEILING_HEIGHT, ceilingPlan, ceilingY, type CeilingPlan } from './ceilings';
import { TERRAIN_Y, hasModule, moduleKey } from './moduleIndex';
import type { Dress, LightSource, PlacedModule, PorchPlan } from './plan';

const levelY = (level: number): number => level * FLOOR_HEIGHT;

const WALL_TOP = CEILING_HEIGHT;

// ---- what hangs from a ceiling

// Where a pendant's bulb should hang above the floor (m): the rod is whatever the ceiling leaves
// (pendantRod).
export const BULB_HEIGHT = 2.2;
export const MIN_ROD = 0.3;
export const pendantRod = (ceilingHeight: number, bulb = BULB_HEIGHT): number =>
  Math.max(MIN_ROD, ceilingHeight - bulb);

// How deep each chimney sinks into its roof: the `meta.plant.sink` of the kit's defs (tested
// against them)
export const CHIMNEY_SINK = { cottage: 1.2, house: 0.9 } as const;
export const CHIMNEY_FOOT = 0.05;
export const chimneyBase = (top: number, surface: number, sink: number): number =>
  Math.max(top + CHIMNEY_FOOT, top + surface - sink);

export const FLOOR_DECALS: ReadonlySet<string> = new Set([
  'interior/lampPool',
  'night/lightPool',
  'street/lightPool',
]);
export const DECAL_LIFT = 0.012;

export function fillGap(length: number): { size: number; at: number }[] {
  let rest = Math.round(length / 0.25);
  let at = 0;
  const out: { size: number; at: number }[] = [];
  for (const size of [2, 1, 0.5, 0.25]) {
    const n = Math.round(size / 0.25);
    while (rest >= n) {
      out.push({ size, at: at + size / 2 });
      at += size;
      rest -= n;
    }
  }
  return out;
}

export function fillCover(
  a: number,
  b: number,
  sizes: readonly number[] = [2, 1],
): { t: number; size: number }[] {
  const out: { t: number; size: number }[] = [];
  let cur = a;
  for (const size of sizes) {
    while (b - cur >= size - 1e-6) {
      out.push({ t: cur + size / 2, size });
      cur += size;
    }
  }
  const last = sizes[sizes.length - 1] as number;
  if (b - cur > 1e-6) out.push({ t: b - last / 2, size: last });
  return out;
}

export function hash100(level: number, x: number, z: number, salt = 0): number {
  let n = Math.trunc(level) * 7 + Math.round(x * 2) * 11 + Math.round(z * 2) * 13 + salt * 17;
  n = Math.imul(n, 2654435761) >>> 0;
  return (((n >>> 11) ^ (n >>> 5)) >>> 0) % 100;
}

/** How far out of its wall line the Tower's door lantern plate stands (m) */
export const TOWER_LANTERN_OUT = 0.215;
export const VILLA_SCONCE_OUT = 0.1;

export const LIGHT_OUT = 1;

export const LIT_SHARE = 45;

export const OPENING_CLEAR: Record<string, [number, number, number]> = {
  w100: [0.8, 0.9, 1.3],
  w150: [1.3, 0.9, 1.3],
  w200: [1.8, 0.9, 1.3],
  w300: [2.8, 0.9, 1.3],
  f200: [1.8, 0, 2.6],
  f300: [2.8, 0, 2.6],
};

const isWindowId = (id: string): boolean => /^[wf]\d{3}$/.test(id);

export const MASKS = ['maskLit', 'maskCurtain', 'maskPlant', 'maskBlind'] as const;

// one straight stretch of exterior wall on a level
export interface Run {
  level: number;
  axis: 'x' | 'z';
  coord: number;
  a: number;
  b: number;
  /** The wall modules' yaw, degrees */
  yaw: number;
  d: [number, number];
  out: [number, number];
  mods: PlacedModule[];
  openings: { t: number; id: string; m: PlacedModule }[];
}

const pointOn = (run: Pick<Run, 'axis' | 'coord'>, t: number): { x: number; z: number } =>
  run.axis === 'x' ? { x: t, z: run.coord } : { x: run.coord, z: t };

function widthOf(m: PlacedModule): number {
  const w = openingWidth(m.id);
  if (w !== null) return w;
  const wall = /^wall(\d+)$/.exec(m.id);
  if (wall) {
    const n = wall[1] as string;
    return n === '2' ? 2 : n === '1' ? 1 : n === '05' ? 0.5 : 0.25;
  }
  return m.size.w;
}

export function exteriorRuns(modules: readonly PlacedModule[]): Map<number, Run[]> {
  const byLine = new Map<string, PlacedModule[]>();
  for (const m of modules) {
    if (!m.cut?.exterior || m.when === 'cutOnly') continue;
    if (m.cls !== 'wall' && m.cls !== 'window' && m.cls !== 'door') continue;
    const horizontal = m.yaw === 0 || m.yaw === 180;
    const key = `${m.level}|${horizontal ? 'x' : 'z'}|${horizontal ? m.z : m.x}|${m.yaw}`;
    let list = byLine.get(key);
    if (!list) byLine.set(key, (list = []));
    list.push(m);
  }
  const out = new Map<number, Run[]>();
  for (const list of byLine.values()) {
    const first = list[0] as PlacedModule;
    const axis: 'x' | 'z' = first.yaw === 0 || first.yaw === 180 ? 'x' : 'z';
    const t = (m: PlacedModule): number => (axis === 'x' ? m.x : m.z);
    list.sort((p, q) => t(p) - t(q));
    let cur: PlacedModule[] = [];
    let end = Number.NaN;
    const flush = (): void => {
      if (cur.length === 0) return;
      const rad = degToYaw(first.yaw);
      const run: Run = {
        level: first.level,
        axis,
        coord: axis === 'x' ? first.z : first.x,
        a: t(cur[0] as PlacedModule) - widthOf(cur[0] as PlacedModule) / 2,
        b: end,
        yaw: first.yaw,
        d: [Math.cos(rad), -Math.sin(rad)],
        out: [-Math.sin(rad), -Math.cos(rad)],
        mods: cur,
        openings: cur
          .filter((m) => m.cls === 'window' || m.cls === 'door')
          .map((m) => ({ t: t(m), id: m.id, m })),
      };
      const runs = out.get(run.level) ?? [];
      runs.push(run);
      out.set(run.level, runs);
      cur = [];
    };
    for (const m of list) {
      const lo = t(m) - widthOf(m) / 2;
      if (cur.length > 0 && Math.abs(lo - end) > 1e-3) flush();
      cur.push(m);
      end = t(m) + widthOf(m) / 2;
    }
    flush();
  }
  return out;
}

function face(out: readonly [number, number]): 'front' | 'back' | 'left' | 'right' {
  if (out[1] < -0.5) return 'front';
  if (out[1] > 0.5) return 'back';
  return out[0] < -0.5 ? 'left' : 'right';
}

export interface AttachInput {
  blueprint: Blueprint;
  expansions: readonly string[];
  // The plan's wall, floor, roof and pool modules.
  modules: readonly PlacedModule[];
  indoor: ReadonlyMap<number, readonly Rect[]>;
  lamps?: readonly { x: number; y: number; z: number; level: number }[];
  furniture?: readonly (SolidBox & { level: number })[];
  tables?: readonly { x: number; z: number; level: number }[];
}

export interface Attachments {
  modules: PlacedModule[];
  lights: LightSource[];
  porch: PorchPlan | null;
  hip: boolean;
}

interface Frame {
  level: number;
  x: number;
  z: number;
  // Degrees.
  yaw: number;
}

class Builder {
  readonly out: PlacedModule[] = [];
  readonly lights: LightSource[] = [];
  porch: PorchPlan | null = null;
  readonly style: string;
  readonly runs: Map<number, Run[]>;
  readonly levels: number[];
  readonly corners = new Map<number, { x: number; z: number; yaw: number }[]>();
  readonly ceilings: CeilingPlan;

  constructor(readonly input: AttachInput) {
    this.ceilings = ceilingPlan(input.blueprint, input.expansions);
    this.style = input.blueprint.style;
    this.levels = levelsOf(input.blueprint);
    this.runs = exteriorRuns(input.modules);
    for (const m of input.modules) {
      if (m.cls === 'corner' && m.id === 'cornerOuter' && m.cut?.exterior) {
        const list = this.corners.get(m.level) ?? [];
        list.push({ x: m.x, z: m.z, yaw: m.yaw });
        this.corners.set(m.level, list);
      }
    }
  }

  has(set: string, id: string): boolean {
    return hasModule(moduleKey(set, id));
  }

  put(
    set: string,
    id: string,
    at: Frame & { y?: number },
    opts: {
      dress: Dress;
      host?: PlacedModule;
      when?: PlacedModule['when'];
      scale?: PlacedModule['scale'];
      cast?: boolean;
      roof?: boolean;
      paint?: PlacedModule['paint'];
    },
  ): boolean {
    if (!this.has(set, id)) return false;
    // a decal is a flat sheet that lies up
    if (FLOOR_DECALS.has(moduleKey(set, id))) {
      const floor = opts.dress === 'ground' ? TERRAIN_Y : levelY(at.level);
      const lift = (at.y ?? floor) - floor;
      if (lift < 0 || lift > 0.05 || opts.dress === 'roof') return false;
    }
    const host = opts.host;
    const m: PlacedModule = {
      key: moduleKey(set, id),
      id,
      cls: 'attach',
      level: at.level,
      roof: opts.roof ?? opts.dress === 'roof',
      x: round(at.x),
      y: round(at.y ?? levelY(at.level)),
      z: round(at.z),
      yaw: ((Math.round(at.yaw) % 360) + 360) % 360,
      size: { w: 1, h: 1, d: 1 },
      dress: opts.dress,
    };
    if (host?.cut) m.cut = host.cut;
    if (opts.when) m.when = opts.when;
    if (opts.scale) m.scale = opts.scale;
    if (opts.cast !== undefined) m.cast = opts.cast;
    if (opts.paint) m.paint = opts.paint;
    this.out.push(m);
    return true;
  }

  // A point in the wall frame of a run or module: `u` along the wall, `v` outward, from the frame's
  // origin.
  local(f: Frame, u: number, v: number): { x: number; z: number } {
    const rad = degToYaw(f.yaw);
    return {
      x: f.x + Math.cos(rad) * u - Math.sin(rad) * v,
      z: f.z - Math.sin(rad) * u - Math.cos(rad) * v,
    };
  }

  runsOf(level: number): Run[] {
    return this.runs.get(level) ?? [];
  }

  topWallLevel(): number {
    let top = -Infinity;
    for (const [l, runs] of this.runs) if (runs.length > 0) top = Math.max(top, l);
    return Number.isFinite(top) ? top : 0;
  }

  footprint(): Rect {
    const rects = [...(this.input.indoor.get(0) ?? [])];
    return {
      minX: Math.min(...rects.map((r) => r.minX)),
      maxX: Math.max(...rects.map((r) => r.maxX)),
      minZ: Math.min(...rects.map((r) => r.minZ)),
      maxZ: Math.max(...rects.map((r) => r.maxZ)),
    };
  }

  /** The room of a level that a point is inside (the id), or null */
  roomAt(level: number, x: number, z: number): string | null {
    for (const r of roomsOf(this.input.blueprint, this.input.expansions, level)) {
      if (OUTDOOR_KINDS.includes(r.kind)) continue;
      if (x >= r.rect.minX && x < r.rect.maxX && z >= r.rect.minZ && z < r.rect.maxZ) return r.id;
    }
    return null;
  }
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

// ---- 1. window dressing

const LINEN = ['#F0E4D0', '#DCCBB0'] as const;
const GOLD = ['#E3C184', '#CDA868'] as const;
const CURTAINS: Readonly<Record<string, readonly [string, string]>> = {
  '#f1e4ce': ['#C9855F', '#B4724E'], // oak panelling: terracotta
  '#e3af8e': LINEN,
  '#c4c9a2': LINEN, // olive
  '#6f937d': GOLD, // forest
  '#617a9e': LINEN,
  '#a9626a': GOLD, // wine
  '#edeef0': ['#8C97A8', '#768293'], // pearl: slate blue
  '#868d99': LINEN, // graphite
};
export function curtainPaint(wall: string | undefined): PlacedModule['paint'] {
  const pair = wall ? CURTAINS[wall.toLowerCase()] : undefined;
  return pair ? { curtain: pair[0], curtainFold: pair[1] } : undefined;
}

function windowDressing(b: Builder): void {
  for (const runs of b.runs.values()) {
    for (const run of runs) {
      for (const o of run.openings) {
        if (!isWindowId(o.id)) continue;
        const m = o.m;
        const at: Frame = { level: m.level, x: m.x, z: m.z, yaw: m.yaw };
        // curtains inside, same origin and yaw as the window (a floor-to-ceiling window has the
        // long curtain)
        if (b.style !== 'castle')
          b.put('interior', `curtain${o.id[0] === 'f' ? 'F' : ''}${o.id.slice(1)}`, at, {
            dress: 'interior',
            host: m,
            when: 'fullOnly',
            paint: curtainPaint(m.paint?.wallA),
          });
        // a lit window at night: a mask behind the glass, fitted to the opening
        const clear = OPENING_CLEAR[o.id];
        if (clear && m.level >= 0 && hash100(m.level, m.x, m.z) < LIT_SHARE) {
          const variant = MASKS[hash100(m.level, m.x, m.z, 7) % MASKS.length] as string;
          const rad = degToYaw(m.yaw);
          b.put(
            'night',
            variant,
            {
              ...at,
              x: m.x + Math.sin(rad) * 0.03,
              z: m.z + Math.cos(rad) * 0.03,
              y: levelY(m.level) + clear[1],
            },
            {
              dress: 'mask',
              host: m,
              when: 'fullOnly',
              scale: { x: clear[0], y: clear[2], z: 1 },
            },
          );
        }
      }
    }
  }
}

function plinths(b: Builder): void {
  if (b.style === 'tower') return; // the podium covers the wall down to the ground
  for (const run of b.runsOf(0)) {
    for (const m of run.mods) {
      if (m.cls === 'door') continue;
      const w = widthOf(m);
      let cur = -w / 2;
      for (const p of fillGap(w)) {
        const c = b.local(m, cur + p.size / 2, 0);
        b.put(
          b.style,
          `plinth${String(Math.round(p.size * 100)).padStart(3, '0')}`,
          { ...m, ...c },
          {
            dress: 'shell',
          },
        );
        cur += p.size;
      }
    }
  }
  // the corner blocks that fill the L-notch at every outside corner of the ground floor
  for (const c of b.corners.get(0) ?? [])
    b.put(b.style, 'plinthCorner', { level: 0, x: c.x, z: c.z, yaw: c.yaw }, { dress: 'shell' });
}

function pendants(b: Builder): void {
  // the Castle's rooms hang iron candle rings instead (world/castle: castlePlan chandeliers)
  if (b.style === 'castle') return;
  const bp = b.input.blueprint;
  for (const level of b.levels) {
    const rooms = roomsOf(bp, b.input.expansions, level).filter(
      (r) => !OUTDOOR_KINDS.includes(r.kind),
    );
    // stairs stand in the room under them (the flight) and open the one above (the well)
    const blocked = bp.connectors.filter((c) => c.levels.includes(level)).map((c) => c.rect);
    rooms.forEach((room, i) => {
      const w = room.rect.maxX - room.rect.minX;
      const d = room.rect.maxZ - room.rect.minZ;
      if (w < 2.5 || d < 2.5) return;
      const id = (i + room.id.length) % 3 === 0 ? 'pendantGlobe' : 'pendant';
      // (a kitchen's lamp hangs over the table people eat at)
      const table = b.input.tables?.find((t) => t.level === level && pointInRect(t, room.rect));
      const spot = pendantSpot(b.ceilings, room.rect, level, blocked, table);
      if (!spot) return;
      const { x, z } = spot;
      if (!b.put('interior', id, { level, x, z, yaw: 0 }, { dress: 'interior' })) return;
      // the warm pool the lamp throws on the floor at night (an alpha decal, clear by day)
      b.put(
        'interior',
        'lampPool',
        { level, x, z, yaw: 0, y: levelY(level) + DECAL_LIFT },
        { dress: 'interior' },
      );
      // the point light hangs lower than the lamp
      b.lights.push({
        x,
        y: levelY(level) + 1.7,
        z,
        level,
        kind: 'pendant',
        ceilingY: ceilingY(level),
        rod: pendantRod(WALL_TOP),
      });
    });
  }
}

export function pendantSpot(
  plan: CeilingPlan,
  rect: Rect,
  level: number,
  blocked: readonly Rect[],
  over?: { x: number; z: number },
): { x: number; z: number } | null {
  const how = plan.closure.get(level);
  if (!how) return null;
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;
  const free = (x: number, z: number): boolean => {
    if (x < rect.minX + 0.5 || x > rect.maxX - 0.5 || z < rect.minZ + 0.5 || z > rect.maxZ - 0.5)
      return false;
    if (
      blocked.some(
        (r) => x > r.minX - 0.3 && x < r.maxX + 0.3 && z > r.minZ - 0.3 && z < r.maxZ + 0.3,
      )
    )
      return false;
    const c = how.get(`${Math.floor(x / 0.25)},${Math.floor(z / 0.25)}`);
    return c === 'slab' || c === 'panel' || c === 'annex';
  };
  if (over && free(over.x, over.z)) return { x: over.x, z: over.z };
  if (free(cx, cz)) return { x: cx, z: cz };
  let best: { x: number; z: number; d: number } | null = null;
  for (let x = rect.minX + 0.5; x <= rect.maxX - 0.5 + 1e-9; x += 0.5)
    for (let z = rect.minZ + 0.5; z <= rect.maxZ - 0.5 + 1e-9; z += 0.5) {
      if (!free(x, z)) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (!best || d < best.d) best = { x, z, d };
    }
  return best ? { x: best.x, z: best.z } : null;
}

function lampPools(b: Builder): void {
  for (const l of b.input.lamps ?? [])
    b.put(
      'interior',
      'lampPool',
      { level: l.level, x: l.x, z: l.z, yaw: 0, y: l.y + DECAL_LIFT },
      { dress: 'interior' },
    );
}

const COTTAGE_TAN = Math.tan((32 * Math.PI) / 180);
const COTTAGE_EAVE = 0.18 - 0.45 * COTTAGE_TAN;
const cottageSurface = (span: number, d: number): number =>
  COTTAGE_EAVE + (span / 2 + 0.45 - d) * COTTAGE_TAN;

function frontDoor(b: Builder): { m: PlacedModule; run: Run } | null {
  for (const run of b.runsOf(0)) {
    if (run.out[1] > -0.5) continue;
    for (const o of run.openings) if (o.id === 'd100' || o.id === 'd200') return { m: o.m, run };
  }
  return null;
}

function cottageRoof(b: Builder, roof: Roof, span: number): void {
  const r = roof.rect;
  const ridgeX = (r.minX + r.maxX) / 2;
  const top = levelY(roof.level) + WALL_TOP;
  // the chimney, sunk into the roof surface
  const cx = r.minX + 2.2;
  const cz = r.minZ + 4;
  const d = Math.max(0, Math.abs(cx - ridgeX) - 0.42);
  b.put(
    'cottage',
    'chimney',
    {
      level: roof.level,
      x: cx,
      z: cz,
      yaw: 0,
      y: chimneyBase(top, cottageSurface(span, d), CHIMNEY_SINK.cottage),
    },
    { dress: 'roof', cast: true },
  );
  // a downspout at each end of each eave wall, 0.5 m from the gable corners
  for (const [sx, yaw] of [
    [1, 270],
    [-1, 90],
  ] as const)
    for (const z of [r.minZ + 0.5, r.maxZ - 0.5]) {
      const x = ridgeX + (sx * span) / 2;
      // a bought annex that stands against this eave wall makes it an inside wall: no downspout in
      // its room
      if (b.roomAt(roof.level, x + sx * 0.2, z) !== null) continue;
      b.put('cottage', 'downspout', { level: roof.level, x, z, yaw }, { dress: 'shell' });
    }
}

function cottagePorch(b: Builder, door: PlacedModule): void {
  const f: Frame = { level: 0, x: door.x, z: door.z, yaw: door.yaw };
  const at = (u: number, v: number, yaw = 0, y = 0): Frame & { y: number } => ({
    level: 0,
    ...b.local(f, u, v),
    yaw: door.yaw + yaw,
    y,
  });
  const w = 4;
  const depth = 2;
  const bays = [-1, 1];
  bays.forEach((u, i) => {
    // 1 % wider: two 2 m panels that only touch leave a hairline crack with the lawn showing
    // through
    b.put('cottage', 'porchFloor200', at(u, 1.2), {
      dress: 'shell',
      scale: { x: 1.01, y: 1, z: 1 },
    });
    const id =
      i === 0 ? 'porchRoofEndL200' : i === bays.length - 1 ? 'porchRoofEnd200' : 'porchRoof200';
    b.put('cottage', id, at(u, 0), { dress: 'roof', cast: true, scale: { x: 1.01, y: 1, z: 1 } });
  });
  const vPost = 0.2 + depth - 0.12;
  for (const u of [-w / 2 + 0.12, -1, 1, w / 2 - 0.12])
    b.put('cottage', 'porchPost', at(u, vPost), { dress: 'roof' });
  b.put('cottage', 'porchRail100', at(-1.5, vPost), { dress: 'shell' });
  b.put('cottage', 'porchRail100', at(1.5, vPost), { dress: 'shell' });
  b.put('cottage', 'porchRail200', at(-w / 2 + 0.12, 1.2, 90), { dress: 'shell' });
  b.put('cottage', 'porchRail200', at(w / 2 - 0.12, 1.2, 90), { dress: 'shell' });
  b.put('cottage', 'porchSteps200', at(0, 0.2 + depth), { dress: 'shell' });
  // dressing: the hanging lantern, the doormat, two potted plants and the house number
  if (b.put('cottage', 'porchLantern', at(0, 1.305, 0, 2.67), { dress: 'roof' })) {
    const p = b.local(f, 0, 1.305);
    b.lights.push({ x: p.x, y: 2.3, z: p.z, level: 0, kind: 'lantern' });
  }
  b.put('cottage', 'doormat', at(0, 0.58), { dress: 'shell' });
  b.put('cottage', 'plantPotA', at(-1.35, 0.62), { dress: 'shell' });
  b.put('cottage', 'plantPotB', at(1.35, 0.62), { dress: 'shell' });
  b.put('cottage', 'houseNumber', at(0.95, 0), { dress: 'shell' });
  const lo = b.local(f, -w / 2, 0);
  const hi = b.local(f, w / 2, 0);
  const front = b.local(f, 0, 0.2 + depth);
  b.porch = {
    x0: Math.min(lo.x, hi.x),
    x1: Math.max(lo.x, hi.x),
    zFront: front.z,
    zWall: door.z,
    doorX: door.x,
  };
}

function cottage(b: Builder): void {
  const bp = b.input.blueprint;
  const roof = bp.roofs[0];
  if (roof && roof.kind === 'gable') {
    const w = roof.rect.maxX - roof.rect.minX;
    const d = roof.rect.maxZ - roof.rect.minZ;
    const across = (roof.ridge ?? (d >= w ? 'z' : 'x')) === 'z' ? w : d;
    const span = Math.max(6, Math.min(14, 2 * Math.ceil(across / 2 - 1e-9)));
    cottageRoof(b, roof, span);
  }
  // shutters on every window (the pair carries its own sill), a flower box under the windows that
  // face the street
  for (const runs of b.runs.values())
    for (const run of runs)
      for (const o of run.openings) {
        if (!isWindowId(o.id) || o.id[0] === 'f') continue;
        const f: Frame = { level: o.m.level, x: o.m.x, z: o.m.z, yaw: o.m.yaw };
        b.put('cottage', `shutters${o.id.slice(1)}`, f, {
          dress: 'shell',
          host: o.m,
          when: 'fullOnly',
        });
        if (face(run.out) === 'front')
          b.put('cottage', `flowerBox${o.id.slice(1)}`, f, {
            dress: 'shell',
            host: o.m,
            when: 'fullOnly',
          });
      }
  const door = frontDoor(b);
  if (door) cottagePorch(b, door.m);
}

const HOUSE_TAN = Math.tan((30 * Math.PI) / 180);
export const HOUSE_PORCH_W = 3.8;
const houseSurface = (r: Rect, x: number, z: number): number => {
  const d = Math.min(z - r.minZ, r.maxZ - z, x - r.minX, r.maxX - x);
  return 0.52 + HOUSE_TAN * d;
};

export const DORMER_FRONT = 1.2;
export const DORMER_RUN = 3.4;
export const DORMER_HALF = 0.73;

export function dormerXs(r: Rect): number[] {
  const need = DORMER_FRONT + DORMER_RUN + DORMER_HALF;
  const lo = r.minX + need;
  const hi = r.maxX - need;
  if (hi - lo >= 2 * DORMER_HALF + 0.6) return [lo, hi];
  return [(r.minX + r.maxX) / 2];
}

function houseRoof(b: Builder, roof: Roof): void {
  const r = roof.rect;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  const sRaw = Math.min(w, d);
  const span = Math.max(6, Math.min(14, 2 * Math.ceil(sRaw / 2 - 1e-9)));
  const axis = roof.ridge ?? (w >= d ? 'x' : 'z');
  const top = levelY(roof.level) + WALL_TOP;
  const P = (u: number, v: number): { x: number; z: number } =>
    axis === 'x' ? { x: u, z: v } : { x: v, z: u };
  const cross = axis === 'x' ? (r.minZ + r.maxZ) / 2 : (r.minX + r.maxX) / 2;
  const a0 = (axis === 'x' ? r.minX : r.minZ) + sRaw / 2;
  const a1 = (axis === 'x' ? r.maxX : r.maxZ) - sRaw / 2;
  const [yawA, yawB, yawR] = axis === 'x' ? [0, 180, 0] : [270, 90, 270];
  const lvl = roof.level;
  const roofPiece = (id: string, u: number, yaw: number, scaleX = 1): void => {
    const p = P(u, cross);
    b.put(
      'house',
      id,
      { level: lvl, x: p.x, z: p.z, yaw, y: top },
      {
        dress: 'roof',
        cast: true,
        scale: scaleX === 1 ? undefined : { x: scaleX, y: 1, z: 1 },
      },
    );
  };
  roofPiece(`hipEnd${span}`, a0, yawA);
  roofPiece(`hipEnd${span}`, a1, yawB);
  const length = a1 - a0;
  if (length > 0.01) {
    const n = Math.max(1, Math.ceil(length / 2 - 1e-9));
    const piece = length / n;
    for (let i = 0; i < n; i++) roofPiece(`hipRidge${span}`, a0 + i * piece, yawR, piece);
  }
  // two gabled dormers on the street-side slope, kept on that slope
  if (axis === 'x')
    for (const x of dormerXs(r)) {
      const z = r.minZ + DORMER_FRONT;
      b.put(
        'house',
        'dormer120',
        { level: lvl, x, z, yaw: 0, y: top + houseSurface(r, x, z) },
        { dress: 'roof', cast: true },
      );
    }
  // one brick chimney on the east hip face near the ridge end, sunk by meta.plant.sink = 0.9
  const cx = r.maxX - 4.6;
  const cz = (r.minZ + r.maxZ) / 2;
  const hi = Math.max(
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => houseSurface(r, cx + sx * 0.46, cz + sz * 0.36)),
    ),
  );
  b.put(
    'house',
    'chimney',
    { level: lvl, x: cx, z: cz, yaw: 0, y: chimneyBase(top, hi, CHIMNEY_SINK.house) },
    { dress: 'roof', cast: true },
  );
}

function housePorch(b: Builder, door: PlacedModule, run: Run): void {
  const f: Frame = { level: 0, x: door.x, z: door.z, yaw: door.yaw };
  const same = b
    .runsOf(0)
    .filter((q) => q.axis === run.axis && Math.abs(q.coord - run.coord) < 1e-6 && q.out[1] < -0.5);
  const wa = Math.min(...same.map((q) => q.a));
  const wb = Math.max(...same.map((q) => q.b));
  const t0 = run.axis === 'x' ? door.x : door.z;
  // 3.8 m (two 2 m bays at 95 %)
  const width = HOUSE_PORCH_W;
  const bay = width / 2;
  const x0 = Math.min(Math.max(t0 - width / 2, wa), wb - width);
  const x1 = x0 + width;
  // the wall frame of the front wall: local u along +x of the module = the plan x (yaw 0)
  const uOf = (t: number): number => (t - t0) * Math.sign(run.axis === 'x' ? run.d[0] : run.d[1]);
  const at = (t: number, v: number, yaw = 0, y = 0): Frame & { y: number } => ({
    level: 0,
    ...b.local(f, uOf(t), v),
    yaw: door.yaw + yaw,
    y,
  });
  // a double front door gets its own surround: the single door's has sidelights that would hang
  // across the leaves
  const double = door.id === 'd200';
  b.put('house', double ? 'doorSurround200' : 'doorSurround', at(t0, 0), {
    dress: 'shell',
    host: door,
    when: 'fullOnly',
  });
  // the house number on the siding beside the door surround (clear of the porch swing)
  b.put('cottage', 'houseNumber', at(t0 - (double ? 1.7 : 1.45), 0), { dress: 'shell' });
  const n = 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + bay / 2 + bay * i;
    const k = bay / 2;
    b.put('house', 'porchFloor200', at(x, 1.2), { dress: 'shell', scale: { x: k, y: 1, z: 1 } });
    const id = i === n - 1 ? 'porchRoofEnd200' : i === 0 ? 'porchRoofEndL200' : 'porchRoof200';
    b.put('house', id, at(x, 0), {
      dress: 'roof',
      cast: true,
      scale: { x: k * 1.01, y: 1, z: 1 },
    });
  }
  const postV = 2.1;
  const xpa = x0 + 0.26;
  const xpb = x1 - 0.26;
  for (const x of [xpa, xpb]) b.put('house', 'porchPost', at(x, postV), { dress: 'roof' });
  const s0 = t0 - 1;
  const s1 = t0 + 1;
  if (s0 - xpa > 0.2)
    b.put('house', 'porchRail100', at((xpa + s0) / 2, postV), {
      dress: 'shell',
      scale: { x: s0 - xpa, y: 1, z: 1 },
    });
  if (xpb - s1 > 0.2)
    b.put('house', 'porchRail100', at((s1 + xpb) / 2, postV), {
      dress: 'shell',
      scale: { x: xpb - s1, y: 1, z: 1 },
    });
  for (const x of [xpa, xpb])
    b.put('house', 'porchRail200', at(x, (postV + 0.25) / 2, 90), {
      dress: 'shell',
      scale: { x: (postV - 0.25) / 2, y: 1, z: 1 },
    });
  b.put('house', 'porchSteps200', at(t0, 2.2), { dress: 'shell' });
  // the swing hangs along the side rail, facing across the porch
  const swingV = 1.05;
  b.put(
    'house',
    'porchSwing',
    at(xpb - 0.42, swingV, 270, 2.3 + Math.tan((10 * Math.PI) / 180) * (-swingV + 2.3) - 0.14),
    {
      dress: 'roof',
    },
  );
  const lo = b.local(f, uOf(x0), 0);
  const hi = b.local(f, uOf(x1), 0);
  const front = b.local(f, 0, 2.2);
  b.porch = {
    x0: Math.min(lo.x, hi.x),
    x1: Math.max(lo.x, hi.x),
    zFront: front.z,
    zWall: door.z,
    doorX: door.x,
  };
}

function house(b: Builder): void {
  const bp = b.input.blueprint;
  for (const roof of bp.roofs) if (roof.kind === 'hip') houseRoof(b, roof);
  for (const runs of b.runs.values())
    for (const run of runs)
      for (const o of run.openings) {
        if (!isWindowId(o.id) || o.id[0] === 'f') continue;
        const m = o.m;
        if (m.level < 0) continue;
        const f: Frame = { level: m.level, x: m.x, z: m.z, yaw: m.yaw };
        const bay = m.level === 0 && o.id === 'w300' && b.has('house', 'bay300');
        if (bay) {
          for (const id of ['bay300', 'bayBase300', 'bayRoof300'])
            b.put('house', id, f, { dress: 'shell', host: m, when: 'fullOnly', cast: true });
        } else {
          b.put(
            'house',
            `shutters${o.id.slice(1)}`,
            { ...f, y: levelY(m.level) + 0.9 },
            { dress: 'shell', host: m, when: 'fullOnly' },
          );
        }
        if (m.level === 0 && !bay)
          b.put(
            'house',
            `flowerBox${o.id.slice(1)}`,
            { ...f, y: levelY(0) + 0.9 },
            { dress: 'shell', host: m, when: 'fullOnly' },
          );
      }
  const door = frontDoor(b);
  if (door && b.has('house', 'porchFloor200')) housePorch(b, door.m, door.run);
}

const CLAD_ROOMS = ['cinema'];
export const VILLA_CLAD_FROM = 1;

function villa(b: Builder): void {
  const bp = b.input.blueprint;
  const door = frontDoor(b);
  if (door) {
    const m = door.m;
    const f: Frame = { level: 0, x: m.x, z: m.z, yaw: m.yaw };
    // a double front door gets its own surround (the single door's side-light would hang across the
    // leaves)
    const double = m.id === 'd200';
    b.put('villa', double ? 'entrySurround200' : 'entrySurround', f, {
      dress: 'shell',
      host: m,
      when: 'fullOnly',
    });
    // the house number beside the entrance
    b.put(
      'cottage',
      'houseNumber',
      { ...f, ...b.local(f, double ? -1.6 : -1.25, 0) },
      { dress: 'shell' },
    );
    b.put('villa', 'entryStoop200', f, { dress: 'shell' });
    // planter walls either side of the stoop, 0.55 m in front of the facade (the long side runs
    // along x)
    b.put(
      'villa',
      'planterWall200',
      { level: 0, x: m.x + 2.2, z: m.z - 0.55, yaw: 0 },
      { dress: 'shell' },
    );
    b.put(
      'villa',
      'planterWall100',
      { level: 0, x: m.x - 1.5, z: m.z - 0.55, yaw: 0 },
      { dress: 'shell' },
    );
    const drive = Math.min(
      ...drivewaysOf(bp)
        .filter((d) => d.size === 'car' && d.rect.minX > m.x)
        .map((d) => d.rect.minX),
    );
    if (bp.tier !== 'estate' && Number.isFinite(drive)) {
      const from = m.x + 1.1;
      const n = Math.max(1, Math.round((drive - from) / 1.05));
      const step = (drive - from) / n;
      for (let i = 0; i < n; i++)
        b.put(
          'villa',
          'stepPaver',
          { level: 0, x: from + step * (i + 0.5), z: m.z - 2.2, yaw: 0 },
          { dress: 'ground' },
        );
    }
    // the cantilever canopy over the front door
    b.put('villa', 'canopy200', f, { dress: 'shell', host: m, when: 'fullOnly', cast: true });
    const p = b.local(f, 0, 0.9);
    b.lights.push({ x: p.x, y: 2.8, z: p.z, level: 0, kind: 'canopy' });
  }
  // brise-soleil over every floor-to-ceiling glass wall, timber cladding on the clad rooms' outside
  // walls
  for (const runs of b.runs.values())
    for (const run of runs) {
      for (const o of run.openings) {
        // (the Estate's tall windows get iron Juliet balconies instead: estate())
        if ((o.id !== 'f200' && o.id !== 'f300') || bp.tier === 'estate') continue;
        // the fins stand 0.1 to 0.4 m out from the glass (wall frame -z)
        const yaw = degToYaw(o.m.yaw);
        const fins: SolidBox = {
          x: o.m.x - Math.sin(yaw) * 0.255,
          z: o.m.z - Math.cos(yaw) * 0.255,
          hx: o.id === 'f300' ? 1.48 : 0.98,
          hz: 0.16,
          yaw,
        };
        if (
          (b.input.furniture ?? []).some(
            (f) =>
              f.level === o.m.level &&
              boxesOverlap(fins, { ...f, y0: undefined, y1: undefined }, 0.02),
          )
        )
          continue;
        b.put(
          'villa',
          `brise${o.id.toUpperCase()}`,
          { level: o.m.level, x: o.m.x, z: o.m.z, yaw: o.m.yaw },
          {
            dress: 'shell',
            host: o.m,
            when: 'fullOnly',
            cast: true,
          },
        );
      }
      for (const m of run.mods) {
        const c = b.local(m, 0, -0.2);
        // the upper storey is a timber box over the stucco ground floor (the long side walls were
        // 14 m of blank render)
        const timberBox = bp.tier === 'villa' && m.level >= VILLA_CLAD_FROM;
        if (!timberBox && !CLAD_ROOMS.includes(b.roomAt(m.level, c.x, c.z) ?? '')) continue;
        const id = /^wall/.test(m.id)
          ? `cladWall${m.id.slice(4)}`
          : /^[wf]\d/.test(m.id)
            ? `clad${m.id[0].toUpperCase()}${m.id.slice(1)}`
            : `clad${m.id[0].toUpperCase()}${m.id.slice(1)}`;
        b.put(
          'villa',
          id,
          { level: m.level, x: m.x, z: m.z, yaw: m.yaw },
          { dress: 'shell', host: m, when: 'always' },
        );
      }
    }
  // sconces at both ends of the garage doors
  for (const run of b.runsOf(0)) {
    const garage = run.openings.filter((o) => o.id === 'g300');
    if (garage.length === 0) continue;
    const ts = [
      (garage[0] as (typeof garage)[number]).t - 1.5 - 0.25,
      (garage[garage.length - 1] as (typeof garage)[number]).t + 1.5 + 0.25,
    ];
    for (const t of ts) {
      const p = pointOn(run, t);
      const x = p.x + run.out[0] * VILLA_SCONCE_OUT;
      const z = p.z + run.out[1] * VILLA_SCONCE_OUT;
      const yaw = (Math.atan2(run.out[0], run.out[1]) * 180) / Math.PI;
      if (b.put('night', 'sconce', { level: 0, x, z, yaw, y: 1.95 }, { dress: 'shell' }))
        b.lights.push({
          x: x + run.out[0] * LIGHT_OUT,
          y: 2.1,
          z: z + run.out[1] * LIGHT_OUT,
          level: 0,
          kind: 'sconce',
        });
    }
  }
  villaRoof(b, bp);
}

function villaRoof(b: Builder, bp: Blueprint): void {
  const top = b.topWallLevel();
  const flats = bp.roofs.filter((r) => r.kind === 'flat');
  if (flats.length === 0) return;
  const y = levelY(top) + WALL_TOP + 0.2;
  const roofLevel = top;
  const STEP = 0.25;
  const rects = b.input.indoor.get(top) ?? [];
  const cells = new Set<string>();
  const key = (i: number, k: number): string => `${i},${k}`;
  for (const r of rects)
    for (let i = Math.round(r.minX / STEP); i < Math.round(r.maxX / STEP); i++)
      for (let k = Math.round(r.minZ / STEP); k < Math.round(r.maxZ / STEP); k++)
        cells.add(key(i, k));
  const inset = Math.round(1 / STEP);
  const inner = new Set<string>();
  for (const c of cells) {
    const [i, k] = c.split(',').map(Number) as [number, number];
    let ok = true;
    for (let a = -inset; a <= inset && ok; a++)
      for (let q = -inset; q <= inset; q++)
        if (!cells.has(key(i + a, k + q))) {
          ok = false;
          break;
        }
    if (ok) inner.add(c);
  }
  for (const [s, suffix] of [
    [2, '200'],
    [1, '100'],
    [0.5, '050'],
  ] as const) {
    const n = Math.round(s / STEP);
    const sorted = [...inner]
      .map((c) => c.split(',').map(Number) as [number, number])
      .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [i, k] of sorted) {
      if (!inner.has(key(i, k)) || i % n || k % n) continue;
      const block: string[] = [];
      for (let a = 0; a < n; a++) for (let q = 0; q < n; q++) block.push(key(i + a, k + q));
      if (!block.every((c) => inner.has(c))) continue;
      for (const c of block) inner.delete(c);
      b.put(
        'villa',
        `roofGravel${suffix}`,
        { level: roofLevel, x: (i + n / 2) * STEP, z: (k + n / 2) * STEP, yaw: 0, y },
        { dress: 'roof' },
      );
    }
  }
  const hall = roomsOf(bp, b.input.expansions, top).find(
    (r) => !OUTDOOR_KINDS.includes(r.kind) && /hall/.test(r.id),
  );
  if (hall) {
    const cx = (hall.rect.minX + hall.rect.maxX) / 2;
    for (const fz of [0.25, 0.68])
      b.put(
        'villa',
        'skylight',
        {
          level: roofLevel,
          x: cx,
          z: hall.rect.minZ + (hall.rect.maxZ - hall.rect.minZ) * fz,
          yaw: 0,
          y,
        },
        { dress: 'roof' },
      );
  }
  const area = (r: Rect): number => (r.maxX - r.minX) * (r.maxZ - r.minZ);
  const sorted = [...flats].sort((p, q) => area(q.rect) - area(p.rect));
  const main = (sorted[0] as (typeof flats)[number]).rect;
  const small = sorted[1]?.rect ?? main;
  b.put(
    'villa',
    'roofHatch',
    { level: roofLevel, x: main.minX + 5, z: main.minZ + 3.5, yaw: 0, y },
    { dress: 'roof' },
  );
  b.put(
    'villa',
    'acUnit',
    { level: roofLevel, x: main.maxX - 1.8, z: main.maxZ - 1.6, yaw: 180, y },
    { dress: 'roof' },
  );
  b.put(
    'villa',
    'solarArray',
    {
      level: roofLevel,
      x: (small.minX + small.maxX) / 2 - 0.2,
      z: (small.minZ + small.maxZ) / 2 + 0.2,
      yaw: 0,
      y,
    },
    { dress: 'roof', cast: true },
  );
  terrace(b, top);
}

function terrace(b: Builder, top: number): void {
  const bp = b.input.blueprint;
  const y = levelY(top) + 0.045;
  for (const room of roomsOf(bp, b.input.expansions, top)) {
    if (room.kind !== 'terrace') continue;
    const rc = room.rect;
    let best: [number, number] | null = null;
    for (const r of b.input.indoor.get(top) ?? []) {
      if (Math.abs(r.minZ - rc.maxZ) > 1e-6) continue;
      const lo = Math.max(r.minX, rc.minX);
      const hi = Math.min(r.maxX, rc.maxX);
      if (hi - lo >= 4 && (!best || hi - lo > best[1] - best[0])) best = [lo, hi];
    }
    if (best && b.has('villa', 'pergola')) {
      const x = (best[0] + best[1]) / 2;
      const z = rc.maxZ - 0.2 - 1.6;
      b.put('villa', 'pergola', { level: top, x, z, yaw: 0, y }, { dress: 'shell', cast: true });
      b.lights.push({ x, y: y + 2.1, z, level: top, kind: 'string' });
      // two strands of string lights under the pergola's front beam
      b.put(
        'night',
        'stringLights4',
        { level: top, x, z: z - 1.45, yaw: 0, y: y + 2.2 },
        { dress: 'shell' },
      );
    }
    // planters 0.38 m inside every glass rail of the terrace, 2 m pieces centred along the run with
    // a 1 m filler
    const placed: SolidBox[] = [];
    for (const run of railRuns(b, room.rect, top)) {
      if (run.length < 3) continue;
      const usable = run.length - 0.6;
      const n2 = Math.floor(usable / 2);
      const rest = usable - 2 * n2;
      const pieces = [...Array<number>(n2).fill(2), ...(rest >= 1 ? [1] : [])];
      const total = pieces.reduce((s, v) => s + v, 0);
      let cur = run.a + (run.length - total) / 2;
      for (const len of pieces) {
        const t = cur + len / 2;
        const p = run.axis === 'x' ? { x: t, z: run.coord } : { x: run.coord, z: t };
        cur += len;
        // a planter never stands in the furniture on the terrace, nor in the one round the corner
        // (two rails meet there)
        const box: SolidBox = {
          x: p.x + run.inward[0] * 0.38,
          z: p.z + run.inward[1] * 0.38,
          hx: run.axis === 'x' ? len / 2 + 0.02 : 0.24,
          hz: run.axis === 'x' ? 0.24 : len / 2 + 0.02,
          yaw: 0,
        };
        const furniture = (b.input.furniture ?? []).filter((f) => f.level === top);
        if (
          [...furniture, ...placed].some((o) =>
            boxesOverlap(box, { ...o, y0: undefined, y1: undefined }, 0.02),
          )
        )
          continue;
        placed.push(box);
        b.put(
          'villa',
          `terracePlanter${String(Math.round(len * 100)).padStart(3, '0')}`,
          {
            level: top,
            x: p.x + run.inward[0] * 0.38,
            z: p.z + run.inward[1] * 0.38,
            yaw: run.axis === 'x' ? 0 : 90,
            y,
          },
          { dress: 'shell' },
        );
      }
    }
  }
}

interface RailRun {
  axis: 'x' | 'z';
  coord: number;
  a: number;
  b: number;
  length: number;
  inward: [number, number];
}

function railRuns(b: Builder, room: Rect, level: number): RailRun[] {
  const rails = b.input.modules.filter(
    (m) => m.cls === 'rail' && m.level === level && /^glassRail/.test(m.id),
  );
  const groups = new Map<string, { t0: number; t1: number }[]>();
  for (const m of rails) {
    const horizontal = m.yaw === 0 || m.yaw === 180;
    const key = `${horizontal ? 'x' : 'z'}|${horizontal ? m.z : m.x}`;
    const half = m.size.w / 2;
    const t = horizontal ? m.x : m.z;
    const list = groups.get(key) ?? [];
    list.push({ t0: t - half, t1: t + half });
    groups.set(key, list);
  }
  const out: RailRun[] = [];
  const cx = (room.minX + room.maxX) / 2;
  const cz = (room.minZ + room.maxZ) / 2;
  for (const [key, list] of groups) {
    const [axis, coordRaw] = key.split('|') as ['x' | 'z', string];
    const coord = Number(coordRaw);
    list.sort((p, q) => p.t0 - q.t0);
    let cur: { t0: number; t1: number } | null = null;
    const push = (r: { t0: number; t1: number }): void => {
      const inward: [number, number] =
        axis === 'x' ? [0, Math.sign(cz - coord) || 1] : [Math.sign(cx - coord) || 1, 0];
      out.push({ axis, coord, a: r.t0, b: r.t1, length: r.t1 - r.t0, inward });
    };
    for (const r of list) {
      if (cur && Math.abs(r.t0 - cur.t1) < 1e-3) cur.t1 = r.t1;
      else {
        if (cur) push(cur);
        cur = { ...r };
      }
    }
    if (cur) push(cur);
  }
  return out;
}

function towerPodium(b: Builder): void {
  const door = frontDoor(b);
  for (const run of b.runsOf(0)) {
    // a cafe bay: two w150 windows 2 m apart with room for the 4 m shopfront around them
    const wins = run.openings.filter((o) => o.id === 'w150').map((o) => o.t);
    let shop: number | null = null;
    if (run.out[1] < -0.5)
      for (const t0 of wins)
        if (
          wins.some((t1) => Math.abs(t1 - (t0 + 2)) < 1e-6) &&
          t0 - 1 >= run.a - 1e-6 &&
          t0 + 3 <= run.b + 1e-6
        ) {
          shop = t0 + 1;
          break;
        }
    const feats: { a: number; b: number; id: string; t: number; m?: PlacedModule }[] = [];
    for (const m of run.mods) {
      const t = run.axis === 'x' ? m.x : m.z;
      if (isWindowId(m.id)) {
        if (shop !== null && t >= shop - 2 && t <= shop + 2) continue;
        const w = widthOf(m);
        feats.push({ a: t - w / 2, b: t + w / 2, id: `podiumW${m.id.slice(1)}`, t, m });
      } else if (m.id === 'd100') feats.push({ a: t - 1, b: t + 1, id: 'portal200', t, m });
      else if (m.id === 'd200') feats.push({ a: t - 1, b: t + 1, id: 'podiumD200', t, m });
    }
    if (shop !== null) feats.push({ a: shop - 2, b: shop + 2, id: 'shopfront400', t: shop });
    feats.sort((p, q) => p.a - q.a);
    let cur = run.a;
    const plain = (from: number, to: number): void => {
      if (to - from < 1e-6) return;
      for (const p of fillGap(to - from)) {
        const pt = pointOn(run, from + p.at);
        b.put(
          'tower',
          `podium${String(Math.round(p.size * 100)).padStart(3, '0')}`,
          { level: 0, ...pt, yaw: run.yaw },
          { dress: 'shell', host: run.mods[0], when: 'always' },
        );
      }
    };
    for (const f of feats) {
      if (f.a < cur - 1e-6 || f.b > run.b + 1e-6) continue;
      plain(cur, f.a);
      const pt = pointOn(run, f.t);
      b.put(
        'tower',
        f.id,
        { level: 0, ...pt, yaw: run.yaw },
        { dress: 'shell', host: f.m ?? run.mods[0], when: 'always' },
      );
      cur = f.b;
      if (f.id === 'portal200' && run.out[1] < -0.5) {
        b.put('tower', 'stoop200', { level: 0, ...pt, yaw: run.yaw }, { dress: 'shell' });
        b.put(
          'tower',
          'awning200',
          { level: 0, ...pt, yaw: run.yaw },
          { dress: 'shell', host: f.m, when: 'fullOnly' },
        );
        // the lanterns either side of the door
        for (const side of [-1.35, 1.35]) {
          // the bracket's plate sits on the podium's face (0.215 m out of the wall line: the podium
          // wall's dominant face)
          const lp = {
            x: pt.x + run.d[0] * side + run.out[0] * TOWER_LANTERN_OUT,
            z: pt.z + run.d[1] * side + run.out[1] * TOWER_LANTERN_OUT,
          };
          const yaw = (Math.atan2(run.out[0], run.out[1]) * 180) / Math.PI;
          if (b.put('night', 'lanternPorch', { level: 0, ...lp, yaw, y: 2.15 }, { dress: 'shell' }))
            b.lights.push({
              x: lp.x + run.out[0] * LIGHT_OUT,
              y: 1.9,
              z: lp.z + run.out[1] * LIGHT_OUT,
              level: 0,
              kind: 'lantern',
            });
        }
      }
      if (f.id === 'shopfront400')
        b.put('tower', 'cafeTerrace400', { level: 0, ...pt, yaw: run.yaw }, { dress: 'shell' });
    }
    plain(cur, run.b);
  }
  for (const c of b.corners.get(0) ?? [])
    b.put('tower', 'podiumCorner', { level: 0, ...c }, { dress: 'shell', when: 'always' });
  void door;
}

function band(
  b: Builder,
  set: string,
  prefix: string,
  level: number,
  y: number,
  corner?: string,
): void {
  for (const run of b.runsOf(level)) {
    for (const p of fillGap(run.b - run.a)) {
      const pt = pointOn(run, run.a + p.at);
      b.put(
        set,
        `${prefix}${String(Math.round(p.size * 100)).padStart(3, '0')}`,
        { level, ...pt, yaw: run.yaw, y },
        {
          dress: 'shell',
          host: run.mods[0],
          when: 'fullOnly',
        },
      );
    }
  }
  if (corner)
    for (const c of b.corners.get(level) ?? [])
      b.put(
        set,
        corner,
        { level, ...c, y },
        { dress: 'shell', when: 'fullOnly', host: b.runsOf(level)[0]?.mods[0] },
      );
}

function estate(b: Builder): void {
  const top = b.topWallLevel();
  for (let level = 1; level <= top; level++)
    band(b, 'tower', 'ledge', level, levelY(level) - 0.2, 'ledgeCorner');
  for (let level = 1; level <= top; level++) {
    const above = b.input.indoor.get(level + 1) ?? [];
    for (const run of b.runsOf(level)) {
      for (const piece of fillGap(run.b - run.a)) {
        const pt = pointOn(run, run.a + piece.at);
        // a wall of the storey above stands on this stretch: no cornice under it
        const ix = pt.x - run.out[0] * 0.3;
        const iz = pt.z - run.out[1] * 0.3;
        const e = 0.01;
        if (
          above.some(
            (r) => ix >= r.minX - e && ix <= r.maxX + e && iz >= r.minZ - e && iz <= r.maxZ + e,
          )
        )
          continue;
        b.put(
          'tower',
          'cornice' + String(Math.round(piece.size * 100)).padStart(3, '0'),
          { level, ...pt, yaw: run.yaw, y: levelY(level) + WALL_TOP },
          { dress: 'shell', host: run.mods[0], when: 'fullOnly' },
        );
      }
    }
  }
  for (let level = 1; level <= top; level++) {
    const above = b.input.indoor.get(level + 1) ?? [];
    for (const c of b.corners.get(level) ?? []) {
      if (above.some((r) => c.x >= r.minX && c.x <= r.maxX && c.z >= r.minZ && c.z <= r.maxZ))
        continue;
      b.put(
        'tower',
        'corniceCorner',
        { level, ...c, y: levelY(level) + WALL_TOP },
        { dress: 'shell' },
      );
    }
  }
  // Juliet balconies on the street side's upper windows
  for (let level = 1; level <= top; level++)
    for (const run of b.runsOf(level)) {
      if (run.out[1] > -0.5) continue;
      for (const o of run.openings) {
        if (!/^[wf](150|200|300)$/.test(o.id)) continue;
        // a floor-to-ceiling window's balcony is the 2 m one stretched across it
        const wide = o.id.endsWith('300');
        b.put(
          'tower',
          wide ? 'juliet200' : 'juliet' + o.id.slice(1),
          { level, x: o.m.x, z: o.m.z, yaw: o.m.yaw },
          {
            dress: 'shell',
            host: o.m,
            when: 'fullOnly',
            ...(wide ? { scale: { x: 1.45, y: 1, z: 1 } } : {}),
          },
        );
      }
    }
}

function tower(b: Builder): void {
  const top = b.topWallLevel();
  towerPodium(b);
  const ledgeLevel = Math.max(1, Math.round((top * 2) / 3));
  const ledgeY = levelY(ledgeLevel) - 0.2;
  band(b, 'tower', 'ledge', ledgeLevel, ledgeY, 'ledgeCorner');
  for (const run of b.runsOf(ledgeLevel))
    for (const p of fillGap(run.b - run.a)) {
      if (p.size < 1) continue;
      const pt = pointOn(run, run.a + p.at);
      b.put(
        'tower',
        `ledgePlanter${String(Math.round(p.size * 100)).padStart(3, '0')}`,
        { level: ledgeLevel, ...pt, yaw: run.yaw, y: ledgeY + 0.35 },
        { dress: 'shell', host: run.mods[0], when: 'fullOnly' },
      );
    }
  // the fire escape on the east wall over the last two w150 windows 2 m apart
  let escape: { run: Run; t: number } | null = null;
  for (const run of b.runsOf(1)) {
    if (run.out[0] <= 0.5) continue;
    const wins = run.openings.filter((o) => o.id === 'w150').map((o) => o.t);
    const pairs = wins.filter((t0) => wins.some((t1) => Math.abs(t1 - (t0 + 2)) < 1e-6));
    if (pairs.length > 0) escape = { run, t: Math.max(...pairs) + 1 };
  }
  if (escape) {
    const pt = pointOn(escape.run, escape.t);
    let variant: 'A' | 'B' = 'A';
    let last: 'A' | 'B' = 'A';
    for (let level = top; level >= 1; level--) {
      b.put(
        'tower',
        `fireEscape${variant}`,
        { level, ...pt, yaw: escape.run.yaw },
        { dress: 'shell', host: escape.run.mods[0], when: 'fullOnly', cast: true },
      );
      last = variant;
      variant = variant === 'A' ? 'B' : 'A';
    }
    const lx = (last === 'A' ? 1 : -1) * 1.38;
    b.put(
      'tower',
      'fireLadder',
      {
        level: 0,
        x: pt.x + escape.run.d[0] * lx,
        z: pt.z + escape.run.d[1] * lx,
        yaw: escape.run.yaw,
      },
      { dress: 'shell' },
    );
  }
  // levels 1..top: a Juliet balcony or a flower box, a pilaster between a pair of w150
  for (let level = 1; level <= top; level++)
    for (const run of b.runsOf(level)) {
      const wins = run.openings.filter((o) => o.id[0] === 'w');
      const front = run.out[1] < -0.5;
      const ts = wins.map((o) => o.t);
      wins.forEach((o, idx) => {
        if (o.id === 'w100') return;
        if (
          escape &&
          escape.run.level === level &&
          escape.run.coord === run.coord &&
          run.axis === escape.run.axis &&
          Math.abs(o.t - escape.t) < 1.5
        )
          return;
        const kind = front && (level + idx) % 2 === 0 ? 'juliet' : 'flowerBox';
        b.put(
          'tower',
          `${kind}${o.id.slice(1)}`,
          { level, x: o.m.x, z: o.m.z, yaw: o.m.yaw },
          { dress: 'shell', host: o.m, when: 'fullOnly' },
        );
        if (o.id === 'w150' && ts.some((t2) => Math.abs(t2 - (o.t + 2)) < 1e-6)) {
          if (escape && escape.run.level === level && Math.abs(o.t + 1 - escape.t) < 0.5) return;
          // the ledge level's planters run the whole wall at the pilasters' foot: a pilaster there
          // stood through a planter
          if (level === ledgeLevel) return;
          const pt = pointOn(run, o.t + 1);
          b.put(
            'tower',
            'pilaster',
            { level, ...pt, yaw: run.yaw },
            { dress: 'shell', host: o.m, when: 'fullOnly' },
          );
        }
      });
    }
  // a painted ghost sign on the longest blank stretch of the east wall (4 m or more between two
  // windows)
  for (const level of [top - 1, top, 2, 1]) {
    let best: { len: number; t: number; run: Run } | null = null;
    for (const run of b.runsOf(level)) {
      if (run.out[0] < 0.5) continue;
      const edges: number[] = [run.a];
      for (const o of run.openings) {
        const w = openingWidth(o.id) ?? 1;
        edges.push(o.t - w / 2, o.t + w / 2);
      }
      edges.push(run.b);
      for (let i = 0; i + 1 < edges.length; i += 2) {
        const a0 = edges[i] as number;
        const a1 = edges[i + 1] as number;
        if (a1 - a0 >= 4 - 1e-6 && (!best || a1 - a0 > best.len))
          best = { len: a1 - a0, t: (a0 + a1) / 2, run };
      }
    }
    if (best) {
      const pt = pointOn(best.run, best.t);
      b.put(
        'tower',
        'ghostSign',
        { level, ...pt, yaw: best.run.yaw },
        { dress: 'shell', host: best.run.mods[0], when: 'always' },
      );
      break;
    }
  }
  // the cornice on every exterior run of the highest wall level
  band(b, 'tower', 'cornice', top, levelY(top) + WALL_TOP, 'corniceCorner');
  towerRoof(b);
}

function towerRoof(b: Builder): void {
  const bp = b.input.blueprint;
  const topLevel = Math.max(...b.levels);
  const room = roomsOf(bp, b.input.expansions, topLevel).find((r) => r.kind === 'terrace');
  if (!room) return;
  const rc = room.rect;
  const y = levelY(topLevel) + 0.045;
  const lvl = topLevel;
  const at = (x: number, z: number, yaw = 0, yy = y): Frame & { y: number } => ({
    level: lvl,
    x,
    z,
    yaw,
    y: yy,
  });
  for (const v of voidsOf(bp, topLevel))
    b.put('tower', 'bulkhead', at((v.minX + v.maxX) / 2, (v.minZ + v.maxZ) / 2, 0, levelY(lvl)), {
      dress: 'shell',
      cast: true,
    });
  b.put('tower', 'waterTower', at(rc.maxX - 2.4, rc.maxZ - 2.8), { dress: 'shell', cast: true });
  b.put('tower', 'hotTub', at(rc.maxX - 3.4, rc.minZ + 3.6), { dress: 'shell' });
  b.put('tower', 'greenhouse', at(rc.minX + 3.3, rc.maxZ - 3.1), { dress: 'shell' });
  if (b.put('tower', 'lights600', at(rc.maxX - 1.45, rc.minZ + 4.4, 90), { dress: 'shell' }))
    b.lights.push({ x: rc.maxX - 1.45, y: y + 2.5, z: rc.minZ + 4.4, level: lvl, kind: 'string' });
  // planters along the inside of the four terrace edges
  const n = Math.round((rc.maxX - rc.minX) / 2);
  for (let i = 0; i < n; i++) {
    const cx = rc.minX + 1 + 2 * i;
    b.put('tower', 'planter200', at(cx, rc.maxZ - 0.36), { dress: 'shell' });
    b.put('tower', 'planter200', at(cx, rc.minZ + 0.36), { dress: 'shell' });
  }
  const m = Math.round((rc.maxZ - rc.minZ) / 2);
  for (let i = 0; i < m; i++) {
    const cz = rc.minZ + 1 + 2 * i;
    b.put('tower', 'planter200', at(rc.maxX - 0.36, cz, 90), { dress: 'shell' });
    b.put('tower', 'planter200', at(rc.minX + 0.36, cz, 90), { dress: 'shell' });
  }
}

function voidsOf(bp: Blueprint, level: number): Rect[] {
  const out: Rect[] = [];
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    const lowest = Math.min(...c.levels);
    if (c.levels.includes(level) && level > lowest) out.push(c.rect);
  }
  return out;
}

function castle(b: Builder): void {
  const bp = b.input.blueprint;
  for (const c of bp.connectors) {
    if (c.kind !== 'stairs') continue;
    const top = Math.max(...c.levels);
    const cx = (c.rect.minX + c.rect.maxX) / 2;
    const cz = (c.rect.minZ + c.rect.maxZ) / 2;
    const room = roomsOf(bp, b.input.expansions, top).find(
      (r) => cx > r.rect.minX && cx < r.rect.maxX && cz > r.rect.minZ && cz < r.rect.maxZ,
    );
    if (!room || room.kind !== 'terrace') continue;
    // a stack serves the top only once: the flight that arrives there
    b.put(
      'castle',
      'bulkhead',
      { level: top, x: cx, z: cz, yaw: c.yaw, y: levelY(top) },
      { dress: 'shell', cast: true },
    );
  }
}

const LEDGE_FLOORS = [1, 4, 7];
const BALCONY_LEVELS = [1, 2, 4, 5, 6, 7, 8];
const FACE_SHIFT = { front: 0, left: 1, back: 2, right: 0 } as const;

function skyscraper(b: Builder): void {
  const fp = b.footprint();
  const corners = b.corners.get(0) ?? [];
  const lobby = frontDoor(b);
  // ledges at the floor lines above the podium, the sky lobby and the middle of the shaft
  for (const n of LEDGE_FLOORS) {
    if (!b.levels.includes(n) || !b.levels.includes(n - 1)) continue;
    const y = levelY(n) - 0.34;
    for (const run of b.runsOf(n - 1))
      for (const p of fillCover(run.a, run.b)) {
        const pt = pointOn(run, p.t);
        b.put(
          'skyscraper',
          `ledge${String(Math.round(p.size * 100)).padStart(3, '0')}`,
          { level: n - 1, ...pt, yaw: run.yaw, y },
          {
            dress: 'shell',
            host: run.mods[0],
            when: 'fullOnly',
          },
        );
      }
    for (const c of b.corners.get(n - 1) ?? [])
      b.put(
        'skyscraper',
        'ledgeCorner',
        { level: n - 1, ...c, y },
        { dress: 'shell', host: b.runsOf(n - 1)[0]?.mods[0], when: 'fullOnly' },
      );
  }
  const below = new Set<string>();
  for (const run of b.runsOf(0))
    for (const o of run.openings)
      if (o.id === 'f300') {
        const fk = face(run.out);
        below.add(`${fk}|${Math.round(fk === 'front' || fk === 'back' ? o.m.x : o.m.z)}`);
      }
  const doorX = lobby ? lobby.m.x : fp.minX + 9;
  for (const lvl of BALCONY_LEVELS) {
    if (!b.levels.includes(lvl)) continue;
    const byFace = new Map<string, { pos: number; m: PlacedModule }[]>();
    for (const run of b.runsOf(lvl))
      for (const o of run.openings) {
        if (o.id !== 'f300') continue;
        const fk = face(run.out);
        const list = byFace.get(fk) ?? [];
        list.push({ pos: fk === 'front' || fk === 'back' ? o.m.x : o.m.z, m: o.m });
        byFace.set(fk, list);
      }
    for (const [fk, list] of byFace) {
      list.sort((p, q) => p.pos - q.pos);
      list.forEach(({ pos, m }, k) => {
        if ((lvl === 1 || lvl === 2) && fk === 'front' && Math.abs(m.x - doorX) <= 3) return; // the lobby canopy and portal stand here
        if (lvl === 1 && below.has(`${fk}|${Math.round(pos)}`)) return;
        const phase = (k + lvl + FACE_SHIFT[fk as keyof typeof FACE_SHIFT]) % 3;
        const f: Frame = { level: lvl, x: m.x, z: m.z, yaw: m.yaw };
        if (phase === 0)
          b.put('skyscraper', 'balcony200', f, {
            dress: 'shell',
            host: m,
            when: 'fullOnly',
            cast: true,
          });
        else if (phase === 1)
          b.put('skyscraper', 'windowBox200', f, { dress: 'shell', host: m, when: 'fullOnly' });
      });
    }
  }
  for (const c of corners)
    b.put('skyscraper', 'plinthCorner', { level: 0, ...c }, { dress: 'shell' });
  for (const run of b.runsOf(0))
    for (const o of run.openings) {
      const f: Frame = { level: 0, x: o.m.x, z: o.m.z, yaw: o.m.yaw };
      if (o.id === 'f300') {
        b.put('skyscraper', 'awning300', f, { dress: 'shell', host: o.m, when: 'fullOnly' });
        for (const k of [-1, 0, 1])
          b.put(
            'skyscraper',
            'planterBox100',
            {
              level: 0,
              x: o.m.x + run.d[0] * k + run.out[0] * 0.6,
              z: o.m.z + run.d[1] * k + run.out[1] * 0.6,
              yaw: o.m.yaw,
              y: -0.3,
            },
            { dress: 'shell' },
          );
      } else if (o.id === 'd200' && face(run.out) === 'front') {
        b.put('skyscraper', 'stoop300', f, { dress: 'shell' });
        b.put('skyscraper', 'lobbyPortal', f, {
          dress: 'shell',
          host: o.m,
          when: 'fullOnly',
          cast: true,
        });
        for (const k of [-2, 0, 2])
          b.put(
            'skyscraper',
            'canopyLobby200',
            { level: 0, x: o.m.x + run.d[0] * k, z: o.m.z + run.d[1] * k, yaw: o.m.yaw },
            { dress: 'shell', host: o.m, when: 'fullOnly', cast: true },
          );
        for (const k of [-1.28, 1.28]) {
          const x = o.m.x + run.d[0] * k;
          const z = o.m.z + run.d[1] * k;
          if (
            b.put(
              'skyscraper',
              'sconce',
              { level: 0, x, z, yaw: o.m.yaw, y: 1.85 },
              { dress: 'shell' },
            )
          )
            b.lights.push({
              x: x + run.out[0] * LIGHT_OUT,
              y: 2.0,
              z: z + run.out[1] * LIGHT_OUT,
              level: 0,
              kind: 'sconce',
            });
        }
        b.lights.push({
          x: o.m.x + run.out[0] * 1.6,
          y: 3.2,
          z: o.m.z + run.out[1] * 1.6,
          level: 0,
          kind: 'canopy',
        });
      }
    }
  const east = corners.find((c) => c.x > (fp.minX + fp.maxX) / 2 && c.z < (fp.minZ + fp.maxZ) / 2);
  if (east) b.put('skyscraper', 'cornerSign', { level: 0, ...east }, { dress: 'shell' });
  const front = b
    .runsOf(0)
    .filter((r) => face(r.out) === 'front')
    .flatMap((r) => r.openings.filter((o) => o.id === 'f300').map((o) => ({ r, o })))
    .sort((p, q) => p.o.m.x - q.o.m.x);
  if (front.length >= 2) {
    const first = front[0] as (typeof front)[number];
    const last = front[front.length - 1] as (typeof front)[number];
    b.put(
      'skyscraper',
      'aframe',
      {
        level: 0,
        x: first.o.m.x + 2.05,
        z: first.o.m.z + first.r.out[1] * 1,
        yaw: first.o.m.yaw,
        y: -0.3,
      },
      { dress: 'shell' },
    );
    b.put(
      'skyscraper',
      'bikeRack200',
      // 1.65 m out: clear of the planter boxes under the awning (at 1.45 the rack stood 0.13 m into
      // them)
      { level: 0, x: last.o.m.x, z: last.o.m.z + last.r.out[1] * 1.65, yaw: last.o.m.yaw, y: -0.3 },
      { dress: 'shell' },
    );
  }
  // the sky lobby (level 3) gets the podium's awnings: a second striped band up the shaft
  if (b.levels.includes(3))
    for (const run of b.runsOf(3))
      for (const o of run.openings)
        if (o.id === 'f300')
          b.put(
            'skyscraper',
            'awning300',
            { level: 3, x: o.m.x, z: o.m.z, yaw: o.m.yaw },
            { dress: 'shell', host: o.m, when: 'fullOnly' },
          );
  // the setback terrace ring at the level 8 / 9 floor line
  const tl = 9;
  if (b.levels.includes(tl)) {
    for (const run of b.runsOf(tl))
      for (const p of fillCover(run.a, run.b, [2])) {
        const pt = pointOn(run, p.t);
        b.put(
          'skyscraper',
          'terrace200',
          { level: tl, ...pt, yaw: run.yaw },
          { dress: 'shell', host: run.mods[0], when: 'fullOnly', cast: true },
        );
      }
    for (const c of b.corners.get(tl) ?? [])
      b.put(
        'skyscraper',
        'terraceCorner',
        { level: tl, ...c },
        { dress: 'shell', host: b.runsOf(tl)[0]?.mods[0], when: 'fullOnly', cast: true },
      );
  }
  // the crown: the CREW marquee, a pergola roof garden with three trees, an antenna with a blink
  // light
  const topLevel = Math.max(...b.levels);
  const ys = levelY(topLevel) + 0.045;
  const cx = (fp.minX + fp.maxX) / 2;
  const at = (x: number, z: number, yaw = 0): Frame & { y: number } => ({
    level: topLevel,
    x,
    z,
    yaw,
    y: ys,
  });
  b.put('skyscraper', 'marquee', at(cx, fp.minZ + 1.15), { dress: 'shell', cast: true });
  if (
    b.put('skyscraper', 'crownGarden', at(fp.minX + 4, fp.maxZ - 3.4), {
      dress: 'shell',
      cast: true,
    })
  )
    b.lights.push({
      x: fp.minX + 4,
      y: ys + 2.2,
      z: fp.maxZ - 3.4,
      level: topLevel,
      kind: 'string',
    });
  for (const [x, z, yaw] of [
    [fp.minX + 1.3, fp.maxZ - 6.6, 20],
    [fp.minX + 7, fp.maxZ - 1.1, 140],
    [fp.maxX - 3.6, fp.minZ + 4.2, 260],
  ] as const)
    b.put('skyscraper', 'roofTree', at(x, z, yaw), { dress: 'shell', cast: true });
  b.put('skyscraper', 'antenna', at(fp.maxX - 2.2, fp.maxZ - 2.4), { dress: 'shell' });
  for (const v of voidsOf(b.input.blueprint, topLevel))
    b.put(
      'tower',
      'bulkhead',
      {
        level: topLevel,
        x: (v.minX + v.maxX) / 2,
        z: (v.minZ + v.maxZ) / 2,
        yaw: 0,
        y: levelY(topLevel),
      },
      { dress: 'shell', cast: true },
    );
}

// Every attachment of a house, from its wall modules.
export function buildAttachments(input: AttachInput): Attachments {
  const b = new Builder(input);
  windowDressing(b);
  plinths(b);
  pendants(b);
  lampPools(b);
  switch (b.style) {
    case 'cottage':
      cottage(b);
      break;
    case 'house':
      house(b);
      break;
    case 'villa':
      villa(b);
      if (b.input.blueprint.tier === 'estate') estate(b);
      break;
    case 'tower':
      tower(b);
      break;
    case 'skyscraper':
      skyscraper(b);
      break;
    case 'castle':
      castle(b);
      break;
  }
  void TERRAIN_Y;
  return { modules: b.out, lights: b.lights, porch: b.porch, hip: b.style === 'house' };
}
