import { describe, expect, it } from 'vitest';
import { TIER_IDS } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { helipadGeometry, helipadSpec } from './Helipad';

const bps = loadBlueprints();

describe('the helipad markings', () => {
  it('only the Estate has a helipad: on its roof level, centred in the room, the circle clear of the corner planters', () => {
    for (const t of TIER_IDS) expect(helipadSpec(bps[t]) !== null, t).toBe(t === 'estate');
    const spec = helipadSpec(bps.estate)!;
    const room = bps.estate.floors.flatMap((f) => f.rooms).find((r) => r.id === 'helipad')!;
    expect(spec.level).toBe(3);
    expect(spec.x).toBe((room.rect.minX + room.rect.maxX) / 2);
    expect(spec.z).toBe((room.rect.minZ + room.rect.maxZ) / 2);
    expect(spec.radius).toBeGreaterThan(4);
    expect(spec.x + spec.radius).toBeLessThanOrEqual(room.rect.maxX - 1.5);
  });

  it('is one flat, vertex-coloured geometry that stays inside its circle plus the touchdown marks', () => {
    const g = helipadGeometry(5.5);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.y - b.min.y).toBeLessThan(0.01);
    expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(5.5 + 1.5);
    expect(g.getAttribute('color')).toBeDefined();
    expect(g.getAttribute('position').count).toBeGreaterThan(100);
  });
});
