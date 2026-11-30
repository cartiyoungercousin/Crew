import type { Blueprint } from '@shared/home/blueprint';
import type { CatalogLookup } from '@shared/home/layout';
import { LOT } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { degToYaw } from '@shared/home/geometry';
import { lotToWorld, worldToLot, type Lot } from '@shared/house/neighborhood';
import { TERRAIN_Y, firstExisting, moduleInfo, moduleKey } from './moduleIndex';
import type { PlacedModule, PlanItem, PorchPlan } from './plan';
import { garden, type GardenKind, type GardenPiece } from './garden';
import { corridorRect, cutDriveways, driveCorridors, placeSidewalk } from './driveways';
import type { SidewalkPiece } from './streetPlan';
import { castlePlan } from './castle/castlePlan';
import { lotLife, type LifePlan } from './lifePlan';

export const GROUNDS_LEVEL = 101;
export const FRONT_Z = 0.2;
export const ITEM_ROOM = 0.4;

/** A procedural piece the kit has no module for (GroundsKit.ts draws them) */
export type KitPiece =
  | { kind: 'bollard'; x: number; z: number; modern: boolean }
  | { kind: 'railing'; x0: number; z0: number; x1: number; z1: number }
  | { kind: 'pier'; x: number; z: number; lamp: boolean }
  | { kind: 'portico'; x: number; z: number; w: number; d: number; yaw: number }
  | { kind: 'arbor'; x: number; z: number; yaw: number };

export interface GatePlan {
  kind: 'picket' | 'iron';
  x: number;
  z: number;
  // The leaf's length along its closed direction (m).
  width: number;
  yaw: number;
  inX: number;
  inZ: number;
}

export interface GroundsPlan {
  modules: PlacedModule[];
  /** Catalog items (trees, bushes, the fire pit) */
  items: PlanItem[];
  kit: KitPiece[];
  gates: GatePlan[];
  // What the player bumps into that is not drawn as a module (railings, piers)
  solids: PlacedModule[];
  path: Rect[];
  /** The garden's set pieces (world metres) */
  garden: GardenPiece[];
  anchors: OutdoorAnchor[];
  streetLamps: { x: number; z: number }[];
  life: LifePlan;
}

export interface OutdoorAnchor {
  kind: 'patio' | 'lawn' | 'driveway';
  x: number;
  z: number;
  r: number;
}

export interface GroundsInput {
  blueprint: Blueprint;
  lot: Lot;
  catalog: CatalogLookup;
  footprint: readonly Rect[];
  porch: PorchPlan | null;
  pool?: Rect | null;
  // The street furniture of the user's sidewalk (world metres)
  sidewalk?: readonly SidewalkPiece[];
  /** The street's trees on the user's lot (world metres) */
  trees?: readonly PlanItem[];
  avoid: readonly { x: number; z: number; r: number; id?: string }[];
}

/** Where a portico's columns stand along the facade, from its middle (m) */
export const porticoColumns = (w: number): number[] => [
  -w / 2 + 0.4,
  -w / 2 + 1.45,
  w / 2 - 1.45,
  w / 2 - 0.4,
];

export type Style = 'cottage' | 'house' | 'villa' | 'tower' | 'skyscraper' | 'castle';

const r2 = (v: number): number => Math.round(v * 1000) / 1000;

export class Grounds {
  // The garden's set pieces (garden.ts plans them, GardenKit.ts draws them), world metres.
  readonly garden: GardenPiece[] = [];
  readonly anchors: OutdoorAnchor[] = [];
  streetLamps: { x: number; z: number }[] = [];
  readonly modules: PlacedModule[] = [];
  readonly items: PlanItem[] = [];
  readonly kit: KitPiece[] = [];
  readonly gates: GatePlan[] = [];
  readonly solids: PlacedModule[] = [];
  readonly path: Rect[] = [];
  private readonly taken: { x: number; z: number; r: number }[] = [];
  /** What stood on the lot before the grounds (the user's own things, the street's trees) */
  private readonly standing: { x: number; z: number; r: number; id?: string }[] = [];
  private readonly pieces: { x: number; z: number; r: number }[] = [];
  /** Paved ground (lot metres): nothing grows on it */
  private readonly paved: Rect[] = [];

  constructor(
    readonly lot: Lot,
    private readonly catalog: CatalogLookup,
    avoidWorld: GroundsInput['avoid'],
  ) {
    const back = (p: { x: number; z: number }): { x: number; z: number } => {
      // world -> lot for a lot of yaw 0 or 180 (the neighbourhood's two sides)
      const rad = (-lot.yaw * Math.PI) / 180;
      const dx = p.x - lot.origin.x;
      const dz = p.z - lot.origin.z;
      return {
        x: dx * Math.cos(rad) + dz * Math.sin(rad),
        z: -dx * Math.sin(rad) + dz * Math.cos(rad),
      };
    };
    for (const a of avoidWorld) {
      this.taken.push({ ...back(a), r: a.r });
      this.standing.push({ ...back(a), r: a.r, id: a.id });
    }
  }

  owns(itemId: string): boolean {
    return this.standing.some((t) => t.id === itemId);
  }

  freeRect(b: Rect): boolean {
    return this.standing.every(
      (t) =>
        t.id === undefined ||
        t.x < b.minX - t.r + ITEM_ROOM ||
        t.x > b.maxX + t.r - ITEM_ROOM ||
        t.z < b.minZ - t.r + ITEM_ROOM ||
        t.z > b.maxZ + t.r - ITEM_ROOM,
    );
  }

