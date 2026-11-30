import { doorsOf, roomsOf, windowsOf, type Blueprint } from './blueprint';
import {
  checkPlacement,
  type CatalogLookup,
  type HomeLayout,
  type PlacedItem,
  type PlacementContext,
} from './layout';
import { DOOR_KEEP_DEPTH, blocksDoorway, findPlacement } from './placement';
import { snap } from './geometry';
import { cleanRoomNames } from './roomNames';

export interface MigrateResult {
  layout: HomeLayout;
  /** items that no longer fit and go to the inventory */
  inventory: string[];
  moved: { uid: string; roomId: string; x: number; z: number }[];
  // Bought expansions whose room is part of the new tier (kept, now a base room).
  folded: string[];
  dropped: string[];
}

export function placementContextFor(
  bp: Blueprint,
  expansions: readonly string[],
  catalog: CatalogLookup,
): PlacementContext {
  return {
    blueprint: bp,
    rooms: roomsOf(bp, expansions),
    doors: doorsOf(bp, expansions),
    windows: windowsOf(bp),
    connectors: bp.connectors,
    catalog,
  };
}

export function migrateLayout(
  from: HomeLayout,
  fromBp: Blueprint,
  toBp: Blueprint,
  catalog: CatalogLookup,
): MigrateResult {
  const baseIds = new Set(toBp.floors.flatMap((f) => f.rooms.map((r) => r.id)));
  const slotIds = new Set(toBp.expansionSlots.map((s) => s.id));
  const folded = from.expansions.filter((e) => baseIds.has(e));
  const kept = from.expansions.filter((e) => !baseIds.has(e) && slotIds.has(e));
  const dropped = from.expansions.filter((e) => !baseIds.has(e) && !slotIds.has(e));
  const ctx = placementContextFor(toBp, kept, catalog);
  const newRooms = new Map(ctx.rooms.map((r) => [r.id, r]));
  const oldRooms = new Map(roomsOf(fromBp, from.expansions).map((r) => [r.id, r]));

  const all: PlacedItem[] = from.rooms.flatMap((r) => r.items);
  const rank = (it: PlacedItem): number => {
    const cat = catalog(it.itemId);
    return cat?.workSpot ? 0 : cat?.placeOn === 'surface' ? 2 : 1;
  };
  const ordered = [...all].sort((a, b) => rank(a) - rank(b));

  const accepted: PlacedItem[] = [];
  const inventory: string[] = [];
  const moved: MigrateResult['moved'] = [];
  // A surface item follows its host's translation (they share a room).
  const translated = new Map<string, PlacedItem>();

  for (const it of ordered) {
    const cat = catalog(it.itemId);
    const newRoom = newRooms.get(it.roomId);
    const oldRoom = oldRooms.get(it.roomId);
    if (!cat || !newRoom || !oldRoom) {
      inventory.push(it.uid);
      continue;
    }
    const dx = newRoom.rect.minX - oldRoom.rect.minX;
    const dz = newRoom.rect.minZ - oldRoom.rect.minZ;
    const shifted: PlacedItem = { ...it, x: snap(it.x + dx), z: snap(it.z + dz) };
    let placed: PlacedItem | null;
    if (cat.placeOn === 'surface') {
      const host = shifted.on ? translated.get(shifted.on) : undefined;
      placed = host && checkPlacement(shifted, accepted, ctx).ok ? shifted : null;
    } else if (
      checkPlacement(shifted, accepted, ctx).ok &&
      !blocksDoorway(shifted, ctx, DOOR_KEEP_DEPTH)
    ) {
      // (legal is not enough for an item the move puts in the way in through a door
      placed = shifted;
    } else {
      // the same facing first: a piece the move only nudged out of a doorway keeps facing the way
      // it did
      placed =
        findPlacement(shifted, accepted, ctx, { rotations: [shifted.rot] }) ??
        findPlacement(shifted, accepted, ctx);
      if (!placed) {
        const r = newRoom.rect;
        const maxRadius = Math.hypot(r.maxX - r.minX, r.maxZ - r.minZ) + 6;
        placed =
          findPlacement(shifted, accepted, ctx, { maxRadius, rotations: [shifted.rot] }) ??
          findPlacement(shifted, accepted, ctx, { maxRadius });
      }
    }
    if (!placed) {
      inventory.push(it.uid);
      continue;
    }
    if (placed.x !== it.x || placed.z !== it.z || placed.rot !== it.rot) {
      moved.push({ uid: it.uid, roomId: placed.roomId, x: placed.x, z: placed.z });
    }
    translated.set(it.uid, placed);
    accepted.push(placed);
  }

  const old = new Map(from.rooms.map((r) => [r.roomId, r]));
  const rooms = ctx.rooms.map((room) => ({
    roomId: room.id,
    floorMat: old.get(room.id)?.floorMat ?? null,
    wallMat: old.get(room.id)?.wallMat ?? null,
    items: accepted.filter((a) => a.roomId === room.id),
  }));
  // the user's room names follow the rooms that the new tier still has (room ids are stable)
  const roomNames = cleanRoomNames(from.roomNames, ctx.rooms);
  return {
    layout: {
      schema: 2,
      tier: toBp.tier,
      expansions: kept,
      rooms,
      ...(Object.keys(roomNames).length > 0 ? { roomNames } : {}),
      revision: from.revision,
    },
    inventory,
    moved,
    folded,
    dropped,
  };
}
