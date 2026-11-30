// Moving between the houses the user owns

import { describe, expect, it } from 'vitest';
import { STARTER_TIER, TIER_IDS, type TierId } from '@shared/home/blueprint';
import type { LedgerEntry } from '@shared/home/economy';
import { validateLayout, type PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { checkStackReachability } from '@shared/nav/multiFloor';
import { seatsOf } from '@shared/home/catalog';
import { allLedger, getKv, listItemRows, listPinRows, setKv } from '../storage/home';
import {
  arrangementKey,
  composeHouse,
  makeArrangement,
  ownedSlots,
  ownedTiers,
  parseArrangement,
  pieceInTheWay,
} from './houses';
import { loadBlueprints } from '@shared/home/blueprints';
import { roomsOf } from '@shared/home/blueprint';
import type { HomeLayout } from '@shared/home/layout';
import { HomeService } from './HomeService';
import { giveBeans, makeHome, realCatalog, seqIds, type HomeRig } from './testKit';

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

const placed = (rig: HomeRig): PlacedItem[] =>
  rig.home.getHome().layout.rooms.flatMap((r) => r.items);
const seats = (rig: HomeRig): number =>
  placed(rig).reduce((n, it) => n + seatsOf(rig.catalog.lookup(it.itemId)), 0);
// Where each piece stands, in a form that compares.
const where = (items: readonly PlacedItem[]): string[] =>
  items.map((i) => `${i.uid}@${i.roomId}:${i.x},${i.z},${i.rot},${i.on ?? ''}`).sort();
const money = (rig: HomeRig) => ({ wallet: rig.ledger.wallet(), rows: allLedger(rig.db).length });

function climbed(top: TierId, agents = ['a', 'b']): HomeRig {
  const rig = makeHome({
    agents,
    starterTier: STARTER_TIER,
    catalog: realCatalog(),
    beans: 400_000,
  });
  for (const t of TIER_IDS.slice(1, TIER_IDS.indexOf(top) + 1))
    expect(rig.home.upgradeTier(t), t).toMatchObject({ ok: true });
  return rig;
}

describe('the houses the owner owns', () => {
  it('lists the starter, every tier bought and the newest, the current one marked', () => {
    const rig = climbed('house');
    expect(rig.home.getHome().houses).toEqual([
      { tier: 'cabin', name: 'Garden Cabin', current: false, newest: false },
      { tier: 'cottage', name: 'Cottage', current: false, newest: false },
      { tier: 'house', name: 'Family House', current: true, newest: true },
    ]);
  });

  it('a fresh home owns just its starter house', () => {
    const rig = makeHome({ agents: ['a'] });
    expect(rig.home.getHome().houses).toEqual([
      { tier: 'cottage', name: 'Cottage', current: true, newest: true },
    ]);
  });
});

describe('moving house', () => {
  it('goes down and back up for free: the wallet and the ledger never move', () => {
    const rig = climbed('house');
    const before = money(rig);
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    expect(rig.home.getHome().tier).toBe('cabin');
    expectHealthy(rig);
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    expectHealthy(rig);
    expect(rig.home.moveHouse('house')).toMatchObject({ ok: true });
    expect(rig.home.getHome().tier).toBe('house');
    expectHealthy(rig);
    expect(money(rig)).toEqual(before);
    const ledger = allLedger(rig.db);
    expect(ledger.filter((e) => e.reason === 'tier_upgrade')).toHaveLength(2);
  });

  it('refuses a house the owner does not own, an unknown tier and the house they live in, and changes nothing', () => {
    const rig = climbed('cottage');
    const before = { money: money(rig), view: rig.home.getHome() };
    expect(rig.home.moveHouse('villa')).toEqual({ ok: false, code: 'not_owned' });
    expect(rig.home.moveHouse('castle')).toEqual({ ok: false, code: 'not_owned' });
    expect(rig.home.moveHouse('mansion')).toEqual({ ok: false, code: 'unknown' });
    expect(rig.home.moveHouse(42)).toEqual({ ok: false, code: 'unknown' });
    expect(rig.home.moveHouse(null)).toEqual({ ok: false, code: 'unknown' });
    expect(rig.home.moveHouse('cottage')).toEqual({ ok: false, code: 'here' });
    expect(money(rig)).toEqual(before.money);
    expect(rig.home.getHome().layout).toEqual(before.view.layout);
  });

  it('nothing is lost: every owned piece is still owned after any number of moves', () => {
    const rig = climbed('house');
    const owned = listItemRows(rig.db)
      .map((r) => r.uid)
      .sort();
    for (const t of ['cabin', 'house', 'cottage', 'cabin', 'house'] as const)
      expect(rig.home.moveHouse(t), t).toMatchObject({ ok: true });
    expect(
      listItemRows(rig.db)
        .map((r) => r.uid)
        .sort(),
    ).toEqual(owned);
  });

  it('each house comes back the way the owner left it: furniture, paint, room names and work spots', () => {
    const rig = climbed('house');
    const houseLayout = rig.home.getHome().layout;
    const desk = placed(rig).find((i) => seatsOf(rig.catalog.lookup(i.itemId)) > 0)!;
    expect(rig.home.pinWorkSpot('a', desk.uid)).toEqual({ ok: true });
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    // dress the Cottage: nudge a piece, rename a room, pin an agent to a desk of the Cottage
    const view = rig.home.getHome();
    const rooms = structuredClone(view.layout.rooms);
    const room = rooms.find((r) => r.items.some((i) => !i.on))!;
    const piece = room.items.find(
      (i) => !i.on && rig.catalog.lookup(i.itemId)?.placeOn !== 'wall',
    )!;
    let saved = false;
    for (const dx of [0.25, -0.25, 0.5, -0.5]) {
      const trial = structuredClone(rooms);
      const p = trial.flatMap((r) => r.items).find((i) => i.uid === piece.uid)!;
      p.x += dx;
      const res = rig.home.saveLayout({
        revision: rig.home.getHome().layout.revision,
        rooms: trial,
        roomNames: { [room.roomId]: 'The Snug' },
      });
      if (res.ok) {
        saved = true;
        break;
      }
    }
    expect(saved).toBe(true);
    const cottageDesk = placed(rig).find(
      (i) => seatsOf(rig.catalog.lookup(i.itemId)) > 0 && i.uid !== desk.uid,
    )!;
    expect(rig.home.pinWorkSpot('b', cottageDesk.uid)).toEqual({ ok: true });
    const cottage = rig.home.getHome();

    // up to the House: exactly as it was left
    expect(rig.home.moveHouse('house')).toMatchObject({ ok: true });
    const house = rig.home.getHome();
    expect(where(house.layout.rooms.flatMap((r) => r.items))).toEqual(
      where(houseLayout.rooms.flatMap((r) => r.items)),
    );
    expect(house.layout.roomNames).toEqual(houseLayout.roomNames);
    expect(house.pins.a).toBe(desk.uid);
    expectHealthy(rig);

    // and down to the Cottage again: the nudge, the room name and both pins are back
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    const again = rig.home.getHome();
    expect(where(again.layout.rooms.flatMap((r) => r.items))).toEqual(
      where(cottage.layout.rooms.flatMap((r) => r.items)),
    );
    expect(again.layout.roomNames).toEqual({ [room.roomId]: 'The Snug' });
    expect(again.layout.rooms.map((r) => [r.roomId, r.floorMat, r.wallMat])).toEqual(
      cottage.layout.rooms.map((r) => [r.roomId, r.floorMat, r.wallMat]),
    );
    expect(again.pins).toEqual(cottage.pins);
    expectHealthy(rig);
  });

  it('a piece bought while living elsewhere comes along, and only that piece', () => {
    const rig = climbed('house');
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    rig.clock.tick(5_000);
    // buy a small floor piece and put it down in the Cottage
    const item = rig.catalog.lookup('bookPile')!; // a small floor piece (25 Beans)
    expect(item).toBeDefined();
    const bought = rig.home.buyItem({ itemId: item.id });
    expect(bought).toMatchObject({ ok: true });
    const uid = (bought as { uid: string }).uid;
    const view = rig.home.getHome();
    const rooms = structuredClone(view.layout.rooms);
    const ctx = placementContextFor(view.blueprint, view.layout.expansions, rig.catalog.lookup);
    let put = false;
    for (const room of rooms) {
      const r = ctx.rooms.find((x) => x.id === room.roomId)!;
      for (let x = r.rect.minX + 0.75; x < r.rect.maxX - 0.5 && !put; x += 0.25)
        for (let z = r.rect.minZ + 0.75; z < r.rect.maxZ - 0.5 && !put; z += 0.25) {
          const trial = structuredClone(rooms);
          trial
            .find((t) => t.roomId === room.roomId)!
            .items.push({ uid, itemId: item.id, roomId: room.roomId, x, z, rot: 0, variant: null });
          if (rig.home.saveLayout({ revision: view.layout.revision, rooms: trial }).ok) put = true;
        }
      if (put) break;
    }
    expect(put).toBe(true);
    const cottageDressed = where(placed(rig)); // (the Cottage, with the new piece)
    const r = rig.home.moveHouse('house');
    // only the new piece comes along: the House is otherwise as it was left
    expect(r).toMatchObject({ ok: true, carried: 1 });
    expect(placed(rig).some((i) => i.uid === uid)).toBe(true);
    expectHealthy(rig);
    // back in the Cottage, the piece stands where the user put it there: each house remembers its
    // own dressing
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true, carried: 0 });
    expect(where(placed(rig))).toEqual(cottageDressed);
  });

  it('every seat and spot stays reachable in each house of the whole ladder, down and back up', () => {
    const rig = climbed('castle', ['a', 'b', 'c']);
    const castleSeats = seats(rig);
    const ladder = rig.home.getHome().houses.map((h) => h.tier);
    expect(ladder).toEqual([...TIER_IDS]);
    for (const t of [...ladder].reverse().slice(1)) {
      expect(rig.home.moveHouse(t), t).toMatchObject({ ok: true });
      expectHealthy(rig);
      expect(seats(rig), t).toBeGreaterThanOrEqual(8);
    }
    expect(rig.home.moveHouse('castle')).toMatchObject({ ok: true });
    expectHealthy(rig);
    expect(seats(rig)).toBe(castleSeats);
  }, 120_000);
});

