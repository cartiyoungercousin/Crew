// The collision world of a shipped tier as the app builds it, for tests

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import shipped from '../../../../assets/catalog/catalog.json';
import { roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { loadBlueprints } from '@shared/home/blueprints';
import { generateCulDeSac } from '@shared/house/neighborhood';
import { buildPlan, type HousePlan } from '../world/plan';
import {
  buildCollisionPlan,
  doorGate,
  stairPathOf,
  type CollisionPlan,
  type ModuleShape,
  type Vec3,
} from './collisionPlan';
import { CollisionWorld } from './CollisionWorld';

export const catalogItems = shipped.items as unknown as CatalogItem[];
const byId = new Map(catalogItems.map((i) => [i.id, i]));
export const lookup = (id: string): CatalogItem | undefined => byId.get(id);
export const blueprints = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const hood = generateCulDeSac('crew-house-v1');
export const lot = hood.lots[0]!;

export function starterLayout(bp: Blueprint): HomeLayout {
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

const archRoot = resolve(import.meta.dirname, '../../../../assets/architecture');

type ModuleDef = ModuleShape & { lists?: { path?: Vec3[] } };
// Each def file is read once: a castle asks for the same few hundred thousands of times.
const defs = new Map<string, ModuleDef | null>();

function readDef(key: string): ModuleDef | null {
  let def = defs.get(key);
  if (def === undefined) {
    const file = resolve(archRoot, `${key}.def.json`);
    def = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as ModuleDef) : null;
    defs.set(key, def);
  }
  return def;
}

export function moduleDefFromDisk(key: string): ModuleShape | null {
  return readDef(key);
}

export function stairDef(module: string): Vec3[] {
  return readDef(`vertical/${module}`)?.lists?.path ?? [];
}

export interface TierWorld {
  bp: Blueprint;
  housePlan: HousePlan;
  plan: CollisionPlan;
  world: CollisionWorld;
  at: (x: number, z: number) => { x: number; z: number };
}

export function worldFor(
  tier: TierId,
  layout?: HomeLayout,
  moduleDef: (key: string) => ModuleShape | null = moduleDefFromDisk,
): TierWorld {
  const bp = blueprints[tier];
  const lay = layout ?? starterLayout(bp);
  const housePlan = buildPlan({ blueprint: bp, layout: lay, catalog: lookup });
  const stairPaths = new Map<string, Vec3[]>();
  for (const c of bp.connectors) {
    if (c.kind === 'stairs') stairPaths.set(c.id, stairPathOf(stairDef(c.module), c));
  }
  const plan = buildCollisionPlan({
    blueprint: bp,
    expansions: lay.expansions,
    plan: housePlan,
    frame: { x: lot.origin.x, z: lot.origin.z, yaw: (lot.yaw * Math.PI) / 180 },
    stairPaths,
    moduleDef,
  });
  const world = new CollisionWorld(plan);
  for (const d of plan.doors) world.addGate(d.id, doorGate(d), false);
  return {
    bp,
    housePlan,
    plan,
    world,
    at: (x, z) => ({ x: lot.origin.x + x, z: lot.origin.z + z }),
  };
}

export const TIERS = Object.keys(blueprints) as TierId[];
