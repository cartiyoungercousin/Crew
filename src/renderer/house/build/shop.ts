import { tierRank, type TierId } from '@shared/home/blueprint';
import { canBuy, type CatalogItem, type Category } from '@shared/home/catalog';
import type { HomeView } from '@shared/home/ipc';
import { isPaint, ownedPaintIds } from '@shared/home/paint';

export const TIER_NAMES: Readonly<Record<TierId, string>> = {
  cottage: 'Cottage',
  house: 'Family House',
  villa: 'Villa',
  tower: 'Tower',
  skyscraper: 'Skyscraper',
};

export interface ShopGroup {
  id: string;
  label: string;
  categories: readonly Category[];
}

export const SHOP_GROUPS: readonly ShopGroup[] = [
  { id: 'all', label: 'All', categories: [] },
  { id: 'seating', label: 'Seating', categories: ['seating'] },
  { id: 'work', label: 'Desks and tables', categories: ['desk', 'table'] },
  { id: 'storage', label: 'Storage', categories: ['storage'] },
  { id: 'decor', label: 'Decor', categories: ['decor'] },
  { id: 'plants', label: 'Plants', categories: ['plant'] },
  { id: 'lights', label: 'Lights', categories: ['light'] },
  { id: 'rugs', label: 'Rugs', categories: ['rug'] },
  { id: 'fun', label: 'Games and fun', categories: ['station'] },
  { id: 'paint', label: 'Paint', categories: ['wall', 'floor'] },
  { id: 'cars', label: 'Cars', categories: ['car'] },
];

export type DrawerTab = 'owned' | 'shop';

// What a card of the drawer needs.
export interface DrawerEntry {
  item: CatalogItem;
  /** Units owned in all (placed and stored) */
  owned: number;
  stored: number;
  storedUids: string[];
  price: number;
  shortBy: number;
  lock: { tier: TierId; name: string } | null;
  atLimit: boolean;
  paint: boolean;
}

export type DrawerView = Pick<HomeView, 'tier' | 'wallet' | 'layout' | 'inventory' | 'blueprint'>;

export interface DrawerQuery {
  tab: DrawerTab;
  group: string;
  query: string;
}

function placeable(item: CatalogItem): boolean {
  return isPaint(item) || item.placeOn !== 'none';
}

function matchesGroup(item: CatalogItem, group: string): boolean {
  const g = SHOP_GROUPS.find((x) => x.id === group);
  return !g || g.categories.length === 0 || g.categories.includes(item.category);
}

function matchesQuery(item: CatalogItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return item.name.toLowerCase().includes(q) || item.tags.some((t) => t.toLowerCase().includes(q));
}

export function ownedCounts(view: Pick<DrawerView, 'layout' | 'inventory'>): {
  placed: Map<string, number>;
  stored: Map<string, string[]>;
} {
  const placed = new Map<string, number>();
  for (const room of view.layout.rooms)
    for (const it of room.items) placed.set(it.itemId, (placed.get(it.itemId) ?? 0) + 1);
  const stored = new Map<string, string[]>();
  for (const inv of view.inventory) {
    const list = stored.get(inv.itemId) ?? [];
    list.push(inv.uid);
    stored.set(inv.itemId, list);
  }
  return { placed, stored };
}

export function drawerEntries(
  catalog: readonly CatalogItem[],
  view: DrawerView,
  q: DrawerQuery,
): DrawerEntry[] {
  const counts = ownedCounts(view);
  const paints = ownedPaintIds({
    catalog,
    blueprint: view.blueprint,
    expansions: view.layout.expansions,
    ownedItemIds: [...counts.placed.keys(), ...counts.stored.keys()],
  });
  const entries: DrawerEntry[] = [];
  for (const item of catalog) {
    if (!placeable(item) || !matchesGroup(item, q.group) || !matchesQuery(item, q.query)) continue;
    const placed = counts.placed.get(item.id) ?? 0;
    const storedUids = counts.stored.get(item.id) ?? [];
    const paint = isPaint(item);
    const ownedPaint = paint && paints.has(item.id);
    const price = item.price?.amount ?? 0;
    const lockedTier = tierRank(view.tier) < tierRank(item.tierUnlock) ? item.tierUnlock : null;
    const entry: DrawerEntry = {
      item,
      owned: paint ? (ownedPaint ? 1 : 0) : placed + storedUids.length,
      stored: storedUids.length,
      storedUids,
      price,
      shortBy: Math.max(0, price - view.wallet.beans),
      lock: lockedTier ? { tier: lockedTier, name: TIER_NAMES[lockedTier] } : null,
      atLimit: false,
      paint: ownedPaint,
    };
    const can = canBuy(item, view.tier, placed + storedUids.length);
    entry.atLimit = paint ? ownedPaint : !can.ok && can.reason === 'limit';
    if (q.tab === 'owned') {
      if (paint ? ownedPaint : storedUids.length > 0) entries.push(entry);
    } else if (item.price !== null) {
      entries.push(entry);
    }
  }
  return entries.sort((a, b) => {
    if (q.tab === 'shop') {
      const la = a.lock ? tierRank(a.lock.tier) : 0;
      const lb = b.lock ? tierRank(b.lock.tier) : 0;
      if (la !== lb) return la - lb; // what you can buy now first, then by the tier that unlocks it
    }
    return a.item.category === b.item.category
      ? a.price - b.price || a.item.name.localeCompare(b.item.name)
      : groupRank(a.item.category) - groupRank(b.item.category);
  });
}

