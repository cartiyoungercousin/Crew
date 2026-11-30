import type { Blueprint } from '@shared/home/blueprint';
import { snap } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem, RoomLayout } from '@shared/home/layout';
import { roomsOf } from '@shared/home/blueprint';

// the layout of a tier's starter furnishing (every room listed, furnished from
// `blueprint.starter`).
export function botLayout(blueprint: Blueprint): HomeLayout {
  const rooms = roomsOf(blueprint, []);
  const byRoom = new Map<string, PlacedItem[]>(rooms.map((r) => [r.id, []]));
  for (const e of blueprint.starter) {
    const list = byRoom.get(e.roomId);
    if (!list) continue;
    list.push({
      uid: `bot:${blueprint.tier}:${e.key}`,
      itemId: e.itemId,
      roomId: e.roomId,
      x: snap(e.x),
      z: snap(e.z),
      rot: e.rot,
      variant: e.variant ?? null,
    });
  }
  const layoutRooms: RoomLayout[] = rooms.map((r) => ({
    roomId: r.id,
    floorMat: null,
    wallMat: null,
    items: byRoom.get(r.id) ?? [],
  }));
  return { schema: 2, tier: blueprint.tier, expansions: [], rooms: layoutRooms, revision: 0 };
}
