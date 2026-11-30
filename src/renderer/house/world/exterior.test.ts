// The outside of every tier (Crew House exterior pass), on the shipped blueprints

import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { LOT, TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import type { Rect } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { generateCulDeSac, lotToWorld, type Lot } from '@shared/house/neighborhood';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { PIECE_RADIUS } from './garden';
import { HOLE_INSET, groundHoleRects, inGroundHole, mergeRects } from './groundHoles';
import { FRONT_Z, GROUNDS_LEVEL, fenceRun, groundsPlan, type GroundsPlan } from './grounds';
import { castlePlan } from './castle/castlePlan';
import { TERRAIN_Y, hasModule, moduleInfo, moduleWidth } from './moduleIndex';
import { buildPlan, isOutdoor, type HousePlan, type PlacedModule } from './plan';
import { OWNER_FRONTAGE, buildStreetPlan, onOwnerKerb } from './streetPlan';
import { KERB_Z, MAX_DRIVE_OPENING, driveCorridors } from './driveways';
import { letterFor } from '../neighborhood/ownerMail';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const n = generateCulDeSac('crew-house-v1');
const lot = n.lots.find((l) => l.occupant.kind === 'owner') as Lot;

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

const tiers = TIER_IDS.filter((t) => bps[t]) as TierId[];
const plans = new Map<TierId, HousePlan>();
const grounds = new Map<TierId, GroundsPlan>();
const streetTrees = buildStreetPlan(n, lookup).ownerTrees ?? [];
for (const tier of tiers) {
  const bp = bps[tier] as Blueprint;
  const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
  plans.set(tier, plan);
  const avoid = plan.items
    .filter((i) => i.level === 0 && ['yard', 'pool', 'garden'].includes(i.roomKind))
    .map((i) => {
      const w = lotToWorld(lot, { x: i.x, z: i.z });
      const fp = i.cat.footprint ?? { w: 1, d: 1 };
      return { x: w.x, z: w.z, r: Math.max(fp.w, fp.d) / 2 + 0.4 };
    });
  grounds.set(
    tier,
    groundsPlan({
      blueprint: bp,
      lot,
      catalog: lookup,
      footprint: plan.indoor.get(0) ?? [],
      porch: plan.porch,
      pool: plan.pool?.room ?? null,
      trees: streetTrees,
      avoid,
    }),
  );
}
const toLotRect = (r: Rect): Rect => {
  const a = lotToWorld(lot, { x: r.minX, z: r.minZ });
  const b = lotToWorld(lot, { x: r.maxX, z: r.maxZ });
  return {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z),
  };
};
const inRects = (x: number, z: number, rects: readonly Rect[], pad = 0): boolean =>
  rects.some((r) => x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad);

