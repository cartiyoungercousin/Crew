// Free placement, the part main and the window share (free.ts

import { describe, expect, it } from 'vitest';
import { countOf } from './account';
import {
  FREE_KEY,
  PLACE_TEXT,
  cleanAt,
  footprintSize,
  freeKindOf,
  freeTurns,
  hasTop,
  homeText,
  isRoomSurface,
  nextFreeKey,
  normalizeAt,
  sameAt,
  slotKindOf,
  surfaceAccepts,
  turnedSize,
  wallExtent,
  type FreeAt,
} from './free';
import { freeTurnChoices, freeVerdictFor } from './placement';
import { OFFICE_ITEMS, itemOf } from './shop';
import {
  MAX_DECOR,
  emptyStyle,
  freePlacementProblem,
  moveFree,
  normalizeStyle,
  placeBoughtFree,
  placeOwnedFree,
  quoteFree,
  removeFrom,
  restoreDecor,
  stashTotal,
  turnDecor,
  type PlacedDecor,
  type RoomStyle,
} from './style';

const floor = (x = 4, z = 4, q = 0): FreeAt => ({ k: 'floor', x, z, q });
const wall = (x = 3, y = 1.5): FreeAt => ({ k: 'wall', wall: 'z0', x, z: 0, y, q: 0 });
const top = (on = 'desk:0', x = 0, z = 0.6, q = 1): FreeAt => ({ k: 'top', on, x, z, q });
const room = (level = 2, stash: Record<string, number> = {}): RoomStyle => ({ ...emptyStyle(), level, stash });
const ok = (r: ReturnType<typeof placeOwnedFree>): RoomStyle => {
  if (!r.ok) throw new Error(`refused: ${r.code}`);
  return r.style;
};

describe('a stored position', () => {
  it('reads a sane position of each kind, rounded to a millimetre', () => {
    expect(normalizeAt({ k: 'floor', x: 4.00049, z: 3, q: 1 })).toEqual({ k: 'floor', x: 4, z: 3, q: 1 });
    expect(normalizeAt({ k: 'wall', wall: 'x0', x: 2.5, y: 1.6, q: 0 })).toEqual({ k: 'wall', wall: 'x0', x: 2.5, z: 0, y: 1.6, q: 0 });
    expect(normalizeAt({ k: 'top', on: 'desk:3', x: -0.2, z: 0.7, q: 2 })).toEqual({ k: 'top', on: 'desk:3', x: -0.2, z: 0.7, q: 2 });
  });

  it('drops a position that is not sane: a bad number, a turn that is not a quarter, a wall that is not one, a surface that is not a name', () => {
    for (const bad of [
      null,
      'x',
      { k: 'floor', x: Number.NaN, z: 1, q: 0 },
      { k: 'floor', x: 1, z: 1, q: 4 },
      { k: 'floor', x: 1, z: 1, q: 0.5 },
      { k: 'floor', x: 1e9, z: 1, q: 0 },
      { k: 'wall', wall: 'y0', x: 1, y: 1.5, q: 0 },
      { k: 'wall', wall: 'z0', x: 1, y: 9, q: 0 },
      { k: 'top', x: 0, z: 0, q: 0 },
      { k: 'top', on: 'a b/../c', x: 0, z: 0, q: 0 },
      { k: 'top', on: 'desk:0', x: 40, z: 0, q: 0 },
      { k: 'ceiling', x: 0, z: 0, q: 0 },
    ])
      expect(normalizeAt(bad), JSON.stringify(bad)).toBeNull();
  });

  it('keeps only the fields a kind uses, and compares two positions', () => {
    expect(cleanAt({ k: 'floor', x: 1, z: 2, q: 0, y: 9, wall: 'z0', on: 'p1' })).toEqual({ k: 'floor', x: 1, z: 2, q: 0 });
    expect(cleanAt({ k: 'top', x: 1, z: 2, q: 0, on: 'p1', y: 3 })).toEqual({ k: 'top', on: 'p1', x: 1, z: 2, q: 0 });
    expect(sameAt(floor(1, 2), floor(1, 2))).toBe(true);
    expect(sameAt(floor(1, 2), floor(1, 2.1))).toBe(false);
    expect(sameAt(floor(1, 2, 0), floor(1, 2, 1))).toBe(false);
    expect(sameAt(top('desk:0'), top('desk:1'))).toBe(false);
  });

  it('names the pieces and the room surfaces apart', () => {
    expect(FREE_KEY.test('p12')).toBe(true);
    expect(FREE_KEY.test('ne.3')).toBe(false);
    expect(isRoomSurface('desk:2') && isRoomSurface('furn:shelf-cabinet') && isRoomSurface('sill:1')).toBe(true);
    expect(isRoomSurface('p3')).toBe(false);
    expect(nextFreeKey({})).toBe('p1');
    expect(nextFreeKey({ p1: 1, p7: 1, 'ne.3': 1 })).toBe('p8');
  });
});