  // Is a spot free of the user's own things (r metres round it)?
  free(x: number, z: number, r: number): boolean {
    return this.standing.every((t) => Math.hypot(t.x - x, t.z - z) >= t.r + r);
  }

  private spotFor(x: number, z: number, r: number): { x: number; z: number } | null {
    if (r === 0 || this.free(x, z, r)) return { x, z };
    const ok = (px: number, pz: number): boolean =>
      px > r + 0.4 &&
      px < LOT.w - r - 0.4 &&
      pz > r + 0.6 &&
      pz < LOT.d - r - 0.4 &&
      this.free(px, pz, r) &&
      [...this.blocked, ...this.paved].every(
        (b) => px < b.minX - r || px > b.maxX + r || pz < b.minZ - r || pz > b.maxZ + r,
      ) &&
      this.pieces.every((t) => Math.hypot(t.x - px, t.z - pz) >= t.r + r);
    for (let d = 0.5; d <= 4; d += 0.5)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * d;
        const pz = z + Math.sin(a) * d;
        if (ok(px, pz)) return { x: px, z: pz };
      }
    return null;
  }

  private world(x: number, z: number): { x: number; z: number } {
    const w = lotToWorld(this.lot, { x, z });
    return { x: r2(w.x), z: r2(w.z) };
  }

  toWorldPoint(x: number, z: number): { x: number; z: number } {
    return this.world(x, z);
  }

  /** A world point in lot metres */
  toLot(x: number, z: number): { x: number; z: number } {
    const p = worldToLot(this.lot, { x, z });
    return { x: r2(p.x), z: r2(p.z) };
  }

  filterModules(keep: (m: PlacedModule) => boolean): void {
    const kept = this.modules.filter(keep);
    this.modules.length = 0;
    this.modules.push(...kept);
  }

  filterSolids(keep: (m: PlacedModule) => boolean): void {
    const kept = this.solids.filter(keep);
    this.solids.length = 0;
    this.solids.push(...kept);
  }

  splitRailings(a: number, b: number): void {
    const next: KitPiece[] = [];
    for (const k of this.kit) {
      if (k.kind !== 'railing') {
        next.push(k);
        continue;
      }
      const p0 = this.toLot(k.x0, k.z0);
      const p1 = this.toLot(k.x1, k.z1);
      const lo = Math.min(p0.x, p1.x);
      const hi = Math.max(p0.x, p1.x);
      if (hi <= a || lo >= b) {
        next.push(k);
        continue;
      }
      for (const [s, e] of [
        [lo, Math.min(hi, a)],
        [Math.max(lo, b), hi],
      ] as const) {
        if (e - s < 0.4) continue;
        const w0 = this.world(s, p0.z);
        const w1 = this.world(e, p0.z);
        next.push({ kind: 'railing', x0: w0.x, z0: w0.z, x1: w1.x, z1: w1.z });
      }
    }
    this.kit.length = 0;
    this.kit.push(...next);
    // (the collision boxes of the cut stretch: fence-shaped records along the line)
    this.filterSolids((m) => {
      if (m.id !== 'fence200' && m.id !== 'fence100') return true;
      const q = this.toLot(m.x, m.z);
      const h = m.id === 'fence200' ? 1 : 0.5;
      return q.z > 1 || q.x + h <= a || q.x - h >= b;
    });
  }

  // Drop the lamps (bollards, piers) and their light pools a test says are in the way (world
  // metres)
  dropKit(inWay: (x: number, z: number) => boolean): void {
    const next = this.kit.filter(
      (k) => k.kind === 'railing' || k.kind === 'portico' || k.kind === 'arbor' || !inWay(k.x, k.z),
    );
    this.kit.length = 0;
    this.kit.push(...next);
    this.filterModules((m) => m.id !== 'lightPool' || !inWay(m.x, m.z));
  }

  mod(
    set: string,
    id: string,
    x: number,
    z: number,
    yaw = 0,
    opts: { scale?: PlacedModule['scale']; y?: number } = {},
  ): boolean {
    const key = firstExisting([moduleKey(set, id)]);
    if (!key) return false;
    const w = this.world(x, z);
    this.modules.push({
      key,
      id,
      cls: 'attach',
      level: GROUNDS_LEVEL,
      roof: false,
      x: w.x,
      // (the Villa's facade set is modelled from the house's floor, the lawn 0.3 m under it
      y: (set === 'villa' ? 0 : TERRAIN_Y) + (opts.y ?? 0),
      z: w.z,
      yaw: (((this.lot.yaw + yaw) % 360) + 360) % 360,
      size: { w: 1, h: 1, d: 1 },
      dress: 'ground',
      ...(opts.scale ? { scale: opts.scale } : {}),
    });
    return true;
  }

  // A collision box shaped like a fence piece (not drawn).
  solid(
    id: 'fence200' | 'fence100' | 'fencePost' | 'hedge200' | 'hedge100' | 'lampPost',
    x: number,
    z: number,
    yaw = 0,
  ): void {
    const w = this.world(x, z);
    this.solids.push({
      key: null,
      id,
      cls: 'attach',
      level: GROUNDS_LEVEL,
      roof: false,
      x: w.x,
      y: TERRAIN_Y,
      z: w.z,
      yaw: (((this.lot.yaw + yaw) % 360) + 360) % 360,
      size: { w: 1, h: 1, d: 1 },
    });
  }

  take(x: number, z: number, r: number): void {
    this.taken.push({ x, z, r });
  }

  piece(
    kind: GardenKind,
    atX: number,
    atZ: number,
    yawDeg: number,
    r: number,
    id: string = kind,
    size?: { w: number; d: number },
  ): void {
    const spot = this.spotFor(atX, atZ, r);
    if (!spot) return;
    const { x, z } = spot;
    this.pieces.push({ x, z, r });
    const w = this.world(x, z);
    this.garden.push({
      kind,
      id,
      x: w.x,
      z: w.z,
      yaw: degToYaw(this.lot.yaw + yawDeg),
      ...(size ?? {}),
    });
    this.take(x, z, r);
    // what the user bumps into (posts, the pond's rim, the dog house): fence-shaped boxes in the
    // piece's own frame
    const rad = degToYaw(yawDeg);
    const at = (u: number, v: number): [number, number] => [
      x + Math.cos(rad) * u + Math.sin(rad) * v,
      z - Math.sin(rad) * u + Math.cos(rad) * v,
    ];
    for (const [sid, u, v, turn] of PIECE_SOLIDS[kind] ?? []) {
      const [sx, sz] = at(u, v);
      this.solid(sid, sx, sz, yawDeg + turn);
    }
  }

  /** An open spot kept for the user's own outdoor things */
  anchor(kind: OutdoorAnchor['kind'], x: number, z: number, r: number): void {
    const w = this.world(x, z);
    this.anchors.push({ kind, x: w.x, z: w.z, r });
    this.take(x, z, r);
  }

  /** Is there paving within r of a lot point? */
  isPaved(x: number, z: number, r: number): boolean {
    return this.paved.some(
      (b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r,
    );
  }

  clear(x: number, z: number, r: number): boolean {
    if (
      this.blocked.some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r)
    )
      return false;
    if (this.isPaved(x, z, r)) return false;
    return this.taken.every((t) => Math.hypot(t.x - x, t.z - z) >= t.r + r);
  }

  readonly blocked: Rect[] = [];

  // A catalog item at a lot point, when the catalog has it (and, for `plant`, when the spot is
  // clear).
  item(
    id: string,
    x: number,
    z: number,
    yawDeg = 0,
    opts: { plant?: number; variant?: string | null } = {},
  ): boolean {
    const cat = this.catalog(id);
    if (!cat || !cat.def) return false;
    if (opts.plant !== undefined) {
      if (!this.clear(x, z, opts.plant)) return false;
      this.taken.push({ x, z, r: opts.plant });
    }
    const w = this.world(x, z);
    const rot = (((this.lot.yaw + yawDeg) % 360) + 360) % 360;
    this.items.push({
      item: {
        uid: `grounds:${id}:${Math.round(w.x * 10)}:${Math.round(w.z * 10)}`,
        itemId: id,
        roomId: 'grounds',
        x: w.x,
        z: w.z,
        rot,
        variant: opts.variant ?? null,
      },
      cat,
      level: GROUNDS_LEVEL,
      x: w.x,
      y: TERRAIN_Y,
      z: w.z,
      yaw: degToYaw(rot),
      roomKind: 'yard',
    });
    return true;
  }

  keepTree(t: PlanItem): void {
    const p = worldToLot(this.lot, { x: t.x, z: t.z });
    if (!this.clear(p.x, p.z, 1.2)) return;
    this.taken.push({ x: p.x, z: p.z, r: 1.6 });
    // (paths and garden pieces go round it)
    this.standing.push({ x: p.x, z: p.z, r: 1.6 });
    this.items.push(t);
  }

  bollard(x: number, z: number, modern: boolean): void {
    const w = this.world(x, z);
    this.kit.push({ kind: 'bollard', x: w.x, z: w.z, modern });
    // the warm pool it throws on the ground after dark (a night-only decal, 2 m across)
    this.mod('street', 'lightPool', x, z, 0, { scale: { x: 0.38, y: 1, z: 0.38 }, y: 0.004 });
    this.taken.push({ x, z, r: 0.3 });
  }

  pier(x: number, z: number, lamp: boolean): void {
    const w = this.world(x, z);
    this.kit.push({ kind: 'pier', x: w.x, z: w.z, lamp });
    this.solid('fencePost', x, z);
  }

  portico(x: number, wallZ: number, w: number, d: number): void {
    const p = this.world(x, wallZ);
    this.kit.push({ kind: 'portico', x: p.x, z: p.z, w, d, yaw: degToYaw(this.lot.yaw) });
    for (const u of porticoColumns(w)) this.solid('fencePost', x + u, wallZ - d + 0.3);
    this.take(x, wallZ - d / 2, d / 2 + 0.5);
  }

  arbor(x: number, z: number): void {
    const w = this.world(x, z);
    this.kit.push({ kind: 'arbor', x: w.x, z: w.z, yaw: degToYaw(this.lot.yaw) });
    for (const dx of [-0.78, 0.78]) this.solid('fencePost', x + dx, z + 0.12);
  }

  railing(x0: number, x1: number, z: number): void {
    const a = this.world(x0, z);
    const b = this.world(x1, z);
    this.kit.push({ kind: 'railing', x0: a.x, z0: a.z, x1: b.x, z1: b.z });
    for (const p of fenceRun(x0, x1)) this.solid(p.id, p.at, z);
  }

  gate(kind: GatePlan['kind'], hingeX: number, width: number, dir: 1 | -1): void {
    const w = this.world(hingeX, FRONT_Z);
    // the closed leaf runs from the hinge toward +x (dir 1) or -x (dir -1) along the fence line, in
    // lot terms
    const yaw = degToYaw(this.lot.yaw) + (dir === 1 ? 0 : Math.PI);
    const lotYaw = degToYaw(this.lot.yaw);
    // lot +z (into the lot) in world terms: rotate (0, 0, 1) by the lot's yaw
    this.gates.push({
      kind,
      x: w.x,
      z: w.z,
      width,
      yaw,
      inX: r2(Math.sin(lotYaw)),
      inZ: r2(Math.cos(lotYaw)),
    });
  }

  pathRect(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const a = this.world(minX, minZ);
    const b = this.world(maxX, maxZ);
    this.path.push({
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z),
      maxZ: Math.max(a.z, b.z),
    });
    // nothing is planted on the path
    this.paved.push({ minX, maxX, minZ, maxZ });
  }
}

