import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNT_KEY } from '@shared/roomStyle/account';
import type { RoomStyleView } from '@shared/roomStyle/ipc';
import { LEVEL_TOTALS, roomGrowth, stepCost } from '@shared/roomStyle/levels';
import { priceOf, itemOf } from '@shared/roomStyle/shop';
import { Ledger } from '../home/ledger';
import { giveBeans, makeClock, makeDb, seqIds, type Clock } from '../home/testKit';
import type { Db } from '../storage';
import { getKv, setKvJson } from '../storage/home';
import { RoomStyleService, STYLE_KEY_PREFIX } from './RoomStyleService';

interface Rig {
  db: Db;
  clock: Clock;
  ledger: Ledger;
  rooms: string[];
  views: RoomStyleView[];
  svc: RoomStyleService;
}

function rig(beans = 0, _unused?: undefined, rooms = ['room-a', 'room-b']): Rig {
  const db = makeDb();
  const clock = makeClock();
  const ledger = new Ledger({
    db,
    now: () => clock.now,
    newId: seqIds('l'),
    utcOffsetMinutes: () => 0,
  });
  const views: RoomStyleView[] = [];
  if (beans > 0) giveBeans(ledger, beans);
  const svc = new RoomStyleService({
    db,
    ledger,
    roomIds: () => rooms,
    onChanged: (v) => views.push(v),
  });
  return { db, clock, ledger, rooms, views, svc };
}

const reopen = (r: Rig, rooms: readonly string[] = r.rooms): RoomStyleService =>
  new RoomStyleService({ db: r.db, ledger: r.ledger, roomIds: () => rooms });

const wallet = (r: Rig): number => r.ledger.wallet().beans;
let ids = 0;
const req = (): string => `req-${String(++ids).padStart(6, '0')}`;
const price = (item: string, variant: string | null = null): number =>
  priceOf(itemOf(item)!, variant);
const up = (r: Rig, to: number, room = 'room-a') =>
  r.svc.buyLevel({ roomId: room, toLevel: to, price: stepCost(to) });
const levelTo = (r: Rig, level: number, room = 'room-a'): void => {
  for (let to = 2; to <= level; to++) expect(up(r, to, room).ok).toBe(true);
};
const buy = (
  r: Rig,
  slotId: string,
  item: string,
  variant: string | null = null,
  room = 'room-a',
) =>
  r.svc.buyDecor({
    roomId: room,
    slotId,
    item,
    variant,
    price: price(item, variant),
    requestId: req(),
  });

describe('levelling the office', () => {
  let r: Rig;
  beforeEach(() => {
    r = rig(400_000);
  });

  it('goes 1 to 10 one step at a time, charging the cumulative total of the owner-approved curve', () => {
    for (let to = 2; to <= 10; to++)
      expect(up(r, to)).toMatchObject({ ok: true, spent: stepCost(to) });
    expect(r.svc.styleOf('room-a').level).toBe(10);
    expect(wallet(r)).toBe(400_000 - LEVEL_TOTALS[10]!);
    expect(LEVEL_TOTALS[10]).toBe(250_000);
    expect(r.svc.buyLevel({ roomId: 'room-a', toLevel: 11, price: 1 })).toEqual({
      ok: false,
      code: 'max_level',
    });
  });

  it('levels every room at once: the level is the owner’s, not a room’s', () => {
    expect(r.svc.styleOf('room-b').level).toBe(1);
    levelTo(r, 6, 'room-a');
    // room-b was never touched, and shows the same level and the same floor
    expect(r.svc.styleOf('room-b').level).toBe(6);
    expect(roomGrowth(r.svc.styleOf('room-b').level)).toEqual(roomGrowth(6));
    const view = r.svc.getView();
    expect(view.account.level).toBe(6);
    expect(Object.values(view.rooms).map((s) => s.level)).toEqual([6, 6]);
    // and a room that is new tomorrow does too
    expect(reopen(r, ['room-a', 'room-b', 'room-new']).styleOf('room-new').level).toBe(6);
  });

  it('only goes up one level, never skips, and cannot be bought twice from another room', () => {
    expect(r.svc.buyLevel({ roomId: 'room-a', toLevel: 3, price: LEVEL_TOTALS[3]! })).toEqual({
      ok: false,
      code: 'not_next',
    });
    expect(r.svc.buyLevel({ roomId: 'room-a', toLevel: 1, price: 0 })).toEqual({
      ok: false,
      code: 'not_next',
    });
    expect(up(r, 2, 'room-a').ok).toBe(true);
    expect(up(r, 2, 'room-b')).toEqual({ ok: false, code: 'not_next' });
    expect(wallet(r)).toBe(400_000 - stepCost(2));
  });

  it('refuses when the price is not the one the confirm dialog showed (nothing is charged)', () => {
    for (const wrong of [stepCost(2) - 100, 0, stepCost(2) + 1, 1_000])
      expect(r.svc.buyLevel({ roomId: 'room-a', toLevel: 2, price: wrong })).toEqual({
        ok: false,
        code: 'price_changed',
      });
    expect(wallet(r)).toBe(400_000);
    expect(r.svc.styleOf('room-a').level).toBe(1);
  });

  it('refuses without the Beans, and writes nothing', () => {
    const poor = rig(500);
    expect(up(poor, 2)).toEqual({ ok: false, code: 'funds' });
    expect(wallet(poor)).toBe(500);
    expect(poor.svc.styleOf('room-a').level).toBe(1);
    expect(poor.views).toHaveLength(0);
    expect(poor.ledger.list()).toHaveLength(1);
  });

  it('writes one purchase row per level of the office with a unique source key, so a replay cannot charge twice', () => {
    up(r, 2);
    up(r, 3, 'room-b');
    const rows = r.ledger.list().filter((e) => e.reason === 'purchase');
    expect(rows.map((e) => e.sourceKey).sort()).toEqual([
      'purchase:account-level-2',
      'purchase:account-level-3',
    ]);
    expect(rows.find((e) => e.sourceKey.endsWith('-2'))).toMatchObject({
      amount: -stepCost(2),
      currency: 'beans',
    });
    expect(rows[0]!.breakdown[0]!.label).toMatch(/^Office level/);
  });

  it('knows only rooms that exist', () => {
    for (const roomId of ['nope', ''])
      expect(r.svc.buyLevel({ roomId, toLevel: 2, price: stepCost(2) })).toEqual({
        ok: false,
        code: 'unknown_room',
      });
    expect(wallet(r)).toBe(400_000);
  });
});