describe('what each piece is, as a place', () => {
  it('sends every piece of the shop to a kind of place: hung on a wall, on the floor (rugs too), or on a top', () => {
    for (const item of OFFICE_ITEMS) {
      const kind = freeKindOf(item);
      expect(['floor', 'wall', 'top']).toContain(kind);
      if (item.kinds.includes('wall')) expect(kind, item.id).toBe('wall');
      else if (item.kinds.includes('rug') || item.kinds.includes('floor')) expect(kind, item.id).toBe('floor');
      else expect(kind, item.id).toBe('top');
      expect(['wall', 'floor', 'rug', 'surface']).toContain(slotKindOf(item));
    }
  });

  it('gives every piece a size where it stands: floor pieces their own, the ones the catalog has no footprint for a default', () => {
    for (const item of OFFICE_ITEMS) {
      const s = footprintSize(item);
      expect(s.w, item.id).toBeGreaterThan(0.05);
      expect(s.d, item.id).toBeGreaterThan(0.01);
      if (freeKindOf(item) === 'floor') expect(item.size, `${item.id} stands on the floor`).not.toBeNull();
      if (freeKindOf(item) === 'wall') {
        const e = wallExtent(item);
        expect(e.along, item.id).toBeGreaterThan(0.1);
        expect(e.high, item.id).toBe(item.height);
      }
    }
    expect(turnedSize({ w: 2, d: 1 }, 1)).toEqual({ w: 1, d: 2 });
    expect(turnedSize({ w: 2, d: 1 }, 2)).toEqual({ w: 2, d: 1 });
  });

  it('turns a piece in quarters, except a hung one and a round one', () => {
    expect(freeTurns(itemOf('wingbackChair')!, { k: 'floor' })).toEqual([0, 1, 2, 3]);
    expect(freeTurns(itemOf('frameSquare')!, { k: 'wall' })).toEqual([0]);
    expect(freeTurns(itemOf('snakePlant')!, { k: 'floor' })).toEqual([0]);
    expect(freeTurnChoices('wingbackChair', 'floor')).toHaveLength(4);
    expect(freeTurnChoices('nothing', 'floor')).toEqual([0]);
  });

  it('knows which pieces carry a top, and what each kind of top takes', () => {
    for (const id of ['tableCoffee', 'sideTable', 'bookcaseOpen', 'kitchenCounterDressed']) expect(hasTop(itemOf(id)!), id).toBe(true);
    for (const id of ['pottedPlant', 'loungeSofa', 'frameSquare', 'rubberDuck']) expect(hasTop(itemOf(id)!), id).toBe(false);
    expect(surfaceAccepts('desk')).toContain('deskware');
    expect(surfaceAccepts('desk')).not.toContain('appliance');
    expect(surfaceAccepts('sill')).toContain('sillware');
    expect(surfaceAccepts('furniture')).toContain('appliance');
    expect(surfaceAccepts('counter')).toEqual(['appliance', 'desktoy']);
  });

  it('has a few plain words for every reason a place is refused, and says where a piece goes when it is pointed at the wrong sort of place', () => {
    for (const [code, text] of Object.entries(PLACE_TEXT)) {
      expect(text.length, code).toBeGreaterThan(8);
      expect(text.length, code).toBeLessThan(40);
      expect(text, code).not.toMatch(/spot|glow/i);
    }
    expect(homeText(itemOf('frameSquare')!)).toBe(PLACE_TEXT.not_wall);
    expect(homeText(itemOf('rubberDuck')!)).toBe(PLACE_TEXT.no_surface);
    expect(homeText(itemOf('pottedPlant')!)).toBe(PLACE_TEXT.not_floor);
  });
});

