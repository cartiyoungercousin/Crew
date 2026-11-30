// The interior rules (shared/home/interiorRules.ts) over every house and every way of getting into
// it
import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, tierRank, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { interiorIssues, isInterior } from '@shared/home/interiorRules';
import { findPlacement } from '@shared/home/placement';
import { goodSpot } from '@shared/home/tidy';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { getKvJson, listItemRows, setItemPlacement, setKv, setKvJson } from '../storage/home';
import { arrangementKey, parseArrangement } from './houses';
import { HomeService, KV_TIDIED } from './HomeService';
import { buildStarter } from './starterLayout';
import { makeHome, realCatalog } from './testKit';

const bps = loadBlueprints();
const catalog = realCatalog();

function issues(
  items: readonly PlacedItem[],
  tier: TierId,
  expansions: readonly string[],
): string[] {
  const ctx = placementContextFor(bps[tier], expansions, catalog.lookup);
  return interiorIssues(items, ctx).map((i) => `${i.code} L${i.level} ${i.roomId}: ${i.detail}`);
}
const ofLayout = (l: HomeLayout): string[] =>
  issues(
    l.rooms.flatMap((r) => r.items),
    l.tier,
    l.expansions,
  );

describe('every house as it is furnished', () => {
  for (const tier of TIER_IDS) {
    it(`${tier}: nothing overlaps, blocks a way or stands loose`, () => {
      let n = 0;
      const { items } = buildStarter({ catalog, blueprint: bps[tier], newId: () => `u${n++}` });
      expect(items).toHaveLength(bps[tier].starter.length);
      expect(issues(items, tier, [])).toEqual([]);
    });

    it(`${tier}: no piece stands where the door of a room slot opens`, () => {
      const bp = bps[tier];
      const slots = bp.expansionSlots.map((s) => s.id);
      let n = 0;
      const { items } = buildStarter({ catalog, blueprint: bp, newId: () => `u${n++}` });
      const base = new Set(roomsOf(bp, []).map((r) => r.id));
      expect(
        issues(
          items.filter((i) => base.has(i.roomId)),
          tier,
          slots,
        ),
      ).toEqual([]);
    });
  }
});

describe('moving between houses', () => {
  it('every house stays in order: the climb, down to each house and back, and a profile without arrangements', () => {
    const rig = makeHome({
      agents: ['a', 'b', 'c'],
      starterTier: 'cabin',
      catalog,
      beans: 900_000,
    });
    const found: Record<string, string[]> = {};
    const note = (how: string): void => {
      const list = ofLayout(rig.home.getHome().layout);
      if (list.length > 0) found[how] = list;
    };
    const move = (t: TierId, how: string): void => {
      expect(rig.home.moveHouse(t).ok, `${how} ${t}`).toBe(true);
      note(`${how} ${t}`);
    };
    for (const t of TIER_IDS.slice(1)) {
      expect(rig.home.upgradeTier(t).ok, t).toBe(true);
      note(`climb ${t}`);
    }
    for (const t of [...TIER_IDS].reverse().slice(1)) move(t, 'down');
    for (const t of TIER_IDS.slice(1)) move(t, 'up');
    for (const t of ['estate', 'villa', 'cottage', 'cabin'] as const) {
      for (const k of TIER_IDS) setKvJson(rig.db, arrangementKey(k), null);
      move(t, 'without arrangements');
    }
    expect(found).toEqual({});
  }, 120_000);

  it('a fitted-out floor and a bought room are in order', () => {
    for (const tier of TIER_IDS) {
      const slots = bps[tier].expansionSlots;
      if (slots.length === 0) continue;
      const rig = makeHome({ agents: [], starterTier: tier, catalog, beans: 900_000 });
      for (const s of slots) rig.home.buyExpansion(s.id);
      const { layout } = rig.home.getHome();
      expect(layout.expansions.length, tier).toBeGreaterThan(0);
      expect(ofLayout(layout), tier).toEqual([]);
    }
  }, 60_000);
});

