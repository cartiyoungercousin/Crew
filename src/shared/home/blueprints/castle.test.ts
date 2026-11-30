import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { DOOR_MODULES } from '../../house/moduleTable';
import {
  OUTDOOR_KINDS,
  TIER_IDS,
  TIER_STYLE,
  connectorBlockRects,
  doorClearanceRects,
  doorsOf,
  entryClearance,
  fixturesAt,
  levelsOf,
  roomsOf,
  tierRank,
  tierUnlocked,
  validateBlueprint,
  type Blueprint,
} from '../blueprint';
import { TIER_CAPACITY, houseCapacity } from '../capacity';
import { seatsOf, type CatalogItem } from '../catalog';
import { rectArea, rectContains, rectsOverlap, type Rect } from '../geometry';
import { checkPlacement, itemFootprint, type PlacedItem } from '../layout';
import { migrateLayout, placementContextFor } from '../migrate';
import { PACE } from '../ranks';
import { checkStackReachability } from '../../nav/multiFloor';
import { loadBlueprints } from './index';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const castle = bps.castle;
const estate = bps.estate;

const placed = (bp: Blueprint): PlacedItem[] =>
  bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: null,
  }));
const indoor = (bp: Blueprint) => roomsOf(bp).filter((r) => !OUTDOOR_KINDS.includes(r.kind));
const indoorArea = (bp: Blueprint): number => indoor(bp).reduce((n, r) => n + rectArea(r.rect), 0);
const levelOfRoom = (bp: Blueprint, id: string): number =>
  bp.floors.find((f) => f.rooms.some((r) => r.id === id))!.level;
const room = (id: string) => roomsOf(castle).find((r) => r.id === id)!;

describe('Highmoor Castle on the ladder', () => {
  it('is the last tier, above the Estate, built from its own stone facade set', () => {
    expect(TIER_IDS.at(-1)).toBe('castle');
    expect(tierRank('castle')).toBe(tierRank('estate') + 1);
    expect(castle.name).toBe('Highmoor Castle');
    expect(castle.style).toBe('castle');
    expect(TIER_STYLE.castle).toBe('castle');
    expect(tierUnlocked('castle', 'estate')).toBe(true);
    expect(tierUnlocked('estate', 'castle')).toBe(false);
  });

  it('costs 160,000: more than twice the Estate, the long goal after it (a heavy owner works for it for months, a regular one about a year more)', () => {
    expect(castle.price).toBe(160_000);
    expect(castle.price).toBeGreaterThanOrEqual(2 * estate.price);
    // the step itself: about 400 days of regular earning, under half a year for a heavy user
    expect(castle.price / PACE.regular).toBeGreaterThan(300);
    expect(castle.price / PACE.heavy).toBeLessThan(180);
    // the whole climb from the Cabin stays under two years for a regular user and under a year for
    // a heavy one
    const climb = TIER_IDS.reduce((n, t) => n + bps[t].price, 0);
    expect(climb).toBe(283_900);
    expect(climb / PACE.regular).toBeLessThan(730);
    expect(climb / PACE.heavy).toBeLessThan(365);
  });

  it('holds the most agents comfortably (72), and a bought room still adds two', () => {
    expect(TIER_CAPACITY.castle).toBe(72);
    expect(TIER_CAPACITY.castle).toBeGreaterThan(TIER_CAPACITY.estate);
    expect(houseCapacity('castle', 1)).toBe(74);
  });

  it('validates against the shipped catalog', () => {
    const r = validateBlueprint(JSON.parse(JSON.stringify(castle)), {
      seatsOf: (id) => seatsOf(lookup(id)),
      knownItem: (id) => byId.has(id),
    });
    expect(r.ok ? [] : r.issues).toEqual([]);
  });
});

