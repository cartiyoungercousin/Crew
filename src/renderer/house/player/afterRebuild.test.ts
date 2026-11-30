import { describe, expect, it, vi } from 'vitest';
import type { TierId } from '@shared/home/blueprint';
import type { Spot } from '@shared/house/spots';
import { sameSpot } from '@shared/house/spots';
import { ElevatorRig } from '../world/Connectors';
import { levelY } from '../world/plan';
import type { ModuleLibrary } from '../world/ModuleLibrary';
import { TIERS, blueprints, lot, worldFor, type TierWorld } from './collisionFixture.testutil';
import { HousePlayer } from './HousePlayer';
import { HudStore } from './hud';
import { LiftRide } from './liftRide';
import { LocalPlayer } from './LocalPlayer';

const NONE = { forward: false, back: false, left: false, right: false };
const noKit = { get: () => null } as unknown as ModuleLibrary;

function rigOf(tier: TierId): ElevatorRig {
  const c = blueprints[tier].connectors.find((q) => q.kind === 'elevator')!;
  const x = (c.rect.minX + c.rect.maxX) / 2;
  const z = (c.rect.minZ + c.rect.maxZ) / 2;
  return new ElevatorRig(c, { connector: c, key: null, x, z, y: 0 }, noKit, () => null);
}

function playerIn(w: TierWorld, held: { spot: Spot | null } = { spot: null }) {
  const local = new LocalPlayer(w.world);
  const world = {
    elevators: w.bp.connectors.some((c) => c.kind === 'elevator') ? [rigOf(w.bp.tier)] : [],
    toWorld: (x: number, z: number) => w.at(x, z),
  };
  const spawned = vi.fn();
  const p = Object.assign(Object.create(HousePlayer.prototype), {
    hud: new HudStore(),
    local,
    plan: w.plan,
    collision: w.world,
    ride: new LiftRide(),
    lift: null,
    carried: null,
    called: null,
    cabRig: null,
    pressed: new Set(),
    toolSfx: { play: () => undefined, liftHum: () => undefined },
    play: { end: () => undefined },
    swingRide: null,
    pendingPlay: null,
    seatSpot: null,
    seatAt: null,
    tier: w.bp.tier,
    spawn: spawned,
    host: {
      view: () => ({ tier: w.bp.tier }),
      world: () => world,
      director: () => ({
        get playerSpotNow() {
          return held.spot;
        },
        holdPlayerSpot: (i: number | null) => {
          if (i === null) held.spot = null;
        },
      }),
    },
  });
  const rebuilt = (next: TierWorld): void => {
    if (world.elevators.length > 0) world.elevators = [rigOf(next.bp.tier)];
    p.plan = next.plan;
    p.collision = next.world;
    p.cabRig = null;
    local.setWorld(next.world);
    const f = local.feet;
    const inTheWay = next.world.overlaps(f.x, f.y, f.z);
    for (const sh of next.plan.shafts)
      for (const level of sh.levels)
        next.world.addGate(
          `lift:${sh.connectorId}:${level}`,
          {
            x: sh.x + sh.door.x,
            z: sh.z + sh.door.z,
            hx: 0.5,
            hz: 0.06,
            yaw: sh.yaw,
            y0: levelY(level),
            y1: levelY(level) + 2.3,
            tag: 'wall',
          },
          true,
        );
    p.afterRebuild({ tier: next.bp.tier }, world, next.world, inTheWay);
  };
  const frames = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      for (const e of world.elevators) e.update(1 / 60);
      local.update(1 / 60);
      p.updateElevators(1 / 60);
    }
  };
  return { p, local, world, rebuilt, frames, spawned };
}

describe('the elevator', () => {
  const tier = TIERS.find((t) =>
    blueprints[t].connectors.some((c) => c.kind === 'elevator' && c.levels.length > 2),
  )!;
  const w = worldFor(tier);
  const sh = w.plan.shafts[0]!;
  const out = Math.atan2(sh.door.x, sh.door.z);
  const walksOut = (q: ReturnType<typeof playerIn>, level: number): void => {
    q.local.yaw = out;
    q.local.keys = { ...NONE, forward: true };
    q.frames(1.5);
    const f = q.local.feet;
    expect(Math.hypot(f.x - sh.x, f.z - sh.z), `out on ${level}`).toBeGreaterThan(1.3);
    expect(f.y).toBeCloseTo(levelY(level), 1);
  };

  it.each(sh.levels.map((l) => [l]))(
    'is there, doors open, for somebody in it on floor %i',
    (level) => {
      const q = playerIn(w);
      q.local.teleport(sh.x, levelY(level), sh.z, 0);
      q.rebuilt(worldFor(tier));
      q.frames(0.5);
      walksOut(q, level);
    },
  );

  it('lets a rider out on the floor they chose when the house changes on the way', () => {
    const q = playerIn(w);
    const [from, to] = [sh.levels[0]!, sh.levels[2]!];
    q.world.elevators[0]!.standOpenAt(from);
    q.local.teleport(sh.x, levelY(from), sh.z, 0);
    q.frames(0.2);
    q.p.rideTo(to);
    q.frames(1.2);
    expect(q.local.mode).toBe('cab');
    q.rebuilt(worldFor(tier));
    q.frames(0.5);
    walksOut(q, to);
  });
});

