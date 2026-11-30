import { OUTDOOR_KINDS, roomsOf, type Blueprint } from './blueprint';
import { homeComfort, type ComfortReport } from './comfort';
import type { CatalogLookup, HomeLayout } from './layout';

export function layoutComfort(
  layout: Pick<HomeLayout, 'rooms' | 'expansions'>,
  blueprint: Blueprint,
  catalog: CatalogLookup,
): ComfortReport {
  const rooms = roomsOf(blueprint, layout.expansions);
  return homeComfort(
    layout.rooms.map((rl) => {
      const room = rooms.find((r) => r.id === rl.roomId);
      return {
        roomId: rl.roomId,
        rect: room?.rect ?? { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
        outdoor: room ? OUTDOOR_KINDS.includes(room.kind) : false,
        items: rl.items.map((it) => ({
          itemId: it.itemId,
          comfort: catalog(it.itemId)?.comfort ?? 0,
        })),
      };
    }),
  );
}
