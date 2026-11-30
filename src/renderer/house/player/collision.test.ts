// The first-person player's world (Crew House C6) on the five shipped blueprints

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { loadBlueprints } from '@shared/home/blueprints';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { generateCulDeSac } from '@shared/house/neighborhood';
import { TERRAIN_Y } from '../world/moduleIndex';
import { buildPlan, levelY } from '../world/plan';
import {
  buildCollisionPlan,
  doorGate,
  levelOfY,
  stairHeightAt,
  stairPathOf,
  subtractRect,
  type CollisionPlan,
  type Vec3,
} from './collisionPlan';
import { OPEN_ANGLE } from './doorMotion';
import { CollisionWorld, HEIGHT, RADIUS, STEP_HEIGHT } from './CollisionWorld';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const hood = generateCulDeSac('crew-house-v1');
const lot = hood.lots[0]!;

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

const root = resolve(import.meta.dirname, '../../../../assets/architecture/vertical');
function stairDef(module: string): Vec3[] {
  const def = JSON.parse(readFileSync(resolve(root, `${module}.def.json`), 'utf8')) as {
    lists: { path: Vec3[] };
  };
  return def.lists.path;
}

function worldFor(tier: TierId): {
  bp: Blueprint;
  plan: CollisionPlan;
  world: CollisionWorld;
  at: (x: number, z: number) => { x: number; z: number };
} {
  const bp = bps[tier];
  const layout = layoutOf(bp);
  const housePlan = buildPlan({ blueprint: bp, layout, catalog: lookup });
  const stairPaths = new Map<string, Vec3[]>();
  for (const c of bp.connectors) {
    if (c.kind === 'stairs') stairPaths.set(c.id, stairPathOf(stairDef(c.module), c));
  }
  const plan = buildCollisionPlan({
    blueprint: bp,
    expansions: layout.expansions,
    plan: housePlan,
    frame: { x: lot.origin.x, z: lot.origin.z, yaw: (lot.yaw * Math.PI) / 180 },
    stairPaths,
  });
  const world = new CollisionWorld(plan);
  for (const d of plan.doors) world.addGate(d.id, doorGate(d), false);
  return { bp, plan, world, at: (x, z) => ({ x: lot.origin.x + x, z: lot.origin.z + z }) };
}

/** Walk a capsule from where it is toward `to` (feet y follows the ground) at `speed` m/s */
function walk(
  world: CollisionWorld,
  feet: Vector3,
  to: { x: number; z: number },
  speed = 2.2,
  maxSeconds = 20,
  vy = { v: 0 },
): { feet: Vector3; minY: number; maxY: number } {
  const dt = 1 / 60;
  let minY = feet.y;
  let maxY = feet.y;
  for (let t = 0; t < maxSeconds; t += dt) {
    const dx = to.x - feet.x;
    const dz = to.z - feet.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) break;
    const step = Math.min(d, speed * dt);
    world.move(feet, (dx / d) * step, (dz / d) * step, dt, vy);
    minY = Math.min(minY, feet.y);
    maxY = Math.max(maxY, feet.y);
  }
  return { feet, minY, maxY };
}

describe('subtractRect', () => {
  it('leaves the rectangle minus the hole, with no overlap', () => {
    const rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
    const hole = { minX: 3, maxX: 5, minZ: 4, maxZ: 8 };
    const pieces = subtractRect(rect, hole);
    const area = (r: typeof rect): number => (r.maxX - r.minX) * (r.maxZ - r.minZ);
    expect(pieces.reduce((s, r) => s + area(r), 0)).toBeCloseTo(100 - 8, 9);
    expect(subtractRect(rect, { minX: 20, maxX: 30, minZ: 0, maxZ: 1 })).toEqual([rect]);
    expect(subtractRect(rect, rect)).toEqual([]);
  });
});

describe('levelOfY', () => {
  it('maps the lawn, the floors and the basement to their level', () => {
    expect(levelOfY(TERRAIN_Y)).toBe(0);
    expect(levelOfY(0)).toBe(0);
    expect(levelOfY(FLOOR_HEIGHT)).toBe(1);
    expect(levelOfY(FLOOR_HEIGHT * 1.4)).toBe(1);
    expect(levelOfY(-FLOOR_HEIGHT)).toBe(-1);
    expect(levelOfY(FLOOR_HEIGHT * 10)).toBe(10);
  });
});