describe('buying while living in an older house', () => {
  it('the next tier is bought from the newest house, moves the owner in and charges once', () => {
    const rig = climbed('house');
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    const view = rig.home.getHome();
    expect(view.nextTiers[0]).toMatchObject({ tier: 'villa', isNext: true });
    const beans = rig.ledger.wallet().beans;
    expect(rig.home.upgradeTier('house')).toEqual({ ok: false, code: 'owned' });
    expect(rig.home.upgradeTier('cottage')).toEqual({ ok: false, code: 'owned' });
    expect(rig.home.upgradeTier('cabin')).toEqual({ ok: false, code: 'owned' });
    expect(rig.home.upgradeTier('tower')).toEqual({ ok: false, code: 'not_next' });
    expect(rig.ledger.wallet().beans).toBe(beans);
    expect(rig.home.upgradeTier('villa')).toMatchObject({ ok: true });
    expect(rig.ledger.wallet().beans).toBe(beans - 5000);
    const after = rig.home.getHome();
    expect(after.tier).toBe('villa');
    expect(after.houses.map((h) => h.tier)).toEqual(['cabin', 'cottage', 'house', 'villa']);
    expectHealthy(rig);
    // the Cottage still remembers itself
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true });
    expectHealthy(rig);
    expect(rig.ledger.wallet().beans).toBe(beans - 5000);
  });

  it('a room bought in one house is never charged again in another that has the same slot', () => {
    const rig = makeHome({
      agents: ['a'],
      starterTier: STARTER_TIER,
      catalog: realCatalog(),
      beans: 2000,
    });
    expect(rig.home.buyExpansion('nook')).toMatchObject({ ok: true });
    expect(rig.home.upgradeTier('cottage')).toMatchObject({ ok: true });
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    expect(rig.home.getHome().layout.expansions).toEqual(['nook']);
    const beans = rig.ledger.wallet().beans;
    expect(rig.home.buyExpansion('nook')).toEqual({ ok: false, code: 'owned' });
    expect(rig.ledger.wallet().beans).toBe(beans);
    expectHealthy(rig);
  });

  it('the shop unlocks by the newest house owned', () => {
    const rig = climbed('villa');
    giveBeans(rig.ledger, 50_000);
    const item = rig.catalog.items.find(
      (i) => i.tierUnlock === 'villa' && i.price !== null && i.price.currency === 'beans',
    );
    expect(item).toBeDefined();
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    expect(rig.home.buyItem({ itemId: item!.id })).toMatchObject({ ok: true });
  });
});

