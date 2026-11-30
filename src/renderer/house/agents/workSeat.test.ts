import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { floorTemplateOf, templatePoint } from '@shared/home/floorTemplates';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { spotsOf, type Spot } from '@shared/house/spots';
import { FURNITURE_DEFS } from '../../office/scene/furnitureDefs';
import { catalogLookup } from '../data/houseCatalog';
import { buildPlan, type HousePlan, type PlanItem } from '../world/plan';
import { matchChair, type FitChair } from './deskFit';
import {
  VOID_MARGIN,
  WARN_SEAT,
  chairsOf,
  seatProblemNote,
  seatProblems,
  workSeatFit,
  type SeatWorld,
} from './workSeat';

interface Home {
  bp: Blueprint;
  plan: HousePlan;
  spots: Spot[];
  world: SeatWorld;
}

function fullHome(tier: TierId, edit?: (items: PlacedItem[]) => PlacedItem[]): Home {
  const bp = loadBlueprints()[tier];
  const expansions = bp.expansionSlots.map((s) => s.id);
  const rooms = roomsOf(bp, expansions);
  const ctx = placementContextFor(bp, expansions, catalogLookup);
  let items: PlacedItem[] = bp.starter.map((e) => ({
    uid: e.key,
    itemId: e.itemId,
    roomId: e.roomId,
    x: e.x,
    z: e.z,
    rot: e.rot,
    variant: null,
  }));
  let n = 0;
  for (const slot of bp.expansionSlots) {
    const tpl = slot.floorTemplate ? floorTemplateOf(slot.floorTemplate) : null;
    const hall = roomsOf(bp, expansions, slot.level).find((r) => r.kind === 'hall');
    if (!tpl || !hall) continue;
    for (const e of tpl.items) {
      const at = templatePoint(e, hall.rect);
      const base: PlacedItem = {
        uid: `tpl${n++}`,
        itemId: e.itemId,
        roomId: hall.id,
        x: at.x,
        z: at.z,
        rot: e.rot,
        variant: null,
      };
      const p = findPlacement(base, items, ctx, { maxRadius: 3 });
      if (p) items.push(p);
    }
  }
  if (edit) items = edit(items);
  const layout: HomeLayout = {
    schema: 2,
    tier,
    expansions,
    revision: 0,
    rooms: rooms.map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === r.id),
    })),
  };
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
  const rects = new Map(rooms.map((r) => [r.id, r.rect]));
  return { bp, plan, spots, world: { plan, roomRect: (_l, id) => rects.get(id) ?? null } };
}

const problems = (h: Home): string[] =>
  h.spots
    .filter((s) => s.kind === 'work')
    .flatMap((s) => {
      const desk = h.plan.items.find((p) => p.item.uid === s.itemUid);
      const r = workSeatFit(s, desk, h.world, 0.45);
      return r.problem
        ? [`${s.itemId} ${s.itemUid} slot ${s.slot} (level ${s.level}): ${r.problem}`]
        : [];
    });

