// Parking spots (parking.ts)

import { describe, expect, it } from 'vitest';
import shipped from '../../../assets/catalog/catalog.json';
import { TIER_IDS, type Blueprint } from './blueprint';
import { loadBlueprints } from './blueprints';
import { seatsOf, type CatalogItem } from './catalog';
import { checkPlacement, type PlacedItem } from './layout';
import { placementContextFor } from './migrate';
import { isCar, parkingSpotOf, parkingSpotsOf } from './parking';
import { findPlacement } from './placement';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const cars = items.filter((i) => isCar(i));
const at = (itemId: string, p: Partial<PlacedItem>): PlacedItem => ({
  uid: `t-${itemId}`,
  itemId,
  roomId: 'yard',
  x: 5,
  z: 30,
  rot: 0,
  variant: null,
  ...p,
});

describe('parking', () => {
  for (const tier of TIER_IDS) {
    const bp = bps[tier] as Blueprint;
    const ctx = placementContextFor(bp, [], lookup);
    const spots = parkingSpotsOf(bp).filter((s) => s.size === 'car');
    const own: PlacedItem[] = bp.starter
      .filter((s) => lookup(s.itemId)?.placeOn === 'floor')
      .map((s) => ({
        uid: s.key,
        itemId: s.itemId,
        roomId: s.roomId,
        x: s.x,
        z: s.z,
        rot: s.rot,
        variant: null,
      }));
    it(`${tier}: every car fits every spot of the furnished house`, () => {
      const bad: string[] = [];
      for (const s of spots)
        for (const c of cars) {
          const it = at(c.id, {
            roomId: s.roomId,
            x: Math.round(s.x * 4) / 4,
            z: Math.round(s.z * 4) / 4,
            rot: s.rot,
          });
          const res = checkPlacement(it, own, ctx);
          if (!res.ok || !parkingSpotOf(it, c, spots))
            bad.push(`${c.id} in ${s.id}: ${JSON.stringify(res)}`);
        }
      expect(bad, bad.join('\n')).toEqual([]);
    });
    it(`${tier}: a car off its spot is refused, and the search only offers spots`, () => {
      const yard = bp.floors.flatMap((f) => f.rooms).find((r) => r.kind === 'yard');
      if (!yard) return;
      const lawn = at('carCompact', {
        roomId: yard.id,
        x: yard.rect.minX + 4,
        z: yard.rect.maxZ - 5,
      });
      const res = checkPlacement(lawn, own, ctx);
      expect(res.ok).toBe(false);
      const placed: PlacedItem[] = [];
      for (let i = 0; i < spots.length + 2; i++) {
        const p = findPlacement({ ...lawn, uid: `c${i}` }, [...own, ...placed], ctx);
        if (p) placed.push(p);
      }
      expect(placed).toHaveLength(spots.length);
      expect(new Set(placed.map((p) => `${p.x},${p.z}`)).size).toBe(spots.length);
    });
  }
});