type SolidId = 'fence200' | 'fence100' | 'fencePost' | 'hedge200' | 'hedge100' | 'lampPost';
const PIECE_SOLIDS: Partial<
  Record<GardenKind, readonly (readonly [SolidId, number, number, number])[]>
> = {
  pond: [
    ['hedge200', -0.9, -1.35, 0],
    ['hedge200', 0.9, -1.35, 0],
    ['hedge200', -0.9, 1.35, 0],
    ['hedge200', 0.9, 1.35, 0],
    ['hedge200', -1.95, 0, 90],
    ['hedge200', 1.95, 0, 90],
  ],
  birdbath: [['fencePost', 0, 0, 0]],
  swing: [
    ['fencePost', -1.6, -0.75, 0],
    ['fencePost', -1.6, 0.75, 0],
    ['fencePost', 1.6, -0.75, 0],
    ['fencePost', 1.6, 0.75, 0],
  ],
  doghouse: [['hedge100', 0, 0, 90]],
  treehouse: [
    ['lampPost', 0, 0, 0],
    ['fencePost', -1.15, -0.95, 0],
    ['fencePost', 1.15, -0.95, 0],
    ['fencePost', -1.15, 1.35, 0],
    ['fencePost', 1.15, 1.35, 0],
  ],
  gazebo: [0, 1, 2, 3, 4, 5].map(
    (i) =>
      [
        'fencePost',
        Math.cos((i / 6) * Math.PI * 2) * 1.8,
        Math.sin((i / 6) * Math.PI * 2) * 1.8,
        0,
      ] as const,
  ),
  fountain: [['lampPost', 0, 0, 0]],
};

