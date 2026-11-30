// Spots (Crew House A2, A5)

import {
  levelOf,
  roomsOf,
  type Blueprint,
  type BlueprintRoom,
  type RoomKind,
} from '../home/blueprint';
import { seatsOf, type CatalogItem } from '../home/catalog';
import { ACTIVITY_RULES, type ActivityKind } from '../home/activities';
import { degToYaw, rotateY, type Vec2 } from '../home/geometry';
import type { CatalogLookup, HomeLayout, PlacedItem } from '../home/layout';

export type SpotKind = 'work' | 'station' | 'bed' | 'sofa';

export interface Spot {
  /** Index into spotsOf(...): stable for a layout revision */
  index: number;
  kind: SpotKind;
  itemUid: string;
  itemId: string;
  roomId: string;
  roomKind: RoomKind;
  level: number;
  /** Seat / slot number within the item */
  slot: number;
  at: Vec2;
  yaw: number;
  activity?: ActivityKind;
}

// A seat / slot position in the item's own frame (the def's `anchors.seats[]`).
export interface SeatAnchor {
  x: number;
  z: number;
  yaw: number;
}

export interface SpotSource {
  layout: HomeLayout;
  blueprint: Blueprint;
  catalog: CatalogLookup;
  seatAnchors?: (itemId: string) => readonly SeatAnchor[] | undefined;
}

export function defaultSeatAnchors(cat: CatalogItem, n: number): SeatAnchor[] {
  const w = cat.footprint?.w ?? 0.5;
  const d = cat.footprint?.d ?? 0.5;
  const alongX = w >= d;
  const len = alongX ? w : d;
  return Array.from({ length: n }, (_, k) => {
    const o = ((k + 0.5) / n - 0.5) * len * 0.8;
    return { x: alongX ? o : 0, z: alongX ? 0 : o, yaw: 0 };
  });
}

export function sofaSeatCount(cat: CatalogItem): number {
  return Math.max(1, Math.min(4, Math.round((cat.footprint?.w ?? 0.7) / 0.7)));
}

function place(item: PlacedItem, a: SeatAnchor): { at: Vec2; yaw: number } {
  const yaw = degToYaw(item.rot);
  const o = rotateY(a.x, a.z, yaw);
  return { at: { x: item.x + o.x, z: item.z + o.z }, yaw: yaw + a.yaw };
}

export function spotsOf(src: SpotSource): Spot[] {
  const rooms = new Map<string, BlueprintRoom>(
    roomsOf(src.blueprint, src.layout.expansions).map((r) => [r.id, r]),
  );
  const buckets: Record<SpotKind, Omit<Spot, 'index'>[]> = {
    work: [],
    station: [],
    bed: [],
    sofa: [],
  };
  for (const room of src.layout.rooms) {
    const def = rooms.get(room.roomId);
    if (!def) continue;
    const level = levelOf(src.blueprint, room.roomId) ?? 0;
    for (const it of room.items) {
      const cat = src.catalog(it.itemId);
      if (!cat || cat.placeOn !== 'floor') continue;
      const push = (kind: SpotKind, count: number, activity?: ActivityKind): void => {
        const anchors = src.seatAnchors?.(it.itemId);
        const list =
          anchors && anchors.length >= count
            ? anchors.slice(0, count)
            : defaultSeatAnchors(cat, count);
        list.forEach((a, slot) => {
          const p = place(it, a);
          const spot: Omit<Spot, 'index'> = {
            kind,
            itemUid: it.uid,
            itemId: it.itemId,
            roomId: room.roomId,
            roomKind: def.kind,
            level,
            slot,
            at: p.at,
            yaw: p.yaw,
          };
          if (activity) spot.activity = activity;
          buckets[kind].push(spot);
        });
      };
      if (cat.workSpot) push('work', seatsOf(cat));
      if (cat.activity) push('station', ACTIVITY_RULES[cat.activity].maxPlayers, cat.activity);
      if (cat.rest === 'bed') push('bed', 1);
      else if (cat.rest === 'sofa') push('sofa', sofaSeatCount(cat));
    }
  }
  return [...buckets.work, ...buckets.station, ...buckets.bed, ...buckets.sofa].map((s, index) => ({
    ...s,
    index,
  }));
}

export function sameSpot(
  spots: readonly Spot[],
  was: Pick<Spot, 'itemUid' | 'kind' | 'slot'>,
): number | null {
  return (
    spots.find((s) => s.itemUid === was.itemUid && s.kind === was.kind && s.slot === was.slot)
      ?.index ?? null
  );
}

export function workSeatCount(spots: readonly Spot[]): number {
  return spots.filter((s) => s.kind === 'work').length;
}

export const SEAT_GAP = 0.6;

export function crowdedSpots(spots: readonly Spot[], taken: ReadonlySet<number>): Set<number> {
  const out = new Set(taken);
  const sitting = spots.filter((s) => taken.has(s.index));
  for (const s of spots) {
    if (s.kind === 'work' || out.has(s.index)) continue;
    const near = sitting.some(
      (t) =>
        t.kind !== 'work' &&
        t.level === s.level &&
        Math.hypot(t.at.x - s.at.x, t.at.z - s.at.z) < SEAT_GAP - 1e-6,
    );
    if (near) out.add(s.index);
  }
  return out;
}
