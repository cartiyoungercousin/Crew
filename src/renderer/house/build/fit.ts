import type { BlueprintRoom } from '@shared/home/blueprint';
import type { CatalogItem } from '@shared/home/catalog';
import { GRID, type Rect, type Vec2 } from '@shared/home/geometry';
import { levelOfRoom, type PlacedItem, type PlacementContext } from '@shared/home/layout';
import { ghostAt, placementVerdict, roomRuleText, roomsOnLevel, sizeFit } from './placer';

export interface FitRequest {
  cat: CatalogItem;
  uid: string;
  variant: string | null;
  rot: number;
  level: number;
  mountY?: number;
}

export interface FitSpot {
  at: Vec2;
  item: PlacedItem;
}

export interface FitMap {
  cells: Rect[];
  spots: FitSpot[];
  /** The rooms with at least one spot */
  rooms: string[];
}

export function fitStep(rooms: readonly BlueprintRoom[]): number {
  const area = rooms.reduce(
    (a, r) => a + (r.rect.maxX - r.rect.minX) * (r.rect.maxZ - r.rect.minZ),
    0,
  );
  return area > 1400 ? 1 : area > 500 ? 0.5 : GRID * 2;
}

function roomAllows(cat: CatalogItem, room: BlueprintRoom): boolean {
  return !cat.rooms || cat.rooms.includes(room.kind);
}

export function fitMap(
  req: FitRequest,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
  step?: number,
): FitMap {
  const rooms = roomsOnLevel(ctx, req.level);
  const s = step ?? fitStep(rooms);
  const cells: Rect[] = [];
  const spots: FitSpot[] = [];
  const seen = new Set<string>();
  const roomIds = new Set<string>();
  const verdicts = new Map<string, boolean>();
  for (const room of rooms) {
    if (!roomAllows(req.cat, room)) continue;
    if (sizeFit(req.cat, room, req.rot) === 'too_big') continue;
    const r = room.rect;
    for (let z = r.minZ + s / 2; z < r.maxZ; z += s) {
      for (let x = r.minX + s / 2; x < r.maxX; x += s) {
        const at = { x, z };
        const item = ghostAt(
          {
            cat: req.cat,
            uid: req.uid,
            variant: req.variant,
            rot: req.rot,
            at,
            level: req.level,
            ...(req.mountY !== undefined ? { mountY: req.mountY } : {}),
          },
          others,
          ctx,
        );
        if (item.roomId !== room.id) continue;
        const key = `${item.x}|${item.z}|${item.rot}|${item.on ?? ''}`;
        let ok = verdicts.get(key);
        if (ok === undefined) {
          ok = placementVerdict(item, others, ctx).ok;
          verdicts.set(key, ok);
        }
        if (!ok) continue;
        cells.push({ minX: x - s / 2, maxX: x + s / 2, minZ: z - s / 2, maxZ: z + s / 2 });
        roomIds.add(room.id);
        if (!seen.has(key)) {
          seen.add(key);
          spots.push({ at, item });
        }
      }
    }
  }
  return { cells, spots, rooms: [...roomIds] };
}

export function nearestSpot(map: FitMap, near: Vec2): FitSpot | null {
  let best: FitSpot | null = null;
  let bestD = Infinity;
  for (const s of map.spots) {
    const d = Math.hypot(s.at.x - near.x, s.at.z - near.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** How far (metres) a red ghost may slide to land on a green spot under the cursor */
export const SNAP_REACH = 0.5;

export function snapToFit(
  req: FitRequest,
  at: Vec2,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
  reach = SNAP_REACH,
): PlacedItem | null {
  const steps = Math.round(reach / GRID);
  const tries: { dx: number; dz: number; d: number }[] = [];
  for (let i = -steps; i <= steps; i++)
    for (let k = -steps; k <= steps; k++) {
      const d = Math.hypot(i, k) * GRID;
      if (d > 0 && d <= reach + 1e-9) tries.push({ dx: i * GRID, dz: k * GRID, d });
    }
  tries.sort((a, b) => a.d - b.d);
  for (const t of tries) {
    const item = ghostAt(
      {
        cat: req.cat,
        uid: req.uid,
        variant: req.variant,
        rot: req.rot,
        at: { x: at.x + t.dx, z: at.z + t.dz },
        level: req.level,
        ...(req.mountY !== undefined ? { mountY: req.mountY } : {}),
      },
      others,
      ctx,
    );
    if (placementVerdict(item, others, ctx).ok) return item;
  }
  return null;
}

export function levelCanTake(cat: CatalogItem, level: number, ctx: PlacementContext): boolean {
  if (cat.placeOn === 'none') return false;
  return roomsOnLevel(ctx, level).some(
    (room) =>
      roomAllows(cat, room) &&
      (sizeFit(cat, room, 0) !== 'too_big' || sizeFit(cat, room, 90) !== 'too_big'),
  );
}

export function levelsThatTake(
  cat: CatalogItem,
  levels: readonly number[],
  ctx: PlacementContext,
): number[] {
  return levels.filter((l) => levelCanTake(cat, l, ctx));
}

export interface NoFit {
  // One or two plain sentences for the HUD.
  message: string;
  goTo: { level: number; name: string } | null;
}

export function noFitMessage(
  cat: CatalogItem,
  level: number,
  levels: readonly number[],
  ctx: PlacementContext,
  spotsOn: (level: number) => number,
  levelName: (level: number) => string,
): NoFit {
  const name = cat.name.toLowerCase();
  const here = levelName(level);
  const others = levels
    .filter((l) => l !== level && levelCanTake(cat, l, ctx))
    .sort((a, b) => Math.abs(a - level) - Math.abs(b - level));
  const free = others.find((l) => spotsOn(l) > 0);
  const rule = cat.rooms && cat.rooms.length > 0 ? roomRuleText(cat.rooms) : null;
  if (free !== undefined) {
    const there = levelName(free);
    return {
      message: levelCanTake(cat, level, ctx)
        ? `No free spot for the ${name} on ${place(here)}. There is room on ${place(there)}.`
        : `${rule ?? `The ${name} does not fit on ${place(here)}`}: on ${place(there)}.`,
      goTo: { level: free, name: there },
    };
  }
  const anyRoom = ctx.rooms.some(
    (r) => levels.includes(levelOfRoom(ctx, r.id)) && roomAllows(cat, r),
  );
  if (!anyRoom && rule)
    return {
      message: `${rule}, and this house has none yet. It stays in your storage until it does.`,
      goTo: null,
    };
  return {
    message: `No free spot for the ${name} right now. Put something away (Del) to make room; it waits in your storage.`,
    goTo: null,
  };
}

export function place(name: string): string {
  const low = name.length > 0 ? name[0]!.toLowerCase() + name.slice(1) : name;
  return /^ground|^top/.test(low) ? `the ${low}` : low;
}
