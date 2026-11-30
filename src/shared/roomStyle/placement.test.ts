import { describe, expect, it } from 'vitest';
import { nextTurn, turnChoices, verdictFor } from './placement';
import { itemOf, turnAllowed, turnsOf } from './shop';
import { slotInfo } from './slots';
import {
  emptyStyle,
  moveDecor,
  normalizeStyle,
  placeBought,
  placeOwned,
  removeFrom,
  restoreDecor,
  turnDecor,
  type RoomStyle,
} from './style';

const at = (level: number, decor: RoomStyle['decor'] = {}, stash: RoomStyle['stash'] = {}): RoomStyle => ({
  ...emptyStyle(),
  level,
  decor,
  stash,
});
const ok = (r: ReturnType<typeof moveDecor>): RoomStyle => {
  if (!r.ok) throw new Error(`refused: ${r.code}`);
  return r.style;
};

describe('why a piece cannot go there, in a few words', () => {
  const style = at(10);
  const say = (slot: string, item: string, variant: string | null = null): string =>
    verdictFor(style, slot, item, variant).text;

  it('says nothing when it fits', () => {
    expect(verdictFor(style, 'sw.2', 'pottedPlant', null)).toEqual({ ok: true, code: 'ok', text: '' });
  });

  it('says where a piece does go when the kind is wrong', () => {
    expect(say('wall.z-0', 'pottedPlant')).toBe('This goes on the floor.');
    expect(say('sw.2', 'frameWide', 'autumn')).toBe('This goes on a wall.');
    expect(say('sw.2', 'rugRectangle')).toBe('This goes on a rug spot.');
    expect(say('surf.desk-0', 'bookcaseOpen')).toBe('This goes on the floor.');
  });

  it('names what does not go among the pieces of the right kind', () => {
    expect(say('ne.4', 'pottedPlant')).toBe('Plants do not go here.');
    expect(say('sw.2', 'loungeChair')).toBe('Armchairs do not go here.');
  });

  it('says when a piece or a spot is not open yet, and when a spot waits for another piece', () => {
    expect(verdictFor(at(2), 'surf.desk-0', 'rubberDuck', null)).toMatchObject({ ok: true });
    expect(verdictFor(at(3), 'sw.2', 'pottedPlant', null)).toEqual({
      ok: false,
      code: 'slot_locked',
      text: 'This spot opens at Level 4.',
    });
    expect(verdictFor(at(4), 'sw.2', 'loungeSofa', null).text).not.toBe('');
    const noSofa = verdictFor(at(10), 'island.lamp', 'tripodLamp', null, {
      labelOf: () => 'Lounge: sofa',
    });
    expect(noSofa).toMatchObject({ ok: false, code: 'needs_anchor' });
    expect(noSofa.text).toBe('Fill Lounge: sofa first.');
  });

  it('says too big and too tall', () => {
    expect(say('surf.desk-0', 'loungeSofa')).toMatch(/goes on the floor|too big|too tall/i);
    expect(say('sill.0-0', 'plushBear')).toBe('Too big for this spot.');
  });

  it('keeps every reason short enough for a hint that follows the pointer', () => {
    for (const slot of ['wall.z-0', 'sw.2', 'ne.4', 'surf.desk-0', 'rug.lounge', 'sill.0-0'])
      for (const item of ['pottedPlant', 'frameWide', 'loungeSofa', 'rugRectangle', 'lampRoundTable'])
        expect(say(slot, item).length).toBeLessThan(40);
  });
});

describe('turning', () => {
  it('turns a piece only where its footprint still fits the spot, and never against a wall', () => {
    const desk = slotInfo('surf.desk-0')!;
    const radio = itemOf('radio')!;
    expect(turnsOf(radio, desk)).toEqual([0, 1, 2, 3]); // a small piece on a desk faces any way
    expect(turnsOf(itemOf('frameWide')!, slotInfo('wall.z-0')!)).toEqual([0]);
    expect(turnsOf(itemOf('bookcaseOpen')!, slotInfo('ne.3')!)).toEqual([0]); // back to the wall
    expect(turnsOf(itemOf('pottedPlant')!, slotInfo('plaza.fern')!)).toEqual([0, 2, 1, 3].sort());
    expect(turnAllowed(radio, desk, 3)).toBe(true);
    expect(turnAllowed(radio, desk, 4)).toBe(false);
    expect(turnAllowed(radio, desk, 1.5)).toBe(false);
  });

  it('offers the next allowed turn and wraps round', () => {
    expect(nextTurn(0, [0, 2])).toBe(2);
    expect(nextTurn(2, [0, 2])).toBe(0);
    expect(nextTurn(0, [0, 1, 2, 3])).toBe(1);
    expect(nextTurn(3, [0, 1, 2, 3])).toBe(0);
    expect(nextTurn(0, [0])).toBe(0);
    expect(turnChoices('frameWide', 'wall.z-0')).toEqual([0]);
  });

  it('keeps a turn in the stored room and drops one the spot cannot take', () => {
    const turned = ok(
      placeBought(at(2), 'surf.desk-0', 'books', null, 1),
    );
    expect(turned.decor['surf.desk-0']).toEqual({ item: 'books', variant: null, turn: 1 });
    expect(turnDecor(at(10, { 'ne.3': { item: 'bookcaseOpen', variant: null } }), 'ne.3', 1)).toEqual({
      ok: false,
      code: 'cannot_turn',
    });
    // an unturned piece is stored exactly as before turns existed
    expect(ok(placeBought(at(2), 'surf.desk-0', 'books', null)).decor['surf.desk-0']).toEqual({
      item: 'books',
      variant: null,
    });
    const read = normalizeStyle({
      level: 10,
      decor: {
        'surf.desk-0': { item: 'books', variant: null, turn: 3 },
        'ne.3': { item: 'bookcaseOpen', variant: null, turn: 1 },
      },
    });
    expect(read.decor['surf.desk-0']?.turn).toBe(3);
    expect(read.decor['ne.3']).toEqual({ item: 'bookcaseOpen', variant: null });
  });
});