describe('nothing hides a window', () => {
  it('names a tall piece before a window and any piece before a glass door, and leaves low furniture alone', () => {
    const at = (tier: TierId, itemId: string, roomId: string, x: number, z: number, rot: number) =>
      issues([{ uid: 'p', itemId, roomId, x, z, rot, variant: null }], tier, []).filter((i) =>
        i.startsWith('window_blocked'),
      );
    // the Cottage's den: a window in the middle of the back wall (its sill at 0.9 m), a solid front
    // wall
    const den = roomsOf(bps.cottage).find((r) => r.id === 'den')!.rect;
    expect(at('cottage', 'bookcaseOpen', 'den', den.minX + 2, den.maxZ - 0.5, 180)).toHaveLength(1);
    expect(at('cottage', 'readingNook', 'den', den.minX + 2, den.maxZ - 1.25, 180)).toHaveLength(1);
    expect(at('cottage', 'cabinetTelevision', 'den', den.minX + 2, den.maxZ - 0.5, 180)).toEqual([
      expect.stringContaining('cabinetTelevision'),
    ]);
    expect(at('cottage', 'loungeSofa', 'den', den.minX + 2, den.maxZ - 0.5, 180)).toEqual([]);
    expect(at('cottage', 'readingNook', 'den', den.minX + 2, den.minZ + 1.25, 0)).toEqual([]);
    const villa = roomsOf(bps.villa).find((r) => r.id === 'den')!.rect;
    expect(at('villa', 'readingNook', 'den', villa.minX + 2, villa.maxZ - 1.25, 180)).toHaveLength(
      1,
    );
    expect(at('villa', 'loungeSofa', 'den', villa.minX + 2, villa.maxZ - 0.5, 180)).toHaveLength(1);
    const sky = roomsOf(bps.skyscraper).find((r) => r.id === 'living')!.rect;
    expect(at('skyscraper', 'loungeSofa', 'living', sky.minX + 0.5, sky.minZ + 3, 90)).toEqual([]);
    expect(
      at('skyscraper', 'bookcaseOpen', 'living', sky.minX + 0.5, sky.minZ + 3, 90),
    ).toHaveLength(1);
  });

  it('a home put in order before that moves its bookcases off the windows, and loses nothing', () => {
    const rig = makeHome({ agents: [], starterTier: 'cottage', catalog });
    const den = roomsOf(bps.cottage).find((r) => r.id === 'den')!.rect;
    const nook = listItemRows(rig.db).find((r) => r.itemId === 'readingNook')!;
    // (where the Cottage used to have it: its shelves over half of the back window)
    setItemPlacement(rig.db, nook.uid, {
      roomId: 'den',
      x: den.minX + 2.75,
      z: den.maxZ - 1.25,
      rot: 180,
      mountY: null,
      onUid: null,
    });
    const placed = listItemRows(rig.db).filter((r) => r.roomId !== null).length;
    setKv(rig.db, KV_TIDIED, '1');
    const home = new HomeService({ db: rig.db, ledger: rig.ledger, catalog });
    home.start();
    expect(ofLayout(home.getHome().layout)).toEqual([]);
    expect(listItemRows(rig.db).filter((r) => r.roomId !== null)).toHaveLength(placed);
  });
});

describe('an armchair has company', () => {
  it('names one that stands alone and leaves one with a lamp', () => {
    const r = roomsOf(bps.estate).find((q) => q.id === 'guest1')!.rect;
    const chair: PlacedItem = {
      uid: 'c',
      itemId: 'loungeChair',
      roomId: 'guest1',
      x: r.minX + 4,
      z: r.minZ + 5,
      rot: 0,
      variant: null,
    };
    const lamp = { ...chair, uid: 'l', itemId: 'lampRoundFloor', x: chair.x + 0.75 };
    expect(issues([chair], 'estate', [])).toEqual([expect.stringContaining('lone_seat')]);
    expect(issues([chair, lamp], 'estate', [])).toEqual([]);
  });
});

