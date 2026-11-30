// the exterior placement rules (yardRules.ts) over every house

import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { migrateLayout, placementContextFor } from '@shared/home/migrate';
import { parkingSpotsOf } from '@shared/home/parking';
import { tidyYard } from '@shared/home/yard';
import { generateCulDeSac, type Lot } from '@shared/house/neighborhood';
import { composeHouse, makeArrangement, type Arrangement } from '../../../main/home/houses';
import { ownerGrounds } from './ownerGrounds';
import { buildPlan } from './plan';
import { buildStreetPlan } from './streetPlan';
import { yardIssues } from './yardRules';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const n = generateCulDeSac('crew-house-v1');
const lot = n.lots.find((l) => l.occupant.kind === 'owner') as Lot;
const tiers = TIER_IDS.filter((t) => bps[t]) as TierId[];

function starter(bp: Blueprint, only?: (roomId: string) => boolean): PlacedItem[] {
  return bp.starter
    .filter((s) => !only || only(s.roomId))
    .map((s) => ({
      uid: `${bp.tier}:${s.key}`,
      itemId: s.itemId,
      roomId: s.roomId,
      x: s.x,
      z: s.z,
      rot: s.rot,
      variant: s.variant ?? null,
      ...(s.on ? { on: `${bp.tier}:${s.on}` } : {}),
    }));
}
function layoutOf(bp: Blueprint, placed: readonly PlacedItem[]): HomeLayout {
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
function check(bp: Blueprint, layout: HomeLayout): string[] {
  const plan = buildPlan({ blueprint: bp, layout, catalog: lookup });
  const street = buildStreetPlan(n, lookup, () => bp.gate.at.x);
  const grounds = ownerGrounds({ blueprint: bp, plan, lot, catalog: lookup, street });
  return yardIssues({ blueprint: bp, plan, grounds, lot, catalog: lookup, street }).map(
    (i) => `${i.rule}: ${i.text}`,
  );
}

describe('the yard of every house as it comes', () => {
  for (const tier of tiers)
    it(`${tier}: everything outside stands where it should`, () => {
      const bp = bps[tier] as Blueprint;
      const issues = check(bp, layoutOf(bp, starter(bp)));
      expect(issues, issues.join('\n')).toEqual([]);
    });
});

describe('the yard after moving house', () => {
  // the user's road: upgrade by upgrade
  const upgrade = (from: HomeLayout, a: Blueprint, b: Blueprint, tidy: boolean): HomeLayout => {
    let l = migrateLayout(from, a, b, lookup).layout;
    if (tidy)
      l = tidyYard(l, b, placementContextFor(b, [], lookup), {
        arriving: true,
        fromHouse: () => true,
      }).layout;
    const had = new Set(from.rooms.map((r) => r.roomId));
    return layoutOf(b, [...l.rooms.flatMap((r) => r.items), ...starter(b, (id) => !had.has(id))]);
  };
  const first = bps[tiers[0]!]!;
  let here = layoutOf(first, starter(first));
  let raw = here;
  const reached = new Map<string, HomeLayout>();
  const old = new Map<TierId, HomeLayout>([[tiers[0]!, raw]]);
  for (let i = 1; i < tiers.length; i++) {
    const [a, b] = [bps[tiers[i - 1]!]!, bps[tiers[i]!]!];
    here = upgrade(here, a, b, true);
    raw = upgrade(raw, a, b, false);
    reached.set(`up to ${b.tier}`, here);
    old.set(b.tier, raw);
  }
  const top = bps[tiers[tiers.length - 1]!]!;
  const kinds = [
    'carCompact',
    'carClassic',
    'carElectricSuv',
    'carSports',
    'golfCart',
    'carSports',
  ];
  const cars: PlacedItem[] = parkingSpotsOf(top)
    .filter((s) => s.size === 'car')
    .slice(0, kinds.length)
    .map((s, k) => ({
      uid: `car-${k}`,
      itemId: kinds[k] as string,
      roomId: s.roomId,
      x: Math.round(s.x * 4) / 4,
      z: Math.round(s.z * 4) / 4,
      rot: s.rot,
      variant: null,
    }));
  // (an estate furnished by an older version still has its own stepping stones)
  const stones: PlacedItem[] = [35.25, 37.25].map((z, k) => ({
    uid: `stones-${k}`,
    itemId: 'stepStones',
    roomId: 'yard',
    x: 20,
    z,
    rot: 0,
    variant: null,
  }));
  const estate = old.get('estate');
  if (estate)
    old.set('estate', layoutOf(bps.estate!, [...estate.rooms.flatMap((r) => r.items), ...stones]));
  if (bps.estate && top.tier === 'castle')
    reached.set(
      'a furnished estate up to castle',
      upgrade(layoutOf(bps.estate, starter(bps.estate)), bps.estate, top, true),
    );
  const full = layoutOf(top, [...here.rooms.flatMap((r) => r.items), ...cars]);
  const owned = new Map(
    [...full.rooms, ...[...old.values()].flatMap((l) => l.rooms)]
      .flatMap((r) => r.items)
      .map((i) => [
        i.uid,
        {
          itemId: i.itemId,
          variant: i.variant,
          source: i.uid.startsWith('car-') ? 'purchase' : 'tier',
          acquiredAt: i.uid.startsWith('car-') ? 10 : 0,
        },
      ]),
  );
  const olderArrangement = (l: HomeLayout): Arrangement => {
    const { yard: _yard, ...older } = makeArrangement(l, {}, 5);
    return older;
  };
  for (const tier of tiers.slice(0, -1)) {
    const bp = bps[tier]!;
    const moved = composeHouse({
      from: full,
      fromBp: top,
      toBp: bp,
      // (as an older version left it: kept by no yard rules, so the yard is tidied on the way back)
      saved: olderArrangement(old.get(tier)!),
      expansions: [],
      owned,
      catalog: lookup,
    }).layout;
    reached.set(
      `down to ${tier}`,
      tidyYard(moved, bp, placementContextFor(bp, [], lookup), {
        fromHouse: (uid) => !uid.startsWith('car-'),
      }).layout,
    );
  }
  for (const [name, layout] of reached)
    it(`${name}: everything outside stands where it should`, () => {
      const issues = check(bps[layout.tier]!, layout);
      expect(issues, issues.join('\n')).toEqual([]);
    });
  it('cars fill the driveway and the garage and no more', () => {
    for (const [name, layout] of reached) {
      if (!name.startsWith('down')) continue;
      const parked = layout.rooms.flatMap((r) => r.items).filter((i) => i.uid.startsWith('car-'));
      const spots = parkingSpotsOf(bps[layout.tier]!).filter((s) => s.size === 'car').length;
      expect(parked.length, name).toBe(Math.min(spots, cars.length));
    }
  });
  it('tidying twice changes nothing', () => {
    for (const [name, layout] of reached) {
      const bp = bps[layout.tier]!;
      const again = tidyYard(layout, bp, placementContextFor(bp, [], lookup), {
        fromHouse: (uid) => !uid.startsWith('car-'),
      });
      expect([again.moved, again.stored], name).toEqual([[], []]);
    }
  });
});
