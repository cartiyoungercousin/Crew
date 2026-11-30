import { describe, expect, it } from 'vitest';
import { loadBlueprints } from './blueprints';
import { catalogItems } from './fixtures';
import { isPaint, ownedPaintIds } from './paint';
import type { CatalogItem } from './catalog';

const bps = loadBlueprints();
const paint = (id: string, category: 'wall' | 'floor', extra: Partial<CatalogItem> = {}) =>
  ({
    ...catalogItems[2]!,
    id,
    category,
    placeOn: 'none',
    footprint: null,
    walkable: false,
    ...extra,
  }) as CatalogItem;

describe('paint ownership', () => {
  const catalog = [
    ...catalogItems,
    paint('wallFree', 'wall', { ownedByDefault: true }),
    paint('wallBought', 'wall'),
    paint('wallOther', 'wall'),
    paint('floorBlueprint', 'floor'),
  ];

  it('knows what a paint is', () => {
    expect(isPaint(paint('x', 'wall'))).toBe(true);
    expect(isPaint(paint('x', 'floor'))).toBe(true);
    expect(isPaint(catalogItems[0])).toBe(false);
    expect(isPaint(undefined)).toBe(false);
  });

  it("is the free paints, the house's own colours and the bought ones, nothing else", () => {
    const bp = structuredClone(bps.cottage);
    const room = bp.floors[0]!.rooms[0]!;
    room.floorMat = 'floorBlueprint';
    const owned = ownedPaintIds({
      catalog,
      blueprint: bp,
      expansions: [],
      ownedItemIds: ['wallBought', 'desk'],
    });
    for (const id of ['floorBlueprint', 'wallBought', 'wallFree'])
      expect(owned.has(id), id).toBe(true);
    expect(owned.has('wallOther')).toBe(false);
    expect(owned.has('desk')).toBe(false);
  });
});
