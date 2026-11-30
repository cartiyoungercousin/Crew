
import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, levelsOf, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { GRID, type Rect } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { loadBlueprints } from '@shared/home/blueprints';
import { TERRAIN_Y, hasModule } from './moduleIndex';
import { TERRACE_DECK_TOP, buildPlan, floorFamily, levelY, runPieces, tileRect } from './plan';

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

const area = (r: Rect): number => (r.maxX - r.minX) * (r.maxZ - r.minZ);

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const d = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return w > 0 && d > 0 ? w * d : 0;
}

function tileWidth(id: string): number {
  const n = /(\d+)$/.exec(id)?.[1] ?? '1';
  return n === '2' ? 2 : n === '1' ? 1 : n === '05' ? 0.5 : 0.25;
}

describe('tileRect', () => {
  it('covers a rectangle exactly once, largest tiles first, aligned to the lot grid', () => {
    const rect: Rect = { minX: 10.25, maxX: 15.75, minZ: 3, maxZ: 7.5 };
    const tiles = tileRect(rect);
    expect(tiles.reduce((s, t) => s + t.size * t.size, 0)).toBeCloseTo(area(rect), 9);
    for (const t of tiles) {
      expect(t.x - t.size / 2).toBeGreaterThanOrEqual(rect.minX - 1e-9);
      expect(t.x + t.size / 2).toBeLessThanOrEqual(rect.maxX + 1e-9);
      expect(t.z - t.size / 2).toBeGreaterThanOrEqual(rect.minZ - 1e-9);
      expect(t.z + t.size / 2).toBeLessThanOrEqual(rect.maxZ + 1e-9);
    }
    expect(tiles.some((t) => t.size === 2)).toBe(true);
    const seen = new Set<string>();
    for (const t of tiles) {
      for (let x = t.x - t.size / 2; x < t.x + t.size / 2 - 1e-9; x += GRID)
        for (let z = t.z - t.size / 2; z < t.z + t.size / 2 - 1e-9; z += GRID) {
          const key = `${Math.round(x / GRID)},${Math.round(z / GRID)}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
    }
  });

  it('leaves holes open', () => {
    const rect: Rect = { minX: 0, maxX: 6, minZ: 0, maxZ: 6 };
    const hole: Rect = { minX: 2, maxX: 3.25, minZ: 2, maxZ: 4 };
    const tiles = tileRect(rect, [hole]);
    expect(tiles.reduce((s, t) => s + t.size * t.size, 0)).toBeCloseTo(36 - 1.25 * 2, 9);
    for (const t of tiles) {
      const overlaps =
        t.x + t.size / 2 > hole.minX + 1e-9 &&
        t.x - t.size / 2 < hole.maxX - 1e-9 &&
        t.z + t.size / 2 > hole.minZ + 1e-9 &&
        t.z - t.size / 2 < hole.maxZ - 1e-9;
      expect(overlaps).toBe(false);
    }
  });
});

describe('runPieces', () => {
  it('splits a length into 2 / 1 / 0.5 / 0.25 pieces, largest first, centred along the run', () => {
    const pieces = runPieces(3.75);
    expect(pieces.map((p) => p.size)).toEqual([2, 1, 0.5, 0.25]);
    expect(pieces[0]?.at).toBe(1);
    expect(pieces.reduce((s, p) => s + p.size, 0)).toBe(3.75);
  });
});

describe('floor families', () => {
  it('maps the floor paints to tile, carpet or wood', () => {
    expect(floorFamily('floorSlate')).toBe('fTile');
    expect(floorFamily('floorBlush')).toBe('fCarpet');
    expect(floorFamily('floorHoney')).toBe('fWood');
    expect(floorFamily(null)).toBe('fWood');
  });
});

describe.each(TIER_IDS)('the %s house plan', (tier: TierId) => {
  const bp = bps[tier];
  const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });

  it('lists every level, with modules on each', () => {
    expect(plan.levels).toEqual(levelsOf(bp));
    for (const level of plan.levels) {
      expect(plan.modules.filter((m) => m.level === level).length).toBeGreaterThan(0);
    }
  });

  it('only asks the kit for modules that exist (a null key is a placeholder, never a typo)', () => {
    for (const m of plan.modules) {
      if (m.key) expect(hasModule(m.key), `${tier}: ${m.key}`).toBe(true);
    }
    const missing = plan.modules.filter(
      (m) => !m.key && ['wall', 'door', 'window', 'corner', 'floor'].includes(m.cls),
    );
    expect(missing.map((m) => `${m.cls}:${m.id}`)).toEqual([]);
  });

  it('covers the indoor floor of every level with tiles (minus stair voids and the elevator shaft)', () => {
    for (const level of plan.levels) {
      const indoor = plan.indoor.get(level) ?? [];
      const rooms = indoor.reduce((s, r) => s + area(r), 0);
      // only the part of a void or shaft that lies over an indoor room takes tiles out
      const holes = [
        ...(plan.voids.get(level) ?? []),
        ...bp.connectors
          .filter((c) => c.kind === 'elevator' && c.levels.includes(level))
          .map((c) => c.rect),
      ].reduce((s, h) => s + indoor.reduce((t, r) => t + overlap(h, r), 0), 0);
      const tiled = plan.modules
        .filter((m) => m.level === level && m.cls === 'floor')
        .reduce((s, m) => s + tileWidth(m.id) ** 2, 0);
      expect(tiled).toBeCloseTo(rooms - holes, 6);
    }
  });

  it('knows which way every outside wall faces, and every window has its low-wall twin', () => {
    const outer = plan.modules.filter((m) => m.cut?.exterior && m.cls === 'wall');
    expect(outer.length).toBeGreaterThan(0);
    for (const m of outer) expect(Math.hypot(m.cut!.nx, m.cut!.nz)).toBeCloseTo(1, 6);
    const windows = plan.modules.filter((m) => m.cls === 'window');
    for (const w of windows) {
      expect(w.when).toBe('fullOnly');
      const twins = plan.modules.filter(
        (m) =>
          m.when === 'cutOnly' && m.level === w.level && Math.hypot(m.x - w.x, m.z - w.z) < 1.6,
      );
      expect(twins.length, `${tier} window at ${w.x},${w.z}`).toBeGreaterThan(0);
    }
  });

  it('puts every item at its floor: yards on the lawn, the rest on their level', () => {
    for (const it of plan.items) {
      expect(Number.isFinite(it.y)).toBe(true);
      if (it.roomKind === 'yard' && it.level === 0 && it.cat.placeOn === 'floor') {
        expect(it.y).toBe(TERRAIN_Y);
      }
      // (an upper terrace's floor is the top of its timber deck)
      const deck = it.roomKind === 'terrace' && it.level >= 1 ? TERRACE_DECK_TOP : 0;
      if (it.roomKind !== 'yard' && it.cat.placeOn === 'floor')
        expect(it.y).toBeCloseTo(levelY(it.level) + deck, 9);
    }
    expect(plan.items.length).toBe(bp.starter.length);
  });
});

describe('wall paint at a room boundary', () => {
  it('splits a wall piece that straddles two rooms so each half takes its own room paint', () => {
    const bp = bps.cottage;
    const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
    const living = roomsOf(bp).find((r) => r.id === 'living') as { rect: Rect };
    const front = plan.modules.filter(
      (m) =>
        m.cls === 'wall' && m.level === 0 && Math.abs(m.z - living.rect.minZ) < 0.01 && m.yaw === 0,
    );
    // no front wall piece spans the living room's east edge (x = 21): the pieces next to it end
    // there
    const edge = living.rect.maxX;
    for (const m of front) {
      const half = m.size.w / 2;
      expect(m.x - half < edge - 0.001 && m.x + half > edge + 0.001).toBe(false);
    }
    // and the paint of the pieces on each side of the edge differs (living room cream, office blue)
    const west = front.find((m) => Math.abs(m.x + m.size.w / 2 - edge) < 0.001);
    const east = front.find((m) => Math.abs(m.x - m.size.w / 2 - edge) < 0.001);
    expect(west?.paint?.wallA).toBeDefined();
    expect(east?.paint?.wallA).toBeDefined();
    expect(west?.paint?.wallA).not.toBe(east?.paint?.wallA);
  });
});

describe('wall paint on every cell of a wall piece', () => {
  // The teal strip beside the Villa's office door
  for (const tier of TIER_IDS) {
    it(`${tier}: no plain wall piece has two different rooms along one of its faces`, () => {
      const bp = bps[tier];
      const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
      const rooms = (level: number) =>
        roomsOf(bp, [], level).filter((r) => !['yard', 'pool', 'terrace'].includes(r.kind));
      const at = (level: number, x: number, z: number): string =>
        rooms(level).find(
          (r) => x >= r.rect.minX && x < r.rect.maxX && z >= r.rect.minZ && z < r.rect.maxZ,
        )?.id ?? '';
      let checked = 0;
      for (const m of plan.modules) {
        if (m.cls !== 'wall' || m.dress || m.when === 'cutOnly' || m.cut?.exterior !== false)
          continue;
        const w = m.size.w;
        const rad = (m.yaw * Math.PI) / 180;
        const [fx, fz, dx, dz] = [Math.sin(rad), Math.cos(rad), Math.cos(rad), -Math.sin(rad)];
        const side = (t: number, sign: number): string =>
          at(m.level, m.x + dx * t + sign * fx * 0.2, m.z + dz * t + sign * fz * 0.2);
        const a0 = side(-w / 2 + 0.125, 1);
        const b0 = side(-w / 2 + 0.125, -1);
        for (let t = -w / 2 + 0.125; t < w / 2; t += 0.25) {
          expect(side(t, 1), `${m.id} at ${m.x},${m.z} face A`).toBe(a0);
          expect(side(t, -1), `${m.id} at ${m.x},${m.z} face B`).toBe(b0);
        }
        checked++;
      }
      expect(checked).toBeGreaterThan(tier === 'cabin' ? 2 : 10); // the Cabin has one inside wall
    });
  }
});

describe('the pool', () => {
  it('is the pool room inset by 2 m with the water plane over the basin (Villa and up)', () => {
    for (const tier of ['villa', 'tower', 'skyscraper'] as const) {
      const bp = bps[tier];
      const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
      const room = roomsOf(bp).find((r) => r.kind === 'pool')!;
      expect(plan.pool).not.toBeNull();
      expect(plan.pool!.basin).toEqual({
        minX: room.rect.minX + 2,
        maxX: room.rect.maxX - 2,
        minZ: room.rect.minZ + 2,
        maxZ: room.rect.maxZ - 2,
      });
      expect(plan.pool!.water.w).toBe(plan.pool!.basin.maxX - plan.pool!.basin.minX);
      expect(plan.modules.filter((m) => m.id === 'basinCorner')).toHaveLength(4);
    }
    const cottage = buildPlan({
      blueprint: bps.cottage,
      layout: layoutOf(bps.cottage),
      catalog: lookup,
    });
    expect(cottage.pool).toBeNull();
  });
});

describe('roofs and the pit', () => {
  it('the Cottage has a gable roof, the Villa a flat one with parapets, and only the Villa has a pit', () => {
    const cottage = buildPlan({
      blueprint: bps.cottage,
      layout: layoutOf(bps.cottage),
      catalog: lookup,
    });
    expect(cottage.modules.some((m) => m.roof && /^roofBay/.test(m.id))).toBe(true);
    expect(cottage.modules.filter((m) => /^gableEnd/.test(m.id))).toHaveLength(2);
    expect(cottage.pit).toBeNull();
    const villa = buildPlan({ blueprint: bps.villa, layout: layoutOf(bps.villa), catalog: lookup });
    expect(villa.modules.some((m) => m.roof && /^roofTile/.test(m.id))).toBe(true);
    expect(villa.modules.filter((m) => m.id === 'parapetCorner')).toHaveLength(8);
    expect(villa.pit).not.toBeNull();
  });

  it('every roof piece belongs to the "whole house" set, never to a floor view', () => {
    const villa = buildPlan({ blueprint: bps.villa, layout: layoutOf(bps.villa), catalog: lookup });
    for (const m of villa.modules.filter((x) => x.cls === 'roof' || x.cls === 'parapet')) {
      expect(m.roof).toBe(true);
    }
  });
});
