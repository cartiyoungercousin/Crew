import { TONES, toneOf, recolorFor, type PaintMap, type Tone } from './palette';
import { CATALOG_LOOKS } from './catalogLooks';
import { V2_ITEMS } from './catalog';
import { decorPrice, tidy } from './pricing';
import { slotInfo, type SlotInfo } from './slots';
import {
  CATEGORY_NAMES,
  SHOP_CATEGORIES,
  defineItems,
  type ItemLook,
  type OfficeItem,
  type ShopCategory,
} from './shopTypes';

export { CATEGORY_NAMES, SHOP_CATEGORIES };
export type { OfficeItem, ShopCategory, ItemLook };

/** Rugs have a darker border; seats are one fabric */
const RUG_FABRIC: PaintMap = { main: ['carpet'], dark: ['carpetDarker'] };
const SEAT_FABRIC: PaintMap = { main: ['carpet'] };
const METAL: PaintMap = { main: ['metal'] };

const group = (category: ShopCategory, specs: Parameters<typeof defineItems>[1]): OfficeItem[] =>
  defineItems(category, specs);

const BASE_ITEMS: readonly OfficeItem[] = [
  ...group('plants', [
    {
      id: 'pottedPlant',
      role: 'plant',
      name: 'Potted plant',
      model: 'pottedPlant',
      kinds: ['floor'],
      minLevel: 1,
      price: 45,
      family: 'pot',
      paint: { main: ['wood'], dark: ['woodDark'] },
      size: { w: 0.4, d: 0.4 },
      height: 0.92,
    },
    {
      id: 'fiddleFig',
      role: 'plant',
      name: 'Fiddle-leaf fig',
      model: 'fiddleFig',
      kinds: ['floor'],
      minLevel: 2,
      price: 90,
      family: 'pot',
      paint: { main: ['pot'] },
      size: { w: 0.5, d: 0.5 },
      height: 1.49,
    },
    {
      id: 'plantStand',
      role: 'plant',
      name: 'Plant on a stand',
      model: 'plantStand',
      kinds: ['floor'],
      minLevel: 2,
      price: 60,
      family: 'pot',
      paint: { main: ['pot'] },
      size: { w: 0.25, d: 0.25 },
      height: 0.85,
    },
    {
      id: 'cactusTall',
      role: 'plant',
      name: 'Tall cactus',
      model: 'cactusTall',
      kinds: ['floor'],
      minLevel: 1,
      price: 45,
      size: { w: 0.5, d: 0.5 },
      height: 0.8,
    },
    {
      id: 'fernBig',
      role: 'plant',
      name: 'Big fern',
      model: 'fernBig',
      kinds: ['floor'],
      minLevel: 2,
      price: 75,
      size: { w: 1, d: 1 },
      height: 1.2,
    },
    {
      id: 'plantSmall1',
      role: 'smallPlant',
      name: 'Small plant',
      model: 'plantSmall1',
      kinds: ['surface'],
      minLevel: 1,
      price: 20,
      family: 'pot',
      paint: { main: ['wood'] },
      size: null,
      height: 0.56,
    },
    {
      id: 'plantSmall3',
      role: 'smallPlant',
      name: 'Leafy plant',
      model: 'plantSmall3',
      kinds: ['surface'],
      minLevel: 2,
      price: 25,
      size: null,
      height: 0.58,
    },
    {
      id: 'cactusShort',
      role: 'smallPlant',
      name: 'Small cactus',
      model: 'cactusShort',
      kinds: ['surface'],
      minLevel: 2,
      price: 25,
      size: { w: 0.25, d: 0.25 },
      height: 0.35,
    },
  ]),
  ...group('lamps', [
    {
      id: 'lampRoundFloor',
      role: 'lamp',
      name: 'Round floor lamp',
      model: 'lampRoundFloor',
      kinds: ['floor'],
      minLevel: 1,
      price: 90,
      family: 'metal',
      paint: METAL,
      size: { w: 0.3, d: 0.3 },
      height: 1.2,
    },
    {
      id: 'nightstandLamp',
      role: 'side',
      name: 'Lamp cabinet',
      model: 'nightstandLamp',
      kinds: ['floor'],
      minLevel: 2,
      price: 120,
      catalogVariants: ['coral', 'sky', 'lilac'],
      size: { w: 0.5, d: 0.5 },
      height: 0.96,
    },
    {
      id: 'lampRoundTable',
      role: 'deskware',
      name: 'Round desk lamp',
      model: 'lampRoundTable',
      kinds: ['surface'],
      minLevel: 1,
      price: 50,
      family: 'metal',
      paint: METAL,
      size: { w: 0.25, d: 0.25 },
      height: 0.45,
    },
    {
      id: 'lampSquareTable',
      role: 'deskware',
      name: 'Square desk lamp',
      model: 'lampSquareTable',
      kinds: ['surface'],
      minLevel: 2,
      price: 45,
      family: 'metal',
      paint: METAL,
      size: null,
      height: 0.46,
    },
    {
      id: 'lampWall',
      role: 'wallLamp',
      name: 'Wall lamp',
      model: 'lampWall',
      kinds: ['wall'],
      minLevel: 3,
      price: 60,
      family: 'metal',
      paint: METAL,
      size: { w: 0.5, d: 0.25 },
      height: 0.16,
    },
  ]),
  ...group('rugs', [
    {
      id: 'rugRunner',
      role: 'rug',
      name: 'Runner rug',
      model: 'rugRunner',
      kinds: ['rug'],
      minLevel: 2,
      price: 75,
      catalogVariants: ['sky', 'lilac', 'terra'],
      size: { w: 0.75, d: 2.5 },
      height: 0.02,
    },
    {
      id: 'rugDoormat',
      role: 'mat',
      name: 'Doormat',
      model: 'rugDoormat',
      kinds: ['rug'],
      minLevel: 1,
      price: 40,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 1, d: 0.5 },
      height: 0.03,
    },
    {
      id: 'rugRectangle',
      role: 'rug',
      name: 'Rectangular rug',
      model: 'rugRectangle',
      kinds: ['rug'],
      minLevel: 2,
      price: 160,
      family: 'fabric',
      paint: RUG_FABRIC,
      size: { w: 2.5, d: 1.5 },
      height: 0.03,
    },
    {
      id: 'rugSquare',
      role: 'rug',
      name: 'Square rug',
      model: 'rugSquare',
      kinds: ['rug'],
      minLevel: 2,
      price: 130,
      family: 'fabric',
      paint: RUG_FABRIC,
      size: { w: 1.75, d: 1.75 },
      height: 0.03,
    },
  ]),
  ...group('wall', [
    {
      id: 'frameSquare',
      role: 'art',
      name: 'Square print',
      model: 'frameSquare',
      kinds: ['wall'],
      minLevel: 3,
      price: 35,
      catalogVariants: ['dusk', 'peach', 'mist'],
      size: { w: 0.5, d: 0.25 },
      height: 0.55,
    },
    {
      id: 'frameTall',
      role: 'art',
      name: 'Tall print',
      model: 'frameTall',
      kinds: ['wall'],
      minLevel: 3,
      price: 40,
      catalogVariants: ['butter', 'mint', 'sky'],
      size: { w: 0.5, d: 0.25 },
      height: 0.75,
    },
    {
      id: 'frameWide',
      role: 'art',
      name: 'Wide print',
      model: 'frameWide',
      kinds: ['wall'],
      minLevel: 3,
      price: 55,
      catalogVariants: ['dusk', 'autumn', 'mint'],
      size: { w: 1, d: 0.25 },
      height: 0.6,
    },
    {
      id: 'wallShelf',
      role: 'wallShelf',
      name: 'Wall shelf',
      model: 'wallShelf',
      kinds: ['wall'],
      minLevel: 3,
      price: 60,
      catalogVariants: ['white', 'dark', 'mint'],
      size: { w: 1.25, d: 0.25 },
      height: 0.45,
    },
    {
      id: 'memoBoard',
      role: 'art',
      name: 'Memo board',
      model: 'memoBoard',
      kinds: ['wall'],
      minLevel: 3,
      price: 40,
      catalogVariants: ['mint', 'butter'],
      size: { w: 0.75, d: 0.25 },
      height: 0.6,
    },
    {
      id: 'corkBoard',
      role: 'art',
      name: 'Cork board',
      model: 'corkBoard',
      kinds: ['wall'],
      minLevel: 3,
      price: 45,
      catalogVariants: ['white', 'sage'],
      size: { w: 1, d: 0.25 },
      height: 0.7,
    },
    {
      id: 'coatHooks',
      role: 'hooks',
      name: 'Coat hooks',
      model: 'coatHooks',
      kinds: ['wall'],
      minLevel: 3,
      price: 55,
      catalogVariants: ['sky', 'mint'],
      size: { w: 1, d: 0.25 },
      height: 0.62,
    },
  ]),
  ...group('seating', [
    {
      id: 'loungeChair',
      role: 'chair',
      name: 'Lounge chair',
      model: 'loungeChair',
      kinds: ['floor'],
      minLevel: 5,
      price: 180,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 1, d: 0.75 },
      height: 0.89,
    },
    {
      id: 'loungeSofaOttoman',
      role: 'pouf',
      name: 'Ottoman',
      model: 'loungeSofaOttoman',
      kinds: ['floor'],
      minLevel: 5,
      price: 120,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 0.75, d: 0.75 },
      height: 0.37,
    },
    {
      id: 'benchCushion',
      role: 'chair',
      name: 'Cushion bench',
      model: 'benchCushion',
      kinds: ['floor'],
      minLevel: 5,
      price: 160,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 0.75, d: 0.5 },
      height: 0.9,
    },
    {
      id: 'floorCushions',
      role: 'pouf',
      name: 'Floor cushions',
      model: 'floorCushions',
      kinds: ['floor'],
      minLevel: 5,
      price: 85,
      catalogVariants: ['mellow', 'dusk'],
      size: { w: 1, d: 1 },
      height: 0.35,
    },
    {
      id: 'loungeChairRelax',
      role: 'chair',
      name: 'Relax chair',
      model: 'loungeChairRelax',
      kinds: ['floor'],
      minLevel: 6,
      price: 260,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 1, d: 1.25 },
      height: 1.16,
    },
    {
      id: 'loungeSofa',
      role: 'sofa',
      name: 'Sofa',
      model: 'loungeSofa',
      kinds: ['floor'],
      minLevel: 6,
      price: 360,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 1.6, d: 0.68 },
      height: 0.75,
    },
    {
      id: 'loungeDesignSofa',
      role: 'sofa',
      name: 'Design sofa',
      model: 'loungeDesignSofa',
      kinds: ['floor'],
      minLevel: 6,
      price: 420,
      family: 'fabric',
      paint: { main: ['carpetBlue'] },
      size: { w: 2, d: 0.75 },
      height: 0.68,
    },
    {
      id: 'loungeSofaLong',
      role: 'sofaLong',
      name: 'Big sofa',
      model: 'loungeSofaLong',
      kinds: ['floor'],
      minLevel: 6,
      price: 520,
      family: 'fabric',
      paint: SEAT_FABRIC,
      size: { w: 2, d: 1.75 },
      height: 0.89,
    },
  ]),
  ...group('shelves', [
    {
      id: 'bookcaseOpenLow',
      role: 'storage',
      name: 'Low shelf',
      model: 'bookcaseOpenLow',
      kinds: ['floor'],
      minLevel: 1,
      price: 140,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.8, d: 0.5 },
      height: 0.8,
    },
    {
      id: 'coatRackStanding',
      role: 'coat',
      retired: true,
      name: 'Coat stand',
      model: 'coatRackStanding',
      kinds: ['floor'],
      minLevel: 2,
      price: 60,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.4, d: 0.4 },
      height: 1.31,
    },
    {
      id: 'bookcaseOpen',
      role: 'storage',
      name: 'Bookcase',
      model: 'bookcaseOpen',
      kinds: ['floor'],
      minLevel: 6,
      price: 190,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.75, d: 0.5 },
      height: 1.7,
    },
    {
      id: 'bookcaseClosedDoors',
      role: 'storage',
      name: 'Cabinet',
      model: 'bookcaseClosedDoors',
      kinds: ['floor'],
      minLevel: 6,
      price: 230,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.75, d: 0.5 },
      height: 1.7,
    },
    {
      id: 'bookcaseClosedWide',
      role: 'storage',
      retired: true,
      name: 'Wide cabinet',
      model: 'bookcaseClosedWide',
      kinds: ['floor'],
      minLevel: 6,
      price: 280,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 1.5, d: 0.5 },
      height: 1.48,
    },
  ]),
  ...group('tables', [
    {
      id: 'sideTable',
      role: 'side',
      name: 'Side table',
      model: 'sideTable',
      kinds: ['floor'],
      minLevel: 5,
      price: 90,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.75, d: 0.25 },
      height: 0.5,
    },
    {
      id: 'tableCoffee',
      role: 'table',
      name: 'Coffee table',
      model: 'tableCoffee',
      kinds: ['floor'],
      minLevel: 6,
      price: 120,
      family: 'wood',
      paint: { main: ['wood'] },
      size: { w: 0.95, d: 0.58 },
      height: 0.36,
    },
    {
      id: 'tableCoffeeGlass',
      role: 'table',
      name: 'Glass coffee table',
      model: 'tableCoffeeGlass',
      kinds: ['floor'],
      minLevel: 6,
      price: 150,
      family: 'metal',
      paint: METAL,
      size: { w: 1.25, d: 0.75 },
      height: 0.38,
    },
    {
      id: 'books',
      role: 'deskware',
      name: 'Books',
      model: 'books',
      kinds: ['surface'],
      minLevel: 1,
      price: 20,
      size: null,
      height: 0.23,
    },
    {
      id: 'laptop',
      role: 'deskware',
      name: 'Laptop',
      model: 'laptop',
      kinds: ['surface'],
      minLevel: 2,
      price: 60,
      size: { w: 0.5, d: 0.5 },
      height: 0.25,
    },
  ]),
  ...group('extras', [
    {
      id: 'kitchenCounterDressed',
      role: 'coffee',
      name: 'Coffee station',
      model: 'kitchenCounterDressed',
      kinds: ['floor'],
      minLevel: 3,
      price: 150,
      catalogVariants: ['cream', 'sage', 'sky'],
      size: { w: 0.75, d: 0.75 },
      height: 1.11,
    },
    {
      id: 'kitchenCoffeeMachine',
      role: 'appliance',
      name: 'Espresso machine',
      model: 'kitchenCoffeeMachine',
      kinds: ['surface'],
      minLevel: 3,
      price: 120,
      family: 'metal',
      paint: { main: ['metal'], dark: ['metalMedium'] },
      size: null,
      height: 0.52,
    },
    {
      id: 'radio',
      role: 'appliance',
      name: 'Retro radio',
      model: 'radio',
      kinds: ['surface'],
      minLevel: 6,
      price: 50,
      family: 'wood',
      paint: { main: ['wood'] },
      size: null,
      height: 0.37,
    },
    {
      id: 'quiltBasket',
      role: 'pet',
      name: 'Pet bed',
      model: 'quiltBasket',
      kinds: ['floor'],
      minLevel: 8,
      price: 60,
      catalogVariants: ['rose', 'cool'],
      size: { w: 0.5, d: 0.5 },
      height: 0.44,
    },
    {
      id: 'aquarium',
      role: 'aquarium',
      name: 'Aquarium',
      model: null,
      procedural: 'aquarium',
      kinds: ['floor'],
      minLevel: 8,
      price: 420,
      family: 'metal',
      paint: { main: ['frame'] },
      size: { w: 0.9, d: 0.5 },
      height: 1.1,
    },
  ]),
];

