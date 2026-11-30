// The tier expansion in the home service

import { describe, expect, it } from 'vitest';
import { STARTER_TIER, TIER_IDS } from '@shared/home/blueprint';
import { validateLayout } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { checkStackReachability } from '@shared/nav/multiFloor';
import { seatsOf } from '@shared/home/catalog';
import { listItemRows } from '../storage/home';
import { makeHome, realCatalog, type HomeRig } from './testKit';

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
  expect(reach.ok ? 'ok' : JSON.stringify(reach.unreachable.slice(0, 2))).toBe('ok');
}

const seats = (rig: HomeRig): number =>
  rig.home
    .getHome()
    .layout.rooms.flatMap((r) => r.items)
    .reduce((n, it) => n + seatsOf(rig.catalog.lookup(it.itemId)), 0);

describe('a brand-new home', () => {
  it('starts in the Garden Cabin, furnished, valid, reachable and seating 8; the Cottage is next for 400', () => {
    const rig = makeHome({ agents: ['a', 'b'], starterTier: STARTER_TIER, catalog: realCatalog() });
    const view = rig.home.getHome();
    expect(view.tier).toBe('cabin');
    expect(view.blueprint.name).toBe('Garden Cabin');
    expectHealthy(rig);
    expect(seats(rig)).toBeGreaterThanOrEqual(8);
    expect(view.nextTiers[0]).toMatchObject({ tier: 'cottage', price: 400, isNext: true });
    expect(view.nextTiers.map((t) => t.tier)).toEqual(TIER_IDS.slice(1));
    expect(view.expansions.map((e) => e.id)).toEqual(['nook']);
  });

  it('climbs the whole ladder to Highmoor Castle through the real upgrade, nothing lost, every floor reachable', () => {
    const rig = makeHome({
      agents: ['a', 'b', 'c'],
      starterTier: STARTER_TIER,
      catalog: realCatalog(),
      beans: 290_000,
    });
    const owned = new Set(listItemRows(rig.db).map((r) => r.uid));
    for (const t of TIER_IDS.slice(1)) {
      const r = rig.home.upgradeTier(t);
      expect(r, t).toMatchObject({ ok: true, toInventory: 0 });
      expectHealthy(rig);
      const now = new Set(listItemRows(rig.db).map((x) => x.uid));
      for (const uid of owned) expect(now.has(uid), `${t} keeps ${uid}`).toBe(true);
    }
    const view = rig.home.getHome();
    expect(view.tier).toBe('castle');
    expect(view.nextTiers).toEqual([]);
    expect(seats(rig)).toBeGreaterThanOrEqual(120);
    expect(rig.ledger.wallet().beans).toBe(
      290_000 - 400 - 1500 - 5000 - 12000 - 30000 - 75000 - 160000,
    );
  });

  it('the Estate is refused without the Beans, and only from the Skyscraper', () => {
    const rig = makeHome({ agents: ['a'], beans: 48_500 + 74_999, catalog: realCatalog() });
    expect(rig.home.upgradeTier('estate')).toEqual({ ok: false, code: 'not_next' });
    for (const t of ['house', 'villa', 'tower', 'skyscraper'] as const)
      expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
    expect(rig.home.upgradeTier('estate')).toEqual({ ok: false, code: 'funds' });
    expect(rig.home.getHome().tier).toBe('skyscraper');
  });
});

describe('upgrading a Skyscraper to the Estate', () => {
  it('keeps the old rooms furnished and adds the Estate pieces they lack (no second doormat), the new rooms come furnished', () => {
    const rig = makeHome({ agents: ['a'], beans: 48_500 + 75_000, catalog: realCatalog() });
    for (const t of ['house', 'villa', 'tower', 'skyscraper'] as const)
      expect(rig.home.upgradeTier(t)).toMatchObject({ ok: true });
    const inRoom = (roomId: string) =>
      rig.home.getHome().layout.rooms.find((r) => r.roomId === roomId)?.items ?? [];
    const hallBefore = inRoom('hall').length;
    expect(inRoom('bhall')).toHaveLength(0);
    const r = rig.home.upgradeTier('estate');
    expect(r).toMatchObject({ ok: true, toInventory: 0 });
    expectHealthy(rig);
    const hall = inRoom('hall');
    expect(hall.length).toBeGreaterThan(hallBefore + 8); // the grand hall's sofa group, plants and frames
    expect(hall.filter((i) => i.itemId === 'rugDoormat')).toHaveLength(1);
    expect(inRoom('bhall').length).toBeGreaterThan(5); // the lower hall was bare in the Skyscraper
    // the garage comes with shelves and boxes; its four bays are left free for the cars from the
    // shop
    expect(inRoom('garage').length).toBeGreaterThan(3);
    expect(
      inRoom('garage').filter((i) => rig.catalog.lookup(i.itemId)?.category === 'car'),
    ).toHaveLength(0);
    expect(inRoom('observatory').length).toBeGreaterThan(5);
    expect(inRoom('wterrace').length).toBeGreaterThan(5);
    expect(inRoom('eterrace').length).toBeGreaterThan(3);
    const gifts = listItemRows(rig.db).filter((x) => x.source === 'tier');
    expect(gifts.length).toBeGreaterThan(200);
  });
});

describe('a home made before the Cabin', () => {
  it('keeps its Cottage (it is never re-seeded) and buys up the same ladder', () => {
    // the rig seeds the Cottage, as every home was seeded before the expansion
    const rig = makeHome({ agents: ['a'], beans: 1500 });
    expect(rig.home.getHome().tier).toBe('cottage');
    expect(rig.home.getHome().nextTiers[0]).toMatchObject({ tier: 'house', isNext: true });
    expect(rig.home.upgradeTier('cabin')).toEqual({ ok: false, code: 'not_next' });
    expect(rig.home.upgradeTier('house')).toMatchObject({ ok: true });
  });
});
