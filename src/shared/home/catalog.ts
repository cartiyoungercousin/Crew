// Catalog items (Crew House A4.3, schema 2)

import { TIER_IDS, type TierId } from './blueprint';
import type { ActivityKind } from './activities';
import { ACTIVITY_KINDS } from './activities';
import { IssueList, isFiniteNumber, isId, isRecord, type Validated } from './geometry';
import { CURRENCIES, type Money } from './economy';

export const CATEGORIES = [
  'desk',
  'seating',
  'table',
  'storage',
  'decor',
  'plant',
  'light',
  'rug',
  'wall',
  'floor',
  'station',
  'outfit',
  'pet',
  'car',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const LEGACY_UTILITY_ROLES = [
  'whiteboard',
  'inbox',
  'reviewDesk',
  'filingCabinet',
  'coffeeCounter',
  'globe',
  'guardPost',
] as const;
export type LegacyUtilityRole = (typeof LEGACY_UTILITY_ROLES)[number];

export const LEGACY_UTILITY_ITEM_IDS: readonly string[] = [...LEGACY_UTILITY_ROLES];

export const LEGACY_TIER_MAP: Readonly<Record<string, TierId>> = {
  desk: 'cottage',
  studio: 'cottage',
  office: 'house',
  house: 'villa',
  house_garage: 'villa',
};

export type PlaceOn = 'floor' | 'wall' | 'surface' | 'none';

export const MAX_SEATS = 8;
export const REST_KINDS = ['bed', 'sofa'] as const;
export type RestKind = (typeof REST_KINDS)[number];

export interface Variant {
  id: string;
  name: string;
  swatch: string;
}

export interface CatalogItem {
  schema: 2;
  id: string;
  name: string;
  category: Category;
  price: Money | null;
  comfort: number;
  // Furniture def id (assets/environment/<def>/<def>.def.json); null for outfits, pets and paint.
  def: string | null;
  /** Floor footprint (w along x, d along z, before rotation), or null for walk-over/wall/none items */
  footprint: { w: number; d: number; dx?: number; dz?: number } | null;
  height: number;
  placeOn: PlaceOn;
  // Rugs: walkable, may sit under furniture.
  walkable: boolean;
  variants: Variant[];
  tierUnlock: TierId;
  tags: string[];
  // 256 px catalog thumbnail (manifest id, e.g. "ui/catalog/loungeSofa").
  thumbnail: string;
  license: string;
  workSpot?: { seats: number };
  rest?: RestKind;
  activity?: ActivityKind;
  rooms?: string[];
  maxPerHome?: number;
  // Part of the starter set: a new home owns one from day one, and `price` is what buying another
  // costs.
  ownedByDefault?: boolean;
  // Paint items (category 'floor' or 'wall', no model): the colours the painter applies (main
  // first, then trim).
  paint?: { kind: 'floor' | 'wall'; colors: string[] };
}

const LICENSES = /^(CC0-1\.0|CC-BY-[0-9.]+|Crew-Original)$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

export const MAX_COMFORT_PER_ITEM = 30;

export function seatsOf(item: Pick<CatalogItem, 'workSpot'> | undefined): number {
  return item?.workSpot?.seats ?? 0;
}

export function validateCatalogItem(input: unknown): Validated<CatalogItem> {
  const issues = new IssueList();
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as unknown as CatalogItem);
  }
  const it = input as unknown as CatalogItem;
  if (it.schema !== 2) issues.add('schema', 'must be 2');
  if (!isId(it.id)) issues.add('id', 'must be an id');
  if (typeof it.name !== 'string' || it.name.length === 0 || it.name.length > 48)
    issues.add('name', '1-48 characters');
  if (!CATEGORIES.includes(it.category)) issues.add('category', 'unknown category');
  if (it.price !== null) {
    if (
      !isRecord(it.price) ||
      !CURRENCIES.includes(it.price.currency) ||
      !Number.isInteger(it.price.amount) ||
      it.price.amount <= 0
    ) {
      issues.add('price', 'must be null or {currency, amount > 0 (whole)}');
    }
  }
  if (!isFiniteNumber(it.comfort) || it.comfort < 0 || it.comfort > MAX_COMFORT_PER_ITEM) {
    issues.add('comfort', `must be 0-${MAX_COMFORT_PER_ITEM}`);
  }
  if (it.def !== null && !isId(it.def)) issues.add('def', 'must be a def id or null');
  if (!['floor', 'wall', 'surface', 'none'].includes(it.placeOn)) issues.add('placeOn', 'unknown');
  if (it.footprint !== null) {
    if (
      !isRecord(it.footprint) ||
      !(it.footprint.w > 0) ||
      !(it.footprint.d > 0) ||
      it.footprint.w > 12 ||
      it.footprint.d > 12
    ) {
      issues.add('footprint', 'must be null or {w, d} in (0, 12]');
    }
  }
  if (!isFiniteNumber(it.height) || it.height < 0 || it.height > 5)
    issues.add('height', 'must be 0-5');
  if (typeof it.walkable !== 'boolean') issues.add('walkable', 'must be a boolean');
  if (!Array.isArray(it.variants)) issues.add('variants', 'must be an array');
  else {
    const seen = new Set<string>();
    it.variants.forEach((v, i) => {
      if (
        !isRecord(v) ||
        !isId(v.id) ||
        typeof v.name !== 'string' ||
        !HEX.test(String(v.swatch))
      ) {
        issues.add(`variants[${i}]`, 'needs {id, name, swatch #RRGGBB}');
      } else if (seen.has(v.id)) issues.add(`variants[${i}]`, 'duplicate variant id');
      else seen.add(v.id);
    });
  }
  if (!TIER_IDS.includes(it.tierUnlock)) issues.add('tierUnlock', 'unknown tier');
  if (!Array.isArray(it.tags) || !it.tags.every((t) => typeof t === 'string'))
    issues.add('tags', 'must be strings');
  if (typeof it.thumbnail !== 'string' || it.thumbnail.length === 0)
    issues.add('thumbnail', 'required');
  if (typeof it.license !== 'string' || !LICENSES.test(it.license))
    issues.add('license', 'CC0-1.0, CC-BY-x or Crew-Original only');

  // Cross-field rules
  if (it.placeOn === 'floor' && it.footprint === null && !it.walkable) {
    issues.add('footprint', 'a floor item that blocks walking needs a footprint');
  }
  if (it.walkable && it.category !== 'rug' && it.category !== 'floor')
    issues.add('walkable', 'only rugs are walk-over');
  if (it.placeOn === 'none' && !['outfit', 'pet', 'car', 'floor', 'wall'].includes(it.category)) {
    issues.add('placeOn', "'none' is for outfits, pets, cars and paint");
  }
  if (it.workSpot !== undefined) {
    if (
      !isRecord(it.workSpot) ||
      !Number.isInteger(it.workSpot.seats) ||
      it.workSpot.seats < 1 ||
      it.workSpot.seats > MAX_SEATS
    ) {
      issues.add('workSpot', `needs {seats: 1-${MAX_SEATS}}`);
    }
    if (it.category !== 'desk' && it.category !== 'table')
      issues.add('workSpot', "only 'desk' and 'table' items are work spots");
    if (it.placeOn !== 'floor') issues.add('workSpot', 'a work spot stands on the floor');
  }
  if (it.category === 'desk' && it.workSpot === undefined)
    issues.add('workSpot', 'desk items must be work spots');
  if (it.rest !== undefined) {
    if (!REST_KINDS.includes(it.rest)) issues.add('rest', "must be 'bed' or 'sofa'");
    if (it.placeOn !== 'floor') issues.add('rest', 'a bed or sofa stands on the floor');
  }
  if (it.activity !== undefined) {
    if (!ACTIVITY_KINDS.includes(it.activity)) issues.add('activity', 'unknown activity');
    if (it.category !== 'station') issues.add('category', "activity items use 'station'");
  }
  if (it.maxPerHome !== undefined && (!Number.isInteger(it.maxPerHome) || it.maxPerHome < 1)) {
    issues.add('maxPerHome', 'must be a whole number >= 1');
  }
  if (it.ownedByDefault !== undefined && typeof it.ownedByDefault !== 'boolean') {
    issues.add('ownedByDefault', 'must be a boolean');
  }
  const isPaint = it.category === 'floor' || it.category === 'wall';
  if (isPaint) {
    if (it.placeOn !== 'none') issues.add('placeOn', "paint items use 'none'");
    if (it.def !== null) issues.add('def', 'paint items have no model');
  }
  if (it.paint !== undefined) {
    if (
      !isRecord(it.paint) ||
      it.paint.kind !== it.category ||
      !Array.isArray(it.paint.colors) ||
      it.paint.colors.length < 1 ||
      it.paint.colors.length > 3 ||
      !it.paint.colors.every((c) => HEX.test(String(c)))
    ) {
      issues.add('paint', 'needs {kind: same as category, colors: 1-3 #RRGGBB}');
    }
  } else if (isPaint) {
    issues.add('paint', "'floor' and 'wall' items need paint colours");
  }
  return issues.result(it);
}

