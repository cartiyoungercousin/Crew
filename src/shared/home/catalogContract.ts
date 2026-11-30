export const HOUSE_TIERS = ['cottage', 'house', 'villa', 'tower', 'skyscraper'] as const;

// The office's utility items: monitoring mode only, never in the house catalog.
export const OFFICE_UTILITY_IDS = [
  'whiteboard',
  'inbox',
  'reviewDesk',
  'filingCabinet',
  'coffeeCounter',
  'globe',
  'guardPost',
] as const;

export interface LaunchItem {
  schema: number;
  id: string;
  name: string;
  category: string;
  price: { currency: string; amount: number } | null;
  def: string | null;
  footprint: { w: number; d: number } | null;
  placeOn: string;
  tierUnlock: string;
  tags: string[];
  license: string;
  workSpot?: { seats: number };
  rest?: string;
  activity?: string;
  rooms?: string[];
  ownedByDefault?: boolean;
  [key: string]: unknown;
}

export interface LaunchCatalog {
  schema: number;
  items: LaunchItem[];
}

export const MAX_SEATS = 8;
export const OUTDOOR_ROOM_KINDS = ['yard', 'pool', 'terrace'] as const;
// Stations that live outdoors (activities.ts ACTIVITY_RULES outdoor): they may only go in outdoor
// room kinds.
export const OUTDOOR_ACTIVITIES = ['basketball', 'garden', 'swim', 'sunbathe'] as const;

export function launchCatalogIssues(catalog: LaunchCatalog): string[] {
  const out: string[] = [];
  if (catalog.schema !== 2) out.push(`catalog.json schema is ${catalog.schema}, expected 2`);
  const ids = new Set<string>();
  for (const it of catalog.items) {
    const at = `${it.id}:`;
    if (it.schema !== 2) out.push(`${at} item schema ${it.schema}, expected 2`);
    if (ids.has(it.id)) out.push(`${at} duplicate id`);
    ids.add(it.id);
    if ((OFFICE_UTILITY_IDS as readonly string[]).includes(it.id))
      out.push(`${at} is an office utility item (monitoring mode only)`);
    if (it.category === 'utility' || 'utility' in it)
      out.push(`${at} utility role in the house catalog`);
    if ('deskSlot' in it) out.push(`${at} deskSlot is gone: use workSpot { seats }`);
    if (!(HOUSE_TIERS as readonly string[]).includes(it.tierUnlock))
      out.push(`${at} tierUnlock "${it.tierUnlock}" is not a house tier`);
    if (it.workSpot !== undefined) {
      const n = it.workSpot.seats;
      if (!Number.isInteger(n) || n < 1 || n > MAX_SEATS)
        out.push(`${at} workSpot.seats ${n} out of 1-${MAX_SEATS}`);
      if (it.category !== 'desk' && it.category !== 'table')
        out.push(`${at} workSpot on a ${it.category}`);
      if (it.placeOn !== 'floor') out.push(`${at} a work spot stands on the floor`);
    }
    if (it.category === 'desk' && it.workSpot === undefined)
      out.push(`${at} a desk needs workSpot`);
    if (it.rest !== undefined) {
      if (it.rest !== 'bed' && it.rest !== 'sofa') out.push(`${at} rest "${it.rest}"`);
      if (it.placeOn !== 'floor') out.push(`${at} a bed or sofa stands on the floor`);
    }
    if (it.activity && (OUTDOOR_ACTIVITIES as readonly string[]).includes(it.activity)) {
      const rooms = it.rooms ?? [];
      if (!rooms.some((r) => (OUTDOOR_ROOM_KINDS as readonly string[]).includes(r)))
        out.push(
          `${at} an outdoor station needs an outdoor room kind (yard, pool, terrace), has ${JSON.stringify(rooms)}`,
        );
    }
    // (a bicycle or a moped, tag 'bike', is a vehicle you can have before the Villa)
    if (it.category === 'car' && it.tierUnlock !== 'villa' && !it.tags.includes('bike'))
      out.push(`${at} cars unlock at the Villa`);
    if (it.category === 'car' && !(it.rooms ?? []).some((r) => r === 'garage' || r === 'yard'))
      out.push(`${at} a vehicle parks in the garage or the yard`);
  }
  return out;
}