describe('the biggest home', () => {
  it('has far more floor area, rooms, levels and work seats than the Estate', () => {
    expect(indoorArea(castle)).toBeGreaterThan(indoorArea(estate) * 1.5);
    expect(indoor(castle).length).toBeGreaterThan(indoor(estate).length + 10);
    expect(levelsOf(castle)).toEqual([-1, 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(castle.workSeats).toBeGreaterThan(estate.workSeats * 1.8);
  });

  it('has the castle rooms: gate passage, great hall, library tower, solar, chapel, dungeon, wall-walks and the lookout', () => {
    for (const [id, level] of [
      ['gatehall', 0],
      ['drawbridge', 0],
      ['hall', 0],
      ['kitchen', 0],
      ['garage', 0],
      ['library', 1],
      ['living', 1],
      ['suite', 2],
      ['chapel', 2],
      ['cinema', -1],
      ['gameroom', -1],
      ['wine', -1],
      ['wterrace', 4],
      ['eterrace', 4],
      ['lookout', 7],
    ] as const) {
      expect(levelOfRoom(castle, id), id).toBe(level);
    }
    expect(room('hall').name).toBe('Great hall');
    expect(room('cinema').name).toBe('Dungeon cinema');
    // the great hall is the biggest room in the game
    const biggest = Math.max(
      ...TIER_IDS.flatMap((t) => indoor(bps[t]).map((r) => rectArea(r.rect))),
    );
    expect(rectArea(room('hall').rect)).toBe(biggest);
    // the lookout is the highest floor of any tier but the Skyscraper's
    for (const t of TIER_IDS.filter((x) => x !== 'skyscraper' && x !== 'castle'))
      expect(Math.max(...levelsOf(bps[t]))).toBeLessThan(levelOfRoom(castle, 'lookout'));
  });

  it('the wall-walk goes all the way round on level 4: the terraces and tower rooms join up door to door', () => {
    const l4 = roomsOf(castle, [], 4);
    const doors = doorsOf(castle, [], 4);
    const seen = new Set(['wterrace']);
    const queue = ['wterrace'];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const d of doors) {
        const other = d.rooms[0] === cur ? d.rooms[1] : d.rooms[1] === cur ? d.rooms[0] : null;
        if (other && !seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    expect([...seen].sort()).toEqual(l4.map((r) => r.id).sort());
  });
});

describe('the upgrade from the Estate', () => {
  it('every room an Estate owner has furnished is here, at the same width and depth or larger', () => {
    const next = new Map(roomsOf(castle).map((r) => [r.id, r]));
    for (const r of indoor(estate)) {
      if (!estate.starter.some((s) => s.roomId === r.id)) continue;
      const n = next.get(r.id);
      expect(n, r.id).toBeDefined();
      expect(n!.rect.maxX - n!.rect.minX, `${r.id} width`).toBeGreaterThanOrEqual(
        r.rect.maxX - r.rect.minX,
      );
      expect(n!.rect.maxZ - n!.rect.minZ, `${r.id} depth`).toBeGreaterThanOrEqual(
        r.rect.maxZ - r.rect.minZ,
      );
    }
    for (const r of roomsOf(estate).filter((x) => OUTDOOR_KINDS.includes(x.kind)))
      expect(next.has(r.id), r.id).toBe(true);
  });

  it("an Estate's starter furniture all carries over: nothing to the inventory, every piece in its room, valid and reachable", () => {
    const from = {
      schema: 2 as const,
      tier: 'estate' as const,
      expansions: [],
      revision: 0,
      rooms: roomsOf(estate).map((r) => ({
        roomId: r.id,
        floorMat: null,
        wallMat: null,
        items: placed(estate).filter((p) => p.roomId === r.id),
      })),
    };
    const m = migrateLayout(from, estate, castle, lookup);
    expect(m.inventory).toEqual([]);
    const kept = m.layout.rooms.flatMap((r) => r.items);
    expect(kept).toHaveLength(estate.starter.length);
    const reach = checkStackReachability(castle, [], m.layout, lookup);
    expect(reach.ok ? 'ok' : JSON.stringify(reach.unreachable.slice(0, 2))).toBe('ok');
  });

  it('dresses the rooms it makes grander (refurnish): the great hall, the kitchen, the library, the coach house, the grounds', () => {
    expect(castle.refurnish).toEqual(
      expect.arrayContaining(['hall', 'kitchen', 'library', 'garage', 'yard', 'pool', 'frontyard']),
    );
    const hall = castle.starter.filter((s) => s.roomId === 'hall').map((s) => s.itemId);
    expect(hall.filter((i) => i === 'refectoryTable')).toHaveLength(3); // one long board of three
  });
});

describe('the coach house', () => {
  it('has four bays behind four carriage doors on the courtyard, and every car in the catalog parks in each one', () => {
    const g = castle.garage!;
    expect(g.roomId).toBe('garage');
    expect(g.bays).toHaveLength(4);
    const doors = doorsOf(castle, [], 0).filter((d) => d.module === 'g300');
    expect(doors).toHaveLength(4);
    for (const bay of g.bays) {
      const mid = (bay.minX + bay.maxX) / 2;
      expect(doors.some((d) => Math.abs(d.center - mid) <= DOOR_MODULES.g300.width / 2 - 0.5)).toBe(
        true,
      );
    }
    const all = placed(castle);
    const ctx = placementContextFor(castle, [], lookup);
    const cars = items.filter((i) => i.category === 'car');
    expect(cars.length).toBeGreaterThan(0);
    for (const bay of g.bays) {
      for (const it of all.filter((p) => p.roomId === 'garage')) {
        const fp = itemFootprint(it, lookup(it.itemId));
        if (fp) expect(rectsOverlap(fp, bay), `${it.uid} in a bay`).toBe(false);
      }
      for (const car of cars) {
        const parked: PlacedItem = {
          uid: `park-${car.id}`,
          itemId: car.id,
          roomId: 'garage',
          x: Math.round(((bay.minX + bay.maxX) / 2) * 4) / 4,
          z: Math.round(((bay.minZ + bay.maxZ) / 2) * 4) / 4,
          rot: 0,
          variant: null,
        };
        const r = checkPlacement(parked, all, ctx);
        expect(r.ok ? 'ok' : JSON.stringify(r.problems), `${car.id} in bay ${bay.minX}`).toBe('ok');
        expect(rectContains(bay, itemFootprint(parked, car)!)).toBe(true);
      }
    }
    // cobbles in front of every carriage door
    const cobbles = placed(castle).filter((p) => p.itemId === 'driveway' && p.roomId === 'yard');
    for (const d of doors)
      expect(
        cobbles.some((p) => Math.abs(p.x - d.center) < 0.5),
        d.id,
      ).toBe(true);
  });
});

describe('the fixtures', () => {
  it('the great fireplace, the throne, the kitchen hearth, the well, the butts and the rest stand in their rooms, clear of every door and stair', () => {
    const kinds: Record<string, number> = {};
    for (const f of castle.fixtures ?? []) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
    expect(kinds).toEqual({
      altar: 1,
      anvil: 1,
      barrels: 5,
      bath: 1,
      butts: 2,
      coppers: 1,
      dummy: 3,
      fireplace: 2,
      forge: 1,
      grindstone: 1,
      hearth: 1,
      still: 2,
      throne: 1,
      toolrack: 1,
      trough: 1,
      well: 1,
    });
    // the smithy is a smithy: the forge, the anvil, the quench and the tools stand in it
    const smithy = room('workshop').rect;
    for (const kind of ['forge', 'anvil', 'trough', 'grindstone', 'toolrack'])
      expect(
        castle.fixtures!.some((f) => f.kind === kind && rectContains(smithy, f.rect)),
        kind,
      ).toBe(true);
    for (const f of castle.fixtures ?? []) {
      const host = roomsOf(castle, [], f.level).find((r) => rectContains(r.rect, f.rect));
      expect(host, f.id).toBeDefined();
      for (const d of doorsOf(castle, [], f.level))
        if (levelOfRoom(castle, d.rooms[0]) === f.level)
          for (const z of doorClearanceRects(d))
            expect(rectsOverlap(z, f.rect), `${f.id} / ${d.id}`).toBe(false);
      for (const c of castle.connectors)
        for (const z of connectorBlockRects(c, f.level))
          expect(rectsOverlap(z, f.rect), `${f.id} / ${c.id}`).toBe(false);
    }
    expect(room('hall').rect).toSatisfy((r: Rect) =>
      fixturesAt(castle, 0).some((f) => f.kind === 'throne' && rectContains(r, f.rect)),
    );
  });

  it('nothing the house places stands on a fixture, and the placement rules refuse a piece on one', () => {
    const all = placed(castle);
    for (const f of castle.fixtures ?? [])
      for (const it of all.filter((p) => levelOfRoom(castle, p.roomId) === f.level)) {
        const fp = itemFootprint(it, lookup(it.itemId));
        if (fp && lookup(it.itemId)?.placeOn === 'floor')
          expect(rectsOverlap(fp, f.rect), `${it.uid} on ${f.id}`).toBe(false);
      }
    const well = castle.fixtures!.find((f) => f.kind === 'well')!;
    const ctx = placementContextFor(castle, [], lookup);
    const bench: PlacedItem = {
      uid: 'b',
      itemId: 'parkBench',
      roomId: 'yard',
      x: (well.rect.minX + well.rect.maxX) / 2,
      z: (well.rect.minZ + well.rect.maxZ) / 2,
      rot: 0,
      variant: null,
    };
    const r = checkPlacement(bench, [], ctx);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.code === 'blocks_fixture')).toBe(true);
  });
});

describe('castle geometry', () => {
  it('turret stairs climb the SW and SE towers from the cellars to their tops, the NW tower to its roof room, the Great Tower to the lookout', () => {
    const stack = (prefix: string) =>
      castle.connectors.filter((c) => c.id.startsWith(prefix)).flatMap((c) => c.levels);
    expect([...new Set(stack('sw-stair'))]).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    expect([...new Set(stack('se-stair'))]).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    expect([...new Set(stack('nw-stair'))]).toEqual([-1, 0, 1, 2, 3, 4]);
    expect([...new Set(stack('gt-stair'))]).toEqual([3, 4, 5, 6, 7]);
    for (const c of castle.connectors) {
      // one footprint per stack, inside its host on both floors, landing included
      for (const level of c.levels) {
        const host = roomsOf(castle, [], level).find((r) => rectContains(r.rect, c.rect));
        expect(host, `${c.id} L${level}`).toBeDefined();
        for (const e of c.entries.filter((x) => x.level === level))
          expect(rectContains(host!.rect, entryClearance(c, e)), `${c.id} landing L${level}`).toBe(
            true,
          );
      }
    }
  });

  it('nothing stands in a door clearance, on a stair or on its landing', () => {
    for (const it of placed(castle)) {
      const fp = itemFootprint(it, lookup(it.itemId));
      if (!fp) continue;
      const level = levelOfRoom(castle, it.roomId);
      for (const d of doorsOf(castle, [], level))
        for (const r of doorClearanceRects(d))
          expect(rectsOverlap(fp, r), `${it.uid} in door ${d.id}`).toBe(false);
      for (const c of castle.connectors)
        for (const r of connectorBlockRects(c, level))
          expect(rectsOverlap(fp, r), `${it.uid} on ${c.id}`).toBe(false);
    }
  });

  it('every door sits on a wall its rooms share, with room for its clearance on the room side', () => {
    for (const level of levelsOf(castle)) {
      const rooms = roomsOf(castle, [], level);
      for (const d of doorsOf(castle, [], level)) {
        const a = rooms.find((r) => r.id === d.rooms[0])!;
        const side = doorClearanceRects(d).find((r) => rectsOverlap(r, a.rect))!;
        expect(rectContains(a.rect, side), d.id).toBe(true);
      }
    }
  });

  it('the gate is behind the moat: the drawbridge joins the green to the gate passage, the passage to the courtyard', () => {
    const doors = doorsOf(castle, [], 0);
    const front = doors.find((d) => d.id === 'front')!;
    expect(front.rooms).toEqual(['gatehall', 'drawbridge']);
    expect(front.module).toBe('a200');
    expect(doors.some((d) => d.rooms.includes('drawbridge') && d.rooms.includes('frontyard'))).toBe(
      true,
    );
    expect(doors.some((d) => d.rooms.includes('gatehall') && d.rooms.includes('pool'))).toBe(true);
    expect(castle.entrance.roomId).toBe('gatehall');
    // the towers and the gatehouse stand back from the green: the moat runs between
    const front0 = Math.min(
      ...indoor(castle)
        .filter((r) => levelOfRoom(castle, r.id) === 0)
        .map((r) => r.rect.minZ),
    );
    expect(front0).toBeGreaterThanOrEqual(8.5);
    expect(room('frontyard').rect.maxZ).toBe(6);
  });
});
