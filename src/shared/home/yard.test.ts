import { describe, expect, it } from 'vitest';
import shipped from '../../../assets/catalog/catalog.json';
import { roomsOf, type Blueprint } from './blueprint';
import { loadBlueprints } from './blueprints';
import { seatsOf, type CatalogItem } from './catalog';
import type { HomeLayout, PlacedItem } from './layout';
import { placementContextFor } from './migrate';
import {
  APPROACH_HALF,
  LOGS_REACH,
  YARD_SPACING,
  hoopCourt,
  inFullView,
  poolBasin,
  tidyYard,
  yardViews,
} from './yard';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const cottage = bps.cottage as Blueprint;
const gx = cottage.gate.at.x;

let n = 0;
const at = (itemId: string, x: number, z: number, roomId = 'yard', rot = 0): PlacedItem => ({
  uid: `${itemId}-${++n}`,
  itemId,
  roomId,
  x,
  z,
  rot,
  variant: null,
});
const layout = (placed: readonly PlacedItem[]): HomeLayout => ({
  schema: 2,
  tier: 'cottage',
  expansions: [],
  revision: 0,
  rooms: roomsOf(cottage).map((r) => ({
    roomId: r.id,
    floorMat: null,
    wallMat: null,
    items: placed.filter((i) => i.roomId === r.id),
  })),
});
const tidy = (
  placed: readonly PlacedItem[],
  opts: Parameters<typeof tidyYard>[3] = {},
): ReturnType<typeof tidyYard> =>
  tidyYard(layout(placed), cottage, placementContextFor(cottage, [], lookup), opts);
const find = (r: ReturnType<typeof tidyYard>, it: PlacedItem): PlacedItem | undefined =>
  r.layout.rooms.flatMap((x) => x.items).find((i) => i.uid === it.uid);

describe('tidyYard', () => {
  it('leaves a yard with nothing wrong as it is', () => {
    const l = layout([at('parkBench', 30, 30), at('lampPost', 26, 30)]);
    const r = tidyYard(l, cottage, placementContextFor(cottage, [], lookup));
    expect(r.layout).toEqual(l);
    expect([r.moved, r.stored]).toEqual([[], []]);
  });

  it('takes a bench off the front path and keeps it on the lawn', () => {
    const bench = at('parkBench', gx, 2, 'frontyard');
    const r = tidy([bench]);
    const now = find(r, bench);
    expect(r.moved).toEqual([bench.uid]);
    expect(Math.abs((now as PlacedItem).x - gx)).toBeGreaterThan(APPROACH_HALF);
  });

  it('pulls two lamp posts that nearly touch apart', () => {
    const [a, b] = [at('lampPost', 30, 30), at('lampPost', 31, 30)];
    const r = tidy([a, b]);
    const [p, q] = [find(r, a) as PlacedItem, find(r, b) as PlacedItem];
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(
      YARD_SPACING.lampPost as number,
    );
  });

  it("stores the last house's front path, never the owner's own paving", () => {
    const [house, mine] = [
      at('pathStones', 10, 3, 'frontyard'),
      at('pathStones', 30, 3, 'frontyard'),
    ];
    const r = tidy([house, mine], { arriving: true, fromHouse: (uid) => uid === house.uid });
    expect(r.stored).toEqual([house.uid]);
    expect(find(r, mine)).toMatchObject({ x: 30, z: 3 });
  });

  it('stores a car at a house with nowhere to park and touches nothing else when asked for cars only', () => {
    const [car, bench] = [at('carCompact', 30, 30), at('parkBench', gx, 2, 'frontyard')];
    const r = tidy([car, bench], { carsOnly: true });
    expect(r.stored).toEqual([car.uid]);
    expect(find(r, bench)).toMatchObject({ x: gx, z: 2 });
  });

  it('puts the hoop to one side of the back door, facing open lawn, and clears that lawn', () => {
    const [hoop, bench] = [at('basketballHoop', 20, 24), at('parkBench', 30.5, 26)];
    const r = tidy([hoop, bench], { fromHouse: () => true });
    const now = find(r, hoop) as PlacedItem;
    for (const v of yardViews(cottage)) expect(inFullView(now, v)).toBe(false);
    expect(now.rot).not.toBe(0);
    const court = hoopCourt(now);
    const b = find(r, bench) as PlacedItem;
    expect(b.x > court.minX && b.x < court.maxX && b.z > court.minZ && b.z < court.maxZ).toBe(
      false,
    );
  });

  it('leaves a hoop the owner bought and put there where it stands', () => {
    const hoop = at('basketballHoop', 20, 24);
    const r = tidy([hoop], { fromHouse: () => false });
    expect(find(r, hoop)).toMatchObject({ x: 20, z: 24 });
  });

  it("brings the log stack to the fire, and stores the last house's stepping stones", () => {
    const [pit, logs, stones] = [
      at('firePit', 24, 36),
      at('logStack', 6, 24),
      at('stepStones', 20, 30),
    ];
    const r = tidy([pit, logs, stones], { fromHouse: () => true });
    const [p, l] = [find(r, pit) as PlacedItem, find(r, logs) as PlacedItem];
    expect(Math.hypot(p.x - l.x, p.z - l.z)).toBeLessThanOrEqual(LOGS_REACH);
    expect(r.stored).toEqual([stones.uid]);
  });

  it('a pool is built in whole metres and nothing but its float is over the water', () => {
    expect(poolBasin({ minX: 13, maxX: 27, minZ: 17.5, maxZ: 26 })).toEqual({
      minX: 15,
      maxX: 25,
      minZ: 19.5,
      maxZ: 23.5,
    });
    const villa = bps.villa as Blueprint;
    const placed = [at('poolLounger', 28.25, 24, 'pool'), at('poolFloat', 11.5, 25, 'pool')];
    const l: HomeLayout = {
      ...layout([]),
      tier: 'villa',
      rooms: roomsOf(villa).map((r) => ({
        roomId: r.id,
        floorMat: null,
        wallMat: null,
        items: placed.filter((i) => i.roomId === r.id),
      })),
    };
    const r = tidyYard(l, villa, placementContextFor(villa, [], lookup));
    const [lounger, float] = placed.map((p) => find(r, p) as PlacedItem) as [
      PlacedItem,
      PlacedItem,
    ];
    expect(lounger.x - 0.75).toBeGreaterThanOrEqual(28);
    expect(float.x - 0.875).toBeGreaterThanOrEqual(12);
  });

  it('moves a fire and the seats round it together', () => {
    const pit = at('firePit', 20, 19);
    const seats = [at('stumpSeat', 18.25, 19), at('stumpSeat', 21.75, 19)];
    const r = tidy([pit, ...seats], { fromHouse: () => false });
    const now = find(r, pit) as PlacedItem;
    for (const s of seats) {
      const q = find(r, s) as PlacedItem;
      expect([q.x - now.x, q.z - now.z]).toEqual([s.x - pit.x, s.z - pit.z]);
    }
  });
});

describe('pieces to keep where they stand', () => {
  it("a lamp crowding its neighbour moves, unless the owner left it so under today's rules", () => {
    const a = at('lampPost', 20, 4.5, 'frontyard');
    const b = at('lampPost', 22, 4.5, 'frontyard');
    const moved = tidy([a, b]);
    expect(moved.moved.length + moved.stored.length).toBeGreaterThan(0);
    const kept = tidy([a, b], { keep: () => true });
    expect(kept.moved).toEqual([]);
    expect(kept.stored).toEqual([]);
    expect(find(kept, b)).toMatchObject({ x: 22, z: 4.5 });
  });
});