describe('friends see the house the owner lives in', () => {
  it('the snapshot is of the current house', () => {
    const rig = climbed('house');
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    const out = rig.home.exportSnapshot({ includeNames: false });
    expect(out.ok && out.snapshot.tier).toBe('cabin');
    expect(rig.home.moveHouse('house')).toMatchObject({ ok: true });
    const back = rig.home.exportSnapshot({ includeNames: false });
    expect(back.ok && back.snapshot.tier).toBe('house');
  });
});

describe('profiles made before houses were remembered', () => {
  it('load unchanged, and moving down carries the house over the way an upgrade does', () => {
    const rig = makeHome({ agents: ['a', 'b'], beans: 1500 });
    expect(rig.home.upgradeTier('house')).toMatchObject({ ok: true });
    // an older build kept no arrangement for the Cottage
    rig.db.run('DELETE FROM home_kv WHERE key = ?', [arrangementKey('cottage')]);
    const before = rig.home.getHome();
    const second = new HomeService({
      db: rig.db,
      ledger: rig.ledger,
      catalog: rig.catalog,
      newId: seqIds('again'),
    });
    second.start();
    const view = second.getHome();
    expect(view.layout).toEqual(before.layout);
    expect(view.houses.map((h) => [h.tier, h.current])).toEqual([
      ['cottage', false],
      ['house', true],
    ]);
    const owned = listItemRows(rig.db).length;
    const m = second.moveHouse('cottage');
    expect(m).toMatchObject({ ok: true });
    expect(second.getHome().tier).toBe('cottage');
    expect(listItemRows(rig.db).length).toBe(owned);
    const after = second.getHome();
    const ctx = placementContextFor(after.blueprint, after.layout.expansions, rig.catalog.lookup);
    expect(validateLayout(after.layout, ctx).ok).toBe(true);
    expect(
      checkStackReachability(
        after.blueprint,
        after.layout.expansions,
        after.layout,
        rig.catalog.lookup,
      ).ok,
    ).toBe(true);
    expect(second.moveHouse('house')).toMatchObject({ ok: true });
    expect(where(second.getHome().layout.rooms.flatMap((r) => r.items))).toEqual(
      where(before.layout.rooms.flatMap((r) => r.items)),
    );
    expect(listPinRows(rig.db).length).toBeLessThanOrEqual(2);
  });

  it('a stored arrangement that is not readable is no arrangement (the house is carried over instead)', () => {
    const rig = climbed('cottage');
    setKv(rig.db, arrangementKey('cabin'), '{"v":1,"savedAt":"soon"}');
    expect(parseArrangement(JSON.parse(getKv(rig.db, arrangementKey('cabin'))!))).toBeNull();
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    expectHealthy(rig);
  });
});

