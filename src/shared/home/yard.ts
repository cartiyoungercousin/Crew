// The yard's own placement rules (Crew House)

import { isOutdoorKind, roomsOf, type Blueprint, type BlueprintRoom } from './blueprint';
import type { CatalogItem } from './catalog';
import { isBike } from './catalogExtras';
import { rectsOverlap, snap, type Rect } from './geometry';
import {
  checkPlacement,
  itemFootprint,
  type CatalogLookup,
  type HomeLayout,
  type PlacedItem,
  type PlacementContext,
} from './layout';
import { findPlacement } from './placement';
import { isCar, parkingSpotOf, parkingSpotsOf, type ParkingSpot } from './parking';

export const APPROACH_HALF = 1.25;
export const YARD_DOOR_DEPTH = 1.75;
export const YARD_SPACING: Readonly<Record<string, number>> = {
  lampPost: 4,
  parkBench: 2.5,
  basketballHoop: 4,
  mailbox: 4,
  firePit: 4,
};
export const MAZE_GROUND: Readonly<Partial<Record<string, Rect>>> = {
  tower: { minX: 9.5, maxX: 18.5, minZ: 37.6, maxZ: 44.6 },
  // (east of the street's own tree in the back corner, which grew up through the hedges)
  skyscraper: { minX: 7.2, maxX: 18.2, minZ: 35.2, maxZ: 44.2 },
};
/** the woodland walk down the side of those gardens, with the way to it from the maze */
export const WOODLAND_GROUND: Readonly<Partial<Record<string, Rect>>> = {
  tower: { minX: 2.4, maxX: 9.4, minZ: 21, maxZ: 37.6 },
  skyscraper: { minX: 2.4, maxX: 12, minZ: 19, maxZ: 35.2 },
};
export const MAZE_FRONT = 1.6;
// From this height (m) a thing hides the garden behind it.
export const TALL = 1.6;
/** How far out of a back door the view stays open (m) */
export const VIEW_DEPTH = 7.5;
export const HOOP_COURT = { w: 3.6, d: 4.5 };
export const LOGS_REACH = 5;
const FRONTAGE: Rect = { minX: 0, maxX: 60, minZ: 0, maxZ: 1.3 };
const HOUSE_PAVING: ReadonlySet<string> = new Set(['pathStones', 'driveway', 'stepStones']);

const inside = (r: Rect, x: number, z: number): boolean =>
  x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

export function yardRooms(bp: Blueprint, expansions: readonly string[] = []): BlueprintRoom[] {
  return roomsOf(bp, expansions, 0).filter((r) => isOutdoorKind(r.kind));
}

export function yardKeepClear(bp: Blueprint, expansions: readonly string[] = []): Rect[] {
  const outdoor = new Set(yardRooms(bp, expansions).map((r) => r.id));
  const out: Rect[] = [];
  const gx = bp.gate.at.x;
  const ground = bp.floors.find((f) => f.level === 0);
  for (const d of ground?.doors ?? []) {
    const [a, b] = d.rooms;
    if (!outdoor.has(a) && !outdoor.has(b)) continue;
    // (a narrow door needs elbow room, a wide opening is its own)
    const half = d.width / 2 + (d.width < 2 ? 0.25 : 0);
    if (d.axis === 'z') {
      out.push({
        minX: d.center - half,
        maxX: d.center + half,
        minZ: d.at - YARD_DOOR_DEPTH,
        maxZ: d.at + YARD_DOOR_DEPTH,
      });
      // the front door: the whole way from the gate, and the porch either side of it
      if (d.at < 10 && Math.abs(d.center - gx) < 2) {
        const half2 = Math.max(APPROACH_HALF, half);
        out.push({
          minX: Math.min(gx, d.center) - half2,
          maxX: Math.max(gx, d.center) + half2,
          minZ: 0,
          maxZ: d.at,
        });
        if (bp.style === 'cottage' || bp.style === 'house')
          out.push({ minX: d.center - 2.1, maxX: d.center + 2.1, minZ: d.at - 2.4, maxZ: d.at });
      }
    } else
      out.push({
        minX: d.at - YARD_DOOR_DEPTH,
        maxX: d.at + YARD_DOOR_DEPTH,
        minZ: d.center - half,
        maxZ: d.center + half,
      });
  }
  for (const s of parkingSpotsOf(bp))
    out.push(s.outdoors ? { ...s.rect, minZ: Math.min(s.rect.minZ, 0) } : s.rect);
  return out;
}