describe('moving, swapping, putting away and undoing', () => {
  const two = at(10, {
    'ne.3': { item: 'bookcaseOpen', variant: null },
    'ne.4': { item: 'aquarium', variant: null },
    'sw.2': { item: 'pottedPlant', variant: null },
  });

  it('moves a piece to an empty spot, free, losing nothing', () => {
    const s = ok(moveDecor(two, 'sw.2', 'ne.3'));
    // ne.3 takes a plant: the bookcase that stood there went back to sw.2 (it fits there), or to
    // storage
    expect(s.decor['ne.3']).toEqual({ item: 'pottedPlant', variant: null });
    expect(s.decor['sw.2'] ?? null).toEqual({ item: 'bookcaseOpen', variant: null });
    expect(Object.keys(s.decor)).toHaveLength(3);
  });

  it('puts a piece that does not fit where the other was into storage', () => {
    const s = ok(moveDecor(two, 'ne.3', 'ne.4'));
    expect(s.decor['ne.4']?.item).toBe('bookcaseOpen');
    expect(Object.values(s.decor).some((d) => d.item === 'aquarium')).toBe(false);
    expect(s.stash['aquarium|']).toBe(1);
    const held = Object.keys(s.decor).length + Object.values(s.stash).reduce((a, b) => a + b, 0);
    expect(held).toBe(3);
  });

  it('refuses a move to a spot that does not take it, the same spot, or an empty one', () => {
    expect(moveDecor(two, 'sw.2', 'wall.z-0')).toEqual({ ok: false, code: 'wrong_slot' });
    expect(moveDecor(two, 'sw.2', 'sw.2')).toEqual({ ok: false, code: 'same_slot' });
    expect(moveDecor(two, 'sw.4', 'ne.3')).toEqual({ ok: false, code: 'empty_slot' });
    expect(moveDecor(two, 'nope', 'ne.3')).toEqual({ ok: false, code: 'unknown_slot' });
  });

  it('puts away what stood on a piece that is put away or moved (nothing is left standing on nothing)', () => {
    const withTable = at(10, {
      'rug.island': { item: 'rugRectangle', variant: null },
      'island.table': { item: 'tableCoffee', variant: null },
      'top.island-table': { item: 'books', variant: null },
    });
    const gone = ok(removeFrom(withTable, 'island.table'));
    expect(gone.decor['top.island-table']).toBeUndefined();
    expect(gone.stash['books|']).toBe(1);
    expect(gone.stash['tableCoffee|']).toBe(1);
    // and a piece cannot be bought or placed onto a spot that waits for a piece that is not there
    expect(placeBought(at(10), 'top.island-table', 'books', null)).toEqual({
      ok: false,
      code: 'needs_anchor',
    });
  });

  it('restores an earlier arrangement only when it uses no more than is owned and every piece may stand there', () => {
    const before = at(10, { 'sw.2': { item: 'pottedPlant', variant: null } });
    const after = ok(removeFrom(before, 'sw.2'));
    const back = restoreDecor(after, before.decor);
    expect(back.ok && back.style.decor['sw.2']).toEqual({ item: 'pottedPlant', variant: null });
    // two plants where one is owned
    expect(
      restoreDecor(after, {
        'sw.2': { item: 'pottedPlant', variant: null },
        'ne.3': { item: 'pottedPlant', variant: null },
      }),
    ).toEqual({ ok: false, code: 'changed' });
    // a piece in a spot that does not take it is not put there (it stays in storage)
    const wrong = restoreDecor(after, { 'wall.z-0': { item: 'pottedPlant', variant: null } });
    expect(wrong.ok && wrong.style.decor['wall.z-0']).toBeFalsy();
    expect(wrong.ok && wrong.style.stash['pottedPlant|']).toBe(1);
    expect(restoreDecor(after, 'x')).toEqual({ ok: false, code: 'bad_request' });
  });

  it('puts an owned piece down only while one is left in storage', () => {
    const s = at(10, {}, { 'pottedPlant|': 1 });
    const placed = ok(placeOwned(s, 'sw.2', 'pottedPlant', null));
    expect(placed.stash).toEqual({});
    expect(placeOwned(placed, 'ne.3', 'pottedPlant', null)).toEqual({ ok: false, code: 'not_owned' });
  });
});