describe('a home furnished before the rules', () => {
  it('is put in order once at the start: nothing is lost, and what the owner does later is left alone', () => {
    const rig = makeHome({ agents: [], starterTier: 'cottage', catalog });
    const rows = listItemRows(rig.db);
    const chair = rows.find((r) => r.itemId === 'chairCushion' && r.roomId !== null);
    if (!chair) throw new Error('the cottage has a dining chair');
    // a dining chair left alone in the living room
    const loose = (): void =>
      setItemPlacement(rig.db, chair.uid, {
        roomId: 'living',
        x: 10,
        z: 12,
        rot: 0,
        mountY: null,
        onUid: null,
      });
    loose();
    expect(ofLayout(rig.home.getHome().layout)).not.toEqual([]);
    rig.db.run('DELETE FROM home_kv WHERE key = ?', [KV_TIDIED]);
    const again = (): HomeService => {
      const home = new HomeService({ db: rig.db, ledger: rig.ledger, catalog });
      home.start();
      return home;
    };
    expect(ofLayout(again().getHome().layout)).toEqual([]);
    expect(listItemRows(rig.db)).toHaveLength(rows.length);
    loose();
    expect(ofLayout(again().getHome().layout)).not.toEqual([]);
  });
});

describe('a house reached by climbing is furnished as it was designed', () => {
  it('sets move in whole: sofa, table and rug stay together, cinemas and arcades have all their pieces', () => {
    const rig = makeHome({ agents: ['a'], starterTier: 'cabin', catalog, beans: 900_000 });
    const rooms = (id: string): PlacedItem[] =>
      rig.home.getHome().layout.rooms.find((r) => r.roomId === id)?.items ?? [];
    for (const tier of TIER_IDS.slice(1)) {
      expect(rig.home.upgradeTier(tier), tier).toMatchObject({ ok: true });
      const sofa = rooms('living').find((i) => i.itemId === 'loungeSofa');
      const table = rooms('living').find((i) => i.itemId === 'tableCoffee');
      if (sofa && table)
        expect(Math.hypot(sofa.x - table.x, sofa.z - table.z), tier).toBeLessThan(2);
      for (const id of ['cinema', 'arcade']) {
        const count = (list: readonly { itemId: string }[]): Record<string, number> => {
          const n: Record<string, number> = {};
          for (const i of list) n[i.itemId] = (n[i.itemId] ?? 0) + 1;
          return n;
        };
        // (a corner plant is a nicety, not part of the set)
        const design = bps[tier].starter.filter(
          (s) => s.roomId === id && s.itemId !== 'pottedPlant',
        );
        expect(count(rooms(id)), `${tier} ${id}`).toMatchObject(count(design));
      }
    }
  }, 30_000);
});

