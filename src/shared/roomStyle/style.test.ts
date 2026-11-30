import { describe, expect, it } from 'vitest';
import { OFFICE_ITEMS, itemOf, priceOf, stashKey } from './shop';
import { stepCost } from './levels';
import { allSlotIds, slotInfo } from './slots';
import {
  MAX_DECOR,
  emptyStyle,
  levelUp,
  normalizeStyle,
  placeBought,
  placeOwned,
  placementProblem,
  quoteDecor,
  quoteLevel,
  removeFrom,
  setOption,
  stashTotal,
  STYLE_ERROR_TEXT,
  supportMet,
  type RoomStyle,
  type StyleError,
} from './style';

const at = (level: number): RoomStyle => ({ ...emptyStyle(), level });
const ok = (r: { ok: boolean }): RoomStyle => {
  if (!r.ok) throw new Error('expected ok');
  return (r as { ok: true; style: RoomStyle }).style;
};

describe('placement rules', () => {
  it('starts bare at level 1, where nothing can be placed', () => {
    const s = emptyStyle();
    expect(s).toEqual({
      level: 1,
      decor: {},
      stash: {},
      view: 'none',
      mood: 'default',
      theme: null,
    });
    expect(placementProblem(s, 'sw.2', 'pottedPlant', null)).toBe('slot_locked');
  });

  it('opens a spot only at its level, and an item only at its own', () => {
    expect(placementProblem(at(2), 'surf.shelf', 'plantSmall1', null)).toBeNull();
    expect(placementProblem(at(4), 'sw.2', 'pottedPlant', null)).toBeNull();
    expect(placementProblem(at(2), 'wall.z-0', 'frameSquare', null)).toBe('slot_locked'); // walls open at 3
    expect(placementProblem(at(3), 'wall.z-0', 'frameSquare', 'dusk')).toBeNull();
    expect(placementProblem(at(5), 'sw.3', 'bookcaseOpen', null)).toBe('slot_locked'); // the third cell is metre three
    expect(placementProblem(at(5), 'ne.2', 'bookcaseOpen', null)).toBe('item_locked');
    expect(placementProblem(at(6), 'ne.3', 'bookcaseOpen', 'walnut')).toBeNull();
    expect(placementProblem(at(6), 'island.sofa', 'loungeSofa', 'sage')).toBeNull();
    expect(placementProblem(at(6), 'island.chair-e', 'loungeChair', null)).toBe('slot_locked');
    expect(placementProblem(at(8), 'ne.4', 'aquarium', 'brass')).toBeNull();
  });

  it('refuses the wrong kind, the wrong look and nonsense, with a reason for each', () => {
    expect(placementProblem(at(6), 'ne.3', 'loungeSofa', null)).toBe('wrong_slot');
    expect(placementProblem(at(6), 'island.sofa', 'pottedPlant', null)).toBe('wrong_slot');
    expect(placementProblem(at(6), 'rug.island', 'rugDoormat', null)).toBe('wrong_slot');
    expect(placementProblem(at(6), 'surf.desk-0', 'lampRoundFloor', null)).toBe('wrong_slot');
    expect(placementProblem(at(6), 'island.sofa', 'loungeSofa', 'brass')).toBe('bad_variant');
    expect(placementProblem(at(6), 'nope', 'loungeSofa', null)).toBe('unknown_slot');
    expect(placementProblem(at(6), 'corner.e1-0', 'pottedPlant', null)).toBe('unknown_slot');
    expect(placementProblem(at(6), 'island.sofa', 'nothing', null)).toBe('unknown_item');
    expect(placementProblem(at(6), 7, 'loungeSofa', null)).toBe('bad_request');
    expect(placementProblem(at(6), 'island.sofa', 'loungeSofa', 5)).toBe('bad_request');
    for (const code of Object.keys(STYLE_ERROR_TEXT) as StyleError[]) {
      expect(STYLE_ERROR_TEXT[code].length).toBeGreaterThan(5);
      expect(STYLE_ERROR_TEXT[code].endsWith('.')).toBe(true);
    }
  });

  it('quotes the real price, premium finishes included, or says why not', () => {
    expect(quoteDecor(at(4), 'sw.2', 'pottedPlant', null)).toEqual({
      ok: true,
      quote: { price: priceOf(itemOf('pottedPlant')!, null) },
    });
    expect(quoteDecor(at(6), 'read.side', 'lampRoundFloor', 'brass')).toEqual({
      ok: true,
      quote: { price: priceOf(itemOf('lampRoundFloor')!, 'brass') },
    });
    expect(quoteDecor(at(1), 'sw.2', 'pottedPlant', null)).toEqual({
      ok: false,
      code: 'slot_locked',
    });
  });

  it('quotes the next level and stops at the top', () => {
    expect(quoteLevel(at(1))).toEqual({ toLevel: 2, price: stepCost(2) });
    expect(quoteLevel(at(9))).toEqual({ toLevel: 10, price: stepCost(10) });
    expect(quoteLevel(at(10))).toBeNull();
  });
});