describe('the collision plan of every tier', () => {
  for (const tier of ['cottage', 'house', 'villa', 'tower', 'skyscraper'] as const) {
    it(`${tier}: walls, floors, steps and gates exist and every step is within the capsule's step-up`, () => {
      const { plan, bp } = worldFor(tier);
      expect(plan.solids.filter((s) => s.tag === 'wall').length).toBeGreaterThan(10);
      expect(plan.quads.filter((q) => q.tag === 'floor').length).toBeGreaterThan(0);
      expect(plan.doors.length).toBeGreaterThan(0);
      // the front door has steps down to the lawn: each rise is small enough to walk up
      expect(plan.steps.length).toBeGreaterThan(0);
      const bands = new Map<number, number[]>();
      for (const st of plan.steps) {
        const band = levelOfY(st.y1);
        bands.set(band, [...(bands.get(band) ?? []), Math.round(st.y1 * 1000) / 1000]);
      }
      for (const list of bands.values()) {
        const tops = [...new Set(list)].sort((a, b) => a - b);
        for (let i = 1; i < tops.length; i++) {
          expect(tops[i]! - tops[i - 1]!).toBeLessThanOrEqual(STEP_HEIGHT + 1e-6);
        }
      }
      expect(plan.stairs.length).toBe(bp.connectors.filter((c) => c.kind === 'stairs').length);
      expect(plan.shafts.length).toBe(bp.connectors.filter((c) => c.kind === 'elevator').length);
    });
  }
});

describe('there is ground everywhere', () => {
  for (const tier of TIER_IDS)
    it(`${tier}: nobody on the ground floor or the lot falls through (only a stair well or a moat is open)`, () => {
      const { plan, bp } = worldFor(tier);
      const yaw = (lot.yaw * Math.PI) / 180;
      const holes: string[] = [];
      for (let x = 0.25; x < bp.lot.w; x += 0.5)
        for (let z = 0.25; z < bp.lot.d; z += 0.5) {
          const wells = bp.connectors.filter((c) => Math.min(...c.levels) < 0);
          if (wells.some(({ rect: r }) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ))
            continue;
          const wx = lot.origin.x + x * Math.cos(yaw) + z * Math.sin(yaw);
          const wz = lot.origin.z - x * Math.sin(yaw) + z * Math.cos(yaw);
          const ground = plan.quads.some(
            (q) =>
              q.y > -1.6 &&
              q.y < 0.3 &&
              wx >= q.minX &&
              wx <= q.maxX &&
              wz >= q.minZ &&
              wz <= q.maxZ,
          );
          if (!ground) holes.push(`${x}, ${z}`);
        }
      expect(holes).toEqual([]);
    });
});

describe('doors have room to swing', () => {
  for (const tier of TIER_IDS)
    it(`${tier}: no leaf swings into an elevator shaft or a stair's posts and flights, whichever way it opens`, () => {
      const { plan, bp } = worldFor(tier);
      const yaw = (lot.yaw * Math.PI) / 180;
      const hits: string[] = [];
      for (const d of plan.doors) {
        // every connector on this floor (its rails stand on the edge of its rectangle, the shaft's
        // trim just outside)
        const near = bp.connectors.filter((c) =>
          c.levels.some((l) => Math.abs(levelY(l) - d.y) < 0.5),
        );
        const leaves: [number, 1 | -1][] =
          d.module === 'd200'
            ? [
                [-1, 1],
                [1, -1],
              ]
            : d.module === 'd100'
              ? [[-1, 1]]
              : [];
        for (const [edge, swing] of leaves)
          for (const sign of [1, -1] as const)
            for (let a = 0; a <= OPEN_ANGLE + 1e-6; a += OPEN_ANGLE / 12)
              for (const reach of [0.3, 0.6, 0.88]) {
                const pin = (edge * d.width) / 2;
                const turn = d.yaw + sign * swing * a;
                const wx =
                  d.x + pin * Math.cos(d.yaw) - edge * reach * Math.cos(turn) - lot.origin.x;
                const wz =
                  d.z - pin * Math.sin(d.yaw) + edge * reach * Math.sin(turn) - lot.origin.z;
                const x = wx * Math.cos(yaw) - wz * Math.sin(yaw);
                const z = wx * Math.sin(yaw) + wz * Math.cos(yaw);
                for (const c of near) {
                  const pad = c.kind === 'elevator' ? 0.04 : 0.06;
                  const r = c.rect;
                  if (x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad)
                    hits.push(`${d.id} into ${c.id}`);
                }
              }
      }
      expect([...new Set(hits)]).toEqual([]);
    });
});

