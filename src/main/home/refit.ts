import { roomsOf, type Blueprint } from '@shared/home/blueprint';
import { seatsOf } from '@shared/home/catalog';
import { CHAIRS, isInterior } from '@shared/home/interiorRules';
import { checkPlacement, type PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { isCar } from '@shared/home/parking';
import { goodSpot, settleItems, spotElsewhere } from '@shared/home/tidy';
import type { CatalogStore } from './catalogStore';
import { buildStarter, type StarterItem } from './starterLayout';

export interface RefitInput {
  catalog: CatalogStore;
  blueprint: Blueprint;
  expansions: readonly string[];
  newId: () => string;
  placed: readonly PlacedItem[];
  spare: readonly { uid: string; itemId: string; variant: string | null }[];
  bought: (uid: string) => boolean;
  pins: Readonly<Record<string, string>>;
}

export interface RefitResult {
  items: PlacedItem[];
  /** Of those, the ones made new (they have no item row yet) */
  created: StarterItem[];
  stored: string[];
  pins: Record<string, string>;
}

const ONE_A_ROOM = new Set(['fireplace', 'cabinetTelevision']);
/** What goes with a sofa */
const SET = new Set(['tableCoffee', 'rugRectangle']);

const dist = (a: PlacedItem, b: PlacedItem): number =>
  a.roomId === b.roomId ? Math.hypot(a.x - b.x, a.z - b.z) : 1e6;

export function refitRooms(input: RefitInput): RefitResult {
  const { catalog, blueprint, expansions, placed, bought } = input;
  const ctx = placementContextFor(blueprint, expansions, catalog.lookup);
  // the rooms the design furnishes (a room slot it says nothing about keeps what the user has
  // there)
  const designed = new Set(blueprint.starter.map((e) => e.roomId));
  const rooms = new Set(
    roomsOf(blueprint, expansions)
      .filter((r) => isInterior(r) && designed.has(r.id))
      .map((r) => r.id),
  );
  const outside = placed.filter((i) => !rooms.has(i.roomId));
  const inside = placed.filter((i) => rooms.has(i.roomId));
  // (a car stays with its driver whoever paid for it)
  const kept = (i: PlacedItem): boolean => bought(i.uid) || isCar(catalog.lookup(i.itemId));
  const mine = inside.filter(kept);
  const free = inside.filter((i) => !kept(i));

  // 1. the design, with the free pieces at hand in the places that want them (the nearest first
  const design = buildStarter({
    catalog,
    blueprint,
    newId: input.newId,
    expansions,
    onlyRooms: rooms,
    existing: outside,
    source: 'tier',
  }).items;
  const left = new Map(free.map((i) => [i.uid, i]));
  const spare = new Map(input.spare.map((i) => [i.uid, i]));
  const created = new Map<string, StarterItem>();
  // a room has one hearth and one TV: the user's own stands where the design has its, never beside
  // it
  const inPlace = new Set<string>();
  let items: PlacedItem[] = design.map((want) => {
    const theirs = ONE_A_ROOM.has(want.itemId)
      ? mine.find(
          (i) => i.itemId === want.itemId && i.roomId === want.roomId && !inPlace.has(i.uid),
        )
      : undefined;
    if (theirs) {
      inPlace.add(theirs.uid);
      return { ...theirs, x: want.x, z: want.z, rot: want.rot };
    }
    let best: PlacedItem | null = null;
    for (const have of left.values())
      if (have.itemId === want.itemId && (!best || dist(have, want) < dist(best, want)))
        best = have;
    const got = best ?? [...spare.values()].find((s) => s.itemId === want.itemId);
    const { source: _source, key: _key, ...at } = want;
    if (!got) {
      created.set(want.uid, want);
      return at;
    }
    left.delete(got.uid);
    spare.delete(got.uid);
    return { ...at, uid: got.uid, variant: got.variant ?? at.variant };
  });

  // 2. the bought pieces, the large ones first; what stands on another piece comes after it
  const stored: string[] = [...left.keys()];
  const mineIds = new Set(mine.map((i) => i.uid));
  const essential = (i: PlacedItem): boolean =>
    mineIds.has(i.uid) || CHAIRS.has(i.itemId) || seatsOf(catalog.lookup(i.itemId)) > 0;
  // (what makes the room what it is
  const core = (i: PlacedItem): boolean =>
    essential(i) ||
    ONE_A_ROOM.has(i.itemId) ||
    SET.has(i.itemId) ||
    !!catalog.lookup(i.itemId)?.rest;
  const order = mine
    .filter((i) => !inPlace.has(i.uid))
    .sort((a, b) => (a.on ? 1 : 0) - (b.on ? 1 : 0));
  for (const it of order) {
    const others = [...outside, ...items];
    if (it.on) {
      const spot = onSurface(it, items, (c) => checkPlacement(c, others, ctx).ok);
      if (spot) items.push(spot);
      else stored.push(it.uid);
      continue;
    }
    const spot =
      goodSpot(it, others, ctx) ??
      goodSpot(it, others.filter(core), ctx) ??
      spotElsewhere(it, others, ctx) ??
      goodSpot(it, others.filter(essential), ctx);
    // (nowhere even so: settleItems below looks in the other rooms)
    items.push(spot ?? it);
  }

  // 3. free pieces make way for the bought ones, then everything settles together
  const freeOnly = settleItems(
    items,
    ctx,
    () => false,
    (uid) => !mineIds.has(uid),
  );
  const settled = settleItems(freeOnly.items, ctx, (uid) => mineIds.has(uid));
  items = settled.items;
  for (const uid of [...freeOnly.removed, ...settled.removed])
    if (created.has(uid)) created.delete(uid);
    else stored.push(uid);

  const all = [...outside, ...items];
  return {
    items: all,
    created: items.flatMap((i) => {
      const made = created.get(i.uid);
      return made ? [{ ...i, source: made.source, key: made.key }] : [];
    }),
    stored,
    pins: movePins(input, all),
  };
}

// `it` on the piece it stood on, or on another of its room that has room for it.
function onSurface(
  it: PlacedItem,
  items: readonly PlacedItem[],
  ok: (candidate: PlacedItem) => boolean,
): PlacedItem | null {
  if (items.some((h) => h.uid === it.on) && ok(it)) return it;
  const hosts = items
    .filter((h) => h.roomId === it.roomId)
    .sort((a, b) => dist(a, it) - dist(b, it));
  for (const h of hosts) {
    const at: PlacedItem = { ...it, x: h.x, z: h.z, on: h.uid };
    if (ok(at)) return at;
  }
  return null;
}

function movePins(input: RefitInput, items: readonly PlacedItem[]): Record<string, string> {
  const spots = items.filter((i) => seatsOf(input.catalog.lookup(i.itemId)) > 0);
  const room = new Map(input.placed.map((i) => [i.uid, i.roomId]));
  const taken = new Map<string, number>();
  const take = (agentId: string, uid: string): void => {
    out[agentId] = uid;
    taken.set(uid, (taken.get(uid) ?? 0) + 1);
  };
  const open = (i: PlacedItem): boolean =>
    (taken.get(i.uid) ?? 0) < seatsOf(input.catalog.lookup(i.itemId));
  const out: Record<string, string> = {};
  const homeless: [string, string][] = [];
  for (const [agentId, uid] of Object.entries(input.pins)) {
    const same = spots.find((s) => s.uid === uid && open(s));
    if (same) take(agentId, uid);
    else homeless.push([agentId, uid]);
  }
  for (const [agentId, uid] of homeless) {
    const at = room.get(uid);
    const spot = spots.find((s) => s.roomId === at && open(s)) ?? spots.find(open);
    if (spot) take(agentId, spot.uid);
  }
  return out;
}