describe('placing, swapping and removing', () => {
  it('puts a bought item in a slot, and a swap sends the old one to the stash (nothing is lost)', () => {
    const first = ok(placeBought(at(4), 'sw.2', 'pottedPlant', null));
    expect(first.decor['sw.2']).toEqual({ item: 'pottedPlant', variant: null });
    expect(first.stash).toEqual({});
    const swapped = ok(placeBought(first, 'sw.2', 'fiddleFig', 'sage'));
    expect(swapped.decor['sw.2']).toEqual({ item: 'fiddleFig', variant: 'sage' });
    expect(swapped.stash).toEqual({ [stashKey('pottedPlant', null)]: 1 });
  });

  it('places something owned for free, using up one from the stash', () => {
    let s = at(6);
    s = ok(placeBought(s, 'sw.2', 'pottedPlant', null));
    s = ok(removeFrom(s, 'sw.2'));
    expect(s.decor).toEqual({});
    expect(s.stash).toEqual({ 'pottedPlant|': 1 });
    const again = ok(placeOwned(s, 'ne.3', 'pottedPlant', null));
    expect(again.decor['ne.3']).toEqual({ item: 'pottedPlant', variant: null });
    expect(again.stash).toEqual({});
    expect(stashTotal(again)).toBe(0);
  });

  it('refuses to place what the room does not own', () => {
    expect(placeOwned(at(4), 'sw.2', 'pottedPlant', null)).toEqual({
      ok: false,
      code: 'not_owned',
    });
  });

  it('keeps several of the same look, and swaps through the stash both ways', () => {
    let s = at(6);
    s = ok(placeBought(s, 'ne.3', 'pottedPlant', null));
    s = ok(placeBought(s, 'sw.2', 'pottedPlant', null));
    s = ok(removeFrom(s, 'ne.3'));
    s = ok(removeFrom(s, 'sw.2'));
    expect(s.stash['pottedPlant|']).toBe(2);
    s = ok(placeOwned(s, 'ne.3', 'pottedPlant', null));
    expect(s.stash['pottedPlant|']).toBe(1);
    // putting a cactus where the plant stands sends the plant back
    s = ok(placeBought(s, 'ne.3', 'cactusTall', null));
    expect(s.stash['pottedPlant|']).toBe(2);
  });

  it('says so when a slot is empty, and never mutates its input', () => {
    expect(removeFrom(at(2), 'sw.2')).toEqual({ ok: false, code: 'empty_slot' });
    expect(removeFrom(at(2), 'nope')).toEqual({ ok: false, code: 'unknown_slot' });
    const before = at(2);
    const frozen = JSON.stringify(before);
    placeBought(before, 'surf.shelf', 'plantSmall1', null);
    levelUp(before);
    setOption(before, 'view', 'city');
    setOption(before, 'theme', 'studio');
    expect(JSON.stringify(before)).toBe(frozen);
  });

  it('caps what a room can hold', () => {
    const s = at(10);
    for (let i = 0; i < MAX_DECOR; i++)
      s.decor[`wall.z-${i % 12}-x${i}`] = { item: 'frameSquare', variant: null };
    expect(Object.keys(s.decor).length).toBe(MAX_DECOR);
    expect(placeBought(s, 'sw.2', 'pottedPlant', null)).toEqual({ ok: false, code: 'full' });
  });
});

