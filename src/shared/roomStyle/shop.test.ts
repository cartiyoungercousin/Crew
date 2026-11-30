// The office shop against the real assets

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_LOOKS } from './catalogLooks';
import { decorPrice, tidy } from './pricing';
import { TONES } from './palette';
import {
  CATEGORY_NAMES,
  DEFAULT_SWATCH,
  OFFICE_ITEMS,
  SHOP_CATEGORIES,
  fitProblem,
  fits,
  hasVariant,
  itemOf,
  parseStashKey,
  priceOf,
  shopEntryCount,
  shopIssues,
  stashKey,
  variantOptions,
} from './shop';
import { SLOT_KINDS, allSlotIds, slotInfo } from './slots';

const ROOT = resolve(__dirname, '../../..');

interface CatalogItem {
  id: string;
  name: string;
  def: string | null;
  footprint: { w: number; d: number } | null;
  height: number;
  license: string;
  variants: { id: string; name: string; swatch: string }[];
}
const catalog = JSON.parse(readFileSync(resolve(ROOT, 'assets/catalog/catalog.json'), 'utf8')) as {
  items: CatalogItem[];
};
const catalogOf = (id: string): CatalogItem | undefined => catalog.items.find((i) => i.id === id);

// The material names of a glTF binary (its JSON chunk).
function materialNames(def: string): string[] {
  const file = resolve(ROOT, `assets/environment/${def}/${def}.glb`);
  const bytes = readFileSync(file);
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as {
    materials?: { name?: string }[];
  };
  return (json.materials ?? []).map((m) => m.name ?? '');
}

describe('the office shop table', () => {
  it('is well formed', () => {
    expect(shopIssues()).toEqual([]);
    expect(OFFICE_ITEMS.length).toBeGreaterThanOrEqual(40);
    for (const c of SHOP_CATEGORIES) {
      expect(CATEGORY_NAMES[c]).toBeTruthy();
      expect(
        OFFICE_ITEMS.some((i) => i.category === c),
        c,
      ).toBe(true);
    }
  });

  it('sells well over a hundred and fifty looks from a few dozen models', () => {
    expect(shopEntryCount()).toBeGreaterThanOrEqual(150);
    const models = new Set(OFFICE_ITEMS.flatMap((i) => (i.model ? [i.model] : [])));
    expect(models.size).toBeLessThan(shopEntryCount() / 3);
  });

  it('follows the level table of docs/COSMETICS_PLAN.md', () => {
    const at = (level: number): string[] =>
      OFFICE_ITEMS.filter((i) => i.minLevel === level).map((i) => i.id);
    expect(at(1).sort()).toEqual(
      [
        'pottedPlant',
        'cactusTall',
        'lampRoundFloor',
        'lampRoundTable',
        'plantSmall1',
        'rugDoormat',
        'bookcaseOpenLow',
        'books',
        'rubberDuck',
        'photoFrame',
      ].sort(),
    );
    expect(at(2)).toEqual(expect.arrayContaining(['fiddleFig', 'rugRectangle', 'lampSquareTable']));
    expect(at(3)).toEqual(
      expect.arrayContaining([
        'frameSquare',
        'wallShelf',
        'kitchenCounterDressed',
        'kitchenCoffeeMachine',
      ]),
    );
    expect(at(6)).toEqual(expect.arrayContaining(['loungeSofa', 'bookcaseOpen', 'radio']));
    expect(at(8)).toEqual(expect.arrayContaining(['quiltBasket', 'aquarium']));
    for (const i of OFFICE_ITEMS) expect(i.minLevel).toBeGreaterThanOrEqual(1);
    // the starter set covers every kind of place but the wall (wall art opens at Level 3)
    const starters = OFFICE_ITEMS.filter((i) => i.minLevel === 1);
    for (const kind of ['floor', 'rug', 'surface']) expect(starters.some((i) => i.kinds.includes(kind as 'floor')), kind).toBe(true);
  });

  it('keeps a price in whole Beans, with premium finishes a quarter dearer', () => {
    for (const item of OFFICE_ITEMS) {
      expect(Number.isInteger(item.price)).toBe(true);
      for (const v of variantOptions(item)) {
        const p = priceOf(item, v.id);
        expect(Number.isInteger(p)).toBe(true);
        expect(p).toBeGreaterThanOrEqual(item.price);
        if (v.premium) expect(p % 5).toBe(0);
        if (v.premium) expect(p).toBeGreaterThan(item.price);
        else expect(p).toBe(item.price);
      }
    }
    const sofa = itemOf('loungeSofa')!;
    // (the tables hold design prices; the user pays them through pricing.ts)
    expect(priceOf(sofa, null)).toBe(decorPrice(360));
    expect(priceOf(sofa, 'sage')).toBe(decorPrice(360));
    const lamp = itemOf('lampRoundFloor')!;
    expect(priceOf(lamp, 'brass')).toBe(tidy(decorPrice(90) * 1.25));
  });

  it('knows which looks an item has', () => {
    const sofa = itemOf('loungeSofa')!;
    expect(hasVariant(sofa, null)).toBe(true);
    expect(hasVariant(sofa, 'sage')).toBe(true);
    expect(hasVariant(sofa, 'brass')).toBe(false);
    expect(hasVariant(itemOf('frameSquare')!, 'dusk')).toBe(true);
    expect(hasVariant(itemOf('frameSquare')!, 'sage')).toBe(false);
    expect(hasVariant(itemOf('fernBig')!, 'sage')).toBe(false); // an item with no looks has only its own
  });

  it('round-trips the stash key', () => {
    expect(stashKey('loungeSofa', 'sage')).toBe('loungeSofa|sage');
    expect(stashKey('fernBig', null)).toBe('fernBig|');
    expect(parseStashKey('loungeSofa|sage')).toEqual({ item: 'loungeSofa', variant: 'sage' });
    expect(parseStashKey('fernBig|')).toEqual({ item: 'fernBig', variant: null });
    expect(parseStashKey('nothing|x')).toBeNull();
    expect(parseStashKey('|x')).toBeNull();
    expect(parseStashKey('fernBig')).toBeNull();
  });
});

