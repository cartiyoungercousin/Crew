import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import {
  MAX_DRIVEWAYS,
  TIER_IDS,
  drivewaysOf,
  roomsOf,
  validateBlueprint,
  type Blueprint,
  type TierId,
} from '../blueprint';
import { seatsOf, type CatalogItem } from '../catalog';
import { rectContains } from '../geometry';
import { checkPlacement, itemFootprint, type PlacedItem } from '../layout';
import { placementContextFor } from '../migrate';
import { loadBlueprints } from './index';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const TIERS: readonly TierId[] = TIER_IDS;

const starter = (bp: Blueprint): PlacedItem[] =>
  bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));

describe('driveway spots', () => {
  it('every tier has one: a bike spot at the Cabin and the Cottage, car spots from the Family House up', () => {
    for (const t of TIERS) {
      const spots = drivewaysOf(bps[t]);
      expect(spots.length, t).toBeGreaterThanOrEqual(1);
      expect(spots.length, t).toBeLessThanOrEqual(MAX_DRIVEWAYS);
      expect(
        spots.every((s) => s.size === (t === 'cottage' || t === 'cabin' ? 'bike' : 'car')),
        t,
      ).toBe(true);
    }
  });

  it('lies in the front yard, clear of the gate path', () => {
    for (const t of TIERS) {
      const bp = bps[t];
      const yard = roomsOf(bp).find((r) => r.id === 'frontyard')!;
      for (const s of drivewaysOf(bp)) {
        expect(rectContains(yard.rect, s.rect), `${t} ${s.id}`).toBe(true);
        expect(
          s.rect.minX > bp.gate.at.x + 1 || s.rect.maxX < bp.gate.at.x - 1,
          `${t} ${s.id} gate`,
        ).toBe(true);
      }
    }
  });

  it('a vehicle parked on each spot is a legal placement next to the starter furnishing', () => {
    for (const t of TIERS) {
      const bp = bps[t];
      const ctx = placementContextFor(bp, [], lookup);
      const others = starter(bp);
      for (const s of drivewaysOf(bp)) {
        // every vehicle that is not longer than the pad (a spot in front of a garage door stops
        // short of its swing)
        const length = s.rect.maxZ - s.rect.minZ;
        const vehicles = items.filter(
          (i) =>
            i.category === 'car' &&
            (s.size === 'car' ? !i.tags.includes('bike') : i.tags.includes('bike')) &&
            (i.footprint?.d ?? 99) <= length,
        );
        expect(vehicles.length, `${t} ${s.id} fits something`).toBeGreaterThanOrEqual(
          s.size === 'car' ? 4 : 2,
        );
        for (const { id } of vehicles) {
          const car: PlacedItem = {
            uid: `park-${id}`,
            itemId: id,
            roomId: 'frontyard',
            x: (s.rect.minX + s.rect.maxX) / 2,
            z: (s.rect.minZ + s.rect.maxZ) / 2,
            rot: s.rot,
            variant: null,
          };
          const check = checkPlacement(car, others, ctx);
          expect(check.problems, `${t} ${s.id} ${id}`).toEqual([]);
          // and it really fits the paved spot
          const fp = itemFootprint(car, lookup(id))!;
          expect(rectContains(s.rect, fp), `${t} ${s.id} ${id} on the pad`).toBe(true);
        }
      }
    }
  });

  it('the validator turns away a bad spot', () => {
    const base = JSON.parse(JSON.stringify(bps.villa)) as Blueprint;
    const issuesOf = (driveways: unknown): string[] => {
      const r = validateBlueprint({ ...base, driveways });
      return r.ok ? [] : r.issues.map((i) => i.path);
    };
    const ok = base.driveways!;
    expect(issuesOf(ok)).toEqual([]);
    expect(issuesOf([{ ...ok[0], rect: { minX: 14, maxX: 17, minZ: 7, maxZ: 11 } }])).toContain(
      'driveways[0].rect',
    );
    expect(issuesOf([{ ...ok[0], rot: 45 }])).toContain('driveways[0].rot');
    expect(issuesOf([{ ...ok[0], size: 'truck' }])).toContain('driveways[0].size');
    expect(issuesOf([ok[0], { ...ok[0] }])).toEqual(
      expect.arrayContaining(['driveways[1].id', 'driveways[1].rect']),
    );
    expect(issuesOf(new Array(MAX_DRIVEWAYS + 1).fill(ok[0]))).toContain('driveways');
    expect(issuesOf('nope')).toContain('driveways');
    // a tier without spots is fine
    const none = { ...base } as Partial<Blueprint>;
    delete none.driveways;
    expect(validateBlueprint(none).ok).toBe(true);
  });
});
