// what the Room panel shows, as plain data (pure, tested)

import type { FreeAt } from '@shared/roomStyle/free';
import { MAX_ROOM_LEVEL, nextLevel, stepCost } from '@shared/roomStyle/levels';
import {
  CATEGORY_NAMES,
  OFFICE_ITEMS,
  SHOP_CATEGORIES,
  fitProblem,
  itemOf,
  parseStashKey,
  priceOf,
  variantOptions,
  type OfficeItem,
  type ShopCategory,
  type VariantOption,
} from '@shared/roomStyle/shop';
import { KIND_NAMES, SLOT_KINDS, slotInfo, type SlotKind } from '@shared/roomStyle/slots';
import {
  supportMet as supportMetBy,
  type PlacedDecor,
  type RoomStyle,
} from '@shared/roomStyle/style';
import type { DecorSpot } from '../../scene/decorSlots';

export interface SpotRow {
  id: string;
  label: string;
  kind: SlotKind;
  held: PlacedDecor | null;
  /** The name of what stands there, or null */
  heldName: string | null;
}

export interface SpotGroup {
  kind: SlotKind;
  name: string;
  spots: SpotRow[];
}

export function spotLabels(spots: readonly DecorSpot[]): Map<string, string> {
  const out = new Map<string, string>();
  const count: Record<string, number> = {};
  const next = (key: string): number => (count[key] = (count[key] ?? 0) + 1);
  // sort along each wall so the numbers run the way the eye does
  const along = (s: DecorSpot): number => (s.wall === 'x0' ? s.z : s.x);
  for (const s of [...spots].sort((a, b) => along(a) - along(b))) {
    if (s.id.startsWith('surf.desk-')) out.set(s.id, `Desk ${Number(s.id.slice(10)) + 1}`);
    else if (s.wall === 'z0') out.set(s.id, `Right wall ${next('z0')}`);
    else if (s.wall === 'x0') out.set(s.id, `Left wall ${next('x0')}`);
    else out.set(s.id, slotInfo(s.id)?.label ?? s.id);
  }
  return out;
}

export function supportMet(
  spot: Pick<DecorSpot, 'support'>,
  style: Pick<RoomStyle, 'decor'>,
): boolean {
  return supportMetBy(spot.support, style.decor);
}

export function groupSpots(spots: readonly DecorSpot[], style: RoomStyle): SpotGroup[] {
  const labels = spotLabels(spots);
  const groups: SpotGroup[] = [];
  for (const kind of SLOT_KINDS) {
    const rows: SpotRow[] = spots
      .filter((s) => s.kind === kind && s.minLevel <= style.level && supportMet(s, style))
      .map((s) => {
        const held = style.decor[s.id] ?? null;
        return {
          id: s.id,
          label: labels.get(s.id) ?? s.label,
          kind,
          held,
          heldName: held ? (itemOf(held.item)?.name ?? null) : null,
        };
      });
    if (rows.length > 0) groups.push({ kind, name: KIND_NAMES[kind], spots: rows });
  }
  return groups;
}

export function lockedSpotHint(spots: readonly DecorSpot[], level: number): string | null {
  const locked = spots.filter((s) => s.minLevel > level);
  if (locked.length === 0) return null;
  const next = Math.min(...locked.map((s) => s.minLevel));
  const n = locked.filter((s) => s.minLevel === next).length;
  return `${n} more ${n === 1 ? 'spot opens' : 'spots open'} at Level ${next}.`;
}

export interface ShopRow {
  item: OfficeItem;
  looks: VariantOption[];
  /** The room level that opens it when the room is below it, else null */
  lockedUntil: number | null;
}

export interface OwnedRow {
  item: OfficeItem;
  variant: string | null;
  count: number;
  // Beans' worth of look name: "Sage" or "Original".
  lookName: string;
}

export interface ShopView {
  categories: ShopCategory[];
  rows: ShopRow[];
  owned: OwnedRow[];
}