const DESIGNED: readonly OfficeItem[] = [...BASE_ITEMS, ...V2_ITEMS];
const DESIGN_PRICE = new Map(DESIGNED.map((i) => [i.id, i.price]));

// the price an item was designed at, before pricing.ts scaled it (tests and the price list read
// it).
export function authoredPrice(id: string): number | null {
  return DESIGN_PRICE.get(id) ?? null;
}

export const OFFICE_ITEMS: readonly OfficeItem[] = DESIGNED.map((i) => ({
  ...i,
  price: decorPrice(i.price),
}));

const BY_ID = new Map(OFFICE_ITEMS.map((i) => [i.id, i]));

export function itemOf(id: string): OfficeItem | null {
  return typeof id === 'string' ? (BY_ID.get(id) ?? null) : null;
}

export interface VariantOption {
  id: string | null;
  name: string;
  swatch: string;
  premium: boolean;
}

export const DEFAULT_SWATCH = '#CDB89A';

/** The options an item offers: its own look first, then every generated tone or catalog colourway */
export function variantOptions(item: OfficeItem): VariantOption[] {
  const out: VariantOption[] = [
    { id: null, name: 'Original', swatch: DEFAULT_SWATCH, premium: false },
  ];
  if (item.family) {
    for (const t of TONES[item.family])
      out.push({ id: t.id, name: t.name, swatch: t.main, premium: t.premium === true });
  }
  for (const id of item.catalogVariants ?? []) {
    const found = item.model ? CATALOG_LOOKS[item.model]?.[id] : undefined;
    out.push({
      id,
      name: found?.name ?? id.charAt(0).toUpperCase() + id.slice(1),
      swatch: found?.swatch ?? DEFAULT_SWATCH,
      premium: false,
    });
  }
  for (const look of item.looks ?? [])
    out.push({ id: look.id, name: look.name, swatch: look.swatch, premium: false });
  return out;
}

