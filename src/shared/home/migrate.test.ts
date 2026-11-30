import { describe, expect, it } from 'vitest';
import { doorsOf, roomsOf, type Blueprint, type BlueprintRoom } from './blueprint';
import { loadBlueprints } from './blueprints';
import {
  catalogItems,
  flatBlueprint,
  lookup,
  placed,
  starterLayout,
  twoRoomBlueprint,
} from './fixtures';
import { checkPlacement, validateLayout, type HomeLayout } from './layout';
import { migrateLayout, placementContextFor } from './migrate';
import { findPlacement } from './placement';
import { snap } from './geometry';

describe('findPlacement', () => {
  const ctx = placementContextFor(flatBlueprint, [], lookup);

  it('keeps a legal spot as it is', () => {
    const item = placed('plant', 6, 8);
    expect(findPlacement(item, [], ctx)).toMatchObject({ x: 6, z: 8, rot: 0 });
  });

  it('moves an overlapping item to the nearest legal spot', () => {
    const desk = placed('desk', 4, 4, { uid: 'd1' });
    const sofa = placed('sofa', 4, 4);
    const spot = findPlacement(sofa, [desk], ctx)!;
    expect(spot).not.toBeNull();
    expect(checkPlacement(spot, [desk], ctx).ok).toBe(true);
    expect(Math.hypot(spot.x - 4, spot.z - 4)).toBeLessThan(2.5);
  });

  it('never returns a spot that blocks a door', () => {
    const item = placed('sofa', 1.3, 0.5);
    const spot = findPlacement(item, [], ctx)!;
    expect(checkPlacement(spot, [], ctx).problems.some((p) => p.code === 'blocks_door')).toBe(
      false,
    );
  });

  it('slides a wall item along the room walls', () => {
    const art = placed('art', 0, 5, { mountY: 1.4, rot: 90 });
    const spot = findPlacement(art, [], ctx)!;
    expect(checkPlacement(spot, [], ctx).ok).toBe(true);
  });

  it('respects areas to avoid', () => {
    const item = placed('plant', 6, 8);
    const spot = findPlacement(item, [], ctx, { avoid: [{ minX: 5, maxX: 7, minZ: 7, maxZ: 9 }] })!;
    expect(spot.x < 4.8 || spot.x > 7.2 || spot.z < 6.8 || spot.z > 9.2).toBe(true);
  });

  it('gives up (null) for an unknown item or a room that is not there', () => {
    expect(findPlacement(placed('nope', 1, 1), [], ctx)).toBeNull();
    expect(findPlacement(placed('plant', 1, 1, { roomId: 'attic' }), [], ctx)).toBeNull();
  });
});

function shifted(bp: Blueprint, roomId: string, dx: number, dz: number): Blueprint {
  const move = (r: BlueprintRoom): BlueprintRoom =>
    r.id !== roomId
      ? r
      : {
          ...r,
          rect: {
            minX: r.rect.minX + dx,
            maxX: r.rect.maxX + dx,
            minZ: r.rect.minZ + dz,
            maxZ: r.rect.maxZ + dz,
          },
        };
  return {
    ...bp,
    floors: bp.floors.map((f) => ({ ...f, rooms: f.rooms.map(move), doors: [], windows: [] })),
  };
}

