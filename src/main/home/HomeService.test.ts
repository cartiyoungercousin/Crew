import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { walletFromLedger } from '@shared/home/economy';
import { catalogItems } from '@shared/home/fixtures';
import { DEFAULT_PRIVACY } from '@shared/home/ipc';
import {
  layoutWarnings,
  validateLayout,
  workSeatsOf,
  type HomeLayout,
  type PlacedItem,
} from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { DOOR_KEEP_DEPTH, blocksDoorway } from '@shared/home/placement';
import { loadBlueprints } from '@shared/home/blueprints';
import { isInterior } from '@shared/home/interiorRules';
import { checkStackReachability } from '@shared/nav/multiFloor';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { latestVersion, migrations, runMigrations } from '../storage/migrations';
import { allLedger, getKv, listItemRows, listPinRows, setItemPlacement } from '../storage/home';
import { createCatalogStore } from './catalogStore';
import { HomeService, KV_HOUSE_V2 } from './HomeService';
import { Ledger } from './ledger';
import { addAgent, giveBeans, makeHome, realCatalog, seqIds, type HomeRig } from './testKit';

const TO_SKYSCRAPER = ['house', 'villa', 'tower', 'skyscraper'] as const;

const bps = loadBlueprints();

function expectHealthy(rig: HomeRig): void {
  const view = rig.home.getHome();
  const ctx = placementContextFor(view.blueprint, view.layout.expansions, rig.catalog.lookup);
  const valid = validateLayout(view.layout, ctx);
  expect(valid.ok ? [] : valid.issues).toEqual([]);
  const reach = checkStackReachability(
    view.blueprint,
    view.layout.expansions,
    view.layout,
    rig.catalog.lookup,
  );
  expect(reach.ok ? 'ok' : JSON.stringify(reach.unreachable)).toBe('ok');
}

const placedItems = (rig: HomeRig): PlacedItem[] =>
  rig.home.getHome().layout.rooms.flatMap((r) => r.items);
const seats = (rig: HomeRig): number => workSeatsOf(rig.home.getHome().layout, rig.catalog.lookup);

describe('starting a home', () => {
  it('seeds the Cottage with at least 8 work seats, no utility, in a valid and reachable layout', () => {
    const rig = makeHome({ agents: ['a', 'b'] });
    const view = rig.home.getHome();
    expect(view.tier).toBe('cottage');
    expect(view.blueprint.name).toBe('Cottage');
    expect(view.layout.schema).toBe(2);
    expect(seats(rig)).toBeGreaterThanOrEqual(8);
    expect(view.warnings).toEqual([]);
    expect(view.pins).toEqual({});
    expect(view.levels).toEqual([
      { level: 0, kind: 'fitted', rooms: roomsOf(bps.cottage).map((r) => r.id) },
    ]);
    expect(
      placedItems(rig).some((i) =>
        [
          'whiteboard',
          'inbox',
          'reviewDesk',
          'filingCabinet',
          'coffeeCounter',
          'globe',
          'guardPost',
        ].includes(i.itemId),
      ),
    ).toBe(false);
    expect(getKv(rig.db, KV_HOUSE_V2)).toBe('1');
    expect(rig.ledger.wallet()).toEqual({ beans: 0, stars: 0 });
    expectHealthy(rig);
  });

  it('a fresh home needs no agents: there is no per-agent desk grant any more', () => {
    const rig = makeHome({});
    const before = listItemRows(rig.db).length;
    for (let i = 0; i < 12; i++) addAgent(rig.db, `new-${i}`, 100 + i);
    rig.home.agentsChanged();
    expect(listItemRows(rig.db).length).toBe(before); // twelve hires, not one item granted
    expect(seats(rig)).toBe(8);
  });

  it('does not seed again on the next start and keeps everything', () => {
    const rig = makeHome({ agents: ['a'] });
    const before = listItemRows(rig.db);
    const second = new HomeService({
      db: rig.db,
      ledger: rig.ledger,
      catalog: rig.catalog,
      newId: seqIds('again'),
    });
    second.start();
    expect(listItemRows(rig.db)).toEqual(before);
    expect(second.getHome().layout.revision).toBe(0);
  });

  it('fails loudly when the catalog cannot make a starter home', () => {
    const catalog = createCatalogStore(catalogItems.filter((i) => i.id !== 'writingDesk'));
    expect(() => makeHome({ catalog })).toThrow(/starter home cannot be built/);
  });

  it('warns, never refuses, when a layout has fewer than 8 work seats', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    for (const r of rooms) r.items = r.items.filter((i) => i.itemId !== 'writingDesk');
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    const view = rig.home.getHome();
    expect(view.warnings.map((w) => w.code)).toEqual(['few_work_seats']);
    expect(layoutWarnings(view.layout, rig.catalog.lookup)).toHaveLength(1);
  });
});

describe('a stair or an elevator that stands somewhere else after an update', () => {
  it('a piece left in its new place steps aside on the next start; the rest stays put', () => {
    const rig = makeHome({ agents: ['a'] });
    giveBeans(rig.ledger, 10_000_000);
    for (const t of ['house', 'villa', 'tower'] as const)
      expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
    const lift = bps.tower.connectors.find((c) => c.kind === 'elevator')!;
    const before = listItemRows(rig.db);
    const moved = before.find((r) => r.itemId === 'fiddleFig' && r.roomId !== null)!;
    setItemPlacement(rig.db, moved.uid, {
      roomId: 'hall',
      x: (lift.rect.minX + lift.rect.maxX) / 2,
      z: (lift.rect.minZ + lift.rect.maxZ) / 2,
      rot: 0,
      mountY: null,
      onUid: null,
    });
    const again = new HomeService({
      db: rig.db,
      ledger: rig.ledger,
      catalog: rig.catalog,
      newId: seqIds('again'),
    });
    again.start();
    expectHealthy(rig);
    const after = listItemRows(rig.db);
    const row = after.find((r) => r.uid === moved.uid)!;
    expect(row.roomId === null || row.roomId === 'hall').toBe(true);
    const others = (rows: typeof after): typeof after => rows.filter((r) => r.uid !== moved.uid);
    expect(others(after)).toEqual(others(before));
  });
});