export function shopView(
  spot: DecorSpot | null,
  style: RoomStyle,
  category: ShopCategory | null,
): ShopView {
  if (!spot) return { categories: [], rows: [], owned: [] };
  const info = slotInfo(spot.id);
  if (!info) return { categories: [], rows: [], owned: [] };
  const fitting = OFFICE_ITEMS.filter((i) => !i.retired && fitProblem(i, info) === null);
  const categories = SHOP_CATEGORIES.filter((c) => fitting.some((i) => i.category === c));
  const rows = fitting
    .filter((i) => category === null || i.category === category)
    .map<ShopRow>((item) => ({
      item,
      looks: variantOptions(item),
      lockedUntil: style.level < item.minLevel ? item.minLevel : null,
    }))
    // what the user can buy now first, then by price
    .sort(
      (a, b) =>
        Number(a.lockedUntil !== null) - Number(b.lockedUntil !== null) ||
        a.item.price - b.item.price,
    );
  const owned: OwnedRow[] = [];
  for (const [key, count] of Object.entries(style.stash)) {
    const parsed = parseStashKey(key);
    const item = parsed ? itemOf(parsed.item) : null;
    if (!parsed || !item || fitProblem(item, info) !== null) continue;
    const look = variantOptions(item).find((v) => v.id === parsed.variant);
    owned.push({ item, variant: parsed.variant, count, lookName: look?.name ?? 'Original' });
  }
  owned.sort((a, b) => a.item.name.localeCompare(b.item.name));
  return { categories, rows, owned };
}

export { CATEGORY_NAMES };

export type Purchase =
  | { kind: 'level'; roomId: string; toLevel: number; price: number }
  | {
      kind: 'decor';
      roomId: string;
      // The spot of the old layout it goes in, or null when it goes at a free position (`at`).
      slotId: string | null;
      at: FreeAt | null;
      // Where it goes in words
      slotLabel: string;
      item: string;
      variant: string | null;
      price: number;
      /** Quarter turns the piece is put down with */
      turn: number;
      replaces: string | null;
    };

export type LevelPurchase = Extract<Purchase, { kind: 'level' }>;

export function levelPurchase(roomId: string, level: number): LevelPurchase | null {
  const to = nextLevel(level);
  return to === null ? null : { kind: 'level', roomId, toLevel: to, price: stepCost(to) };
}

export function decorPurchase(
  roomId: string,
  slotId: string | null,
  slotLabel: string,
  item: OfficeItem,
  variant: string | null,
  turn = 0,
  replaces: string | null = null,
  at: FreeAt | null = null,
): Purchase {
  return {
    kind: 'decor',
    roomId,
    slotId,
    at,
    slotLabel,
    item: item.id,
    variant,
    price: priceOf(item, variant),
    turn,
    replaces,
  };
}

export function shortBy(beans: number, price: number): number {
  return Math.max(0, price - beans);
}

export interface ConfirmCopy {
  title: string;
  lines: string[];
  confirm: string;
}

const beansText = (n: number): string => n.toLocaleString('en-US');

export function confirmCopy(p: Purchase, beans: number): ConfirmCopy {
  if (p.kind === 'level') {
    return {
      // which level, in words ("Level up to 2?" read like a count), and that it is the user's:
      // every room shows it
      title: `Level up to Level ${p.toLevel}?`,
      lines: [
        `Every room moves up to Level ${p.toLevel}.`,
        `It costs ${beansText(p.price)} Beans. You will have ${beansText(Math.max(0, beans - p.price))} left.`,
      ],
      confirm: `Level up · ${beansText(p.price)}`,
    };
  }
  const item = itemOf(p.item);
  const look = item ? variantOptions(item).find((v) => v.id === p.variant) : null;
  const what =
    look && look.id !== null ? `${item?.name} (${look.name})` : (item?.name ?? 'This item');
  return {
    title: `Buy ${what}?`,
    lines: [
      // what is bought is the user's: it can stand in every room; this room gets it now
      `You can use it in every room. It goes ${p.at ? p.slotLabel : `in ${p.slotLabel}`} now${p.replaces ? `, and the ${p.replaces.toLowerCase()} there moves to storage` : ''}.`,
      `It costs ${beansText(p.price)} Beans. You will have ${beansText(Math.max(0, beans - p.price))} left.`,
    ],
    confirm: `Buy · ${beansText(p.price)}`,
  };
}

export const MAX_LEVEL = MAX_ROOM_LEVEL;