describe('every item reuses a real house catalog model', () => {
  for (const item of OFFICE_ITEMS) {
    describe(item.id, () => {
      if (item.model === null) {
        it('is built in code', () => {
          expect(item.procedural).toBeTruthy();
        });
        return;
      }
      const model = item.model;
      const cat = catalogOf(model);

      it('is an item of the house catalog, on its own def, under a free license', () => {
        expect(cat, `no catalog item ${model}`).toBeDefined();
        expect(cat!.def).toBe(model);
        expect(cat!.license).toMatch(/^(CC0-1\.0|Crew-Original)$/);
        expect(existsSync(resolve(ROOT, `assets/environment/${model}/${model}.glb`))).toBe(true);
        expect(existsSync(resolve(ROOT, `assets/environment/${model}/${model}.def.json`))).toBe(
          true,
        );
      });

      it('has the catalog size the table says', () => {
        const fp = cat!.footprint;
        if (item.size === null) expect(fp === null || fp.w * fp.d <= 0.25 * 0.25 + 1e-9).toBe(true);
        else expect(fp).toMatchObject({ w: item.size.w, d: item.size.d });
        expect(Math.abs(cat!.height - item.height)).toBeLessThan(0.011);
      });

      it('repaints only materials the model has', () => {
        if (!item.paint) return;
        const have = new Set(materialNames(model));
        for (const role of ['main', 'dark', 'light'] as const)
          for (const name of item.paint[role] ?? [])
            expect(
              have.has(name),
              `${model} has no material "${name}" (has ${[...have].join(', ')})`,
            ).toBe(true);
      });

      it('names only colourways the catalog item has, and no tone id collides with one', () => {
        const have = new Set(cat!.variants.map((v) => v.id));
        for (const v of item.catalogVariants ?? [])
          expect(have.has(v), `${model} has no variant ${v}`).toBe(true);
        if (item.family && item.catalogVariants)
          for (const t of TONES[item.family]) expect(item.catalogVariants).not.toContain(t.id);
      });

      it('fits at least one slot of every kind it claims, and no slot of a kind it does not', () => {
        if (item.retired) {
          expect(allSlotIds().filter((id) => fits(item.id, id))).toEqual([]);
          return;
        }
        for (const kind of SLOT_KINDS) {
          const slots = allSlotIds().filter((id) => slotInfo(id)!.kind === kind);
          const ok = slots.filter((id) => fits(item.id, id));
          if (item.kinds.includes(kind))
            expect(ok.length, `${item.id} fits no ${kind} slot`).toBeGreaterThan(0);
          else expect(ok, `${item.id} must not fit ${kind}`).toEqual([]);
        }
      });
    });
  }
});

describe('the catalog colourways the shop shows', () => {
  it('match the house catalog exactly (name and swatch), for every colourway an item offers', () => {
    for (const item of OFFICE_ITEMS) {
      for (const id of item.catalogVariants ?? []) {
        const look = CATALOG_LOOKS[item.model ?? '']?.[id];
        expect(look, `${item.id} ${id} has no entry in catalogLooks.ts`).toBeDefined();
        const cat = catalogOf(item.model!)!.variants.find((v) => v.id === id)!;
        expect(look).toEqual({ name: cat.name, swatch: cat.swatch });
      }
    }
  });

  it('puts the real swatch in the shop (not a neutral grey) for a catalog colourway', () => {
    const frame = itemOf('frameSquare')!;
    const dusk = variantOptions(frame).find((v) => v.id === 'dusk')!;
    expect(dusk).toMatchObject({ name: 'Dusk', swatch: '#CDB6EA' });
    for (const item of OFFICE_ITEMS)
      for (const v of variantOptions(item).slice(1))
        expect(v.swatch, `${item.id} ${v.id}`).not.toBe(DEFAULT_SWATCH);
  });

  it('lists no colourway that nothing uses', () => {
    const used = new Set(OFFICE_ITEMS.flatMap((i) => (i.catalogVariants?.length ? [i.model] : [])));
    for (const model of Object.keys(CATALOG_LOOKS)) expect(used.has(model), model).toBe(true);
  });
});

