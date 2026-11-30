import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { CONNECTOR_MODULES, DOOR_MODULES } from '../../house/moduleTable';
import {
  OUTDOOR_KINDS,
  STARTER_TIER,
  TIER_IDS,
  TIER_STYLE,
  connectorBlockRects,
  doorClearanceRects,
  doorsOf,
  entryClearance,
  levelsOf,
  roomsOf,
  tierRank,
  tierUnlocked,
  type Blueprint,
  type TierId,
} from '../blueprint';
import { TIER_CAPACITY } from '../capacity';
import { seatsOf, type CatalogItem } from '../catalog';
import { rectArea, rectContains, rectsOverlap, type Rect } from '../geometry';
import { checkPlacement, itemFootprint, type PlacedItem } from '../layout';
import { placementContextFor } from '../migrate';
import { PACE } from '../ranks';
import { loadBlueprints } from './index';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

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
const indoorArea = (bp: Blueprint): number =>
  roomsOf(bp)
    .filter((r) => !OUTDOOR_KINDS.includes(r.kind))
    .reduce((n, r) => n + rectArea(r.rect), 0);
const indoorRooms = (bp: Blueprint): number =>
  roomsOf(bp).filter((r) => !OUTDOOR_KINDS.includes(r.kind) && !/^shell\d/.test(r.id)).length;
const groundsArea = (bp: Blueprint): number =>
  roomsOf(bp)
    .filter((r) => OUTDOOR_KINDS.includes(r.kind) && r.id !== 'frontyard')
    .reduce((n, r) => n + rectArea(r.rect), 0);
const levelOfRoom = (bp: Blueprint, roomId: string): number =>
  bp.floors.find((f) => f.rooms.some((r) => r.id === roomId))!.level;

describe('the tier ladder after the expansion', () => {
  it('runs Cabin, Cottage, Family House, Villa, Tower, Skyscraper, Estate, Castle, with rising prices', () => {
    expect([...TIER_IDS]).toEqual([
      'cabin',
      'cottage',
      'house',
      'villa',
      'tower',
      'skyscraper',
      'estate',
      'castle',
    ]);
    const prices = TIER_IDS.map((t) => bps[t].price);
    for (let i = 1; i < prices.length; i++) expect(prices[i]!).toBeGreaterThan(prices[i - 1]!);
    expect(bps.cabin.name).toBe('Garden Cabin');
    expect(bps.estate.name).toBe('Grand Estate');
  });

  it('a new home starts in the Cabin, which costs nothing; the Cottage is the first purchase, about a day of work', () => {
    expect(STARTER_TIER).toBe('cabin');
    expect(bps.cabin.price).toBe(0);
    expect(bps.cottage.price).toBeGreaterThan(0);
    expect(bps.cottage.price).toBeLessThanOrEqual(PACE.regular);
  });

  it('the Estate is a long-term goal that is still reachable: the climb to it is under a year for a regular owner', () => {
    const climb = TIER_IDS.slice(0, tierRank('estate') + 1).reduce((n, t) => n + bps[t].price, 0);
    expect(bps.estate.price).toBeGreaterThanOrEqual(2 * bps.skyscraper.price);
    expect(climb / PACE.regular).toBeLessThan(365);
    expect(climb / PACE.heavy).toBeGreaterThan(90); // a heavy user still works for it for months
  });

  it('the Cabin sells the everyday catalog: Cottage items are open from the first home, the rest still unlock in order', () => {
    expect(tierUnlocked('cabin', 'cottage')).toBe(true);
    expect(tierUnlocked('cabin', 'house')).toBe(false);
    expect(tierUnlocked('estate', 'skyscraper')).toBe(true);
    expect(tierUnlocked('skyscraper', 'estate')).toBe(false);
  });

  it('the new tiers reuse a facade set: the Cabin the Cottage kit, the Estate the Villa kit', () => {
    expect(bps.cabin.style).toBe(TIER_STYLE.cabin);
    expect(bps.cabin.style).toBe('cottage');
    expect(bps.estate.style).toBe('villa');
  });

  it('capacity grows with the ladder, from 4 in the Cabin to 56 in the Estate', () => {
    expect(TIER_CAPACITY.cabin).toBeLessThan(TIER_CAPACITY.cottage);
    expect(TIER_CAPACITY.estate).toBeGreaterThan(TIER_CAPACITY.skyscraper);
  });
});

describe('the Garden Cabin', () => {
  it('is smaller than the Cottage, one storey, still seats 8 and has a sofa, a stove-side kitchen and a garden fire pit', () => {
    expect(indoorArea(bps.cabin)).toBeLessThan(indoorArea(bps.cottage));
    expect(levelsOf(bps.cabin)).toEqual([0]);
    expect(bps.cabin.workSeats).toBeGreaterThanOrEqual(8);
    const ids = bps.cabin.starter.map((s) => s.itemId);
    expect(ids).toContain('loungeSofa');
    expect(ids).toContain('kitchenStove');
    expect(ids).toContain('firePit');
    expect(ids).toContain('basketballHoop');
  });

  it('its rooms are exactly where the Cottage has them, so the first upgrade moves nothing', () => {
    for (const r of roomsOf(bps.cabin)) {
      if (OUTDOOR_KINDS.includes(r.kind)) continue;
      const next = roomsOf(bps.cottage).find((x) => x.id === r.id);
      expect(next?.rect, r.id).toEqual(r.rect);
    }
  });
});