export interface Catalog {
  schema: 2;
  items: CatalogItem[];
}

export function isLegacyUtilityItem(raw: unknown): boolean {
  return (
    isRecord(raw) &&
    (raw.category === 'utility' ||
      (typeof raw.utility === 'string' && LEGACY_UTILITY_ROLES.includes(raw.utility as never)))
  );
}

// Convert one schema 1 item to schema 2 (the caller has already dropped utility items).
export function upgradeLegacyItem(raw: Record<string, unknown>): Record<string, unknown> {
  const { deskSlot, utility, tierUnlock, ...rest } = raw;
  void utility;
  const out: Record<string, unknown> = { ...rest, schema: 2 };
  out.tierUnlock =
    typeof tierUnlock === 'string' && tierUnlock in LEGACY_TIER_MAP
      ? LEGACY_TIER_MAP[tierUnlock]
      : tierUnlock;
  if (deskSlot === true) out.workSpot = { seats: 1 };
  return out;
}

export interface NormalizedCatalog {
  input: unknown;
  excluded: string[];
  // True when the input was a schema 1 catalog.
  legacy: boolean;
}

export function normalizeCatalog(input: unknown): NormalizedCatalog {
  if (!isRecord(input) || input.schema !== 1 || !Array.isArray(input.items)) {
    return { input, excluded: [], legacy: false };
  }
  const excluded: string[] = [];
  const items: unknown[] = [];
  for (const raw of input.items) {
    if (isLegacyUtilityItem(raw)) {
      excluded.push(isRecord(raw) && typeof raw.id === 'string' ? raw.id : '?');
      continue;
    }
    items.push(isRecord(raw) ? upgradeLegacyItem(raw) : raw);
  }
  return { input: { ...input, schema: 2, items }, excluded, legacy: true };
}