describe('the ground stays outside the walls', () => {
  it('merges rooms that share a whole edge and pulls the outline in under the walls, never between two rooms', () => {
    const rooms: Rect[] = [
      { minX: 0, maxX: 4, minZ: 0, maxZ: 4 },
      { minX: 4, maxX: 8, minZ: 0, maxZ: 4 },
      { minX: 0, maxX: 8, minZ: 4, maxZ: 6 },
    ];
    expect(mergeRects(rooms)).toEqual([{ minX: 0, maxX: 8, minZ: 0, maxZ: 6 }]);
    const holes = groundHoleRects(rooms);
    expect(holes).toEqual([
      { minX: HOLE_INSET, maxX: 8 - HOLE_INSET, minZ: HOLE_INSET, maxZ: 6 - HOLE_INSET },
    ]);
    // an L of two rooms: the shared stretch has no lawn strip
    const l = groundHoleRects([
      { minX: 0, maxX: 4, minZ: 0, maxZ: 4 },
      { minX: 4, maxX: 6, minZ: 0, maxZ: 2 },
    ]);
    expect(inGroundHole(3.99, 1, l)).toBe(true);
    expect(inGroundHole(4.01, 1, l)).toBe(true);
    expect(inGroundHole(5, 3, l)).toBe(false);
  });

  for (const tier of tiers)
    it(`${tier}: the lawn lies under the ground floor and never shows through it (the basement stair wells included)`, () => {
      const plan = plans.get(tier) as HousePlan;
      const bp = bps[tier] as Blueprint;
      // the terrain and its tallest painted tile (tufts) stay under the ground floor's finished
      // floor
      const tallest = Math.max(
        ...['street/lawn8a', 'street/lawn8b', 'street/lawn8c', 'street/wildflowerPatch'].map(
          (k) => moduleInfo(k)?.h ?? 0,
        ),
      );
      expect(TERRAIN_Y + tallest).toBeLessThan(0 - 0.05);
      const holes = groundHoleRects(plan.indoor.get(0) ?? []);
      for (const c of bp.connectors) {
        if (!(c.levels.includes(0) && Math.min(...c.levels) < 0)) continue;
        for (let x = c.rect.minX + 0.05; x < c.rect.maxX; x += 0.25)
          for (let z = c.rect.minZ + 0.05; z < c.rect.maxZ; z += 0.25)
            expect(inGroundHole(x, z, holes), `${c.id} at ${x}, ${z}`).toBe(true);
      }
      // and the holes stay inside the walls: the lawn still meets every plinth outside
      const fp = plan.indoor.get(0) ?? [];
      for (const h of holes) {
        for (const [x, z] of [
          [h.minX, h.minZ],
          [h.maxX, h.maxZ],
        ] as const)
          expect(inRects(x, z, fp, 1e-6)).toBe(true);
      }
      for (const r of fp)
        for (let x = r.minX; x <= r.maxX; x += 0.5) {
          for (const z of [r.minZ - 0.12, r.maxZ + 0.12])
            if (!inRects(x, z, fp, 1e-6)) expect(inGroundHole(x, z, holes)).toBe(false);
        }
    });
});

describe('the outside walls', () => {
  for (const tier of tiers)
    it(`${tier}: close without a gap along every outside edge of every storey`, () => {
      const plan = plans.get(tier) as HousePlan;
      const walls = plan.modules.filter(
        (m) =>
          m.cut?.exterior &&
          m.when !== 'cutOnly' &&
          (m.cls === 'wall' || m.cls === 'window' || m.cls === 'door'),
      );
      const covered = (axis: 'x' | 'z', line: number, t: number): boolean =>
        walls.some((m: PlacedModule) => {
          const along = m.yaw === 0 || m.yaw === 180 ? 'x' : 'z';
          if (along !== axis) return false;
          const coord = axis === 'x' ? m.z : m.x;
          if (Math.abs(coord - line) > 0.02) return false;
          const c = axis === 'x' ? m.x : m.z;
          return Math.abs(t - c) <= moduleWidth(m.id, m.key ?? undefined) / 2 + 1e-3;
        });
      for (const [level, rects] of plan.indoor) {
        if (level < 0) continue;
        for (const r of rects) {
          const edges: { axis: 'x' | 'z'; line: number; a: number; b: number; out: number }[] = [
            { axis: 'x', line: r.minZ, a: r.minX, b: r.maxX, out: -1 },
            { axis: 'x', line: r.maxZ, a: r.minX, b: r.maxX, out: 1 },
            { axis: 'z', line: r.minX, a: r.minZ, b: r.maxZ, out: -1 },
            { axis: 'z', line: r.maxX, a: r.minZ, b: r.maxZ, out: 1 },
          ];
          for (const e of edges)
            for (let t = e.a + 0.125; t < e.b; t += 0.25) {
              const ox = e.axis === 'x' ? t : e.line + e.out * 0.15;
              const oz = e.axis === 'x' ? e.line + e.out * 0.15 : t;
              if (inRects(ox, oz, rects)) continue; // an inside wall
              expect(covered(e.axis, e.line, t), `L${level} ${e.axis}=${e.line} at ${t}`).toBe(
                true,
              );
            }
        }
      }
    });
});

