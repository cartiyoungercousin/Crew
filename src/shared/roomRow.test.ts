import { describe, expect, it } from 'vitest';
import {
  ROW_WRAPS,
  clipName,
  doorKey,
  doorLabels,
  doorTooltip,
  fitText,
  neighbourOn,
  oppositeSide,
  roomRow,
  sideToward,
  stepRoomId,
  type RowRoom,
} from './roomRow';

const room = (id: string, name = id.toUpperCase()): RowRoom => ({ id, name });
const rooms = (...ids: string[]): RowRoom[] => ids.map((id) => room(id));

describe('the row of rooms: neighbours', () => {
  it('does not wrap around', () => {
    expect(ROW_WRAPS).toBe(false);
  });

  it('has no neighbours with no rooms, and for a room that is not in the row', () => {
    expect(roomRow([], null)).toEqual({ index: -1, count: 0, left: null, right: null });
    expect(roomRow([], 'a')).toEqual({ index: -1, count: 0, left: null, right: null });
    expect(roomRow(rooms('a', 'b'), 'zzz')).toEqual({
      index: -1,
      count: 2,
      left: null,
      right: null,
    });
    expect(roomRow(rooms('a', 'b'), null).left).toBeNull();
  });

  it('gives a single project no side doors', () => {
    const row = roomRow(rooms('a'), 'a');
    expect(row).toEqual({ index: 0, count: 1, left: null, right: null });
    expect(doorLabels(row)).toEqual({ left: null, right: null });
    expect(doorKey(doorLabels(row))).toBe('--');
  });

  it('puts the second room to the right of the first and the first to the left of the second', () => {
    const list = rooms('a', 'b');
    expect(roomRow(list, 'a')).toMatchObject({ index: 0, left: null, right: { id: 'b' } });
    expect(roomRow(list, 'b')).toMatchObject({ index: 1, left: { id: 'a' }, right: null });
  });

  it('gives the middle of three rooms a door on each side, and the ends one', () => {
    const list = [room('a', 'Website'), room('b', 'API'), room('c', 'Notes')];
    expect(roomRow(list, 'a')).toMatchObject({ left: null, right: { id: 'b', name: 'API' } });
    expect(roomRow(list, 'b')).toMatchObject({
      left: { id: 'a', name: 'Website' },
      right: { id: 'c', name: 'Notes' },
    });
    expect(roomRow(list, 'c')).toMatchObject({ left: { id: 'b', name: 'API' }, right: null });
    expect(doorLabels(roomRow(list, 'b'))).toEqual({ left: 'Website', right: 'Notes' });
    expect(doorKey(doorLabels(roomRow(list, 'b')))).toBe('LR');
    expect(doorKey(doorLabels(roomRow(list, 'a')))).toBe('-R');
    expect(doorKey(doorLabels(roomRow(list, 'c')))).toBe('L-');
  });

  it('keeps every room inside the row for 4 and more rooms: each interior room has both neighbours', () => {
    for (const n of [4, 5, 9, 50]) {
      const list = rooms(...Array.from({ length: n }, (_, i) => `r${i}`));
      for (let i = 0; i < n; i++) {
        const row = roomRow(list, `r${i}`);
        expect(row.index).toBe(i);
        expect(row.count).toBe(n);
        expect(row.left?.id ?? null).toBe(i === 0 ? null : `r${i - 1}`);
        expect(row.right?.id ?? null).toBe(i === n - 1 ? null : `r${i + 1}`);
      }
    }
  });

  it('follows a project that is added (it joins at the right-hand end) and one that is removed', () => {
    let list = rooms('a', 'b', 'c');
    expect(roomRow(list, 'c').right).toBeNull();
    list = [...list, room('d', 'Brand new')];
    expect(roomRow(list, 'c').right).toEqual({ id: 'd', name: 'Brand new' });
    expect(roomRow(list, 'd')).toMatchObject({ index: 3, left: { id: 'c' }, right: null });
    // a middle project is removed: its neighbours become each other's
    list = list.filter((r) => r.id !== 'b');
    expect(roomRow(list, 'a').right?.id).toBe('c');
    expect(roomRow(list, 'c').left?.id).toBe('a');
    // down to one: no doors
    list = list.filter((r) => r.id === 'c');
    expect(roomRow(list, 'c')).toEqual({ index: 0, count: 1, left: null, right: null });
  });

  it('follows a rename without moving anything', () => {
    const before = roomRow([room('a', 'Old'), room('b')], 'b');
    const after = roomRow([room('a', 'New name'), room('b')], 'b');
    expect(before.left?.name).toBe('Old');
    expect(after.left?.name).toBe('New name');
    expect(doorKey(doorLabels(before))).toBe(doorKey(doorLabels(after)));
  });

  it('answers neighbourOn and stepRoomId the same way (Ctrl+[ is left, Ctrl+] is right)', () => {
    const list = rooms('a', 'b', 'c');
    const row = roomRow(list, 'b');
    expect(neighbourOn(row, 'left')?.id).toBe('a');
    expect(neighbourOn(row, 'right')?.id).toBe('c');
    expect(stepRoomId(list, 'b', 'left')).toBe('a');
    expect(stepRoomId(list, 'b', 'right')).toBe('c');
    expect(stepRoomId(list, 'a', 'left')).toBeNull();
    expect(stepRoomId(list, 'c', 'right')).toBeNull();
    expect(stepRoomId(list, null, 'right')).toBeNull();
    expect(stepRoomId([], 'a', 'right')).toBeNull();
  });

  it('says which door of a room leads toward another, however far', () => {
    const list = rooms('a', 'b', 'c', 'd');
    expect(sideToward(list, 'a', 'b')).toBe('right');
    expect(sideToward(list, 'a', 'd')).toBe('right');
    expect(sideToward(list, 'd', 'a')).toBe('left');
    expect(sideToward(list, 'c', 'b')).toBe('left');
    expect(sideToward(list, 'b', 'b')).toBeNull();
    expect(sideToward(list, 'b', 'zzz')).toBeNull();
    expect(sideToward(list, null, 'b')).toBeNull();
    expect(sideToward(list, 'b', null)).toBeNull();
  });

  it('arrives through the door that faces the way it came from', () => {
    expect(oppositeSide('left')).toBe('right');
    expect(oppositeSide('right')).toBe('left');
    const list = rooms('a', 'b');
    // leaving a through its right door, arriving in b through b's left door
    expect(oppositeSide(sideToward(list, 'a', 'b')!)).toBe('left');
  });

  it('words the tooltip as "Go to <Project>"', () => {
    expect(doorTooltip('Website')).toBe('Go to Website');
  });
});

