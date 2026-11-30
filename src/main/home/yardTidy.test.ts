// The yard put right by the home service (shared/home/yard.ts)

import { describe, expect, it } from 'vitest';
import { STARTER_TIER, TIER_IDS, type TierId } from '@shared/home/blueprint';
import type { PlacedItem } from '@shared/home/layout';
import { isCar, parkingSpotOf, parkingSpotsOf } from '@shared/home/parking';
import { listItemRows, setItemPlacement } from '../storage/home';
import { KV_YARD_TIDY } from './HomeService';
import { makeHome, realCatalog, type HomeRig } from './testKit';

const CARS = ['carCompact', 'carClassic', 'carElectricSuv', 'carSports', 'golfCart'];

function climbed(top: TierId): HomeRig {
  const rig = makeHome({
    agents: ['a'],
    starterTier: STARTER_TIER,
    catalog: realCatalog(),
    beans: 900_000,
  });
  for (const t of TIER_IDS.slice(1, TIER_IDS.indexOf(top) + 1))
    expect(rig.home.upgradeTier(t), t).toMatchObject({ ok: true });
  return rig;
}
const placed = (rig: HomeRig): PlacedItem[] =>
  rig.home.getHome().layout.rooms.flatMap((r) => r.items);
const cars = (rig: HomeRig): PlacedItem[] =>
  placed(rig).filter((i) => isCar(rig.catalog.lookup(i.itemId)));
// The spots the cars stand in (a car in none counts as null).
const spots = (rig: HomeRig): (string | null)[] => {
  const all = parkingSpotsOf(rig.home.getHome().blueprint);
  return cars(rig).map((c) => parkingSpotOf(c, rig.catalog.lookup(c.itemId), all)?.id ?? null);
};

describe('cars after a move', () => {
  it('stand one to a spot in every house, the rest stored, none lost', () => {
    const rig = climbed('estate');
    for (const itemId of CARS) expect(rig.home.buyItem({ itemId })).toMatchObject({ ok: true });
    // (left on lawns by an older version)
    listItemRows(rig.db)
      .filter((r) => CARS.includes(r.itemId))
      .forEach((r, k) =>
        setItemPlacement(rig.db, r.uid, {
          roomId: 'yard',
          x: 6 + k * 4,
          z: 40,
          rot: 0,
          mountY: null,
          onUid: null,
        }),
      );
    let before = CARS.length;
    for (const t of ['villa', 'cabin', 'tower', 'house', 'skyscraper', 'estate'] as const) {
      expect(rig.home.moveHouse(t), t).toMatchObject({ ok: true });
      const at = spots(rig);
      expect(at, t).not.toContain(null);
      expect(new Set(at).size, t).toBe(at.length);
      const room = parkingSpotsOf(rig.home.getHome().blueprint).filter((s) => s.size === 'car');
      // each car that was out comes along while there is a spot for it; the Estate gets its own
      // five back
      expect(at.length, t).toBe(t === 'estate' ? CARS.length : Math.min(before, room.length));
      before = at.length;
    }
    expect(listItemRows(rig.db).filter((r) => CARS.includes(r.itemId))).toHaveLength(CARS.length);
    // the next start leaves every parked car where it stands
    const parked = JSON.stringify(cars(rig));
    const again = makeHome({ db: rig.db, catalog: realCatalog(), starterTier: STARTER_TIER });
    expect(JSON.stringify(cars(again))).toBe(parked);
  });
});

describe('a home saved before the yard had rules', () => {
  it('is put right at the next start: the car parked, the lamp out of the front path', () => {
    const rig = climbed('villa');
    expect(rig.home.buyItem({ itemId: 'carCompact' })).toMatchObject({ ok: true });
    const rows = listItemRows(rig.db);
    const car = rows.find((r) => r.itemId === 'carCompact')!;
    const lamp = rows.find((r) => r.itemId === 'lampPost')!;
    const put = (uid: string, x: number, z: number): void =>
      setItemPlacement(rig.db, uid, {
        roomId: 'frontyard',
        x,
        z,
        rot: 0,
        mountY: null,
        onUid: null,
      });
    put(car.uid, 18, 3);
    put(lamp.uid, 12, 1.5);
    rig.db.run('DELETE FROM home_kv WHERE key = ?', [KV_YARD_TIDY]);
    const again = makeHome({ db: rig.db, catalog: realCatalog(), starterTier: STARTER_TIER });
    expect(spots(again)).toHaveLength(1);
    expect(spots(again)).not.toContain(null);
    const now = placed(again).find((i) => i.uid === lamp.uid);
    expect(now && now.z < 6 && Math.abs(now.x - 12) < 1.25).toBeFalsy();
    // and it stays put after that
    const before = JSON.stringify(placed(again));
    const third = makeHome({ db: rig.db, catalog: realCatalog(), starterTier: STARTER_TIER });
    expect(JSON.stringify(placed(third))).toBe(before);
  });
});