function groupRank(category: Category): number {
  const i = SHOP_GROUPS.findIndex((g) => g.categories.includes(category));
  return i < 0 ? SHOP_GROUPS.length : i;
}

// How many cards each group would show (for the chips).
export function groupCounts(
  catalog: readonly CatalogItem[],
  view: DrawerView,
  tab: DrawerTab,
  query: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of SHOP_GROUPS)
    out[g.id] = drawerEntries(catalog, view, { tab, group: g.id, query }).length;
  return out;
}

export interface Quote {
  price: number;
  balance: number;
  after: number;
  shortBy: number;
  ok: boolean;
}

export function quote(item: CatalogItem, balance: number): Quote {
  const price = item.price?.amount ?? 0;
  const shortBy = Math.max(0, price - balance);
  return {
    price,
    balance,
    after: Math.max(0, balance - price),
    shortBy,
    ok: item.price !== null && shortBy === 0,
  };
}

export function cannotBuyReason(entry: DrawerEntry): string | null {
  if (entry.atLimit)
    return entry.paint || isPaint(entry.item)
      ? 'You own this paint'
      : 'You have the most the house takes';
  if (entry.lock) return `Unlocks with the ${entry.lock.name}`;
  if (entry.shortBy > 0) return `${formatCount(entry.shortBy)} more Beans needed`;
  return null;
}

/** What the confirm says: the price, the balance now and after, in plain words */
export function confirmCopy(
  item: CatalogItem,
  balance: number,
): {
  title: string;
  lines: string[];
  price: number;
  after: number;
  ok: boolean;
} {
  const q = quote(item, balance);
  const lines = [
    `Costs ${formatCount(q.price)} Beans. You have ${formatCount(q.balance)}, so ${formatCount(q.after)} would be left.`,
  ];
  if (item.comfort > 0) lines.push(`Adds ${item.comfort} Comfort where you put it.`);
  lines.push(
    isPaint(item)
      ? 'Paint is never used up: you can use it in every room.'
      : 'It goes to your inventory first, then you place it.',
  );
  return {
    title: `Buy the ${item.name.toLowerCase()}?`,
    lines,
    price: q.price,
    after: q.after,
    ok: q.ok,
  };
}

export function fundsMessage(item: CatalogItem, balance: number): string {
  const q = quote(item, balance);
  return `Not enough Beans yet: the ${item.name.toLowerCase()} needs ${formatCount(q.shortBy)} more. Beans come from finished work.`;
}

export function buyFailureMessage(
  code: 'not_for_sale' | 'locked' | 'limit' | 'funds' | 'unknown' | 'bad_variant' | 'unavailable',
  item: CatalogItem,
  balance: number,
): string {
  switch (code) {
    case 'funds':
      return fundsMessage(item, balance);
    case 'locked':
      return `The ${item.name.toLowerCase()} unlocks with the ${TIER_NAMES[item.tierUnlock]}.`;
    case 'limit':
      return isPaint(item)
        ? 'You already own this paint, so nothing was spent.'
        : `The house already has the most ${item.name.toLowerCase()} it takes (${item.maxPerHome ?? 1}).`;
    case 'not_for_sale':
      return 'This one is not for sale.';
    default:
      return 'That did not go through, and nothing was spent.';
  }
}

// The toast after a purchase.
export function boughtToast(item: CatalogItem): { title: string; description: string } {
  return {
    title: `Bought ${item.name}`,
    description: isPaint(item)
      ? 'Find it under Owned, then click a wall or floor.'
      : 'It is in your inventory: click it to place it.',
  };
}

function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
