import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CatalogItem } from '@shared/home/catalog';
import type { HomeLayout } from '@shared/home/layout';
import type { TierId } from '@shared/home/blueprint';
import {
  SHOP_GROUPS,
  boughtToast,
  buyFailureMessage,
  cannotBuyReason,
  confirmCopy,
  drawerEntries,
  fundsMessage,
  groupCounts,
  ownedCounts,
  quote,
  roomBadge,
  storageTray,
  type DrawerView,
} from './shop';

const bps = loadBlueprints();
// the shipped catalog (the fixture catalog adds short test ids that would get in the way of
// searches)
const catalogItems = (
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/catalog/catalog.json'), 'utf8'),
  ) as {
    items: CatalogItem[];
  }
).items;
const item = (id: string) => {
  const found = catalogItems.find((i) => i.id === id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};

function view(
  tier: TierId,
  beans: number,
  placed: { uid: string; itemId: string }[] = [],
  inventory: { uid: string; itemId: string }[] = [],
): DrawerView {
  const bp = bps[tier];
  const layout: HomeLayout = {
    schema: 2,
    tier,
    expansions: [],
    revision: 1,
    rooms: [
      {
        roomId: bp.floors[0]!.rooms[0]!.id,
        floorMat: null,
        wallMat: null,
        items: placed.map((p, i) => ({
          ...p,
          roomId: bp.floors[0]!.rooms[0]!.id,
          x: i,
          z: 0,
          rot: 0,
          variant: null,
        })),
      },
    ],
  };
  return {
    tier,
    blueprint: bp,
    layout,
    inventory: inventory.map((i) => ({ ...i, variant: null })),
    wallet: { beans, stars: 0 },
  };
}

describe('the Shop tab', () => {
  it('lists everything with a price, what you can buy now before what is locked', () => {
    const v = view('cottage', 100_000);
    const all = drawerEntries(catalogItems, v, { tab: 'shop', group: 'all', query: '' });
    expect(all.length).toBeGreaterThan(100);
    expect(all.every((e) => e.item.price !== null)).toBe(true);
    const firstLocked = all.findIndex((e) => e.lock !== null);
    expect(firstLocked).toBeGreaterThan(0);
    expect(all.slice(0, firstLocked).every((e) => e.lock === null)).toBe(true);
    expect(all.slice(firstLocked).every((e) => e.lock !== null)).toBe(true);
    // locked ones are ordered by the tier that unlocks them
    const ranks = all
      .slice(firstLocked)
      .map((e) => ['cottage', 'house', 'villa', 'tower', 'skyscraper'].indexOf(e.lock!.tier));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('a locked item names the tier that unlocks it; a Villa owner can buy it', () => {
    const pool = item('poolTable'); // villa
    const asCottage = drawerEntries(catalogItems, view('cottage', 9999), {
      tab: 'shop',
      group: 'fun',
      query: 'pool table',
    });
    expect(asCottage[0]!.item.id).toBe(pool.id);
    expect(asCottage[0]!.lock).toEqual({ tier: 'villa', name: 'Villa' });
    expect(cannotBuyReason(asCottage[0]!)).toBe('Unlocks with the Villa');
    const asVilla = drawerEntries(catalogItems, view('villa', 9999), {
      tab: 'shop',
      group: 'fun',
      query: 'pool table',
    });
    expect(asVilla[0]!.lock).toBeNull();
    expect(cannotBuyReason(asVilla[0]!)).toBeNull();
  });

  it('shows how many more Beans an item needs', () => {
    const lamp = item('lampWall');
    const e = drawerEntries(catalogItems, view('cottage', lamp.price!.amount - 7), {
      tab: 'shop',
      group: 'lights',
      query: 'wall',
    })[0]!;
    expect(e.item.id).toBe('lampWall');
    expect(e.shortBy).toBe(7);
    expect(cannotBuyReason(e)).toBe('7 more Beans needed');
    expect(
      drawerEntries(catalogItems, view('cottage', 9999), {
        tab: 'shop',
        group: 'lights',
        query: 'wall',
      })[0]!.shortBy,
    ).toBe(0);
  });

  it('filters by category and by search (name or tag)', () => {
    const v = view('villa', 9999);
    const seating = drawerEntries(catalogItems, v, { tab: 'shop', group: 'seating', query: '' });
    expect(seating.every((e) => e.item.category === 'seating')).toBe(true);
    const work = drawerEntries(catalogItems, v, { tab: 'shop', group: 'work', query: '' });
    expect(work.every((e) => ['desk', 'table'].includes(e.item.category))).toBe(true);
    expect(
      drawerEntries(catalogItems, v, { tab: 'shop', group: 'all', query: 'SOFA' }).every(
        (e) => /sofa/i.test(e.item.name) || e.item.tags.some((t) => /sofa/i.test(t)),
      ),
    ).toBe(true);
    expect(
      drawerEntries(catalogItems, v, { tab: 'shop', group: 'all', query: 'zzzz-nothing' }),
    ).toEqual([]);
    const counts = groupCounts(catalogItems, v, 'shop', '');
    expect(Object.keys(counts)).toEqual(SHOP_GROUPS.map((g) => g.id));
    expect(counts.all).toBeGreaterThan(counts.seating!);
  });

  it('a paint you own is not offered twice, and a per-home limit says so', () => {
    const v = view('cottage', 9999, [], [{ uid: 'p1', itemId: 'wallLilac' }]);
    const paints = drawerEntries(catalogItems, v, { tab: 'shop', group: 'paint', query: '' });
    const lilac = paints.find((e) => e.item.id === 'wallLilac')!;
    expect(lilac.atLimit).toBe(true);
    expect(cannotBuyReason(lilac)).toBe('You own this paint');
    // the house's own colours and free starters count as owned too
    const own = bps.cottage.floors[0]!.rooms.map((r) => r.wallMat).find((m) =>
      paints.some((e) => e.item.id === m),
    )!;
    expect(paints.find((e) => e.item.id === own)?.atLimit).toBe(true);
    const mint = paints.find((e) => e.item.id === 'wallSky')!;
    expect(mint.atLimit).toBe(false);
    const full = view('villa', 9999, [], [{ uid: 'c1', itemId: 'basketballHoop' }]);
    const hoop = drawerEntries(catalogItems, full, {
      tab: 'shop',
      group: 'fun',
      query: 'hoop',
    })[0]!;
    expect(hoop.atLimit).toBe(true);
    expect(cannotBuyReason(hoop)).toBe('You have the most the house takes');
  });
});

describe('the Owned tab', () => {
  it('lists what is in the inventory, grouped by item with a count, and the paints you own', () => {
    const v = view(
      'cottage',
      50,
      [{ uid: 'placed1', itemId: 'desk' }],
      [
        { uid: 's1', itemId: 'loungeSofa' },
        { uid: 's2', itemId: 'loungeSofa' },
        { uid: 'w1', itemId: 'wallLilac' },
      ],
    );
    const owned = drawerEntries(catalogItems, v, { tab: 'owned', group: 'all', query: '' });
    const sofa = owned.find((e) => e.item.id === 'loungeSofa')!;
    expect(sofa.stored).toBe(2);
    expect(sofa.storedUids).toEqual(['s1', 's2']);
    expect(sofa.owned).toBe(2);
    expect(owned.some((e) => e.item.id === 'desk')).toBe(false); // placed, not in storage
    expect(owned.some((e) => e.item.id === 'wallLilac' && e.paint)).toBe(true);
    expect(owned.some((e) => e.item.id === 'wallCream' && e.paint)).toBe(true); // a free starter paint
    expect(owned.every((e) => e.stored > 0 || e.paint)).toBe(true);
  });

  it('counts placed and stored units together', () => {
    const v = view(
      'cottage',
      0,
      [
        { uid: 'a', itemId: 'desk' },
        { uid: 'b', itemId: 'desk' },
      ],
      [{ uid: 'c', itemId: 'desk' }],
    );
    const c = ownedCounts(v);
    expect(c.placed.get('desk')).toBe(2);
    expect(c.stored.get('desk')).toEqual(['c']);
    const e = drawerEntries(catalogItems, v, { tab: 'shop', group: 'work', query: 'desk' }).find(
      (x) => x.item.id === 'desk',
    )!;
    expect(e.owned).toBe(3);
  });
});

describe('buying: the confirm, funds, locks', () => {
  it('the confirm shows the price, the balance and what is left', () => {
    const lamp = item('lampRoundTable');
    const price = lamp.price!.amount;
    const c = confirmCopy(lamp, price + 400);
    expect(c.title).toBe(
      'Buy the round table lamp?'.replace('round table lamp', lamp.name.toLowerCase()),
    );
    expect(c.price).toBe(price);
    expect(c.after).toBe(400);
    expect(c.ok).toBe(true);
    expect(c.lines[0]).toContain(`Costs ${price}`);
    expect(c.lines[0]).toContain('400 would be left');
    expect(c.lines.join(' ')).toMatch(/straight into your hand/);
    if (lamp.comfort > 0) expect(c.lines.join(' ')).toContain(`Adds ${lamp.comfort} Comfort`);
  });

  it('a paint confirm says paint is never used up', () => {
    expect(confirmCopy(item('wallSky'), 1000).lines.join(' ')).toMatch(/never used up/);
  });

  it('insufficient Beans: not ok, and the message says exactly how many more', () => {
    const sofa = item('loungeDesignSofa');
    const price = sofa.price!.amount;
    const q = quote(sofa, price - 120);
    expect(q.ok).toBe(false);
    expect(q.shortBy).toBe(120);
    expect(q.after).toBe(0);
    expect(confirmCopy(sofa, price - 120).ok).toBe(false);
    expect(fundsMessage(sofa, price - 120)).toBe(
      `Not enough Beans yet: the ${sofa.name.toLowerCase()} needs 120 more. Beans come from finished work.`,
    );
    expect(buyFailureMessage('funds', sofa, price - 120)).toBe(fundsMessage(sofa, price - 120));
  });

  it('exactly enough is fine and leaves nothing', () => {
    const lamp = item('lampWall');
    const q = quote(lamp, lamp.price!.amount);
    expect(q).toMatchObject({ ok: true, after: 0, shortBy: 0 });
  });

  it('every refusal has a friendly sentence, and none blames the owner', () => {
    const pool = item('poolTable');
    expect(buyFailureMessage('locked', pool, 0)).toBe(
      `The ${pool.name.toLowerCase()} unlocks with the Villa.`,
    );
    expect(buyFailureMessage('limit', item('wallSky'), 0)).toMatch(/already own this paint/);
    expect(buyFailureMessage('limit', item('basketballHoop'), 0)).toMatch(/already has the most/);
    expect(buyFailureMessage('not_for_sale', pool, 0)).toMatch(/not for sale/);
    for (const code of ['unknown', 'bad_variant', 'unavailable'] as const)
      expect(buyFailureMessage(code, pool, 0)).toMatch(/nothing was spent/);
  });

  it('the toast after a purchase says what to do next', () => {
    expect(boughtToast(item('lampWall')).title).toBe(`Bought ${item('lampWall').name}`);
    expect(boughtToast(item('lampWall')).description).toMatch(/in your hand/);
    expect(boughtToast(item('wallSky')).description).toMatch(/paint tool/);
  });
});

describe('storage: owned and not placed', () => {
  it('groups what waits in storage by item, with counts, leaving out paint', () => {
    const tray = storageTray(catalogItems, [
      { uid: 'a', itemId: 'loungeSofaOttoman' },
      { uid: 'b', itemId: 'loungeSofaOttoman' },
      { uid: 'c', itemId: 'parkBench' },
      { uid: 'd', itemId: 'wallSky' },
      { uid: 'e', itemId: 'not-in-the-catalog' },
    ]);
    expect(tray.map((e) => [e.item.id, e.count])).toEqual([
      ['loungeSofaOttoman', 2],
      ['parkBench', 1],
    ]);
    expect(tray[0]!.uids).toEqual(['a', 'b']);
    expect(storageTray(catalogItems, [])).toEqual([]);
  });

  it('lists what was bought before what came free with a house', () => {
    const tray = storageTray(catalogItems, [
      { uid: 'a', itemId: 'loungeSofaOttoman', free: true },
      { uid: 'b', itemId: 'parkBench' },
      { uid: 'c', itemId: 'parkBench', free: true },
    ]);
    expect(tray.map((e) => [e.item.id, e.free])).toEqual([
      ['parkBench', false],
      ['loungeSofaOttoman', true],
    ]);
  });

  it('badges the cards of pieces that only go in some rooms', () => {
    expect(roomBadge(undefined)).toBeNull();
    expect(roomBadge(['yard'])).toBe('Outdoors');
    expect(roomBadge(['yard', 'pool'])).toBe('Outdoors');
    expect(roomBadge(['kitchen'])).toBe('Kitchen only');
    expect(roomBadge(['kitchen', 'living'])).toBe('Kitchen and more');
  });
});
