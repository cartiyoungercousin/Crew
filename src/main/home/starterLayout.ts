// Starter furnishing (Crew House A9 #11)

import type { Blueprint } from '@shared/home/blueprint';
import { MIN_WORK_SEATS } from '@shared/home/blueprint';
import { seatsOf } from '@shared/home/catalog';
import { snap } from '@shared/home/geometry';
import { checkPlacement, type PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { goodSpot } from '@shared/home/tidy';
import type { CatalogStore } from './catalogStore';

export interface StarterItem extends PlacedItem {
  source: 'starter' | 'tier';
  key: string;
}

export interface StarterOptions {
  catalog: CatalogStore;
  blueprint: Blueprint;
  newId: () => string;
  expansions?: readonly string[];
  /** Only furnish these rooms (an upgrade: the rooms that are new). Default: every room. */
  onlyRooms?: ReadonlySet<string>;
  // Starter entries to leave out (an upgrade into a refurnished room: the pieces the room already
  // holds)
  skipKeys?: ReadonlySet<string>;
  existing?: readonly PlacedItem[];
  source?: 'starter' | 'tier';
}

export interface StarterResult {
  items: StarterItem[];
  problems: string[];
}

export function buildStarter(opts: StarterOptions): StarterResult {
  const { catalog, blueprint } = opts;
  const ctx = placementContextFor(blueprint, opts.expansions ?? [], catalog.lookup);
  const roomIds = new Set(ctx.rooms.map((r) => r.id));
  const source = opts.source ?? 'starter';
  const placed: StarterItem[] = [];
  const problems: string[] = [];
  const obstacles = (): PlacedItem[] => [...(opts.existing ?? []), ...placed];

  // work spots first, so decor never takes a seat's place
  const entries = blueprint.starter
    .filter(
      (e) =>
        roomIds.has(e.roomId) &&
        (!opts.onlyRooms || opts.onlyRooms.has(e.roomId)) &&
        !opts.skipKeys?.has(e.key),
    )
    .map((e, order) => ({ e, order, seat: seatsOf(catalog.lookup(e.itemId)) > 0 ? 0 : 1 }))
    .sort((a, b) => a.seat - b.seat || a.order - b.order);

  for (const { e, seat } of entries) {
    const cat = catalog.lookup(e.itemId);
    if (!cat) {
      problems.push(`the catalog has no ${e.itemId}`);
      continue;
    }
    const base: PlacedItem = {
      uid: opts.newId(),
      itemId: cat.id,
      roomId: e.roomId,
      x: snap(e.x),
      z: snap(e.z),
      rot: e.rot,
      variant: e.variant ?? null,
    };
    // The blueprint's own spot when it is legal (the tiers are authored to the 0.25 grid)
    const spot = checkPlacement(base, obstacles(), ctx).ok
      ? base
      : (goodSpot(base, obstacles(), ctx) ?? findPlacement(base, obstacles(), ctx));
    // Decor that cannot be legal is simply left out; a work seat is a reason to report.
    if (spot) placed.push({ ...spot, source, key: e.key });
    else if (seat === 0) problems.push(`no legal place for ${e.key}`);
  }
  return { items: placed, problems };
}

/** Work seats of a list of starter items */
export function starterSeats(items: readonly PlacedItem[], catalog: CatalogStore): number {
  return items.reduce((n, i) => n + seatsOf(catalog.lookup(i.itemId)), 0);
}

export function seatProblems(items: readonly PlacedItem[], catalog: CatalogStore): string[] {
  const seats = starterSeats(items, catalog);
  return seats >= MIN_WORK_SEATS
    ? []
    : [`the starter seats ${seats} agents, not ${MIN_WORK_SEATS}`];
}
