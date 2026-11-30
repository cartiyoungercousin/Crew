import { tierRank, tierUnlocked, type TierId } from '@shared/home/blueprint';
import { canBuy, type CatalogItem, type Category } from '@shared/home/catalog';
import type { HomeView } from '@shared/home/ipc';
import { isPaint, ownedPaintIds } from '@shared/home/paint';

export const TIER_NAMES: Readonly<Record<TierId, string>> = {
  cabin: 'Garden Cabin',
  cottage: 'Cottage',
  house: 'Family House',
  villa: 'Villa',
  tower: 'Tower',
  skyscraper: 'Skyscraper',
  estate: 'Grand Estate',
  castle: 'Highmoor Castle',
};

export interface ShopGroup {
  id: string;
  label: string;
  categories: readonly Category[];
}

/** The drawer's categories, in order. `all` matches everything. */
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

/** What a card of the drawer needs */
export interface DrawerEntry {
  item: CatalogItem;
  /** Units owned in all (placed and stored) */
  owned: number;
  stored: number;
  storedUids: string[];
  price: number;
  shortBy: number;
  // The tier that unlocks it, when the house has not reached it yet.
  lock: { tier: TierId; name: string } | null;
  atLimit: boolean;
  /** A paint the user may apply (Owned tab, or a free starter paint) */
  paint: boolean;
}

export type DrawerView = Pick<HomeView, 'tier' | 'wallet' | 'layout' | 'inventory' | 'blueprint'> &
  Partial<Pick<HomeView, 'houses'>>;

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

// The cards of the drawer for a tab, category and search.
export function drawerEntries(
  catalog: readonly CatalogItem[],
  view: DrawerView,
  q: DrawerQuery,
): DrawerEntry[] {
  const counts = ownedCounts(view);
  const unlockTier = view.houses?.find((h) => h.newest)?.tier ?? view.tier;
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
    const lockedTier = tierUnlocked(unlockTier, item.tierUnlock) ? null : item.tierUnlock;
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
    const can = canBuy(item, unlockTier, placed + storedUids.length);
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

// The drawer's own order of categories (seating first, cars last).
function groupRank(category: Category): number {
  const i = SHOP_GROUPS.findIndex((g) => g.categories.includes(category));
  return i < 0 ? SHOP_GROUPS.length : i;
}

// how many cards each group would show (for the chips).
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
  // The balance after buying (never below 0 here: a quote that cannot be paid has `ok: false`).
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
      : 'It comes straight into your hand to place. Esc keeps it in storage for later.',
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

/** what to tell the user when `buyItem` is refused (or the call failed) */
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

export function boughtToast(item: CatalogItem): { title: string; description: string } {
  return {
    title: `Bought ${item.name}`,
    description: isPaint(item)
      ? 'The paint tool is ready: click a room.'
      : 'It is in your hand, ready to place.',
  };
}

export interface TrayEntry {
  item: CatalogItem;
  count: number;
  uids: string[];
  // Every one of them came free with a house: none was bought.
  free: boolean;
}

export function storageTray(
  catalog: readonly CatalogItem[],
  inventory: readonly { uid: string; itemId: string; free?: boolean }[],
): TrayEntry[] {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const out = new Map<string, TrayEntry>();
  for (const inv of inventory) {
    const item = byId.get(inv.itemId);
    if (!item || isPaint(item) || item.placeOn === 'none') continue;
    const e = out.get(item.id) ?? { item, count: 0, uids: [], free: true };
    e.count++;
    if (!inv.free) e.free = false;
    e.uids.push(inv.uid);
    out.set(item.id, e);
  }
  return [...out.values()].sort(
    (a, b) =>
      Number(a.free) - Number(b.free) ||
      (a.item.category === b.item.category
        ? a.item.name.localeCompare(b.item.name)
        : groupRank(a.item.category) - groupRank(b.item.category)),
  );
}

const OUTDOOR_KINDS = new Set(['yard', 'pool', 'terrace']);
const KIND_LABEL: Readonly<Record<string, string>> = {
  living: 'Living room',
  office: 'Office',
  work: 'Work room',
  bathroom: 'Bathroom',
  bedroom: 'Bedroom',
  game: 'Game room',
  gym: 'Gym',
  kitchen: 'Kitchen',
  garage: 'Garage',
};

// A short badge for a card whose item only goes in some rooms
export function roomBadge(kinds: readonly string[] | undefined): string | null {
  if (!kinds || kinds.length === 0) return null;
  if (kinds.every((k) => OUTDOOR_KINDS.has(k))) return 'Outdoors';
  const first = kinds[0] as string;
  const name = KIND_LABEL[first] ?? first.charAt(0).toUpperCase() + first.slice(1);
  return kinds.length === 1 ? `${name} only` : `${name} and more`;
}

function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
