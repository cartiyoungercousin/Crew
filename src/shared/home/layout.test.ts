import { describe, expect, it } from 'vitest';
import { flatBlueprint, lookup, placed, starterLayout } from './fixtures';
import { loadBlueprints } from './blueprints';
import { placementContextFor } from './migrate';
import {
  checkPlacement,
  issuesByItem,
  itemFootprint,
  reachabilityTargets,
  validateLayout,
  type HomeLayout,
  type PlacedItem,
  layoutByFloor,
  layoutWarnings,
  workSeatsOf,
  type PlacementContext,
} from './layout';

const ctx: PlacementContext = placementContextFor(flatBlueprint, [], lookup);
const items = (l: HomeLayout): PlacedItem[] => l.rooms.flatMap((r) => r.items);
const codes = (item: PlacedItem, layout = starterLayout()) =>
  checkPlacement(item, items(layout), ctx).problems.map((p) => p.code);

describe('layout', () => {
  it('the starter layout is valid', () => {
    const r = validateLayout(starterLayout(), ctx);
    expect(r.ok ? [] : r.issues).toEqual([]);
  });

  it('footprints rotate with the item', () => {
    const desk = lookup('desk');
    expect(itemFootprint(placed('desk', 3, 3), desk)).toEqual({
      minX: 2.55,
      maxX: 3.45,
      minZ: 2.1,
      maxZ: 3.9,
    });
    expect(itemFootprint(placed('desk', 3, 3, { rot: 90 }), desk)).toEqual({
      minX: 2.1,
      maxX: 3.9,
      minZ: 2.55,
      maxZ: 3.45,
    });
    expect(itemFootprint(placed('rug', 3, 3), lookup('rug'))).toBeNull(); // walk-over
  });

  it('rejects off-grid positions and odd rotations', () => {
    expect(codes(placed('plant', 5.1, 9))).toContain('bad_position');
    expect(codes(placed('plant', 5, 9, { rot: 10 }))).toContain('bad_rotation');
    expect(codes(placed('plant', 5, 9, { rot: 45 }))).toEqual([]);
  });

  it('rejects overlaps but lets rugs lie under furniture (not under other rugs)', () => {
    expect(codes(placed('plant', 2.5, 3))).toContain('overlap'); // on desk-a
    expect(codes(placed('rug', 2.5, 4))).toEqual([]); // under the desks
    expect(codes(placed('rug', 6.5, 4))).toContain('overlap'); // on the other rug
  });

  it('keeps the door clearance free and items inside the room', () => {
    // Front door: x 0.85..1.77 on the z = 0 wall; clearance 0.9 deep into the room.
    const c = checkPlacement(placed('plant', 1.25, 0.5), items(starterLayout()), ctx);
    expect(c.problems).toContainEqual({ code: 'blocks_door', doorId: 'front' });
    expect(codes(placed('plant', 12.25, 6))).toContain('outside_room');
    expect(codes(placed('plant', 5, 9, { roomId: 'garage' }))).toContain('wrong_room');
  });

  it('wall items hang on a wall and never over a door or window', () => {
    expect(codes(placed('art', 6, 6))).toContain('not_on_wall');
    expect(codes(placed('art', 0, 5.5, { rot: 90 }))).toContain('over_opening'); // the window
    expect(codes(placed('art', 1.25, 0))).toContain('over_opening'); // the door
    expect(codes(placed('art', 9, 0))).toEqual([]);
  });

  it('surface items need a desk, table or shelf under them', () => {
    expect(codes(placed('books', 5, 9))).toContain('no_surface');
    expect(codes(placed('books', 2.5, 5.5, { on: 'desk-b' }))).toEqual([]);
    expect(codes(placed('books', 9, 9, { on: 'desk-b' }))).toContain('no_surface');
  });

  it('has no utility rule and no desk cap, but unique uids', () => {
    const none = starterLayout();
    none.rooms[0]!.items = none.rooms[0]!.items.filter(
      (i) => i.itemId !== 'desk' && i.itemId !== 'books',
    );
    expect(validateLayout(none, ctx).ok).toBe(true); // no desks, no utilities: still a valid layout

    const many = starterLayout();
    for (let k = 0; k < 9; k++)
      many.rooms[0]!.items.push(
        placed('desk', 9.5, 4, {
          uid: `d${k}`,
          x: 4 + (k % 4) * 1.25,
          z: 8 + Math.floor(k / 4) * 2,
        }),
      );
    // overlapping desks are an overlap problem, never a "too many desks" one
    const r2 = validateLayout(many, ctx);
    expect(!r2.ok && r2.issues.some((i) => i.message.includes('desks'))).toBe(false);

    const dup = starterLayout();
    dup.rooms[0]!.items.push({ ...dup.rooms[0]!.items[0]! });
    const r3 = validateLayout(dup, ctx);
    expect(!r3.ok && r3.issues.some((i) => i.message === 'duplicate uid')).toBe(true);
    const wrongSchema = { ...starterLayout(), schema: 1 };
    expect(validateLayout(wrongSchema, ctx).ok).toBe(false);
  });

  it('warns (never refuses) when there are fewer than 8 work seats', () => {
    const layout = starterLayout(); // two desks
    expect(workSeatsOf(layout, lookup)).toBe(2);
    expect(layoutWarnings(layout, lookup)[0]?.code).toBe('few_work_seats');
    expect(validateLayout(layout, ctx).ok).toBe(true);
    layout.rooms[0]!.items.push(placed('kitchenTable', 8, 8, { uid: 'big' }));
    layout.rooms[0]!.items.push(placed('kitchenTable', 8, 10, { uid: 'big2' }));
    layout.rooms[0]!.items.push(placed('kitchenTable', 10.5, 10, { uid: 'big3' }));
    expect(workSeatsOf(layout, lookup)).toBe(14);
    expect(layoutWarnings(layout, lookup)).toEqual([]);
  });

  it('groups issues by item so build mode can pulse the culprits', () => {
    const bad = starterLayout();
    bad.rooms[0].items.push(placed('plant', 1.25, 0.5, { uid: 'blocker' }));
    const r = validateLayout(bad, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(issuesByItem(r.issues).get('blocker')).toEqual(['blocks the door front']);
  });

  it('lists the reachability targets: doors, seats, stations, beds, connector entries and the gate', () => {
    const t = reachabilityTargets(starterLayout(), flatBlueprint, ctx.doors, lookup, (it) => ({
      x: it.x + 0.5,
      z: it.z,
    }));
    const kinds = t.map((x) => `${x.kind}:${x.ref}`);
    expect(kinds).toEqual(
      expect.arrayContaining(['door:front', 'seat:desk-a', 'seat:desk-b', 'gate:gate']),
    );
    expect(kinds.some((k) => k.endsWith(':sofa'))).toBe(false);
  });
});

describe('multi-floor layout rules (the real Family House)', () => {
  const house = loadBlueprints().house;
  const houseCtx = placementContextFor(house, [], lookup);
  const empty = (): HomeLayout => ({
    schema: 2,
    tier: 'house',
    expansions: [],
    revision: 0,
    rooms: houseCtx.rooms.map((r) => ({ roomId: r.id, floorMat: null, wallMat: null, items: [] })),
  });

  it('items on different levels never overlap, even at the same x and z', () => {
    const layout = empty();
    layout.rooms
      .find((r) => r.roomId === 'living')!
      .items.push(placed('desk', 17, 9, { roomId: 'living', uid: 'down' }));
    layout.rooms
      .find((r) => r.roomId === 'bedroom1')!
      .items.push(placed('desk', 17, 9, { roomId: 'bedroom1', uid: 'up' }));
    expect(validateLayout(layout, houseCtx).ok).toBe(true);
    // ...but two desks on one level still do
    layout.rooms
      .find((r) => r.roomId === 'living')!
      .items.push(placed('desk', 17, 9, { roomId: 'living', uid: 'down2' }));
    expect(validateLayout(layout, houseCtx).ok).toBe(false);
  });

  it('doors only block items on their own level', () => {
    // The front door is on level 0 at x 13.5..14.5 on z = 6; the same spot upstairs is free
    const up = placed('plant', 14, 6.4, { roomId: 'upper-hall', uid: 'p-up' });
    expect(checkPlacement(up, [], houseCtx).problems.map((p) => p.code)).not.toContain(
      'blocks_door',
    );
    const down = placed('plant', 14, 6.4, { roomId: 'hall', uid: 'p-down' });
    expect(checkPlacement(down, [], houseCtx).problems.map((p) => p.code)).toContain('blocks_door');
  });

  it('stairs block items on both levels: the body (a void upstairs) and the landings', () => {
    const stair = house.connectors[0]!;
    const body = {
      x: (stair.rect.minX + stair.rect.maxX) / 2,
      z: (stair.rect.minZ + stair.rect.maxZ) / 2,
    };
    for (const room of ['hall', 'upper-hall']) {
      const p = placed('plant', body.x, body.z, { roomId: room, uid: `on-${room}` });
      expect(checkPlacement(p, [], houseCtx).problems.map((q) => q.code)).toContain(
        'blocks_connector',
      );
    }
    // right at the bottom landing (level 0, just below the stair's far end)
    const landing = placed('plant', 12.75, 14.25, { roomId: 'hall', uid: 'landing' });
    expect(checkPlacement(landing, [], houseCtx).problems.map((q) => q.code)).toContain(
      'blocks_connector',
    );
    const away = placed('plant', 14.5, 16, { roomId: 'hall', uid: 'away' });
    expect(checkPlacement(away, [], houseCtx).ok).toBe(true);
  });

  it('groups a layout by floor, ascending', () => {
    const groups = layoutByFloor(empty(), house);
    expect(groups.map((g) => g.level)).toEqual([0, 1]);
    expect(groups[1]!.rooms.map((r) => r.roomId).sort()).toEqual(
      ['bedroom1', 'bedroom2', 'playroom', 'study', 'upper-hall'].sort(),
    );
  });
});