describe('putting a piece down at a free position', () => {
  it('puts an owned piece down as a new piece of its own, with its position, and takes one copy from storage', () => {
    const s = ok(placeOwnedFree(room(2, { 'pottedPlant|': 2 }), 'pottedPlant', null, floor()));
    expect(s.decor.p1).toEqual({ item: 'pottedPlant', variant: null, at: floor() });
    expect(s.stash['pottedPlant|']).toBe(1);
    const s2 = ok(placeOwnedFree(s, 'pottedPlant', null, floor(6, 6)));
    expect(Object.keys(s2.decor)).toEqual(['p1', 'p2']);
    expect(s2.stash['pottedPlant|']).toBeUndefined();
    expect(placeOwnedFree(s2, 'pottedPlant', null, floor(7, 7))).toEqual({ ok: false, code: 'not_owned' });
  });

  it('puts a bought piece down the same way (the Beans are taken by the caller), and never invents one the shop does not sell', () => {
    const s = ok(placeBoughtFree(room(2), 'fiddleFig', 'sage', floor()));
    expect(s.decor.p1).toMatchObject({ item: 'fiddleFig', variant: 'sage' });
    expect(placeBoughtFree(room(2), 'ghost', null, floor())).toMatchObject({ ok: false, code: 'unknown_item' });
    expect(placeBoughtFree(room(2), 'fiddleFig', 'no-such-look', floor())).toMatchObject({ ok: false, code: 'bad_variant' });
  });

  it('is open at Level 1 for the pieces that level opens, and refuses the ones it does not', () => {
    expect(placeBoughtFree(room(1), 'pottedPlant', null, floor())).toMatchObject({ ok: true });
    expect(placeBoughtFree(room(1), 'rubberDuck', null, top())).toMatchObject({ ok: true });
    expect(placeBoughtFree(room(1), 'frameSquare', null, wall())).toMatchObject({ ok: false, code: 'item_locked' });
    expect(placeBoughtFree(room(3), 'frameSquare', null, wall())).toMatchObject({ ok: true });
  });

  it('refuses a place of the wrong kind for the piece, with no spot table to ask', () => {
    expect(placeBoughtFree(room(6), 'frameSquare', null, floor())).toMatchObject({ ok: false, code: 'wrong_slot' });
    expect(placeBoughtFree(room(6), 'pottedPlant', null, wall())).toMatchObject({ ok: false, code: 'wrong_slot' });
    expect(placeBoughtFree(room(6), 'pottedPlant', null, top())).toMatchObject({ ok: false, code: 'wrong_slot' });
    expect(placeBoughtFree(room(6), 'rubberDuck', null, floor())).toMatchObject({ ok: false, code: 'wrong_slot' });
    expect(placeBoughtFree(room(6), 'pottedPlant', null, { k: 'floor', x: Number.NaN, z: 0, q: 0 })).toMatchObject({ ok: false, code: 'bad_request' });
  });

  it('puts a small piece on the top of a placed piece only while that piece stands', () => {
    expect(placeBoughtFree(room(6), 'rubberDuck', null, top('p1', 0, 0, 0))).toMatchObject({ ok: false, code: 'needs_anchor' });
    const withTable = ok(placeBoughtFree(room(6), 'tableCoffee', null, floor()));
    const s = ok(placeBoughtFree(withTable, 'rubberDuck', null, top('p1', 0, 0, 0)));
    expect(s.decor.p2!.at).toMatchObject({ k: 'top', on: 'p1' });
    // a desk or a sill is the room's own: always there
    expect(placeBoughtFree(room(2), 'rubberDuck', null, top('desk:2'))).toMatchObject({ ok: true });
  });

  it('puts what stands on a piece in storage when the piece is put away (nothing stays in a room unseen)', () => {
    let s = ok(placeBoughtFree(room(6), 'tableCoffee', null, floor()));
    s = ok(placeBoughtFree(s, 'rubberDuck', null, top('p1', 0, 0, 0)));
    const r = removeFrom(s, 'p1');
    expect(r.ok && Object.keys(r.style.decor)).toEqual([]);
    expect(r.ok && r.style.stash).toMatchObject({ 'tableCoffee|': 1, 'rubberDuck|': 1 });
  });

  it('quotes a purchase at a free position, and refuses a place that is not a place', () => {
    expect(quoteFree(room(2), 'fiddleFig', null, floor())).toEqual({ ok: true, quote: { price: itemOf('fiddleFig')!.price } });
    expect(quoteFree(room(2), 'fiddleFig', null, wall())).toMatchObject({ ok: false, code: 'wrong_slot' });
    expect(quoteFree(room(2), 'fiddleFig', null, 'here')).toMatchObject({ ok: false, code: 'bad_request' });
  });

  it('fills a room to MAX_DECOR and no further', () => {
    let s = room(10);
    for (let i = 0; i < MAX_DECOR; i++) s = ok(placeBoughtFree(s, 'books', null, top('desk:0', 0, 0.6, 0)));
    expect(Object.keys(s.decor)).toHaveLength(MAX_DECOR);
    expect(placeBoughtFree(s, 'books', null, top('desk:0', 0, 0.6, 0))).toEqual({ ok: false, code: 'full' });
  });
});

