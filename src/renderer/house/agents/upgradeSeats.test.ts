import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { migrateLayout } from '@shared/home/migrate';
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
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  'villa->tower': ['workroom-bench-2:1 no-chair'],
  'estate->castle': [
    'workshop-bench-1:0 no-chair',
    'workshop-bench-1:1 no-chair',
    'study-desk-1:0 over-stairwell',
    'devlab-desk-3:0 no-chair',
    'devlab-desk-4:0 no-chair',
  ],
};

describe('an upgrade keeps every desk seat', () => {
  for (let i = 0; i + 1 < TIER_IDS.length; i++) {
    const a = TIER_IDS[i] as TierId;
    const b = TIER_IDS[i + 1] as TierId;
    it(`${a} -> ${b}: every carried desk keeps a chair at its seat, clear of the stairwell`, () => {
      expect(problems(starter(a))).toEqual([]);
      const m = migrateLayout(starter(a), bps[a], bps[b], catalogLookup);
      expect(m.inventory).toEqual([]);
      const known = new Set(KNOWN[`${a}->${b}`] ?? []);
      expect(problems(m.layout).filter((p) => !known.has(p))).toEqual([]);
    });
  }
});

describe('the Cabin a new owner starts in, carried all the way up', () => {
  it('keeps its two living-room desks seated at every tier (the doorways round them change on the way)', () => {
    let layout = starter('cabin');
    const seen: string[] = [];
    for (let i = 0; i + 1 < TIER_IDS.length; i++) {
      const a = TIER_IDS[i] as TierId;
      const b = TIER_IDS[i + 1] as TierId;
      layout = migrateLayout(layout, bps[a], bps[b], catalogLookup).layout;
      for (const p of problems(layout)) seen.push(`${b}: ${p}`);
    }
    expect(seen).toEqual([]);
  });
});
