import { describe, expect, it } from 'vitest';
import { flatBlueprint, lookup, starterLayout, twoRoomBlueprint } from './fixtures';
import { validateLayout } from './layout';
import { migrateLayout, placementContextFor } from './migrate';
import {
  ROOM_NAME_MAX,
  applyRoomNameEdits,
  checkRoomName,
  cleanRoomNames,
  roomLabel,
  sameRoomNames,
} from './roomNames';

describe('checkRoomName', () => {
  it('trims, and keeps a name of 1..32 characters', () => {
    expect(checkRoomName('  Bean lab ')).toEqual({ ok: true, name: 'Bean lab' });
    expect(checkRoomName('A')).toEqual({ ok: true, name: 'A' });
    expect(checkRoomName('x'.repeat(ROOM_NAME_MAX))).toEqual({
      ok: true,
      name: 'x'.repeat(ROOM_NAME_MAX),
    });
    expect(checkRoomName(`  ${'x'.repeat(ROOM_NAME_MAX)}  `)).toMatchObject({ ok: true });
  });

  it('counts characters, not UTF-16 units (an emoji is one)', () => {
    expect(checkRoomName('🫘'.repeat(ROOM_NAME_MAX))).toMatchObject({ ok: true });
    expect(checkRoomName('🫘'.repeat(ROOM_NAME_MAX + 1))).toMatchObject({ ok: false });
    expect(checkRoomName('Café 東京')).toEqual({ ok: true, name: 'Café 東京' });
  });

  it('refuses more than 32 characters', () => {
    expect(checkRoomName('x'.repeat(ROOM_NAME_MAX + 1))).toMatchObject({
      ok: false,
      error: expect.stringContaining('32'),
    });
  });

  it('empty or blank means "back to the default"', () => {
    expect(checkRoomName('')).toEqual({ ok: true, name: null });
    expect(checkRoomName('    ')).toEqual({ ok: true, name: null });
  });

  it('the room’s own name is no override either', () => {
    expect(checkRoomName('Kitchen', 'Kitchen')).toEqual({ ok: true, name: null });
    expect(checkRoomName(' Kitchen ', 'Kitchen')).toEqual({ ok: true, name: null });
    expect(checkRoomName('kitchen', 'Kitchen')).toEqual({ ok: true, name: 'kitchen' });
  });

  it('refuses control characters (tabs and line breaks too) and bidi overrides', () => {
    for (const bad of [
      'Line\nbreak',
      'Tab\there',
      'Carriage\rreturn',
      'Nul\u0000',
      'Bell\u0007',
      'Del\u007f',
      'C1\u0085',
      'evil‮exe',
      'iso⁦late',
      '‏mark',
    ]) {
      expect(checkRoomName(bad), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
  });

  it('refuses what is not text', () => {
    for (const bad of [null, undefined, 42, {}, ['Kitchen']])
      expect(checkRoomName(bad)).toMatchObject({ ok: false });
  });
});

describe('roomLabel', () => {
  const kitchen = { id: 'kitchen', name: 'Kitchen' };
  it('shows the owner’s name, else the blueprint’s', () => {
    expect(roomLabel(kitchen, { kitchen: 'Bean lab' })).toBe('Bean lab');
    expect(roomLabel(kitchen, { office: 'Den' })).toBe('Kitchen');
    expect(roomLabel(kitchen, {})).toBe('Kitchen');
    expect(roomLabel(kitchen, undefined)).toBe('Kitchen');
    expect(roomLabel(kitchen, null)).toBe('Kitchen');
  });
  it('ignores inherited keys and empty values', () => {
    expect(roomLabel({ id: 'toString', name: 'Hall' }, {})).toBe('Hall');
    expect(roomLabel(kitchen, { kitchen: '' })).toBe('Kitchen');
  });
});

describe('cleanRoomNames (pruning what is stored or received)', () => {
  const rooms = [
    { id: 'kitchen', name: 'Kitchen' },
    { id: 'office', name: 'Home office' },
  ];
  it('drops unknown rooms, bad values and names equal to the default; keeps the rest trimmed', () => {
    expect(
      cleanRoomNames(
        {
          kitchen: ' Bean lab ',
          office: 'Home office',
          attic: 'Gone',
          bad: 42,
        },
        rooms,
      ),
    ).toEqual({ kitchen: 'Bean lab' });
    expect(cleanRoomNames({ kitchen: 'x\ny' }, rooms)).toEqual({});
    expect(cleanRoomNames({ kitchen: 'x'.repeat(33) }, rooms)).toEqual({});
  });
  it('takes a map of defaults too, and never throws on junk', () => {
    expect(cleanRoomNames({ kitchen: 'Den' }, new Map([['kitchen', 'Kitchen']]))).toEqual({
      kitchen: 'Den',
    });
    for (const junk of [null, undefined, 'x', 3, ['a'], true])
      expect(cleanRoomNames(junk, rooms)).toEqual({});
  });
});

describe('applyRoomNameEdits / sameRoomNames', () => {
  it('sets and removes overrides without touching the input', () => {
    const current = { kitchen: 'Bean lab', office: 'Den' };
    const next = applyRoomNameEdits(current, { kitchen: null, hall: 'Gallery' });
    expect(next).toEqual({ office: 'Den', hall: 'Gallery' });
    expect(current).toEqual({ kitchen: 'Bean lab', office: 'Den' });
  });
  it('compares maps by content', () => {
    expect(sameRoomNames({ a: 'x', b: 'y' }, { b: 'y', a: 'x' })).toBe(true);
    expect(sameRoomNames({}, undefined)).toBe(true);
    expect(sameRoomNames({ a: 'x' }, { a: 'z' })).toBe(false);
    expect(sameRoomNames({ a: 'x' }, {})).toBe(false);
  });
});

describe('room names in the layout rules', () => {
  const ctx = placementContextFor(flatBlueprint, [], lookup);

  it('a layout without room names (saved before renaming existed) is still valid', () => {
    const layout = starterLayout();
    expect(layout.roomNames).toBeUndefined();
    expect(validateLayout(layout, ctx).ok).toBe(true);
  });

  it('accepts names for the house’s rooms and refuses unknown rooms and bad names', () => {
    expect(validateLayout({ ...starterLayout(), roomNames: { work: 'Studio' } }, ctx).ok).toBe(
      true,
    );
    const bad = validateLayout(
      { ...starterLayout(), roomNames: { attic: 'Loft', work: 'a\tb' } },
      ctx,
    );
    expect(bad.ok).toBe(false);
    expect(bad.ok ? [] : bad.issues.map((i) => i.path).sort()).toEqual([
      'roomNames.attic',
      'roomNames.work',
    ]);
  });

  it('a tier move keeps the names of rooms that still exist and drops the others', () => {
    const from = {
      ...starterLayout(),
      roomNames: { work: 'Studio', nook: 'Snug', ghost: 'Nowhere' },
    };
    const result = migrateLayout(from, flatBlueprint, twoRoomBlueprint, lookup);
    expect(result.layout.roomNames).toEqual({ work: 'Studio' });
    expect(
      validateLayout(result.layout, placementContextFor(twoRoomBlueprint, [], lookup)).ok,
    ).toBe(true);
  });

  it('a tier move of a home without names adds none', () => {
    const result = migrateLayout(starterLayout(), flatBlueprint, twoRoomBlueprint, lookup);
    expect('roomNames' in result.layout).toBe(false);
  });
});