describe('ownedTiers and ownedSlots (from the ledger)', () => {
  const row = (id: string, reason: string, sourceKey: string, amount: number): LedgerEntry =>
    ({
      id,
      ts: 1,
      day: '2026-12-01',
      agentId: null,
      currency: 'beans',
      amount,
      reason,
      sourceKey,
      sourceIds: [],
      breakdown: [],
    }) as unknown as LedgerEntry;

  it('runs from the house below the first tier bought to the newest', () => {
    expect(ownedTiers('cabin', [])).toEqual(['cabin']);
    expect(ownedTiers('cottage', [row('1', 'tier_upgrade', 'tier_upgrade:house', -1500)])).toEqual([
      'cottage',
      'house',
    ]);
    expect(
      ownedTiers('cabin', [
        row('1', 'tier_upgrade', 'tier_upgrade:cottage', -400),
        row('2', 'tier_upgrade', 'tier_upgrade:house', -1500),
      ]),
    ).toEqual(['cabin', 'cottage', 'house']);
  });

  it('ignores the refunded spends of the old v1 house and tiers that are not tiers', () => {
    const rows = [
      row('e2', 'tier_upgrade', 'tier_upgrade:villa', -1500),
      row('e3', 'tier_upgrade', 'tier_upgrade:office', -4000),
      row('r1', 'refund', 'refund:house-v2:e2', 1500),
      row('e4', 'room_expansion', 'room_expansion:nook', -800),
      row('r2', 'refund', 'refund:house-v2:e4', 800),
      row('e5', 'room_expansion', 'room_expansion:sunroom', -900),
    ];
    expect(ownedTiers('cottage', rows)).toEqual(['cottage']);
    expect([...ownedSlots(rows)]).toEqual(['sunroom']);
  });
});