export function hasVariant(item: OfficeItem, variant: string | null): boolean {
  if (variant === null) return true;
  if (typeof variant !== 'string') return false;
  if (item.family && toneOf(item.family, variant)) return true;
  if (item.looks?.some((l) => l.id === variant)) return true;
  return item.catalogVariants?.includes(variant) ?? false;
}

/** The generated tone a variant id names (null for the original look or a catalog colourway) */
export function toneFor(item: OfficeItem, variant: string | null): Tone | null {
  return item.family && variant ? toneOf(item.family, variant) : null;
}

export function recolorOf(item: OfficeItem, variant: string | null): Record<string, string> {
  const tone = toneFor(item, variant);
  return tone && item.paint ? recolorFor(item.paint, tone) : {};
}

// Beans for an item in a look: premium finishes cost a quarter more (to a round figure, pricing.ts
// `tidy`)
export function priceOf(item: OfficeItem, variant: string | null): number {
  const tone = toneFor(item, variant);
  return tone?.premium ? tidy(item.price * 1.25) : item.price;
}

/** The key under which a bought item is kept in the room's stash */
export function stashKey(item: string, variant: string | null): string {
  return `${item}|${variant ?? ''}`;
}

export function parseStashKey(key: string): { item: string; variant: string | null } | null {
  const at = key.indexOf('|');
  if (at <= 0) return null;
  const item = key.slice(0, at);
  const variant = key.slice(at + 1);
  return itemOf(item) ? { item, variant: variant === '' ? null : variant } : null;
}

