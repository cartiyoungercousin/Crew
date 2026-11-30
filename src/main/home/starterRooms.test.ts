import { describe, expect, it } from 'vitest';
import { roomsOf, type BlueprintRoom, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { seatsOf } from '@shared/home/catalog';
import { rectsOverlap } from '@shared/home/geometry';
import {
  CHAIRS,
  RoomFloor,
  WALL_BACKED,
  backGap,
  edgeDistance,
  frontOf,
  interiorIssues,
  interiorPieces,
  isInterior,
  snugShift,
} from '@shared/home/interiorRules';
import type { HomeLayout, PlacedItem, PlacementContext } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { getKvJson, listItemRows, setItemPlacement, setKv, setKvJson } from '../storage/home';
import { HomeService, KV_TIDIED } from './HomeService';
import { arrangementKey } from './houses';
import { boardObstacles, boardPlacement } from '../../renderer/house/board/boardPlacement';
import { makeHome, realCatalog } from './testKit';

const bps = loadBlueprints();
const catalog = realCatalog();
const STARTERS = ['cabin', 'cottage', 'house'] as const;
type Rig = ReturnType<typeof makeHome>;
type Piece = ReturnType<typeof interiorPieces>[number];

const itemsOf = (l: HomeLayout): PlacedItem[] => l.rooms.flatMap((r) => r.items);
const SOFA = /^(loungeSofa|loungeDesignSofa)$/;
const FOCUS = /^(fireplace|cabinetTelevision)$/;
const WAY: Record<(typeof STARTERS)[number], number> = { cabin: 0.7, cottage: 0.9, house: 0.9 };

function drawnGap(p: Piece): number | null {
  const gap = backGap(p);
  if (gap === null) return null;
  const s = snugShift(p.item, p.cat, p.room);
  return gap - Math.hypot(s.x, s.z);
}

function wrong(l: HomeLayout, design: boolean): string[] {
  const bp = bps[l.tier];
  const ctx: PlacementContext = placementContextFor(bp, l.expansions, catalog.lookup);
  const items = itemsOf(l);
  const pieces = interiorPieces(items, ctx);
  const out = interiorIssues(items, ctx).map((i) => `${i.code} ${i.roomId}: ${i.detail}`);
  const say = (p: Piece, what: string): void => {
    out.push(`${what} ${p.room.id}: ${p.cat.id} (${p.item.x}, ${p.item.z})`);
  };
  const board = boardPlacement(bp, boardObstacles(bp, items, catalog.lookup));
  if (!board) out.push('no wall for the house board');
  const own = boardPlacement(bp);
  if (board?.x !== own?.x || board?.z !== own?.z) out.push('the house board had to move');
  for (const p of pieces) {
    if (p.cat.placeOn !== 'floor' || p.cat.walkable) continue;
    const backed = WALL_BACKED.has(p.cat.id) || SOFA.test(p.cat.id);
    if (backed) {
      const gap = drawnGap(p);
      // (a hand's breadth behind a desk or a bed; a cabinet, a bookcase or a fireplace is pushed
      // up)
      const most = p.cat.workSpot || p.cat.rest || p.cat.activity ? 0.31 : 0.16;
      if (gap === null || gap > (design ? most : 0.46)) say(p, `off its wall by ${gap}`);
    }
    if (p.cat.id === 'fireplace' && (backGap(p) ?? 9) > 0.2) say(p, 'fireplace not on a wall');
  }
  if (!design) return out;

  for (const p of pieces.filter((q) => SOFA.test(q.cat.id))) {
    // the sofa looks straight at the fire or the screen, with a table in reach and a rug under its
    // front legs
    const f = frontOf(p.item);
    const mates = pieces.filter((q) => q.room.id === p.room.id);
    const across = mates.some((q) => {
      const dx = q.box.x - p.box.x;
      const dz = q.box.z - p.box.z;
      return (
        FOCUS.test(q.cat.id) &&
        dx * f.x + dz * f.z > 1.5 &&
        Math.abs(dx * f.z - dz * f.x) <= 0.3 &&
        frontOf(q.item).x * f.x + frontOf(q.item).z * f.z < -0.99
      );
    });
    if (!across) say(p, 'nothing to look at from');
    if (
      !mates.some(
        (q) => q.cat.id === 'tableCoffee' && Math.hypot(q.box.x - p.box.x, q.box.z - p.box.z) < 1.5,
      )
    )
      say(p, 'no table in reach of');
    if (!mates.some((q) => q.cat.category === 'rug' && rectsOverlap(q.rect, p.rect)))
      say(p, 'no rug under');
  }
  for (const p of pieces.filter((q) => q.cat.rest === 'bed')) {
    const night = pieces.some(
      (q) =>
        q.cat.id === 'nightstandLamp' && edgeDistance({ x: q.box.x, z: q.box.z }, p.rect) < 0.5,
    );
    if (!night) say(p, 'no nightstand beside');
  }
  // from the way in to everything somebody uses, on a path as wide as the house allows
  for (const room of ctx.rooms.filter((r) => isInterior(r))) {
    const mine = pieces.filter((q) => q.room.id === room.id);
    const floor = new RoomFloor(room, ctx, WAY[l.tier as (typeof STARTERS)[number]]);
    const taken = mine.filter(
      (q) => q.cat.placeOn === 'floor' && !q.cat.walkable && !CHAIRS.has(q.cat.id),
    );
    for (const m of floor.missing(taken.map((q) => q.rect)))
      out.push(`no way to ${m.id} in ${room.id}`);
    for (const q of taken) {
      if (!used(q)) continue;
      const gap = floor.reach(
        taken.map((t) => t.rect),
        q.rect,
      );
      if (gap > 0.35) say(q, `not walked up to (${gap.toFixed(2)} m)`);
    }
  }
  return out;
}
const used = (p: Piece): boolean =>
  seatsOf(p.cat) > 0 ||
  !!p.cat.rest ||
  !!p.cat.activity ||
  /^(kitchen|retroFridge|wardrobe|bookcase|oakSideboard|fireplace|cabinetTelevision|loungeChair|dressingTable|blanketChest|shoeRack)/.test(
    p.cat.id,
  );

describe('the rooms of the first houses', () => {
  for (const tier of STARTERS) {
    it(`${tier}: a new home is furnished the way a person would`, () => {
      const rig = makeHome({ agents: [], starterTier: tier, catalog });
      expect(wrong(rig.home.getHome().layout, true)).toEqual([]);
    });
  }

  it('no two of them share a layout: no living room, kitchen or work room is another one again', () => {
    const plan = (tier: TierId, id: string): string => {
      const r = roomsOf(bps[tier]).find((q) => q.id === id)!.rect;
      return bps[tier].starter
        .filter((s) => s.roomId === id && !/rug|plant|bin|lamp/i.test(s.key))
        .map((s) => `${s.itemId}@${s.x - r.minX},${s.z - r.minZ},${s.rot}`)
        .sort()
        .join(' ');
    };
    const rooms: [TierId, string][] = [
      ['cabin', 'living'],
      ['cottage', 'living'],
      ['house', 'living'],
      ['cottage', 'office'],
      ['house', 'office'],
      ['house', 'study'],
      ['cabin', 'kitchen'],
      ['cottage', 'kitchen'],
      ['house', 'kitchen'],
      ['cottage', 'den'],
      ['house', 'den'],
      ['house', 'bedroom1'],
      ['house', 'bedroom2'],
    ];
    const plans = rooms.map(([t, id]) => plan(t, id));
    expect(new Set(plans).size).toBe(plans.length);
  });
});

function livedIn(tier: TierId): { rig: Rig; bought: string[]; agents: string[] } {
  const agents = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const rig = makeHome({ agents, starterTier: tier, catalog, beans: 900_000 });
  const bought: string[] = [];
  const room: BlueprintRoom = roomsOf(bps[tier]).find((r) => r.id === 'living')!;
  ['bookcaseOpen', 'desk', 'monstera', 'loungeChairRelax'].forEach((itemId, i) => {
    const got = rig.home.buyItem({ itemId });
    if (!got.ok) throw new Error(`${itemId}: ${got.code}`);
    bought.push(got.uid);
    setItemPlacement(rig.db, got.uid, {
      roomId: 'living',
      x: room.rect.minX + 2.5 + i * 0.25,
      z: room.rect.minZ + 2.5,
      rot: 0,
      mountY: null,
      onUid: null,
    });
  });
  const spots = listItemRows(rig.db).filter(
    (r) => r.roomId !== null && seatsOf(catalog.lookup(r.itemId)) > 0 && !bought.includes(r.uid),
  );
  let n = 0;
  for (const s of spots)
    for (let k = 0; k < seatsOf(catalog.lookup(s.itemId)) && n < agents.length; k++)
      expect(rig.home.pinWorkSpot(agents[n++]!, s.uid).ok).toBe(true);
  return { rig, bought, agents };
}
const reopen = (rig: Rig): HomeService => {
  const home = new HomeService({ db: rig.db, ledger: rig.ledger, catalog });
  home.start();
  return home;
};

describe('a first house somebody has lived in', () => {
  it("a fireplace the owner bought takes the place of the design's, and the sofa stays before it", () => {
    for (const tier of ['cabin', 'house'] as const) {
      const { rig } = livedIn(tier);
      rig.db.run("UPDATE home_items SET source = 'purchase' WHERE item_id = 'fireplace'");
      const fire = listItemRows(rig.db).find((r) => r.itemId === 'fireplace')!;
      const r = roomsOf(bps[tier]).find((q) => q.id === 'living')!.rect;
      setItemPlacement(rig.db, fire.uid, {
        roomId: 'living',
        x: r.minX + 3,
        z: r.minZ + 3,
        rot: 90,
        mountY: null,
        onUid: null,
      });
      setKv(rig.db, KV_TIDIED, '4');
      const living = itemsOf(reopen(rig).getHome().layout).filter((i) => i.roomId === 'living');
      const at = (id: RegExp) =>
        living.filter((i) => id.test(i.itemId)).map((i) => [i.x, i.z, i.rot]);
      const design = (id: RegExp) =>
        bps[tier].starter
          .filter((s) => s.roomId === 'living' && id.test(s.itemId))
          .map((i) => [i.x, i.z, i.rot]);
      expect(at(/^fireplace$/), tier).toEqual(design(/^fireplace$/));
      expect(at(SOFA), tier).toEqual(design(SOFA));
    }
  });

  for (const tier of STARTERS)
    it(`${tier}: opens in the new design once; what was bought stays, and every agent has a seat`, () => {
      const { rig, bought, agents } = livedIn(tier);
      const owned = listItemRows(rig.db).map((r) => r.uid);
      // (as the version before left it: the free furniture elsewhere)
      const lamp = listItemRows(rig.db).find((r) => r.itemId === 'lampRoundFloor' && r.roomId)!;
      setItemPlacement(rig.db, lamp.uid, null);
      setKv(rig.db, KV_TIDIED, '4');
      const home = reopen(rig);
      const { layout, pins } = home.getHome();
      expect(wrong(layout, false)).toEqual([]);
      const rows = new Map(listItemRows(rig.db).map((r) => [r.uid, r]));
      for (const uid of owned) expect(rows.has(uid), uid).toBe(true);
      for (const uid of bought) expect(rows.get(uid)?.roomId, rows.get(uid)?.itemId).not.toBeNull();
      expect(rows.get(lamp.uid)?.roomId).not.toBeNull();
      expect(Object.keys(pins).sort()).toEqual(agents);
      // once: what is moved after that stays moved
      const again = JSON.stringify(layout);
      expect(JSON.stringify(reopen(rig).getHome().layout)).toBe(again);
    });

  it('moves up from the Cabin to the Family House and back, every room in order each time', () => {
    const { rig, bought } = livedIn('cabin');
    setKv(rig.db, KV_TIDIED, '4');
    const home = reopen(rig);
    const found: Record<string, string[]> = {};
    const note = (how: string): void => {
      const { layout } = home.getHome();
      const list = wrong(layout, false);
      if (list.length > 0) found[how] = list;
      const here = new Set(itemsOf(layout).map((i) => i.uid));
      const gone = bought.filter((u) => !here.has(u));
      if (gone.length > 0) found[`${how}: bought pieces put away`] = gone;
    };
    for (const t of ['cottage', 'house'] as const) {
      expect(home.upgradeTier(t).ok).toBe(true);
      note(`up to ${t}`);
    }
    for (const t of ['cottage', 'cabin', 'house'] as const) {
      expect(home.moveHouse(t).ok).toBe(true);
      note(`move to ${t}`);
    }
    expect(found).toEqual({});
  });

  it('an espresso bar in the den shuts nothing off: build mode still saves, on opening and on moving back', () => {
    const withBar = (): { rig: Rig; bar: string } => {
      const rig = makeHome({ agents: [], starterTier: 'cottage', catalog, beans: 900_000 });
      const got = rig.home.buyItem({ itemId: 'espressoBar' });
      if (!got.ok) throw new Error(got.code);
      const at = { roomId: 'den', x: 21.5, z: 15.25, rot: 90, mountY: null, onUid: null };
      setItemPlacement(rig.db, got.uid, at);
      // (the user put the den's game table away for it: the design brings it back)
      const nook = listItemRows(rig.db).find((r) => r.itemId === 'gameNook' && r.roomId === 'den')!;
      setItemPlacement(rig.db, nook.uid, null);
      return { rig, bar: got.uid };
    };
    const saves = (home: HomeService, bar: string): void => {
      const { layout } = home.getHome();
      expect(itemsOf(layout).some((i) => i.uid === bar)).toBe(true);
      expect(home.saveLayout({ revision: layout.revision, rooms: layout.rooms })).toMatchObject({
        ok: true,
      });
    };
    const a = withBar();
    setKv(a.rig.db, KV_TIDIED, '4');
    saves(reopen(a.rig), a.bar);
    // (left by the version before, and come back to)
    const b = withBar();
    expect(b.rig.home.upgradeTier('house').ok).toBe(true);
    const key = arrangementKey('cottage');
    setKvJson(b.rig.db, key, { ...getKvJson<object>(b.rig.db, key, {}), tidy: 3 });
    expect(b.rig.home.moveHouse('cottage').ok).toBe(true);
    saves(b.rig.home, b.bar);
  });

  it('a bigger house that was in order already is left as its owner has it', () => {
    const rig = makeHome({ agents: [], starterTier: 'villa', catalog });
    const plant = listItemRows(rig.db).find((r) => r.roomId === 'living')!;
    setItemPlacement(rig.db, plant.uid, null);
    setKv(rig.db, KV_TIDIED, '4');
    reopen(rig);
    expect(listItemRows(rig.db).find((r) => r.uid === plant.uid)?.roomId).toBeNull();
  });
});
