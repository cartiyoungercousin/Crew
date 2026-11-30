import type { Rect } from '@shared/home/geometry';
import { boxesOverlap, itemBox, type SolidBox } from '@shared/home/overlap';
import type { Spot } from '@shared/house/spots';
import { FURNITURE_DEFS } from '../../office/scene/furnitureDefs';
import { fitY } from '../data/houseFit';
import type { HousePlan, PlanItem } from '../world/plan';
import { deskSeat, matchChair, type DeskSeat, type FitChair, type FitDesk } from './deskFit';

// How far the hips stay from a stair opening / lift shaft
export const VOID_MARGIN = 0.4;
export const WALL_MARGIN = 0.2;
/** The hips' footprint (half extent) for the "inside another piece" check */
const HIPS = 0.18;

export type SeatProblem =
  'no-desk' | 'no-chair' | 'outside-room' | 'over-stairwell' | 'in-furniture';

export interface WorkSeatFit {
  fit: DeskSeat | null;
  // The first thing wrong with the seat, or null when an agent may sit there.
  problem: SeatProblem | null;
}

export function chairsOf(items: readonly PlanItem[], desk: PlanItem): FitChair[] {
  const chairs: FitChair[] = [];
  for (const p of items) {
    if (p.level !== desk.level || p.cat.category !== 'seating' || p.cat.rest) continue;
    const cfp = p.cat.footprint;
    if (!cfp || cfp.w > 0.8 || cfp.d > 0.8) continue;
    const def = p.cat.def ? FURNITURE_DEFS[p.cat.def] : undefined;
    const a = (
      def?.anchors as { seat?: { y?: number; z?: number; nominalSeatY?: number } } | undefined
    )?.seat;
    const y = a?.y ?? a?.nominalSeatY;
    if (!y) continue;
    chairs.push({
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      seat: y * fitY(p.cat.id),
      // the kit chair is centred on its seat (its star base is under the hips
      seatZ: (a?.z ?? 0) + 0,
    });
  }
  return chairs;
}

const grow = (r: Rect, pad: number): Rect => ({
  minX: r.minX - pad,
  maxX: r.maxX + pad,
  minZ: r.minZ - pad,
  maxZ: r.maxZ + pad,
});

const inRect = (r: Rect, x: number, z: number): boolean =>
  x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

export interface SeatWorld {
  plan: Pick<HousePlan, 'items' | 'voids' | 'connectors'>;
  roomRect: (level: number, roomId: string) => Rect | null;
}

export function workSeatFit(
  spot: Spot,
  desk: PlanItem | undefined,
  world: SeatWorld,
  fallbackSeat: number,
): WorkSeatFit {
  const fp = desk?.cat.footprint;
  if (!desk || !fp || spot.kind !== 'work') return { fit: null, problem: 'no-desk' };
  const chairs = chairsOf(world.plan.items, desk);
  const chair = matchChair(spot.at, chairs);
  const fitDesk: FitDesk = {
    x: desk.x,
    z: desk.z,
    yaw: desk.yaw,
    w: fp.w,
    d: fp.d,
    dx: fp.dx ?? 0,
    dz: fp.dz ?? 0,
    top: desk.cat.height,
  };
  const fit = deskSeat({ x: spot.at.x, z: spot.at.z, yaw: spot.yaw }, fitDesk, chair, fallbackSeat);
  for (const c of world.plan.connectors) {
    if (!c.connector.levels.includes(spot.level)) continue;
    if (inRect(grow(c.connector.rect, VOID_MARGIN), fit.x, fit.z))
      return { fit, problem: 'over-stairwell' };
  }
  for (const r of world.plan.voids.get(spot.level) ?? []) {
    if (inRect(grow(r, VOID_MARGIN), fit.x, fit.z)) return { fit, problem: 'over-stairwell' };
  }
  const room = world.roomRect(spot.level, spot.roomId);
  if (room && !inRect(grow(room, -WALL_MARGIN), fit.x, fit.z))
    return { fit, problem: 'outside-room' };
  if (!fit.onChair) return { fit, problem: 'no-chair' };
  const hips: SolidBox = { x: fit.x, z: fit.z, hx: HIPS, hz: HIPS, yaw: 0 };
  for (const p of world.plan.items) {
    if (p.level !== spot.level || p.cat.placeOn !== 'floor' || p.cat.walkable) continue;
    if (p.cat.category === 'rug' || p.cat.category === 'seating' || p.cat.height < 0.1) continue;
    const box = itemBox({ x: p.x, z: p.z, rot: p.item.rot }, p.cat);
    if (box && boxesOverlap(hips, { ...box, y0: undefined, y1: undefined }, 0.02))
      return { fit, problem: 'in-furniture' };
  }
  return { fit, problem: null };
}

export const WARN_SEAT: ReadonlySet<SeatProblem> = new Set<SeatProblem>([
  'over-stairwell',
  'outside-room',
]);

// The work seats of `spots` nobody can sit at, keyed `itemUid:slot` (build mode's notes
export function seatProblems(
  spots: readonly Spot[],
  world: SeatWorld,
  fallbackSeat = 0.45,
): Map<string, { spot: Spot; problem: SeatProblem }> {
  const out = new Map<string, { spot: Spot; problem: SeatProblem }>();
  for (const s of spots) {
    if (s.kind !== 'work') continue;
    const desk = world.plan.items.find((p) => p.item.uid === s.itemUid);
    const { problem } = workSeatFit(s, desk, world, fallbackSeat);
    if (problem) out.set(`${s.itemUid}:${s.slot}`, { spot: s, problem });
  }
  return out;
}

export function seatProblemNote(problem: SeatProblem, what: string): string {
  switch (problem) {
    case 'over-stairwell':
      return `Nobody can sit at that ${what}: its seat is against the stairwell. Turn it or move it away from the stairs.`;
    case 'outside-room':
      return `Nobody can sit at that ${what}: its seat is up against the wall. Give it room to pull the chair out.`;
    case 'in-furniture':
      return `Nobody can sit at that ${what}: something stands where the chair goes.`;
    case 'no-chair':
      return `Nobody can sit at that ${what} yet: it needs a chair.`;
    default:
      return `Nobody can sit at that ${what}.`;
  }
}