describe('composeHouse paint', () => {
  it('a room the house did not have when the owner left it takes the old house paint, as an upgrade does', () => {
    const bps = loadBlueprints();
    const catalog = realCatalog().lookup;
    const paintOf = (tier: 'cabin' | 'cottage', expansions: string[], mat: string) =>
      roomsOf(bps[tier], expansions).map((r) => ({
        roomId: r.id,
        floorMat: mat,
        wallMat: mat,
        items: [],
      }));
    // the Cabin was left without the Nook; the Nook was bought (and painted) in the Cottage
    const from: HomeLayout = {
      schema: 2,
      tier: 'cottage',
      expansions: ['nook'],
      revision: 3,
      rooms: paintOf('cottage', ['nook'], 'floorOak'),
    };
    const saved = makeArrangement(
      {
        schema: 2,
        tier: 'cabin',
        expansions: [],
        revision: 1,
        rooms: paintOf('cabin', [], 'floorPine'),
      },
      {},
      10,
    );
    const next = composeHouse({
      from,
      fromBp: bps.cottage,
      toBp: bps.cabin,
      saved,
      expansions: ['nook'],
      owned: new Map(),
      catalog,
    });
    const mats = new Map(next.layout.rooms.map((r) => [r.roomId, r.floorMat]));
    expect(mats.get('nook')).toBe('floorOak'); // not in the Cabin's arrangement: the Cottage's paint
    for (const r of saved.rooms) expect(mats.get(r.roomId)).toBe('floorPine'); // the Cabin's own rooms keep theirs
  });
});

describe('what is taken out of the way', () => {
  const lookup = realCatalog().lookup;
  const piece = (
    uid: string,
    itemId: string,
    roomId: string,
    x: number,
    z: number,
  ): PlacedItem => ({
    uid,
    itemId,
    roomId,
    x,
    z,
    rot: 0,
    variant: null,
  });

  it('in the biggest house the piece in a doorway is named, however many pieces there are', () => {
    const bp = loadBlueprints().castle;
    const starter = bp.starter.map((s) => ({
      ...piece(s.key, s.itemId, s.roomId, s.x, s.z),
      rot: s.rot,
    }));
    expect(starter.length).toBeGreaterThan(800);
    // the door between the dining room and the arcade, on the first floor
    const items = [...starter, piece('in-the-door', 'councilTable', 'dining', 18.8, 13.5)];
    const r = checkStackReachability(
      bp,
      [],
      {
        schema: 2,
        tier: 'castle',
        expansions: [],
        revision: 0,
        rooms: roomsOf(bp).map((room) => ({
          roomId: room.id,
          floorMat: null,
          wallMat: null,
          items: items.filter((i) => i.roomId === room.id),
        })),
      },
      lookup,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const door = r.unreachable.find((u) => u.ref === 'dining-arcade');
    expect(door?.blockers).toContain('in-the-door');
    expect(door?.nearby[0]).toBe('in-the-door');
  }, 60_000);

  it('the one to blame goes first, then what came along and stands nearest, a car or a bike last', () => {
    const items = [
      piece('own', 'loungeSofa', 'living', 5, 40),
      piece('sofa', 'loungeSofa', 'living', 8, 40),
      piece('chair', 'loungeChair', 'living', 9, 40),
      piece('moped', 'moped', 'frontyard', 9, 4),
      piece('car', 'carSedan', 'garage', 15, 42),
    ];
    const carried = new Set(['sofa', 'chair', 'moped', 'car']);
    const cut = (blockers: string[], nearby: string[]) => [{ blockers, nearby }];
    expect(pieceInTheWay(cut(['own', 'chair'], []), items, carried, lookup)).toBe('chair');
    expect(pieceInTheWay(cut(['own'], ['sofa']), items, carried, lookup)).toBe('own');
    expect(pieceInTheWay(cut([], ['car', 'own', 'sofa', 'chair']), items, carried, lookup)).toBe(
      'sofa',
    );
    // nobody is near: still not the car, though it came last
    expect(pieceInTheWay(cut([], []), items, carried, lookup)).toBe('chair');
    expect(pieceInTheWay(cut([], ['own']), items, new Set(['car']), lookup)).toBe('car');
    expect(pieceInTheWay(cut([], ['own']), items, new Set(), lookup)).toBeUndefined();
  });
});
