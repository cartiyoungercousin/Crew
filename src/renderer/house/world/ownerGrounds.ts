// The user's grounds for a built house

import type { Blueprint } from '@shared/home/blueprint';
import { itemFootprint, type CatalogLookup } from '@shared/home/layout';
import { HOOP_COURT, hoopCourt } from '@shared/home/yard';
import { lotToWorld, type Lot } from '@shared/house/neighborhood';
import { ITEM_ROOM, groundsPlan, type GroundsPlan } from './grounds';
import type { HousePlan } from './plan';
import type { StreetPlan } from './streetPlan';

export function ownerGrounds(input: {
  blueprint: Blueprint;
  plan: HousePlan;
  lot: Lot;
  catalog: CatalogLookup;
  street: StreetPlan | null;
}): GroundsPlan {
  const { blueprint, plan, lot, catalog, street } = input;
  const avoid: { x: number; z: number; r: number; id?: string }[] = [];
  for (const it of street?.items ?? [])
    if (it.cat.category === 'plant')
      avoid.push({ x: it.x, z: it.z, r: /^tree/i.test(it.cat.id) ? 1.6 : 0.9 });
  for (const it of plan.items) {
    if (it.level !== 0 || !['yard', 'pool', 'garden'].includes(it.roomKind)) continue;
    const r = itemFootprint(it.item, it.cat);
    const fp = it.cat.footprint ?? { w: 1, d: 1 };
    const w = lotToWorld(
      lot,
      r ? { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 } : { x: it.x, z: it.z },
    );
    avoid.push({ x: w.x, z: w.z, r: Math.max(fp.w, fp.d) / 2 + ITEM_ROOM, id: it.cat.id });
    // the lawn before the hoop's board stays open
    if (it.cat.id === 'basketballHoop') {
      const c = hoopCourt(it.item);
      const deep = c.maxX - c.minX > c.maxZ - c.minZ;
      for (const t of [0.2, 0.5, 0.8]) {
        const p = lotToWorld(lot, {
          x: deep ? c.minX + (c.maxX - c.minX) * t : (c.minX + c.maxX) / 2,
          z: deep ? (c.minZ + c.maxZ) / 2 : c.minZ + (c.maxZ - c.minZ) * t,
        });
        avoid.push({ x: p.x, z: p.z, r: HOOP_COURT.w / 2 + 0.8, id: 'hoopCourt' });
      }
    }
  }
  return groundsPlan({
    blueprint,
    lot,
    catalog,
    footprint: plan.indoor.get(0) ?? [],
    porch: plan.porch,
    pool: plan.pool?.room ?? null,
    sidewalk: street?.ownerSidewalk ?? [],
    trees: street?.ownerTrees ?? [],
    avoid,
  });
}