export function shopEntryCount(): number {
  return OFFICE_ITEMS.reduce((n, item) => n + variantOptions(item).length, 0);
}

export type FitProblem = 'wrong_kind' | 'too_big' | 'too_tall';

export function fitProblem(item: OfficeItem, slot: SlotInfo): FitProblem | null {
  if (!item.kinds.includes(slot.kind) || !slot.accepts.includes(item.role)) return 'wrong_kind';
  if (item.height > slot.bounds.h + 1e-9) return 'too_tall';
  const s = item.size;
  if (s) {
    const direct = s.w <= slot.bounds.w + 1e-9 && s.d <= slot.bounds.d + 1e-9;
    // a rug can be turned a quarter circle; a sofa faces out of its slot
    const turned =
      slot.kind === 'rug' && s.d <= slot.bounds.w + 1e-9 && s.w <= slot.bounds.d + 1e-9;
    if (!direct && !turned) return 'too_big';
  }
  return null;
}

export function fits(itemId: string, slotId: string): boolean {
  const item = itemOf(itemId);
  const slot = slotInfo(slotId);
  return !!item && !!slot && fitProblem(item, slot) === null;
}

export function topOf(item: OfficeItem): number {
  return item.top ?? item.height;
}

export function turnsOf(item: OfficeItem, slot: Pick<SlotInfo, 'kind' | 'bounds' | 'flush'>): number[] {
  if (slot.kind === 'wall' || slot.flush === true) return [0];
  if (item.round === true) return [0];
  const s = item.size;
  if (!s) return slot.kind === 'surface' ? [0, 1, 2, 3] : [0];
  const quarter = s.d <= slot.bounds.w + 1e-9 && s.w <= slot.bounds.d + 1e-9;
  return quarter ? [0, 1, 2, 3] : [0, 2];
}