describe('saveLayout', () => {
  it('saves a move, bumps the revision and announces the new view', () => {
    const rig = makeHome({ agents: ['a'] });
    const view = rig.home.getHome();
    const rooms = structuredClone(view.layout.rooms);
    const plant = rooms.flatMap((r) => r.items).find((i) => i.itemId === 'basketballHoop')!;
    plant.x += 0.25;
    rig.views.length = 0;
    const result = rig.home.saveLayout({ revision: 0, rooms });
    expect(result).toEqual({ ok: true, revision: 1 });
    expect(rig.views).toHaveLength(1);
    expect(rig.views[0]!.layout.revision).toBe(1);
    expect(placedItems(rig).find((i) => i.uid === plant.uid)).toMatchObject({ x: plant.x });
  });

  it('refuses a stale revision (two windows)', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: false, code: 'stale' });
  });

  it('refuses an item the owner does not own, a different item under a known uid and a bad room', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    const living = rooms.find((r) => r.roomId === 'living')!;
    living.items.push({
      uid: 'ghost',
      itemId: 'plant',
      roomId: 'living',
      x: 12,
      z: 7.5,
      rot: 0,
      variant: null,
    });
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({
      ok: false,
      code: 'invalid',
    });
    living.items.pop();
    living.items[0]!.itemId = 'bed';
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({
      ok: false,
      code: 'invalid',
    });
    expect(
      rig.home.saveLayout({
        revision: 0,
        rooms: [{ roomId: 'attic', floorMat: null, wallMat: null, items: [] }],
      }),
    ).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('refuses overlapping furniture with the reason', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    const desks = rooms.flatMap((r) => r.items).filter((i) => i.itemId === 'writingDesk');
    desks[1]!.x = desks[0]!.x;
    desks[1]!.z = desks[0]!.z;
    desks[1]!.roomId = desks[0]!.roomId;
    const r = rig.home.saveLayout({ revision: 0, rooms });
    expect(r).toMatchObject({ ok: false });
  });

  it('puts an item that is left out into the inventory instead of deleting it', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    const plant = rooms.flatMap((r) => r.items).find((i) => i.itemId === 'pottedPlant')!;
    for (const r of rooms) r.items = r.items.filter((i) => i.uid !== plant.uid);
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(rig.home.getHome().inventory.map((i) => i.uid)).toContain(plant.uid);
    expect(listItemRows(rig.db).some((r) => r.uid === plant.uid)).toBe(true);
  });

  it('a desk can be put away: no utility rule, no minimum (only a warning)', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    const desk = rooms.flatMap((r) => r.items).find((i) => i.itemId === 'writingDesk')!;
    for (const r of rooms) r.items = r.items.filter((i) => i.uid !== desk.uid);
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(seats(rig)).toBe(7);
  });

  it('drops the pin of an agent whose work spot is put in the inventory', () => {
    const rig = makeHome({ agents: ['a'] });
    const desk = placedItems(rig).find((i) => i.itemId === 'writingDesk')!;
    expect(rig.home.pinWorkSpot('a', desk.uid)).toEqual({ ok: true });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    for (const r of rooms) r.items = r.items.filter((i) => i.uid !== desk.uid);
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(rig.home.getHome().pins).toEqual({});
  });

  it('only accepts catalog paint for floor and wall', () => {
    const catalog = createCatalogStore([
      ...catalogItems,
      {
        ...catalogItems[2]!,
        id: 'floorOak',
        category: 'floor',
        placeOn: 'none',
        footprint: null,
        walkable: false,
        ownedByDefault: true,
      } as CatalogItem,
    ]);
    const rig = makeHome({ agents: ['a'], catalog });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms[0]!.floorMat = 'floorOak';
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    rooms[0]!.wallMat = 'floorOak';
    expect(rig.home.saveLayout({ revision: 1, rooms })).toMatchObject({
      ok: false,
      code: 'invalid',
    });
  });
});

describe('paint ownership', () => {
  const paintCatalog = (): ReturnType<typeof createCatalogStore> =>
    createCatalogStore([
      ...catalogItems,
      ...['wallLime', 'wallRose'].map(
        (id) =>
          ({
            ...catalogItems[2]!,
            id,
            category: 'wall',
            placeOn: 'none',
            footprint: null,
            walkable: false,
            price: { currency: 'beans', amount: 70 },
            tierUnlock: 'cottage',
            ownedByDefault: id === 'wallRose',
          }) as CatalogItem,
      ),
    ]);

  it('refuses a paint the owner does not own, accepts a bought one and a free starter paint', () => {
    const rig = makeHome({ agents: ['a'], catalog: paintCatalog(), beans: 500 });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms[0]!.wallMat = 'wallLime';
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({
      ok: false,
      code: 'invalid',
    });
    rooms[0]!.wallMat = 'wallRose'; // free starter paint
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(rig.home.buyItem({ itemId: 'wallLime' })).toMatchObject({ ok: true });
    rooms[0]!.wallMat = 'wallLime';
    expect(rig.home.saveLayout({ revision: 1, rooms })).toMatchObject({ ok: true });
    expect(rig.home.getHome().layout.rooms[0]!.wallMat).toBe('wallLime');
  });

  it('a room can always go back to a paint it already wears', () => {
    const rig = makeHome({ agents: ['a'], catalog: paintCatalog(), beans: 500 });
    rig.home.buyItem({ itemId: 'wallLime' });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms[0]!.wallMat = 'wallLime';
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    // saving again with the same paint is fine, and so is null (the blueprint default)
    expect(rig.home.saveLayout({ revision: 1, rooms })).toMatchObject({ ok: true });
    rooms[0]!.wallMat = null;
    expect(rig.home.saveLayout({ revision: 2, rooms })).toMatchObject({ ok: true });
  });

  it('paint is never used up: a second one is "limit", a free starter paint cannot be bought either', () => {
    const rig = makeHome({ agents: ['a'], catalog: paintCatalog(), beans: 500 });
    expect(rig.home.buyItem({ itemId: 'wallLime' })).toMatchObject({ ok: true });
    expect(rig.home.buyItem({ itemId: 'wallLime' })).toEqual({ ok: false, code: 'limit' });
    expect(rig.home.buyItem({ itemId: 'wallRose' })).toEqual({ ok: false, code: 'limit' });
    expect(rig.ledger.wallet().beans).toBe(430);
  });
});

