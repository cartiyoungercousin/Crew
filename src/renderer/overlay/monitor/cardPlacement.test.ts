import { describe, expect, it } from 'vitest';
import { CARD_GAP, CARD_MARGIN, CARD_MAX_HEIGHT, CARD_WIDTH, placeCard } from './cardPlacement';

const win = { width: 1920, height: 1040 };

describe('hover card placement', () => {
  it('goes above a buddy on the floor, growing upward from its head', () => {
    const p = placeCard({ x: 960, top: 900, bottom: 1030 }, win);
    expect(p.side).toBe('above');
    expect(p.edge).toBe(win.height - (900 - CARD_GAP));
    expect(p.width).toBe(CARD_WIDTH);
    expect(p.left).toBe(960 - CARD_WIDTH / 2);
    expect(p.maxHeight).toBe(CARD_MAX_HEIGHT);
  });

  it('goes below a buddy near the top of the screen', () => {
    const p = placeCard({ x: 960, top: 30, bottom: 110 }, win);
    expect(p.side).toBe('below');
    expect(p.edge).toBe(110 + CARD_GAP);
  });

  it('stays inside the window at the edges and keeps the tail on the buddy', () => {
    const left = placeCard({ x: 10, top: 900, bottom: 1030 }, win);
    expect(left.left).toBe(CARD_MARGIN);
    expect(left.tailX).toBeGreaterThanOrEqual(28);
    const right = placeCard({ x: 1915, top: 900, bottom: 1030 }, win);
    expect(right.left + right.width).toBe(win.width - CARD_MARGIN);
    expect(right.tailX).toBeLessThanOrEqual(right.width - 28);
  });

  it('shrinks to a narrow window and never asks for less than a usable height', () => {
    const p = placeCard({ x: 100, top: 150, bottom: 200 }, { width: 240, height: 400 });
    expect(p.width).toBe(240 - 2 * CARD_MARGIN);
    expect(p.maxHeight).toBeGreaterThanOrEqual(120);
  });
});