describe('railings', () => {
  for (const tier of tiers)
    it(`${tier}: every walkable edge more than 0.5 m above the ground has a railing along all of it`, () => {
      const plan = plans.get(tier) as HousePlan;
      const bp = bps[tier] as Blueprint;
      const rails = plan.modules.filter((m) => m.cls === 'rail' && /glassRail|rail/.test(m.id));
      for (let level = 1; level <= Math.max(...plan.levels); level++) {
        const rooms = roomsOf(bp, [], level);
        const indoor = rooms.filter((r) => !isOutdoor(r)).map((r) => r.rect);
        for (const room of rooms) {
          if (!isOutdoor(room)) continue;
          expect(level * FLOOR_HEIGHT).toBeGreaterThan(0.5);
          const r = room.rect;
          const edges: { axis: 'x' | 'z'; line: number; a: number; b: number; out: number }[] = [
            { axis: 'x', line: r.minZ, a: r.minX, b: r.maxX, out: -1 },
            { axis: 'x', line: r.maxZ, a: r.minX, b: r.maxX, out: 1 },
            { axis: 'z', line: r.minX, a: r.minZ, b: r.maxZ, out: -1 },
            { axis: 'z', line: r.maxX, a: r.minZ, b: r.maxZ, out: 1 },
          ];
          for (const e of edges)
            for (let t = e.a + 0.125; t < e.b; t += 0.25) {
              const ox = e.axis === 'x' ? t : e.line + e.out * 0.1;
              const oz = e.axis === 'x' ? e.line + e.out * 0.1 : t;
              if (inRects(ox, oz, indoor)) continue; // a wall of the storey stands here
              const ok = rails.some((m) => {
                if (m.level !== level) return false;
                const along = m.yaw === 0 || m.yaw === 180 ? 'x' : 'z';
                if (along !== e.axis) return false;
                if (Math.abs((e.axis === 'x' ? m.z : m.x) - e.line) > 0.05) return false;
                return Math.abs(t - (e.axis === 'x' ? m.x : m.z)) <= m.size.w / 2 + 1e-3;
              });
              expect(ok, `${room.id} L${level} ${e.axis}=${e.line} at ${t}`).toBe(true);
            }
        }
      }
    });
});