// A straight run of fence cut into 2 / 1 / 0.5 m pieces (centres along x): the streetscape's own
// rule.
export function fenceRun(a: number, b: number): { id: 'fence200' | 'fence100'; at: number }[] {
  const out: { id: 'fence200' | 'fence100'; at: number }[] = [];
  let x = a;
  while (b - x >= 2 - 1e-6) {
    out.push({ id: 'fence200', at: x + 1 });
    x += 2;
  }
  while (b - x >= 0.75) {
    out.push({ id: 'fence100', at: x + 0.5 });
    x += 1;
  }
  return out;
}

/** The bounding box of rectangles */
function bounds(rects: readonly Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}

// The picket frontage (cottage and house)
function pickets(g: Grounds, gx: number, gap: [number, number][]): void {
  const runs: [number, number][] = [];
  let x = 0;
  for (const [a, b] of [...gap, [LOT.w, LOT.w] as [number, number]].sort((p, q) => p[0] - q[0])) {
    if (a > x) runs.push([x, a]);
    x = Math.max(x, b);
  }
  // panels about 2 m long, a whole number to each run: no gap beside a post
  for (const [a, b] of runs) {
    const n = Math.max(1, Math.round((b - a) / 2));
    const len = (b - a) / n;
    for (let i = 0; i < n; i++)
      g.mod('street', 'fence200', a + len * (i + 0.5), FRONT_Z, 0, {
        scale: { x: len / 2, y: 1, z: 1 },
      });
  }
  const posts = new Set<number>([0.1, LOT.w - 0.1]);
  for (const [a, b] of gap) {
    posts.add(a);
    posts.add(b);
  }
  for (let p = 4; p < LOT.w; p += 4)
    if (!gap.some(([a, b]) => p > a - 0.6 && p < b + 0.6)) posts.add(p);
  for (const p of [...posts].sort((a, b) => a - b)) g.mod('street', 'fencePost', p, FRONT_Z);
  // the leaf hangs on the gate's low-x post and swings into the garden
  g.gate('picket', gx - 0.5 + 0.04, 0.92, 1);
}

function frontGaps(bp: Blueprint, gx: number): [number, number][] {
  return [
    [gx - 0.5, gx + 0.5],
    ...driveCorridors(bp).map((d): [number, number] => [d.oa - 0.25, d.ob + 0.25]),
  ];
}