describe('migrateLayout (tier upgrade, by room offset)', () => {
  it('keeps every item where it was when the rooms stay the same', () => {
    const from = starterLayout();
    const result = migrateLayout(from, flatBlueprint, twoRoomBlueprint, lookup);
    expect(result.inventory).toEqual([]);
    expect(result.moved).toEqual([]);
    expect(result.layout.tier).toBe('house');
    expect(result.layout.schema).toBe(2);
    const key = (i: { uid: string; x: number; z: number; rot: number }) => [i.uid, i.x, i.z, i.rot];
    const before = from.rooms[0]!.items.map(key).sort();
    const after = result.layout.rooms
      .find((r) => r.roomId === 'work')!
      .items.map(key)
      .sort();
    expect(after).toEqual(before);
    // a room that is new in the target shows up empty
    expect(result.layout.rooms.map((r) => r.roomId)).toEqual(['work', 'lounge']);
    expect(result.layout.rooms[1]!.items).toEqual([]);
    expect(
      validateLayout(result.layout, placementContextFor(twoRoomBlueprint, [], lookup)).ok,
    ).toBe(true);
  });

  it('translates items by their room offset (new rect minus old rect)', () => {
    const from = starterLayout();
    const to = shifted(twoRoomBlueprint, 'work', 3, 2); // the work room moves 3 m along x and 2 m along z
    const result = migrateLayout(from, flatBlueprint, to, lookup);
    expect(result.inventory).toEqual([]);
    const items = result.layout.rooms.find((r) => r.roomId === 'work')!.items;
    const a = items.find((i) => i.uid === 'desk-a')!;
    expect([a.x, a.z]).toEqual([2.5 + 3, 3 + 2]);
    const wall = items.find((i) => i.uid === 'art-1')!;
    expect(wall.x).toBe(0 + 3); // a wall item moves with its wall
    expect(snap(wall.x)).toBe(wall.x);
    // the books still sit on their (moved) desk
    expect(items.find((i) => i.uid === 'books')!.on).toBe('desk-a');
    expect(result.moved.map((m) => m.uid)).toContain('desk-a');
  });

  it('keeps room paint', () => {
    const from = starterLayout();
    from.rooms[0]!.floorMat = 'floorParquet';
    const result = migrateLayout(from, flatBlueprint, twoRoomBlueprint, lookup);
    expect(result.layout.rooms[0]!.floorMat).toBe('floorParquet');
  });

  it('folds a bought expansion that became a base room, and keeps its furniture', () => {
    const from: HomeLayout = { ...starterLayout(), expansions: ['nook'] };
    from.rooms.push({
      roomId: 'nook',
      floorMat: null,
      wallMat: null,
      items: [placed('plant', 14, 2, { roomId: 'nook', uid: 'nook-plant' })],
    });
    const slot = flatBlueprint.expansionSlots[0]!;
    const withNook: Blueprint = {
      ...twoRoomBlueprint,
      floors: [
        {
          ...twoRoomBlueprint.floors[0]!,
          rooms: [...twoRoomBlueprint.floors[0]!.rooms, slot.room!],
          doors: [...twoRoomBlueprint.floors[0]!.doors, slot.door!],
        },
      ],
    };
    const result = migrateLayout(from, flatBlueprint, withNook, lookup);
    expect(result.folded).toEqual(['nook']);
    expect(result.layout.expansions).toEqual([]);
    expect(result.layout.rooms.find((r) => r.roomId === 'nook')!.items.map((i) => i.uid)).toEqual([
      'nook-plant',
    ]);
  });

  it('sends furniture of a room that no longer exists to the inventory', () => {
    const from = starterLayout();
    from.rooms.push({
      roomId: 'lounge',
      floorMat: null,
      wallMat: null,
      items: [placed('sofa', 14, 4, { roomId: 'lounge', uid: 'lounge-sofa' })],
    });
    const result = migrateLayout(from, twoRoomBlueprint, flatBlueprint, lookup);
    expect(result.inventory).toEqual(['lounge-sofa']);
    expect(validateLayout(result.layout, placementContextFor(flatBlueprint, [], lookup)).ok).toBe(
      true,
    );
  });

  it('there is no desk cap: every desk moves along', () => {
    const from = starterLayout();
    for (let k = 0; k < 6; k++) {
      from.rooms[0]!.items.push(
        placed('desk', 4 + (k % 3) * 1.25, 8 + Math.floor(k / 3) * 2.25, { uid: `more-${k}` }),
      );
    }
    const result = migrateLayout(from, flatBlueprint, twoRoomBlueprint, lookup);
    expect(result.inventory).toEqual([]);
    expect(result.layout.rooms[0]!.items.filter((i) => i.itemId === 'desk')).toHaveLength(8);
  });

  it('a surface item follows its host to the inventory', () => {
    const from = starterLayout(); // books sit on desk-a
    const tiny: Blueprint = {
      ...twoRoomBlueprint,
      floors: [
        {
          ...twoRoomBlueprint.floors[0]!,
          rooms: twoRoomBlueprint.floors[0]!.rooms.map((r) =>
            r.id === 'work' ? { ...r, rect: { minX: 0, maxX: 1, minZ: 0, maxZ: 1 } } : r,
          ),
        },
      ],
    };
    const result = migrateLayout(from, flatBlueprint, tiny, lookup);
    expect(result.inventory).toEqual(expect.arrayContaining(['desk-a', 'books']));
  });

  it('a surface item stays on its host when the host has to find a new spot', () => {
    const from = starterLayout(); // books sit on desk-a at (2.5, 3.25)
    // the new tier builds a hearth where desk-a stood
    const hearth: Blueprint = {
      ...twoRoomBlueprint,
      fixtures: [
        {
          id: 'hearth',
          kind: 'hearth',
          level: 0,
          rect: { minX: 2, maxX: 3, minZ: 2.5, maxZ: 3.5 },
          yaw: 0,
        },
      ],
    };
    const result = migrateLayout(from, flatBlueprint, hearth, lookup);
    expect(result.inventory).toEqual([]);
    const items = result.layout.rooms.find((r) => r.roomId === 'work')!.items;
    const desk = items.find((i) => i.uid === 'desk-a')!;
    const books = items.find((i) => i.uid === 'books')!;
    expect([desk.x, desk.z]).not.toEqual([2.5, 3]);
    expect(books.on).toBe('desk-a');
    const ctx = placementContextFor(hearth, [], lookup);
    expect(validateLayout(result.layout, ctx).ok).toBe(true);
    expect(result.moved.map((m) => m.uid)).toContain('books');
  });

  it('a new tier whose room moved takes the furniture with it, level changes included', () => {
    const bps = loadBlueprints();
    // Cottage -> Family House: the living room is in a different place; its furniture follows it.
    const cottageLiving = roomsOf(bps.cottage).find((r) => r.id === 'living')!;
    const houseLiving = roomsOf(bps.house).find((r) => r.id === 'living')!;
    const from: HomeLayout = {
      schema: 2,
      tier: 'cottage',
      expansions: [],
      revision: 3,
      rooms: roomsOf(bps.cottage).map((r) => ({
        roomId: r.id,
        floorMat: null,
        wallMat: null,
        items:
          r.id === 'living'
            ? [
                placed('sofa', cottageLiving.rect.minX + 2, cottageLiving.rect.minZ + 4, {
                  roomId: 'living',
                  uid: 'living-sofa',
                  rot: 180,
                }),
              ]
            : [],
      })),
    };
    const result = migrateLayout(from, bps.cottage, bps.house, lookup);
    const sofa = result.layout.rooms.find((r) => r.roomId === 'living')!.items[0]!;
    expect(sofa.uid).toBe('living-sofa');
    expect(sofa.x).toBe(houseLiving.rect.minX + 2);
    expect(sofa.z).toBe(houseLiving.rect.minZ + 4);
    expect(result.layout.revision).toBe(3);
    const ctx = placementContextFor(bps.house, [], lookup);
    expect(validateLayout(result.layout, ctx).ok).toBe(true);
  });

  it('every shipped fixture pair keeps counts of rooms and doors', () => {
    expect(roomsOf(twoRoomBlueprint).length).toBe(2);
    expect(doorsOf(twoRoomBlueprint).length).toBe(2);
    expect(catalogItems.length).toBeGreaterThan(5);
  });
});
