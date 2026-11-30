import { describe, expect, it } from 'vitest';
import { BufferGeometry } from 'three';
import { OUTDOOR_KINDS, roomsOf } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { rectsOverlap, type Rect } from '@shared/home/geometry';
import type { HomeLayout } from '@shared/home/layout';
import { PAINTINGS } from '../../interior/artAtlas';
import { dressInputs } from '../../interior/dressInputs.testutil';
import { CASTLE_PAINTINGS, dressRooms } from '../../interior/dressPlan';
import { catalogLookup } from '../../data/houseCatalog';
import { TERRAIN_Y } from '../moduleIndex';
import { buildPlan, floorKey, insideKey, planItems } from '../plan';
import { buildFixture } from './CastleFixtures';
import { castleGateSolids, castleQuads, castleSolids, castleWinches } from './castleCollision';
import {
  BEAM,
  MOAT,
  castleFootprint,
  castlePlan,
  freeSpans,
  freeTapestries,
  isCastle,
  tapestryWallPieces,
} from './castlePlan';
import { GATE_SECONDS, GateState } from './CastleSet';
import { PartList } from './geo';
import { moatEdges } from './Moat';

const bps = loadBlueprints();
const bp = bps.castle;
const plan = castlePlan(bp)!;

describe('the castle plan', () => {
  it('exists for the Castle only', () => {
    expect(isCastle(bp)).toBe(true);
    for (const t of ['cabin', 'estate', 'skyscraper'] as const)
      expect(castlePlan(bps[t])).toBeNull();
  });

  it('the moat rings the walls without touching them or the green, and lies inside the lot', () => {
    const fp = castleFootprint(bp);
    expect(fp).toEqual({ minX: 3, maxX: 37, minZ: 8.5, maxZ: 46.5 });
    const ground = roomsOf(bp, [], 0);
    for (const s of plan.moat.strips) {
      expect(s.minX).toBeGreaterThanOrEqual(0);
      expect(s.maxX).toBeLessThanOrEqual(40);
      expect(s.maxZ).toBeLessThanOrEqual(48);
      // no room stands in the water but the drawbridge
      for (const r of ground)
        if (r.id !== 'drawbridge') expect(rectsOverlap(s, r.rect), `${r.id}`).toBe(false);
    }
    expect(plan.moat.waterY).toBeCloseTo(TERRAIN_Y - MOAT.depth, 6);
    expect(plan.moat.floorY).toBeLessThan(plan.moat.waterY);
    // a closed ring: every edge of the channel is a bank (no open end)
    const edges = moatEdges(plan.moat.strips);
    expect(edges.length).toBe(8);
  });

  it('the drawbridge spans the front channel from the green to the gate, hinged in front of the gate wall', () => {
    const b = plan.bridge;
    const front = plan.moat.strips[0]!;
    expect(b.zOuter).toBeLessThanOrEqual(front.minZ);
    expect(b.zHinge).toBeGreaterThan(front.maxZ);
    expect(b.zHinge).toBeLessThan(9.5); // the gate wall's line
    expect(b.x0).toBeLessThan(plan.portcullis.x0);
    expect(b.x1).toBeGreaterThan(plan.portcullis.x1);
    // raised, the deck stands up against the gatehouse and covers the arch
    expect(b.zHinge - b.zOuter).toBeGreaterThan(plan.portcullis.y1);
    expect(plan.portcullis.lift).toBeGreaterThan(plan.portcullis.y1 - 0.2);
    expect(b.anchors).toHaveLength(2);
  });

  it('spires stand on the two flat-roofed back towers, flags on the open tower tops and the lookout', () => {
    expect(plan.spires).toHaveLength(2);
    for (const s of plan.spires) expect(s.r).toBeGreaterThan(5);
    const lookout = plan.flags.find((f) => f.level === 7);
    expect(lookout).toBeDefined();
    expect(lookout!.h).toBeGreaterThan(5);
    expect(plan.flags.filter((f) => f.level === 5)).toHaveLength(2);
  });

  it('torches at the gate and round the courtyard and chandeliers in the hall join the house lights; the plan carries them', () => {
    expect(plan.torches.length).toBeGreaterThanOrEqual(8);
    expect(plan.chandeliers.filter((c) => c.level === 0).length).toBeGreaterThanOrEqual(3);
    const houseLights = buildPlan({
      blueprint: bp,
      layout: { schema: 2, tier: 'castle', expansions: [], revision: 0, rooms: [] },
      catalog: () => undefined,
    }).lights;
    expect(houseLights.filter((l) => l.kind === 'chandelier')).toHaveLength(
      plan.chandeliers.length,
    );
    expect(houseLights.filter((l) => l.kind === 'lantern').length).toBeGreaterThanOrEqual(
      plan.torches.length,
    );
    // no torch hangs inside a room (the courtyard ones are outside the walls)
    for (const t of plan.torches.filter((x) => Math.abs(x.y - 2.2) < 1e-6 && x.level === 0)) {
      const inside = roomsOf(bp, [], 0).some(
        (r) =>
          !OUTDOOR_KINDS.includes(r.kind) &&
          t.x > r.rect.minX + 0.2 &&
          t.x < r.rect.maxX - 0.2 &&
          t.z > r.rect.minZ + 0.2 &&
          t.z < r.rect.maxZ - 0.2,
      );
      expect(inside, `${t.x},${t.z}`).toBe(false);
    }
  });

  it('tapestries hang on free wall: behind the throne and between the windows of the great hall', () => {
    expect(plan.tapestries.length).toBeGreaterThanOrEqual(3);
    const hall = roomsOf(bp).find((r) => r.id === 'hall')!;
    const spans = freeSpans(bp, hall, 'W');
    expect(spans.length).toBeGreaterThan(0);
    const inHall = (x: { x: number; z: number }): boolean =>
      x.x >= hall.rect.minX - 0.5 &&
      x.x <= hall.rect.maxX + 0.5 &&
      x.z >= hall.rect.minZ &&
      x.z <= hall.rect.maxZ;
    for (const t of plan.tapestries.filter((x) => x.level === 0 && x.yaw === 90 && inHall(x))) {
      expect(spans.some(([a, b]) => t.z - t.w / 2 >= a - 1e-6 && t.z + t.w / 2 <= b + 1e-6)).toBe(
        true,
      );
    }
  });
});

