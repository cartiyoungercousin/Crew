import { FRIENDS_ENABLED } from '@shared/features';
import { degToYaw } from '@shared/home/geometry';
import { LOT } from '@shared/home/blueprint';
import type { CatalogLookup } from '@shared/home/layout';
import { lotToWorld, type Lot, type Neighborhood } from '@shared/house/neighborhood';
import { ARC_GAP, streetPieces } from '@shared/house/streetscape';
import { TERRAIN_Y, moduleKey, firstExisting } from './moduleIndex';
import type { PlacedModule, PlanItem } from './plan';
import { runPieces } from './plan';

export interface StreetPlan {
  modules: PlacedModule[];
  items: PlanItem[];
}

export const OWNER_GROUND_CHUNK = 'owner-ground';

// The level number the street's instance sets use (never a house level).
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

// picket fence along a lot's back and side edges and its front edge (with a gap at the gate).
function lotFence(lot: Lot, gateX: number, owner: boolean, firstInRow: boolean): PlacedModule[] {
  const out: PlacedModule[] = [];
  const size = { w: 2, h: 1, d: 0.07 };
  const put = (lx: number, lz: number, localYaw: number): void => {
    const w = lotToWorld(lot, { x: lx, z: lz });
    out.push(placeMod('fence200', w.x, w.z, lot.yaw + localYaw, 'attach', size));
  };
  const gap = 2;
  // front (z = 0), leaving the gate open: only the user's lot is fenced toward the street
  if (owner)
    for (const part of [
      { from: 0, to: gateX - gap },
      { from: gateX + gap, to: LOT.w },
    ]) {
      for (const piece of runPieces(Math.max(0, part.to - part.from), [2]))
        put(part.from + piece.at, 0, 0);
    }
  // back (z = depth)
  for (const piece of runPieces(LOT.w, [2])) put(piece.at, LOT.d, 0);
  for (const piece of runPieces(LOT.d, [2])) {
    if (firstInRow) put(0, piece.at, 90);
    put(LOT.w, piece.at, 90);
  }
  // gate posts
  if (owner)
    for (const gx of [gateX - gap, gateX + gap]) {
      const w = lotToWorld(lot, { x: gx, z: 0 });
      out.push(placeMod('fencePost', w.x, w.z, 0, 'attach', { w: 0.14, h: 1.1, d: 0.14 }));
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
  // (no "Invite a friend" sign while friends are not offered
  for (const p of streetPieces(n, undefined, { inviteSign: FRIENDS_ENABLED })) {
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
    items.push({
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
        gateOf(lot),
        lot.occupant.kind === 'owner',
        // the street's far end line: slot 0 on the right, slot 2 on the left (local x runs the
        // other way there)
        lot.side === 'right' ? i % 3 === 0 : i % 3 === 2,
      ),
    ),
  );
  return { modules, items };
}