describe('levels and options', () => {
  it('goes up one level and no further than ten', () => {
    const r = levelUp(at(9));
    expect(r.ok && r.style.level).toBe(10);
    expect(levelUp(at(10))).toEqual({ ok: false, code: 'max_level' });
  });

  it('opens window views at level 4 and moods at 7, and rejects unknown choices', () => {
    expect(setOption(at(3), 'view', 'city')).toEqual({ ok: false, code: 'option_locked' });
    const city = setOption(at(4), 'view', 'city');
    expect(city.ok && city.style.view).toBe('city');
    expect(setOption(at(4), 'view', 'none').ok).toBe(true);
    expect(setOption(at(6), 'mood', 'neon')).toEqual({ ok: false, code: 'option_locked' });
    const neon = setOption(at(7), 'mood', 'neon');
    expect(neon.ok && neon.style.mood).toBe('neon');
    expect(setOption(at(7), 'mood', 'disco')).toEqual({ ok: false, code: 'bad_option' });
    expect(setOption(at(7), 'size', 'big')).toEqual({ ok: false, code: 'bad_request' });
  });

  it('lets the owner pick any theme the room has reached, and a level up shows the new level theme', () => {
    expect(setOption(at(3), 'theme', 'library')).toEqual({ ok: false, code: 'option_locked' });
    expect(setOption(at(3), 'theme', 'nope')).toEqual({ ok: false, code: 'bad_option' });
    const older = ok(setOption(at(4), 'theme', 'studio'));
    expect(older.theme).toBe('studio');
    // the pick of the room's own level's theme is just following the level
    expect(ok(setOption(older, 'theme', 'garden')).theme).toBeNull();
    expect(ok(setOption(older, 'theme', 'auto')).theme).toBeNull();
    // a level up ends a pick: the room shows its new theme
    expect(ok(levelUp(older)).theme).toBeNull();
    // and a pick changes nothing the user put out
    const dressed = ok(placeBought(at(4), 'sw.2', 'pottedPlant', null));
    const picked = ok(setOption(dressed, 'theme', 'studio'));
    expect(picked.decor).toEqual(dressed.decor);
    expect(picked.stash).toEqual(dressed.stash);
  });

  it('lets a reward theme be picked at any level only when its reward is unlocked, and keeps it through a level up', () => {
    const unlocked = ['treehouse-office'];
    for (const level of [1, 5, 10]) {
      expect(setOption(at(level), 'theme', 'treehouse')).toEqual({
        ok: false,
        code: 'reward_locked',
      });
      expect(setOption(at(level), 'theme', 'treehouse', ['ember'])).toEqual({
        ok: false,
        code: 'reward_locked',
      });
      expect(ok(setOption(at(level), 'theme', 'treehouse', unlocked)).theme).toBe('treehouse');
    }
    const picked = ok(setOption(at(3), 'theme', 'treehouse', unlocked));
    expect(ok(levelUp(picked)).theme).toBe('treehouse');
    expect(ok(setOption(picked, 'theme', 'auto', unlocked)).theme).toBeNull();
    expect(ok(setOption(picked, 'theme', 'coffee', unlocked)).theme).toBeNull();
    expect(STYLE_ERROR_TEXT.reward_locked).toBe('This one is not available yet.');
  });

  it('reads a stored reward theme back at any level (whether it shows is the unlocked check, not storage)', () => {
    expect(normalizeStyle({ level: 1, theme: 'treehouse' }).theme).toBe('treehouse');
    expect(normalizeStyle({ level: 7, theme: 'treehouse' }).theme).toBe('treehouse');
  });
});