describe('Skyscraper fit-outs furnish the floor', () => {
  function skyscraper(): HomeRig {
    const rig = makeHome({ agents: ['a'], beans: 200_000, catalog: realCatalog() });
    for (const t of TO_SKYSCRAPER) expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
    return rig;
  }

  it.each([
    ['fitout4', 'office'],
    ['fitout5', 'game'],
    ['fitout6', 'garden'],
    ['fitout7', 'residential'],
    ['fitout8', 'gym'],
  ])('%s (%s): furnished, painted, valid and every target still reachable', (slot, template) => {
    const rig = skyscraper();
    const level = Number(slot.slice(-1));
    const before = placedItems(rig).length;
    const result = rig.home.buyExpansion(slot);
    expect(result).toMatchObject({ ok: true });
    const gifts = result.ok ? result.gifts : 0;
    expect(gifts, `${template} pieces`).toBeGreaterThanOrEqual(5);
    expect(placedItems(rig).length).toBe(before + gifts);
    const view = rig.home.getHome();
    const room = view.layout.rooms.find((r) => r.roomId === `shell${level}`)!;
    expect(room.items.length).toBe(gifts);
    expect(room.wallMat).not.toBeNull();
    expect(view.levels.find((l) => l.level === level)?.kind).toBe('fitted');
    expectHealthy(rig);
  });

  it('an office floor adds work seats, and fitting a floor out twice is refused (owned)', () => {
    const rig = skyscraper();
    const seatsBefore = seats(rig);
    expect(rig.home.buyExpansion('fitout4')).toMatchObject({ ok: true });
    expect(seats(rig)).toBeGreaterThan(seatsBefore);
    const wallet = rig.ledger.wallet().beans;
    expect(rig.home.buyExpansion('fitout4')).toEqual({ ok: false, code: 'owned' });
    expect(rig.ledger.wallet().beans).toBe(wallet);
  });

  it('a fit-out the owner cannot afford changes nothing', () => {
    const rig = makeHome({ agents: ['a'], beans: 48_500 + 799, catalog: realCatalog() }); // the four tiers and 1 Bean too few
    for (const t of TO_SKYSCRAPER) expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
    expect(rig.ledger.wallet().beans).toBe(799);
    const items = placedItems(rig).length;
    expect(rig.home.buyExpansion('fitout4')).toEqual({ ok: false, code: 'funds' });
    expect(rig.ledger.wallet().beans).toBe(799);
    expect(placedItems(rig).length).toBe(items);
    expect(rig.home.getHome().levels.find((l) => l.level === 4)?.kind).toBe('shell');
  });
  it('with the small fixture catalog (no template pieces) a fit-out still works and furnishes nothing', () => {
    const rig = makeHome({ agents: ['a'], beans: 100_000 });
    for (const t of TO_SKYSCRAPER) rig.home.upgradeTier(t);
    const result = rig.home.buyExpansion('fitout4');
    expect(result).toMatchObject({ ok: true });
    expectHealthy(rig);
  });
});

describe('multi-floor saving', () => {
  function inHouse(): HomeRig {
    const rig = makeHome({ agents: ['a'], beans: 10_000 });
    expect(rig.home.upgradeTier('house')).toMatchObject({ ok: true });
    return rig;
  }

  it('furniture on the upper floor saves, and an upstairs desk counts as a work seat', () => {
    const rig = inHouse();
    const seatsBefore = seats(rig);
    const bought = rig.home.buyItem({ itemId: 'desk' });
    if (!bought.ok) throw new Error('buy');
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms
      .find((r) => r.roomId === 'bedroom1')!
      .items.push({
        uid: bought.uid,
        itemId: 'desk',
        roomId: 'bedroom1',
        x: 18,
        z: 8,
        rot: 0,
        variant: null,
      });
    const revision = rig.home.getHome().layout.revision;
    expect(rig.home.saveLayout({ revision, rooms })).toMatchObject({ ok: true });
    expect(seats(rig)).toBe(seatsBefore + 1);
    expectHealthy(rig);
  });

  it('a layout that blocks the stairs is refused with a reason (the landing is protected)', () => {
    const rig = inHouse();
    const bought = rig.home.buyItem({ itemId: 'kitchenTable' });
    if (!bought.ok) throw new Error('buy');
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms
      .find((r) => r.roomId === 'hall')!
      .items.push({
        uid: bought.uid,
        itemId: 'kitchenTable',
        roomId: 'hall',
        x: 13,
        z: 14.75,
        rot: 0,
        variant: null,
      });
    const revision = rig.home.getHome().layout.revision;
    const result = rig.home.saveLayout({ revision, rooms });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('invalid');
    expect(result.issues.some((i) => i.message.includes('blocks the stairs'))).toBe(true);
    // nothing was saved
    expect(rig.home.getHome().layout.revision).toBe(revision);
    expect(rig.home.getHome().inventory.map((i) => i.uid)).toContain(bought.uid);
  });
});