export function poolBasin(room: Rect): Rect {
  const [w, d] = [room.maxX - room.minX - 4, room.maxZ - room.minZ - 4].map((v) =>
    Math.floor(v + 1e-6),
  ) as [number, number];
  const [x, z] = [room.minX + 2, room.minZ + 2];
  return { minX: x, maxX: x + w, minZ: z, maxZ: z + d };
}

export function overWater(itemId: string, fp: Rect, water: Rect): boolean {
  if (!rectsOverlap(fp, water)) return false;
  if (itemId !== 'poolUmbrella') return true;
  const [x, z] = [(fp.minX + fp.maxX) / 2, (fp.minZ + fp.maxZ) / 2];
  const dx = Math.max(water.minX - x, 0, x - water.maxX);
  const dz = Math.max(water.minZ - z, 0, z - water.maxZ);
  return Math.hypot(dx, dz) < (fp.maxX - fp.minX) / 2;
}

export interface YardView {
  x: number;
  z: number;
  dx: number;
  dz: number;
  half: number;
}

export function yardViews(bp: Blueprint, expansions: readonly string[] = []): YardView[] {
  const rooms = new Map(roomsOf(bp, expansions, 0).map((r) => [r.id, r]));
  const out: YardView[] = [];
  for (const d of bp.floors.find((f) => f.level === 0)?.doors ?? []) {
    if (d.axis === 'z' && d.at < 10) continue;
    const pair = d.rooms.map((id) => rooms.get(id));
    const open = pair.filter((r): r is BlueprintRoom => !!r && isOutdoorKind(r.kind));
    // (from the deck or the patio the view goes on to the lawn: the room further back)
    const to = open.sort((a, b) => b.rect.minZ - a.rect.minZ)[0];
    if (!to) continue;
    const mid =
      d.axis === 'z' ? (to.rect.minZ + to.rect.maxZ) / 2 : (to.rect.minX + to.rect.maxX) / 2;
    const s = mid > d.at ? 1 : -1;
    out.push(
      d.axis === 'z'
        ? { x: d.center, z: d.at, dx: 0, dz: s, half: d.width / 2 }
        : { x: d.at, z: d.center, dx: s, dz: 0, half: d.width / 2 },
    );
  }
  return out;
}

export function viewLine(v: YardView): Rect {
  const h = v.half + 0.1;
  const [x2, z2] = [v.x + v.dx * VIEW_DEPTH, v.z + v.dz * VIEW_DEPTH];
  return {
    minX: Math.min(v.x, x2) - Math.abs(v.dz) * h,
    maxX: Math.max(v.x, x2) + Math.abs(v.dz) * h,
    minZ: Math.min(v.z, z2) - Math.abs(v.dx) * h,
    maxZ: Math.max(v.z, z2) + Math.abs(v.dx) * h,
  };
}

export function inFullView(p: { x: number; z: number }, v: YardView): boolean {
  const ahead = (p.x - v.x) * v.dx + (p.z - v.z) * v.dz;
  const aside = Math.abs((p.x - v.x) * v.dz) + Math.abs((p.z - v.z) * v.dx);
  return ahead > 0 && ahead < VIEW_DEPTH && aside < v.half + 1 + ahead * 0.5;
}