describe('buying decor', () => {
  let r: Rig;
  beforeEach(() => {
    r = rig(200_000);
    levelTo(r, 4);
  });

  it('charges the price it quoted and puts the item in the slot, in one step', () => {
    const before = wallet(r);
    const res = buy(r, 'sw.2', 'pottedPlant');
    expect(res).toMatchObject({ ok: true, spent: price('pottedPlant') });
    expect(wallet(r)).toBe(before - price('pottedPlant'));
    expect(r.svc.styleOf('room-a').decor['sw.2']).toEqual({ item: 'pottedPlant', variant: null });
    expect(r.svc.accountOf().owned['pottedPlant|']).toBe(1);
  });

  it('prices decor 2.5 times the first scale, round, with the proud pieces higher still', () => {
    expect(price('pottedPlant')).toBe(110);
    expect(price('loungeSofa')).toBe(1_000);
    expect(price('aquarium')).toBe(1_200);
    expect(price('grandfatherClock')).toBeGreaterThanOrEqual(2_000);
    expect(price('jukebox')).toBeGreaterThanOrEqual(3_000);
  });

  it('charges a premium finish its own price', () => {
    const dear = price('bookcaseOpenLow', 'walnut');
    expect(dear).toBeGreaterThan(price('bookcaseOpenLow'));
    const before = wallet(r);
    expect(buy(r, 'ne.2', 'bookcaseOpenLow', 'walnut').ok).toBe(true);
    expect(wallet(r)).toBe(before - dear);
    expect(
      r.svc.buyDecor({
        roomId: 'room-a',
        slotId: 'ne.2',
        item: 'bookcaseOpenLow',
        variant: 'birch',
        price: dear,
        requestId: req(),
      }),
    ).toEqual({ ok: false, code: 'price_changed' });
  });

  it('is idempotent: the same request id charges once, even when the call is repeated', () => {
    const requestId = req();
    const input = {
      roomId: 'room-a',
      slotId: 'sw.2',
      item: 'pottedPlant',
      variant: null,
      price: price('pottedPlant'),
      requestId,
    };
    const before = wallet(r);
    const first = r.svc.buyDecor(input);
    const again = r.svc.buyDecor(input);
    expect(first).toMatchObject({ ok: true, spent: price('pottedPlant') });
    expect(again).toMatchObject({ ok: true, spent: 0, duplicate: true });
    expect(wallet(r)).toBe(before - price('pottedPlant'));
    expect(r.ledger.list().filter((e) => e.sourceKey.includes(requestId))).toHaveLength(1);
    expect(r.svc.accountOf().owned['pottedPlant|']).toBe(1);
    expect(buy(r, 'ne.2', 'bookcaseOpenLow')).toMatchObject({ ok: true });
  });

  it('refuses the price the dialog did not show, a locked slot, a bad item and a bad request id, charging nothing', () => {
    const before = wallet(r);
    const base = {
      roomId: 'room-a',
      slotId: 'sw.2',
      item: 'pottedPlant',
      variant: null,
      price: price('pottedPlant'),
    };
    for (const wrong of [base.price - 5, 0])
      expect(r.svc.buyDecor({ ...base, price: wrong, requestId: req() })).toEqual({
        ok: false,
        code: 'price_changed',
      });
    expect(r.svc.buyDecor({ ...base, slotId: 'island.sofa', requestId: req() })).toEqual({
      ok: false,
      code: 'slot_locked',
    });
    expect(
      r.svc.buyDecor({ ...base, item: 'loungeSofa', price: price('loungeSofa'), requestId: req() }),
    ).toEqual({ ok: false, code: 'item_locked' });
    expect(r.svc.buyDecor({ ...base, item: 'ghost', requestId: req() })).toEqual({
      ok: false,
      code: 'unknown_item',
    });
    expect(r.svc.buyDecor({ ...base, requestId: 'x' })).toEqual({ ok: false, code: 'bad_request' });
    expect(r.svc.buyDecor({ ...base, requestId: '../../etc/passwd' })).toEqual({
      ok: false,
      code: 'bad_request',
    });
    expect(r.svc.buyDecor({ ...base, roomId: 'nope', requestId: req() })).toEqual({
      ok: false,
      code: 'unknown_room',
    });
    expect(wallet(r)).toBe(before);
    expect(r.svc.styleOf('room-a').decor).toEqual({});
    expect(r.svc.accountOf().owned).toEqual({});
  });

  it('refuses without the Beans and leaves the room and the account as they were', () => {
    const poor = rig(LEVEL_TOTALS[4]!);
    levelTo(poor, 4);
    expect(wallet(poor)).toBe(0);
    expect(buy(poor, 'sw.2', 'pottedPlant')).toEqual({ ok: false, code: 'funds' });
    expect(poor.svc.styleOf('room-a').decor).toEqual({});
    expect(poor.svc.accountOf().owned).toEqual({});
  });

  it('keeps what a swap replaces: it goes to storage and can be put back for free', () => {
    buy(r, 'sw.2', 'pottedPlant');
    buy(r, 'sw.2', 'fiddleFig');
    expect(r.svc.styleOf('room-a').stash).toEqual({ 'pottedPlant|': 1 });
    const before = wallet(r);
    const back = r.svc.place({ roomId: 'room-a', slotId: 'sw.2', item: 'pottedPlant', variant: null });
    expect(back.ok).toBe(true);
    expect(wallet(r)).toBe(before); // free
    expect(r.svc.styleOf('room-a').decor['sw.2']).toEqual({ item: 'pottedPlant', variant: null });
    expect(r.svc.styleOf('room-a').stash).toEqual({ 'fiddleFig|': 1 });
  });

  it('removes into storage, never deleting, and never charges for moving things around', () => {
    buy(r, 'sw.2', 'pottedPlant');
    const before = wallet(r);
    expect(r.svc.remove({ roomId: 'room-a', slotId: 'sw.2' }).ok).toBe(true);
    expect(r.svc.remove({ roomId: 'room-a', slotId: 'sw.2' })).toEqual({
      ok: false,
      code: 'empty_slot',
    });
    const place = { roomId: 'room-a', slotId: 'sw.2', item: 'pottedPlant', variant: null };
    expect(r.svc.place(place).ok).toBe(true);
    expect(r.svc.place(place)).toEqual({ ok: false, code: 'not_owned' });
    expect(wallet(r)).toBe(before);
  });

  it('writes the ledger row and the records together: a failure rolls everything back', () => {
    const broken = rig(100_000);
    levelTo(broken, 4);
    const real = broken.db.run.bind(broken.db);
    let armed = false;
    broken.db.run = (sql, params) => {
      if (armed && sql.includes('home_kv')) throw new Error('disk full');
      real(sql, params);
    };
    const before = wallet(broken);
    armed = true;
    expect(() => buy(broken, 'sw.2', 'pottedPlant')).toThrow('disk full');
    armed = false;
    expect(wallet(broken)).toBe(before);
    expect(broken.svc.styleOf('room-a').decor).toEqual({});
    expect(broken.svc.accountOf().owned).toEqual({});
  });
});