describe('the tapestries and the furniture', () => {
  const layout: HomeLayout = {
    schema: 2,
    tier: 'castle',
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: bp.starter
        .filter((e) => e.roomId === r.id)
        .map(({ key, itemId, roomId, x, z, rot }) => ({
          uid: key,
          itemId,
          roomId,
          x,
          z,
          rot,
          variant: null,
        })),
    })),
  };

  it('the castle comes furnished with every tapestry on free wall', () => {
    const items = planItems(bp, layout, catalogLookup, []);
    expect(freeTapestries(plan.tapestries, items)).toEqual(plan.tapestries);
  });

  it('a picture hung over one, or a bookcase stood before it, takes it down', () => {
    const t = plan.tapestries.find((x) => x.level === 0 && x.yaw === 90)!;
    for (const id of ['bookcaseOpen', 'frameWide']) {
      const cat = catalogLookup(id)!;
      expect(cat, id).toBeTruthy();
      const item = {
        uid: 'u',
        itemId: id,
        roomId: 'hall',
        x: t.x + 0.3,
        z: t.z,
        rot: 90 as const,
        variant: null,
      };
      expect(freeTapestries([t], [{ item, cat, level: 0 }])).toEqual([]);
      expect(freeTapestries([t], [{ item, cat, level: 1 }])).toEqual([t]);
    }
  });
});

