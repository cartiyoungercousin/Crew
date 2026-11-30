// The procedural catalog pieces (catalogExtras.ts) as shipped

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTRA_ITEMS, gadgetOf, isBike, type ExtraGadget } from './catalogExtras';
import { MAX_COMFORT_PER_ITEM, validateCatalogItem, type CatalogItem } from './catalog';
import { CREW_TIPS, SNACKS, clockWords, pickFresh } from './gadgetText';

const root = resolve(import.meta.dirname, '../../..');
const assets = join(root, 'assets');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const catalog = read<{ items: CatalogItem[] }>(join(assets, 'catalog/catalog.json'));
const byId = new Map(catalog.items.map((i) => [i.id, i]));

interface Def {
  model: string | null;
  procedural?: boolean;
  footprint: { w: number; d: number } | null;
  cover?: { w: number; d: number };
  anchors: { seats?: unknown[]; lie?: unknown[]; door?: unknown };
  source?: { license: string };
}
const defOf = (id: string): Def => read<Def>(join(assets, 'environment', id, `${id}.def.json`));

const GADGETS: readonly ExtraGadget[] = [
  'sleep',
  'piano',
  'tips',
  'aquarium',
  'fireplace',
  'clock',
  'coffee',
  'jukebox',
  'statusBoard',
  'monitors',
  'fridge',
  'bath',
  'shower',
  'vacuum',
  'pet',
  'claw',
  'telescope',
  'fountain',
  'hotTub',
  'grill',
  'vehicle',
];