describe('moving, turning and undoing a free piece', () => {
  const base = (): RoomStyle => ok(placeBoughtFree(room(6), 'loungeSofa', null, floor(5, 5)));

  it('moves a piece to a new position under the same key, free', () => {
    const r = moveFree(base(), 'p1', floor(8, 6, 2));
    expect(r.ok && r.style.decor.p1!.at).toEqual(floor(8, 6, 2));
    expect(moveFree(base(), 'p9', floor())).toEqual({ ok: false, code: 'empty_slot' });
    expect(moveFree(base(), 'p1', wall())).toMatchObject({ ok: false, code: 'wrong_slot' });
  });

  it('takes the things on a table along when it moves (they are in the table’s own frame), and puts them away when it goes', () => {
    let s = ok(placeBoughtFree(room(6), 'tableCoffee', null, floor()));
    s = ok(placeBoughtFree(s, 'rubberDuck', null, top('p1', 0.1, 0.05, 0)));
    const moved = moveFree(s, 'p1', floor(9, 9, 1));
    expect(moved.ok && moved.style.decor.p2!.at).toMatchObject({ k: 'top', on: 'p1', x: 0.1, z: 0.05 });
    expect(moveFree(s, 'p1', top('p1', 0, 0, 0))).toMatchObject({ ok: false });
    // a table cannot move onto its own top
    expect(moveFree(s, 'p1', { k: 'top', on: 'p1', x: 0, z: 0, q: 0 })).toMatchObject({ ok: false, code: 'wrong_slot' });
  });

  it('turns a free piece to the way it faces, and refuses a piece that looks the same every way', () => {
    const t = turnDecor(base(), 'p1', 3);
    expect(t.ok && t.style.decor.p1!.at!.q).toBe(3);
    expect(turnDecor(base(), 'p1', 4)).toEqual({ ok: false, code: 'bad_request' });
    const plant = ok(placeBoughtFree(room(6), 'snakePlant', null, floor()));
    expect(turnDecor(plant, 'p1', 2)).toEqual({ ok: false, code: 'cannot_turn' });
    expect(turnDecor(plant, 'p1', 0)).toMatchObject({ ok: true });
    expect(turnDecor(base(), 'p5', 1)).toEqual({ ok: false, code: 'empty_slot' });
  });

  it('undoes: an earlier arrangement comes back, if it uses no more than is owned and every piece is of the right kind', () => {
    const before = base();
    const after = ok(moveFree(before, 'p1', floor(9, 9)) as ReturnType<typeof placeOwnedFree>);
    const back = restoreDecor(after, before.decor);
    expect(back.ok && back.style.decor.p1!.at).toEqual(floor(5, 5));
    // more than owned: refused
    const twice: Record<string, PlacedDecor> = { ...before.decor, p2: before.decor.p1! };
    expect(restoreDecor(after, twice)).toEqual({ ok: false, code: 'changed' });
    // a piece in the wrong kind of place: dropped by the read, so what is left must be owned:
    // refused or without it
    const wrong: Record<string, PlacedDecor> = { p1: { item: 'loungeSofa', variant: null, at: wall() } };
    const r = restoreDecor(after, wrong);
    expect(r.ok && Object.keys(r.style.decor)).not.toContain('p1');
  });

  it('keeps the storage right through any run of changes: nothing is made or lost', () => {
    const owned = { 'loungeSofa|': 1 };
    let s: RoomStyle = { ...room(6), stash: { ...owned } };
    s = ok(placeOwnedFree(s, 'loungeSofa', null, floor(5, 5)));
    expect(countOf(s.decor, s.stash)).toEqual(owned);
    s = ok(moveFree(s, 'p1', floor(6, 6)) as ReturnType<typeof placeOwnedFree>);
    expect(countOf(s.decor, s.stash)).toEqual(owned);
    const away = removeFrom(s, 'p1');
    expect(away.ok && stashTotal(away.style)).toBe(1);
  });
});