export function hoopCourt(it: { x: number; z: number; rot: number }): Rect {
  const a = (it.rot * Math.PI) / 180;
  const [fx, fz] = [Math.round(Math.sin(a)), Math.round(Math.cos(a))];
  const h = HOOP_COURT.w / 2;
  const [x2, z2] = [it.x + fx * HOOP_COURT.d, it.z + fz * HOOP_COURT.d];
  return {
    minX: Math.min(it.x, x2) - Math.abs(fz) * h,
    maxX: Math.max(it.x, x2) + Math.abs(fz) * h,
    minZ: Math.min(it.z, z2) - Math.abs(fx) * h,
    maxZ: Math.max(it.z, z2) + Math.abs(fx) * h,
  };
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.z - b.z);

export function crowdedBy(it: PlacedItem, others: readonly PlacedItem[]): PlacedItem[] {
  const min = YARD_SPACING[it.itemId];
  if (min === undefined) return [];
  return others.filter((o) => o.uid !== it.uid && o.itemId === it.itemId && dist(o, it) < min);
}

export interface TidyResult {
  layout: HomeLayout;
  /** pieces with no place left on this lot (they wait in the inventory) */
  stored: string[];
  moved: string[];
}

export const YARD_RULES_VERSION = 3;

export interface TidyOptions {
  fromHouse?: (uid: string) => boolean;
  arriving?: boolean;
  carsOnly?: boolean;
  /** pieces that stay exactly where they stand (an arrangement already kept by today's rules) */
  keep?: (uid: string) => boolean;
}

function spotFor(it: PlacedItem, cat: CatalogItem, free: readonly ParkingSpot[]): ParkingSpot[] {
  const want = isCar(cat) ? 'car' : 'bike';
  return free
    .filter((s) => s.size === want)
    .sort(
      (a, b) =>
        Number(dist(b, it) < 3) - Number(dist(a, it) < 3) ||
        Number(b.outdoors) - Number(a.outdoors) ||
        dist(a, it) - dist(b, it),
    );
}

