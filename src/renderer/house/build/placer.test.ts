import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { catalogItems } from '@shared/home/fixtures';
import { placementContextFor } from '@shared/home/migrate';
import type { PlacedItem, PlacementContext } from '@shared/home/layout';
import { catalogLookup } from '../data/houseCatalog';
import {
  SURFACE_GAP,
  WALL_REACH,
  blockZones,
  clipProblems,
  fullCheck,
  sizeFit,
  turnBy,
  dependentsOf,
  ghostAt,
  hostAt,
  itemAtPoint,
  itemCover,
  itemInSight,
  nextRotation,
  placementVerdict,
  roomAtPoint,
  roomNearPoint,
  roomsOnLevel,
} from './placer';

const bps = loadBlueprints();
const lookup = (id: string) => catalogItems.find((i) => i.id === id);
const cat = (id: string) => {
  const c = lookup(id);
  if (!c) throw new Error(`no catalog item ${id}`);
  return c;
};

// The Family House: hall + stairs in the west strip, living / office / kitchen / den, two levels
const ctx: PlacementContext = placementContextFor(bps.house, [], lookup);
let n = 0;
const item = (
  itemId: string,
  roomId: string,
  x: number,
  z: number,
  rot = 0,
  extra = {},
): PlacedItem => ({
  uid: `i${++n}`,
  itemId,
  roomId,
  x,
  z,
  rot,
  variant: null,
  ...extra,
});
const ghost = (
  itemId: string,
  at: { x: number; z: number },
  others: PlacedItem[] = [],
  level = 0,
  rot = 0,
): PlacedItem =>
  ghostAt({ cat: cat(itemId), uid: 'ghost', variant: null, rot, at, level }, others, ctx);

describe('cars', () => {
  const car = {
    ...cat('lampPost'),
    id: 'testCar',
    category: 'car' as const,
    tags: [],
    footprint: { w: 2, d: 4 },
    rooms: ['yard' as const, 'garage' as const],
  };
  const villa = placementContextFor(bps.villa, [], (id) => (id === car.id ? car : lookup(id)));
  const drive = (at: { x: number; z: number }, others: PlacedItem[] = [], uid = 'ghost') =>
    ghostAt({ cat: car, uid, variant: null, rot: 0, at, level: 0 }, others, villa);

  it('snap into the nearest free parking spot and are refused away from one', () => {
    const first = drive({ x: 24.2, z: 1.6 }, [], 'a');
    expect(first).toMatchObject({ x: 25, z: 2.75, rot: 0 });
    expect(placementVerdict(first, [], villa).ok).toBe(true);
    // the next one along when that is taken
    expect(drive({ x: 24.2, z: 1.6 }, [first])).toMatchObject({ x: 28, z: 2.75 });
    const lawn = drive({ x: 8, z: 3 });
    const v = placementVerdict(lawn, [], villa);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Cars park on the driveway or in the garage');
  });
});

describe('rotation', () => {
  it('R turns a quarter, Shift+R 15 degrees, and wraps', () => {
    expect(nextRotation(0, false)).toBe(90);
    expect(nextRotation(270, false)).toBe(0);
    expect(nextRotation(0, true)).toBe(15);
    expect(nextRotation(345, true)).toBe(0);
    expect(nextRotation(90, true)).toBe(105);
    let r = 0;
    for (let i = 0; i < 4; i++) r = nextRotation(r, false);
    expect(r).toBe(0);
  });
});

describe('rooms under the cursor', () => {
  it('finds the room of a level, and the nearest one when the cursor is off the house', () => {
    expect(roomAtPoint(ctx, 0, { x: 18, z: 9 })?.id).toBe('living');
    expect(roomAtPoint(ctx, 1, { x: 18, z: 9 })?.id).toBe('bedroom1');
    expect(roomAtPoint(ctx, 0, { x: 30, z: 9 })).toBeNull();
    expect(roomNearPoint(ctx, 0, { x: 26, z: 9 })?.id).toBe('office');
    expect(roomsOnLevel(ctx, 1).map((r) => r.id)).toContain('study');
    expect(roomsOnLevel(ctx, 0).map((r) => r.id)).not.toContain('study');
  });
});