describe('reading a stored style defensively', () => {
  it('drops anything it does not understand and keeps the rest', () => {
    const s = normalizeStyle({
      level: 7,
      view: 'sea',
      mood: 'fairy',
      theme: 'garden',
      decor: {
        'ne.3': { item: 'pottedPlant', variant: 'sage' },
        'ne.4': { item: 'ghost', variant: null },
        nope: { item: 'pottedPlant', variant: null },
        'sw.2': { item: 'pottedPlant', variant: 'brass' },
        'wall.z-0': 'x',
      },
      stash: {
        'pottedPlant|': 3,
        'ghost|': 1,
        'pottedPlant|brass': 1,
        'fernBig|': -2,
        'fernBig|x': 1.5,
      },
    });
    expect(s.level).toBe(7);
    expect(s.view).toBe('sea');
    expect(s.mood).toBe('fairy');
    expect(s.theme).toBe('garden');
    expect(s.decor).toEqual({ 'ne.3': { item: 'pottedPlant', variant: 'sage' } });
    // an item in a spot that is not one is not dropped: it goes to the stash
    expect(s.stash['pottedPlant|']).toBe(4);
    expect(s.stash).not.toHaveProperty('ghost|');
  });

  it('falls back to a bare level 1 room for garbage, and never trusts an option above its level', () => {
    for (const bad of [null, undefined, 7, 'x', [], { level: 99 }, { level: '3' }])
      expect(normalizeStyle(bad)).toEqual(emptyStyle());
    expect(
      normalizeStyle({ level: 3, view: 'city', mood: 'neon', theme: 'library' }),
    ).toMatchObject({
      level: 3,
      view: 'none',
      mood: 'default',
      theme: null,
    });
  });
});

describe('a room saved under the old grid layout (the migration, with no stored version)', () => {
  const old = (
    level: number,
    decor: RoomStyle['decor'],
    stash: RoomStyle['stash'] = {},
  ): unknown => ({
    level,
    view: 'none',
    mood: 'default',
    decor,
    stash,
  });

  it('moves a plant from an old floor spot to a plant cell that takes it', () => {
    const s = normalizeStyle(old(4, { 'corner.e1-0': { item: 'pottedPlant', variant: null } }));
    expect(s.decor).toEqual({ 'sw.2': { item: 'pottedPlant', variant: null } });
    expect(s.stash).toEqual({});
  });

  it('moves a sofa to the island, a rug to a rug spot, a bookcase to a wall cell', () => {
    const s = normalizeStyle(
      old(8, {
        'lounge.s0': { item: 'loungeSofa', variant: 'sage' },
        'rug.e0': { item: 'rugRunner', variant: null },
        'corner.e2-3': { item: 'bookcaseOpen', variant: 'walnut' },
        'corner.s1-0': { item: 'quiltBasket', variant: null },
      }),
    );
    expect(s.decor['island.sofa']).toEqual({ item: 'loungeSofa', variant: 'sage' });
    expect(s.decor['rug.lounge']).toEqual({ item: 'rugRunner', variant: null });
    expect(s.decor['ne.2']).toEqual({ item: 'bookcaseOpen', variant: 'walnut' });
    expect(s.decor['sw.4']).toEqual({ item: 'quiltBasket', variant: null });
    expect(s.stash).toEqual({});
  });

  it('puts what has no spot left in the stash, never nowhere', () => {
    const s = normalizeStyle(
      old(2, {
        'lounge.s0': { item: 'loungeSofa', variant: null },
        'corner.e1-0': { item: 'bookcaseClosedWide', variant: null },
        'corner.e1-1': { item: 'pottedPlant', variant: null },
        'corner.e1-2': { item: 'pottedPlant', variant: null },
      }),
    );
    // no plant spot is open at Level 2 (the new metre is the side doors'): both plants are kept in
    // storage
    expect(s.decor).toEqual({});
    expect(s.stash['pottedPlant|']).toBe(2);
    expect(s.stash['loungeSofa|']).toBe(1);
    expect(s.stash['bookcaseClosedWide|']).toBe(1);
  });

  it('sends an item the spot no longer takes to the stash (a plant on a desk, hooks far from the door)', () => {
    const s = normalizeStyle(
      old(
        4,
        {
          'surf.desk-0': { item: 'plantSmall1', variant: null },
          'surf.desk-1': { item: 'books', variant: null },
          'wall.z-30': { item: 'coatHooks', variant: null },
          'wall.z-3': { item: 'coatHooks', variant: null },
        },
        { 'fernBig|': 1 },
      ),
    );
    expect(s.decor).toEqual({
      'surf.desk-1': { item: 'books', variant: null },
      'wall.z-3': { item: 'coatHooks', variant: null },
    });
    expect(s.stash).toEqual({ 'plantSmall1|': 1, 'coatHooks|': 1, 'fernBig|': 1 });
  });

  it('loses nothing: every item that went in comes out in a spot or in the stash, and a second read changes nothing', () => {
    const decor: RoomStyle['decor'] = {};
    const legacy = [
      'corner.e1-0',
      'corner.e1-1',
      'corner.e2-0',
      'corner.s1-0',
      'corner.s2-4',
      'corner.s3-2',
      'lounge.s0',
      'lounge.s1',
      'lounge.e0',
      'lounge.e1',
      'rug.e0',
      'rug.s0',
    ];
    const things: [string, string | null][] = [
      ['pottedPlant', null],
      ['fiddleFig', 'sage'],
      ['lampRoundFloor', 'brass'],
      ['bookcaseOpen', 'walnut'],
      ['loungeChair', 'slate'],
      ['quiltBasket', 'rose'],
      ['loungeSofa', 'sage'],
      ['loungeDesignSofa', 'navy'],
      ['loungeSofaLong', null],
      ['aquarium', null],
      ['rugRectangle', 'slate'],
      ['rugRunner', null],
    ];
    legacy.forEach((id, i) => {
      const [item, variant] = things[i]!;
      decor[id] = { item, variant };
    });
    decor['wall.z-12'] = { item: 'frameWide', variant: 'autumn' };
    const count = (s: RoomStyle): number => Object.keys(s.decor).length + stashTotal(s);
    for (const level of [2, 4, 6, 8, 10]) {
      const s = normalizeStyle(old(level, decor));
      expect(count(s), `Level ${level}`).toBe(Object.keys(decor).length);
      for (const [slot, d] of Object.entries(s.decor)) {
        expect(slotInfo(slot), slot).not.toBeNull();
        expect(allSlotIds()).toContain(slot);
        expect(OFFICE_ITEMS.some((i) => i.id === d.item)).toBe(true);
      }
      expect(normalizeStyle(s)).toEqual(s);
    }
  });
});