describe('the castle rooms have their own interior', () => {
  const housePlan = buildPlan({
    blueprint: bp,
    layout: { schema: 2, tier: 'castle', expansions: [], revision: 0, rooms: [] },
    catalog: () => undefined,
  });
  const keys = new Set(housePlan.modules.map((m) => m.key));

  it('limewash-over-stone partitions with oak-lintel doors and round arches, flagstones where the floor is stone', () => {
    expect([...keys].some((k) => k.startsWith('castle/iwall'))).toBe(true);
    expect(keys.has('castle/id100')).toBe(true);
    expect([...keys].some((k) => k.startsWith('castle/fStone'))).toBe(true);
    // none of the regular house's painted partitions, door frames or tiles
    expect([...keys].some((k) => /^interior\/(wall|d100|d200|a100|a200|fTile)/.test(k))).toBe(
      false,
    );
    expect(insideKey('castle', 'wall1')).toBe('castle/iwall1');
    expect(insideKey('estate', 'wall1')).toBe('interior/wall1');
    expect(floorKey('castle', 'fTile', '1')).toBe('castle/fStone1');
    expect(floorKey('castle', 'fWood', '1')).toBe('interior/fWood1');
  });

  it('timber beams cross every indoor room the short way, at the ceiling, never over a stair well', () => {
    const indoor = bp.floors.flatMap((f) =>
      f.rooms.filter((r) => !OUTDOOR_KINDS.includes(r.kind)).map((r) => ({ r, level: f.level })),
    );
    expect(plan.beams.length).toBeGreaterThan(indoor.length * 2);
    for (const b of plan.beams) {
      expect(b.y + BEAM.depth / 2).toBeCloseTo(b.level * 3.2 + 3.0, 6);
      for (const c of bp.connectors.filter(
        (k) => k.levels.includes(b.level) && k.levels.includes(b.level + 1),
      )) {
        const r: Rect = {
          minX: b.x - b.sx / 2,
          maxX: b.x + b.sx / 2,
          minZ: b.z - b.sz / 2,
          maxZ: b.z + b.sz / 2,
        };
        expect(rectsOverlap(r, c.rect), `${c.id} L${b.level}`).toBe(false);
      }
    }
    const hall = roomsOf(bp).find((r) => r.id === 'hall')!;
    const hallBeams = plan.beams.filter(
      (b) => b.level === 0 && b.x === (hall.rect.minX + hall.rect.maxX) / 2,
    );
    expect(hallBeams.length).toBeGreaterThanOrEqual(10);
    for (const b of hallBeams) expect(b.sx).toBe(hall.rect.maxX - hall.rect.minX);
  });

  it('the starter furnishes with period pieces: settees, cushioned chairs, timber tables, no modern lounge furniture', () => {
    // (but the rooms whose set moves in whole from the Estate: scripts/house/tiers.mjs,
    // KEEPS_ITS_SET)
    const sets = new Set(['playroom', 'cinema', 'arcade', 'musicroom']);
    const ids = new Set(bp.starter.filter((s) => !sets.has(s.roomId)).map((s) => s.itemId));
    for (const modern of [
      'loungeSofa',
      'loungeSofaLong',
      'loungeDesignSofa',
      'loungeDesignSofaCorner',
      'loungeChair',
      'loungeChairRelax',
      'eggChair',
      'chairModernCushion',
      'tableCoffeeGlass',
    ])
      expect(ids.has(modern), modern).toBe(false);
    expect(ids.has('chesterfieldSofa')).toBe(true);
    // the walls are limewash: none of the house's butter yellow or lilac
    for (const f of bp.floors)
      for (const r of f.rooms) expect(['wallButter', 'wallLilac']).not.toContain(r.wallMat);
  });
});

