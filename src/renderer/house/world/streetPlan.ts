import { FRIENDS_ENABLED } from '@shared/features';
import { degToYaw } from '@shared/home/geometry';
import { LOT } from '@shared/home/blueprint';
import type { CatalogLookup } from '@shared/home/layout';
import { lotToWorld, worldToLot, type Lot, type Neighborhood } from '@shared/house/neighborhood';
import { ARC_GAP, streetPieces } from '@shared/house/streetscape';
import { TERRAIN_Y, moduleKey, firstExisting } from './moduleIndex';
import type { PlacedModule, PlanItem } from './plan';
import { runPieces } from './plan';

export interface StreetPlan {
  modules: PlacedModule[];
  items: PlanItem[];
  ownerSidewalk?: SidewalkPiece[];
  // The trees on the user's lot, world metres
  ownerTrees?: PlanItem[];
}

export interface SidewalkPiece {
  id: string;
  role: string;
  x: number;
  z: number;
  yaw: number;
}

export const OWNER_SIDEWALK: ReadonlySet<string> = new Set([
  'lamp',
  'light-pool',
  'tree-grate',
  'hydrant',
  'bike-rack',
  'post-box',
]);

/** The chunk of the user's lawn tiles (HouseWorld hides it while the pit over the basement is open) */
export const OWNER_GROUND_CHUNK = 'owner-ground';

export const OWNER_FRONTAGE: ReadonlySet<string> = new Set([
  'fence',
  'fence-post',
  'fence-tufts',
  'gate',
  'path',
  'hedge',
]);

// Is a kerb piece (world metres) on the user's frontage?
export function onOwnerKerb(owner: Lot, x: number, z: number): boolean {
  const a = lotToWorld(owner, { x: 0, z: 0 });
  const b = lotToWorld(owner, { x: LOT.w, z: 0 });
  const side = Math.sign(a.z) || 1;
  return Math.sign(z) === side && x > Math.min(a.x, b.x) && x < Math.max(a.x, b.x);
}

/** The level number the street's instance sets use (never a house level) */
export const STREET_LEVEL = 100;

function chunkOf(x: number, z: number): string {
  return `${Math.floor(x / 40)}:${z < 0 ? 'l' : 'r'}`;
}

function placeMod(
  id: string,
  x: number,
  z: number,
  yaw: number,
  cls: PlacedModule['cls'],
  size: PlacedModule['size'],
): PlacedModule {
  return {
    chunk: chunkOf(x, z),
    key: firstExisting([moduleKey('street', id)]),
    id,
    cls,
    level: STREET_LEVEL,
    roof: false,
    x,
    y: TERRAIN_Y,
    z,
    yaw: ((yaw % 360) + 360) % 360,
    size,
  };
}

// Picket fence along a lot's back and side edges and its front edge (with a gap at the gate).
function lotFence(lot: Lot, firstInRow: boolean): PlacedModule[] {
  const out: PlacedModule[] = [];
  const size = { w: 2, h: 1, d: 0.07 };
  const put = (lx: number, lz: number, localYaw: number): void => {
    const w = lotToWorld(lot, { x: lx, z: lz });
    out.push(placeMod('fence200', w.x, w.z, lot.yaw + localYaw, 'attach', size));
  };
  for (const piece of runPieces(LOT.w, [2])) put(piece.at, LOT.d, 0);
  // sides (x = 0 and x = width), running along z (each boundary between two lots is drawn once
  for (const piece of runPieces(LOT.d, [2])) {
    if (firstInRow) put(0, piece.at, 90);
    put(LOT.w, piece.at, 90);
  }
  return out;
}

export function buildStreetPlan(
  n: Neighborhood,
  catalog: CatalogLookup,
  gateOf: (lot: Lot) => number = () => LOT.w / 2,
): StreetPlan {
  const modules: PlacedModule[] = [];
  const items: PlanItem[] = [];
  const owner = n.lots.find((l) => l.occupant.kind === 'owner');
  const ownerSidewalk: SidewalkPiece[] = [];
  const ownerTrees: PlanItem[] = [];
  // (no "Invite a friend" sign while friends are not offered
  for (const p of streetPieces(n, owner ? gateOf(owner) : undefined, {
    inviteSign: FRIENDS_ENABLED,
  })) {
    if (owner && p.lot === owner.id && OWNER_FRONTAGE.has(p.role)) continue;
    // the front-corner bushes of the user's lot are the grounds' too (they keep off the driveways
    if (owner && p.lot === owner.id && p.role === 'bush') continue;
    // ...the edge strip along the sidewalk (it breaks where the house's paths and drives cross it)
    if (owner && p.lot === owner.id && p.role === 'edge' && worldToLot(owner, p).z < 0.5) continue;
    // ...and so is the user's stretch of kerb (the curb cuts follow the house's driveways:
    // world/driveways.ts)
    if (owner && p.role === 'curb' && onOwnerKerb(owner, p.x, p.z)) continue;
    if (
      owner &&
      p.kind === 'module' &&
      OWNER_SIDEWALK.has(p.role) &&
      onOwnerKerb(owner, p.x, p.z)
    ) {
      ownerSidewalk.push({ id: p.id, role: p.role, x: p.x, z: p.z, yaw: p.yaw });
      continue;
    }
    if (p.kind === 'module') {
      const m = placeMod(p.id, p.x, p.z, p.yaw, 'attach', { w: 2, h: 0.2, d: 2 });
      // the user's lawn tiles and tufts lie over the basement's pit: they go while the pit is open
      if (
        owner &&
        p.lot === owner.id &&
        (p.role === 'lawn' || p.role === 'clover' || p.role === 'wildflowers')
      )
        m.chunk = OWNER_GROUND_CHUNK;
      modules.push(m);
      continue;
    }
    const cat = catalog(p.id);
    if (!cat || !cat.def) continue;
    const into = owner && p.lot === owner.id && p.role === 'tree' ? ownerTrees : items;
    into.push({
      item: {
        uid: `street:${p.id}:${Math.round(p.x * 10)}:${Math.round(p.z * 10)}`,
        itemId: p.id,
        roomId: 'street',
        x: p.x,
        z: p.z,
        rot: p.yaw,
        variant: null,
      },
      cat,
      level: STREET_LEVEL,
      x: p.x,
      y: TERRAIN_Y,
      z: p.z,
      yaw: degToYaw(p.yaw),
      roomKind: 'yard',
    });
  }
  const mid = [...ARC_GAP].reduce((s, k) => s + k, 0) / ARC_GAP.size;
  for (const k of ARC_GAP) {
    if (k === mid) continue;
    const yaw = Math.round(-k * 15 * 100) / 100;
    modules.push(
      placeMod('roadArc15', n.turnaround.center.x, n.turnaround.center.z, yaw, 'attach', {
        w: 2,
        h: 0.2,
        d: 2,
      }),
    );
  }
  n.lots.forEach((lot, i) =>
    modules.push(
      ...lotFence(
        lot,
        // the street's far end line: slot 0 on the right, slot 2 on the left (local x runs the
        // other way there)
        lot.side === 'right' ? i % 3 === 0 : i % 3 === 2,
      ),
    ),
  );
  return { modules, items, ownerSidewalk, ownerTrees };
}
