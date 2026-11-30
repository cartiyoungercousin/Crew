// nothing clips (Crew House, "I see items clipping each other")

import { describe, expect, it } from 'vitest';
import { overlapDepth, itemBox, type SolidBox } from '@shared/home/overlap';
import { placementContextFor } from '@shared/home/migrate';
import { clipProblems } from '../build/placer';
import { buildPlan } from '../world/plan';
import { buildCollisionPlan, dressingFixtures, stairPathOf, type Vec3 } from './collisionPlan';
import { CollisionWorld } from './CollisionWorld';
import {
  TIERS,
  blueprints,
  lookup,
  moduleDefFromDisk,
  stairDef,
  starterLayout,
} from './collisionFixture.testutil';

const WALL_TOLERANCE = 0.06;
const TOUCH = 0.05;
const FACADE =
  /\/(pilaster|podium|flowerBox|downspout|briseF|bay300|ledgePlanter|cafeTerrace400|porchPost)/;

interface Named extends SolidBox {
  name: string;
  level: number;
  y0: number;
  y1: number;
}

function audit(tier: (typeof TIERS)[number]): {
  things: Named[];
  walls: Named[];
  world: CollisionWorld;
} {
  const bp = blueprints[tier];
  const layout = starterLayout(bp);
  const housePlan = buildPlan({ blueprint: bp, layout, catalog: lookup });
  const stairPaths = new Map<string, Vec3[]>();
  for (const c of bp.connectors)
    if (c.kind === 'stairs') stairPaths.set(c.id, stairPathOf(stairDef(c.module), c));
  // the lot's own frame, so the boxes compare with the layout's coordinates
  const plan = buildCollisionPlan({
    blueprint: bp,
    expansions: layout.expansions,
    plan: housePlan,
    frame: { x: 0, z: 0, yaw: 0 },
    stairPaths,
    moduleDef: moduleDefFromDisk,
  });
  const things: Named[] = [];
  for (const p of housePlan.items) {
    const c = p.cat;
    if (c.placeOn !== 'floor' || c.walkable || c.height < 0.2) continue;
    const box = itemBox({ x: p.item.x, z: p.item.z, rot: p.item.rot }, c, p.y);
    if (!box) continue;
    things.push({
      ...box,
      y0: p.y,
      y1: p.y + c.height,
      name: `${p.item.uid} (${c.id})`,
      level: p.level,
    });
  }
  for (const f of dressingFixtures(housePlan, moduleDefFromDisk))
    things.push({ ...f, name: f.key, level: f.level });
  const walls: Named[] = plan.solids
    .filter((s) => s.tag === 'wall' || s.tag === 'guard' || s.tag === 'shaft' || s.tag === 'rail')
    .map((s) => ({ ...s, name: s.tag, level: Math.round(s.y0 / 3.2) }));
  return { things, walls, world: new CollisionWorld(plan) };
}

describe('the dressing that stands where people walk is solid', () => {
  it(
    "the Tower roof's water tower, hot tub, greenhouse and planters, the porch posts, the Villa's pergola posts are fixtures",
    { timeout: 30000 },
    () => {
      const keys = (tier: (typeof TIERS)[number]): Set<string> =>
        new Set(
          dressingFixtures(
            buildPlan({
              blueprint: blueprints[tier],
              layout: starterLayout(blueprints[tier]),
              catalog: lookup,
            }),
            moduleDefFromDisk,
          ).map((f) => f.key),
        );
      const tower = keys('tower');
      for (const k of ['tower/waterTower', 'tower/hotTub', 'tower/greenhouse', 'tower/planter200'])
        expect(tower.has(k), k).toBe(true);
      expect(keys('cottage').has('cottage/porchPost')).toBe(true);
      expect(keys('villa').has('villa/pergola')).toBe(true);
      // curtains, pendants and the roofs are not in the way
      expect([...tower].some((k) => /curtain|pendant|roof|cornice/.test(k))).toBe(false);
    },
  );
});

describe('placing an item into the dressing is refused (build mode, overlap.ts)', () => {
  it(
    'a sofa through the Tower roof water tower is an overlap; beside it, it is not',
    { timeout: 30000 },
    () => {
      const bp = blueprints.tower;
      const plan = buildPlan({ blueprint: bp, layout: starterLayout(bp), catalog: lookup });
      const fixtures = dressingFixtures(plan, moduleDefFromDisk);
      const tank = fixtures.find((f) => f.key === 'tower/waterTower')!;
      const roof = bp.floors.flatMap((f) => f.rooms).find((r) => r.kind === 'terrace')!;
      const ctx = { ...placementContextFor(bp, [], lookup), fixtures };
      const sofa = {
        uid: 'x',
        itemId: 'loungeSofa',
        roomId: roof.id,
        x: tank.x,
        z: tank.z,
        rot: 0,
        variant: null,
      };
      expect(clipProblems(sofa, [], ctx).map((p) => p.code)).toContain('overlap');
      const away = { ...sofa, x: roof.rect.minX + 4, z: roof.rect.minZ + 5 };
      expect(clipProblems(away, [], ctx)).toEqual([]);
      expect(clipProblems(sofa, [], placementContextFor(bp, [], lookup))).toEqual([]);
    },
  );
});

describe('the starting houses: nothing clips', () => {
  for (const tier of TIERS) {
    const { things, walls, world } = audit(tier);

    it(`${tier}: no two solid things overlap (furniture, dressing)`, () => {
      const hits: string[] = [];
      for (let i = 0; i < things.length; i++)
        for (let j = i + 1; j < things.length; j++) {
          const a = things[i]!;
          const b = things[j]!;
          // the parts of one kit module (the water tower's cage and its ladder) may touch each
          // other
          if (a.name === b.name && !a.name.includes('(')) continue;
          if (FACADE.test(a.name) && FACADE.test(b.name)) continue;
          const d = overlapDepth(a, b);
          if (d > TOUCH) hits.push(`${a.name} x ${b.name}: ${d.toFixed(2)} m`);
        }
      expect(hits).toEqual([]);
    });

    it(`${tier}: nothing stands in a wall, a rail, a stair guard or a lift shaft`, () => {
      const hits: string[] = [];
      for (const t of things) {
        // the facade's relief stands on the wall's face, and the porch rails join the porch posts
        if (FACADE.test(t.name)) continue;
        for (const w of walls) {
          const d = overlapDepth(t, w);
          if (d > WALL_TOLERANCE) hits.push(`${t.name} in ${w.name} by ${d.toFixed(2)} m`);
        }
      }
      expect(hits).toEqual([]);
    });

    it(`${tier}: everything stands on a floor (nothing floats, nothing is sunk)`, () => {
      const bad: string[] = [];
      for (const t of things) {
        if (!t.name.includes('(')) continue;
        const g = world.groundHeight(t.x, t.z, t.y0 + 0.05, 0.05);
        if (g === null || Math.abs(g - t.y0) > 0.03) bad.push(`${t.name}: at ${t.y0}, floor ${g}`);
      }
      expect(bad).toEqual([]);
    });
  }
});