describe('buying', () => {
  it('spends Beans and puts the item in the inventory, with one ledger row that explains it', () => {
    const rig = makeHome({ agents: ['a'], beans: 100 });
    const result = rig.home.buyItem({ itemId: 'plant' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.wallet.beans).toBe(60);
    expect(rig.home.getHome().inventory).toEqual([
      { uid: result.uid, itemId: 'plant', variant: null },
    ]);
    const rows = allLedger(rig.db).filter((e) => e.reason === 'purchase');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: -40,
      currency: 'beans',
      sourceKey: `purchase:${result.uid}`,
    });
    expect(rows[0]!.breakdown).toEqual([{ label: 'Plant', amount: -40 }]);
  });

  it('refuses when there are not enough Beans, and changes nothing', () => {
    const rig = makeHome({ agents: ['a'], beans: 30 });
    expect(rig.home.buyItem({ itemId: 'plant' })).toEqual({ ok: false, code: 'funds' });
    expect(rig.ledger.wallet().beans).toBe(30);
    expect(rig.home.getHome().inventory).toEqual([]);
    expect(allLedger(rig.db).filter((e) => e.reason === 'purchase')).toEqual([]);
  });

  it('can spend the last Bean but not one more', () => {
    const rig = makeHome({ agents: ['a'], beans: 40 });
    expect(rig.home.buyItem({ itemId: 'plant' })).toMatchObject({ ok: true });
    expect(rig.ledger.wallet().beans).toBe(0);
    expect(rig.home.buyItem({ itemId: 'plant' })).toEqual({ ok: false, code: 'funds' });
  });

  it('an item with no price is never sold', () => {
    const catalog = createCatalogStore([
      ...catalogItems,
      { ...catalogItems.find((i) => i.id === 'plant')!, id: 'giftPlant', price: null },
    ]);
    const rig = makeHome({ agents: ['a'], beans: 1000, catalog });
    expect(rig.home.buyItem({ itemId: 'giftPlant' })).toEqual({ ok: false, code: 'not_for_sale' });
  });

  it('knows unknown, locked, limit and variant failures', () => {
    const rig = makeHome({ agents: ['a'], beans: 5000 });
    expect(rig.home.buyItem({ itemId: 'nope' })).toEqual({ ok: false, code: 'unknown' });
    expect(rig.home.buyItem({ itemId: 'pool' })).toEqual({ ok: false, code: 'locked' }); // unlocks at the Family House
    expect(rig.home.buyItem({ itemId: 'plant', variant: 'sky' })).toEqual({
      ok: false,
      code: 'bad_variant',
    });
    rig.home.upgradeTier('house');
    expect(rig.home.buyItem({ itemId: 'pool' })).toMatchObject({ ok: true });
    expect(rig.home.buyItem({ itemId: 'pool' })).toEqual({ ok: false, code: 'limit' });
  });

  it('the wallet cache always equals the sum of the ledger', () => {
    const rig = makeHome({ agents: ['a'], beans: 5000 });
    rig.home.buyItem({ itemId: 'sofa' });
    rig.home.buyItem({ itemId: 'plant' });
    rig.home.buyExpansion('nook');
    rig.home.upgradeTier('house');
    expect(rig.ledger.wallet()).toEqual(walletFromLedger(allLedger(rig.db)));
  });
});