// Pavers (2 m sidewalk tiles, stretched a little to fit) over a whole rectangle, flush with the
// lawn
function pave(g: Grounds, x0: number, x1: number, z0: number, z1: number): void {
  const nx = Math.max(1, Math.round((x1 - x0) / 2));
  const nz = Math.max(1, Math.round((z1 - z0) / 2));
  const w = (x1 - x0) / nx;
  const d = (z1 - z0) / nz;
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++)
      g.mod('street', 'sidewalk200', x0 + w * (i + 0.5), z0 + d * (k + 0.5), 0, {
        scale: { x: w / 2, y: 1, z: d / 2 },
      });
}

function frontHedge(g: Grounds, a: number, b: number): void {
  if (b - a < 0.5) return;
  const n = Math.max(1, Math.round((b - a) / 2));
  const len = (b - a) / n;
  for (let i = 0; i < n; i++)
    g.mod('street', 'hedge200', a + len * (i + 0.5), 0.7, 0, {
      scale: { x: len / 2, y: 0.72, z: 0.9 },
    });
}

// stone gate piers with lamps either side of the path and an iron double gate between them.
function doubleGate(g: Grounds, gx: number): void {
  for (const s of [-1, 1]) g.pier(gx + s * 1.25, FRONT_Z, true);
  g.gate('iron', gx - 1.03, 1.03, 1);
  g.gate('iron', gx + 1.03, 1.03, -1);
}

function bikePath(g: Grounds, bp: Blueprint, gx: number): void {
  for (const c of driveCorridors(bp)) {
    if (c.car) continue;
    const a = gx + 0.5;
    const n = Math.max(1, Math.round(c.a - a));
    const len = (c.a - a) / n;
    for (let k = 0; k < n; k++)
      g.mod('street', 'pathSlab100', a + len * (k + 0.5), 3, 90, {
        scale: { x: 0.8, y: 1, z: len },
      });
    g.pathRect(a, c.a, 2.6, 3.4);
  }
}

function frontPath(
  g: Grounds,
  gx: number,
  zEnd: number,
  width: number,
  set: 'slab' | 'paver',
): void {
  if (set === 'slab') {
    const cols = width >= 1.9 ? [-0.5, 0.5] : [0];
    const n = Math.max(1, Math.round(zEnd));
    const len = zEnd / n;
    for (let k = 0; k < n; k++)
      for (const c of cols)
        g.mod(
          'street',
          'pathSlab100',
          gx + c,
          len * (k + 0.5),
          (k + (c > 0 ? 1 : 0)) % 2 ? 180 : 0,
          { scale: { x: 1, y: 1, z: len } },
        );
  } else pave(g, gx - 1, gx + 1, 0, zEnd);
  g.pathRect(gx - width / 2, gx + width / 2, 0, zEnd);
}

function borders(
  g: Grounds,
  front: Rect,
  keep: readonly (readonly [number, number])[],
  z: number,
  plants: readonly string[],
): void {
  let i = 0;
  for (let x = front.minX + 0.8; x <= front.maxX - 0.8; x += 1.35) {
    if (keep.some(([a, b]) => x > a - 0.6 && x < b + 0.6)) continue;
    g.item(plants[i % plants.length] as string, x, z + (i % 2 ? 0.25 : 0), (i * 47) % 360, {
      plant: 0.45,
    });
    i++;
  }
}

function backBorder(g: Grounds, style: Style): void {
  const trees =
    style === 'villa' || style === 'skyscraper'
      ? ['treeCone', 'bushLarge', 'treeCone', 'bushFlowers']
      : ['treeOak', 'bushFlowers', 'treeDefault', 'bushLarge', 'treePine', 'bushFlowers'];
  let i = 0;
  for (let x = 4; x <= LOT.w - 4; x += 4.5) {
    const id = trees[i % trees.length] as string;
    const tree = id.startsWith('tree');
    g.item(id, x + (i % 2 ? 0.6 : -0.4), LOT.d - (tree ? 2.4 : 1.4), (i * 73) % 360, {
      plant: tree ? 2 : 1,
    });
    i++;
  }
  for (const x of [1.4, LOT.w - 1.4])
    for (let z = 12; z <= LOT.d - 8; z += 7.5) {
      g.item(i % 3 === 0 ? 'bushFlowers' : 'bushLarge', x, z + (i % 2) * 1.3, (i * 31) % 360, {
        plant: 1,
      });
      i++;
    }
  // a shade tree either side of the back lawn, and a kitchen garden in the far corner with stepping
  // stones to it
  g.item(style === 'villa' || style === 'skyscraper' ? 'treeCone' : 'treeOak', 5.5, 27, 30, {
    plant: 2,
  });
  g.item('treeDefault', LOT.w - 5.5, 31, 200, { plant: 2 });
  if (g.clear(7.2, 40, 3.6) && g.mod('street', 'gardenPlot', 7.2, 40, 90)) {
    g.pathRect(5.4, 9, 36.5, 43.5);
    for (let k = 0; k < 5; k++)
      g.mod('villa', 'stepPaver', 10.2 + k * 0.9, 38.6 - k * 1.05 + (k % 2) * 0.15, 30 + k * 7);
  }
}

// A flagstone patio behind the house, kept open for the user's own outdoor things (cottage and
// house).
function patio(g: Grounds, back: number, cx: number): void {
  const z0 = back + 0.15;
  // 2 m pavers, 3 x 2 (6 x 4 m)
  for (const dx of [-2, 0, 2])
    for (const dz of [1, 3]) g.mod('street', 'sidewalk200', cx + dx, z0 + dz);
  // (kept open: the user's own fire pit, chairs or hot tub go here)
  g.pathRect(cx - 3, cx + 3, z0, z0 + 4);
  g.anchor('patio', cx, z0 + 2, 2.2);
}

