import { describe, expect, it } from 'vitest';
import { roomsOf } from '../home/blueprint';
import { loadBlueprints } from '../home/blueprints';
import { lookup, placed } from '../home/fixtures';
import type { HomeLayout, PlacedItem } from '../home/layout';
import { defaultSeatAnchors, sofaSeatCount, spotsOf, workSeatCount } from './spots';

const house = loadBlueprints().house;

function layout(items: PlacedItem[]): HomeLayout {
  return {
    schema: 2,
    tier: 'house',
    expansions: [],
    revision: 1,
    rooms: roomsOf(house).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === r.id),
    })),
  };
}

describe('spots', () => {
  const items = [
    placed('loungeSofa', 12, 11, { roomId: 'living', uid: 'sofa' }),
    placed('bed', 12, 9, { roomId: 'bedroom1', uid: 'bed' }),
    placed('desk', 18.5, 9, { roomId: 'office', uid: 'deskA' }),
    placed('pool', 12, 16, { roomId: 'kitchen', uid: 'poolTable' }),
    placed('kitchenTable', 13, 16, { roomId: 'kitchen', uid: 'table' }),
    placed('desk', 20.5, 9, { roomId: 'office', uid: 'deskB' }),
    placed('plant', 10, 10, { roomId: 'living', uid: 'plant' }),
  ];
  const spots = spotsOf({ layout: layout(items), blueprint: house, catalog: lookup });

  it('lists work seats first, then stations, then beds, then sofa seats, in a deterministic order', () => {
    const kinds = spots.map((s) => s.kind);
    expect(kinds).toEqual([...kinds].sort((a, b) => order(a) - order(b)));
    expect(spots.map((s) => s.index)).toEqual(spots.map((_, i) => i));
    // 2 desks (1 seat each) + a 4-seat table; the pool station has two player slots
    expect(workSeatCount(spots)).toBe(6);
    expect(spots.filter((s) => s.kind === 'station')).toHaveLength(2);
    expect(spots.filter((s) => s.kind === 'bed')).toHaveLength(1);
    expect(spots.filter((s) => s.kind === 'sofa').length).toBeGreaterThanOrEqual(1);
    const again = spotsOf({ layout: layout(items), blueprint: house, catalog: lookup });
    expect(again).toEqual(spots);
  });

  it('carries the room kind and the level of the spot', () => {
    const bed = spots.find((s) => s.kind === 'bed')!;
    expect(bed).toMatchObject({ roomId: 'bedroom1', roomKind: 'bedroom', level: 1 });
    const desk = spots.find((s) => s.itemUid === 'deskA')!;
    expect(desk).toMatchObject({ roomKind: 'office', level: 0 });
  });

  it('places seats relative to the item, rotated with it', () => {
    const one = spotsOf({
      layout: layout([placed('desk', 18.5, 9, { roomId: 'office', uid: 'd', rot: 90 })]),
      blueprint: house,
      catalog: lookup,
      seatAnchors: (id) => (id === 'desk' ? [{ x: 0, z: 0.5, yaw: Math.PI }] : undefined),
    });
    // an anchor 0.5 m along the item's +z, with the item turned to face +x: the seat is 0.5 m along
    // +x
    expect(one[0]!.at.x).toBeCloseTo(19, 6);
    expect(one[0]!.at.z).toBeCloseTo(9, 6);
    expect(one[0]!.yaw).toBeCloseTo(Math.PI / 2 + Math.PI, 6);
  });

  it('spreads seats along the long side when the def has no anchors', () => {
    const table = lookup('kitchenTable')!;
    const a = defaultSeatAnchors(table, 4);
    expect(a).toHaveLength(4);
    expect(new Set(a.map((s) => s.x)).size).toBe(4);
    expect(a.every((s) => s.z === 0)).toBe(true);
    expect(sofaSeatCount(lookup('loungeSofa')!)).toBe(2);
  });

  it('items that are not placed on the floor and unknown items give no spots', () => {
    const none = spotsOf({
      layout: layout([
        placed('art', 9, 8, { roomId: 'living', uid: 'a' }),
        placed('nope', 11, 9, { roomId: 'living', uid: 'n' }),
      ]),
      blueprint: house,
      catalog: lookup,
    });
    expect(none).toEqual([]);
  });
});

function order(kind: string): number {
  return ['work', 'station', 'bed', 'sofa'].indexOf(kind);
}