describe("the owner's grounds", () => {
  it('cuts a fence run into 2 m and 1 m pieces end to end', () => {
    expect(fenceRun(0, 5)).toEqual([
      { id: 'fence200', at: 1 },
      { id: 'fence200', at: 3 },
      { id: 'fence100', at: 4.5 },
    ]);
  });

  it("leaves the owner's frontage to the house: the street draws no fence, gate, path or hedge on the owner's lot front", () => {
    const street = buildStreetPlan(n, lookup, () => 14);
    const front = street.modules.filter((m) => {
      if (
        !['fence200', 'fence100', 'fenceGate100', 'fencePost', 'pathSlab100', 'hedge200'].includes(
          m.id,
        )
      )
        return false;
      return (
        m.x > lot.origin.x + 0.2 && m.x < lot.origin.x + 39.8 && Math.abs(m.z - lot.origin.z) < 1.2
      );
    });
    expect(front).toEqual([]);
    expect(OWNER_FRONTAGE.has('fence')).toBe(true);
  });

  it("the street's trees on the owner's lot stand only where the house leaves room: none grows through a room or the moat", () => {
    expect(streetTrees.length).toBeGreaterThan(0);
    expect(buildStreetPlan(n, lookup).items.filter((i) => streetTrees.includes(i))).toEqual([]);
    for (const tier of tiers) {
      const bp = bps[tier] as Blueprint;
      const plan = plans.get(tier) as HousePlan;
      const kept = streetTrees.filter((t) => (grounds.get(tier) as GroundsPlan).items.includes(t));
      const rooms = [
        ...(plan.indoor.get(0) ?? []),
        ...(plan.pool ? [plan.pool.room] : []),
        ...(castlePlan(bp)?.moat.strips ?? []),
      ];
      for (const t of kept)
        for (const r of rooms.map(toLotRect))
          expect(
            t.x > r.minX - 1 && t.x < r.maxX + 1 && t.z > r.minZ - 1 && t.z < r.maxZ + 1,
            `${tier}: ${t.item.uid}`,
          ).toBe(false);
    }
    // the small houses keep theirs
    for (const tier of ['cabin', 'cottage'] as const)
      expect(streetTrees.filter((t) => grounds.get(tier)!.items.includes(t)).length).toBe(
        streetTrees.length,
      );
  });

  for (const tier of tiers)
    it(`${tier}: kit pieces and catalog items that exist, a path from the gate to the door, and no plant on a path or in the house`, () => {
      const g = grounds.get(tier) as GroundsPlan;
      const bp = bps[tier] as Blueprint;
      const plan = plans.get(tier) as HousePlan;
      for (const m of g.modules) {
        expect(hasModule(m.key as string), m.id).toBe(true);
        expect(m.level).toBe(GROUNDS_LEVEL);
        expect(Number.isFinite(m.x + m.z)).toBe(true);
      }
      for (const it of g.items) expect(it.cat.def, it.item.itemId).toBeTruthy();
      // the path starts at the fence line under the gate and reaches the door (the porch steps or
      // the stoop)
      const gate = lotToWorld(lot, { x: bp.gate.at.x, z: FRONT_Z });
      expect(inRects(gate.x, gate.z + 0.3, g.path)).toBe(true);
      const door = lotToWorld(lot, {
        x: bp.entrance.at.x,
        z: plan.porch ? plan.porch.zFront - 0.9 : (plan.indoor.get(0) ?? [])[0]!.minZ - 1.3,
      });
      expect(inRects(door.x, door.z, g.path), `${tier} path reaches the door`).toBe(true);
      // walking the path's middle from the gate to the door: nothing to bump into
      for (let z = gate.z + 0.3; z < door.z; z += 0.25)
        for (const s of g.solids) {
          const near = Math.abs(s.x - gate.x) < 0.45 && Math.abs(s.z - z) < 0.2;
          expect(near, `solid ${s.id} on the path at z ${z}`).toBe(false);
        }
      const house = (plan.indoor.get(0) ?? []).map(toLotRect);
      const lotRect = toLotRect({ minX: 0, maxX: 40, minZ: 0, maxZ: 48 });
      for (const it of g.items) {
        const r = Math.max(it.cat.footprint?.w ?? 0.5, it.cat.footprint?.d ?? 0.5) / 2;
        if (it.cat.category === 'plant')
          expect(
            inRects(it.x, it.z, g.path, -Math.min(r, 0.3)),
            `${it.item.itemId} on a path`,
          ).toBe(false);
        expect(inRects(it.x, it.z, house, 0.2), `${it.item.itemId} in the house`).toBe(false);
        expect(inRects(it.x, it.z, [lotRect]), `${it.item.itemId} off the lot`).toBe(true);
      }
      for (const k of g.kit) {
        const x = k.kind === 'railing' ? (k.x0 + k.x1) / 2 : k.x;
        // (a portico's point is the middle of its back edge, on the facade: its middle stands d / 2
        // out in front)
        const z =
          k.kind === 'railing' ? (k.z0 + k.z1) / 2 : k.kind === 'portico' ? k.z - k.d / 2 : k.z;
        expect(inRects(x, z, house, 0.1)).toBe(false);
      }
    });

  it('dresses each tier in its own style', () => {
    const ids = (tier: TierId): string[] =>
      (grounds.get(tier) as GroundsPlan).modules.map((m) => m.id);
    const kinds = (tier: TierId): string[] =>
      (grounds.get(tier) as GroundsPlan).kit.map((k) => k.kind);
    // pickets and a swinging picket gate for the Cottage and the Family House (the House with
    // hedges behind them)
    for (const t of ['cottage', 'house'] as const) {
      expect(ids(t)).toContain('fence200');
      expect(grounds.get(t)?.gates.map((g) => g.kind)).toEqual(['picket']);
    }
    expect(
      (grounds.get('house') as GroundsPlan).items.filter((i) => i.cat.id === 'bushLarge').length,
    ).toBeGreaterThan(6);
    // the Villa: no pickets, a hedge and a driveway to the garage doors
    expect(ids('villa')).not.toContain('fence200');
    expect(ids('villa')).toContain('hedge200');
    const drive = (grounds.get('villa') as GroundsPlan).modules.filter((m) => m.id === 'driveway3');
    expect(drive.length).toBeGreaterThanOrEqual(4);
    const garage = (bps.villa as Blueprint).garage?.bays ?? [];
    const front = lotToWorld(lot, { x: 0, z: 6 }).z;
    expect(Math.max(...drive.map((d) => d.z + 1.5))).toBeGreaterThanOrEqual(front - 0.01);
    for (const b of garage) {
      const c = lotToWorld(lot, { x: (b.minX + b.maxX) / 2, z: 0 }).x;
      expect(drive.some((d) => Math.abs(d.x - c) <= 1.5)).toBe(true);
    }
    // the Tower: stone and iron with a double gate; the Skyscraper: an open plaza with bollards
    expect(kinds('tower')).toContain('railing');
    expect(kinds('tower')).toContain('pier');
    expect(grounds.get('tower')?.gates.map((g) => g.kind)).toEqual(['iron', 'iron']);
    expect(ids('skyscraper')).not.toContain('fence200');
    expect(kinds('skyscraper').filter((k) => k === 'bollard').length).toBeGreaterThan(6);
    if (grounds.has('estate')) {
      expect(kinds('estate')).toEqual(expect.arrayContaining(['railing', 'pier', 'portico']));
      expect(grounds.get('estate')?.gates.map((g) => g.kind)).toEqual(['iron', 'iron']);
      expect(ids('estate').filter((id) => id === 'driveway3').length).toBeGreaterThanOrEqual(8);
      const dress = (plans.get('estate') as HousePlan).modules.filter((m) => m.dress);
      expect(dress.some((m) => /^cornice/.test(m.id))).toBe(true);
      expect(dress.some((m) => /^juliet/.test(m.id))).toBe(true);
      expect(dress.some((m) => /^clad[WD]/.test(m.id) && m.level > 0)).toBe(false);
    }
    if (grounds.has('castle')) {
      expect(ids('castle')).not.toContain('fence200');
      expect(ids('castle')).not.toContain('fencePost');
      expect(kinds('castle')).toEqual(expect.arrayContaining(['railing', 'pier', 'bollard']));
      expect(grounds.get('castle')?.gates.map((g) => g.kind)).toEqual(['iron', 'iron']);
      const gate = (bps.castle as Blueprint).gate.at.x;
      const bridge = roomsOf(bps.castle as Blueprint).find((r) => r.id === 'drawbridge')!.rect;
      expect(gate).toBe((bridge.minX + bridge.maxX) / 2);
      const moat = [
        { minX: 0.4, maxX: 39.6, minZ: 6, maxZ: 8 },
        { minX: 0.4, maxX: 2.5, minZ: 8, maxZ: 47 },
        { minX: 37.5, maxX: 39.6, minZ: 8, maxZ: 47 },
        { minX: 0.4, maxX: 39.6, minZ: 47, maxZ: 47.9 },
      ].map(toLotRect);
      for (const it of (grounds.get('castle') as GroundsPlan).items)
        expect(inRects(it.x, it.z, moat), `${it.item.itemId} in the moat`).toBe(false);
    }
    // lamps along the path everywhere
    for (const t of tiers) expect(kinds(t)).toContain(t === 'tower' ? 'pier' : 'bollard');
  });

  it('is deterministic', () => {
    const bp = bps.cottage as Blueprint;
    const plan = plans.get('cottage') as HousePlan;
    const again = groundsPlan({
      blueprint: bp,
      lot,
      catalog: lookup,
      footprint: plan.indoor.get(0) ?? [],
      porch: plan.porch,
      trees: streetTrees,
      avoid: [],
    });
    expect(JSON.stringify(again.modules)).toBe(JSON.stringify(grounds.get('cottage')?.modules));
  });
});

