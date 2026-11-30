import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type Blueprint } from '../home/blueprint';
import { loadBlueprints } from '../home/blueprints';
import { lookup, placed } from '../home/fixtures';
import type { HomeLayout, PlacedItem } from '../home/layout';
import {
  ConnectorGraph,
  buildFloorStack,
  checkStackReachability,
  describeUnreachable,
  floodStack,
  levelPlan,
} from './multiFloor';
import { pointReached, DOOR_SNAP } from './reachability';

const bps = loadBlueprints();

function layoutOf(bp: Blueprint, items: PlacedItem[] = []): HomeLayout {
  return {
    schema: 2,
    tier: bp.tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === r.id),
    })),
  };
}

describe('floor stack', () => {
  it('builds one grid per level: ground is walkable lot, upper levels are void outside their rooms', () => {
    const house = bps.house;
    const stack = buildFloorStack(house);
    expect(stack.levels.map((l) => l.level)).toEqual([0, 1]);
    const ground = stack.byLevel.get(0)!.floor.grid;
    const upper = stack.byLevel.get(1)!.floor.grid;
    expect(ground.isWalkable({ x: 30, z: 30 })).toBe(true);
    expect(upper.isWalkable({ x: 30, z: 30 })).toBe(false);
    expect(upper.isWalkable({ x: 17, z: 9 })).toBe(true); // a bedroom
  });

  it('stairs are obstacles on every level they serve, with the landings walkable', () => {
    const house = bps.house;
    const stair = house.connectors[0]!;
    expect(levelPlan(house, [], 0).extraObstacles).toEqual([stair.rect]);
    expect(levelPlan(house, [], 1).extraObstacles).toEqual([stair.rect]);
    const stack = buildFloorStack(house);
    const body = { x: 12.9, z: 11.5 };
    expect(stack.byLevel.get(0)!.floor.grid.isWalkable(body)).toBe(false);
    expect(stack.byLevel.get(1)!.floor.grid.isWalkable(body)).toBe(false); // the stair void
    for (const e of stair.entries) {
      expect(stack.byLevel.get(e.level)!.floor.grid.isWalkable(e.at), `entry ${e.level}`).toBe(
        true,
      );
    }
  });

  it('a bare level-0 flood from the entrance crosses the stairs and reaches the upper floor', () => {
    const stack = buildFloorStack(bps.house);
    const reached = floodStack(stack, bps.house.entrance.at);
    const upper = stack.byLevel.get(1)!;
    const seen = reached.get(1)!;
    expect(seen).not.toBeNull();
    const top = bps.house.connectors[0]!.entries.find((e) => e.level === 1)!;
    expect(pointReached(upper.floor.grid, seen, top.at, DOOR_SNAP)).toBe(true);
    expect(pointReached(upper.floor.grid, seen, { x: 17, z: 16 }, DOOR_SNAP)).toBe(true); // bedroom2
  });
});