describe('agent work seats', () => {
  for (const tier of TIER_IDS) {
    it(`${tier}: every work seat has a chair, is on its room's floor, clear of stairwells, lifts and furniture`, () => {
      const h = fullHome(tier);
      expect(h.spots.some((s) => s.kind === 'work')).toBe(true);
      expect(problems(h)).toEqual([]);
    });
  }

  it('a seat over the stairwell, or against its railing, is not a seat, chair or no chair', () => {
    const h = fullHome('house');
    const spot = h.spots.find((s) => s.kind === 'work' && s.level === 1) as Spot;
    expect(spot).toBeTruthy();
    const desk = h.plan.items.find((p) => p.item.uid === spot.itemUid);
    const stair = h.plan.connectors[0].connector.rect;
    const chair = h.plan.items.find((p) => p.cat.id === 'chairDesk' && p.level === 1);
    expect(chair).toBeTruthy();
    const at = (x: number, z: number): { spot: Spot; plan: HousePlan } => ({
      spot: { ...spot, at: { x, z } },
      // a chair right at the seat (the swivel chair's own seat is a little forward of its origin)
      plan: {
        ...h.plan,
        items: [...h.plan.items, { ...(chair as NonNullable<typeof chair>), x, z }],
      },
    });
    const mid = at((stair.minX + stair.maxX) / 2, (stair.minZ + stair.maxZ) / 2);
    expect(workSeatFit(mid.spot, desk, { ...h.world, plan: mid.plan }, 0.45).problem).toBe(
      'over-stairwell',
    );
    const rail = at(stair.maxX + VOID_MARGIN - 0.1, (stair.minZ + stair.maxZ) / 2);
    expect(workSeatFit(rail.spot, desk, { ...h.world, plan: rail.plan }, 0.45).problem).toBe(
      'over-stairwell',
    );
  });

  it('build mode hears about a desk turned against the stairwell (seatProblems, keyed by desk and slot)', () => {
    const h = fullHome('house');
    expect(seatProblems(h.spots, h.world).size).toBe(0);
    const spot = h.spots.find((s) => s.kind === 'work' && s.level === 1) as Spot;
    const stair = h.plan.connectors[0].connector.rect;
    const chair = h.plan.items.find((p) => p.cat.id === 'chairDesk' && p.level === 1);
    const x = stair.maxX + VOID_MARGIN - 0.1;
    const z = (stair.minZ + stair.maxZ) / 2;
    const plan = {
      ...h.plan,
      items: [...h.plan.items, { ...(chair as NonNullable<typeof chair>), x, z }],
    };
    const spots = h.spots.map((s) => (s === spot ? { ...s, at: { x, z } } : s));
    const found = seatProblems(spots, { ...h.world, plan });
    const hit = found.get(`${spot.itemUid}:${spot.slot}`);
    expect(hit?.problem).toBe('over-stairwell');
    expect(WARN_SEAT.has('over-stairwell')).toBe(true);
    expect(WARN_SEAT.has('no-chair')).toBe(false);
    expect(seatProblemNote('over-stairwell', 'desk')).toMatch(/stairwell/);
  });

  it('a desk with no chair at its seat is not a seat (nothing to sit on)', () => {
    const h = fullHome('cabin', (items) => items.filter((i) => i.itemId !== 'chairRounded'));
    const list = problems(h);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((p) => p.endsWith('no-chair'))).toBe(true);
  });
});

describe('the agent sits ON the chair', () => {
  for (const tier of TIER_IDS) {
    it(`${tier}: hips over the chair's seat (15 cm), facing as the chair does (30 degrees), at the chair's seat height`, () => {
      const h = fullHome(tier);
      let seen = 0;
      for (const s of h.spots.filter((x) => x.kind === 'work')) {
        const desk = h.plan.items.find((p) => p.item.uid === s.itemUid) as PlanItem;
        const { fit } = workSeatFit(s, desk, h.world, 0.45);
        const chair = matchChair(s.at, chairsOf(h.plan.items, desk));
        const what = `${s.itemId} ${s.itemUid} slot ${s.slot}`;
        expect(fit?.onChair && chair, what).toBeTruthy();
        const c = chair as FitChair;
        const f = fit as NonNullable<typeof fit>;
        const cx = c.x + Math.sin(c.yaw) * c.seatZ;
        const cz = c.z + Math.cos(c.yaw) * c.seatZ;
        expect(Math.hypot(f.x - cx, f.z - cz), `${what}: hips off the seat`).toBeLessThanOrEqual(
          0.15,
        );
        const turn = Math.abs(Math.atan2(Math.sin(f.yaw - c.yaw), Math.cos(f.yaw - c.yaw)));
        expect(turn, `${what}: faces away from its chair`).toBeLessThanOrEqual(
          (30 * Math.PI) / 180,
        );
        expect(f.seat).toBeCloseTo(c.seat, 6);
        seen++;
      }
      expect(seen).toBeGreaterThan(0);
    });
  }
});