describe('what fits where', () => {
  it('keeps a sofa out of a plant cell and a plant out of the sofa spot', () => {
    expect(fitProblem(itemOf('loungeSofa')!, slotInfo('ne.3')!)).toBe('wrong_kind');
    expect(fitProblem(itemOf('pottedPlant')!, slotInfo('island.sofa')!)).toBe('wrong_kind');
    expect(fitProblem(itemOf('pottedPlant')!, slotInfo('ne.3')!)).toBeNull();
    expect(fitProblem(itemOf('loungeDesignSofa')!, slotInfo('island.sofa')!)).toBeNull();
    // a bookcase stands in a wall run, never at the lounge island
    expect(fits('bookcaseOpen', 'ne.3')).toBe(true);
    expect(fits('bookcaseOpen', 'island.table')).toBe(false);
    expect(fits('aquarium', 'island.side')).toBe(false);
  });

  it('puts each piece in the zone it belongs to', () => {
    expect(fits('kitchenCounterDressed', 'ne.2')).toBe(true);
    expect(fits('kitchenCounterDressed', 'ne.3')).toBe(false);
    expect(fits('quiltBasket', 'sw.4')).toBe(true);
    expect(fits('aquarium', 'ne.4')).toBe(true);
    expect(fits('aquarium', 'sw.4')).toBe(false); // one aquarium spot, not a row of tanks
    expect(fits('loungeChairRelax', 'read.chair')).toBe(true);
    expect(fits('loungeChairRelax', 'island.chair-w')).toBe(false); // too deep for the island's armchair
    expect(fits('loungeSofaLong', 'plaza.corner')).toBe(true);
    expect(fits('tableCoffee', 'island.table')).toBe(true);
    expect(fits('fernBig', 'plaza.fern')).toBe(true);
    expect(fits('coatRackStanding', 'ne.2')).toBe(false); // the room has its own coat stand by the door
    expect(fits('plantSmall1', 'surf.shelf')).toBe(true);
    expect(fits('plantSmall1', 'surf.desk-0')).toBe(false);
  });

  it('turns a rug a quarter circle to fit, and refuses one that is not a rug for that spot', () => {
    expect(fits('rugRunner', 'rug.island')).toBe(true); // 0.75 x 2.5 turned in 2.5 x 1.8
    expect(fits('rugSquare', 'rug.island')).toBe(true);
    expect(fits('rugRectangle', 'rug.lounge')).toBe(true);
    expect(fits('rugDoormat', 'rug.door')).toBe(true);
    expect(fitProblem(itemOf('rugRectangle')!, slotInfo('rug.door')!)).toBe('wrong_kind');
    expect(fitProblem(itemOf('rugDoormat')!, slotInfo('rug.island')!)).toBe('wrong_kind');
  });

  it('keeps the tall things out of a desk', () => {
    expect(fits('lampSquareTable', 'surf.desk-0')).toBe(true);
    expect(fits('kitchenCoffeeMachine', 'surf.shelf')).toBe(true);
    expect(fits('kitchenCoffeeMachine', 'surf.coffee')).toBe(true);
    expect(fits('lampRoundFloor', 'surf.desk-0')).toBe(false);
  });

  it('gives every item for sale a spot somewhere, and each slot kind a few things to put in it', () => {
    for (const item of OFFICE_ITEMS.filter((i) => !i.retired))
      expect(
        allSlotIds().filter((id) => fits(item.id, id)).length,
        `${item.id} fits no spot`,
      ).toBeGreaterThan(0);
    for (const kind of SLOT_KINDS) {
      const items = OFFICE_ITEMS.filter((i) => i.kinds.includes(kind) && !i.retired);
      expect(items.length, kind).toBeGreaterThanOrEqual(3);
    }
  });

  it('retires only what no spot takes', () => {
    expect(OFFICE_ITEMS.filter((i) => i.retired).map((i) => i.id)).toEqual([
      'coatRackStanding',
      'bookcaseClosedWide',
    ]);
    // still a known item: a room that bought one keeps it in its stash
    expect(parseStashKey('bookcaseClosedWide|birch')).not.toBeNull();
  });
});
