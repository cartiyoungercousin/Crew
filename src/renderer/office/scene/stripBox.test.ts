import { describe, expect, it } from 'vitest';
import { placeBubble, TOOLBAR_SAFE_TOP } from './bubblePlacement';
import { bubbleTop } from './stripBox';

describe('an approval bubble and the "Needs you" chips', () => {
  const strip = { right: 795, bottom: 124 };
  const view = { w: 1400, h: 860 };
  const size = { w: 200, h: 80 };

  it('only the toolbar is kept free without chips, or beside them', () => {
    expect(bubbleTop(100, null)).toBe(TOOLBAR_SAFE_TOP);
    expect(bubbleTop(900, strip)).toBe(TOOLBAR_SAFE_TOP);
  });

  it('a bubble that would open behind the chips opens clear of them', () => {
    const anchor = { x: 790, y: 172 };
    const before = placeBubble(anchor, size, view);
    expect(before.y).toBeLessThan(strip.bottom); // (behind the chips)
    const after = placeBubble(anchor, size, view, { top: bubbleTop(before.x, strip) });
    expect(after.y).toBeGreaterThan(strip.bottom);
  });
});