describe('procedural catalog pieces', () => {
  it('a substantial set across nice things, useful things and vehicles', () => {
    expect(EXTRA_ITEMS.length).toBeGreaterThanOrEqual(40);
    expect(
      EXTRA_ITEMS.filter((i) => i.gadget && i.gadget !== 'vehicle').length,
    ).toBeGreaterThanOrEqual(15);
    expect(EXTRA_ITEMS.filter((i) => i.category === 'car').length).toBeGreaterThanOrEqual(6);
    expect(EXTRA_ITEMS.filter((i) => i.rooms?.includes('yard')).length).toBeGreaterThanOrEqual(10);
    expect(new Set(EXTRA_ITEMS.map((i) => i.id)).size).toBe(EXTRA_ITEMS.length);
    // every gadget kind is used, and only known kinds
    for (const g of GADGETS)
      expect(
        EXTRA_ITEMS.some((i) => i.gadget === g),
        g,
      ).toBe(true);
  });

  it('every row ships in catalog.json as specified, valid, Crew-Original, with a thumbnail', () => {
    for (const e of EXTRA_ITEMS) {
      const it = byId.get(e.id);
      expect(it, e.id).toBeDefined();
      if (!it) continue;
      const v = validateCatalogItem(it);
      expect(v.ok ? [] : v.issues, e.id).toEqual([]);
      expect(it.name).toBe(e.name);
      expect(it.category).toBe(e.category);
      expect(it.price).toEqual({ currency: 'beans', amount: e.price });
      expect(it.comfort).toBe(e.comfort);
      expect(it.footprint).toEqual({ w: e.w, d: e.d });
      expect(it.height).toBe(e.height);
      expect(it.placeOn).toBe(e.placeOn);
      expect(it.tierUnlock).toBe(e.tier);
      expect(it.tags).toEqual(e.tags);
      expect(it.rooms).toEqual(e.rooms);
      expect(it.variants.map((x) => x.id)).toEqual((e.variants ?? []).map((x) => x[0]));
      expect(it.license, e.id).toBe('Crew-Original');
      expect(it.def).toBe(e.id);
      expect(existsSync(join(assets, `${it.thumbnail}.webp`)), `${e.id} thumbnail`).toBe(true);
    }
  });

  it('every row has a procedural def (no glTF model) with its footprint and role anchors', () => {
    for (const e of EXTRA_ITEMS) {
      const def = defOf(e.id);
      expect(def.model, e.id).toBeNull();
      expect(def.procedural, e.id).toBe(true);
      expect(def.source?.license, e.id).toBe('Crew-Original');
      if (e.category === 'rug') {
        expect(def.footprint).toBeNull();
        expect(def.cover).toEqual({ w: e.w, d: e.d });
      } else expect(def.footprint).toEqual({ w: e.w, d: e.d });
      const it = byId.get(e.id)!;
      if (it.rest === 'sofa' || it.workSpot)
        expect(def.anchors.seats?.length, e.id).toBe(e.seats?.length);
      if (it.workSpot) expect(it.workSpot.seats).toBe(def.anchors.seats?.length);
      if (it.rest === 'bed') expect(def.anchors.lie?.length, e.id).toBeGreaterThanOrEqual(1);
      if (e.category === 'car') expect(def.anchors.door, e.id).toBeDefined();
    }
  });

  it('prices follow the economy curve and Comfort follows the price', () => {
    for (const e of EXTRA_ITEMS) {
      expect(e.comfort, e.id).toBeGreaterThan(0);
      expect(e.comfort, e.id).toBeLessThanOrEqual(MAX_COMFORT_PER_ITEM);
      if (e.category === 'car') {
        if (isBike(e.tags)) {
          expect(e.price).toBeGreaterThanOrEqual(200);
          expect(e.price).toBeLessThan(1500);
        } else {
          expect(e.price, e.id).toBeGreaterThanOrEqual(1500);
          expect(e.price, e.id).toBeLessThanOrEqual(10000);
          expect(e.tier, e.id).toBe('villa');
        }
        continue;
      }
      expect(e.price, e.id).toBeGreaterThanOrEqual(40);
      expect(e.price, e.id).toBeLessThanOrEqual(e.tags.includes('statement') ? 2500 : 800);
      // small decor stays cheap; a big piece gives more Comfort than a trinket
      if (e.price < 100) expect(e.comfort, e.id).toBeLessThanOrEqual(6);
      // (a desk is work furniture: its worth is the work seat, like the launch desks)
      if (e.price >= 600 && e.category !== 'desk')
        expect(e.comfort, e.id).toBeGreaterThanOrEqual(9);
    }
  });

  it('garden pieces stay outdoors, vehicles park in the garage or the yard, wall pieces have a shallow depth', () => {
    for (const e of EXTRA_ITEMS) {
      if (e.category === 'car') expect(e.rooms, e.id).toEqual(['garage', 'yard']);
      if (e.placeOn === 'wall') expect(e.d, e.id).toBeLessThanOrEqual(0.25);
      if (e.rooms)
        for (const r of e.rooms) expect(['yard', 'terrace', 'pool', 'garage'], e.id).toContain(r);
    }
    for (const id of ['hammock', 'pergola', 'fountain', 'hotTub', 'kettleGrill', 'snowman'])
      expect(EXTRA_ITEMS.find((i) => i.id === id)?.rooms, id).toEqual(
        expect.arrayContaining(['yard']),
      );
  });

  it('gadgetOf names the gadget of an item, null for the rest', () => {
    expect(gadgetOf('espressoBar')).toBe('coffee');
    expect(gadgetOf('carSports')).toBe('vehicle');
    expect(gadgetOf('persianRug')).toBeNull();
    expect(gadgetOf('loungeSofa')).toBeNull();
  });
});

describe('gadget words', () => {
  it('tips and snacks are plain, short and distinct', () => {
    expect(new Set(CREW_TIPS).size).toBe(CREW_TIPS.length);
    for (const t of CREW_TIPS) expect(t.length).toBeLessThan(170);
    expect(new Set(SNACKS).size).toBe(SNACKS.length);
  });

  it('pickFresh never repeats the last pick when it can', () => {
    for (let r = 0; r < 1; r += 0.05) expect(pickFresh(['a', 'b', 'c'], 'b', r)).not.toBe('b');
    expect(pickFresh(['only'], 'only', 0.5)).toBe('only');
  });

  it('clockWords reads a time the way people say it', () => {
    expect(clockWords(new Date(2026, 0, 1, 0, 5))).toBe('12:05 am');
    expect(clockWords(new Date(2026, 0, 1, 16, 12))).toBe('4:12 pm');
    expect(clockWords(new Date(2026, 0, 1, 12, 0))).toBe('12:00 pm');
  });
});