export function turnAllowed(
  item: OfficeItem,
  slot: Pick<SlotInfo, 'kind' | 'bounds' | 'flush'>,
  turn: number,
): boolean {
  return Number.isInteger(turn) && turn >= 0 && turn <= 3 && turnsOf(item, slot).includes(turn);
}

export function shopIssues(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of OFFICE_ITEMS) {
    const at = `${item.id}:`;
    if (seen.has(item.id)) out.push(`${at} duplicate id`);
    seen.add(item.id);
    if (!Number.isInteger(item.price) || item.price <= 0)
      out.push(`${at} price must be a whole number`);
    if (item.minLevel < 1 || item.minLevel > 10) out.push(`${at} minLevel out of range`);
    if (item.kinds.length === 0) out.push(`${at} fits no slot kind`);
    if ((item.model === null) !== (item.procedural !== undefined))
      out.push(`${at} a model-less item must name its procedural builder`);
    if (item.paint && !item.family) out.push(`${at} paint without a family`);
    // (a procedural piece reads the tone itself
    if (item.family && !item.paint && item.model !== null) out.push(`${at} a family needs paint`);
    if (item.top !== undefined && (item.top <= 0 || item.top > item.height + 1e-9))
      out.push(`${at} top must be a height inside the piece`);
    if (item.light && !/^#[0-9A-Fa-f]{6}$/.test(item.light.color)) out.push(`${at} light colour`);
    for (const l of item.looks ?? [])
      if (!/^#[0-9A-Fa-f]{6}$/.test(l.swatch) || !l.id || !l.name) out.push(`${at} look ${l.id}`);
    const ids = variantOptions(item).map((v) => v.id);
    if (new Set(ids).size !== ids.length) out.push(`${at} variant ids collide`);
  }
  return out;
}