describe('the name on a door', () => {
  it('clips a long name with one ellipsis character and leaves a short one alone', () => {
    expect(clipName('Website', 18)).toBe('Website');
    expect(clipName('A very long project name indeed', 12)).toBe('A very long…');
    expect(clipName('A very long project name indeed', 12).length).toBeLessThanOrEqual(12);
    expect(clipName('  tidy   spaces ', 20)).toBe('tidy spaces');
    expect(clipName('abcdef', 1)).toBe('a');
    expect(clipName('abcdef', 0)).toBe('');
  });

  it('fits text to a pixel width, cutting with an ellipsis only when it must', () => {
    const measure = (s: string): number => s.length * 10;
    expect(fitText('Short', 100, measure)).toBe('Short');
    expect(fitText('Exactly ten', 110, measure)).toBe('Exactly ten');
    const cut = fitText('A project with a very long name', 100, measure);
    expect(cut.endsWith('…')).toBe(true);
    expect(measure(cut)).toBeLessThanOrEqual(100);
    // as long as it can be: one more character would not fit
    const body = cut.slice(0, -1);
    expect(
      measure(`${'A project with a very long name'.slice(0, body.length + 1)}…`),
    ).toBeGreaterThan(100);
  });

  it('never returns an empty string for a non-empty name, even when nothing fits', () => {
    const measure = (s: string): number => s.length * 10;
    expect(fitText('Anything', 5, measure)).toBe('…');
    expect(fitText('Anything', 20, measure)).toBe('A…');
    expect(fitText('   ', 100, measure)).toBe('');
    expect(fitText('', 100, measure)).toBe('');
  });

  it('does not leave a space before the ellipsis', () => {
    const measure = (s: string): number => s.length * 10;
    expect(fitText('ab cd ef', 40, measure)).toBe('ab…');
  });
});
