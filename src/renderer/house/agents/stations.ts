// Station slots in the world (Crew House C7)

import { degToYaw, rotateY } from '@shared/home/geometry';
import type { ActivityAnchors, ActivityPoint, ActivitySlot } from '@shared/home/activities';
import type { PlacedItem } from '@shared/home/layout';
import type { Spot } from '@shared/house/spots';

export interface WorldSlot {
  index: number;
  x: number;
  z: number;
  yaw: number;
  role: ActivitySlot['role'];
  pose: ActivitySlot['pose'];
  prop?: string;
}

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface WorldStation {
  uid: string;
  itemId: string;
  kind: ActivityAnchors['kind'];
  slots: WorldSlot[];
  points: Record<string, WorldPoint>;
}

export function itemToLot(
  item: Pick<PlacedItem, 'x' | 'z' | 'rot'>,
  x: number,
  z: number,
): { x: number; z: number } {
  const o = rotateY(x, z, degToYaw(item.rot));
  return { x: item.x + o.x, z: item.z + o.z };
}

export function worldSlot(
  item: Pick<PlacedItem, 'x' | 'z' | 'rot'>,
  slot: ActivitySlot,
  index: number,
): WorldSlot {
  const p = itemToLot(item, slot.x, slot.z);
  return {
    index,
    x: p.x,
    z: p.z,
    yaw: degToYaw(item.rot) + slot.yaw,
    role: slot.role,
    pose: slot.pose,
    ...(slot.prop ? { prop: slot.prop } : {}),
  };
}

export function worldPoint(
  item: Pick<PlacedItem, 'x' | 'z' | 'rot'>,
  point: ActivityPoint,
): WorldPoint {
  const p = itemToLot(item, point.x, point.z);
  return { x: p.x, y: point.y, z: p.z, yaw: degToYaw(item.rot) + point.yaw };
}

export function worldStation(item: PlacedItem, activity: ActivityAnchors): WorldStation {
  const ordered = [
    ...activity.slots.filter((s) => s.role === 'player'),
    ...activity.slots.filter((s) => s.role !== 'player'),
  ];
  return {
    uid: item.uid,
    itemId: item.itemId,
    kind: activity.kind,
    slots: ordered.map((s, i) => worldSlot(item, s, i)),
    points: Object.fromEntries(
      Object.entries(activity.points ?? {}).map(([k, p]) => [k, worldPoint(item, p)]),
    ),
  };
}

export function playerAnchors(activity: ActivityAnchors): { x: number; z: number; yaw: number }[] {
  return [
    ...activity.slots.filter((s) => s.role === 'player'),
    ...activity.slots.filter((s) => s.role !== 'player'),
  ].map((s) => ({ x: s.x, z: s.z, yaw: s.yaw }));
}

export function sleepBlocked(spots: readonly Spot[], taken: ReadonlySet<number>): Set<number> {
  const blocked = new Set(taken);
  const sofas = new Set<string>();
  for (const index of taken) {
    const held = spots.find((s) => s.index === index);
    if (held?.kind === 'sofa') sofas.add(held.itemUid);
  }
  for (const spot of spots) if (sofas.has(spot.itemUid)) blocked.add(spot.index);
  return blocked;
}
