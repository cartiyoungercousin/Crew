import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import type { ActivityAnchors } from '@shared/home/activities';
import { roomsOf, type Blueprint, type Connector } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { loadBlueprints } from '@shared/home/blueprints';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import type { Spot } from '@shared/house/spots';
import { ConnectorGraph, buildFloorStack, furnitureByLevel } from '@shared/nav/multiFloor';
import { PresenceHold, HOLD_IDLE_MS } from './presenceHold';
import { BALL_RADIUS, DEFAULT_TABLE, PoolSim } from './poolSim';
import { itemToLot, playerAnchors, sleepBlocked, worldStation } from './stations';
import { Walker, WALK_SPEED, type LiftPort, type TripEnv, type Vec3 } from './trip';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

function layoutOf(bp: Blueprint): HomeLayout {
  const placed: PlacedItem[] = bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));
  return {
    schema: 2,
    tier: bp.tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

describe('PresenceHold (debouncing where agents are)', () => {
  it('sends an agent to work at once, and only lets it leave after the idle has held', () => {
    const hold = new PresenceHold();
    expect(hold.step('idle', 0)).toBe('idle');
    expect(hold.step('working', 1000)).toBe('working');
    // a blip of idle between two tool calls does not move it
    expect(hold.step('idle', 2000)).toBe('working');
    expect(hold.step('working', 3000)).toBe('working');
    expect(hold.step('idle', 4000)).toBe('working');
    expect(hold.step('idle', 4000 + HOLD_IDLE_MS - 1)).toBe('working');
    expect(hold.step('idle', 4000 + HOLD_IDLE_MS)).toBe('idle');
  });

  it('goes to the approval spot at once and leaves it at once when the owner answers', () => {
    const hold = new PresenceHold();
    hold.step('idle', 0);
    expect(hold.step('waiting', 10)).toBe('waiting');
    expect(hold.step('working', 20)).toBe('working');
  });

  it('applies sleeping the moment the rule says it and drops it when work starts', () => {
    const hold = new PresenceHold();
    hold.step('idle', 0);
    expect(hold.step('sleeping', 5)).toBe('sleeping');
    expect(hold.step('working', 6)).toBe('working');
  });
});

describe('station slots', () => {
  const pool: ActivityAnchors = {
    kind: 'pool',
    slots: [
      { x: 1, z: 0, yaw: 0, role: 'watcher', pose: 'watch' },
      { x: 0, z: 1, yaw: Math.PI, role: 'player', pose: 'lean', prop: 'cue' },
      { x: 2, z: 0, yaw: 0, role: 'player', pose: 'lean', prop: 'cue' },
    ],
    points: { rack: { x: 1, y: 0.9, z: 0.5, yaw: 0 } },
  };

  it('lists players first and turns the item frame into lot coordinates', () => {
    const item = { uid: 'u', itemId: 'poolTable', x: 10, z: 20, rot: 90 } as PlacedItem;
    const st = worldStation(item, pool);
    expect(st.slots.map((s) => s.role)).toEqual(['player', 'player', 'watcher']);
    // (0, 1) turned a quarter about the item: x' = z, z' = -x => (10 + 1, 20 + 0)
    expect(st.slots[0]?.x).toBeCloseTo(11, 9);
    expect(st.slots[0]?.z).toBeCloseTo(20, 9);
    expect(st.slots[0]?.yaw).toBeCloseTo(Math.PI + Math.PI / 2, 9);
    expect(st.points.rack?.x).toBeCloseTo(10.5, 9);
    expect(playerAnchors(pool).map((a) => a.x)).toEqual([0, 2, 1]);
    expect(itemToLot({ x: 1, z: 2, rot: 0 }, 3, 4)).toEqual({ x: 4, z: 6 });
  });
});

describe('PoolSim (billiards by simple physics)', () => {
  it('racks 15 balls in a triangle that does not overlap', () => {
    const rack = PoolSim.rack({ x: 0.5, z: 0 });
    expect(rack).toHaveLength(15);
    for (let i = 0; i < rack.length; i++)
      for (let j = i + 1; j < rack.length; j++) {
        const a = rack[i]!;
        const b = rack[j]!;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(BALL_RADIUS * 2 - 1e-9);
      }
  });

  it('breaks the rack: balls scatter, stay on the table or drop in a pocket, and come to rest', () => {
    const positions = [{ x: -0.6, z: 0 }, ...PoolSim.rack({ x: 0.5, z: 0 })];
    const sim = new PoolSim(positions);
    sim.strike(0, 0.5, 0, 4.2);
    let steps = 0;
    while (sim.moving && steps++ < 2000) sim.step(1 / 60);
    expect(sim.moving).toBe(false);
    expect(steps).toBeLessThan(2000);
    const moved = sim.balls.filter(
      (b, i) =>
        i > 0 && (!b.alive || Math.hypot(b.x - positions[i]!.x, b.z - positions[i]!.z) > 0.05),
    );
    expect(moved.length).toBeGreaterThan(3);
    for (const b of sim.balls.filter((x) => x.alive)) {
      expect(Math.abs(b.x)).toBeLessThanOrEqual(DEFAULT_TABLE.hx);
      expect(Math.abs(b.z)).toBeLessThanOrEqual(DEFAULT_TABLE.hz);
    }
  });

  it('is deterministic and a ball in a pocket stays out of play', () => {
    const run = (): string => {
      const sim = new PoolSim([
        { x: -0.3, z: 0.2 },
        { x: 0.8, z: 0.2 },
      ]);
      sim.strike(0, 1.5, 0.2, 2.5);
      for (let i = 0; i < 600; i++) sim.step(1 / 60);
      return JSON.stringify(
        sim.balls.map((b) => [b.alive, Math.round(b.x * 1e4), Math.round(b.z * 1e4)]),
      );
    };
    expect(run()).toBe(run());
    const sim = new PoolSim([{ x: DEFAULT_TABLE.hx - 0.05, z: DEFAULT_TABLE.hz - 0.04 }]);
    sim.step(1 / 60);
    expect(sim.balls[0]?.alive).toBe(false);
  });
});

function envFor(
  bp: Blueprint,
  lift?: (id: string) => LiftPort | null,
): { env: TripEnv; graph: ConnectorGraph } {
  const layout = layoutOf(bp);
  const furniture = new Map(
    [...furnitureByLevel(layout, bp, lookup)].map(([l, list]) => [l, list.map((i) => i.rect)]),
  );
  const stack = buildFloorStack(bp, [], furniture);
  const graph = new ConnectorGraph(stack);
  const path = (c: Connector): Vec3[] => {
    // a straight 17-point run from the lower entry to the upper entry (the stair module's walker
    // path)
    const lo = c.entries.find((e) => e.level === Math.min(...c.levels))!.at;
    const hi = c.entries.find((e) => e.level === Math.max(...c.levels))!.at;
    const y0 = Math.min(...c.levels) * FLOOR_HEIGHT;
    return Array.from({ length: 17 }, (_, i) => ({
      x: lo.x + ((hi.x - lo.x) * i) / 16,
      y: y0 + (FLOOR_HEIGHT * i) / 16,
      z: lo.z + ((hi.z - lo.z) * i) / 16,
    }));
  };
  const env: TripEnv = {
    levelY: (l) => l * FLOOR_HEIGHT,
    stairPath: (id) => {
      const c = bp.connectors.find((x) => x.id === id);
      return c ? path(c) : null;
    },
    lift: lift ?? (() => null),
  };
  return { env, graph };
}

describe('Walker (stairs and elevator)', () => {
  it('walks the Villa from the basement to the upper floor: the level changes mid-flight, y rises with the treads', () => {
    const bp = bps.villa;
    const { env, graph } = envFor(bp);
    const trip = graph.plan({ level: -1, at: { x: 15, z: 8 } }, { level: 1, at: { x: 15, z: 9 } });
    expect(trip).not.toBeNull();
    expect(trip!.legs.filter((l) => l.kind === 'stairs')).toHaveLength(2);
    const walker = new Walker(
      trip!,
      env,
      { x: 15, y: -FLOOR_HEIGHT, z: 8, level: -1, yaw: 0 },
      false,
    );
    const seen = new Set<number>();
    let guard = 0;
    let lastY = -Infinity;
    let moved = 0;
    while (!walker.done && guard++ < 6000) {
      const p = walker.update(1 / 30);
      seen.add(p.level);
      moved += p.moved;
      if (p.kind === 'stairs') {
        expect(p.y).toBeGreaterThanOrEqual(lastY - 1e-6);
        lastY = p.y;
      }
    }
    expect(walker.done).toBe(true);
    expect([...seen].sort()).toEqual([-1, 0, 1]);
    expect(walker.position.y).toBeCloseTo(FLOOR_HEIGHT, 6);
    // about the trip's length at about walking speed (stairs a little slower)
    expect(guard / 30).toBeGreaterThan(moved / (WALK_SPEED * 2));
    expect(guard / 30).toBeLessThan(120);
  });

  it('runs when urgent, so the same trip takes less time', () => {
    const bp = bps.villa;
    const { env, graph } = envFor(bp);
    const trip = graph.plan({ level: 0, at: { x: 15, z: 8 } }, { level: 0, at: { x: 27, z: 17 } })!;
    const time = (urgent: boolean): number => {
      const w = new Walker(trip, env, { x: 15, y: 0, z: 8, level: 0, yaw: 0 }, urgent);
      let n = 0;
      while (!w.done && n++ < 6000) w.update(1 / 30);
      return n / 30;
    };
    expect(time(true)).toBeLessThan(time(false) * 0.7);
  });

  it('waits for the cab, boards, rides and steps out at the other level (the Tower elevator)', () => {
    const bp = bps.tower;
    const elevator = bp.connectors.find((c) => c.kind === 'elevator')!;
    const entry = elevator.entries.find((e) => e.level === 2)!.at;
    const cx = (elevator.rect.minX + elevator.rect.maxX) / 2;
    const cz = (elevator.rect.minZ + elevator.rect.maxZ) / 2;
    // a fake cab: arrives after 2 s, opens, waits for the walker to board, rides 3 s, opens at the
    // destination
    let t = 0;
    let boarded = false;
    const trip = { boarded: false, exited: false, phase: 'calling' };
    const port: LiftPort = {
      request: () => trip,
      cancel: () => undefined,
      doorAt: { x: cx, z: cz + 1.5 },
      standAt: { x: cx, z: cz + 0.15 },
      cabY: () => (t < 5 ? 2 * FLOOR_HEIGHT : 0),
      cabReady: (level) => (level === 2 ? t >= 2 && !boarded : t >= 6),
    };
    const { env, graph } = envFor(bp, () => port);
    const plan = graph.plan({ level: 2, at: entry }, { level: 0, at: entry });
    expect(plan?.legs.some((l) => l.kind === 'elevator')).toBe(true);
    const walker = new Walker(
      plan!,
      env,
      { x: entry.x, y: 2 * FLOOR_HEIGHT, z: entry.z, level: 2, yaw: 0 },
      false,
    );
    let guard = 0;
    const levels = new Set<number>();
    while (!walker.done && guard++ < 3000) {
      t += 1 / 30;
      const p = walker.update(1 / 30);
      levels.add(p.level);
      if (trip.boarded) boarded = true;
      if (t > 5) trip.phase = 'exiting';
    }
    expect(walker.done).toBe(true);
    expect(trip.boarded).toBe(true);
    expect(trip.exited).toBe(true);
    expect([...levels].sort()).toEqual([0, 2]);
    expect(walker.position.y).toBe(0);
  });
});

describe('sleeping places', () => {
  const spot = (index: number, kind: 'bed' | 'sofa', itemUid: string): Spot => ({
    index,
    kind,
    itemUid,
    itemId: kind,
    roomId: 'r',
    roomKind: 'living',
    level: 0,
    slot: index % 2,
    at: { x: 0, z: 0 },
    yaw: 0,
  });
  const spots = [
    spot(0, 'sofa', 's1'),
    spot(1, 'sofa', 's1'),
    spot(2, 'bed', 'b1'),
    spot(3, 'bed', 'b1'),
  ];

  it('closes both seats of a sofa once one is taken, but leaves the other lying place of a bed', () => {
    expect([...sleepBlocked(spots, new Set([0]))].sort()).toEqual([0, 1]);
    expect([...sleepBlocked(spots, new Set([2]))].sort()).toEqual([2]);
    expect(sleepBlocked(spots, new Set()).size).toBe(0);
  });
});
