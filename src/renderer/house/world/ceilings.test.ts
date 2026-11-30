import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import {
  BULB_HEIGHT,
  CHIMNEY_FOOT,
  CHIMNEY_SINK,
  DECAL_LIFT,
  FLOOR_DECALS,
  MIN_ROD,
  chimneyBase,
  pendantRod,
  pendantSpot,
} from './attach';
import { CEILING_HEIGHT, ceilingPlan, ceilingY, cellRects, type Closure } from './ceilings';
import { roofsVisible } from './cutaway';
import { isShell } from './LevelBuilder';
import { hasModule, moduleInfo } from './moduleIndex';
import { buildPlan, levelY, type HousePlan, type PlacedModule } from './plan';

const root = resolve(import.meta.dirname, '../../../..');
const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

function layoutOf(bp: Blueprint, expansions: string[]): HomeLayout {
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
    expansions,
    revision: 0,
    rooms: roomsOf(bp, expansions).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

const slotIds = (bp: Blueprint): string[] => bp.expansionSlots.map((s) => s.id);
const variants = TIER_IDS.flatMap((tier) => {
  const bp = bps[tier] as Blueprint;
  return [
    { tier, name: `${tier}`, expansions: [] as string[] },
    { tier, name: `${tier} + every expansion`, expansions: slotIds(bp) },
  ];
});

const cell = (v: number): number => Math.round(v / 0.25);
const key = (cx: number, cz: number): string => `${cx},${cz}`;

function cellsOfModule(m: PlacedModule): string[] {
  const sizeOf = /(\d{3}|\d{2}|\d)$/.exec(m.id)?.[1];
  let w = m.scale ? m.scale.x : 0;
  let d = m.scale ? m.scale.z : 0;
  if (!m.scale && sizeOf) {
    const s =
      sizeOf === '2' || sizeOf === '200'
        ? 2
        : sizeOf === '1' || sizeOf === '100'
          ? 1
          : sizeOf === '05' || sizeOf === '050'
            ? 0.5
            : 0.25;
    w = s;
    d = s;
  }
  const out: string[] = [];
  for (let cz = cell(m.z - d / 2 + 1e-6); cz < cell(m.z + d / 2 - 1e-6) + 0; cz++)
    for (let cx = cell(m.x - w / 2 + 1e-6); cx < cell(m.x + w / 2 - 1e-6) + 0; cx++)
      out.push(key(cx, cz));
  return out;
}

describe('cellRects', () => {
  it('turns a set of cells into non-overlapping rectangles that cover exactly those cells', () => {
    const cells = new Set<string>();
    // an L shape and an island
    for (let x = 0; x < 6; x++) for (let z = 0; z < 4; z++) cells.add(key(x, z));
    for (let x = 0; x < 3; x++) for (let z = 4; z < 8; z++) cells.add(key(x, z));
    cells.add(key(20, 20));
    const rects = cellRects(cells);
    const seen = new Set<string>();
    for (const r of rects)
      for (let z = cell(r.minZ); z < cell(r.maxZ); z++)
        for (let x = cell(r.minX); x < cell(r.maxX); x++) {
          expect(seen.has(key(x, z)), `cell ${x},${z} twice`).toBe(false);
          seen.add(key(x, z));
        }
    expect([...seen].sort()).toEqual([...cells].sort());
    // a plain room is one rectangle (one panel, no seam)
    expect(rects.length).toBeLessThanOrEqual(3);
  });
});

describe('the wall-top level', () => {
  it('is the kit 3.0 m clear on the 3.2 m floor pitch: the slab (0.2) is the rest', () => {
    expect(CEILING_HEIGHT).toBe(3);
    expect(ceilingY(0)).toBeCloseTo(3, 9);
    expect(ceilingY(2)).toBeCloseTo(6.4 + 3, 9);
    // the underside of the next floor's slab: its floor line minus the 0.2 m slab
    for (const l of [-1, 0, 1, 5]) expect(ceilingY(l)).toBeCloseTo(levelY(l + 1) - 0.2, 9);
  });
});

describe.each(variants)('the ceilings of the $name', ({ tier, expansions }) => {
  const bp = bps[tier] as Blueprint;
  const plan: HousePlan = buildPlan({
    blueprint: bp,
    layout: layoutOf(bp, expansions),
    catalog: lookup,
  });
  const cp = ceilingPlan(bp, expansions);

  /** What covers each indoor cell from above, by level */
  const above = new Map<number, Map<string, string[]>>();
  for (const level of plan.levels) {
    const m = new Map<string, string[]>();
    const add = (cells: string[], what: string): void => {
      for (const c of cells) m.set(c, [...(m.get(c) ?? []), what]);
    };
    for (const p of plan.modules) {
      if ((p.cls === 'floor' || p.cls === 'deck') && p.level === level + 1)
        add(cellsOfModule(p), p.cls);
      else if (p.cls === 'roof' && p.level === level && /^roofTile/.test(p.id))
        add(cellsOfModule(p), 'roofTile');
      else if (p.id === 'ceil' && p.level === level) add(cellsOfModule(p), 'ceil');
      else if (p.id === 'roofSlab' && p.level === level) add(cellsOfModule(p), 'roofSlab');
    }
    above.set(level, m);
  }
  const shafts = (level: number): Set<string> => {
    const out = new Set<string>();
    for (const c of bp.connectors)
      if (c.kind === 'elevator' && c.levels.includes(level))
        for (let cz = cell(c.rect.minZ); cz < cell(c.rect.maxZ); cz++)
          for (let cx = cell(c.rect.minX); cx < cell(c.rect.maxX); cx++) out.add(key(cx, cz));
    return out;
  };

  it('closes every indoor cell of every storey from above', () => {
    const missing: string[] = [];
    for (const level of plan.levels) {
      const how = cp.closure.get(level) as Map<string, Closure>;
      for (const room of roomsOf(bp, expansions, level)) {
        if (['yard', 'pool', 'terrace'].includes(room.kind)) continue;
        for (let cz = cell(room.rect.minZ); cz < cell(room.rect.maxZ); cz++)
          for (let cx = cell(room.rect.minX); cx < cell(room.rect.maxX); cx++) {
            const c = key(cx, cz);
            const closure = how.get(c);
            if (!closure) {
              missing.push(`${room.id}@${level} ${c}: no closure`);
              continue;
            }
            if (shafts(level).has(c)) continue; // the shaft module is its own ceiling
            let at = level;
            let kind = closure;
            // a stair well: the room above it closes it
            while (kind === 'void' && at < Math.max(...plan.levels)) {
              at++;
              kind = (cp.closure.get(at)?.get(c) ?? 'void') as Closure;
            }
            if (kind === 'head') {
              // the well comes out on the roof terrace: a stair head-house stands over it
              const x = (cx + 0.5) * 0.25;
              const z = (cz + 0.5) * 0.25;
              const housed = plan.modules.some(
                (p) =>
                  p.id === 'bulkhead' &&
                  bp.connectors.some(
                    (q) =>
                      q.kind === 'stairs' &&
                      x >= q.rect.minX &&
                      x <= q.rect.maxX &&
                      z >= q.rect.minZ &&
                      z <= q.rect.maxZ &&
                      p.x >= q.rect.minX &&
                      p.x <= q.rect.maxX &&
                      p.z >= q.rect.minZ &&
                      p.z <= q.rect.maxZ,
                  ),
              );
              if (!housed)
                missing.push(`${room.id}@${level} ${c}: the well opens to the sky (no head-house)`);
              continue;
            }
            const cover = (above.get(at) as Map<string, string[]>).get(c) ?? [];
            if (kind === 'void' || cover.length === 0)
              missing.push(`${room.id}@${level} ${c}: ${closure} -> nothing above`);
          }
      }
    }
    expect(missing.slice(0, 5), `${missing.length} open cells`).toEqual([]);
  });

  it('never lays two sheets on the same cell of a ceiling plane (they would z-fight)', () => {
    const doubles: string[] = [];
    for (const [level, m] of above)
      for (const [c, what] of m) {
        // the floor above and a flat roof of this level are never both there
        const sheets = what.filter((w) => w !== 'deck' || !what.includes('floor'));
        if (
          sheets.length > 1 &&
          !(sheets.length === 2 && sheets.includes('roofTile') && sheets.includes('deck'))
        )
          doubles.push(`L${level} ${c}: ${sheets.join(' + ')}`);
      }
    expect(doubles.slice(0, 5), `${doubles.length} doubled cells`).toEqual([]);
  });

  it('draws every ceiling piece with the roofs: hidden in the cutaway and the map, shown whole in first person', () => {
    const pieces = plan.modules.filter((m) => m.id === 'ceil' || m.id === 'roofSlab');
    for (const p of pieces) {
      expect(p.roof, `${p.id}@${p.level}`).toBe(true);
      expect(isShell({ cls: p.cls, cut: p.cut, id: p.id, roof: p.roof })).toBe(true);
      expect(p.y).toBeCloseTo(ceilingY(p.level), 6);
      expect(hasModule(p.key as string), p.key as string).toBe(true);
    }
    // the cutaway rule is the roofs' own: nothing of a roof group shows unless the whole house does
    expect(roofsVisible(0)).toBe(false);
    expect(roofsVisible('all')).toBe(true);
    // a pitched roof needs its panel; a flat one has its own underside
    const pitched = bp.roofs.some((r) => r.kind === 'gable' || r.kind === 'hip');
    expect(pieces.some((p) => p.id === 'ceil')).toBe(pitched);
  });

  it('hangs every pendant from a ceiling that exists above it, on a rod of at least 0.3 m, with its pool on the floor', () => {
    const pendants = plan.modules.filter((m) => /^pendant/.test(m.id) && m.dress);
    if (bp.style === 'castle') {
      // the castle hangs iron candle rings instead (castle/castlePlan.ts)
      expect(pendants.length).toBe(0);
      const rings = plan.lights.filter((q) => q.kind === 'chandelier');
      expect(rings.length).toBeGreaterThan(0);
      for (const l of rings) {
        expect(l.ceilingY).toBeCloseTo(ceilingY(l.level), 6);
        expect(l.rod).toBeGreaterThanOrEqual(MIN_ROD);
        const how = cp.closure
          .get(l.level)
          ?.get(key(Math.floor(l.x / 0.25), Math.floor(l.z / 0.25)));
        expect(
          ['slab', 'panel', 'annex', 'head'],
          `ring at ${l.x},${l.z} hangs from ${how}`,
        ).toContain(how);
      }
      return;
    }
    expect(pendants.length).toBeGreaterThan(0);
    const socketY = (id: string): number => {
      const def = JSON.parse(
        readFileSync(join(root, 'assets', 'architecture', 'interior', `${id}.def.json`), 'utf8'),
      ) as { sockets: { id: string; y: number }[] };
      return (def.sockets.find((s) => s.id === 'ceiling') as { y: number }).y;
    };
    for (const p of pendants) {
      // the canopy: the module's frame is the floor under the lamp, its ceiling socket at +3.0
      const canopy = p.y + socketY(p.id);
      expect(
        Math.abs(canopy - ceilingY(p.level)),
        `${p.id}@${p.level} canopy ${canopy}`,
      ).toBeLessThanOrEqual(0.02);
      const how = cp.closure.get(p.level)?.get(key(Math.floor(p.x / 0.25), Math.floor(p.z / 0.25)));
      expect(['slab', 'panel', 'annex'], `${p.id} at ${p.x},${p.z} hangs from ${how}`).toContain(
        how,
      );
    }
    for (const l of plan.lights.filter((q) => q.kind === 'pendant')) {
      expect(l.ceilingY).toBeCloseTo(ceilingY(l.level), 6);
      expect(l.rod).toBeGreaterThanOrEqual(MIN_ROD);
      // the point light hangs below the bulb: a light at the ceiling prints a hard disc on it
      expect(l.y).toBeLessThan((l.ceilingY as number) - MIN_ROD);
    }
    const pools = plan.modules.filter((m) => FLOOR_DECALS.has(m.key as string));
    for (const d of pools) {
      const lift = d.y - levelY(d.level);
      // a floor lamp may stand on a rug (the pool lifts with it); never above 5 cm, never under the
      // floor
      expect(lift, `${d.key}@${d.level}`).toBeGreaterThanOrEqual(0);
      expect(lift).toBeLessThanOrEqual(0.05);
      expect(d.dress).not.toBe('roof');
    }
  });

  it('keeps every chimney foot at or above the attic floor and honours the kit`s plant depth', () => {
    for (const c of plan.modules.filter((m) => m.id === 'chimney')) {
      const top = levelY(c.level) + CEILING_HEIGHT;
      expect(c.y, `chimney at ${c.x},${c.z}`).toBeGreaterThanOrEqual(top + CHIMNEY_FOOT - 1e-6);
      expect(c.dress).toBe('roof');
    }
  });
});

describe('the dressing rules', () => {
  it('rods: the bulb hangs at 2.2 m, the rod is what the ceiling leaves, never under 0.3 m', () => {
    expect(BULB_HEIGHT).toBe(2.2);
    expect(MIN_ROD).toBe(0.3);
    expect(pendantRod(3)).toBeCloseTo(0.8, 9);
    expect(pendantRod(2.3)).toBe(MIN_ROD);
  });

  it('the chimney sink depth is the kit def`s meta.plant.sink', () => {
    for (const set of ['cottage', 'house'] as const) {
      const def = JSON.parse(
        readFileSync(join(root, 'assets', 'architecture', set, 'chimney.def.json'), 'utf8'),
      ) as { meta: { plant: { sink: number } } };
      expect(CHIMNEY_SINK[set]).toBe(def.meta.plant.sink);
      expect(moduleInfo(`${set}/chimney`)).toBeDefined();
    }
    // sunk into the roof, but never below the attic floor
    expect(chimneyBase(3, 1.9, 1.2)).toBeCloseTo(3.7, 9);
    expect(chimneyBase(3, 0.4, 1.2)).toBeCloseTo(3 + CHIMNEY_FOOT, 9);
  });

  it('a decal lift is a few millimetres: the lamp pool is a floor sheet', () => {
    expect(DECAL_LIFT).toBeGreaterThan(0);
    expect(DECAL_LIFT).toBeLessThanOrEqual(0.05);
    for (const k of FLOOR_DECALS) expect(hasModule(k), k).toBe(true);
  });

  it('a pendant spot is under a ceiling, off the stairs, and as near the middle as it can be', () => {
    const bp = bps.house as Blueprint;
    const cp = ceilingPlan(bp);
    for (const level of [0, 1]) {
      const blocked = bp.connectors.filter((c) => c.levels.includes(level)).map((c) => c.rect);
      for (const room of roomsOf(bp, [], level)) {
        if (['yard', 'pool', 'terrace'].includes(room.kind)) continue;
        const spot = pendantSpot(cp, room.rect, level, blocked);
        if (!spot) continue;
        expect(spot.x).toBeGreaterThanOrEqual(room.rect.minX + 0.5 - 1e-6);
        expect(spot.x).toBeLessThanOrEqual(room.rect.maxX - 0.5 + 1e-6);
        for (const r of blocked)
          expect(
            spot.x > r.minX - 0.3 &&
              spot.x < r.maxX + 0.3 &&
              spot.z > r.minZ - 0.3 &&
              spot.z < r.maxZ + 0.3,
          ).toBe(false);
      }
    }
  });
});