describe('multi-floor reachability', () => {
  it('every tier is fully reachable (doors, stairs, elevator, the gate) with nothing placed', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const r = checkStackReachability(bp, [], layoutOf(bp), lookup);
      expect(r.ok ? 'ok' : JSON.stringify(r.unreachable.slice(0, 3)), `${t}`).toBe('ok');
    }
  });

  it('reaches the basement of the Villa and the roof terrace of the Tower', () => {
    const villa = bps.villa;
    const stack = buildFloorStack(villa);
    const reachedVilla = floodStack(stack, villa.entrance.at);
    expect(reachedVilla.get(-1)).not.toBeNull();
    const tower = bps.tower;
    const reachedTower = floodStack(buildFloorStack(tower), tower.entrance.at);
    expect(reachedTower.get(5)).not.toBeNull();
  });

  it('flags a blocked stair: the way up is cut off, and the blocker is named', () => {
    const house = bps.house;
    // a big table dropped on the bottom landing of the stairs (bypassing the placer on purpose)
    const blocker = placed('kitchenTable', 13, 14.75, { roomId: 'hall', uid: 'blocker', rot: 0 });
    const r = checkStackReachability(house, [], layoutOf(house, [blocker]), lookup);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const stairEntry = r.unreachable.find((u) => u.kind === 'connector' && u.level === 0);
    const upper = r.unreachable.find((u) => u.kind === 'connector' && u.level === 1);
    expect(stairEntry?.blockers).toContain('blocker');
    expect(upper?.blockers).toContain('blocker');
    expect(r.unreachable.some((u) => u.kind === 'door' && u.level === 1)).toBe(true); // rooms upstairs
    expect(describeUnreachable(upper!)).toMatch(/way up to level 1/);
  });

  it('an item on an upper floor is not an obstacle downstairs', () => {
    const house = bps.house;
    const up = placed('kitchenTable', 18, 9, { roomId: 'bedroom1', uid: 'up-table' });
    const r = checkStackReachability(house, [], layoutOf(house, [up]), lookup);
    expect(r.ok).toBe(true);
  });

  it('blocking the front door cuts that door off (the back door keeps the street reachable)', () => {
    const house = bps.house;
    const blocker = placed('kitchenTable', 14, 7.3, {
      roomId: 'hall',
      uid: 'door-blocker',
      rot: 90,
    });
    const r = checkStackReachability(house, [], layoutOf(house, [blocker]), lookup);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    // the back door still leads to the lawn, so the gate is reachable; the front door itself is cut
    // off
    const front = r.unreachable.find((u) => u.kind === 'door' && u.ref === 'front');
    expect(front?.blockers).toContain('door-blocker');
    expect(r.unreachable.some((u) => u.kind === 'gate')).toBe(false);
    expect(describeUnreachable({ kind: 'gate', ref: 'gate', level: 0, blockers: [] })).toMatch(
      /street/,
    );
  });
});

describe('connector graph and trips', () => {
  it('plans walk, stairs, walk from the entrance to an upstairs bedroom', () => {
    const house = bps.house;
    const graph = new ConnectorGraph(buildFloorStack(house));
    const trip = graph.plan(
      { level: 0, at: house.entrance.at },
      { level: 1, at: { x: 12, z: 16 } },
    )!;
    expect(trip).not.toBeNull();
    expect(trip.legs.map((l) => l.kind)).toEqual(['walk', 'stairs', 'walk']);
    const total = trip.legs.reduce((n, l) => n + (l.kind === 'walk' ? l.length : l.cost), 0);
    expect(trip.cost).toBeCloseTo(total, 6);
    const climb = trip.legs[1]!;
    expect(climb.kind === 'stairs' && climb.cost).toBeCloseTo(4.25 * 1.3, 6);
  });

  it('a trip on one floor is one walk', () => {
    const house = bps.house;
    const graph = new ConnectorGraph(buildFloorStack(house));
    const trip = graph.plan({ level: 0, at: { x: 12, z: 8 } }, { level: 0, at: { x: 13, z: 17 } })!;
    expect(trip.legs).toHaveLength(1);
    expect(trip.legs[0]!.kind).toBe('walk');
  });

  it('long trips in the Tower take the elevator, short ones may take the stairs', () => {
    const tower = bps.tower;
    const graph = new ConnectorGraph(buildFloorStack(tower));
    const far = graph.plan({ level: -1, at: { x: 16, z: 9 } }, { level: 5, at: { x: 16, z: 10 } })!;
    expect(far.legs.some((l) => l.kind === 'elevator')).toBe(true);
    // elevator cost: 3 s of doors + 1.5 s per level at walking speed
    const ride = far.legs.find((l) => l.kind === 'elevator')!;
    expect(ride.kind === 'elevator' && ride.cost).toBeCloseTo(3 * 1.4 + 6 * 1.5 * 1.4, 6);
  });

  it('from the street gate to a Skyscraper penthouse is possible and uses a connector', () => {
    const sky = bps.skyscraper;
    const graph = new ConnectorGraph(buildFloorStack(sky));
    const trip = graph.plan({ level: 0, at: sky.gate.at }, { level: 9, at: { x: 15, z: 12 } });
    expect(trip).not.toBeNull();
    expect(trip!.legs.some((l) => l.kind === 'elevator' || l.kind === 'stairs')).toBe(true);
  });

  it('returns null for an unknown level', () => {
    const graph = new ConnectorGraph(buildFloorStack(bps.house));
    expect(
      graph.plan({ level: 0, at: { x: 12, z: 8 } }, { level: 7, at: { x: 12, z: 8 } }),
    ).toBeNull();
  });
});
