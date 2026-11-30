// The elevator's floor buttons

import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { TIER_IDS } from '@shared/home/blueprint';
import { BUTTONS, buttonGrid, floorLabel } from './liftSigns';

describe('the floor buttons in the car', () => {
  it('names the floors as the readout does', () => {
    expect([-2, -1, 0, 1, 12].map(floorLabel)).toEqual(['B2', 'B1', 'G', '1', '12']);
  });

  it('every elevator of every house has a button per floor, inside the plate, none touching another', () => {
    const bps = loadBlueprints();
    const lifts = TIER_IDS.flatMap((t) => bps[t].connectors.filter((c) => c.kind === 'elevator'));
    expect(lifts.length).toBeGreaterThan(2);
    for (const c of lifts) {
      const grid = buttonGrid(c.levels);
      expect(grid.map((b) => b.level)).toEqual([...c.levels].sort((a, b) => a - b));
      const at = grid.map((b) => ({ x: b.u * BUTTONS.w, y: b.v * BUTTONS.h, r: b.r * BUTTONS.w }));
      at.forEach((b, i) => {
        expect(b.r).toBeGreaterThan(0.012);
        expect(b.x - b.r).toBeGreaterThan(0);
        expect(b.x + b.r).toBeLessThan(BUTTONS.w);
        expect(b.y - b.r).toBeGreaterThan(0);
        expect(b.y + b.r).toBeLessThan(BUTTONS.h);
        for (const o of at.slice(i + 1))
          expect(Math.hypot(b.x - o.x, b.y - o.y)).toBeGreaterThan(b.r + o.r);
      });
    }
  });
});
