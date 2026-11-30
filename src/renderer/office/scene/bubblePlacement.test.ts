import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLACE_OPTIONS,
  TOOLBAR_SAFE_TOP,
  clampAnchor,
  placeBubble,
} from './bubblePlacement';

const viewport = { w: 1200, h: 800 };
const size = { w: 240, h: 100 };
const { margin, tail, cornerRadius, tailWidth } = DEFAULT_PLACE_OPTIONS;
const inset = cornerRadius + tailWidth / 2;

describe('placeBubble: normal case', () => {
  it('centres the bubble above the anchor with the tail in the middle', () => {
    const p = placeBubble({ x: 600, y: 400 }, size, viewport);
    expect(p).toEqual({
      x: 480,
      y: 400 - tail - size.h,
      tailX: 120,
      tipDx: 0,
      flipped: false,
      edge: null,
    });
  });

  it('can sit to one side of the anchor with the tail still aimed at it (a thought cloud beside the head)', () => {
    const cloud = { w: 53, h: 33 };
    const p = placeBubble({ x: 600, y: 400 }, cloud, viewport, { side: 34 });
    expect(p.x).toBeCloseTo(600 - cloud.w / 2 + 34, 5); // the cloud is right of the anchor
    expect(p.y).toBe(400 - tail - cloud.h); // and still above it
    expect(p.flipped).toBe(false);
    // the tail leaves the cloud over to the right of the anchor, so the circles lean back toward it
    expect(p.x + p.tailX).toBeGreaterThan(600);
    expect(p.tipDx).toBeLessThan(0);
    expect(p.x + p.tailX + p.tipDx).toBeCloseTo(600, 5);
  });

  it('puts a sideways cloud on the other side when the right-hand one is against the screen edge', () => {
    const cloud = { w: 53, h: 33 };
    const p = placeBubble({ x: 1180, y: 400 }, cloud, viewport, { side: 34 });
    expect(p.x + cloud.w / 2).toBeLessThan(1180); // left of the anchor
    expect(p.x + cloud.w).toBeLessThanOrEqual(viewport.w - margin);
    expect(p.tipDx).toBeGreaterThan(0);
  });

  it('clamps x inside the screen and slides the tail to keep pointing at the anchor', () => {
    const left = placeBubble({ x: 60, y: 400 }, size, viewport);
    expect(left.x).toBe(margin);
    expect(left.tailX).toBe(60 - margin);
    const right = placeBubble({ x: 1100, y: 400 }, size, viewport);
    expect(right.x).toBe(viewport.w - margin - size.w);
    expect(right.x + right.tailX).toBeCloseTo(1100, 5);
  });

  it('keeps the tail inside the rounded corners', () => {
    const left = placeBubble({ x: 9, y: 400 }, size, viewport);
    expect(left.tailX).toBe(inset);
    const right = placeBubble({ x: 1199, y: 400 }, size, viewport);
    expect(right.tailX).toBe(size.w - inset);
  });

  it('flips below the anchor when the top would be cut off', () => {
    const p = placeBubble({ x: 600, y: 60 }, size, viewport);
    expect(p.flipped).toBe(true);
    expect(p.y).toBeGreaterThan(60);
    expect(p.y + size.h).toBeLessThanOrEqual(viewport.h - margin);
    expect(p.edge).toBeNull();
  });

  it('never leaves the screen vertically, even when it cannot fit above or below', () => {
    const tall = { w: 240, h: 700 };
    const p = placeBubble({ x: 600, y: 400 }, tall, viewport);
    expect(p.y).toBeGreaterThanOrEqual(margin);
    expect(p.y + tall.h).toBeLessThanOrEqual(viewport.h - margin);
  });

  it('copes with a bubble wider than the viewport', () => {
    const p = placeBubble({ x: 100, y: 400 }, { w: 2000, h: 80 }, viewport);
    expect(p.x).toBe(margin);
  });
});

describe('placeBubble: anchor off screen', () => {
  it.each([
    ['left', { x: -200, y: 300 }],
    ['right', { x: 1500, y: 300 }],
    ['top', { x: 600, y: -150 }],
    ['bottom', { x: 600, y: 1000 }],
  ] as const)('pins to the %s edge with an arrow', (edge, anchor) => {
    const p = placeBubble(anchor, size, viewport);
    expect(p.edge).toBe(edge);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x + size.w).toBeLessThanOrEqual(viewport.w);
    expect(p.y + size.h).toBeLessThanOrEqual(viewport.h);
  });

  it('puts the side bubbles next to the edge and follows the anchor along it', () => {
    const left = placeBubble({ x: -100, y: 250 }, size, viewport);
    expect(left.x).toBe(margin + tail);
    expect(left.y + left.tailX).toBeCloseTo(250, 5);
    const right = placeBubble({ x: 1300, y: 250 }, size, viewport);
    expect(right.x + size.w).toBe(viewport.w - margin - tail);
  });

  it('uses the larger overshoot at a corner', () => {
    expect(placeBubble({ x: -500, y: -20 }, size, viewport).edge).toBe('left');
    expect(placeBubble({ x: -20, y: -500 }, size, viewport).edge).toBe('top');
  });

  it('keeps the arrow inside the bubble when the anchor is far along the edge', () => {
    const p = placeBubble({ x: -50, y: 5000 }, size, viewport);
    expect(p.edge).toBe('bottom'); // 4200 below beats 50 left
    expect(p.tailX).toBeGreaterThanOrEqual(inset);
    expect(p.tailX).toBeLessThanOrEqual(size.w - inset);
  });
});

describe('clampAnchor', () => {
  it('keeps a label rectangle fully on screen', () => {
    const lab = { w: 100, h: 28 };
    expect(clampAnchor({ x: 600, y: 400 }, lab, viewport)).toEqual({ x: 600, y: 400 });
    const c = clampAnchor({ x: -50, y: -50 }, lab, viewport);
    expect(c.x - lab.w / 2).toBe(margin);
    expect(c.y - lab.h).toBe(TOOLBAR_SAFE_TOP);
    const d = clampAnchor({ x: 5000, y: 5000 }, lab, viewport);
    expect(d.x + lab.w / 2).toBe(viewport.w - margin);
    expect(d.y).toBe(viewport.h - margin);
  });
});

describe('toolbar safe area', () => {
  it('flips a bubble that would sit under the toolbar', () => {
    // 100 px above the anchor would start at y=-10 and 90 would be under the 56 px toolbar band
    const p = placeBubble({ x: 600, y: 140 }, size, viewport);
    expect(p.flipped).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(TOOLBAR_SAFE_TOP);
  });
  it('keeps a pinned top-edge bubble below the toolbar', () => {
    const p = placeBubble({ x: 600, y: -300 }, size, viewport);
    expect(p.edge).toBe('top');
    expect(p.y).toBeGreaterThanOrEqual(TOOLBAR_SAFE_TOP);
  });
});