describe('buy once, use in every room', () => {
  let r: Rig;
  beforeEach(() => {
    r = rig(500_000);
    levelTo(r, 8, 'room-a');
  });

  it('puts a purchase in storage of every other room, free to place there', () => {
    expect(buy(r, 'sw.2', 'fiddleFig', 'sage', 'room-a').ok).toBe(true);
    // room-b, which has never been touched, shows the user's level and has the plant waiting
    const b = r.svc.styleOf('room-b');
    expect(b.level).toBe(8);
    expect(b.decor).toEqual({});
    expect(b.stash).toEqual({ 'fiddleFig|sage': 1 });
    const before = wallet(r);
    const put = r.svc.place({ roomId: 'room-b', slotId: 'sw.2', item: 'fiddleFig', variant: 'sage' });
    expect(put.ok).toBe(true);
    expect(wallet(r)).toBe(before); // nothing charged
    // now it stands in both rooms, and neither has a spare
    expect(r.svc.styleOf('room-a').decor['sw.2']).toBeDefined();
    expect(r.svc.styleOf('room-b').decor['sw.2']).toBeDefined();
    expect(r.svc.styleOf('room-a').stash).toEqual({});
    expect(r.svc.styleOf('room-b').stash).toEqual({});
    expect(r.svc.accountOf().owned['fiddleFig|sage']).toBe(1);
  });

  it('needs a second purchase for a second copy in the same room', () => {
    buy(r, 'sw.2', 'fiddleFig', 'sage');
    expect(
      r.svc.place({ roomId: 'room-a', slotId: 'ne.3', item: 'fiddleFig', variant: 'sage' }),
    ).toEqual({ ok: false, code: 'not_owned' });
    buy(r, 'ne.3', 'fiddleFig', 'sage');
    expect(r.svc.accountOf().owned['fiddleFig|sage']).toBe(2);
    // room-b can now have two as well
    expect(r.svc.styleOf('room-b').stash).toEqual({ 'fiddleFig|sage': 2 });
  });

  it('reads the level gates of every room from the owner’s level', () => {
    buy(r, 'sw.2', 'fiddleFig', 'sage');
    expect(buy(r, 'island.table', 'tableCoffee', null, 'room-b')).toEqual({
      ok: false,
      code: 'needs_anchor',
    });
    expect(buy(r, 'rug.island', 'rugRectangle', null, 'room-b').ok).toBe(true);
    expect(buy(r, 'island.table', 'tableCoffee', null, 'room-b').ok).toBe(true);
    expect(r.svc.styleOf('room-b').level).toBe(8);
  });

  it('keeps each room’s own arrangement, theme, window view and lighting', () => {
    buy(r, 'wall.z-0', 'frameSquare', 'dusk', 'room-a');
    expect(r.svc.setOption({ roomId: 'room-a', key: 'view', value: 'sea' }).ok).toBe(true);
    expect(r.svc.setOption({ roomId: 'room-b', key: 'theme', value: 'studio' }).ok).toBe(true);
    const a = r.svc.styleOf('room-a');
    const b = r.svc.styleOf('room-b');
    expect(a.view).toBe('sea');
    expect(b.view).toBe('none');
    expect(a.theme).toBeNull();
    expect(b.theme).toBe('studio');
    expect(a.decor['wall.z-0']).toBeDefined();
    expect(b.decor).toEqual({});
    // a level up does not reset the other room's pick
    expect(up(r, 9, 'room-a').ok).toBe(true);
    expect(r.svc.styleOf('room-b').theme).toBe('studio');
  });

  it('moves, turns and undoes inside one room without touching the other', () => {
    buy(r, 'sw.2', 'pottedPlant');
    expect(r.svc.move({ roomId: 'room-a', from: 'sw.2', to: 'ne.3' })).toMatchObject({ ok: true });
    expect(r.svc.styleOf('room-a').decor['ne.3']).toBeDefined();
    expect(r.svc.styleOf('room-a').decor['sw.2']).toBeUndefined();
    expect(r.svc.styleOf('room-b').decor).toEqual({});
    const undo = r.svc.restore({
      roomId: 'room-a',
      decor: { 'sw.2': { item: 'pottedPlant', variant: null } },
    });
    expect(undo.ok).toBe(true);
    expect(r.svc.styleOf('room-a').decor['sw.2']).toBeDefined();
    // an undo cannot invent a piece the user does not own
    expect(
      r.svc.restore({
        roomId: 'room-a',
        decor: {
          'sw.2': { item: 'pottedPlant', variant: null },
          'ne.3': { item: 'pottedPlant', variant: null },
        },
      }),
    ).toEqual({ ok: false, code: 'changed' });
  });
});