describe('the rooms wear the design of the house they are in (refit.ts)', () => {
  const kinds = (list: readonly { itemId: string }[]): string[] => list.map((i) => i.itemId).sort();
  type Rig = ReturnType<typeof makeHome>;
  const roomItems = (rig: Rig, id: string): PlacedItem[] =>
    rig.home.getHome().layout.rooms.find((r) => r.roomId === id)?.items ?? [];
  const designedRooms = (tier: TierId): string[] =>
    roomsOf(bps[tier])
      .filter((r) => isInterior(r) && bps[tier].starter.some((s) => s.roomId === r.id))
      .map((r) => r.id);
  const expectDesign = (rig: Rig, tier: TierId, how: string): void => {
    for (const id of designedRooms(tier))
      expect(kinds(roomItems(rig, id)), `${how} ${tier} ${id}`).toEqual(
        kinds(bps[tier].starter.filter((s) => s.roomId === id)),
      );
  };

  it('every step of the climb, and every house the owner moves back to', () => {
    const rig = makeHome({ agents: ['a'], starterTier: 'cabin', catalog, beans: 900_000 });
    for (const t of TIER_IDS.slice(1)) {
      expect(rig.home.upgradeTier(t).ok, t).toBe(true);
      expectDesign(rig, t, 'climb');
    }
    for (const t of [...TIER_IDS].reverse().slice(1)) {
      expect(rig.home.moveHouse(t).ok, t).toBe(true);
      expectDesign(rig, t, 'down');
    }
  }, 60_000);

  it('a castle saved in the furniture of the houses before it is refitted once; its bought pieces, pins and old pieces are kept', () => {
    const rig = makeHome({ agents: ['a', 'b'], starterTier: 'cabin', catalog, beans: 900_000 });
    for (const t of TIER_IDS.slice(1)) expect(rig.home.upgradeTier(t).ok, t).toBe(true);
    // (as an older version left it
    const rooms = designedRooms('castle');
    const rows = listItemRows(rig.db).filter((r) => r.roomId && rooms.includes(r.roomId));
    rows.forEach((r, i) => {
      if (i % 2 === 0) setItemPlacement(rig.db, r.uid, null);
    });
    const got = rig.home.buyItem({ itemId: 'jukebox' });
    if (!got.ok) throw new Error(got.code);
    const room = roomsOf(bps.castle).find((r) => r.id === rooms[0])!;
    setItemPlacement(rig.db, got.uid, {
      roomId: room.id,
      x: (room.rect.minX + room.rect.maxX) / 2,
      z: (room.rect.minZ + room.rect.maxZ) / 2,
      rot: 0,
      mountY: null,
      onUid: null,
    });
    const owned = listItemRows(rig.db).map((r) => r.uid);
    setKv(rig.db, KV_TIDIED, '3');
    const t0 = performance.now();
    rig.home.start();
    expect(performance.now() - t0).toBeLessThan(15_000);
    const now = new Map(listItemRows(rig.db).map((r) => [r.uid, r]));
    for (const uid of owned) expect(now.has(uid), uid).toBe(true);
    expect(now.get(got.uid)?.roomId).not.toBeNull();
    expect(ofLayout(rig.home.getHome().layout)).toEqual([]);
    for (const id of rooms) {
      const want = bps.castle.starter.filter((s) => s.roomId === id).length;
      const have = roomItems(rig, id).filter((i) => i.uid !== got.uid).length;
      // (a free piece or two may have made way for the jukebox)
      expect(have, id).toBeGreaterThanOrEqual(want - 2);
    }
    // once: what the user rearranges after that stays put
    const revision = JSON.stringify(rig.home.getHome().layout);
    rig.home.start();
    expect(JSON.stringify(rig.home.getHome().layout)).toBe(revision);
  }, 60_000);

  it('everything the owner bought and placed is still in the house after each step up', () => {
    const rig = makeHome({ agents: [], starterTier: 'cabin', catalog, beans: 900_000 });
    const lost: string[] = [];
    const bought: { uid: string; itemId: string }[] = [];
    const place = (itemId: string): void => {
      const got = rig.home.buyItem({ itemId });
      if (!got.ok) throw new Error(`${itemId}: ${got.code}`);
      const l = rig.home.getHome().layout;
      const ctx = placementContextFor(bps[l.tier], l.expansions, catalog.lookup);
      const items = l.rooms.flatMap((r) => r.items);
      for (const r of roomsOf(bps[l.tier], l.expansions).filter(isInterior)) {
        const at: PlacedItem = {
          uid: got.uid,
          itemId,
          roomId: r.id,
          x: (r.rect.minX + r.rect.maxX) / 2,
          z: (r.rect.minZ + r.rect.maxZ) / 2,
          rot: 0,
          variant: null,
        };
        const spot = goodSpot(at, items, ctx);
        if (!spot) continue;
        setItemPlacement(rig.db, got.uid, { ...spot, mountY: null, onUid: null });
        bought.push({ uid: got.uid, itemId });
        return;
      }
    };
    for (const t of TIER_IDS.slice(1)) {
      place(['fireplace', 'wardrobe', 'bookcaseOpen', 'loungeSofa'][tierRank(t) % 4]!);
      expect(rig.home.upgradeTier(t).ok, t).toBe(true);
      const rows = new Map(listItemRows(rig.db).map((r) => [r.uid, r]));
      for (const b of bought) if (rows.get(b.uid)?.roomId == null) lost.push(`${t} ${b.itemId}`);
    }
    expect(bought.length).toBeGreaterThan(4);
    expect(lost).toEqual([]);
  }, 60_000);
});

