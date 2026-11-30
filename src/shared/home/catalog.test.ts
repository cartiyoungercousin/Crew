import { describe, expect, it } from 'vitest';
import {
  LEGACY_TIER_MAP,
  canBuy,
  normalizeCatalog,
  seatsOf,
  validateCatalog,
  validateCatalogItem,
  type CatalogItem,
} from './catalog';
import { catalogItems, lookup } from './fixtures';

const item = (id: string): CatalogItem => JSON.parse(JSON.stringify(lookup(id))) as CatalogItem;
const issues = (v: unknown): string[] => {
  const r = validateCatalogItem(v);
  return r.ok ? [] : r.issues.map((i) => i.path);
};

describe('catalog (schema 2)', () => {
  it('accepts every fixture item and the whole fixture catalog', () => {
    for (const it of catalogItems) expect(issues(it)).toEqual([]);
    expect(validateCatalog({ schema: 2, items: catalogItems }).ok).toBe(true);
  });

  it('rejects bad fields', () => {
    const s = item('sofa') as unknown as Record<string, unknown>;
    s.license = 'GPL-3.0';
    s.comfort = 99;
    s.price = { currency: 'gold', amount: 5 };
    s.category = 'spaceship';
    expect(issues(s)).toEqual(expect.arrayContaining(['license', 'comfort', 'price', 'category']));
  });

  it('accepts the project own licence (Crew-Original) next to CC0, and still rejects anything else', () => {
    const own = item('sofa');
    own.license = 'Crew-Original';
    expect(issues(own)).toEqual([]);
    own.license = 'crew-original';
    expect(issues(own)).toContain('license');
    own.license = 'All-Rights-Reserved';
    expect(issues(own)).toContain('license');
  });

  it('the utility category and role are gone: such an item is simply invalid', () => {
    const wb = item('sofa') as unknown as Record<string, unknown>;
    wb.category = 'utility';
    expect(issues(wb)).toContain('category');
  });

  it('workSpot { seats }: desks must have one, 1-8 seats, only desks and tables', () => {
    const desk = item('desk');
    delete desk.workSpot;
    expect(issues(desk)).toContain('workSpot');
    expect(seatsOf(lookup('desk'))).toBe(1);
    expect(seatsOf(lookup('kitchenTable'))).toBe(4);
    expect(seatsOf(lookup('sofa'))).toBe(0);
    const table = item('kitchenTable');
    table.workSpot = { seats: 9 };
    expect(issues(table)).toContain('workSpot');
    table.workSpot = { seats: 0 };
    expect(issues(table)).toContain('workSpot');
    const sofa = item('sofa');
    sofa.workSpot = { seats: 2 };
    expect(issues(sofa)).toContain('workSpot');
    // the old flag is not part of schema 2
    const legacy = { ...item('desk'), deskSlot: true } as Record<string, unknown>;
    delete legacy.workSpot;
    expect(issues(legacy)).toContain('workSpot');
  });

  it("rest: 'bed' or 'sofa', on the floor", () => {
    expect(issues(item('bed'))).toEqual([]);
    expect(issues(item('loungeSofa'))).toEqual([]);
    const bad = { ...item('bed'), rest: 'hammock' } as unknown as Record<string, unknown>;
    expect(issues(bad)).toContain('rest');
    const wall = { ...item('art'), rest: 'bed' } as unknown as Record<string, unknown>;
    expect(issues(wall)).toContain('rest');
  });

  it('keeps the other role rules: only rugs walkable, floor items need a footprint, activities are stations', () => {
    const sofa = item('sofa');
    sofa.walkable = true;
    expect(issues(sofa)).toContain('walkable');
    const plant = item('plant');
    plant.footprint = null;
    expect(issues(plant)).toContain('footprint');
    const act = { ...item('sofa'), activity: 'pool' } as unknown as Record<string, unknown>;
    expect(issues(act)).toContain('category');
    expect(issues({ ...item('pool'), activity: 'swim' })).toEqual([]);
    expect(issues({ ...item('pool'), activity: 'sunbathe' })).toEqual([]);
  });

  it('a catalog needs unique ids but no utility roles', () => {
    expect(validateCatalog({ schema: 2, items: catalogItems.slice(0, 3) }).ok).toBe(true);
    const dup = validateCatalog({ schema: 2, items: [...catalogItems, catalogItems[1]] });
    expect(dup.ok).toBe(false);
  });

  it('paint items carry colours; ownedByDefault is a boolean', () => {
    const base = item('plant') as unknown as Record<string, unknown>;
    const paint = {
      ...base,
      id: 'floorHoney',
      category: 'floor',
      def: null,
      footprint: null,
      placeOn: 'none',
      paint: { kind: 'floor', colors: ['#E3BE94', '#D9AE82'] },
    };
    expect(issues(paint)).toEqual([]);
    expect(issues({ ...paint, paint: undefined })).toContain('paint');
    expect(issues({ ...paint, paint: { kind: 'wall', colors: ['#E3BE94'] } })).toContain('paint');
    expect(issues({ ...paint, paint: { kind: 'floor', colors: ['red'] } })).toContain('paint');
    expect(issues({ ...paint, placeOn: 'floor' })).toContain('placeOn');
    expect(issues({ ...base, ownedByDefault: true })).toEqual([]);
    expect(issues({ ...base, ownedByDefault: 'yes' })).toContain('ownedByDefault');
  });

  it('canBuy: price, tier lock and per-home limit (house tiers)', () => {
    expect(canBuy({ ...item('sofa'), price: null }, 'skyscraper', 0)).toEqual({
      ok: false,
      reason: 'not_for_sale',
    });
    expect(canBuy(item('pool'), 'cottage', 0)).toEqual({ ok: false, reason: 'locked' });
    expect(canBuy(item('pool'), 'house', 0)).toEqual({ ok: true });
    expect(canBuy(item('pool'), 'villa', 1)).toEqual({ ok: false, reason: 'limit' });
  });
});

