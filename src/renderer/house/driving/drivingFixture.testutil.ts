// A whole street to drive in, for tests

import type { TierId } from '@shared/home/blueprint';
import type { PlacedItem } from '@shared/home/layout';
import { parkingSpotsOf, type ParkingSpot } from '@shared/home/parking';
import { generateCulDeSac } from '@shared/house/neighborhood';
import {
  blueprints,
  lookup,
  lot,
  moduleDefFromDisk,
  stairDef,
  starterLayout,
} from '../player/collisionFixture.testutil';
import {
  buildCollisionPlan,
  garageGate,
  stairPathOf,
  type CollisionPlan,
  type Vec3,
} from '../player/collisionPlan';
import { CollisionWorld } from '../player/CollisionWorld';
import { castleGateSolids, castleQuads, castleSolids } from '../world/castle/castleCollision';
import { castlePlan } from '../world/castle/castlePlan';
import { ownerGrounds } from '../world/ownerGrounds';
import { buildPlan } from '../world/plan';
import { buildStreetPlan } from '../world/streetPlan';
import { carSpecOf, type CarSpec } from './carSpecs';
import { CarWorld, closedRooms } from './CarWorld';

export interface DrivingFixture {
  tier: TierId;
  plan: CollisionPlan;
  collision: CollisionWorld;
  world: CarWorld;
  spots: ParkingSpot[];
  frame: { x: number; z: number; yaw: number };
  gateX: number;
}

export const spec = (id: string): CarSpec => carSpecOf(lookup(id)!)!;

export function drivingWorld(
  tier: TierId,
  opts: { gateOpen?: boolean; garagesOpen?: boolean } = {},
): DrivingFixture {
  const bp = blueprints[tier];
  const starter = starterLayout(bp);
  const layout = {
    ...starter,
    rooms: starter.rooms.map((r) => ({
      ...r,
      items: r.items.filter((i: PlacedItem) => lookup(i.itemId)?.category !== 'car'),
    })),
  };
  const housePlan = buildPlan({ blueprint: bp, layout, catalog: lookup });
  const hood = generateCulDeSac('crew-house-v1');
  const base = buildStreetPlan(hood, lookup, (l) =>
    l.occupant.kind === 'owner' ? bp.gate.at.x : 20,
  );
  const g = ownerGrounds({ blueprint: bp, plan: housePlan, lot, catalog: lookup, street: base });
  const street = {
    modules: [...base.modules, ...g.modules, ...g.solids],
    items: [...base.items, ...g.items],
  };
  const stairPaths = new Map<string, Vec3[]>();
  for (const c of bp.connectors)
    if (c.kind === 'stairs') stairPaths.set(c.id, stairPathOf(stairDef(c.module), c));
  const frame = { x: lot.origin.x, z: lot.origin.z, yaw: (lot.yaw * Math.PI) / 180 };
  const plan = buildCollisionPlan({
    blueprint: bp,
    expansions: [],
    plan: housePlan,
    frame,
    stairPaths,
    street,
    moduleDef: moduleDefFromDisk,
    movingCars: true,
    garageDoors: true,
  });
  const castle = bp.style === 'castle' ? castlePlan(bp) : null;
  if (castle) {
    plan.solids.push(...castleSolids(castle, frame));
    plan.quads.push(...castleQuads(castle, frame));
  }
  const collision = new CollisionWorld(plan);
  for (const d of plan.garages ?? []) collision.addGate(d.id, garageGate(d), !opts.garagesOpen);
  if (castle)
    for (const s of castleGateSolids(castle, frame))
      collision.addGate(s.id, s.solid, !opts.gateOpen);
  return {
    tier,
    plan,
    collision,
    world: new CarWorld(
      plan.solids,
      collision,
      closedRooms(bp, [], frame),
      // (the path lights, as HouseWorld.bollards gives them)
      g.kit.flatMap((p) => (p.kind === 'bollard' ? [{ x: p.x, z: p.z }] : [])),
    ),
    spots: parkingSpotsOf(bp),
    frame,
    gateX: bp.gate.at.x,
  };
}