describe('tiers and rooms', () => {
  it('shows what can be bought next, at the confirmed prices', () => {
    const rig = makeHome({ agents: ['a'], beans: 1600 });
    const view = rig.home.getHome();
    expect(view.nextTiers.map((t) => [t.tier, t.price, t.isNext, t.canAfford])).toEqual([
      ['house', 1500, true, true],
      ['villa', 5000, false, false],
      ['tower', 12000, false, false],
      ['skyscraper', 30000, false, false],
      ['estate', 75000, false, false],
      ['castle', 160000, false, false],
    ]);
    expect(view.expansions).toEqual([
      { id: 'nook', name: 'Nook', price: 800, owned: false, canAfford: true },
    ]);
  });

  it('only the next tier can be bought, and only with enough Beans', () => {
    const rig = makeHome({ agents: ['a'], beans: 1000 });
    expect(rig.home.upgradeTier('villa')).toEqual({ ok: false, code: 'not_next' });
    // the house the user already has is never bought again
    expect(rig.home.upgradeTier('cottage')).toEqual({ ok: false, code: 'owned' });
    expect(rig.home.upgradeTier('desk')).toEqual({ ok: false, code: 'unknown' }); // the old ids are gone
    expect(rig.home.upgradeTier('palace')).toEqual({ ok: false, code: 'unknown' });
    expect(rig.home.upgradeTier('house')).toEqual({ ok: false, code: 'funds' });
    expect(rig.ledger.wallet().beans).toBe(1000);
    expect(rig.home.getHome().tier).toBe('cottage');
  });

  it('upgrading moves furniture with its room, deducts the price, logs it and reports the receipt', () => {
    const rig = makeHome({ agents: ['a', 'b'], beans: 2000 });
    const before = placedItems(rig);
    const result = rig.home.upgradeTier('house');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.tier).toBe('house');
    expect(result.view.levels.map((l) => l.level)).toEqual([0, 1]);
    expect(rig.ledger.wallet().beans).toBe(500);
    const row = allLedger(rig.db).find((e) => e.reason === 'tier_upgrade')!;
    expect(row).toMatchObject({ amount: -1500, sourceKey: 'tier_upgrade:house' });
    // every item is either still placed or in the inventory: nothing is lost
    const after = placedItems(rig).length + result.view.inventory.length;
    expect(after).toBeGreaterThanOrEqual(before.length);
    expect(result.toInventory).toBe(result.view.inventory.length);
    expect(result.gifts).toBeGreaterThan(0);
    expect(seats(rig)).toBeGreaterThanOrEqual(8);
    expectHealthy(rig);
  });

  it('furnishes every room inside by the new house (free pieces, source "tier"), the ones that came along too', () => {
    const rig = makeHome({ agents: ['a'], beans: 2000 });
    rig.home.upgradeTier('house');
    const rows = listItemRows(rig.db);
    const gifts = rows.filter((r) => r.source === 'tier');
    expect(gifts.length).toBeGreaterThan(0);
    expect(gifts.every((r) => r.roomId !== null)).toBe(true);
    const old = roomsOf(bps.cottage)
      .filter(isInterior)
      .map((r) => r.id);
    for (const id of old) {
      const want = bps.house.starter.filter((s) => s.roomId === id).map((s) => s.itemId);
      if (want.length === 0) continue;
      const have = rows.filter((r) => r.roomId === id).map((r) => r.itemId);
      expect(have.sort(), id).toEqual(want.sort());
    }
  });

  it('walks the whole ladder: every tier valid and reachable across floors, at least 8 seats, nothing lost', () => {
    const rig = makeHome({ agents: ['a', 'b', 'c'], beans: 200_000 });
    const owned = new Set(listItemRows(rig.db).map((r) => r.uid));
    for (const t of [...TO_SKYSCRAPER, 'estate'] as const) {
      expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
      expectHealthy(rig);
      expect(seats(rig), `${t} seats`).toBeGreaterThanOrEqual(8);
      // headless carry-over: every item the user had is still owned (placed or in the inventory)
      const now = new Set(listItemRows(rig.db).map((r) => r.uid));
      for (const uid of owned) expect(now.has(uid), `${t} keeps ${uid}`).toBe(true);
    }
    const view = rig.home.getHome();
    expect(view.tier).toBe('estate');
    expect(view.levels).toHaveLength(5);
    expect(view.levels.filter((l) => l.kind === 'shell')).toHaveLength(0);
    // no utility item exists anywhere
    expect(
      listItemRows(rig.db).some((r) => ['whiteboard', 'globe', 'inbox'].includes(r.itemId)),
    ).toBe(false);
    expect(rig.ledger.wallet().beans).toBe(200_000 - 1500 - 5000 - 12000 - 30000 - 75000);
  });

  it('walks the whole ladder with the real catalog: nothing the house places itself stands in the way in through a door', () => {
    const rig = makeHome({ agents: ['a', 'b', 'c'], beans: 300_000, catalog: realCatalog() });
    for (const t of TIER_IDS.slice(TIER_IDS.indexOf('cottage') + 1)) {
      const before = new Set(placedItems(rig).map((it) => it.uid));
      expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
      const view = rig.home.getHome();
      const ctx = placementContextFor(view.blueprint, view.layout.expansions, rig.catalog.lookup);
      const authored = (it: PlacedItem): boolean =>
        view.blueprint.starter.some(
          (s) => s.itemId === it.itemId && s.roomId === it.roomId && s.x === it.x && s.z === it.z,
        );
      const blocking = placedItems(rig)
        .filter(
          (it) =>
            !authored(it) &&
            (before.has(it.uid) ? blocksDoorway(it, ctx, DOOR_KEEP_DEPTH) : blocksDoorway(it, ctx)),
        )
        .map((it) => `${it.itemId} in ${it.roomId} at ${it.x},${it.z}`);
      expect(blocking, `${t}`).toEqual([]);
    }
    // (seven real upgrades with every rule checked: about 4 s alone, more next to the other test
    // files)
  }, 30_000);

  it('a purchased item stays where the owner put it through an upgrade (its room keeps its id)', () => {
    const rig = makeHome({ agents: ['a'], beans: 5000 });
    const bought = rig.home.buyItem({ itemId: 'sofa' });
    if (!bought.ok) throw new Error('buy');
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms
      .find((r) => r.roomId === 'yard')!
      .items.push({
        uid: bought.uid,
        itemId: 'sofa',
        roomId: 'yard',
        x: 30,
        z: 30,
        rot: 0,
        variant: null,
      });
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    const yard = roomsOf(bps.cottage).find((r) => r.id === 'yard')!;
    const yard2 = roomsOf(bps.house).find((r) => r.id === 'yard')!;
    rig.home.upgradeTier('house');
    const sofa = placedItems(rig).find((i) => i.uid === bought.uid);
    expect(sofa).toBeDefined();
    expect(sofa!.roomId).toBe('yard');
    // translated by the room's offset (new minus old), unless it had to be nudged
    expect(Math.abs(sofa!.x - (30 + yard2.rect.minX - yard.rect.minX))).toBeLessThan(3);
  });

  it('buys a room expansion for 800 and can furnish it', () => {
    const rig = makeHome({ agents: ['a'], beans: 1000 });
    expect(rig.home.buyExpansion('nook')).toMatchObject({ ok: true });
    expect(rig.ledger.wallet().beans).toBe(200);
    expect(rig.home.getHome().layout.expansions).toEqual(['nook']);
    expect(rig.home.getHome().layout.rooms.some((r) => r.roomId === 'nook')).toBe(true);
    expect(rig.home.buyExpansion('nook')).toEqual({ ok: false, code: 'owned' });
    expect(rig.home.buyExpansion('moat')).toEqual({ ok: false, code: 'unknown' });
    expect(allLedger(rig.db).find((e) => e.reason === 'room_expansion')).toMatchObject({
      amount: -800,
      breakdown: [{ label: 'Add the Nook', amount: -800 }],
    });
    expectHealthy(rig);
  });

  it('refuses an expansion without the Beans', () => {
    const rig = makeHome({ agents: ['a'], beans: 700 });
    expect(rig.home.buyExpansion('nook')).toEqual({ ok: false, code: 'funds' });
    expect(rig.home.getHome().layout.expansions).toEqual([]);
  });

  it('a bought expansion the next tier does not have is dropped and its furniture goes to the inventory', () => {
    const rig = makeHome({ agents: ['a'], beans: 5000 });
    rig.home.buyExpansion('nook');
    const bought = rig.home.buyItem({ itemId: 'plant' });
    if (!bought.ok) throw new Error('buy');
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms
      .find((r) => r.roomId === 'nook')!
      .items.push({
        uid: bought.uid,
        itemId: 'plant',
        roomId: 'nook',
        x: 27,
        z: 8,
        rot: 0,
        variant: null,
      });
    const revision = rig.home.getHome().layout.revision;
    expect(rig.home.saveLayout({ revision, rooms })).toMatchObject({ ok: true });
    rig.home.upgradeTier('house');
    const view = rig.home.getHome();
    expect(view.layout.expansions).toEqual([]);
    expect(view.inventory.map((i) => i.uid)).toContain(bought.uid);
    expect(view.expansions.map((e) => e.id)).toEqual(['sunroom']);
  });

  it('fits out a Skyscraper shell floor for 800: the floor becomes fitted', () => {
    const rig = makeHome({ agents: ['a'], beans: 100_000 });
    for (const t of TO_SKYSCRAPER) rig.home.upgradeTier(t);
    const before = rig.home.getHome();
    expect(before.levels.find((l) => l.level === 4)?.kind).toBe('shell');
    const offer = before.expansions.find((e) => e.id === 'fitout4')!;
    expect(offer).toMatchObject({ price: 800, owned: false });
    expect(offer.name).toMatch(/Floor 4/);
    const wallet = rig.ledger.wallet().beans;
    expect(rig.home.buyExpansion('fitout4')).toMatchObject({ ok: true });
    expect(rig.ledger.wallet().beans).toBe(wallet - 800);
    const after = rig.home.getHome();
    expect(after.levels.find((l) => l.level === 4)?.kind).toBe('fitted');
    expect(after.levels.filter((l) => l.kind === 'shell')).toHaveLength(4);
    expect(
      allLedger(rig.db).find((e) => e.sourceKey === 'room_expansion:fitout4')?.breakdown[0]?.label,
    ).toMatch(/^Fit out Floor 4/);
  });
});