function estateFront(g: Grounds, bp: Blueprint, fp: Rect, gx: number): void {
  const bays = bp.garage?.bays ?? [];
  let drive: [number, number] | null = null;
  if (bays.length) {
    const x0 = Math.min(...bays.map((b) => b.minX)) - 0.25;
    const x1 = Math.max(...bays.map((b) => b.maxX)) + 0.25;
    const n = Math.max(1, Math.round((x1 - x0) / 3));
    const c = (x0 + x1) / 2;
    drive = [c - 1.5 * n, c + 1.5 * n];
    for (let i = 0; i < n; i++)
      for (let z = 1.5; z < fp.minZ; z += 3)
        g.mod('street', 'driveway3', drive[0] + 1.5 + 3 * i, z);
    g.pathRect(drive[0], drive[1], 0, fp.minZ);
    g.anchor('driveway', c, fp.minZ / 2, 1.5);
  }
  const ga = gx - 1.25;
  const gb = gx + 1.25;
  // (the railing runs on across the drive's width
  const stops: [number, number][] = [[ga - 0.25, gb + 0.25]];
  let x = 0.45;
  for (const [a, b] of stops.sort((p, q) => p[0] - q[0])) {
    if (a - x > 0.6) g.railing(x, a, FRONT_Z);
    x = b;
  }
  if (LOT.w - 0.45 - x > 0.6) g.railing(x, LOT.w - 0.45, FRONT_Z);
  const piers = new Set<number>([0.25, ga, gb, LOT.w - 0.25]);
  for (const p of piers) g.pier(p, FRONT_Z, p === ga || p === gb);
  for (let p = 6; p < ga - 1; p += 6) g.pier(p, FRONT_Z, false);
  for (let p = gb + 6; p < LOT.w - 2; p += 6) g.pier(p, FRONT_Z, false);
  g.gate('iron', ga + 0.22, 1.03, 1);
  g.gate('iron', gb - 0.22, 1.03, -1);
  // the forecourt before the portico (2 m pavers) and the path to it from the gate
  pave(g, gx - 5, gx + 5, 2.2, fp.minZ);
  g.pathRect(gx - 5, gx + 5, 2.2, fp.minZ);
  frontPath(g, gx, 2.2, 1.9, 'paver');
  g.portico(gx, fp.minZ, 6.2, 3.1);
  if (drive) g.bollard(drive[0] - 0.55, 1.6, true);
  borders(
    g,
    { ...fp, maxZ: fp.minZ + 0.01 },
    drive ? [[gx - 4.5, gx + 4.5], drive] : [[gx - 4.5, gx + 4.5]],
    fp.minZ - 0.8,
    ['bushLarge', 'fernBig', 'bushLarge', 'flowerPatch'],
  );
}

function castleFront(g: Grounds, bp: Blueprint, gx: number): void {
  const ga = gx - 1.25;
  const gb = gx + 1.25;
  g.railing(0.45, ga - 0.25, FRONT_Z);
  g.railing(gb + 0.25, LOT.w - 0.45, FRONT_Z);
  for (const x of [0.25, ga, gb, LOT.w - 0.25]) g.pier(x, FRONT_Z, x === ga || x === gb);
  for (let x = 6; x < LOT.w - 2; x += 6) if (x < ga - 1 || x > gb + 1) g.pier(x, FRONT_Z, false);
  g.gate('iron', ga + 0.22, 1.03, 1);
  g.gate('iron', gb - 0.22, 1.03, -1);
  // the approach: 2 m pavers to the bridge's foot (the moat's street bank), then the drawbridge to
  // the gate arch
  const bridge = roomsOfKind(bp, 'drawbridge');
  const bank = bridge?.minZ ?? 6;
  const arch = bridge?.maxZ ?? 9.5;
  pave(g, gx - 1, gx + 1, 0, bank);
  g.pathRect(gx - 1, gx + 1, 0, bank);
  // the court where the cars stand: one stretch of concrete from the railing to the far end of the
  // spots
  for (const c of driveCorridors(bp)) {
    const n = Math.max(1, Math.round((c.b - c.a) / 3));
    const w = (c.b - c.a) / n;
    for (let i = 0; i < n; i++)
      for (const z of [0.5 + (c.depth - 0.5) / 4, 0.5 + ((c.depth - 0.5) * 3) / 4])
        g.mod('street', 'driveway3', c.a + w * (i + 0.5), z, 0, {
          scale: { x: w / 3, y: 1, z: (c.depth - 0.5) / 6 },
        });
  }
  g.pathRect(gx - 1, gx + 1, bank, arch);
  for (const z of [1.8, 4.2]) for (const s of [-1, 1]) g.bollard(gx + s * 1.45, z, false);
}

function roomsOfKind(bp: Blueprint, id: string): Rect | null {
  for (const f of bp.floors) for (const r of f.rooms) if (r.id === id) return r.rect;
  return null;
}

