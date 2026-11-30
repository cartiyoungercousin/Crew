// The shape of one thing the office shop sells (and the categories it is browsed by).

import type { FamilyId, PaintMap } from './palette';
import type { ItemRole, SlotKind } from './slots';

export const SHOP_CATEGORIES = [
  'plants',
  'lamps',
  'rugs',
  'wall',
  'seating',
  'shelves',
  'tables',
  'tech',
  'pets',
  'seasonal',
  'extras',
] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const CATEGORY_NAMES: Readonly<Record<ShopCategory, string>> = {
  plants: 'Plants',
  lamps: 'Lighting',
  rugs: 'Rugs',
  wall: 'Wall art',
  seating: 'Seating',
  shelves: 'Storage',
  tables: 'Tables',
  tech: 'Tech and toys',
  pets: 'Pets',
  seasonal: 'Seasonal',
  extras: 'Extras',
};

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export interface ItemLook {
  id: string;
  name: string;
  swatch: string;
}

export interface OfficeItem {
  /** Also the id the room remembers */
  id: string;
  name: string;
  category: ShopCategory;
  model: string | null;
  // The id of the code that builds it (scene/decor/items): set when `model` is null.
  procedural?: string;
  // The slot kinds it may stand in.
  kinds: readonly SlotKind[];
  retired?: boolean;
  role: ItemRole;
  minLevel: number;
  price: number;
  // Generated colour variants
  family?: FamilyId;
  paint?: PaintMap;
  // the house's own colourways of this model (catalog item variants), by id, when the generated
  // tones do not fit.
  catalogVariants?: readonly string[];
  looks?: readonly ItemLook[];
  size: { w: number; d: number } | null;
  height: number;
  top?: number;
  /** Looks the same from above when turned (a round rug, a plant): the turn control is not offered */
  round?: boolean;
  /** Gives light at night */
  light?: { color: string; pool?: number };
  moves?: boolean;
  /** Extra search words (the shop finds "cosy" or "retro") */
  tags?: readonly string[];
  // The season it belongs to, when it does.
  season?: Season;
}

export type ItemSpec = Omit<OfficeItem, 'category' | 'model' | 'procedural'> & {
  model?: string | null;
  procedural?: string;
};

export function defineItems(category: ShopCategory, specs: readonly ItemSpec[]): OfficeItem[] {
  return specs.map((s) => {
    const { model, procedural, ...rest } = s;
    if (model) return { ...rest, category, model };
    return { ...rest, category, model: null, procedural: procedural ?? s.id };
  });
}