describe('a piece that belongs with another', () => {
  it('is offered only while its anchor stands there (and, for the espresso machine, a coffee station)', () => {
    const lamp = slotInfo('island.lamp')!.support;
    expect(supportMet(null, {})).toBe(true);
    expect(supportMet(lamp, {})).toBe(false);
    const sofa1 = { 'island.sofa': { item: 'loungeSofa', variant: null } };
    // the chain counts: a sofa whose table is missing does not hold a lamp up
    expect(supportMet(lamp, sofa1)).toBe(false);
    const chain = {
      ...sofa1,
      'island.table': { item: 'tableCoffee', variant: null },
      'rug.island': { item: 'rugRectangle', variant: null },
    };
    expect(supportMet(lamp, chain)).toBe(true);
    const machine = slotInfo('surf.coffee')!.support;
    expect(supportMet(machine, { 'ne.2': { item: 'bookcaseOpenLow', variant: null } })).toBe(false);
    expect(supportMet(machine, { 'ne.2': { item: 'kitchenCounterDressed', variant: null } })).toBe(
      true,
    );
    // a group starts with its rug: the table needs it, the sofa needs the table
    const table = slotInfo('island.table')!.support;
    expect(supportMet(table, {})).toBe(false);
    expect(supportMet(table, { 'rug.island': { item: 'rugRectangle', variant: null } })).toBe(true);
    const sofa = slotInfo('island.sofa')!.support;
    expect(supportMet(sofa, { 'rug.island': { item: 'rugRectangle', variant: null } })).toBe(false);
    expect(supportMet(sofa, { 'island.table': { item: 'tableCoffee', variant: null } })).toBe(
      false,
    ); // the table has no rug yet
    expect(
      supportMet(sofa, {
        'rug.island': { item: 'rugRectangle', variant: null },
        'island.table': { item: 'tableCoffee', variant: null },
      }),
    ).toBe(true);
  });
});