describe('walking the Cottage', () => {
  const { world, at, bp } = worldFor('cottage');

  it('goes from the sidewalk up the path, the three steps and through the front door, onto the floor', () => {
    const start = at(20, -1.5);
    const feet = new Vector3(start.x, TERRAIN_Y, start.z);
    const r = walk(world, feet, at(20, 10));
    expect(Math.abs(feet.x - at(20, 10).x)).toBeLessThan(0.1);
    expect(Math.abs(feet.z - at(20, 10).z)).toBeLessThan(0.1);
    expect(feet.y).toBeCloseTo(levelY(0), 2);
    expect(r.minY).toBeGreaterThanOrEqual(TERRAIN_Y - 1e-6);
    expect(r.maxY).toBeLessThanOrEqual(0.001);
  });

  it('is stopped by the house wall beside the door and by a wall inside', () => {
    const feet = new Vector3(at(18, 4).x, TERRAIN_Y, at(18, 4).z);
    walk(world, feet, at(18, 9)); // straight at the wall left of the door (z = 6)
    expect(feet.z).toBeLessThan(at(0, 6).z - 0.1);
    const inside = new Vector3(at(17, 8).x, 0, at(17, 8).z);
    walk(world, inside, at(10, 8));
    expect(inside.x).toBeGreaterThan(at(15, 0).x + RADIUS - 0.05);
  });

  it('is stopped by furniture taller than the step height and never ends inside it', () => {
    const housePlan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
    const tall = housePlan.items.find(
      (p) =>
        p.cat.placeOn === 'floor' &&
        !p.cat.walkable &&
        p.cat.height > 0.5 &&
        p.level === 0 &&
        p.cat.footprint,
    );
    expect(tall).toBeTruthy();
    const here = at(tall!.x, tall!.z);
    // the middle of the box is not a place to stand (its faces are too far for the capsule to
    // touch)
    expect(world.overlaps(here.x, 0, here.z)).toBe(true);
    const out = world.nearestFree(here.x, here.z, 0, 4)!;
    const feet = new Vector3(out.x, 0, out.z);
    // walk back at it: it never rests inside the box
    walk(world, feet, { x: here.x, z: here.z }, 1.5, 6);
    expect(world.overlaps(feet.x, feet.y, feet.z)).toBe(false);
  });
});

describe('closed doors are walls and open doors are gaps', () => {
  const { world, plan, at } = worldFor('villa');
  it('a closed leaf blocks the opening; open, the player walks through', () => {
    const front = plan.doors.find(
      (d) => Math.abs(d.x - at(12, 6).x) < 0.6 && Math.abs(d.z - at(12, 6).z) < 0.3,
    )!;
    expect(front).toBeTruthy();
    expect(front.exterior).toBe(true);
    world.setGate(front.id, true);
    const a = new Vector3(front.x, 0, front.z - 0.8);
    walk(world, a, { x: front.x, z: front.z + 2 }, 2, 4);
    expect(a.z).toBeLessThan(front.z);
    world.setGate(front.id, false);
    const b = new Vector3(front.x, 0, front.z - 0.8);
    walk(world, b, { x: front.x, z: front.z + 2 }, 2, 6);
    expect(b.z).toBeGreaterThan(front.z + 1.8);
  });
});

