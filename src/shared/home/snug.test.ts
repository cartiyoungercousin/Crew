import { describe, expect, it } from 'vitest';
import shipped from '../../../assets/catalog/catalog.json';
import { roomsOf } from './blueprint';
import { loadBlueprints } from './blueprints';
import type { CatalogItem } from './catalog';
import { snugShift } from './interiorRules';

const byId = new Map((shipped.items as unknown as CatalogItem[]).map((i) => [i.id, i]));
const room = roomsOf(loadBlueprints().cottage).find((r) => r.id === 'living')!;
const r = room.rect;
const shift = (itemId: string, x: number, z: number, rot: number) =>
  snugShift({ itemId, x, z, rot }, byId.get(itemId)!, room);

describe('snugShift', () => {
  it('pushes a cabinet and a bookcase up to the wall behind them, whichever it is', () => {
    expect(shift('cabinetTelevision', r.maxX - 0.5, r.minZ + 3, 270).x).toBeCloseTo(0.12, 5);
    expect(shift('bookcaseOpen', r.minX + 0.5, r.minZ + 3, 90).x).toBeCloseTo(-0.12, 5);
    expect(shift('bookcaseOpen', r.minX + 3, r.maxZ - 0.5, 180).z).toBeCloseTo(0.12, 5);
  });

  it('leaves alone what stands in the room, and what somebody sits, works or plays at', () => {
    for (const [id, x, rot] of [
      ['bookcaseOpen', r.minX + 2.5, 90],
      ['desk', r.minX + 0.75, 0],
      ['bedSingle', r.minX + 1.25, 90],
      ['gameNook', r.minX + 1.5, 90],
      ['pottedPlant', r.minX + 0.5, 0],
    ] as const)
      expect(Math.hypot(...Object.values(shift(id, x, r.minZ + 3, rot))), id).toBe(0);
  });

  it('brings every wall piece out to the face of the wall', () => {
    for (const cat of byId.values()) {
      const deep = cat.footprint?.dz ?? 0;
      if (cat.placeOn !== 'wall' || deep <= 0) continue;
      const s = shift(cat.id, r.minX, r.minZ + 3, 90);
      expect(s.x - deep, `${cat.id}: its back at the wall's face`).toBeCloseTo(0.1, 5);
      expect(s.z).toBeCloseTo(0, 9);
    }
  });
});