describe('the Grand Estate', () => {
  const sky = bps.skyscraper;
  const est = bps.estate;

  it('is clearly bigger than the Skyscraper: more floor area, more rooms and more grounds', () => {
    expect(indoorArea(est)).toBeGreaterThan(indoorArea(sky) * 1.05);
    // and against the Skyscraper's fitted floors alone (its five shell floors are bare halls) it is
    // twice the house
    const skyFitted = roomsOf(sky)
      .filter((r) => !OUTDOOR_KINDS.includes(r.kind) && !/^shell\d/.test(r.id))
      .reduce((n, r) => n + rectArea(r.rect), 0);
    expect(indoorArea(est)).toBeGreaterThan(skyFitted * 1.8);
    expect(indoorRooms(est)).toBeGreaterThan(indoorRooms(sky) + 8);
    expect(groundsArea(est)).toBeGreaterThan(groundsArea(sky));
    expect(est.workSeats).toBeGreaterThan(sky.workSeats);
  });

  it('has the standout rooms: grand hall, four-car garage, orangery, pool house, spa, wine cellar, observatory and a helipad', () => {
    const named = new Map(roomsOf(est).map((r) => [r.id, r]));
    for (const id of [
      'hall',
      'garage',
      'orangery',
      'poolhouse',
      'spa',
      'wine',
      'cinema',
      'suite',
      'dressing',
      'observatory',
      'helipad',
      'rooftop',
    ])
      expect(named.has(id), id).toBe(true);
    expect(named.get('hall')!.name).toBe('Grand hall');
    expect(named.get('observatory')!.rect).toEqual(named.get('hall')!.rect); // on top of the core
    expect(levelOfRoom(est, 'observatory')).toBe(3);
    expect(named.get('helipad')!.kind).toBe('terrace');
    // the helipad itself is open: only the corner planters stand on it
    const pad = named.get('helipad')!.rect;
    const centre: Rect = {
      minX: pad.minX + 3,
      maxX: pad.maxX - 3,
      minZ: pad.minZ + 3,
      maxZ: pad.maxZ - 3,
    };
    for (const it of placed(est).filter((p) => p.roomId === 'helipad')) {
      const fp = itemFootprint(it, lookup(it.itemId));
      if (fp) expect(rectsOverlap(fp, centre), it.uid).toBe(false);
    }
  });

  it('has a four-car garage: a roll-up door in line with every bay, every bay clear and a legal place for any car', () => {
    const g = est.garage!;
    expect(g.roomId).toBe('garage');
    expect(g.bays).toHaveLength(4);
    const doors = doorsOf(est, [], 0).filter((d) => d.module === 'g300');
    expect(doors).toHaveLength(4);
    for (const bay of g.bays) {
      const mid = (bay.minX + bay.maxX) / 2;
      expect(
        doors.some((d) => Math.abs(d.center - mid) <= DOOR_MODULES.g300.width / 2 - 0.5),
        `door for bay at ${mid}`,
      ).toBe(true);
    }
    // the bays are the car anchors
    const all = placed(est);
    for (const bay of g.bays)
      for (const it of all.filter((p) => p.roomId === 'garage')) {
        const fp = itemFootprint(it, lookup(it.itemId));
        if (fp) expect(rectsOverlap(fp, bay), `${it.uid} in a bay`).toBe(false);
      }
    const ctx = placementContextFor(est, [], lookup);
    const cars = items.filter((i) => i.category === 'car');
    expect(cars.length).toBeGreaterThan(0);
    for (const car of cars)
      for (const bay of g.bays) {
        const parked: PlacedItem = {
          uid: `park-${car.id}`,
          itemId: car.id,
          roomId: 'garage',
          x: Math.round(((bay.minX + bay.maxX) / 2) * 4) / 4,
          z: Math.round(((bay.minZ + bay.maxZ) / 2) * 4) / 4, // on the 0.25 m grid
          rot: 0,
          variant: null,
        };
        const r = checkPlacement(parked, all, ctx);
        expect(r.ok ? 'ok' : JSON.stringify(r.problems), `${car.id} in bay ${bay.minX}`).toBe('ok');
        expect(rectContains(bay, itemFootprint(parked, car)!), `${car.id} inside the bay`).toBe(
          true,
        );
      }
    // the front drive has a parking spot in front of every door (the grounds pour the concrete)
    for (const d of doors)
      expect(
        (est.driveways ?? []).some(
          (p) => Math.abs((p.rect.minX + p.rect.maxX) / 2 - d.center) < 0.5,
        ),
        d.id,
      ).toBe(true);
  });

  it('every room a Skyscraper owner has furnished is here, at the same size or bigger (the Kids room and the Suite stay 16 m deep)', () => {
    const next = new Map(roomsOf(est).map((r) => [r.id, r]));
    for (const room of roomsOf(sky)) {
      if (OUTDOOR_KINDS.includes(room.kind)) continue;
      if (!sky.starter.some((s) => s.roomId === room.id)) continue;
      if (/^core\d$/.test(room.id) && !next.has(room.id)) continue; // (an elevator landing goes with its floor)
      const n = next.get(room.id);
      expect(n, room.id).toBeDefined();
      expect(n!.rect.maxX - n!.rect.minX, room.id).toBeGreaterThanOrEqual(
        room.rect.maxX - room.rect.minX,
      );
      expect(n!.rect.maxZ - n!.rect.minZ, room.id).toBeGreaterThanOrEqual(
        room.rect.maxZ - room.rect.minZ,
      );
    }
  });

  it("the core is the Skyscraper's, at the same place in its room, so a Skyscraper's hall and sky lobby furniture lands legal", () => {
    const at = (bp: Blueprint, id: string): { dx: number; dz: number } => {
      const c = bp.connectors.find((x) => x.id === id)!;
      const host = roomsOf(bp).find((r) => r.id === 'hall')!;
      return { dx: c.rect.minX - host.rect.minX, dz: c.rect.minZ - host.rect.minZ };
    };
    expect(at(est, 'elevator')).toEqual(at(sky, 'elevator'));
    expect(at(est, 'stairs-1')).toEqual(at(sky, 'stairs-1'));
  });
});