describe('driveways reach the street', () => {
  const toLot = (x: number, z: number): { x: number; z: number } => ({
    x: x - lot.origin.x,
    z: z - lot.origin.z,
  });
  for (const tier of tiers)
    it(`${tier}: a drive's opening is only as wide as a double drive`, () => {
      for (const d of driveCorridors(bps[tier] as Blueprint)) {
        expect(d.ob - d.oa).toBeLessThanOrEqual(Math.max(MAX_DRIVE_OPENING, 7));
        expect(d.oa).toBeGreaterThanOrEqual(d.a - 1e-9);
        expect(d.ob).toBeLessThanOrEqual(d.b + 1e-9);
      }
    });

  // a stone-and-iron frontage runs the whole lot width to its corner piers
  for (const tier of tiers) {
    const g = grounds.get(tier) as GroundsPlan;
    if (!g.kit.some((k) => k.kind === 'railing')) continue;
    it(`${tier}: the railing runs the full lot width, every opening has a pier on each side`, () => {
      const bp = bps[tier] as Blueprint;
      const gx = Math.round(bp.gate.at.x * 2) / 2;
      const spans: [number, number][] = [];
      const piers: number[] = [];
      for (const k of g.kit) {
        if (k.kind === 'railing') {
          const a = toLot(k.x0, k.z0).x;
          const b = toLot(k.x1, k.z1).x;
          spans.push([Math.min(a, b), Math.max(a, b)]);
        } else if (k.kind === 'pier') piers.push(toLot(k.x, k.z).x);
      }
      const openings: [number, number][] = [[gx - 1.25, gx + 1.25]];
      for (const d of driveCorridors(bp)) openings.push([d.oa, d.ob]);
      for (let x = 0.3; x <= LOT.w - 0.3; x += 0.1) {
        const covered =
          spans.some(([a, b]) => x >= a - 0.01 && x <= b + 0.01) ||
          piers.some((p) => Math.abs(p - x) <= 0.3) ||
          openings.some(([a, b]) => x > a - 0.5 && x < b + 0.5);
        expect(covered, `${tier}: frontage open at lot x ${x.toFixed(1)}`).toBe(true);
      }
      // the corners
      for (const x of [0.25, LOT.w - 0.25])
        expect(piers.some((p) => Math.abs(p - x) < 0.05)).toBe(true);
      // every opening is bounded by a pier on each side
      for (const [a, b] of openings)
        for (const edge of [a, b])
          expect(
            piers.some((p) => Math.abs(p - edge) <= 0.6),
            `${tier}: no pier at the opening edge ${edge.toFixed(2)}`,
          ).toBe(true);
    });
  }

  it("the street leaves the owner's kerb to the grounds", () => {
    const street = buildStreetPlan(n, lookup, () => 20);
    expect(street.modules.filter((m) => m.id === 'curb2' && onOwnerKerb(lot, m.x, m.z))).toEqual(
      [],
    );
  });

  for (const tier of tiers)
    it(`${tier}: every parking spot has an opening in the frontage and paving to a dropped kerb`, () => {
      const g = grounds.get(tier) as GroundsPlan;
      const bp = bps[tier] as Blueprint;
      const half: Record<string, number> = {
        fence200: 1,
        fence100: 0.5,
        fencePost: 0.08,
        fenceGate100: 0.46,
        hedge200: 1,
        hedge100: 0.5,
      };
      for (const d of driveCorridors(bp)) {
        const a = d.oa + 0.2;
        const b = d.ob - 0.2;
        // nothing of the frontage stands across the drive (pieces, their collision boxes, the
        // railings)
        for (const m of [...g.modules, ...g.solids]) {
          const h = half[m.id];
          if (h === undefined) continue;
          const p = toLot(m.x, m.z);
          if (p.z > 1.5) continue;
          expect(
            p.x + h * (m.scale?.x ?? 1) <= a || p.x - h * (m.scale?.x ?? 1) >= b,
            `${m.id} across ${tier}'s drive at ${p.x}`,
          ).toBe(true);
        }
        for (const k of g.kit) {
          if (k.kind !== 'railing') continue;
          const lo = Math.min(toLot(k.x0, k.z0).x, toLot(k.x1, k.z1).x);
          const hi = Math.max(toLot(k.x0, k.z0).x, toLot(k.x1, k.z1).x);
          expect(hi <= a || lo >= b, `railing across ${tier}'s drive`).toBe(true);
        }
        // paved from the kerb to the spot (the spot itself is the driveway pad's)
        const paving = g.modules.filter((m) =>
          ['driveway3', 'pathSlab100', 'sidewalk200'].includes(m.id),
        );
        const size: Record<string, number> = { driveway3: 1.5, pathSlab100: 0.48, sidewalk200: 1 };
        const cx = (d.oa + d.ob) / 2;
        for (let z = KERB_Z + 0.1; z <= 0.5; z += 0.25)
          expect(
            paving.some((m) => {
              const p = toLot(m.x, m.z);
              const hx = (size[m.id] as number) * (m.scale?.x ?? 1);
              const hz = (size[m.id] as number) * (m.scale?.z ?? 1);
              return Math.abs(p.x - cx) <= hx && Math.abs(p.z - z) <= hz;
            }),
            `${tier}: paving at z ${z}`,
          ).toBe(true);
        // the kerb drops
        {
          const cut = g.modules.filter(
            (m) => m.id === 'curbRamp3' && Math.abs(toLot(m.x, m.z).z - KERB_Z) < 0.2,
          );
          expect(
            cut.some((m) => toLot(m.x, m.z).x > d.oa - 0.1 && toLot(m.x, m.z).x < d.ob + 0.1),
          ).toBe(true);
          for (const m of g.modules.filter((q) => q.id === 'curb2')) {
            const p = toLot(m.x, m.z);
            const h = m.scale?.z ?? 1;
            expect(
              p.x + h <= d.oa + 0.05 || p.x - h >= d.ob - 0.05,
              `kerb across ${tier}'s drive`,
            ).toBe(true);
          }
        }
      }
      // no street furniture of the user's sidewalk (a lamp, a hydrant, a tree grate) stands across
      // a drive
      const streetPlan = buildStreetPlan(n, lookup, () => bp.gate.at.x);
      const side = streetPlan.ownerSidewalk ?? [];
      // the street's own plants (the corner bushes, the trees) stand in no car bay of the user's
      // lot
      for (const it of streetPlan.items) {
        if (it.cat.category !== 'plant') continue;
        const p = toLot(it.x, it.z);
        for (const bay of (bp.driveways ?? []).filter((b) => b.size === 'car'))
          expect(
            p.x > bay.rect.minX - 0.5 &&
              p.x < bay.rect.maxX + 0.5 &&
              p.z > bay.rect.minZ - 0.5 &&
              p.z < bay.rect.maxZ + 0.5,
            `street ${it.cat.id} in ${tier}'s bay ${bay.id}`,
          ).toBe(false);
      }
      expect(side.some((p) => p.role === 'lamp')).toBe(true);
      const again = groundsPlan({
        blueprint: bp,
        lot,
        catalog: lookup,
        footprint: (plans.get(tier) as HousePlan).indoor.get(0) ?? [],
        porch: (plans.get(tier) as HousePlan).porch,
        pool: (plans.get(tier) as HousePlan).pool?.room ?? null,
        sidewalk: side,
        avoid: [],
      });
      expect(again.streetLamps.length).toBe(side.filter((p) => p.role === 'lamp').length);
      for (const m of again.modules) {
        if (!['lampPost', 'treeGrate', 'hydrant', 'bikeRack', 'postBox'].includes(m.id)) continue;
        const p = toLot(m.x, m.z);
        for (const d of driveCorridors(bp))
          expect(p.x < d.oa - 0.15 || p.x > d.ob + 0.15, `${m.id} across ${tier}'s drive`).toBe(
            true,
          );
      }
      // no plant or set piece of the garden grows in a car's bay (a bush through a bonnet)
      for (const bay of (bp.driveways ?? []).filter((b) => b.size === 'car')) {
        for (const it of g.items) {
          const p = toLot(it.x, it.z);
          const inside =
            p.x > bay.rect.minX - 0.2 &&
            p.x < bay.rect.maxX + 0.2 &&
            p.z > bay.rect.minZ - 0.2 &&
            p.z < bay.rect.maxZ + 0.2;
          expect(inside, `${it.cat.id} grows in ${tier}'s bay ${bay.id}`).toBe(false);
        }
        for (const piece of g.garden) {
          const p = toLot(piece.x, piece.z);
          expect(
            p.x < bay.rect.minX ||
              p.x > bay.rect.maxX ||
              p.z < bay.rect.minZ ||
              p.z > bay.rect.maxZ,
            `${piece.kind} stands in ${tier}'s bay ${bay.id}`,
          ).toBe(true);
        }
      }
      // the user's kerb runs the whole frontage otherwise
      const kerb = g.modules.filter((m) => m.id === 'curb2' || m.id === 'curbRamp3');
      expect(kerb.length).toBeGreaterThan(10);
    });
});

