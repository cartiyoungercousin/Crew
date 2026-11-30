// Where a carried item fits

import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { catalogItems } from '@shared/home/fixtures';
import { placementContextFor } from '@shared/home/migrate';
import type { PlacedItem, PlacementContext } from '@shared/home/layout';
import { floorName } from '../world/cutaway';
import {
  fitMap,
  fitStep,
  levelCanTake,
  levelsThatTake,
  nearestSpot,
  noFitMessage,
  place,
  snapToFit,
  type FitRequest,
} from './fit';
import { placementVerdict, roomsOnLevel } from './placer';

const bps = loadBlueprints();
const lookup = (id: string) => catalogItems.find((i) => i.id === id);
const cat = (id: string) => {
  const c = lookup(id);
  if (!c) throw new Error(`no catalog item ${id}`);
  return c;
};
const ctx: PlacementContext = placementContextFor(bps.house, [], lookup);
const req = (itemId: string, level = 0, rot = 0): FitRequest => ({
  cat: cat(itemId),
  uid: 'hand',
  variant: null,
  rot,
  level,
});
const item = (uid: string, itemId: string, roomId: string, x: number, z: number): PlacedItem => ({
  uid,
  itemId,
  roomId,
  x,
  z,
  rot: 0,
  variant: null,
});
const levels = [1, 0];

describe('the fit map', () => {
  it('every spot it lists is a placement the Placer accepts', () => {
    const others = [item('t1', 'tableCoffee', 'living', 18, 9)];
    const map = fitMap(req('loungeSofaOttoman'), others, ctx);
    expect(map.spots.length).toBeGreaterThan(10);
    expect(map.cells.length).toBeGreaterThanOrEqual(map.spots.length);
    for (const s of map.spots) expect(placementVerdict(s.item, others, ctx).ok).toBe(true);
    expect(map.rooms).toContain('living');
  });

  it('leaves out the cells over other pieces, doors and stairs', () => {
    const table = item('t1', 'tableCoffee', 'living', 18, 9);
    const map = fitMap(req('loungeSofaOttoman'), [table], ctx);
    const overTable = map.cells.some(
      (c) => c.minX <= 18 && c.maxX >= 18 && c.minZ <= 9 && c.maxZ >= 9,
    );
    expect(overTable).toBe(false);
  });

  it('an outdoor piece fits only in the yards, and nowhere upstairs', () => {
    const ground = fitMap(req('parkBench', 0), [], ctx);
    expect(ground.rooms.length).toBeGreaterThan(0);
    for (const id of ground.rooms) expect(ctx.rooms.find((r) => r.id === id)?.kind).toBe('yard');
    expect(fitMap(req('parkBench', 1), [], ctx).spots).toEqual([]);
  });

  it('uses coarser cells on a big lot', () => {
    expect(fitStep(roomsOnLevel(ctx, 1))).toBeLessThan(fitStep(roomsOnLevel(ctx, 0)) + 1e-9);
  });

  it('suggests the free spot nearest the middle of the view', () => {
    const map = fitMap(req('loungeSofaOttoman'), [], ctx);
    const s = nearestSpot(map, { x: 18, z: 9 });
    expect(s).not.toBeNull();
    expect(Math.hypot(s!.at.x - 18, s!.at.z - 9)).toBeLessThan(0.6);
    expect(nearestSpot({ cells: [], spots: [], rooms: [] }, { x: 0, z: 0 })).toBeNull();
  });
});

describe('snapping a red ghost onto a green spot', () => {
  it('slides off a neighbour when green is within half a metre', () => {
    const table = item('t1', 'tableCoffee', 'living', 18, 9);
    // just over the table's edge: red at the cursor, green a step away
    const at = { x: 18, z: 9.75 };
    const snapped = snapToFit(req('loungeSofaOttoman'), at, [table], ctx);
    expect(snapped).not.toBeNull();
    expect(placementVerdict(snapped!, [table], ctx).ok).toBe(true);
    expect(Math.hypot(snapped!.x - at.x, snapped!.z - at.z)).toBeLessThanOrEqual(0.75);
  });

  it('stays red in the middle of a big piece (nothing green within reach)', () => {
    const bed = item('b1', 'bedDouble', 'bedroom1', 18, 9);
    expect(snapToFit(req('loungeSofaOttoman', 1), { x: 18, z: 9 }, [bed], ctx)).toBeNull();
  });
});

describe('which floors could take it', () => {
  it('knows a yard piece goes on the ground floor only', () => {
    expect(levelCanTake(cat('parkBench'), 0, ctx)).toBe(true);
    expect(levelCanTake(cat('parkBench'), 1, ctx)).toBe(false);
    expect(levelsThatTake(cat('parkBench'), levels, ctx)).toEqual([0]);
    expect(levelsThatTake(cat('loungeSofaOttoman'), levels, ctx)).toEqual([1, 0]);
  });

  it('names the floor with room when this one has none, and offers to go there', () => {
    const spots = (l: number) => fitMap(req('parkBench', l), [], ctx).spots.length;
    const n = noFitMessage(cat('parkBench'), 1, levels, ctx, spots, floorName);
    expect(n.message).toBe('Goes outside, in the yard: on the ground floor.');
    expect(n.goTo).toEqual({ level: 0, name: 'Ground floor' });
  });

  it('says a full floor is full, and points at a floor with a free spot', () => {
    const n = noFitMessage(
      cat('loungeSofaOttoman'),
      1,
      levels,
      ctx,
      (l) => (l === 1 ? 0 : 5),
      floorName,
    );
    expect(n.message).toMatch(
      /No free spot for the ottoman on floor 1\. There is room on the ground floor/,
    );
    expect(n.goTo?.level).toBe(0);
  });

  it('when no floor has room it says how to make some, and it waits in storage', () => {
    const n = noFitMessage(cat('loungeSofaOttoman'), 0, levels, ctx, () => 0, floorName);
    expect(n.goTo).toBeNull();
    expect(n.message).toMatch(/Put something away/);
  });

  it('a piece for a room the house does not have says so', () => {
    const pool = catalogItems.find((i) => i.rooms?.length === 1 && i.rooms[0] === 'pool');
    if (!pool) return;
    const n = noFitMessage(pool, 0, levels, ctx, () => 0, floorName);
    expect(n.message).toMatch(/this house has none yet/);
  });

  it('puts floor names inside a sentence', () => {
    expect(place('Ground floor')).toBe('the ground floor');
    expect(place('Floor 2')).toBe('floor 2');
    expect(place('Basement 1')).toBe('basement 1');
  });
});