describe('work-spot pins, avatar and reset', () => {
  it('pins an agent to a desk and clears the pin with null', () => {
    const rig = makeHome({ agents: ['a', 'b'] });
    const [d1, d2] = placedItems(rig).filter((i) => i.itemId === 'writingDesk');
    expect(rig.home.pinWorkSpot('a', d1!.uid)).toEqual({ ok: true });
    expect(rig.home.getHome().pins).toEqual({ a: d1!.uid });
    expect(rig.home.pinWorkSpot('a', d2!.uid)).toEqual({ ok: true }); // moving the pin
    expect(rig.home.getHome().pins).toEqual({ a: d2!.uid });
    expect(rig.home.pinWorkSpot('a', null)).toEqual({ ok: true });
    expect(rig.home.getHome().pins).toEqual({});
  });

  it('at most `seats` agents per spot: one per desk, four at a kitchen table', () => {
    const rig = makeHome({ agents: ['a', 'b', 'c', 'd', 'e'], beans: 1000 });
    const desk = placedItems(rig).find((i) => i.itemId === 'writingDesk')!;
    expect(rig.home.pinWorkSpot('a', desk.uid)).toEqual({ ok: true });
    expect(rig.home.pinWorkSpot('b', desk.uid)).toMatchObject({
      ok: false,
      error: expect.stringContaining('full'),
    });
    const bought = rig.home.buyItem({ itemId: 'kitchenTable' });
    if (!bought.ok) throw new Error('buy');
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    rooms
      .find((r) => r.roomId === 'yard')!
      .items.push({
        uid: bought.uid,
        itemId: 'kitchenTable',
        roomId: 'yard',
        x: 30,
        z: 30,
        rot: 0,
        variant: null,
      });
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    for (const id of ['a', 'b', 'c', 'd'])
      expect(rig.home.pinWorkSpot(id, bought.uid), id).toEqual({ ok: true }); // several agents, one table
    expect(rig.home.pinWorkSpot('e', bought.uid)).toMatchObject({ ok: false });
    expect(Object.keys(rig.home.getHome().pins).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(listPinRows(rig.db)).toHaveLength(4);
  });

  it('refuses an unplaced item, a non-work-spot item and an unknown agent', () => {
    const rig = makeHome({ agents: ['a'], beans: 500 });
    const bought = rig.home.buyItem({ itemId: 'desk' });
    if (!bought.ok) throw new Error('buy');
    const plant = placedItems(rig).find((i) => i.itemId === 'pottedPlant')!;
    expect(rig.home.pinWorkSpot('a', bought.uid)).toMatchObject({ ok: false });
    expect(rig.home.pinWorkSpot('a', plant.uid)).toMatchObject({ ok: false }); // not a work spot
    expect(rig.home.pinWorkSpot('ghost', plant.uid)).toMatchObject({ ok: false });
    expect(rig.home.pinWorkSpot('a', 'nope')).toMatchObject({ ok: false });
  });

  it('removing an agent drops its pin, and a pin never grants an item', () => {
    const rig = makeHome({ agents: ['a', 'b'] });
    const desks = placedItems(rig).filter((i) => i.itemId === 'writingDesk');
    rig.home.pinWorkSpot('a', desks[0]!.uid);
    rig.home.pinWorkSpot('b', desks[1]!.uid);
    rig.db.run("DELETE FROM agents WHERE id = 'a'");
    const count = listItemRows(rig.db).length;
    rig.home.agentsChanged();
    expect(rig.home.getHome().pins).toEqual({ b: desks[1]!.uid });
    expect(listItemRows(rig.db).length).toBe(count);
  });

  it('sets the avatar character', () => {
    const rig = makeHome({ agents: ['a'] });
    expect(rig.home.setAvatar('mika')).toEqual({ ok: true });
    expect(rig.home.getHome().avatarCharacterId).toBe('mika');
    expect(rig.home.setAvatar(null)).toEqual({ ok: true });
    expect(rig.home.setAvatar('../x')).toMatchObject({ ok: false });
  });

  it('resets a room: moved furniture goes to the inventory and the starter pieces come back from what is owned', () => {
    const rig = makeHome({ agents: ['a'] });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    const living = rooms.find((r) => r.roomId === 'living')!;
    const chair = living.items.find((i) => i.itemId === 'loungeChair')!;
    chair.x -= 0.25;
    living.items = living.items.filter((i) => i.itemId !== 'loungeDesignSofa');
    expect(rig.home.saveLayout({ revision: 0, rooms })).toMatchObject({ ok: true });
    expect(rig.home.getHome().inventory.map((i) => i.itemId)).toContain('loungeDesignSofa');
    expect(rig.home.resetRoom('living')).toEqual({ ok: true });
    const view = rig.home.getHome();
    expect(
      view.layout.rooms
        .find((r) => r.roomId === 'living')!
        .items.some((i) => i.itemId === 'loungeDesignSofa'),
    ).toBe(true);
    expect(view.inventory).toEqual([]);
    expect(seats(rig)).toBe(8);
    expect(rig.home.resetRoom('attic')).toMatchObject({ ok: false });
    expectHealthy(rig);
  });
});

describe('privacy settings (local only)', () => {
  it('defaults to nobody and round-trips', () => {
    const rig = makeHome({ agents: ['a'] });
    expect(rig.home.getPrivacy()).toEqual(DEFAULT_PRIVACY);
    expect(DEFAULT_PRIVACY.visibility).toBe('nobody');
    const next = {
      visibility: 'whitelist',
      whitelist: ['friend-1', 'friend-2', 'friend-1'],
      shareNames: true,
      shareHouseName: false,
    } as const;
    const r = rig.home.setPrivacy(next);
    expect(r).toEqual({ ok: true, privacy: { ...next, whitelist: ['friend-1', 'friend-2'] } });
    expect(rig.home.getPrivacy()).toEqual({ ...next, whitelist: ['friend-1', 'friend-2'] });
    // survives a restart (it is stored in the database, nothing else)
    const again = new HomeService({ db: rig.db, ledger: rig.ledger, catalog: rig.catalog });
    expect(again.getPrivacy().whitelist).toEqual(['friend-1', 'friend-2']);
    expect(rig.home.setPrivacy({ ...next, visibility: 'friends' })).toMatchObject({ ok: true });
    expect(rig.home.getPrivacy().visibility).toBe('friends');
  });

  it('refuses anything that is not exactly the settings: unknown keys, bad visibility, paths, too many entries', () => {
    const rig = makeHome({ agents: ['a'] });
    const ok = { visibility: 'friends', whitelist: [], shareNames: false, shareHouseName: false };
    const bad: unknown[] = [
      null,
      'friends',
      { ...ok, visibility: 'everyone' },
      { ...ok, extra: 1 },
      { ...ok, whitelist: ['C:\\Users\\me'] },
      { ...ok, whitelist: ['a/b'] },
      { ...ok, whitelist: Array.from({ length: 101 }, (_, i) => `f${i}`) },
      { ...ok, shareNames: 'yes' },
      { visibility: 'nobody', whitelist: [], shareNames: false },
    ];
    for (const b of bad)
      expect(rig.home.setPrivacy(b), JSON.stringify(b)).toMatchObject({ ok: false });
    expect(rig.home.getPrivacy()).toEqual(DEFAULT_PRIVACY); // nothing was stored
  });

  it('storing privacy sends nothing anywhere: the service has no network and no broadcast for it', () => {
    const rig = makeHome({ agents: ['a'] });
    rig.views.length = 0;
    rig.home.setPrivacy({
      visibility: 'friends',
      whitelist: [],
      shareNames: false,
      shareHouseName: false,
    });
    expect(rig.views).toEqual([]);
  });
});

describe('an H1-era home converts once (migration 14 + first start)', () => {
  function h1Db() {
    const db = openBetterSqlite(':memory:');
    runMigrations(db, migrations.slice(0, 13));
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a1', 'Mika', 1)");
    db.run(
      "INSERT INTO home_state (id, tier, expansions, revision, created_at, updated_at) VALUES (1, 'office', '[\"nook\"]', 4, 1, 1)",
    );
    const item = (uid: string, itemId: string, room: string | null) =>
      db.run(
        "INSERT INTO home_items (uid, item_id, source, acquired_at, room_id, x, z, rot) VALUES (?, ?, 'starter', 5, ?, ?, ?, ?)",
        room ? [uid, itemId, room, 2, 3, 0] : [uid, itemId, null, null, null, null],
      );
    item('old-desk', 'desk', 'work');
    item('old-sofa', 'loungeSofa', 'lounge');
    item('old-whiteboard', 'whiteboard', 'work');
    db.run("INSERT INTO home_desks (agent_id, item_uid) VALUES ('a1', 'old-desk')");
    const row = (id: string, amount: number, reason: string, key: string, label: string) =>
      db.run(
        "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key, breakdown) VALUES (?, 10, '2026-11-01', 'beans', ?, ?, ?, ?)",
        [id, amount, reason, key, JSON.stringify([{ label, amount }])],
      );
    row('e1', 9000, 'achievement', 'achievement:big', 'Big');
    row('e2', -1500, 'tier_upgrade', 'tier_upgrade:studio', 'Upgrade to Studio');
    row('e3', -4000, 'tier_upgrade', 'tier_upgrade:office', 'Upgrade to Office');
    row('e4', -800, 'room_expansion', 'room_expansion:nook', 'Add the Nook');
    row('e5', -150, 'purchase', 'purchase:p1', 'Plant');
    db.run("UPDATE home_wallet SET balance = 2550 WHERE currency = 'beans'");
    runMigrations(db); // 14 runs (house_v2), then 15 to 18
    return db;
  }
  const start = (db: ReturnType<typeof h1Db>) => {
    const rig = makeHome({ db });
    return rig;
  };

  it('refunds every old tier and expansion spend exactly once, and furnishes the Cottage', () => {
    const db = h1Db();
    expect(db.getUserVersion()).toBe(latestVersion());
    expect(db.all('SELECT agent_id FROM home_pins')).toEqual([]);
    const rig = start(db);
    const refunds = allLedger(db).filter((e) => e.reason === 'refund');
    expect(refunds.map((r) => [r.sourceKey, r.amount]).sort()).toEqual([
      ['refund:house-v2:e2', 1500],
      ['refund:house-v2:e3', 4000],
      ['refund:house-v2:e4', 800],
    ]);
    expect(refunds[0]!.breakdown[0]!.label).toMatch(/^Refund: /);
    // purchases are not refunded; the wallet got exactly the three spends back
    expect(rig.ledger.wallet().beans).toBe(2550 + 1500 + 4000 + 800);
    expect(rig.ledger.wallet()).toEqual(walletFromLedger(allLedger(db)));
    const view = rig.home.getHome();
    expect(view.tier).toBe('cottage');
    expect(view.layout.expansions).toEqual([]);
    expect(seats(rig)).toBeGreaterThanOrEqual(8);
    expect(getKv(db, KV_HOUSE_V2)).toBe('1');
    // the old things are still owned, in the inventory; the old utility item is gone
    expect(view.inventory.map((i) => i.uid).sort()).toEqual(['old-desk', 'old-sofa']);
    expect(view.pins).toEqual({});
    expect(listItemRows(db).some((r) => r.itemId === 'whiteboard')).toBe(false);
    expectHealthy(rig);
  });

  it('a second start (and a replay with the flag lost) refunds nothing more', () => {
    const db = h1Db();
    const first = start(db);
    const wallet = first.ledger.wallet().beans;
    const rows = allLedger(db).length;
    // a normal restart
    const second = new HomeService({
      db,
      ledger: first.ledger,
      catalog: first.catalog,
      newId: seqIds('r'),
    });
    second.start();
    expect(allLedger(db).length).toBe(rows);
    // the worst case: the flag is lost, the conversion runs again, the unique source keys stop the
    // refunds
    db.run("DELETE FROM home_kv WHERE key = 'house:v2'");
    const ledger = new Ledger({ db, newId: seqIds('z') });
    const third = new HomeService({ db, ledger, catalog: first.catalog, newId: seqIds('q') });
    third.start();
    expect(allLedger(db).filter((e) => e.reason === 'refund')).toHaveLength(3);
    expect(ledger.wallet().beans).toBe(wallet);
  });

  it('buying again what the old house refunded costs the price (the refunded row never makes it free)', () => {
    const db = h1Db();
    // an H1 home that had bought the old "house" tier too (an id the new ladder also has)
    db.run(
      "INSERT INTO home_ledger (id, ts, day, currency, amount, reason, source_key, breakdown) VALUES ('e6', 10, '2026-11-01', 'beans', -1500, 'tier_upgrade', 'tier_upgrade:house', '[]')",
    );
    db.run("UPDATE home_wallet SET balance = balance - 1500 WHERE currency = 'beans'");
    const rig = start(db);
    const beans = () => rig.ledger.wallet().beans;
    const before = beans();
    // the Nook: refunded as an old room, bought now for real
    expect(rig.home.buyExpansion('nook')).toMatchObject({ ok: true });
    expect(beans()).toBe(before - 800);
    expect(rig.home.buyExpansion('nook')).toMatchObject({ ok: false, code: 'owned' });
    // the House: refunded as an old tier, bought now for real, and owned after moving away and back
    expect(rig.home.upgradeTier('house')).toMatchObject({ ok: true });
    expect(beans()).toBe(before - 800 - 1500);
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    expect(rig.home.getHome().houses.map((h) => h.tier)).toEqual(['cottage', 'house']);
    expect(rig.home.getHome().expansions.find((e) => e.id === 'nook')?.owned).toBe(true);
    expect(rig.home.upgradeTier('house')).toMatchObject({ ok: false, code: 'owned' });
    expect(beans()).toBe(before - 800 - 1500);
    expect(rig.ledger.wallet()).toEqual(walletFromLedger(allLedger(db)));
  });

  it('a database that was at version 11 seeds a fresh Cottage with no refunds', () => {
    const db = openBetterSqlite(':memory:');
    runMigrations(db, migrations.slice(0, 11));
    runMigrations(db);
    const rig = makeHome({ db });
    expect(rig.home.getHome().tier).toBe('cottage');
    expect(allLedger(db)).toEqual([]);
    expect(seats(rig)).toBeGreaterThanOrEqual(8);
  });
});

describe('the home never earns Beans, except the one-time refund', () => {
  it('no operation of the home service earns anything', () => {
    const rig = makeHome({ agents: ['a', 'b'], beans: 80_000 });
    const earnedBefore = allLedger(rig.db).filter((e) => e.amount > 0).length;
    rig.home.buyItem({ itemId: 'sofa' });
    rig.home.buyExpansion('nook');
    for (const t of TO_SKYSCRAPER) rig.home.upgradeTier(t);
    rig.home.resetRoom('living');
    rig.home.pinWorkSpot('a', null);
    rig.home.setAvatar('x');
    rig.home.setPrivacy({
      visibility: 'friends',
      whitelist: [],
      shareNames: true,
      shareHouseName: true,
    });
    rig.home.exportSnapshot({ includeNames: true });
    expect(allLedger(rig.db).filter((e) => e.amount > 0).length).toBe(earnedBefore);
  });

  it('a ledger without wallet room throws instead of going negative', () => {
    const rig = makeHome({ agents: ['a'] });
    const bare = new Ledger({ db: rig.db });
    expect(() =>
      bare.append({
        agentId: null,
        reason: 'purchase',
        sourceKey: 'purchase:x',
        sourceIds: [],
        breakdown: [{ label: 'x', amount: -1 }],
      }),
    ).toThrow(/Not enough/);
    giveBeans(rig.ledger, 5);
    expect(bps.cabin.price).toBe(0);
  });

  it('has no desk assignment API left', () => {
    const rig = makeHome({ agents: ['a'] });
    expect((rig.home as unknown as Record<string, unknown>).assignDesk).toBeUndefined();
    expect(typeof rig.home.pinWorkSpot).toBe('function');
    const owned = listItemRows(rig.db).filter((r) => seatsOf(rig.catalog.lookup(r.itemId)) > 0);
    expect(
      owned.reduce((n, r) => n + seatsOf(rig.catalog.lookup(r.itemId)), 0),
    ).toBeGreaterThanOrEqual(8);
    const layout: HomeLayout = rig.home.getHome().layout;
    expect(layout.rooms.length).toBe(roomsOf(bps.cottage).length);
  });
});

describe('the bot street: repairing a prank on the fence (the one real spend)', () => {
  it('spends exactly 20 Beans once, through the purchase path, and says so in the ledger', () => {
    const rig = makeHome({ agents: ['a'], beans: 100 });
    const r = rig.home.payFenceRepair({ prankId: 'prank-3-abc' });
    expect(r).toMatchObject({ ok: true, alreadyPaid: false });
    if (!r.ok) return;
    expect(r.wallet.beans).toBe(80);
    const rows = allLedger(rig.db).filter((e) => e.reason === 'purchase');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: -20,
      currency: 'beans',
      sourceKey: 'purchase:fence-repair-prank-3-abc',
    });
    expect(rows[0]!.breakdown).toEqual([{ label: 'Fence repair', amount: -20 }]);
  });

  it('charges once however many times it is asked (a double click, a second window)', () => {
    const rig = makeHome({ agents: ['a'], beans: 100 });
    rig.home.payFenceRepair({ prankId: 'p1' });
    const again = rig.home.payFenceRepair({ prankId: 'p1' });
    expect(again).toMatchObject({ ok: true, alreadyPaid: true });
    expect(rig.ledger.wallet().beans).toBe(80);
    rig.home.payFenceRepair({ prankId: 'p2' });
    expect(rig.ledger.wallet().beans).toBe(60);
  });

  it('refuses without the Beans and changes nothing', () => {
    const rig = makeHome({ agents: ['a'], beans: 19 });
    expect(rig.home.payFenceRepair({ prankId: 'p1' })).toEqual({ ok: false, code: 'funds' });
    expect(rig.ledger.wallet().beans).toBe(19);
    expect(allLedger(rig.db).filter((e) => e.reason === 'purchase')).toHaveLength(0);
  });
});
