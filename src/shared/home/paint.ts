// Paint ownership (Crew House C8).

import type { Blueprint } from './blueprint';
import { roomsOf } from './blueprint';
import type { CatalogItem } from './catalog';

export function isPaint(item: Pick<CatalogItem, 'category'> | undefined): boolean {
  return item?.category === 'floor' || item?.category === 'wall';
}

export interface OwnedPaintInput {
  catalog: readonly CatalogItem[];
  blueprint: Blueprint;
  expansions: readonly string[];
  ownedItemIds: Iterable<string>;
}

export function ownedPaintIds(input: OwnedPaintInput): Set<string> {
  const owned = new Set<string>(input.ownedItemIds);
  const fromRooms = new Set<string>();
  for (const room of roomsOf(input.blueprint, input.expansions)) {
    if (room.floorMat) fromRooms.add(room.floorMat);
    if (room.wallMat) fromRooms.add(room.wallMat);
  }
  const out = new Set<string>();
  for (const item of input.catalog) {
    if (!isPaint(item)) continue;
    if (item.ownedByDefault || owned.has(item.id) || fromRooms.has(item.id)) out.add(item.id);
  }
  return out;
}