describe('the gate', () => {
  it('starts open, takes GATE_SECONDS to rise and as long to fall, and is solid whenever it is not fully open', () => {
    const g = new GateState();
    expect(g.open).toBe(1);
    expect(g.solid).toBe(false);
    expect(g.toggle()).toBe('raising');
    expect(g.solid).toBe(true);
    g.step(GATE_SECONDS / 2);
    expect(g.open).toBeCloseTo(0.5, 6);
    expect(g.bridgeAngle).toBeGreaterThan(0.5);
    g.step(GATE_SECONDS);
    expect(g.open).toBe(0);
    expect(g.bridgeAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(g.portcullisUp).toBe(0);
    expect(g.moving).toBe(false);
    // reversing mid-way
    expect(g.toggle()).toBe('lowering');
    g.step(GATE_SECONDS / 4);
    expect(g.solid).toBe(true);
    expect(g.toggle()).toBe('raising');
    g.step(GATE_SECONDS);
    expect(g.open).toBe(0);
    g.toggle();
    g.step(GATE_SECONDS * 2);
    expect(g.open).toBe(1);
    expect(g.solid).toBe(false);
    expect(g.bridgeAngle).toBe(0);
  });

  it('collision: the banks and rails are always solid, the gate boxes have stable ids, the deck is ground, the winches are on level 0', () => {
    const f = { x: 100, z: -40, yaw: Math.PI };
    const solids = castleSolids(plan, f);
    expect(solids.length).toBe(plan.solids.length);
    expect(solids.filter((s) => s.tag === 'fence').length).toBeGreaterThanOrEqual(12);
    const gate = castleGateSolids(plan, f);
    expect(gate.map((g) => g.id)).toEqual(['castle-gate:0', 'castle-gate:1', 'castle-gate:2']);
    const q = castleQuads(plan, f)[0]!;
    expect(q.y).toBeCloseTo(plan.bridge.y, 6);
    // the lot turned half round: the deck's world rect is the mirror of its lot rect about the
    // origin
    expect(q.maxX).toBeCloseTo(100 - plan.bridge.x0, 6);
    expect(castleWinches(plan, f, 0)).toHaveLength(2);
    expect(castleWinches(plan, f, 1)).toHaveLength(0);
  });

  it('nobody walks across the water: every bank solid is tall enough and the front banks leave exactly the bridge open', () => {
    const banks = plan.solids.filter((s) => s.what.startsWith('moat bank'));
    for (const b of banks) expect(b.y1 - TERRAIN_Y).toBeGreaterThan(1);
    const front = banks.filter((s) => s.what.includes('front'));
    const gap: Rect = {
      minX: plan.bridge.x0 + 0.01,
      maxX: plan.bridge.x1 - 0.01,
      minZ: 5,
      maxZ: 9,
    };
    for (const b of front) expect(rectsOverlap(b.rect, gap)).toBe(false);
  });
});

describe('the fixtures draw', () => {
  it('every fixture adds geometry, the fireplaces, the hearth and the altar have flames', () => {
    for (const f of bp.fixtures ?? []) {
      const p = new PartList();
      const flames = buildFixture(p, f, 0);
      const g = p.merge();
      expect(g, f.id).toBeInstanceOf(BufferGeometry);
      expect(g!.getAttribute('color')).toBeDefined();
      if (['fireplace', 'hearth', 'altar'].includes(f.kind))
        expect(flames.length, f.id).toBeGreaterThan(0);
      // the pieces stay near their rect (nothing flies off into another room)
      g!.computeBoundingBox();
      const bb = g!.boundingBox!;
      expect(bb.min.x).toBeGreaterThan(f.rect.minX - 1.2);
      expect(bb.max.x).toBeLessThan(f.rect.maxX + 1.2);
      expect(bb.min.z).toBeGreaterThan(f.rect.minZ - 1.2);
      expect(bb.max.z).toBeLessThan(f.rect.maxZ + 1.2);
      g!.dispose();
    }
  });
});

describe('the castle and the interior dressing', () => {
  it('every tapestry is a wall piece of the room it faces into, and the castle hangs only landscapes and still lifes', () => {
    const pieces = tapestryWallPieces(bp, plan);
    expect(pieces).toHaveLength(plan.tapestries.length);
    expect(pieces.filter((p) => p.roomId === 'hall').length).toBeGreaterThanOrEqual(3);
    for (const p of pieces) {
      const room = roomsOf(bp, [], p.level).find((r) => r.id === p.roomId)!;
      expect(OUTDOOR_KINDS.includes(room.kind)).toBe(false);
    }
    const { rooms, items, openings, blocks } = dressInputs('castle');
    const art = dressRooms(rooms, items, openings, blocks).filter((d) => d.kind === 'art');
    expect(art.length).toBeGreaterThan(10);
    for (const a of art) expect(CASTLE_PAINTINGS).toContain((a.variant ?? 0) % PAINTINGS);
  });
});
