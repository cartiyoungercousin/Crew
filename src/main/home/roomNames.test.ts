// Room names in the home service

import { describe, expect, it } from 'vitest';
import { roomsOf, TIER_IDS, tierRank } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { getKvJson, setKvJson } from '../storage/home';
import { KV_ROOM_NAMES } from './HomeService';
import { makeHome, realCatalog } from './testKit';

function roomOf(rig: ReturnType<typeof makeHome>, id: string) {
  const view = rig.home.getHome();
  return roomsOf(view.blueprint, view.layout.expansions).find((r) => r.id === id)!;
}

describe('room names in the home service', () => {
  it('saves a rename (trimmed), bumps the revision and announces it; nothing else changes', () => {
    const rig = makeHome({ agents: ['a'] });
    const before = rig.home.getHome();
    expect(before.layout.roomNames).toBeUndefined();
    rig.views.length = 0;
    const result = rig.home.saveLayout({
      revision: 0,
      rooms: [],
      roomNames: { living: '  Bean lab  ' },
    });
    expect(result).toEqual({ ok: true, revision: 1 });
    const view = rig.home.getHome();
    expect(view.layout.roomNames).toEqual({ living: 'Bean lab' });
    expect(view.layout.rooms).toEqual(before.layout.rooms);
    expect(rig.views.at(-1)?.layout.roomNames).toEqual({ living: 'Bean lab' });
    expect(getKvJson(rig.db, KV_ROOM_NAMES, null)).toEqual({ living: 'Bean lab' });
  });

  it('survives a restart (a new service on the same database)', () => {
    const rig = makeHome({ agents: ['a'] });
    rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { living: 'Den' } });
    const again = makeHome({ db: rig.db });
    expect(again.home.getHome().layout.roomNames).toEqual({ living: 'Den' });
  });

  it('null, empty or the room’s own name puts the blueprint name back', () => {
    const rig = makeHome({ agents: ['a'] });
    const own = roomOf(rig, 'living').name;
    rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { living: 'Den' } });
    rig.home.saveLayout({ revision: 1, rooms: [], roomNames: { living: null } });
    expect(rig.home.getHome().layout.roomNames).toBeUndefined();
    rig.home.saveLayout({ revision: 2, rooms: [], roomNames: { living: 'Den' } });
    rig.home.saveLayout({ revision: 3, rooms: [], roomNames: { living: '   ' } });
    expect(rig.home.getHome().layout.roomNames).toBeUndefined();
    rig.home.saveLayout({ revision: 4, rooms: [], roomNames: { living: own } });
    expect(rig.home.getHome().layout.roomNames).toBeUndefined();
  });

  it('a rename travels with furniture edits in one save, and keeps the other rooms’ names', () => {
    const rig = makeHome({ agents: ['a'] });
    const ids = rig.home.getHome().layout.rooms.map((r) => r.roomId);
    const [first, second] = ids as [string, string];
    rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { [first]: 'One' } });
    const rooms = structuredClone(rig.home.getHome().layout.rooms);
    expect(rig.home.saveLayout({ revision: 1, rooms, roomNames: { [second]: 'Two' } })).toEqual({
      ok: true,
      revision: 2,
    });
    expect(rig.home.getHome().layout.roomNames).toEqual({ [first]: 'One', [second]: 'Two' });
  });

  it('refuses names that break the rules and rooms the house does not have (main checks, whatever the renderer sent)', () => {
    const rig = makeHome({ agents: ['a'] });
    for (const [roomNames, path] of [
      [{ living: 'x'.repeat(33) }, 'roomNames.living'],
      [{ living: 'Line\nbreak' }, 'roomNames.living'],
      [{ living: 'Tab\there' }, 'roomNames.living'],
      [{ living: 'Bell\u0007' }, 'roomNames.living'],
      [{ living: 'evil‮exe' }, 'roomNames.living'],
      [{ nowhere: 'Attic' }, 'roomNames.nowhere'],
    ] as const) {
      const result = rig.home.saveLayout({ revision: 0, rooms: [], roomNames: roomNames as never });
      expect(result, JSON.stringify(roomNames)).toMatchObject({
        ok: false,
        code: 'invalid',
        issues: [expect.objectContaining({ path })],
      });
    }
    expect(rig.home.getHome().layout.revision).toBe(0);
    expect(getKvJson(rig.db, KV_ROOM_NAMES, null)).toBeNull();
  });

  it('accepts exactly 32 characters (code points, so emoji count once)', () => {
    const rig = makeHome({ agents: ['a'] });
    expect(
      rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { living: 'y'.repeat(32) } }),
    ).toMatchObject({ ok: true });
    expect(
      rig.home.saveLayout({ revision: 1, rooms: [], roomNames: { living: '🫘'.repeat(32) } }),
    ).toMatchObject({ ok: true });
  });

  it('cleans what is stored on every read: unknown rooms and bad values never reach a window', () => {
    const rig = makeHome({ agents: ['a'] });
    setKvJson(rig.db, KV_ROOM_NAMES, {
      living: 'Den',
      gone: 'Old attic',
      kitchen: 42,
      bath: 'bad\u0000name',
    });
    expect(rig.home.getHome().layout.roomNames).toEqual({ living: 'Den' });
    setKvJson(rig.db, KV_ROOM_NAMES, ['not', 'a', 'map']);
    expect(rig.home.getHome().layout.roomNames).toBeUndefined();
  });

  it('a tier move keeps the names of rooms the new tier still has and drops the others', () => {
    const rig = makeHome({ agents: ['a'], catalog: realCatalog(), beans: 50_000 });
    const view = rig.home.getHome();
    const next = TIER_IDS.find((t) => tierRank(t) === tierRank(view.tier) + 1)!;
    const nextIds = new Set(roomsOf(loadBlueprints()[next], []).map((r) => r.id));
    const kept = view.layout.rooms.map((r) => r.roomId).find((id) => nextIds.has(id))!;
    expect(kept).toBeDefined();
    rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { [kept]: 'Kept name' } });
    const stored = getKvJson<Record<string, string>>(rig.db, KV_ROOM_NAMES, {});
    setKvJson(rig.db, KV_ROOM_NAMES, { ...stored, notInNextTier: 'Ghost room' });
    expect(rig.home.upgradeTier(next)).toMatchObject({ ok: true });
    expect(rig.home.getHome().layout.roomNames).toEqual({ [kept]: 'Kept name' });
    expect(getKvJson(rig.db, KV_ROOM_NAMES, null)).toEqual({ [kept]: 'Kept name' });
  });

  it('never puts room names in the shared house snapshot or the presence frame', () => {
    const rig = makeHome({ agents: ['a'] });
    rig.home.saveLayout({ revision: 0, rooms: [], roomNames: { living: 'Secret project room' } });
    for (const includeNames of [false, true]) {
      const result = rig.home.exportSnapshot({ includeNames, includeHouseName: true });
      expect(result.ok).toBe(true);
      expect(JSON.stringify(result)).not.toContain('Secret project room');
    }
  });
});