describe('the account record: migration from what existed before it', () => {
  // A ledger row of an old purchase (the way the per-room service wrote it), paid for out of the
  // grant.
  const oldPurchase = (r: Rig, key: string, ids: string[], label: string, amount: number): void => {
    r.ledger.transaction(() => {
      r.ledger.append({
        agentId: null,
        reason: 'purchase',
        sourceKey: key,
        sourceIds: ids,
        breakdown: [{ label, amount: -amount }],
      });
    });
  };
  const writeRoom = (r: Rig, room: string, value: unknown): void =>
    setKvJson(r.db, `${STYLE_KEY_PREFIX}${room}`, value);

  function fixture(): Rig {
    const r = rig(900_000, undefined, ['room-a', 'room-b', 'room-c']);
    writeRoom(r, 'room-a', {
      level: 10,
      view: 'sea',
      mood: 'warm',
      theme: 'studio',
      decor: {
        'ne.3': { item: 'fiddleFig', variant: 'sage' },
        'island.sofa': { item: 'loungeSofa', variant: 'sage' },
        'wall.z-12': { item: 'frameWide', variant: 'autumn' },
        'sw.2': { item: 'pottedPlant', variant: null },
      },
      stash: { 'books|': 1, 'floorCushions|': 2 },
    });
    writeRoom(r, 'room-b', {
      level: 1,
      view: 'none',
      mood: 'default',
      theme: null,
      decor: { 'surf.shelf': { item: 'plantSmall1', variant: null } },
      stash: {},
    });
    // room-c has no record at all
    for (let to = 2; to <= 10; to++)
      oldPurchase(r, `purchase:room-level-room-a-${to}`, ['room-a', `level-${to}`], `Room level ${to}`, 1);
    oldPurchase(r, 'purchase:room-decor-room-a-r1', ['room-a', 'fiddleFig'], 'Fiddle-leaf fig', 1);
    oldPurchase(r, 'purchase:room-decor-room-b-r2', ['room-b', 'plantSmall1'], 'Small plant', 1);
    return r;
  }

  it('makes the account level the highest any room reached and gives every room that level and its size', () => {
    const r = fixture();
    const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
    expect(svc.accountOf().level).toBe(10);
    for (const room of ['room-a', 'room-b', 'room-c']) {
      expect(svc.styleOf(room).level).toBe(10);
      expect(roomGrowth(svc.styleOf(room).level)).toEqual({ x: 5, z: 5 });
    }
  });

  it('gathers everything bought in any room, and keeps each room’s own arrangement and picks', () => {
    const r = fixture();
    const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
    expect(svc.accountOf().owned).toEqual({
      'fiddleFig|sage': 1,
      'loungeSofa|sage': 1,
      'frameWide|autumn': 1,
      'pottedPlant|': 1,
      'books|': 1,
      'floorCushions|': 2,
      'plantSmall1|': 1,
    });
    const a = svc.styleOf('room-a');
    expect(Object.keys(a.decor).sort()).toEqual(['island.sofa', 'ne.3', 'sw.2', 'wall.z-12']);
    expect(a.view).toBe('sea');
    expect(a.mood).toBe('warm');
    expect(a.theme).toBe('studio');
    expect(a.stash).toEqual({ 'books|': 1, 'floorCushions|': 2, 'plantSmall1|': 1 });
    // room-b keeps its small plant and now has everything room-a bought waiting in storage
    const b = svc.styleOf('room-b');
    expect(b.decor['surf.shelf']).toEqual({ item: 'plantSmall1', variant: null });
    expect(b.view).toBe('none');
    expect(b.stash).toEqual({
      'fiddleFig|sage': 1,
      'loungeSofa|sage': 1,
      'frameWide|autumn': 1,
      'pottedPlant|': 1,
      'books|': 1,
      'floorCushions|': 2,
    });
    // room-c never had a record: a bare room at the user's level with all of it in storage
    expect(svc.styleOf('room-c').decor).toEqual({});
    expect(Object.keys(svc.styleOf('room-c').stash)).toHaveLength(7);
  });

  it('never touches the ledger or the wallet, and charges and refunds nothing', () => {
    const r = fixture();
    const rows = r.ledger.list().length;
    const beans = wallet(r);
    const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
    svc.getView();
    reopen(r);
    expect(r.ledger.list()).toHaveLength(rows);
    expect(wallet(r)).toBe(beans);
  });

  it('is idempotent: reading again, restarting again, changes nothing', () => {
    const r = fixture();
    reopen(r, ['room-a', 'room-b', 'room-c']);
    const first = getKv(r.db, ACCOUNT_KEY);
    expect(first).not.toBeNull();
    const roomsBefore = ['room-a', 'room-b'].map((id) => getKv(r.db, `${STYLE_KEY_PREFIX}${id}`));
    for (let i = 0; i < 3; i++) {
      const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
      svc.getView();
    }
    expect(getKv(r.db, ACCOUNT_KEY)).toBe(first);
    expect(['room-a', 'room-b'].map((id) => getKv(r.db, `${STYLE_KEY_PREFIX}${id}`))).toEqual(
      roomsBefore,
    );
  });

  it('counts a piece standing in two rooms once, and two in one room twice (a piece may stand in every room)', () => {
    const r = rig(0, undefined, ['room-a', 'room-b']);
    writeRoom(r, 'room-a', {
      level: 5,
      decor: {
        'ne.3': { item: 'pottedPlant', variant: null },
        'sw.2': { item: 'pottedPlant', variant: null },
        'surf.shelf': { item: 'plantSmall1', variant: null },
      },
      stash: {},
    });
    writeRoom(r, 'room-b', {
      level: 5,
      decor: { 'ne.3': { item: 'pottedPlant', variant: null }, 'surf.shelf': { item: 'plantSmall1', variant: null } },
      stash: {},
    });
    const svc = reopen(r);
    expect(svc.accountOf().owned).toEqual({ 'pottedPlant|': 2, 'plantSmall1|': 1 });
    expect(svc.styleOf('room-b').stash).toEqual({ 'pottedPlant|': 1 });
    expect(svc.styleOf('room-a').stash).toEqual({});
  });

  it('lets the ledger floor what was bought: a lost room record does not cost the owner a purchase or a level', () => {
    const r = rig(100_000, undefined, ['room-a']);
    // three plants and a Level 7 are in the ledger, and the room's record is gone
    for (let i = 0; i < 3; i++)
      oldPurchase(r, `purchase:room-decor-room-x-q${i}`, ['room-x', 'pottedPlant'], 'Potted plant', 1);
    oldPurchase(r, 'purchase:room-level-room-x-7', ['room-x', 'level-7'], 'Room level 7', 1);
    // (a purchase of the HOUSE shop shares the reason and must not be mistaken for one)
    oldPurchase(r, 'purchase:house-item-1', ['room-x', 'pottedPlant'], 'House plant', 1);
    const svc = reopen(r);
    expect(svc.accountOf().level).toBe(7);
    expect(svc.accountOf().owned['pottedPlant|']).toBe(3);
    expect(svc.styleOf('room-a').stash['pottedPlant|']).toBe(3);
  });

  it('counts the things in the record of a room that was deleted: the owner paid for them', () => {
    const r = rig(0, undefined, ['room-a']);
    writeRoom(r, 'room-gone', {
      level: 9,
      decor: { 'ne.3': { item: 'fiddleFig', variant: null } },
      stash: { 'books|': 2 },
    });
    const svc = reopen(r);
    expect(svc.accountOf().level).toBe(9);
    expect(svc.accountOf().owned).toEqual({ 'fiddleFig|': 1, 'books|': 2 });
    expect(Object.keys(svc.getView().rooms)).toEqual(['room-a']);
  });

  it('keeps the per-room records readable by an older Crew, and picks up what an older Crew bought after a downgrade', () => {
    const r = fixture();
    const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
    // the next change writes the room with the user's level and its own storage, in the old shape
    expect(svc.setOption({ roomId: 'room-b', key: 'theme', value: 'studio' }).ok).toBe(true);
    const raw = JSON.parse(getKv(r.db, `${STYLE_KEY_PREFIX}room-b`) ?? '{}') as {
      level: number;
      decor: Record<string, unknown>;
      stash: Record<string, number>;
      theme: string;
    };
    expect(raw.level).toBe(10);
    expect(raw.decor['surf.shelf']).toBeDefined();
    expect(raw.stash['fiddleFig|sage']).toBe(1);
    expect(raw.theme).toBe('studio');
    // ... an older Crew is opened
    writeRoom(r, 'room-c', {
      level: 1,
      decor: { 'read.side': { item: 'lampRoundFloor', variant: 'brass' } },
      stash: {},
    });
    oldPurchase(r, 'purchase:room-decor-room-c-old1', ['room-c', 'lampRoundFloor'], 'Round floor lamp', 1);
    // ... and the new Crew is opened again: nothing lost, the lamp is owned and room-a can use it
    const back = reopen(r, ['room-a', 'room-b', 'room-c']);
    expect(back.accountOf().owned['lampRoundFloor|brass']).toBe(1);
    expect(back.accountOf().level).toBe(10);
    expect(back.styleOf('room-a').stash['lampRoundFloor|brass']).toBe(1);
    expect(back.styleOf('room-c').decor['read.side']).toBeDefined();
    expect(back.accountOf().owned['fiddleFig|sage']).toBe(1);
  });

  it('survives a corrupt account record by rebuilding it from the rooms', () => {
    const r = fixture();
    reopen(r, ['room-a', 'room-b', 'room-c']);
    r.db.run("UPDATE home_kv SET value = '{broken' WHERE key = ?", [ACCOUNT_KEY]);
    const svc = reopen(r, ['room-a', 'room-b', 'room-c']);
    expect(svc.accountOf().level).toBe(10);
    expect(Object.keys(svc.accountOf().owned)).toHaveLength(7);
  });
});