describe('stairs', () => {
  it('Villa: the stair from the hall to the first floor climbs to y = 3.2 and back down, with no falling', () => {
    const { world, plan, at, bp } = worldFor('villa');
    const c = bp.connectors.find((x) => x.levels.join() === '0,1')!;
    const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
    const entry = c.entries.find((e) => e.level === 0)!;
    const start = at(entry.at.x, entry.at.z);
    const feet = new Vector3(start.x, 0, start.z);
    const route = [...sg.path.map((p) => ({ x: p.x, z: p.z })), at(entry.at.x, 7.0)];
    const vy = { v: 0 };
    let minY = 0;
    for (const p of route) minY = Math.min(minY, walk(world, feet, p, 1.6, 8, vy).minY);
    expect(feet.y).toBeCloseTo(levelY(1), 1);
    expect(minY).toBeGreaterThanOrEqual(-0.01);
    // back down along the path in reverse
    const down = [...sg.path].reverse().map((p) => ({ x: p.x, z: p.z }));
    let maxY = feet.y;
    for (const p of down) maxY = Math.max(maxY, walk(world, feet, p, 1.6, 8, vy).maxY);
    expect(feet.y).toBeCloseTo(0, 1);
    expect(maxY).toBeLessThanOrEqual(levelY(1) + 0.01);
  });

  it('Villa: the basement stair goes down to B1', () => {
    const { world, plan, at, bp } = worldFor('villa');
    const c = bp.connectors.find((x) => x.levels.join() === '-1,0')!;
    const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
    const top = c.entries.find((e) => e.level === 0)!;
    const start = at(top.at.x, top.at.z);
    const feet = new Vector3(start.x, 0, start.z);
    const vy = { v: 0 };
    for (const p of [...sg.path].reverse()) walk(world, feet, { x: p.x, z: p.z }, 1.6, 8, vy);
    expect(feet.y).toBeCloseTo(-FLOOR_HEIGHT, 1);
  });

  it('Skyscraper: a U stair joins every pair of levels, including the landing, without falling', () => {
    const { world, plan, bp } = worldFor('skyscraper');
    const stairs = bp.connectors.filter((c) => c.kind === 'stairs');
    expect(stairs.length).toBe(11);
    for (const c of [stairs[0]!, stairs[5]!, stairs[10]!]) {
      const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
      const first = sg.path[0]!;
      const feet = new Vector3(first.x, sg.lowY, first.z);
      const vy = { v: 0 };
      let min = sg.lowY;
      for (const p of sg.path)
        min = Math.min(min, walk(world, feet, { x: p.x, z: p.z }, 1.4, 8, vy).minY);
      expect(feet.y, c.id).toBeCloseTo(sg.highY, 1);
      expect(min, c.id).toBeGreaterThanOrEqual(sg.lowY - 0.02);
    }
  });

  it('the ramp height under any point of a stair footprint is defined (no gaps at the landing)', () => {
    const { plan } = worldFor('skyscraper');
    for (const s of plan.stairs) {
      const r = {
        minX: Math.max(s.rect.minX, Math.min(...s.path.map((p) => p.x)) - 0.5),
        maxX: Math.min(s.rect.maxX, Math.max(...s.path.map((p) => p.x)) + 0.5),
        minZ: Math.max(s.rect.minZ, Math.min(...s.path.map((p) => p.z)) - 0.5),
        maxZ: Math.min(s.rect.maxZ, Math.max(...s.path.map((p) => p.z)) + 0.5),
      };
      for (let x = r.minX + 0.1; x < r.maxX; x += 0.2) {
        for (let z = r.minZ + 0.1; z < r.maxZ; z += 0.2) {
          const h = stairHeightAt(s, x, z);
          expect(h, `${s.connectorId} ${x},${z}`).not.toBeNull();
          expect(h!).toBeGreaterThanOrEqual(s.lowY - 1e-6);
          expect(h!).toBeLessThanOrEqual(s.highY + 1e-6);
        }
      }
    }
  });

  it('Tower: every stair climbs to the next floor and back, and the hall still passes the stair core (its balustrades stand off the well)', () => {
    const { world, plan, bp, at } = worldFor('tower');
    for (const c of bp.connectors.filter((x) => x.kind === 'stairs')) {
      const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
      const first = sg.path[0]!;
      const feet = new Vector3(first.x, sg.lowY, first.z);
      const vy = { v: 0 };
      for (const p of sg.path) walk(world, feet, { x: p.x, z: p.z }, 1.4, 8, vy);
      expect(feet.y, `${c.id} up`).toBeCloseTo(sg.highY, 1);
      for (const p of [...sg.path].reverse()) walk(world, feet, { x: p.x, z: p.z }, 1.4, 8, vy);
      expect(feet.y, `${c.id} down`).toBeCloseTo(sg.lowY, 1);
    }
    const feet = new Vector3(at(19.5, 7.6).x, 0, at(19.5, 7.6).z);
    for (const p of [at(19.45, 12.4), at(19.45, 17.4), at(21, 18.8)]) walk(world, feet, p, 1.4, 10);
    expect(Math.hypot(feet.x - at(21, 18.8).x, feet.z - at(21, 18.8).z)).toBeLessThan(0.1);
    expect(feet.y).toBeCloseTo(0, 2);
  });

  for (const tier of TIER_IDS.filter((t) => bps[t].connectors.some((c) => c.kind === 'stairs')))
    it(`${tier}: every stair is climbed and descended, and pushing about on it never ends inside or under it`, () => {
      const { world, plan, bp } = worldFor(tier);
      let seed = 7;
      const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (const c of bp.connectors.filter((x) => x.kind === 'stairs')) {
        const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
        const feet = new Vector3(sg.path[0]!.x, sg.lowY, sg.path[0]!.z);
        const vy = { v: 0 };
        for (const p of sg.path) walk(world, feet, { x: p.x, z: p.z }, 1.4, 8, vy);
        expect(feet.y, `${c.id} up`).toBeCloseTo(sg.highY, 1);
        for (const p of [...sg.path].reverse()) walk(world, feet, { x: p.x, z: p.z }, 1.4, 8, vy);
        expect(feet.y, `${c.id} down`).toBeCloseTo(sg.lowY, 1);
        for (const at of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          const p = sg.path[Math.floor(at * (sg.path.length - 1))]!;
          for (let k = 0; k < 4; k++) {
            const f = new Vector3(p.x, p.y, p.z);
            const v = { v: 0 };
            for (let leg = 0; leg < 3; leg++) {
              const a = random() * Math.PI * 2;
              walk(world, f, { x: f.x + Math.cos(a) * 3, z: f.z + Math.sin(a) * 3 }, 2.4, 0.8, v);
            }
            for (let i = 0; i < 90; i++) world.settle(f, 1 / 60, v);
            const where = `${c.id} from ${at}, ${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${f.z.toFixed(2)}`;
            // on this flight, on one of its two floors, or down a flight of the same core
            expect(world.groundHeight(f.x, f.z, f.y), where).not.toBeNull();
            expect(f.y, where).toBeGreaterThan(Math.min(...plan.stairs.map((s) => s.lowY)) - 0.35);
            expect(world.nearestFree(f.x, f.z, f.y, 0.25), where).not.toBeNull();
          }
        }
      }
    });

  it('the guard walls keep the player out of the stair from its sides', () => {
    const { world, plan, bp } = worldFor('villa');
    const c = bp.connectors.find((x) => x.levels.join() === '0,1')!;
    const sg = plan.stairs.find((s) => s.connectorId === c.id)!;
    const cx = (sg.rect.minX + sg.rect.maxX) / 2;
    const cz = (sg.rect.minZ + sg.rect.maxZ) / 2;
    const feet = new Vector3(sg.rect.maxX + 1.2, 0, cz);
    walk(world, feet, { x: cx, z: cz }, 1.5, 4);
    expect(feet.x).toBeGreaterThan(sg.rect.maxX);
  });
});

