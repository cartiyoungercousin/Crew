// What the Decorate tab browses, as plain data (pure, tested)

import type { AccountStyle } from '@shared/roomStyle/account';
import {
  CATEGORY_NAMES,
  OFFICE_ITEMS,
  SHOP_CATEGORIES,
  itemOf,
  parseStashKey,
  variantOptions,
  type OfficeItem,
  type ShopCategory,
  type VariantOption,
} from '@shared/roomStyle/shop';
import { countOf } from '@shared/roomStyle/account';
import type { RoomStyle } from '@shared/roomStyle/style';

export interface Filters {
  category: ShopCategory | null;
  query: string;
}

export interface ShopCard {
  item: OfficeItem;
  looks: VariantOption[];
  lockedUntil: number | null;
  owned: number;
}

export interface OwnedCard {
  item: OfficeItem;
  variant: string | null;
  lookName: string;
  owned: number;
  here: number;
  free: number;
}

export function matchesQuery(item: OfficeItem, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [item.name, CATEGORY_NAMES[item.category], item.category, item.role, ...(item.tags ?? []), item.season ?? '']
    .join(' ')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

const sold = (): OfficeItem[] => OFFICE_ITEMS.filter((i) => !i.retired);

export function shopCards(style: Pick<RoomStyle, 'level'>, account: Pick<AccountStyle, 'owned'>, f: Filters): ShopCard[] {
  const have = new Map<string, number>();
  for (const [key, n] of Object.entries(account.owned)) {
    const parsed = parseStashKey(key);
    if (parsed) have.set(parsed.item, (have.get(parsed.item) ?? 0) + n);
  }
  const order = (c: ShopCategory): number => SHOP_CATEGORIES.indexOf(c);
  return sold()
    .filter((i) => (f.category === null || i.category === f.category) && matchesQuery(i, f.query))
    .map<ShopCard>((item) => ({
      item,
      looks: variantOptions(item),
      lockedUntil: style.level < item.minLevel ? item.minLevel : null,
      owned: have.get(item.id) ?? 0,
    }))
    .sort(
      (a, b) =>
        Number(a.lockedUntil !== null) - Number(b.lockedUntil !== null) ||
        (a.lockedUntil ?? 0) - (b.lockedUntil ?? 0) ||
        order(a.item.category) - order(b.item.category) ||
        a.item.price - b.item.price ||
        a.item.name.localeCompare(b.item.name),
    );
}

export function ownedCards(
  style: Pick<RoomStyle, 'decor' | 'stash'>,
  account: Pick<AccountStyle, 'owned'>,
  f: Filters,
): OwnedCard[] {
  const here = countOf(style.decor);
  const out: OwnedCard[] = [];
  for (const [key, owned] of Object.entries(account.owned)) {
    const parsed = parseStashKey(key);
    const item = parsed ? itemOf(parsed.item) : null;
    if (!parsed || !item) continue;
    if ((f.category !== null && item.category !== f.category) || !matchesQuery(item, f.query)) continue;
    const look = variantOptions(item).find((v) => v.id === parsed.variant);
    out.push({
      item,
      variant: parsed.variant,
      lookName: look?.name ?? 'Original',
      owned,
      here: here[key] ?? 0,
      free: style.stash[key] ?? 0,
    });
  }
  return out.sort(
    (a, b) => Number(b.free > 0) - Number(a.free > 0) || a.item.name.localeCompare(b.item.name) || (a.variant ?? '').localeCompare(b.variant ?? ''),
  );
}

// A piece that stands in the room.
export interface PlacedCard {
  key: string;
  item: OfficeItem;
  variant: string | null;
}

export function placedCards(style: Pick<RoomStyle, 'decor'>, f: Filters): PlacedCard[] {
  const order = (c: ShopCategory): number => SHOP_CATEGORIES.indexOf(c);
  return Object.entries(style.decor)
    .flatMap(([key, d]) => {
      const item = itemOf(d.item);
      return item && (f.category === null || item.category === f.category) && matchesQuery(item, f.query) ? [{ key, item, variant: d.variant }] : [];
    })
    .sort(
      (a, b) =>
        order(a.item.category) - order(b.item.category) ||
        a.item.name.localeCompare(b.item.name) ||
        a.key.localeCompare(b.key, undefined, { numeric: true }),
    );
}

// The categories that have something under the current search (a chip with nothing behind it is not
// shown)
export function categoriesOf(items: readonly OfficeItem[]): ShopCategory[] {
  return SHOP_CATEGORIES.filter((c) => items.some((i) => i.category === c));
}

export function searchCounts(
  style: Pick<RoomStyle, 'level' | 'decor' | 'stash'>,
  account: Pick<AccountStyle, 'owned'>,
  query: string,
): { shop: number; owned: number } {
  const f: Filters = { category: null, query };
  return {
    shop: shopCards(style, account, f).length,
    owned: ownedCards(style, account, f).length,
  };
}