describe('the Treehouse Office reward theme', () => {
  const set = (r: Rig, value: string) => r.svc.setOption({ roomId: 'room-a', key: 'theme', value });

  it('is refused while its reward is locked, whatever the level', () => {
    const r = rig(0);
    expect(set(r, 'treehouse')).toEqual({ ok: false, code: 'reward_locked' });
    expect(r.svc.styleOf('room-a').theme).toBeNull();
    expect(r.views).toHaveLength(0);
  });

});

describe('themes and a room saved under the old layout', () => {
  it('lets the owner pick a theme the office has reached, refuses one it has not, and a level up shows the new theme in that room', () => {
    const r = rig(400_000);
    levelTo(r, 4);
    expect(r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'library' })).toEqual({
      ok: false,
      code: 'option_locked',
    });
    expect(r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'disco' })).toEqual({
      ok: false,
      code: 'bad_option',
    });
    const pick = r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'studio' });
    expect(pick.ok && pick.style.theme).toBe('studio');
    const before = wallet(r);
    r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'coffee' });
    expect(wallet(r)).toBe(before);
    r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'studio' });
    up(r, 5);
    expect(r.svc.styleOf('room-a').theme).toBeNull();
    // the other room reads the same level, so it can pick the same themes
    expect(r.svc.setOption({ roomId: 'room-b', key: 'theme', value: 'studio' }).ok).toBe(true);
  });

  it('keeps the owner decor when the theme changes', () => {
    const r = rig(200_000);
    up(r, 2);
    buy(r, 'surf.shelf', 'plantSmall1');
    r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'starter' });
    r.svc.setOption({ roomId: 'room-a', key: 'theme', value: 'studio' });
    expect(r.svc.styleOf('room-a').decor['surf.shelf']).toEqual({
      item: 'plantSmall1',
      variant: null,
    });
  });

  it('reads a room saved under the old grid layout with every piece in a new spot or in storage, and writes it back on the next change', () => {
    const r = rig(0);
    setKvJson(r.db, `${STYLE_KEY_PREFIX}room-a`, {
      level: 6,
      view: 'none',
      mood: 'default',
      decor: {
        'corner.e1-0': { item: 'pottedPlant', variant: 'sage' },
        'corner.e2-1': { item: 'bookcaseOpen', variant: null },
        'lounge.s0': { item: 'loungeSofa', variant: 'sage' },
        'rug.s0': { item: 'rugRunner', variant: null },
        'surf.desk-0': { item: 'plantSmall1', variant: null },
        'wall.z-12': { item: 'frameWide', variant: 'autumn' },
      },
      stash: { 'floorCushions|': 1 },
    });
    const svc = reopen(r);
    const s = svc.styleOf('room-a');
    expect(s.decor['ne.3']).toBeDefined(); // the plant: the first spot open at Level 6 that takes one
    expect(s.decor['island.sofa']).toEqual({ item: 'loungeSofa', variant: 'sage' });
    expect(s.decor['wall.z-12']).toEqual({ item: 'frameWide', variant: 'autumn' });
    // a plant on a desk is no longer allowed: it waits in storage
    expect(s.stash['plantSmall1|']).toBe(1);
    expect(s.stash['floorCushions|']).toBe(1);
    const held = Object.keys(s.decor).length + Object.values(s.stash).reduce((a, b) => a + b, 0);
    expect(held).toBe(7);
    svc.setOption({ roomId: 'room-a', key: 'theme', value: 'studio' });
    const raw = JSON.parse(getKv(r.db, `${STYLE_KEY_PREFIX}room-a`) ?? '{}') as {
      decor: Record<string, unknown>;
    };
    expect(
      Object.keys(raw.decor).some((id) => id.startsWith('corner.') || id.startsWith('lounge.')),
    ).toBe(false);
  });
});