// Put a layout's yard right
export function tidyYard(
  layout: HomeLayout,
  bp: Blueprint,
  ctx: PlacementContext,
  opts: TidyOptions = {},
): TidyResult {
  const catalog: CatalogLookup = ctx.catalog;
  const all = layout.rooms.flatMap((r) => r.items);
  const yards = new Map(yardRooms(bp, layout.expansions).map((r) => [r.id, r]));
  const fromHouse = opts.fromHouse ?? (() => false);
  const vehicle = (it: PlacedItem): boolean => catalog(it.itemId)?.category === 'car';
  const mine = (it: PlacedItem): boolean =>
    vehicle(it) || (!opts.carsOnly && yards.has(it.roomId) && !it.on && !opts.keep?.(it.uid));
  const accepted = all.filter((it) => !mine(it) && !it.on);
  const riders = all.filter((it) => it.on);
  const stored: string[] = [];
  const moved: string[] = [];
  const before = new Map(all.map((it) => [it.uid, it]));
  const accept = (it: PlacedItem): void => {
    accepted.push(it);
    const was = before.get(it.uid);
    if (was && (was.x !== it.x || was.z !== it.z || was.rot !== it.rot || was.roomId !== it.roomId))
      moved.push(it.uid);
  };

  // 1. vehicles. The ones already parked keep their spot, then the others take what is free.
  const free = [...parkingSpotsOf(bp)];
  const vehicles = all.filter((it) => vehicle(it));
  const later: PlacedItem[] = [];
  for (const it of vehicles) {
    const cat = catalog(it.itemId) as CatalogItem;
    const spot = parkingSpotOf(it, cat, free);
    if (spot) free.splice(free.indexOf(spot), 1);
    if (spot) accept(it);
    else later.push(it);
  }
  for (const it of later) {
    const cat = catalog(it.itemId) as CatalogItem;
    let placed: PlacedItem | null = null;
    for (const s of spotFor(it, cat, free)) {
      const at = { ...it, roomId: s.roomId, x: snap(s.x), z: snap(s.z), rot: s.rot };
      // (furniture in the way of a parking spot moves in step 2, so only cars and what stays put
      // count here)
      if (!checkPlacement(at, accepted, ctx).ok) continue;
      placed = at;
      free.splice(free.indexOf(s), 1);
      break;
    }
    // a bike leans anywhere it stands legally
    if (!placed && isBike(cat.tags) && checkPlacement(it, accepted, ctx).ok) placed = it;
    if (placed) accept(placed);
    else stored.push(it.uid);
  }

  // 2. everything else on the ground outside
  if (!opts.carsOnly) {
    const clear = yardKeepClear(bp, layout.expansions);
    const maze = MAZE_GROUND[bp.tier];
    // (and the lawn before its entrance)
    const walk = WOODLAND_GROUND[bp.tier];
    const reserved = [
      FRONTAGE,
      ...(maze ? [{ ...maze, minZ: maze.minZ - MAZE_FRONT }] : []),
      ...(walk ? [walk] : []),
    ];
    const onReserved = (it: PlacedItem): boolean => {
      const fp = itemFootprint(it, catalog(it.itemId));
      return !!fp && reserved.some((r) => rectsOverlap(r, fp));
    };
    const homes = bp.starter.filter((s) => yards.has(s.roomId));
    const taken = new Set<string>();
    const bought = opts.arriving
      ? []
      : all.filter((it) => mine(it) && !vehicle(it) && !fromHouse(it.uid));
    const fixed = (bp.fixtures ?? []).filter((f) => f.level === 0).map((f) => f.rect);
    const views = yardViews(bp, layout.expansions);
    const lines = views.map(viewLine);
    const isHoop = (it: PlacedItem): boolean => it.itemId === 'basketballHoop';
    const isLogs = (it: PlacedItem): boolean => it.itemId === 'logStack';
    const tall = (it: PlacedItem): boolean => (catalog(it.itemId)?.height ?? 0) >= TALL;
    const courts = (): Rect[] => accepted.filter(isHoop).map(hoopCourt);
    const hoopFits = (it: PlacedItem): boolean => {
      const court = hoopCourt(it);
      const room = yards.get(it.roomId)?.rect;
      return (
        Math.cos((it.rot * Math.PI) / 180) < 0.5 &&
        !views.some((v) => inFullView(it, v)) &&
        !!room &&
        court.minX >= room.minX &&
        court.maxX <= room.maxX &&
        court.minZ >= room.minZ &&
        court.maxZ <= room.maxZ &&
        ![...reserved, ...fixed, ...clear].some((r) => rectsOverlap(r, court)) &&
        ![...accepted, ...bought].some((o) => {
          const fp = o.uid === it.uid || o.on ? null : itemFootprint(o, catalog(o.itemId));
          return !!fp && rectsOverlap(fp, court);
        })
      );
    };
    const poolRoom = [...yards.values()].find((r) => r.kind === 'pool');
    const water = poolRoom ? poolBasin(poolRoom.rect) : null;
    const floats = (it: PlacedItem): boolean => catalog(it.itemId)?.activity === 'swim';
    const dry = (it: PlacedItem): boolean => {
      const fp = itemFootprint(it, catalog(it.itemId));
      if (!water || !fp || it.roomId !== poolRoom?.id) return true;
      return floats(it)
        ? fp.minX >= water.minX &&
            fp.maxX <= water.maxX &&
            fp.minZ >= water.minZ &&
            fp.maxZ <= water.maxZ
        : !overWater(it.itemId, fp, water);
    };
    const fine = (it: PlacedItem): boolean => {
      if (!checkPlacement(it, accepted, ctx).ok || !dry(it)) return false;
      const fp = itemFootprint(it, catalog(it.itemId));
      if (fp && clear.some((c) => rectsOverlap(c, fp))) return false;
      // (how the garden looks from the door is the user's own choice for what they bought and put
      // there)
      if (opts.arriving || fromHouse(it.uid)) {
        if (isHoop(it) && !hoopFits(it)) return false;
        if (fp && !isHoop(it) && tall(it) && lines.some((v) => rectsOverlap(v, fp))) return false;
        if (fp && !isHoop(it) && courts().some((c) => rectsOverlap(c, fp))) return false;
      }
      return crowdedBy(it, accepted).length === 0;
    };
    // the place this house has for a piece that came with a house
    const goHome = (it: PlacedItem): boolean => {
      if (!fromHouse(it.uid)) return false;
      for (const home of homes) {
        if (home.itemId !== it.itemId || taken.has(home.key)) continue;
        const at = { ...it, roomId: home.roomId, x: home.x, z: home.z, rot: home.rot };
        if (!fine(at)) continue;
        taken.add(home.key);
        accept(at);
        return true;
      }
      return false;
    };
    const wait: PlacedItem[] = [];
    // (the hoop first: the lawn before it stays open for it, but for what the user bought and put
    // there)
    for (const it of [...all.filter(isHoop), ...all.filter((it) => !isHoop(it))]) {
      if (!mine(it) || vehicle(it)) continue;
      const room = yards.get(it.roomId) as BlueprintRoom;
      // (a house's own front path, and paving this house has no place for: the last house's
      // stepping stones)
      if (
        HOUSE_PAVING.has(it.itemId) &&
        fromHouse(it.uid) &&
        (room.rect.minZ < 1 || !homes.some((h) => h.itemId === it.itemId))
      ) {
        stored.push(it.uid);
        continue;
      }
      // (a hoop that must move has its own place before anything else settles there)
      if (!(opts.arriving || (isHoop(it) && !fine(it))) || !goHome(it)) wait.push(it);
    }
    // what stands well stays, then the others look for the nearest place that is right
    const homeless: PlacedItem[] = [];
    for (const it of wait)
      if (fine(it) && !(fromHouse(it.uid) && onReserved(it))) accept(it);
      else homeless.push(it);
    // a fire and the seats round it move together: the nearest place that takes them all
    const movedAs = new Set<string>();
    for (const pit of all.filter((it) => it.itemId === 'firePit' && mine(it))) {
      const seats = homeless.filter(
        (it) => it.uid === pit.uid || (it.itemId === 'stumpSeat' && dist(it, pit) < 3),
      );
      // (a fire that found the place this house has for it stays there)
      if (seats.length === 0 || moved.includes(pit.uid)) continue;
      const ring = all.filter(
        (it) =>
          mine(it) && (it.uid === pit.uid || (it.itemId === 'stumpSeat' && dist(it, pit) < 3)),
      );
      const inRing = new Set(ring.map((it) => it.uid));
      const others = accepted.filter((it) => !inRing.has(it.uid));
      const steps: { dx: number; dz: number }[] = [];
      for (let dx = -10; dx <= 10; dx += 0.5)
        for (let dz = -10; dz <= 10; dz += 0.5) steps.push({ dx, dz });
      steps.sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
      const to = steps.find(({ dx, dz }) =>
        ring.every((it) => {
          const at = { ...it, x: it.x + dx, z: it.z + dz };
          const fp = itemFootprint(at, catalog(at.itemId));
          return (
            !!fp &&
            !clear.some((c) => rectsOverlap(c, fp)) &&
            !courts().some((c) => rectsOverlap(c, fp)) &&
            !onReserved(at) &&
            checkPlacement(at, others, ctx).ok
          );
        }),
      );
      if (!to) continue;
      for (const it of ring) {
        const k = accepted.findIndex((a) => a.uid === it.uid);
        if (k >= 0) accepted.splice(k, 1);
        movedAs.add(it.uid);
      }
      for (const it of ring) accept({ ...it, x: it.x + to.dx, z: it.z + to.dz });
    }
    const front = [...yards.values()].find((r) => r.kind === 'yard' && r.rect.minZ < 1);
    for (const it of homeless) {
      if (movedAs.has(it.uid) || goHome(it)) continue;
      const min = YARD_SPACING[it.itemId] ?? 0;
      const f = catalog(it.itemId)?.footprint;
      const reach = min - Math.min(f?.w ?? 0, f?.d ?? 0) / 2;
      const avoid = [
        ...clear,
        ...reserved,
        ...(isHoop(it) ? [] : courts()),
        ...(tall(it) && !isHoop(it) ? lines : []),
        ...accepted
          .filter((o) => min > 0 && o.itemId === it.itemId)
          .map((o) => ({
            minX: o.x - reach,
            maxX: o.x + reach,
            minZ: o.z - reach,
            maxZ: o.z + reach,
          })),
      ];
      const spot =
        (isHoop(it)
          ? null
          : findPlacement(it, accepted, ctx, {
              avoid,
              rotations: [it.rot],
              maxRadius: 10,
              accept: dry,
            })) ??
        findPlacement(it, accepted, ctx, {
          avoid,
          maxRadius: isHoop(it) ? 16 : 10,
          accept: isHoop(it) ? hoopFits : dry,
        }) ??
        // (a tree the new back garden has no room for grows on the front lawn: a castle's walled
        // garden is small)
        (opts.arriving && front && catalog(it.itemId)?.category === 'plant'
          ? findPlacement(
              { ...it, roomId: front.id, z: (front.rect.minZ + front.rect.maxZ) / 2 },
              accepted,
              ctx,
              { avoid, rotations: [it.rot], maxRadius: 20 },
            )
          : null);
      if (spot) accept(spot);
      else stored.push(it.uid);
    }
    // the house's log stack and stump seats stand by the fire, wherever that is now
    const pits = accepted.filter((it) => it.itemId === 'firePit');
    const pit = pits[0];
    if (pit)
      for (const it of accepted.filter((it) => mine(it) && fromHouse(it.uid))) {
        const reach = isLogs(it) ? LOGS_REACH : it.itemId === 'stumpSeat' ? 3 : 0;
        if (!reach || pits.some((p) => dist(p, it) <= reach)) continue;
        accepted.splice(accepted.indexOf(it), 1);
        const k = moved.indexOf(it.uid);
        if (k >= 0) moved.splice(k, 1);
        const spot = [
          [-3, -2],
          [3, -2],
          [-3, 2],
          [3, 2],
        ]
          .map(([dx, dz]) =>
            findPlacement(
              {
                ...it,
                roomId: pit.roomId,
                x: pit.x + ((dx as number) * reach) / LOGS_REACH,
                z: pit.z + ((dz as number) * reach) / LOGS_REACH,
              },
              accepted,
              ctx,
              {
                avoid: [...clear, ...reserved, ...courts()],
                maxRadius: 2,
                accept: (c) => dist(c, pit) <= reach && dist(c, pit) > 1.5,
              },
            ),
          )
          .find((s) => s !== null);
        if (spot) accept(spot);
        else stored.push(it.uid);
      }
  }

  // what stood on a moved piece goes with it (by the same shift); on a stored one, into the
  // inventory too
  const now = new Map(accepted.map((it) => [it.uid, it]));
  for (const it of riders) {
    const host = now.get(it.on as string);
    const was = before.get(it.on as string);
    if (!host || !was || host.rot !== was.rot) {
      if (host && was) {
        accepted.push(it);
        if (!checkPlacement(it, accepted, ctx).ok) {
          accepted.pop();
          stored.push(it.uid);
        }
      } else stored.push(it.uid);
      continue;
    }
    accept({
      ...it,
      roomId: host.roomId,
      x: snap(it.x + host.x - was.x),
      z: snap(it.z + host.z - was.z),
    });
  }
  const done = new Map(accepted.map((it) => [it.uid, it]));
  return {
    // (the pieces keep their order: a layout with nothing to tidy comes back the same)
    layout: {
      ...layout,
      rooms: layout.rooms.map((r) => ({
        ...r,
        items: all.flatMap((it) => {
          const p = done.get(it.uid);
          return p && p.roomId === r.roomId ? [p] : [];
        }),
      })),
    },
    stored,
    moved,
  };
}

/** Is a point on one of the lot's clear ways? */
export function onKeepClear(x: number, z: number, clear: readonly Rect[]): boolean {
  return clear.some((r) => inside(r, x, z));
}