describe('a room saved before free placement, and one saved with it', () => {
  it('reads a room dressed the old way exactly as it did: the spots, the turns, the storage', () => {
    const raw = {
      level: 6,
      decor: { 'ne.3': { item: 'bookcaseOpen', variant: null }, 'island.table': { item: 'tableCoffee', variant: null, turn: 2 } },
      stash: { 'pottedPlant|': 1 },
      view: 'none',
      mood: 'default',
      theme: null,
    };
    const s = normalizeStyle(raw);
    expect(s.decor['ne.3']).toEqual({ item: 'bookcaseOpen', variant: null });
    expect(s.decor['island.table']).toEqual({ item: 'tableCoffee', variant: null, turn: 2 });
    expect(s.stash).toEqual({ 'pottedPlant|': 1 });
    expect(s.decor['ne.3']!.at).toBeUndefined();
  });

  it('reads a free piece back, and drops a position that is not sane into storage (nothing bought is lost)', () => {
    const raw = {
      level: 6,
      decor: {
        p1: { item: 'pottedPlant', variant: null, at: { k: 'floor', x: 4, z: 4, q: 1 } },
        p2: { item: 'pottedPlant', variant: null, at: { k: 'wall', wall: 'z0', x: 1, y: 1.5, q: 0 } },
        p3: { item: 'pottedPlant', variant: null, at: { k: 'floor', x: Number.NaN, z: 4, q: 0 } },
        p4: { item: 'pottedPlant', variant: null },
      },
      stash: {},
      view: 'none',
      mood: 'default',
      theme: null,
    };
    const s = normalizeStyle(raw);
    expect(s.decor.p1!.at).toEqual({ k: 'floor', x: 4, z: 4, q: 1 });
    expect(s.decor.p2).toBeUndefined(); // a plant cannot hang on a wall
    expect(s.decor.p3).toBeUndefined();
    expect(s.decor.p4).toBeUndefined();
    expect(s.stash['pottedPlant|']).toBe(3);
  });

  it('is stable: reading what was read changes nothing', () => {
    let s = ok(placeBoughtFree(room(6, {}), 'tableCoffee', null, floor(5, 5, 1)));
    s = ok(placeBoughtFree(s, 'rubberDuck', null, top('p1', 0.1, 0, 0)));
    s = ok(placeBoughtFree(s, 'frameSquare', null, wall(4, 1.6)));
    const once = normalizeStyle(JSON.parse(JSON.stringify(s)), 6);
    expect(once.decor).toEqual(s.decor);
    expect(normalizeStyle(JSON.parse(JSON.stringify(once)), 6)).toEqual(once);
  });

  it('keeps old and free pieces side by side in one room', () => {
    const raw = {
      level: 6,
      decor: { 'ne.3': { item: 'bookcaseOpen', variant: null }, p1: { item: 'pottedPlant', variant: null, at: { k: 'floor', x: 4, z: 4, q: 0 } } },
      stash: {},
      view: 'none',
      mood: 'default',
      theme: null,
    };
    expect(Object.keys(normalizeStyle(raw).decor).sort()).toEqual(['ne.3', 'p1']);
  });
});

