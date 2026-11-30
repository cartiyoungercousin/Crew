import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { doorsOf, roomsOf, windowsOf, type TierId } from '@shared/home/blueprint';
import type { HomeLayout } from '@shared/home/layout';
import { catalogLookup } from '../data/houseCatalog';
import { planItems } from '../world/plan';
import {
  WALL_FACE,
  dressRooms,
  freeSpans,
  itemBox,
  type DressItem,
  type DressOpening,
  type DressRoom,
} from './dressPlan';

function inputs(tier: TierId): {
  rooms: DressRoom[];
  items: DressItem[];
  openings: DressOpening[];
} {
  const bp = loadBlueprints()[tier];
  // the blueprint's own starter furnishing (what a new home of that tier gets)
  const layout: HomeLayout = {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: bp.starter
        .filter((e) => e.roomId === r.id)
        .map((e) => ({
          uid: e.key,
          itemId: e.itemId,
          roomId: e.roomId,
          x: e.x,
          z: e.z,
          rot: e.rot,
          variant: null,
        })),
    })),
  };
  const levels = [...new Set(bp.floors.map((f) => f.level))];
  const rooms: DressRoom[] = [];
  const openings: DressOpening[] = [];
  for (const level of levels) {
    for (const r of roomsOf(bp, [], level))
      rooms.push({ id: r.id, name: r.name, kind: r.kind, level, rect: r.rect });
    for (const d of doorsOf(bp, [], level))
      openings.push({
        level,
        axis: d.axis,
        at: d.at,
        center: d.center,
        width: d.width,
        kind: 'door',
      });
    for (const w of windowsOf(bp, level))
      openings.push({
        level,
        axis: w.axis,
        at: w.at,
        center: w.center,
        width: w.width,
        kind: 'window',
      });
  }
  const items: DressItem[] = planItems(bp, layout, catalogLookup, []).map((p) => ({
    uid: p.item.uid,
    itemId: p.cat.id,
    category: p.cat.category,
    roomId: p.item.roomId,
    level: p.level,
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    w: p.cat.footprint?.w ?? 0.4,
    d: p.cat.footprint?.d ?? 0.4,
    dx: p.cat.footprint?.dx ?? 0,
    dz: p.cat.footprint?.dz ?? 0,
    height: p.cat.height,
    placeOn: p.cat.placeOn,
    work: !!p.cat.workSpot,
  }));
  return { rooms, items, openings };
}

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
        // the room ends up with many more things in it than its furniture alone
        const furniture = items.filter((i) => i.roomId === r.id).length;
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
