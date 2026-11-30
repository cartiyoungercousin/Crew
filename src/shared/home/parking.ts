// Parking (Crew House)

import { drivewaysOf, isOutdoorKind, type Blueprint } from './blueprint';
import type { CatalogItem } from './catalog';
import { isBike } from './catalogExtras';
import type { Rect } from './geometry';
import type { PlacedItem } from './layout';

export interface ParkingSpot {
  id: string;
  roomId: string;
  rect: Rect;
  x: number;
  z: number;
  rot: number;
  size: 'car' | 'bike';
  outdoors: boolean;
}

/** How far a parked vehicle may stand off the middle of its spot (m) */
export const PARKING_SLACK = 0.5;

export function isCar(cat: Pick<CatalogItem, 'category' | 'tags'> | undefined): boolean {
  return cat?.category === 'car' && !isBike(cat.tags);
}

// Every parking spot of a house, the driveway first. A bike spot holds two, side by side.
export function parkingSpotsOf(
  bp: Pick<Blueprint, 'driveways' | 'garage' | 'floors'>,
): ParkingSpot[] {
  const mid = (r: Rect): { x: number; z: number } => ({
    x: (r.minX + r.maxX) / 2,
    z: (r.minZ + r.maxZ) / 2,
  });
  const ground = bp.floors.find((f) => f.level === 0);
  const out: ParkingSpot[] = [];
  for (const d of drivewaysOf(bp)) {
    const c = mid(d.rect);
    const room = ground?.rooms.find(
      (r) =>
        isOutdoorKind(r.kind) &&
        c.x >= r.rect.minX &&
        c.x <= r.rect.maxX &&
        c.z >= r.rect.minZ &&
        c.z <= r.rect.maxZ,
    );
    if (!room) continue;
    const base = {
      roomId: room.id,
      rect: d.rect,
      z: c.z,
      rot: d.rot,
      size: d.size,
      outdoors: true,
    };
    if (d.size === 'car') out.push({ ...base, id: d.id, x: c.x });
    else for (const s of [-1, 1]) out.push({ ...base, id: `${d.id}-${s}`, x: c.x + s * 0.375 });
  }
  (bp.garage?.bays ?? []).forEach((rect, i) => {
    out.push({
      id: `bay-${i + 1}`,
      roomId: bp.garage?.roomId as string,
      rect,
      ...mid(rect),
      rot: 180,
      size: 'car',
      outdoors: false,
    });
  });
  return out;
}

export function parkingSpotOf(
  it: PlacedItem,
  cat: Pick<CatalogItem, 'category' | 'tags'> | undefined,
  spots: readonly ParkingSpot[],
): ParkingSpot | null {
  const size = isCar(cat) ? 'car' : 'bike';
  const slack = size === 'car' ? PARKING_SLACK : 0.15;
  return (
    spots.find(
      (s) =>
        s.size === size &&
        s.roomId === it.roomId &&
        Math.abs(it.x - s.x) <= slack + 1e-6 &&
        Math.abs(it.z - s.z) <= PARKING_SLACK + 1e-6 &&
        Math.abs(it.rot - s.rot) % 180 === 0,
    ) ?? null
  );
}
