import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { LOT, TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import type { Rect } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { generateCulDeSac, lotToWorld, worldToLot, type Lot } from '@shared/house/neighborhood';
import { groundsPlan, type GroundsPlan } from './grounds';
import { MAX_TUFTS, houseDistance } from './lifePlan';
import { buildPlan, type HousePlan } from './plan';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const n = generateCulDeSac('crew-house-v1');
const lot = n.lots.find((l) => l.occupant.kind === 'owner') as Lot;

function layoutOf(bp: Blueprint): HomeLayout {
  const placed: PlacedItem[] = bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));
  return {
    schema: 2,
    tier: bp.tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

const tiers = TIER_IDS.filter((t) => bps[t]) as TierId[];
function groundsFor(tier: TierId): { g: GroundsPlan; plan: HousePlan; bp: Blueprint } {
  const bp = bps[tier] as Blueprint;
  const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
  const avoid = plan.items
    .filter((i) => i.level === 0 && ['yard', 'pool', 'garden'].includes(i.roomKind))
    .map((i) => {
      const w = lotToWorld(lot, { x: i.x, z: i.z });
      const fp = i.cat.footprint ?? { w: 1, d: 1 };
      return { x: w.x, z: w.z, r: Math.max(fp.w, fp.d) / 2 + 0.4 };
    });
  const g = groundsPlan({
    blueprint: bp,
    lot,
    catalog: lookup,
    footprint: plan.indoor.get(0) ?? [],
    porch: plan.porch,
    pool: plan.pool?.room ?? null,
    avoid,
  });
  return { g, plan, bp };
}
const all = new Map(tiers.map((t) => [t, groundsFor(t)]));

const inRect = (x: number, z: number, r: Rect, pad = 0): boolean =>
  x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad;

describe("the owner's lot, lived in", () => {
  for (const tier of tiers)
    it(`${tier}: tufts, flowers and props on the lawn, never in the house, on a path or in the pool`, () => {
      const { g, plan } = all.get(tier)!;
      const life = g.life;
      const house = plan.indoor.get(0) ?? [];
      expect(life.tufts.length).toBeGreaterThan(200);
      expect(life.tufts.length).toBeLessThanOrEqual(MAX_TUFTS);
      const pool = plan.pool?.room ?? null;
      for (const s of [...life.tufts, ...life.flowers]) {
        const q = worldToLot(lot, s);
        expect(q.x > 0 && q.x < LOT.w && q.z > 0 && q.z < LOT.d, 'on the lot').toBe(true);
        expect(houseDistance(q.x, q.z, house)).toBeGreaterThan(0.05);
        if (pool) expect(inRect(q.x, q.z, pool)).toBe(false);
        for (const p of g.path) expect(inRect(s.x, s.z, p), `${tier} sprig on the path`).toBe(false);
      }
      for (const p of life.props) {
        const q = worldToLot(lot, p);
        expect(q.x > 0 && q.x < LOT.w && q.z > 0 && q.z < LOT.d, `${p.kind} on the lot`).toBe(true);
        if (p.kind !== 'basket') expect(houseDistance(q.x, q.z, house), p.kind).toBeGreaterThan(1);
        for (const r of g.path) expect(inRect(p.x, p.z, r, 0.4), `${p.kind} on the path`).toBe(false);
      }
    });

  for (const tier of tiers)
    it(`${tier}: the solid pieces leave a passage beside the house and have collision boxes`, () => {
      const { g, plan } = all.get(tier)!;
      const house = plan.indoor.get(0) ?? [];
      for (const p of g.life.props) {
        if (p.kind !== 'bins' && p.kind !== 'bike' && p.kind !== 'barrow' && p.kind !== 'washing')
          continue;
        // a collision record within a metre of the piece (the posts of a washing line at its two
        // ends)
        const reach = p.kind === 'washing' ? p.len / 2 + 0.1 : 0.3;
        expect(
          g.solids.some((s) => Math.hypot(s.x - p.x, s.z - p.z) <= reach + 1e-3),
          `${tier} ${p.kind} has a collision box`,
        ).toBe(true);
        if (p.kind === 'bins' || p.kind === 'bike') {
          const q = worldToLot(lot, p);
          // the strip between the fence-side piece and the house is wide enough to walk
          expect(houseDistance(q.x, q.z, house)).toBeGreaterThanOrEqual(2);
        }
      }
    });

  it('dresses each tier its own way: laundry and porch baskets where it suits, the same every time', () => {
    const kinds = (t: TierId): string[] => all.get(t)!.g.life.props.map((p) => p.kind);
    if (all.has('cottage')) expect(kinds('cottage')).toContain('washing');
    if (all.has('house')) expect(kinds('house')).toContain('basket');
    for (const t of ['villa', 'tower', 'skyscraper'] as TierId[])
      if (all.has(t)) expect(kinds(t)).not.toContain('washing');
    const again = groundsFor('cottage').g.life;
    expect(again).toEqual(all.get('cottage')!.g.life);
  });
});