export function groundsPlan(input: GroundsInput): GroundsPlan {
  const bp = input.blueprint;
  const style = bp.style as Style;
  const g = new Grounds(input.lot, input.catalog, input.avoid);
  g.blocked.push(...input.footprint, ...(input.pool ? [input.pool] : []));
  // nothing is planted on a drive, from the kerb to the end of its spot
  g.blocked.push(...driveCorridors(bp).map((c) => corridorRect(c, 0.3)));
  const gx = Math.round(bp.gate.at.x * 2) / 2;
  const fp = input.footprint.length
    ? bounds(input.footprint)
    : { minX: 15, maxX: 25, minZ: 6, maxZ: 18 };
  // the front rooms (those on the front wall line)
  const front: Rect = { ...fp, maxZ: fp.minZ + 0.01 };
  const porch = input.porch;
  // where the path stops: at the porch steps' foot, or at the front wall's stoop
  const steps = porch
    ? porch.zFront - (moduleInfo(moduleKey(style, 'porchSteps200'))?.d ?? 0.5) + 0.04
    : fp.minZ - (style === 'villa' ? 1.2 : 1.1);
  const keep: [number, number] = porch ? [porch.x0, porch.x1] : [gx - 1.6, gx + 1.6];

  // the castle's moat is water: nothing is planted in it
  if (style === 'castle') g.blocked.push(...(castlePlan(bp)?.moat.strips ?? []));
  for (const t of input.trees ?? []) g.keepTree(t);
  if (bp.tier === 'estate') estateFront(g, bp, fp, gx);
  else if (style === 'castle') castleFront(g, bp, gx);
  else
    switch (style) {
      case 'cottage': {
        pickets(g, gx, frontGaps(bp, gx));
        // a rose arch over the gate
        g.arbor(gx, FRONT_Z + 0.12);
        for (const s of [-1, 1])
          g.item('bushFlowers', gx + s * 1.75, 0.95, s > 0 ? 40 : 200, { plant: 0.5 });
        frontPath(g, gx, steps, 1, 'slab');
        bikePath(g, bp, gx);
        // one pair of lanterns half way up the path (it is three strides long)
        for (const s of [-1, 1]) g.bollard(gx + s * 0.95, 1.8, false);
        borders(g, front, [keep], fp.minZ - 0.75, [
          'flowerPatch',
          'bushLarge',
          'flowerRed',
          'flowerPatch',
        ]);
        for (let z = 1.2; z < steps - 0.4; z += 1.1)
          for (const s of [-1, 1])
            g.item('flowerRed', gx + s * 0.85, z + (s > 0 ? 0.4 : 0), 0, { plant: 0.15 });
        // (the Garden Cabin keeps its own campfire corner behind it: no patio)
        if (bp.tier !== 'cabin') patio(g, fp.maxZ, (fp.minX + fp.maxX) / 2 - 1);
        break;
      }
      case 'house': {
        pickets(g, gx, frontGaps(bp, gx));
        // a row of rounded bushes behind the pickets, either side of the gate alike: two green, one
        // in flower
        for (let k = 0; k < 6; k++)
          for (const s of [-1, 1])
            g.item(
              k % 3 === 1 ? 'bushFlowers' : 'bushLarge',
              gx + s * (2.2 + k * 1.5),
              1.15,
              (k * 67 + (s > 0 ? 30 : 0)) % 360,
              { plant: 0.6 },
            );
        frontPath(g, gx, steps, 1, 'slab');
        for (const s of [-1, 1]) g.bollard(gx + s * 0.95, 1.8, false);
        borders(g, front, [keep], fp.minZ - 0.8, [
          'bushFlowers',
          'bushLarge',
          'flowerPatch',
          'bushLarge',
        ]);
        patio(g, fp.maxZ, (fp.minX + fp.maxX) / 2);
        break;
      }
      case 'villa': {
        // the driveway: concrete panels from the sidewalk to the garage doors
        const garage = bp.garage?.bays ?? [];
        let drive: [number, number] | null = null;
        if (garage.length) {
          const x0 = Math.min(...garage.map((b) => b.minX)) - 0.25;
          const x1 = Math.max(...garage.map((b) => b.maxX)) + 0.25;
          const n = Math.max(1, Math.round((x1 - x0) / 3));
          const w = 3 * n;
          const c = (x0 + x1) / 2;
          drive = [c - w / 2, c + w / 2];
          for (let i = 0; i < n; i++)
            for (let z = 1.5; z < fp.minZ; z += 3)
              g.mod('street', 'driveway3', c - w / 2 + 1.5 + 3 * i, z);
          g.pathRect(drive[0], drive[1], 0, fp.minZ);
          g.anchor('driveway', c, fp.minZ / 2, 1.5);
        }
        // a low clipped hedge along the frontage, open at the path and the driveway
        const gaps: [number, number][] = [[gx - 1.55, gx + 1.55]];
        for (const d of driveCorridors(bp)) gaps.push([d.oa - 0.75, d.ob + 0.75]);
        let hx = 0.25;
        for (const [a, b] of gaps.sort((p, q) => p[0] - q[0])) {
          frontHedge(g, hx, a);
          hx = b;
        }
        frontHedge(g, hx, LOT.w - 0.25);
        doubleGate(g, gx);
        for (let z = fp.minZ + 1.5; z + 1.1 <= fp.maxZ; z += 3.4) {
          g.mod('villa', 'planterWall200', fp.minX - 0.45, z, 90);
          g.solid('fence200', fp.minX - 0.45, z, 90);
          if (z + 2.8 <= fp.maxZ)
            g.item('fernBig', fp.minX - 0.55, z + 1.7, (z * 40) % 360, { plant: 0.3 });
        }
        frontPath(g, gx, steps, 1.9, 'paver');
        for (const z of [1.4, 3.2]) for (const s of [-1, 1]) g.bollard(gx + s * 1.35, z, true);
        if (drive) for (const x of drive) g.bollard(x + (x === drive[0] ? -0.45 : 0.45), 0.9, true);
        // (the entrance's own planter walls stand 2.6 m to one side and 3.6 m to the other:
        // attach.ts)
        const entry: [number, number] = [gx - 1.8, gx + 3];
        borders(g, front, drive ? [entry, drive] : [entry], fp.minZ - 0.9, [
          'fernBig',
          'bushLarge',
          'fernBig',
          'planter',
        ]);
        break;
      }
      case 'tower': {
        // stone plinth wall with iron railings, piers at the ends and the gate, a double iron gate
        const ga = gx - 1.25;
        const gb = gx + 1.25;
        g.railing(0.45, ga - 0.25, FRONT_Z);
        g.railing(gb + 0.25, LOT.w - 0.45, FRONT_Z);
        for (const x of [0.25, ga, gb, LOT.w - 0.25]) g.pier(x, FRONT_Z, x === ga || x === gb);
        for (let x = 8; x < LOT.w - 4; x += 8)
          if (x < ga - 1 || x > gb + 1) g.pier(x, FRONT_Z, false);
        g.gate('iron', ga + 0.22, 1.03, 1);
        g.gate('iron', gb - 0.22, 1.03, -1);
        // a paved forecourt across the building's front (2 m pavers), the path to the stoop through
        // it
        const x0 = Math.floor(fp.minX / 2) * 2 - 1;
        const x1 = Math.ceil(fp.maxX / 2) * 2 + 1;
        pave(g, x0, x1, 2.2, fp.minZ);
        g.pathRect(x0, x1, 2.2, fp.minZ);
        frontPath(g, gx, 2.2, 1.9, 'paver');
        for (const x of [x0 + 0.6, x1 - 0.6]) {
          // (beside the drive, never across it)
          const d = driveCorridors(bp).find((c) => x > c.a - 0.5 && x < c.b + 0.5);
          g.mod('tower', 'planter200', d ? d.a - 0.6 : x, 3.6, 90);
        }
        for (const s of [-1, 1]) g.item('treeCone', gx + s * 5.2, 3.0, 0, { plant: 0.8 });
        break;
      }
      case 'skyscraper': {
        // the plaza: pavers from the fence line to the lobby across the whole front, lit bollards
        // along the sidewalk
        const x0 = Math.floor(fp.minX / 2) * 2 - 4;
        const x1 = Math.ceil(fp.maxX / 2) * 2 + 4;
        pave(g, x0, x1, 0, fp.minZ);
        g.pathRect(x0, x1, 0, fp.minZ);
        for (let x = x0 + 1; x <= x1 - 1; x += 2) {
          if (Math.abs(x - gx) < 2.2) continue;
          g.bollard(x, 0.75, true);
        }
        for (const x of [x0 + 2.5, x1 - 2.5])
          // (not across a drive)
          if (!driveCorridors(bp).some((c) => x > c.a - 0.4 && x < c.b + 0.4))
            g.mod('skyscraper', 'planterBox100', x, 3.4, 90, { scale: { x: 2, y: 1, z: 1 } });
        for (const x of [x0 - 1.2, x1 + 1.2]) g.item('treeCone', x, 2.4, 0, { plant: 0.8 });
        // low hedges continue the line beyond the plaza
        for (let x = 1.2; x + 1 <= x0 - 2; x += 2)
          g.mod('street', 'hedge200', x, 0.7, 0, { scale: { x: 1, y: 0.72, z: 0.9 } });
        for (let x = x1 + 3; x + 1 <= LOT.w - 0.9; x += 2)
          g.mod('street', 'hedge200', x, 0.7, 0, { scale: { x: 1, y: 0.72, z: 0.9 } });
        break;
      }
    }
  // every parking spot reaches the street
  const drives = cutDriveways(g, bp);
  for (let x = 0.5; x < LOT.w; x += 1)
    if (!g.isPaved(x, 0.1, 0.45)) g.mod('street', 'edgeStrip100', x, 0, 0);
  g.streetLamps = placeSidewalk(g, input.sidewalk ?? [], drives, gx);
  // the two bushes at the front corners (the street plan leaves them out of the user's lot
  for (const [k, x] of [3.5, LOT.w - 9].entries())
    g.item(k % 2 ? 'bushFlowers' : 'bushLarge', x, 2.2, 0, { plant: 0.9 });
  // the back garden's set pieces first (they choose their spots), then the borders fill round them
  garden(g, style, fp, bp.tier);
  backBorder(g, style);
  // last, the lived-in layer fills what is still clear (its solid pieces join the collision boxes)
  const trees = [
    ...g.items.filter((i) => /^tree/i.test(i.cat.id)).map((i) => ({ x: i.x, z: i.z })),
    ...input.avoid.filter((a) => a.r >= 1.5),
  ];
  const life = lotLife(g, { blueprint: bp, footprint: input.footprint, porch, trees });
  return {
    life,
    garden: g.garden,
    anchors: g.anchors,
    streetLamps: g.streetLamps,
    modules: g.modules,
    items: g.items,
    kit: g.kit,
    gates: g.gates,
    solids: g.solids,
    path: g.path,
  };
}
