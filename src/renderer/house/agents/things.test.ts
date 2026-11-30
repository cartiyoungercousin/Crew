// The user's other things an idle agent uses: one agent each, never while the user is at them

import { describe, expect, it } from 'vitest';
import type { GardenKit } from '../world/GardenKit';
import type { PlanItem } from '../world/plan';
import { freeThings, type ThingSource } from './things';

const item = (id: string, uid: string, yaw = 0): PlanItem =>
  ({ item: { uid }, cat: { id }, level: 0, x: 10, y: 0, z: 10, yaw }) as unknown as PlanItem;

function source(over: Partial<ThingSource> = {}) {
  const swing = { guest: -1, owner: false };
  const garden = {
    swingCount: 1,
    guestSeat: () => (swing.guest >= 0 ? null : { seat: 1, x: 5, z: 26, yaw: 0 }),
    ownerOn: () => swing.owner,
  } as unknown as GardenKit;
  const src: ThingSource = {
    items: [item('telescope', 't'), item('jukebox', 'j'), item('oakStool', 's')],
    garden,
    toLot: (x, z) => ({ x, z: z - 6 }),
    lotYaw: 0,
    night: 0,
    occupied: () => false,
    playing: () => true,
    ...over,
  };
  return { src, swing };
}
const kinds = (src: ThingSource): string[] =>
  freeThings(src)
    .map((t) => t.kind)
    .sort();

describe('what there is to use', () => {
  it('the swing, the telescope and a jukebox that plays', () => {
    expect(kinds(source().src)).toEqual(['jukebox', 'swing', 'telescope']);
    expect(kinds(source({ garden: null, items: [] }).src)).toEqual([]);
  });

  it('nothing the owner is at, no silent jukebox, no swing after dark or with somebody on it', () => {
    expect(kinds(source({ occupied: (uid) => uid === 't' }).src)).toEqual(['jukebox', 'swing']);
    expect(kinds(source({ playing: () => false }).src)).toEqual(['swing', 'telescope']);
    expect(kinds(source({ night: 0.8 }).src)).toEqual(['jukebox', 'telescope']);
    const s = source();
    s.swing.owner = true;
    expect(kinds(s.src)).toEqual(['jukebox', 'telescope']);
    s.swing.owner = false;
    s.swing.guest = 1;
    expect(kinds(s.src)).toEqual(['jukebox', 'telescope']);
  });

  it('is over the moment the owner comes to use it, or the music stops', () => {
    let playing = true;
    let owner = false;
    const { src } = source({ playing: () => playing, occupied: () => owner });
    const all = freeThings(src);
    expect(all.some((t) => t.busy())).toBe(false);
    playing = false;
    owner = true;
    expect(
      all
        .filter((t) => t.busy())
        .map((t) => t.kind)
        .sort(),
    ).toEqual(['jukebox', 'telescope']);
  });

  it('stands them in front of each piece, facing it, whichever way it is turned', () => {
    for (const yaw of [0, 1, -2.2]) {
      for (const t of freeThings(
        source({ items: [item('telescope', 't', yaw), item('jukebox', 'j', yaw)], garden: null })
          .src,
      )) {
        const d = Math.hypot(t.x - 10, t.z - 10);
        expect(d).toBeGreaterThan(0.5);
        expect(d).toBeLessThan(1.5);
        const to = Math.atan2(10 - t.x, 10 - t.z);
        expect(Math.cos(to - t.yaw)).toBeGreaterThan(0.9);
      }
    }
  });
});
