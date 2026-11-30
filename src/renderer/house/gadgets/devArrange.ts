// DEV / capture scripts only

import type { HomeView } from '@shared/home/ipc';
import type { PlacedItem, RoomLayout } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { catalogLookup } from '../data/houseCatalog';

export interface ArrangeWant {
  uid: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number;
  variant: string | null;
  mountY?: number;
  on?: string;
}

export function devArrange(
  view: HomeView,
  wants: readonly ArrangeWant[],
  clearRooms: readonly string[] = [],
): { rooms: RoomLayout[]; placed: PlacedItem[]; failed: string[] } {
  const ctx = placementContextFor(view.blueprint, view.layout.expansions, catalogLookup);
  const rooms: RoomLayout[] = view.layout.rooms.map((r) => ({
    ...r,
    items: clearRooms.includes(r.roomId) ? [] : r.items.map((i) => ({ ...i })),
  }));
  const placed: PlacedItem[] = [];
  const failed: string[] = [];
  for (const w of wants) {
    const others = rooms.flatMap((r) => r.items);
    const item: PlacedItem = {
      uid: w.uid,
      itemId: w.itemId,
      roomId: w.roomId,
      x: w.x,
      z: w.z,
      rot: w.rot,
      variant: w.variant,
      ...(w.mountY !== undefined ? { mountY: w.mountY } : {}),
      ...(w.on !== undefined ? { on: w.on } : {}),
    };
    // the asked-for turn first (a bookcase keeps its back to the wall), any turn only when that
    // finds no spot
    const at =
      findPlacement(item, others, ctx, { maxRadius: 6, rotations: [w.rot] }) ??
      findPlacement(item, others, ctx, {
        maxRadius: 6,
        rotations: [(w.rot + 90) % 360, (w.rot + 270) % 360, (w.rot + 180) % 360],
      });
    if (!at) {
      failed.push(w.itemId);
      continue;
    }
    let room = rooms.find((r) => r.roomId === at.roomId);
    if (!room) {
      room = { roomId: at.roomId, floorMat: null, wallMat: null, items: [] };
      rooms.push(room);
    }
    room.items.push(at);
    placed.push(at);
  }
  return { rooms, placed, failed };
}
