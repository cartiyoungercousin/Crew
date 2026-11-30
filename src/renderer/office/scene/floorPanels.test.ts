import { describe, expect, it } from 'vitest';
import { BOARDS_PER_PANEL, PANELS_PER_SIDE, panelPlan } from './floorPanels';

describe('floor panels', () => {
  it('lays every panel of the repeat once', () => {
    const plan = panelPlan('a');
    expect(plan).toHaveLength(PANELS_PER_SIDE * PANELS_PER_SIDE);
    expect(new Set(plan.map((p) => `${p.col},${p.row}`)).size).toBe(plan.length);
  });

  it('turns panels in a checker, so neighbours always run the other way and the repeat tiles', () => {
    const plan = panelPlan('a');
    for (const p of plan) {
      const right = plan.find((q) => q.col === (p.col + 1) % PANELS_PER_SIDE && q.row === p.row);
      const below = plan.find((q) => q.row === (p.row + 1) % PANELS_PER_SIDE && q.col === p.col);
      expect(right?.turn).not.toBe(p.turn);
      expect(below?.turn).not.toBe(p.turn);
    }
  });

  it('is the same floor for the same seed and a different one for another', () => {
    expect(panelPlan('room')).toEqual(panelPlan('room'));
    expect(panelPlan('room')).not.toEqual(panelPlan('other'));
  });

  it('keeps the tone differences small and the board count sensible', () => {
    for (const p of panelPlan('x')) expect(Math.abs(p.tone)).toBeLessThanOrEqual(1);
    expect(BOARDS_PER_PANEL).toBeGreaterThan(2);
  });
});