describe('options, persistence and the view', () => {
  it('opens window views at level 4 and moods at level 7', () => {
    const r = rig(400_000);
    levelTo(r, 3);
    expect(r.svc.setOption({ roomId: 'room-a', key: 'view', value: 'sea' })).toEqual({
      ok: false,
      code: 'option_locked',
    });
    up(r, 4);
    expect(r.svc.setOption({ roomId: 'room-a', key: 'view', value: 'sea' })).toMatchObject({
      ok: true,
      spent: 0,
    });
    expect(r.svc.styleOf('room-a').view).toBe('sea');
    expect(r.svc.setOption({ roomId: 'room-a', key: 'mood', value: 'neon' })).toEqual({
      ok: false,
      code: 'option_locked',
    });
  });

  it('remembers the owner and each room on its own, across a restart', () => {
    const r = rig(100_000);
    levelTo(r, 3);
    buy(r, 'wall.z-0', 'frameSquare', 'dusk');
    const again = reopen(r, ['room-a', 'room-b', 'room-c']);
    expect(again.styleOf('room-a').level).toBe(3);
    expect(again.styleOf('room-a').decor['wall.z-0']).toEqual({ item: 'frameSquare', variant: 'dusk' });
    // every room, however new, shows the user's level
    expect(again.styleOf('room-b').level).toBe(3);
    expect(again.styleOf('room-b').decor).toEqual({});
    expect(again.styleOf('room-c').level).toBe(3);
    expect(Object.keys(again.getView().rooms).sort()).toEqual(['room-a', 'room-b', 'room-c']);
  });

  it('does not show a room that is gone, and shows a new room at the owner’s level', () => {
    const r = rig(10_000);
    up(r, 2);
    r.rooms.splice(0, 1); // room-a deleted
    expect(Object.keys(r.svc.getView().rooms)).toEqual(['room-b']);
    expect(r.svc.getView().account.level).toBe(2);
    expect(r.svc.styleOf('room-b').level).toBe(2);
    expect(up(r, 3, 'room-a')).toEqual({ ok: false, code: 'unknown_room' });
  });

  it('survives a corrupt stored value', () => {
    const r = rig(0);
    r.db.run("INSERT INTO home_kv (key, value) VALUES ('roomstyle:room-a', '{not json')");
    expect(r.svc.styleOf('room-a').level).toBe(1);
    r.db.run("UPDATE home_kv SET value = ? WHERE key = 'roomstyle:room-a'", [
      JSON.stringify({ level: 99, decor: 4 }),
    ]);
    expect(reopen(r).styleOf('room-a').level).toBe(1);
  });

  it('announces a change once, with the whole view, and a refusal not at all', () => {
    const r = rig(20_000);
    expect(r.svc.buyLevel({ roomId: 'room-a', toLevel: 5, price: 1 }).ok).toBe(false);
    expect(r.views).toHaveLength(0);
    up(r, 2);
    expect(r.views).toHaveLength(1);
    expect(r.views[0]!.rooms['room-a']!.level).toBe(2);
    expect(r.views[0]!.rooms['room-b']!.level).toBe(2);
    expect(r.views[0]!.account.level).toBe(2);
    buy(r, 'surf.shelf', 'plantSmall1');
    expect(r.views).toHaveLength(2);
  });

  it('is never reachable by an agent: it imports no turn, process or network code', () => {
    const dir = resolve(__dirname);
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      const code = readFileSync(join(dir, name), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      expect(code, name).not.toMatch(
        /child_process|\bspawn\b|mintTicket|spendTicket|startTurn|AgentManager|\bfetch\s*\(|node:https?|buildArgs|\.stdin\b/,
      );
    }
  });
});

describe('free placement: a piece stands wherever the owner puts it', () => {
  const floorAt = (x = 4, z = 4, q = 0) => ({ k: 'floor' as const, x, z, q });
  const wallAt = (x = 3, y = 1.5) => ({ k: 'wall' as const, wall: 'z0' as const, x, z: 0, y, q: 0 });
  const topAt = (on = 'desk:0') => ({ k: 'top' as const, on, x: -0.2, z: 0.7, q: 1 });
  const buyAt = (
    r: Rig,
    at: ReturnType<typeof floorAt> | ReturnType<typeof wallAt> | ReturnType<typeof topAt>,
    item: string,
    variant: string | null = null,
    room = 'room-a',
  ) => r.svc.buyDecor({ roomId: room, at, item, variant, price: price(item, variant), requestId: req() });

  it('is open at Level 1: a starter piece is bought and stands where it was put, in one step', () => {
    const r = rig(5_000);
    expect(r.svc.styleOf('room-a').level).toBe(1);
    const res = buyAt(r, floorAt(5, 6), 'pottedPlant');
    expect(res).toMatchObject({ ok: true, spent: price('pottedPlant') });
    const s = r.svc.styleOf('room-a');
    expect(s.decor.p1).toEqual({ item: 'pottedPlant', variant: null, at: floorAt(5, 6) });
    expect(wallet(r)).toBe(5_000 - price('pottedPlant'));
    // a piece that Level 1 has not opened is refused, charging nothing
    expect(buyAt(r, wallAt(), 'frameSquare')).toEqual({ ok: false, code: 'item_locked' });
    expect(wallet(r)).toBe(5_000 - price('pottedPlant'));
  });

  it('puts bought pieces on the floor, a wall and a desk top as pieces of their own', () => {
    const r = rig(100_000);
    levelTo(r, 3);
    expect(buyAt(r, floorAt(), 'wingbackChair').ok).toBe(false); // Level 7
    expect(buyAt(r, floorAt(), 'cactusTall').ok).toBe(true);
    expect(buyAt(r, wallAt(), 'frameSquare').ok).toBe(true);
    expect(buyAt(r, topAt(), 'rubberDuck').ok).toBe(true);
    const s = r.svc.styleOf('room-a');
    expect(Object.keys(s.decor)).toEqual(['p1', 'p2', 'p3']);
    expect(Object.values(s.decor).map((d) => d.at!.k)).toEqual(['floor', 'wall', 'top']);
  });

  it('refuses a place of the wrong kind, a bad position and the wrong price, charging nothing', () => {
    const r = rig(10_000);
    levelTo(r, 3);
    const before = wallet(r);
    expect(buyAt(r, wallAt(), 'cactusTall')).toEqual({ ok: false, code: 'wrong_slot' });
    expect(buyAt(r, floorAt(), 'frameSquare')).toEqual({ ok: false, code: 'wrong_slot' });
    expect(
      r.svc.buyDecor({ roomId: 'room-a', at: { k: 'floor', x: Number.NaN, z: 0, q: 0 }, item: 'cactusTall', variant: null, price: price('cactusTall'), requestId: req() }),
    ).toMatchObject({ ok: false });
    expect(r.svc.buyDecor({ roomId: 'room-a', at: floorAt(), item: 'cactusTall', variant: null, price: 1, requestId: req() })).toEqual({ ok: false, code: 'price_changed' });
    expect(wallet(r)).toBe(before);
    expect(Object.keys(r.svc.styleOf('room-a').decor)).toEqual([]);
  });

  it('charges once for a repeated request, as with a spot', () => {
    const r = rig(5_000);
    const id = req();
    const call = () => r.svc.buyDecor({ roomId: 'room-a', at: floorAt(), item: 'cactusTall', variant: null, price: price('cactusTall'), requestId: id });
    expect(call()).toMatchObject({ ok: true, spent: price('cactusTall') });
    expect(call()).toMatchObject({ ok: true, spent: 0, duplicate: true });
    expect(wallet(r)).toBe(5_000 - price('cactusTall'));
    expect(Object.keys(r.svc.styleOf('room-a').decor)).toEqual(['p1']);
  });

  it('keeps buy once, use in every room: another room has the piece in storage and puts it down at a position of its own', () => {
    const r = rig(5_000);
    buyAt(r, floorAt(5, 6), 'pottedPlant');
    expect(r.svc.styleOf('room-b').stash['pottedPlant|']).toBe(1);
    const before = wallet(r);
    const put = r.svc.place({ roomId: 'room-b', at: floorAt(2, 2, 1), item: 'pottedPlant', variant: null });
    expect(put.ok).toBe(true);
    expect(wallet(r)).toBe(before); // free
    expect(r.svc.styleOf('room-b').decor.p1!.at).toEqual(floorAt(2, 2, 1));
    expect(r.svc.styleOf('room-a').decor.p1!.at).toEqual(floorAt(5, 6)); // room A kept its own
    expect(r.svc.styleOf('room-b').stash['pottedPlant|']).toBeUndefined();
    // a second copy in the same room is a second purchase
    expect(r.svc.place({ roomId: 'room-b', at: floorAt(3, 3), item: 'pottedPlant', variant: null })).toEqual({ ok: false, code: 'not_owned' });
  });

  it('moves, turns, puts away and undoes a free piece, free, and remembers it across a restart', () => {
    const r = rig(150_000);
    levelTo(r, 6);
    buyAt(r, floorAt(5, 5), 'loungeSofa');
    const spent = wallet(r);
    expect(r.svc.move({ roomId: 'room-a', from: 'p1', at: floorAt(8, 8, 2) }).ok).toBe(true);
    expect(r.svc.styleOf('room-a').decor.p1!.at).toEqual(floorAt(8, 8, 2));
    expect(r.svc.turn({ roomId: 'room-a', slotId: 'p1', turn: 3 }).ok).toBe(true);
    expect(r.svc.styleOf('room-a').decor.p1!.at!.q).toBe(3);
    const arranged = r.svc.styleOf('room-a').decor;
    expect(r.svc.remove({ roomId: 'room-a', slotId: 'p1' }).ok).toBe(true);
    expect(r.svc.styleOf('room-a').stash['loungeSofa|']).toBe(1);
    expect(r.svc.restore({ roomId: 'room-a', decor: arranged }).ok).toBe(true);
    expect(r.svc.styleOf('room-a').decor.p1!.at).toEqual({ ...floorAt(8, 8, 3) });
    expect(wallet(r)).toBe(spent); // nothing above cost anything
    // (written to the room's record, and read the same after a restart)
    const stored = JSON.parse(getKv(r.db, `${STYLE_KEY_PREFIX}room-a`)!) as { decor: Record<string, unknown> };
    expect(stored.decor.p1).toEqual({ item: 'loungeSofa', variant: null, at: floorAt(8, 8, 3) });
    expect(reopen(r).styleOf('room-a').decor.p1!.at).toEqual(floorAt(8, 8, 3));
  });

  it('puts what stands on a table in storage when the table is put away, and keeps it with the table when the table moves', () => {
    const r = rig(150_000);
    levelTo(r, 6);
    buyAt(r, floorAt(5, 5), 'tableCoffee');
    buyAt(r, { k: 'top', on: 'p1', x: 0, z: 0, q: 0 } as ReturnType<typeof topAt>, 'rubberDuck');
    expect(r.svc.move({ roomId: 'room-a', from: 'p1', at: floorAt(9, 9) }).ok).toBe(true);
    expect(r.svc.styleOf('room-a').decor.p2!.at).toMatchObject({ on: 'p1' });
    expect(r.svc.remove({ roomId: 'room-a', slotId: 'p1' }).ok).toBe(true);
    const s = r.svc.styleOf('room-a');
    expect(Object.keys(s.decor)).toEqual([]);
    expect(s.stash).toMatchObject({ 'tableCoffee|': 1, 'rubberDuck|': 1 });
    // a piece cannot be put on the top of a piece that is not there
    expect(buyAt(r, { k: 'top', on: 'p1', x: 0, z: 0, q: 0 } as ReturnType<typeof topAt>, 'rubberDuck')).toEqual({ ok: false, code: 'needs_anchor' });
  });

  it('turns a room dressed the old way into a free one with one undoable-free call (what the Decorate tab does), losing nothing', () => {
    const r = rig(100_000);
    levelTo(r, 6);
    buy(r, 'sw.2', 'pottedPlant');
    buy(r, 'surf.shelf', 'books');
    const old = r.svc.styleOf('room-a');
    expect(Object.keys(old.decor).sort()).toEqual(['surf.shelf', 'sw.2']);
    // the window converts the arrangement (scene/freePlace.ts migrateDecor) and sends it as a
    // restore
    const migrated = {
      p1: { item: 'pottedPlant', variant: null, at: floorAt(0.28, 6.5, 1) },
      p2: { item: 'books', variant: null, at: { k: 'top' as const, on: 'furn:shelf-cabinet', x: 0, z: 0, q: 0 } },
    };
    const spent = wallet(r);
    expect(r.svc.restore({ roomId: 'room-a', decor: migrated }).ok).toBe(true);
    const after = r.svc.styleOf('room-a');
    expect(Object.keys(after.decor)).toEqual(['p1', 'p2']);
    expect(after.stash).toEqual(old.stash);
    expect(wallet(r)).toBe(spent);
    // idempotent: the same call again changes nothing
    expect(r.svc.restore({ roomId: 'room-a', decor: migrated }).ok).toBe(true);
    expect(r.svc.styleOf('room-a')).toEqual(after);
    // and an older record, with spots, still reads (the other room is untouched)
    expect(r.svc.styleOf('room-b').decor).toEqual({});
  });

  it('refuses a restore that uses more than is owned, or a piece in a place of the wrong kind', () => {
    const r = rig(5_000);
    buyAt(r, floorAt(5, 5), 'pottedPlant');
    const two = { p1: { item: 'pottedPlant', variant: null, at: floorAt(5, 5) }, p2: { item: 'pottedPlant', variant: null, at: floorAt(6, 6) } };
    expect(r.svc.restore({ roomId: 'room-a', decor: two })).toEqual({ ok: false, code: 'changed' });
    expect(r.svc.styleOf('room-a').decor.p1!.at).toEqual(floorAt(5, 5));
  });
});
