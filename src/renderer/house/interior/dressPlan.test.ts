import { describe, expect, it } from 'vitest';
import { dressInputs } from './dressInputs.testutil';
import {
  WALL_FACE,
  dressRooms,
  freeSpans,
  itemBox,
  type DressItem,
  type DressOpening,
  type DressRoom,
} from './dressPlan';

const inputs = dressInputs;

describe('the lived-in rooms', () => {
  for (const tier of ['cottage', 'house', 'villa'] as const) {
    it(`${tier}: every lived-in room gets pictures and a lamp or plant, and it is the same every time`, () => {
      const { rooms, items, openings } = inputs(tier);
      const a = dressRooms(rooms, items, openings);
      const b = dressRooms(rooms, items, openings);
      expect(a).toEqual(b);
      const ids = a.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      const living = rooms.filter((r) =>
        ['living', 'lounge', 'office', 'bedroom'].includes(r.kind),
      );
      expect(living.length).toBeGreaterThan(0);
      for (const r of living) {
        const mine = a.filter((p) => p.roomId === r.id && p.level === r.level);
        expect(mine.some((p) => p.kind === 'art')).toBe(true);
        const furniture = items
          .filter((i) => i.roomId === r.id)
          .reduce((n, i) => n + (i.category === 'station' ? 2 : 1), 0);
        expect(
          furniture + mine.length,
          `${r.id}: ${furniture} + ${mine.map((p) => p.kind).join(',')}`,
        ).toBeGreaterThanOrEqual(8);
      }
      // at most one record player in the house
      expect(a.filter((p) => p.kind === 'record').length).toBeLessThanOrEqual(1);
    });

    it(`${tier}: floor pieces stand clear of the furniture and the doorways, wall pieces off the openings`, () => {
      const { rooms, items, openings } = inputs(tier);
      const pieces = dressRooms(rooms, items, openings);
      for (const p of pieces.filter((q) => q.kind === 'floorLamp' || q.kind === 'plantPot')) {
        const box = { minX: p.x - 0.22, maxX: p.x + 0.22, minZ: p.z - 0.22, maxZ: p.z + 0.22 };
        for (const it of items.filter((i) => i.level === p.level && i.placeOn === 'floor')) {
          const b = itemBox(it);
          const hit =
            box.minX < b.maxX && box.maxX > b.minX && box.minZ < b.maxZ && box.maxZ > b.minZ;
          expect(hit, `${p.id} overlaps ${it.itemId}`).toBe(false);
        }
        for (const o of openings.filter((q) => q.kind === 'door' && q.level === p.level)) {
          const along = o.axis === 'x' ? p.z : p.x;
          const across = o.axis === 'x' ? p.x : p.z;
          const inSpan = Math.abs(along - o.center) < o.width / 2 + 0.1;
          expect(inSpan && Math.abs(across - o.at) < 0.9, `${p.id} blocks a door`).toBe(false);
        }
      }
      for (const p of pieces.filter((q) => q.kind === 'art' || q.kind === 'clock')) {
        const room = rooms.find((r) => r.id === p.roomId && r.level === p.level);
        expect(room).toBeTruthy();
        const r = room as DressRoom;
        // it hangs on the room side of a wall face
        const dWall = Math.min(
          Math.abs(p.x - r.rect.minX),
          Math.abs(p.x - r.rect.maxX),
          Math.abs(p.z - r.rect.minZ),
          Math.abs(p.z - r.rect.maxZ),
        );
        expect(dWall).toBeCloseTo(WALL_FACE, 5);
        for (const o of openings.filter((q) => q.level === p.level)) {
          const onLine =
            o.axis === 'x'
              ? Math.abs(Math.abs(p.x - o.at) - WALL_FACE) < 1e-6
              : Math.abs(Math.abs(p.z - o.at) - WALL_FACE) < 1e-6;
          if (!onLine) continue;
          const along = o.axis === 'x' ? p.z : p.x;
          const half = (p.width ?? 0.4) / 2;
          expect(
            Math.abs(along - o.center) >= o.width / 2 + half - 0.05,
            `${p.id} hangs over an opening`,
          ).toBe(true);
        }
      }
    });
  }

  it('a desk gets a lamp at one end and a mug and books at the other', () => {
    const { rooms, items, openings } = inputs('cottage');
    const desks = items.filter((i) => i.work && i.category === 'desk' && i.w >= 0.9);
    expect(desks.length).toBeGreaterThan(0);
    const pieces = dressRooms(rooms, items, openings);
    for (const d of desks) {
      const on = pieces.filter((p) => p.host === d.uid);
      expect(on.map((p) => p.kind)).toEqual(expect.arrayContaining(['deskLamp', 'mug', 'books']));
      for (const p of on) expect(p.y).toBeCloseTo(d.height, 6);
    }
  });

  it('a wall has no free span across a door, and a tall cabinet against it takes its stretch', () => {
    const wall = { axis: 'z' as const, at: 0, from: 0, to: 6, yaw: 0, inward: 1 as const };
    const door: DressOpening = { level: 0, axis: 'z', at: 0, center: 3, width: 1, kind: 'door' };
    const spans = freeSpans(wall, [door], []);
    for (const [a, b] of spans) expect(b <= 2.2 || a >= 3.8).toBe(true);
    const cabinet: DressItem = {
      uid: 'c',
      itemId: 'wardrobe',
      category: 'storage',
      roomId: 'r',
      level: 0,
      x: 1,
      z: 0.4,
      yaw: 0,
      w: 1.2,
      d: 0.6,
      dx: 0,
      dz: 0,
      height: 2,
      placeOn: 'floor',
      work: false,
    };
    const withCab = freeSpans(wall, [door], [cabinet]);
    for (const [a] of withCab) expect(a).toBeGreaterThanOrEqual(1.6 + 0.15 - 1e-9);
  });
});