describe('the pool', () => {
  it('the basin is not for wading: the player stops at the coping and stays on the deck', () => {
    const { world, plan, at } = worldFor('villa');
    expect(plan.solids.filter((s) => s.tag === 'pool').length).toBe(4);
    const feet = new Vector3(at(20, 21).x, 0, at(20, 21).z);
    walk(world, feet, at(20, 25), 1.8, 6); // the pool room is x 10-30, z 20-30; the basin is inset by 2 m
    expect(feet.y).toBeCloseTo(0, 2);
    expect(feet.z).toBeLessThan(at(0, 22).z + 0.01);
  });
});

describe('the elevator', () => {
  it('a Tower shaft has walls on three sides and a door side whose gate blocks the way in', () => {
    const { world, plan } = worldFor('tower');
    const shaft = plan.shafts[0]!;
    expect(shaft.levels.length).toBe(7);
    const front = { x: shaft.x + shaft.door.x * 1.8, z: shaft.z + shaft.door.z * 1.8 };
    world.addGate('shaft:test', {
      x: shaft.x + shaft.door.x * 1.0,
      z: shaft.z + shaft.door.z * 1.0,
      hx: 0.5,
      hz: 0.05,
      yaw: shaft.yaw,
      y0: 0,
      y1: 2.2,
      tag: 'wall',
    });
    const feet = new Vector3(front.x, 0, front.z);
    walk(world, feet, { x: shaft.x, z: shaft.z }, 1.5, 4);
    expect(Math.hypot(feet.x - shaft.x, feet.z - shaft.z)).toBeGreaterThan(1.1);
    // open: it walks in, and the shaft walls hold it inside
    world.setGate('shaft:test', false);
    const inside = new Vector3(front.x, 0, front.z);
    walk(world, inside, { x: shaft.x - shaft.door.x * 3, z: shaft.z - shaft.door.z * 3 }, 1.5, 6);
    expect(Math.hypot(inside.x - shaft.x, inside.z - shaft.z)).toBeLessThan(1.1);
  });
});

describe('capsule facts', () => {
  it('the eye is never closer than the capsule radius to a wall, so the near plane cannot cut into one', () => {
    const { world, at } = worldFor('villa');
    const feet = new Vector3(at(16, 9).x, 0, at(16, 9).z);
    walk(world, feet, at(13, 9), 2, 5);
    expect(feet.x - at(13, 0).x).toBeGreaterThanOrEqual(RADIUS - 0.02);
    expect(HEIGHT).toBe(1.6);
  });
});