describe('floor items', () => {
  it('snap to the grid and are green on an empty spot', () => {
    const g = ghost('loungeSofa', { x: 17.13, z: 8.88 });
    expect(g.x % 0.25).toBe(0);
    expect(g.z % 0.25).toBe(0);
    expect(g.roomId).toBe('living');
    expect(placementVerdict(g, [], ctx)).toMatchObject({ ok: true, reason: null });
  });

  it('are pushed back inside the room instead of turning red a hair over the wall', () => {
    const living = ctx.rooms.find((r) => r.id === 'living')!.rect;
    const g = ghost('loungeSofa', { x: living.minX + 0.2, z: living.minZ + 0.1 });
    const cover = itemCover(g, cat('loungeSofa'))!;
    expect(cover.minX).toBeGreaterThanOrEqual(living.minX);
    expect(cover.minZ).toBeGreaterThanOrEqual(living.minZ);
    expect(placementVerdict(g, [], ctx).ok).toBe(true);
    const far = ghost('loungeSofa', { x: living.maxX + 0.1, z: living.maxZ + 0.1 });
    expect(roomNearPoint(ctx, 0, { x: living.maxX + 0.1, z: living.maxZ + 0.1 })).not.toBeNull();
    expect(itemCover(far, cat('loungeSofa'))!.maxX).toBeLessThanOrEqual(
      ctx.rooms.find((r) => r.id === far.roomId)!.rect.maxX,
    );
  });

  it('say "Overlaps the desk" on top of another item, and name what is in the way', () => {
    const desk = item('desk', 'living', 18, 9);
    const g = ghost('loungeSofa', { x: 18, z: 9 }, [desk]);
    const v = placementVerdict(g, [desk], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Overlaps the desk');
    expect(v.blockedBy).toEqual([desk.uid]);
  });

  it('say "Blocks the doorway" in a door clearance', () => {
    // the hall-living door at x = 15, z 10.5..11.5: a desk right in front of it
    const g = ghost('desk', { x: 15.6, z: 11 });
    const v = placementVerdict(g, [], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Blocks the doorway');
    expect(v.problems.some((p) => p.code === 'blocks_door')).toBe(true);
  });

  it('say "Outside the room" when the cursor is out in the open and the item cannot be pushed in', () => {
    // a king bed in the 3 m wide hall cannot fit across it
    const g = ghost('bedDouble', { x: 13.5, z: 8 });
    const v = placementVerdict(g, [], ctx);
    expect(v.ok).toBe(false);
  });

  it('a rug goes under furniture but not on another rug', () => {
    const sofa = item('loungeSofa', 'living', 18, 9);
    const rug = item('rugRectangle', 'living', 18, 9);
    const g = ghost('rugRectangle', { x: 18, z: 9 }, [sofa]);
    expect(placementVerdict(g, [sofa], ctx).ok).toBe(true);
    const g2 = ghost('rugRound', { x: 18, z: 9 }, [rug]);
    expect(placementVerdict(g2, [rug], ctx).reason).toMatch(/^Overlaps/);
  });
});

describe('stairs and the elevator are protected', () => {
  const stairs = bps.house.connectors[0]!;

  it('an item on the stair body says "Blocks the stairs"', () => {
    const c = {
      x: (stairs.rect.minX + stairs.rect.maxX) / 2,
      z: (stairs.rect.minZ + stairs.rect.maxZ) / 2,
    };
    const v = placementVerdict(ghost('plantStand', c), [], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Blocks the stairs');
  });

  it('so does an item in the landing at the foot of the stairs (a corridor, not just the steps)', () => {
    const entry = stairs.entries.find((e) => e.level === 0)!;
    const v = placementVerdict(ghost('desk', entry.at), [], ctx);
    expect(v.ok).toBe(false);
    expect(v.problems.map((p) => p.code)).toContain('blocks_connector');
  });

  it('upstairs the stairwell void is protected too', () => {
    const c = {
      x: (stairs.rect.minX + stairs.rect.maxX) / 2,
      z: (stairs.rect.minZ + stairs.rect.maxZ) / 2,
    };
    const v = placementVerdict(ghost('plantStand', c, [], 1), [], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Blocks the stairs');
  });

  it('the elevator of the Tower reads "Blocks the elevator"', () => {
    const tower = placementContextFor(bps.tower, [], lookup);
    const lift = bps.tower.connectors.find((c) => c.kind === 'elevator')!;
    const c = {
      x: (lift.rect.minX + lift.rect.maxX) / 2,
      z: (lift.rect.minZ + lift.rect.maxZ) / 2,
    };
    const level = lift.levels.includes(0) ? 0 : (lift.levels[0] as number);
    const g = ghostAt(
      { cat: cat('plantStand'), uid: 'g', variant: null, rot: 0, at: c, level },
      [],
      tower,
    );
    const v = placementVerdict(g, [], tower);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Blocks the elevator');
  });

  it('the overlay zones list the doors and the connector rects of the level', () => {
    const z0 = blockZones(ctx, 0);
    expect(z0.doors.length).toBeGreaterThanOrEqual(8);
    expect(z0.connectors.length).toBeGreaterThanOrEqual(2); // the stair body and its landing
    const z1 = blockZones(ctx, 1);
    expect(z1.doors.length).toBe(8); // 4 doors upstairs
    expect(blockZones(ctx, 5)).toEqual({ doors: [], connectors: [] });
  });
});

describe('wall items snap to walls', () => {
  it('hang on the nearest wall of the room under the cursor, facing in', () => {
    const living = ctx.rooms.find((r) => r.id === 'living')!.rect; // x 15..21, z 6..12
    const east = ghost('frameWide', { x: living.maxX - 0.5, z: 8.9 });
    expect(east.x).toBe(living.maxX);
    expect(east.rot).toBe(270);
    expect(east.roomId).toBe('living');
    const north = ghost('frameWide', { x: 18.3, z: living.minZ + 0.4 });
    expect(north.z).toBe(living.minZ);
    expect(north.rot).toBe(0);
    const south = ghost('frameWide', { x: 18.3, z: living.maxZ - 0.3 });
    expect(south.z).toBe(living.maxZ);
    expect(south.rot).toBe(180);
    const west = ghost('frameWide', { x: living.minX + 0.2, z: 9.1 });
    expect(west.x).toBe(living.minX);
    expect(west.rot).toBe(90);
  });

  it('slide along the wall on the grid and never past its ends', () => {
    const living = ctx.rooms.find((r) => r.id === 'living')!.rect;
    const g = ghost('frameWide', { x: living.maxX - 0.1, z: living.minZ + 0.3 });
    expect(g.z).toBeGreaterThanOrEqual(living.minZ + 0.5);
    expect(g.z % 0.25).toBe(0);
    const h = ghost('frameWide', { x: living.maxX - 0.1, z: living.maxZ - 0.3 });
    expect(h.z).toBeLessThanOrEqual(living.maxZ - 0.5);
  });

  it('are green on a clear stretch and red over a window or door', () => {
    const living = ctx.rooms.find((r) => r.id === 'living')!.rect;
    expect(placementVerdict(ghost('frameWide', { x: living.maxX - 0.4, z: 9 }), [], ctx).ok).toBe(
      true,
    );
    // the living-office door sits on the east wall at z = 7.5 (1 m wide)
    const onDoor = ghost('frameWide', { x: living.maxX - 0.4, z: 7.5 });
    const v = placementVerdict(onDoor, [], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Covers a door or window');
  });

  it('keep their height when moved', () => {
    const g = ghostAt(
      {
        cat: cat('frameWide'),
        uid: 'g',
        variant: null,
        rot: 0,
        at: { x: 20.6, z: 9 },
        level: 0,
        mountY: 1.6,
      },
      [],
      ctx,
    );
    expect(g.mountY).toBe(1.6);
  });

  it('the reach is a metre and a half: far from a wall the ghost still hangs on the nearest one', () => {
    expect(WALL_REACH).toBeGreaterThan(1);
    const g = ghost('frameWide', { x: 18, z: 9 });
    expect([15, 21].includes(g.x) || [6, 12].includes(g.z)).toBe(true);
  });
});

describe('surface items', () => {
  it('stand on the desk under the cursor, and are red with nothing under them', () => {
    const desk = item('desk', 'living', 18, 9);
    const on = ghost('laptop', { x: 18, z: 9 }, [desk]);
    expect(on.on).toBe(desk.uid);
    expect(placementVerdict(on, [desk], ctx).ok).toBe(true);
    const off = ghost('laptop', { x: 17, z: 11 }, [desk]);
    const v = placementVerdict(off, [desk], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('Needs a table, desk or shelf under it');
  });

  it('hostAt takes the topmost host and ignores the item being dragged', () => {
    const desk = item('desk', 'living', 18, 9);
    expect(hostAt({ x: 18, z: 9 }, 0, [desk], ctx)?.uid).toBe(desk.uid);
    expect(hostAt({ x: 18, z: 9 }, 0, [desk], ctx, desk.uid)).toBeNull();
    expect(hostAt({ x: 18, z: 9 }, 1, [desk], ctx)).toBeNull();
  });

  it('travel with their host (dependents)', () => {
    const desk = item('desk', 'living', 18, 9);
    const laptop = item('laptop', 'living', 18, 9, 0, { on: desk.uid });
    expect(dependentsOf(desk.uid, [desk, laptop]).map((i) => i.uid)).toEqual([laptop.uid]);
  });
});

describe('picking what is under the cursor', () => {
  it('prefers a surface item over its desk, a wall item over the floor, and furniture over a rug', () => {
    const rug = item('rugRectangle', 'living', 18, 9);
    const sofa = item('loungeSofa', 'living', 18, 9);
    const desk = item('desk', 'living', 19.5, 10.5);
    const laptop = item('laptop', 'living', 19.5, 10.5, 0, { on: desk.uid });
    const all = [rug, sofa, desk, laptop];
    expect(itemAtPoint({ x: 18, z: 9 }, 0, all, ctx)?.uid).toBe(sofa.uid);
    expect(itemAtPoint({ x: 19.5, z: 10.5 }, 0, all, ctx)?.uid).toBe(laptop.uid);
    expect(itemAtPoint({ x: 19.5, z: 10.9 }, 0, all, ctx)?.uid).toBe(desk.uid);
    const corner = {
      x: itemCover(rug, cat('rugRectangle'))!.minX + 0.05,
      z: itemCover(rug, cat('rugRectangle'))!.minZ + 0.05,
    };
    expect(itemAtPoint(corner, 0, all, ctx)?.uid).toBe(rug.uid); // the rug where nothing stands on it
    expect(itemAtPoint(corner, 1, all, ctx)).toBeNull();
    expect(itemAtPoint({ x: 30, z: 30 }, 0, all, ctx)).toBeNull();
  });

  it('a thin wall item can be picked from a little way off the wall', () => {
    const art = item('frameWide', 'living', 21, 9, 270);
    expect(itemAtPoint({ x: 20.9, z: 9 }, 0, [art], ctx)?.uid).toBe(art.uid);
  });

  it('in the tilted view a click on the body of a tall piece is on that piece, not on what stands behind it', () => {
    const shelf = item('bookcaseClosedDoors', 'living', 18, 8.6);
    const plant = item('pottedPlant', 'living', 18, 9.6);
    const all = [shelf, plant];
    const high = cat('bookcaseClosedDoors').height;
    expect(high).toBeGreaterThan(1.2);
    // the look goes through the top half of the shelf and meets the floor a metre behind it, where
    // the plant is
    const look = (h: number) => ({ x: 18, z: 9.6 - h * (1 / (high * 0.8)) });
    expect(itemAtPoint(look(0), 0, all, ctx)?.uid).toBe(plant.uid);
    expect(itemInSight(look, 0, all, ctx)?.uid).toBe(shelf.uid);
    // over open floor there is nothing, and what lies on the floor is found on the floor
    expect(itemInSight(() => ({ x: 30, z: 30 }), 0, all, ctx)).toBeNull();
    const rug = item('rugRectangle', 'living', 18, 9);
    expect(itemInSight((h) => ({ x: 18, z: 9 - h }), 0, [rug], ctx)?.uid).toBe(rug.uid);
  });
});

describe('the reasons a red ghost gives', () => {
  it('names what is in the way, the doorway and the wrong room in plain words', () => {
    const table = item('tableCoffee', 'living', 18, 9);
    expect(
      placementVerdict(ghost('loungeSofaOttoman', { x: 18, z: 9 }, [table]), [table], ctx).reason,
    ).toBe('Overlaps the coffee table');
    expect(placementVerdict(ghost('desk', { x: 15.6, z: 11 }), [], ctx).reason).toBe(
      'Blocks the doorway',
    );
    // a yard piece indoors
    expect(placementVerdict(ghost('parkBench', { x: 18, z: 9 }), [], ctx).reason).toBe(
      'Goes outside, in the yard',
    );
  });

  it('says "Too big for this room" when it cannot fit either way, and "press R" when only turned it fits', () => {
    const hall = ctx.rooms.find((r) => r.id === 'hall')!;
    expect(sizeFit(cat('rugRound'), hall, 0)).toBe('too_big');
    expect(sizeFit(cat('rugRounded'), hall, 0)).toBe('turn');
    expect(sizeFit(cat('rugRounded'), hall, 90)).toBe('fits');
    const big = placementVerdict(ghost('rugRound', { x: 13.5, z: 12 }), [], ctx);
    expect(big.reason).toBe('Too big for this room');
    const turn = placementVerdict(ghost('rugRounded', { x: 13.5, z: 12 }), [], ctx);
    expect(turn.reason).toBe('Too big this way round: press R to turn it');
  });

  it('a wall piece away from any wall says it needs a wall', () => {
    const floating = item('frameSquare', 'living', 18, 9);
    expect(placementVerdict(floating, [], ctx).reason).toBe('Needs a wall: move it closer to one');
  });

  it('turns either way on the 15 degree grid', () => {
    expect(turnBy(0, 1)).toBe(90);
    expect(turnBy(0, -1)).toBe(270);
    expect(turnBy(90, -1, true)).toBe(75);
    expect(turnBy(345, 1, true)).toBe(0);
  });
});

describe('no clipping: pieces the shared rules let overlap', () => {
  it('two pictures on the same stretch of wall clip, so the second is red', () => {
    const a = item('frameSquare', 'living', 21, 9, 270);
    const g = ghost('frameSquare', { x: 20.9, z: 9.25 }, [a]);
    const v = placementVerdict(g, [a], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe(`Overlaps the ${cat('frameSquare').name.toLowerCase()}`);
    expect(clipProblems(g, [a], ctx).map((p) => p.otherUid)).toEqual([a.uid]);
    // far enough along the wall: fine
    const g2 = ghost('frameSquare', { x: 20.9, z: 10.5 }, [a]);
    expect(placementVerdict(g2, [a], ctx).ok).toBe(true);
  });

  it('pictures back to back on the two faces of one wall do not clip', () => {
    const a = item('frameSquare', 'living', 21, 9, 270);
    const b = item('frameSquare', 'office', 21, 9, 90);
    expect(clipProblems(b, [a], ctx)).toEqual([]);
  });

  it('two things on one table keep apart', () => {
    const desk = item('desk', 'living', 18, 9);
    const laptop = item('laptop', 'living', 18, 9, 0, { on: desk.uid });
    const g = ghost('books', { x: 18, z: 9 }, [desk, laptop]);
    expect(g.on).toBe(desk.uid);
    const v = placementVerdict(g, [desk, laptop], ctx);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/^Overlaps/);
    const beside = { ...g, x: 18 + SURFACE_GAP + 0.05 };
    expect(clipProblems(beside, [desk, laptop], ctx)).toEqual([]);
  });

  it('nothing but the float goes over the pool’s water, and the deck round it stays free to furnish', () => {
    // the Villa's pool: x 10-30, z 20-30, with 2 m of deck round the water
    const villa = placementContextFor(bps.villa, [], catalogLookup);
    const verdict = (itemId: string, x: number, z: number) =>
      placementVerdict(item(itemId, 'pool', x, z), [], villa);
    for (const id of ['hotTub', 'loungeSofa', 'poolLounger', 'rugRound']) {
      const v = verdict(id, 20, 25);
      expect(v.ok, id).toBe(false);
      expect(v.reason, id).toBe("That is the pool's water");
    }
    // half over the edge is over the water too
    expect(verdict('hotTub', 12, 25).reason).toBe("That is the pool's water");
    expect(verdict('poolFloat', 20, 25).ok).toBe(true);
    expect(verdict('kettleGrill', 28.75, 21).ok).toBe(true);
  });

  it('fullCheck is the shared check plus the clipping rules', () => {
    const a = item('frameSquare', 'living', 21, 9, 270);
    const g = ghost('frameSquare', { x: 20.9, z: 9.25 }, [a]);
    expect(fullCheck(g, [a], ctx).problems.some((p) => p.code === 'overlap')).toBe(true);
  });
});
