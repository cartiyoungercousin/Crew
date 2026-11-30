import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { roomsOf, type TierId } from '@shared/home/blueprint';
import type { HomeLayout } from '@shared/home/layout';
import { spotsOf } from '@shared/house/spots';
import { FURNITURE_DEFS } from '../../office/scene/furnitureDefs';
import { catalogLookup } from '../data/houseCatalog';
import { fitY } from '../data/houseFit';
import { planItems, type PlanItem } from '../world/plan';
import {
  SEATED,
  TOP_THICK,
  deskSeat,
  kneeRoom,
  matchChair,
  type FitChair,
  type FitDesk,
} from './deskFit';

const TIERS: TierId[] = ['cabin', 'cottage', 'house', 'villa', 'skyscraper', 'tower', 'estate'];

function starter(tier: TierId): { layout: HomeLayout; items: PlanItem[] } {
  const bp = loadBlueprints()[tier];
  const layout: HomeLayout = {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: bp.starter
        .filter((e) => e.roomId === r.id)
        .map((e) => ({
          uid: e.key,
          itemId: e.itemId,
          roomId: e.roomId,
          x: e.x,
          z: e.z,
          rot: e.rot,
          variant: null,
        })),
    })),
  };
  return { layout, items: planItems(bp, layout, catalogLookup, []) };
}

function chairsOf(items: readonly PlanItem[], level: number): FitChair[] {
  const out: FitChair[] = [];
  for (const p of items) {
    if (p.level !== level || p.cat.category !== 'seating' || p.cat.rest) continue;
    const fp = p.cat.footprint;
    if (!fp || fp.w > 0.8 || fp.d > 0.8) continue;
    const a = (
      FURNITURE_DEFS[p.cat.def ?? '']?.anchors as {
        seat?: { y?: number; z?: number; nominalSeatY?: number };
      }
    )?.seat;
    const y = a?.y ?? a?.nominalSeatY;
    if (!y) continue;
    out.push({
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      seat: y * fitY(p.cat.id),
      seatZ: (a?.z ?? 0) + (p.cat.id === 'chairDesk' ? 0.05 : 0),
    });
  }
  return out;
}

function inDesk(desk: FitDesk, closed: boolean, x: number, y: number, z: number): boolean {
  const c = Math.cos(desk.yaw);
  const s = Math.sin(desk.yaw);
  const px = x - desk.x;
  const pz = z - desk.z;
  const lx = px * c - pz * s - desk.dx;
  const lz = px * s + pz * c - desk.dz;
  if (Math.abs(lx) > desk.w / 2 || Math.abs(lz) > desk.d / 2) return false;
  if (closed) return y < desk.top;
  return y < desk.top && y > desk.top - TOP_THICK;
}

describe('a working agent sits on its chair, clear of its desk', () => {
  for (const tier of TIERS) {
    it(`${tier}: every work seat`, () => {
      const bp = loadBlueprints()[tier];
      const { layout, items } = starter(tier);
      const spots = spotsOf({
        layout,
        blueprint: bp,
        catalog: catalogLookup,
        seatAnchors: (id) => {
          const cat = catalogLookup(id);
          const a = cat?.def
            ? (FURNITURE_DEFS[cat.def]?.anchors as {
                seats?: { x: number; z: number; yaw: number }[];
              })
            : undefined;
          return a?.seats;
        },
      }).filter((s) => s.kind === 'work');
      expect(spots.length).toBeGreaterThan(0);
      for (const spot of spots) {
        const host = items.find((p) => p.item.uid === spot.itemUid) as PlanItem;
        const fp = host.cat.footprint as { w: number; d: number; dx?: number; dz?: number };
        const desk: FitDesk = {
          x: host.x,
          z: host.z,
          yaw: host.yaw,
          w: fp.w,
          d: fp.d,
          dx: fp.dx ?? 0,
          dz: fp.dz ?? 0,
          top: host.cat.height,
        };
        const chair = matchChair(spot.at, chairsOf(items, spot.level));
        const fit = deskSeat({ x: spot.at.x, z: spot.at.z, yaw: spot.yaw }, desk, chair);
        const name = `${tier} ${spot.itemUid}#${spot.slot}`;
        const closed = !kneeRoom(desk, fit.seat);
        const fx = Math.sin(fit.yaw);
        const fz = Math.cos(fit.yaw);
        const sx = Math.cos(fit.yaw);
        const sz = -Math.sin(fit.yaw);
        const hits: string[] = [];
        const probe = (part: string, along: number, side: number, y: number): void => {
          const x = fit.x + fx * along + sx * side;
          const z = fit.z + fz * along + sz * side;
          if (inDesk(desk, closed, x, y, z))
            hits.push(`${part}@${along.toFixed(2)},${y.toFixed(2)}`);
        };
        for (const side of [-0.17, 0, 0.17]) {
          for (let a = -0.1; a <= SEATED.torsoFront + 1e-9; a += 0.05)
            for (let y = fit.seat; y <= fit.seat + 0.6; y += 0.1) probe('torso', a, side, y);
          for (let a = 0; a <= SEATED.thigh + SEATED.knee; a += 0.05)
            for (const y of [fit.seat + 0.01, fit.seat + SEATED.thighThick])
              probe('thigh', a, side, y);
          for (let y = 0.02; y <= fit.seat; y += 0.08) probe('shin', SEATED.thigh, side, y);
        }
        expect(hits, `${name} body in the desk`).toEqual([]);
        // on the chair: the hips over its seat, at its height
        if (chair) {
          const cx = chair.x + Math.sin(chair.yaw) * chair.seatZ;
          const cz = chair.z + Math.cos(chair.yaw) * chair.seatZ;
          expect(Math.hypot(fit.x - cx, fit.z - cz), `${name} off its chair`).toBeLessThanOrEqual(
            0.16,
          );
          expect(fit.seat, name).toBeCloseTo(chair.seat, 6);
          expect(fit.seat, `${name} seat height`).toBeGreaterThan(0.34);
        }
        // the keys on the desk, inside its edge, within reach of the hands
        expect(
          inDesk(desk, true, fit.keys.x, desk.top - 0.01, fit.keys.z),
          `${name} laptop off the desk`,
        ).toBe(true);
        const reach = Math.hypot(fit.keys.x - fit.x, fit.keys.z - fit.z);
        expect(reach, `${name} keys out of reach`).toBeLessThanOrEqual(0.62);
      }
    });
  }

  it('the home office desk: an agent who sat in front of the chair now sits on it', () => {
    const { items } = starter('cottage');
    const desks = items.filter((p) => p.cat.id === 'desk');
    expect(desks.length).toBeGreaterThan(0);
    // the desk is drawn 0.74 high in the house (its knee room is real), the swivel chair's seat
    // 0.42
    expect(desks[0]?.cat.height).toBeCloseTo(0.74, 2);
    expect(kneeRoom({ x: 0, z: 0, yaw: 0, w: 0.9, d: 1.8, dx: 0, dz: 0, top: 0.74 }, 0.424)).toBe(
      true,
    );
    expect(kneeRoom({ x: 0, z: 0, yaw: 0, w: 0.9, d: 1.8, dx: 0, dz: 0, top: 0.6 }, 0.45)).toBe(
      false,
    );
  });
});