describe("the owner's mailbox", () => {
  it('has a note for every day, the same all day, sometimes about the house', () => {
    const a = letterFor(new Date(2026, 5, 3, 9), 'tower');
    expect(letterFor(new Date(2026, 5, 3, 21), 'tower')).toEqual(a);
    expect(a.body.length).toBeGreaterThan(10);
    const week = new Set(
      Array.from({ length: 8 }, (_, d) => letterFor(new Date(2026, 5, 1 + d), 'villa').body),
    );
    expect(week.size).toBeGreaterThan(4);
    // an unknown tier still gets the post
    expect(letterFor(new Date(2026, 0, 4), 'castle').body.length).toBeGreaterThan(10);
  });
});

describe('the back garden', () => {
  const expected: Record<string, string[]> = {
    cottage: ['pond', 'campfire', 'birdbath', 'chime', 'pumpkins', 'snowman'],
    house: ['swing', 'sandbox', 'treehouse', 'doghouse', 'campfire', 'birdbath', 'chime'],
    villa: ['gazebo', 'green', 'bench', 'pond'],
    tower: ['gazebo', 'fountain', 'campfire', 'birdbath'],
    skyscraper: ['fountain', 'gazebo', 'green', 'pond', 'bench'],
    cabin: ['pond', 'birdbath', 'chime', 'bench'],
    estate: ['pond'],
    castle: ['snowman', 'pumpkins'],
  };

  for (const tier of tiers)
    it(`${tier}: its set pieces stand on the lot, clear of the house, the pool, the yard's own things and each other`, () => {
      const g = grounds.get(tier) as GroundsPlan;
      const plan = plans.get(tier) as HousePlan;
      const kinds = g.garden.map((p) => p.kind);
      for (const k of expected[tier] ?? []) expect(kinds, `${tier} has a ${k}`).toContain(k);
      const house = (plan.indoor.get(0) ?? []).map(toLotRect);
      const pool = plan.pool ? [toLotRect(plan.pool.room)] : [];
      const lotRect = toLotRect({ minX: 0.5, maxX: 39.5, minZ: 0.5, maxZ: 47.5 });
      const yard = plan.items
        .filter((i) => i.level === 0 && ['yard', 'pool'].includes(i.roomKind))
        .map((i) => ({ ...lotToWorld(lot, { x: i.x, z: i.z }), id: i.item.itemId }));
      const pieces = g.garden.filter((p) => p.kind !== 'pumpkins');
      for (const p of pieces) {
        const r = PIECE_RADIUS[p.kind];
        expect(inRects(p.x, p.z, [lotRect]), `${p.id} on the lot`).toBe(true);
        expect(inRects(p.x, p.z, house, Math.min(r, 1.2)), `${p.id} clear of the house`).toBe(
          false,
        );
        expect(inRects(p.x, p.z, pool, Math.min(r, 1.5)), `${p.id} clear of the pool`).toBe(false);
        for (const y of yard)
          expect(Math.hypot(y.x - p.x, y.z - p.z), `${p.id} clear of the ${y.id}`).toBeGreaterThan(
            Math.min(r, 2) + 0.5,
          );
        for (const q of pieces)
          if (q !== p && q.kind !== 'fountain' && p.kind !== 'fountain')
            expect(Math.hypot(q.x - p.x, q.z - p.z), `${p.id} clear of ${q.id}`).toBeGreaterThan(
              (r + PIECE_RADIUS[q.kind]) * 0.6,
            );
      }
      // the maze's hedges and the stepping stones keep off the pool, the house and the yard's
      // things
      for (const m of g.modules.filter((q) => q.id === 'hedge100' || q.id === 'stepPaver')) {
        expect(inRects(m.x, m.z, pool, 0.2), `${m.id} on the pool deck`).toBe(false);
        expect(inRects(m.x, m.z, house, 0.2), `${m.id} in the house`).toBe(false);
        for (const y of yard)
          expect(Math.hypot(y.x - m.x, y.z - m.z), `${m.id} at the ${y.id}`).toBeGreaterThan(0.9);
      }
      // winding stepping-stone paths with lamps where the tier has them
      if (!['skyscraper', 'estate'].includes(tier) || g.modules.some((m) => m.id === 'stepPaver'))
        expect(
          g.modules.filter((m) => m.id === 'stepPaver').length,
          'stepping stones',
        ).toBeGreaterThan(5);
      // the treehouse's trunk is solid; every tier keeps an open spot for the user's own things
      if (kinds.includes('treehouse')) expect(g.solids.some((s) => s.id === 'lampPost')).toBe(true);
      expect(g.anchors.length).toBeGreaterThan(0);
    });
});