describe('what the owner bought, left standing about by an older version', () => {
  const SHOP = ['fireplace', 'bookcaseOpen', 'jukebox', 'pottedPlant', 'desk', 'wardrobe'];
  type Rig = ReturnType<typeof makeHome>;
  const scatter = (rig: Rig): string[] => {
    const l = rig.home.getHome().layout;
    const ctx = placementContextFor(bps[l.tier], l.expansions, catalog.lookup);
    const items = l.rooms.flatMap((r) => r.items);
    const rooms = roomsOf(bps[l.tier], l.expansions).filter((r) =>
      ['living', 'lounge', 'work', 'office', 'bedroom'].includes(r.kind),
    );
    const uids: string[] = [];
    SHOP.forEach((itemId, i) => {
      const got = rig.home.buyItem({ itemId });
      if (!got.ok) throw new Error(`${itemId}: ${got.code}`);
      for (let k = 0; k < rooms.length; k++) {
        const r = rooms[(i + k) % rooms.length]!;
        const at = findPlacement(
          {
            uid: got.uid,
            itemId,
            roomId: r.id,
            x: (r.rect.minX + r.rect.maxX) / 2,
            z: (r.rect.minZ + r.rect.maxZ) / 2,
            rot: 90 * (i % 4),
            variant: null,
          },
          items,
          ctx,
          { maxRadius: 2 },
        );
        if (!at) continue;
        items.push(at);
        setItemPlacement(rig.db, got.uid, { ...at, mountY: null, onUid: null });
        uids.push(got.uid);
        break;
      }
    });
    return uids;
  };
  const boughtAway = (rig: Rig, uids: string[]): string[] =>
    listItemRows(rig.db)
      .filter((r) => uids.includes(r.uid) && r.roomId === null)
      .map((r) => r.itemId);
  const reopen = (rig: Rig): HomeService => {
    const home = new HomeService({ db: rig.db, ledger: rig.ledger, catalog });
    home.start();
    return home;
  };

  for (const tier of TIER_IDS.filter((t) => t !== 'cabin'))
    it(`${tier}: a saved home is put in order at the next start, bought pieces too, and they stay in the house`, () => {
      const rig = makeHome({ agents: [], starterTier: tier, catalog, beans: 900_000 });
      // (the shop opens with the newest house: the Cottage gets its fireplace once the Family House
      // is owned)
      if (tier === 'cottage') {
        expect(rig.home.upgradeTier('house').ok).toBe(true);
        expect(rig.home.moveHouse(tier).ok).toBe(true);
      }
      const uids = scatter(rig);
      expect(ofLayout(rig.home.getHome().layout)).not.toEqual([]);
      setKv(rig.db, KV_TIDIED, '2'); // (0.1.13 before this: everything but what was bought)
      const home = reopen(rig);
      expect(ofLayout(home.getHome().layout)).toEqual([]);
      expect(boughtAway(rig, uids)).toEqual([]);
    }, 60_000);

  it('comes along to every other house against a wall, not where it stood, and a house kept by older rules opens in order', () => {
    const rig = makeHome({ agents: [], starterTier: 'cottage', catalog, beans: 900_000 });
    const found: Record<string, string[]> = {};
    for (const t of ['house', 'villa', 'tower', 'skyscraper', 'estate', 'castle'] as const) {
      if (t !== 'house') scatter(rig);
      expect(rig.home.upgradeTier(t).ok, t).toBe(true);
      const list = ofLayout(rig.home.getHome().layout);
      if (list.length > 0) found[`climb ${t}`] = list;
    }
    for (const t of ['villa', 'castle', 'cottage'] as const) {
      // (the house as an older version kept it: its bought pieces in the middle of its rooms)
      const kept = parseArrangement(getKvJson(rig.db, arrangementKey(t), null));
      expect(kept, t).not.toBeNull();
      setKvJson(rig.db, arrangementKey(t), { ...kept, tidy: 1 });
      expect(rig.home.moveHouse(t).ok, t).toBe(true);
      const list = ofLayout(rig.home.getHome().layout);
      if (list.length > 0) found[`back to ${t}`] = list;
    }
    expect(found).toEqual({});
  }, 120_000);

  it('stays where the owner puts it afterwards', () => {
    const rig = makeHome({ agents: [], starterTier: 'villa', catalog, beans: 900_000 });
    const uids = scatter(rig);
    const where = (home: HomeService): string =>
      JSON.stringify(
        home
          .getHome()
          .layout.rooms.flatMap((r) => r.items)
          .filter((i) => uids.includes(i.uid))
          .map((i) => [i.uid, i.x, i.z, i.rot]),
      );
    const before = where(rig.home); // (this home was put in order when it was made)
    expect(where(reopen(rig))).toBe(before);
  });
});