describe('legacy catalog (schema 1) is read until the pipeline regenerates it', () => {
  const legacy = (): { schema: 1; items: Record<string, unknown>[] } => {
    const raw = (id: string, extra: Record<string, unknown>): Record<string, unknown> => ({
      ...JSON.parse(JSON.stringify(lookup(id))),
      schema: 1,
      ...extra,
    });
    const desk = raw('desk', { tierUnlock: 'desk', deskSlot: true });
    delete desk.workSpot;
    return {
      schema: 1,
      items: [
        desk,
        raw('pool', { tierUnlock: 'office' }),
        raw('plant', { tierUnlock: 'house' }),
        raw('sofa', { tierUnlock: 'house_garage' }),
        raw('sofa', {
          id: 'whiteboard',
          category: 'utility',
          utility: 'whiteboard',
          price: null,
        }),
        raw('sofa', {
          id: 'coffeeCounter',
          category: 'utility',
          utility: 'coffeeCounter',
          price: null,
          activity: 'coffeeChat',
        }),
      ],
    };
  };

  it('converts deskSlot to workSpot, remaps tiers and leaves utility items out of the house', () => {
    const n = normalizeCatalog(legacy());
    expect(n.legacy).toBe(true);
    expect(n.excluded.sort()).toEqual(['coffeeCounter', 'whiteboard']);
    const r = validateCatalog(legacy());
    expect(r.ok ? [] : r.issues).toEqual([]);
    if (!r.ok) return;
    const byId = new Map(r.value.items.map((i) => [i.id, i]));
    expect(r.value.schema).toBe(2);
    expect(byId.has('whiteboard')).toBe(false);
    expect(byId.has('coffeeCounter')).toBe(false);
    expect(byId.get('desk')?.workSpot).toEqual({ seats: 1 });
    expect(byId.get('desk')?.tierUnlock).toBe('cottage');
    expect(byId.get('pool')?.tierUnlock).toBe('house'); // office -> house
    expect(byId.get('plant')?.tierUnlock).toBe('villa'); // old house -> villa
    expect(byId.get('sofa')?.tierUnlock).toBe('villa'); // house_garage -> villa
  });

  it('the tier map is exactly the plan: desk and studio to cottage, office to house, house and house_garage to villa', () => {
    expect(LEGACY_TIER_MAP).toEqual({
      desk: 'cottage',
      studio: 'cottage',
      office: 'house',
      house: 'villa',
      house_garage: 'villa',
    });
  });

  it('a schema 2 catalog is not touched', () => {
    const input = { schema: 2, items: catalogItems };
    expect(normalizeCatalog(input)).toEqual({ input, excluded: [], legacy: false });
  });
});
