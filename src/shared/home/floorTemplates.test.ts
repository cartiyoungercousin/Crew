import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOOR_TEMPLATES } from '../house/moduleTable';
import { LEGACY_UTILITY_ITEM_IDS, type CatalogItem } from './catalog';
import { FLOOR_TEMPLATE_DEFS, floorTemplateOf, templatePoint } from './floorTemplates';
import { isPaint } from './paint';

const catalog = (
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../assets/catalog/catalog.json'), 'utf8'),
  ) as { items: CatalogItem[] }
).items;
const byId = new Map(catalog.map((i) => [i.id, i]));

describe('Skyscraper floor templates', () => {
  it('there is one for every shell floor template the blueprint can name', () => {
    expect(Object.keys(FLOOR_TEMPLATE_DEFS).sort()).toEqual([...FLOOR_TEMPLATES].sort());
    for (const id of FLOOR_TEMPLATES) expect(floorTemplateOf(id)?.id).toBe(id);
    expect(floorTemplateOf('penthouse')).toBeNull();
  });

  it('every piece is a real catalog item that can stand in a hall, and none is a utility', () => {
    for (const def of Object.values(FLOOR_TEMPLATE_DEFS)) {
      expect(def.items.length, def.id).toBeGreaterThanOrEqual(10);
      for (const it of def.items) {
        const cat = byId.get(it.itemId);
        expect(cat, `${def.id}: ${it.itemId}`).toBeDefined();
        expect(LEGACY_UTILITY_ITEM_IDS).not.toContain(it.itemId);
        // a shell floor is one hall: room-restricted items (yard, kitchen, bedroom...) cannot go
        // there
        if (cat?.rooms) expect(cat.rooms, `${def.id}: ${it.itemId}`).toContain('hall');
        expect(cat?.placeOn, `${def.id}: ${it.itemId}`).toBe('floor');
        expect(it.fx).toBeGreaterThan(0);
        expect(it.fx).toBeLessThan(1);
        expect(it.fz).toBeGreaterThan(0);
        expect(it.fz).toBeLessThan(1);
        expect(it.rot % 15).toBe(0);
      }
    }
  });

  it('paints are real paints of the right kind', () => {
    for (const def of Object.values(FLOOR_TEMPLATE_DEFS)) {
      expect(byId.get(def.floorMat)?.category, def.id).toBe('floor');
      expect(byId.get(def.wallMat)?.category, def.id).toBe('wall');
      expect(isPaint(byId.get(def.wallMat))).toBe(true);
    }
  });

  it('the office floor adds work seats; each template has its own character', () => {
    const seatsOf = (id: string): number =>
      FLOOR_TEMPLATE_DEFS.office.items.reduce(
        (n, i) => n + (id === i.itemId ? (byId.get(i.itemId)?.workSpot?.seats ?? 0) : 0),
        0,
      );
    expect(seatsOf('benchDesk') + seatsOf('desk')).toBeGreaterThanOrEqual(6);
    expect(FLOOR_TEMPLATE_DEFS.game.items.some((i) => byId.get(i.itemId)?.activity)).toBe(true);
    expect(
      FLOOR_TEMPLATE_DEFS.residential.items.some((i) => byId.get(i.itemId)?.rest === 'bed'),
    ).toBe(true);
    expect(new Set(Object.values(FLOOR_TEMPLATE_DEFS).map((d) => d.wallMat)).size).toBeGreaterThan(
      3,
    );
  });

  it('positions are fractions of the room, snapped to the 0.25 m grid', () => {
    const rect = { minX: 12, maxX: 28, minZ: 6, maxZ: 22 };
    const p = templatePoint({ itemId: 'desk', fx: 0.5, fz: 0.25, rot: 0 }, rect);
    expect(p).toEqual({ x: 20, z: 10 });
    const odd = templatePoint({ itemId: 'desk', fx: 0.37, fz: 0.61, rot: 0 }, rect);
    expect(odd.x % 0.25).toBe(0);
    expect(odd.z % 0.25).toBe(0);
  });
});