describe('the words and the checks main and the window agree on', () => {
  it('refuses a locked piece with the level that opens it, and a piece with nowhere to stand with where it goes', () => {
    const style = room(2);
    expect(freeVerdictFor(style, 'frameSquare', null, wall())).toMatchObject({ ok: false, code: 'item_locked', text: 'Opens at Level 3.' });
    expect(freeVerdictFor(style, 'pottedPlant', null, wall())).toMatchObject({ ok: false, code: 'wrong_kind', text: PLACE_TEXT.not_floor });
    expect(freeVerdictFor(style, 'rubberDuck', null, floor())).toMatchObject({ ok: false, text: PLACE_TEXT.no_surface });
    expect(freeVerdictFor(style, 'frameSquare', null, floor())).toMatchObject({ ok: false });
    expect(freeVerdictFor(style, 'pottedPlant', null, floor())).toEqual({ ok: true, code: 'ok', text: '' });
    expect(freeVerdictFor(style, 'ghost', null, floor()).ok).toBe(false);
  });

  it('needs the table to be there for what stands on it, except while it is the one being moved', () => {
    const style = room(6);
    expect(freeVerdictFor(style, 'rubberDuck', null, top('p1', 0, 0, 0))).toMatchObject({ ok: false, code: 'needs_anchor' });
    const withTable = ok(placeBoughtFree(style, 'tableCoffee', null, floor()));
    expect(freeVerdictFor(withTable, 'rubberDuck', null, top('p1', 0, 0, 0)).ok).toBe(true);
    expect(freeVerdictFor(withTable, 'rubberDuck', null, top('p1', 0, 0, 0), { moving: 'p1' }).ok).toBe(false);
  });

  it('has the same answer from the shared check as from putting the piece down', () => {
    for (const item of OFFICE_ITEMS.filter((i) => !i.retired).slice(0, 40)) {
      const at = freeKindOf(item) === 'wall' ? wall() : freeKindOf(item) === 'top' ? top() : floor();
      const style = room(10, { [`${item.id}|`]: 1 });
      const problem = freePlacementProblem(style, item.id, null, at);
      const verdict = freeVerdictFor(style, item.id, null, at);
      expect(verdict.ok, item.id).toBe(problem === null);
      expect(placeOwnedFree(style, item.id, null, at).ok, item.id).toBe(problem === null);
    }
  });
});
