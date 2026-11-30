import { describe, expect, it } from 'vitest';
import {
  BUBBLE_HEIGHT,
  BUBBLE_MARGIN,
  BUBBLE_TAIL,
  BUBBLE_WIDTH,
  placeBubble,
} from './bubbleLayout';

const win = { width: 1707, height: 1019 };
const onFloor = { x: 900, top: 900, bottom: 1017 };

describe('placeBubble', () => {
  it('goes above the buddy, centred on it, with the tail pointing at it', () => {
    const p = placeBubble(onFloor, win);
    expect(p.side).toBe('above');
    expect(p.width).toBe(BUBBLE_WIDTH);
    expect(p.left).toBeCloseTo(900 - BUBBLE_WIDTH / 2);
    expect(p.left + p.tailX).toBeCloseTo(900);
    expect(p.top + p.height + BUBBLE_TAIL).toBeCloseTo(900);
    expect(p.height).toBe(BUBBLE_HEIGHT);
  });

  it('clamps inside the window on the left and right; the tail keeps pointing at the buddy', () => {
    const left = placeBubble({ ...onFloor, x: 60 }, win);
    expect(left.left).toBe(BUBBLE_MARGIN);
    expect(left.left + left.tailX).toBeCloseTo(60, 0);
    const right = placeBubble({ ...onFloor, x: 1690 }, win);
    expect(right.left + right.width).toBe(win.width - BUBBLE_MARGIN);
    expect(right.tailX).toBeLessThanOrEqual(right.width - 30);
  });

  it('keeps the tail off the rounded corners when the buddy is far outside', () => {
    expect(placeBubble({ ...onFloor, x: -300 }, win).tailX).toBe(30);
    const p = placeBubble({ ...onFloor, x: 9999 }, win);
    expect(p.tailX).toBe(p.width - 30);
  });

  it('goes below a buddy that is hanging near the top of the screen', () => {
    const p = placeBubble({ x: 800, top: 30, bottom: 130 }, win);
    expect(p.side).toBe('below');
    expect(p.top).toBeCloseTo(130 + BUBBLE_TAIL);
    expect(p.top + p.height).toBeLessThanOrEqual(win.height - BUBBLE_MARGIN);
  });

  it('shrinks to the room it has instead of leaving the screen', () => {
    const short = { width: 1280, height: 520 };
    const p = placeBubble({ x: 640, top: 360, bottom: 480 }, short);
    expect(p.top).toBeGreaterThanOrEqual(BUBBLE_MARGIN);
    expect(p.top + p.height).toBeLessThanOrEqual(short.height - BUBBLE_MARGIN);
  });

  it('shrinks the width on a very narrow window', () => {
    const p = placeBubble({ x: 100, top: 500, bottom: 600 }, { width: 300, height: 900 });
    expect(p.width).toBeLessThanOrEqual(300 - 2 * BUBBLE_MARGIN);
    expect(p.left).toBeGreaterThanOrEqual(BUBBLE_MARGIN);
  });
});