export function validateCatalog(input: unknown): Validated<Catalog> {
  const issues = new IssueList();
  const norm = normalizeCatalog(input).input;
  if (!isRecord(norm) || norm.schema !== 2 || !Array.isArray(norm.items)) {
    issues.add('', 'must be {schema: 2, items: []}');
    return issues.result(norm as unknown as Catalog);
  }
  const ids = new Set<string>();
  norm.items.forEach((item, i) => {
    const r = validateCatalogItem(item);
    if (!r.ok) for (const issue of r.issues) issues.add(`items[${i}].${issue.path}`, issue.message);
    const it = item as CatalogItem;
    if (ids.has(it.id)) issues.add(`items[${i}].id`, `duplicate id "${it.id}"`);
    ids.add(it.id);
  });
  return issues.result(norm as unknown as Catalog);
}

export function canBuy(
  item: CatalogItem,
  tier: TierId,
  owned: number,
): { ok: true } | { ok: false; reason: 'not_for_sale' | 'locked' | 'limit' } {
  if (item.price === null) return { ok: false, reason: 'not_for_sale' };
  if (TIER_IDS.indexOf(tier) < TIER_IDS.indexOf(item.tierUnlock))
    return { ok: false, reason: 'locked' };
  if (item.maxPerHome !== undefined && owned >= item.maxPerHome)
    return { ok: false, reason: 'limit' };
  return { ok: true };
}