describe('geometry checks for the new tiers', () => {
  const NEW: TierId[] = ['cabin', 'estate'];

  it('stairs stand inside their stairwell: the flight and its landings inside the host room on both floors, the upper slab cut there', () => {
    for (const t of NEW) {
      const bp = bps[t];
      for (const c of bp.connectors.filter((x) => x.kind === 'stairs')) {
        const [lo, hi] = c.levels as [number, number];
        for (const level of [lo, hi]) {
          const host = roomsOf(bp, [], level).find((r) => rectContains(r.rect, c.rect));
          expect(host, `${t} ${c.id} level ${level}`).toBeDefined();
          expect(OUTDOOR_KINDS.includes(host!.kind), `${t} ${c.id} indoors`).toBe(false);
          for (const e of c.entries.filter((x) => x.level === level))
            expect(rectContains(host!.rect, entryClearance(c, e)), `${t} ${c.id} landing`).toBe(
              true,
            );
        }
        // the treads run inside the opening: the flight's footprint is the module's (a U-stair is
        // 2.75 x 3 at yaw 0)
        const mod = CONNECTOR_MODULES[c.module];
        expect(c.rect.maxX - c.rect.minX).toBeCloseTo(mod.w, 9);
        expect(c.rect.maxZ - c.rect.minZ).toBeCloseTo(mod.d, 9);
      }
    }
  });

  it('nothing stands in a door clearance, on a stair or elevator, or on their landings', () => {
    for (const t of NEW) {
      const bp = bps[t];
      for (const it of placed(bp)) {
        const fp = itemFootprint(it, lookup(it.itemId));
        if (!fp) continue;
        const level = levelOfRoom(bp, it.roomId);
        for (const d of doorsOf(bp, [], level))
          for (const r of doorClearanceRects(d))
            expect(rectsOverlap(fp, r), `${t} ${it.uid} in door ${d.id}`).toBe(false);
        for (const c of bp.connectors)
          for (const r of connectorBlockRects(c, level))
            expect(rectsOverlap(fp, r), `${t} ${it.uid} on ${c.id}`).toBe(false);
      }
    }
  });

  it('the elevator opens in the same spot on every floor, its apron inside the hall, the doors facing the room', () => {
    const el = bps.estate.connectors.find((c) => c.kind === 'elevator')!;
    expect(el.levels).toEqual(levelsOf(bps.estate));
    expect(new Set(el.entries.map((e) => `${e.at.x},${e.at.z}`)).size).toBe(1);
    for (const e of el.entries) {
      // the apron is on the door side: toward the front door, in the open hall (yaw 180 turns the
      // doors to -z)
      expect(el.yaw).toBe(180);
      expect(e.at.z).toBeLessThan(el.rect.minZ);
      const host = roomsOf(bps.estate, [], e.level).find((r) => r.id === e.roomId)!;
      expect(rectContains(host.rect, entryClearance(el, e))).toBe(true);
    }
  });

  it('every door of the new tiers sits on a wall its rooms share, with room for its clearance on both sides', () => {
    for (const t of NEW) {
      const bp = bps[t];
      for (const level of levelsOf(bp)) {
        const rooms = roomsOf(bp, [], level);
        for (const d of doorsOf(bp, [], level)) {
          const [a] = d.rooms;
          const room = rooms.find((r) => r.id === a)!;
          const side = doorClearanceRects(d).find((r) => rectsOverlap(r, room.rect))!;
          expect(rectContains(room.rect, side), `${t} ${d.id}`).toBe(true);
        }
      }
    }
  });

  it('the new tiers rank where the ladder says', () => {
    expect(tierRank('cabin')).toBe(0);
    expect(tierRank('estate')).toBe(TIER_IDS.length - 2);
    expect(tierRank('castle')).toBe(TIER_IDS.length - 1);
  });
});