describe('a cupboard stands where the owner stood', () => {
  it('puts them beside it, free to walk', () => {
    const before = worldFor('house');
    const q = playerIn(before);
    const after = worldFor('house');
    // the middle of the tallest thing of the ground floor
    const tall = after.housePlan.items
      .filter((i) => i.level === 0 && i.cat.placeOn === 'floor' && !i.cat.walkable)
      .sort((a, b) => b.cat.height - a.cat.height)
      .find((i) => (i.cat.footprint?.w ?? 0) >= 0.9)!;
    const at = after.at(tall.x, tall.z);
    q.local.teleport(at.x, 0, at.z, 0);
    q.rebuilt(after);
    const f = q.local.feet;
    expect(after.world.overlaps(f.x, f.y, f.z)).toBe(false);
    expect(Math.hypot(f.x - at.x, f.z - at.z)).toBeLessThan(5);
    expect(q.spawned).not.toHaveBeenCalled();
  });
});

describe('the seat the owner sits on', () => {
  const w = worldFor('house');
  const sofa = w.housePlan.items.find((i) => i.cat.rest === 'sofa')!;
  const spot: Spot = {
    index: 7,
    kind: 'sofa',
    itemUid: sofa.item.uid,
    itemId: sofa.item.itemId,
    roomId: sofa.item.roomId,
    roomKind: 'living',
    level: 0,
    slot: 0,
    at: { x: sofa.x, z: sofa.z },
    yaw: sofa.yaw,
  };
  const seated = (held: { spot: Spot | null }) => {
    const q = playerIn(w, held);
    const s = w.at(sofa.x, sofa.z);
    q.local.teleport(lot.origin.x + 18, 0, lot.origin.z + 9, 0);
    q.local.settleAt(s.x, 0, s.z, 0, 'sit', 0.45);
    q.frames(1);
    q.p.seatSpot = 7;
    q.p.seatAt = s;
    expect(q.local.mode).toBe('sit');
    return q;
  };

  it('stays theirs under its new number', () => {
    const held: { spot: Spot | null } = { spot: { ...spot, index: 3 } };
    const q = seated(held);
    q.rebuilt(worldFor('house'));
    expect(q.local.mode).toBe('sit');
    expect(q.p.seatSpot).toBe(3);
  });

  it('gone (put away in build mode): they stand up and hold nobody’s seat', () => {
    const held: { spot: Spot | null } = { spot: null };
    const q = seated(held);
    q.rebuilt(worldFor('house'));
    q.frames(1);
    expect(q.local.mode).toBe('walk');
    expect(q.p.seatSpot).toBeNull();
  });

  it('is found by its piece and slot, not by its number', () => {
    const other = { ...spot, index: 7, itemUid: 'desk-1', kind: 'work' as const };
    expect(sameSpot([other, { ...spot, index: 8 }], spot)).toBe(8);
    expect(sameSpot([other], spot)).toBeNull();
  });
});

describe('an upgrade while the owner stands in the old house', () => {
  const before = worldFor('villa');
  const after = worldFor('tower');
  const basementHall = (): { x: number; y: number; z: number } => {
    const at = before.at(10.5, 8.5);
    return { x: at.x, y: levelY(-1), z: at.z };
  };

  it('starts afresh instead of falling for ever', () => {
    const q = playerIn(before);
    const at = basementHall();
    q.local.teleport(at.x, at.y, at.z, 0);
    expect(q.local.isGrounded).toBe(true);
    q.p.tier = 'villa';
    q.rebuilt(after);
    expect(q.spawned).toHaveBeenCalledTimes(1);
  });

  it('a rebuild of the same house keeps them where they are', () => {
    const q = playerIn(before);
    const at = basementHall();
    q.local.teleport(at.x, at.y, at.z, 0);
    q.rebuilt(worldFor('villa'));
    expect(q.spawned).not.toHaveBeenCalled();
  });

  it('feet far below every floor start afresh, whatever brought them there', () => {
    const q = playerIn(after);
    q.local.teleport(0, levelY(-1) - 20, 0, 0);
    q.p.plan = after.plan;
    q.p.rescueFromVoid({});
    expect(q.spawned).toHaveBeenCalledTimes(1);
  });

  it('feet in the basement are not lost', () => {
    const q = playerIn(after);
    q.local.teleport(0, levelY(-1), 0, 0);
    q.p.rescueFromVoid({});
    expect(q.spawned).not.toHaveBeenCalled();
  });
});
