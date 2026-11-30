import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { migrateLayout, placementContextFor } from '@shared/home/migrate';
import { tidyItems } from '@shared/home/tidy';
import { spotsOf } from '@shared/house/spots';
import { FURNITURE_DEFS } from '../../office/scene/furnitureDefs';
import { catalogLookup } from '../data/houseCatalog';
import { buildPlan } from '../world/plan';
import { seatProblems } from './workSeat';

const bps = loadBlueprints();
function starter(tier: TierId): HomeLayout {
  const bp = bps[tier];
  const items: PlacedItem[] = bp.starter.map((e) => ({
    uid: e.key,
    itemId: e.itemId,
    roomId: e.roomId,
    x: e.x,
    z: e.z,
    rot: e.rot,
    variant: null,
  }));
  return {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === r.id),
    })),
  };
}
function problems(layout: HomeLayout): string[] {
  const bp = bps[layout.tier];
  const plan = buildPlan({ blueprint: bp, layout, catalog: catalogLookup });
  const spots = spotsOf({
    layout,
    blueprint: bp,
    catalog: catalogLookup,
    seatAnchors: (id) => {
      const c = catalogLookup(id);
      const d = c?.def ? FURNITURE_DEFS[c.def] : undefined;
      return (d?.anchors as { seats?: { x: number; z: number; yaw: number }[] } | undefined)?.seats;
    },
  });
  const rects = new Map(roomsOf(bp, layout.expansions).map((r) => [r.id, r.rect]));
  return [...seatProblems(spots, { plan, roomRect: (_l, id) => rects.get(id) ?? null })].map(
    ([k, v]) => `${k} ${v.problem}`,
  );
}
/** The house one tier up, as HomeService upgrades it */
function upgraded(layout: HomeLayout, to: TierId): HomeLayout {
  const m = migrateLayout(layout, bps[layout.tier], bps[to], catalogLookup);
  // (an elevator landing the next house does not have leaves its things in the inventory)
  const next = new Set(roomsOf(bps[to]).map((r) => r.id));
  const gone = layout.rooms
    .filter((r) => /^(core\d|upper-hall)$/.test(r.roomId) && !next.has(r.roomId))
    .flatMap((r) => r.items.map((i) => i.uid));
  expect([...m.inventory].sort()).toEqual(gone.sort());
  const ctx = placementContextFor(bps[to], m.layout.expansions, catalogLookup);
  const { items } = tidyItems(
    m.layout.rooms.flatMap((r) => r.items),
    ctx,
  );
  return {
    ...m.layout,
    rooms: m.layout.rooms.map((r) => ({
      ...r,
      items: items.filter((i) => i.roomId === r.roomId),
    })),
  };
}
/** seats an upgrade still loses (tier pair -> desk:slot problem). Shrink this list; never grow it. */
const KNOWN: Readonly<Record<string, readonly string[]>> = {};

describe('an upgrade keeps every desk seat', () => {
  for (let i = 0; i + 1 < TIER_IDS.length; i++) {
    const a = TIER_IDS[i] as TierId;
    const b = TIER_IDS[i + 1] as TierId;
    it(`${a} -> ${b}: every carried desk keeps a chair at its seat, clear of the stairwell`, () => {
      expect(problems(starter(a))).toEqual([]);
      const next = upgraded(starter(a), b);
      const known = new Set(KNOWN[`${a}->${b}`] ?? []);
      expect(problems(next).filter((p) => !known.has(p))).toEqual([]);
    }, 60_000);
  }
});

describe('the Cabin a new owner starts in, carried all the way up', () => {
  it('keeps its two living-room desks seated at every tier (the doorways round them change on the way)', () => {
    let layout = starter('cabin');
    const seen: string[] = [];
    for (let i = 0; i + 1 < TIER_IDS.length; i++) {
      const b = TIER_IDS[i + 1] as TierId;
      layout = upgraded(layout, b);
      for (const p of problems(layout)) seen.push(`${b}: ${p}`);
    }
    expect(seen).toEqual([]);
  });
});
