import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  PITCH,
  clampRect,
  configureCamera,
  cropCamera,
  hitCircle,
  inflate,
  laneZ,
  mergeRects,
  overlaps,
  rectH,
  rectW,
  union,
  type PxRect,
} from './projection';

const W = 1707;
const H = 1019;

function toScreen(cam: OrthographicCamera, p: Vector3): { x: number; y: number } {
  const v = p.clone().project(cam);
  return {
    x: ((v.x + 1) / 2) * (cam.right - cam.left) * 0 + ((v.x + 1) / 2) * W,
    y: ((1 - v.y) / 2) * H,
  };
}

describe('the camera maps the 2D world 1:1 to screen px on the z = 0 plane', () => {
  it('a point at screen (x, y) lands on screen (x, y)', () => {
    const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 5000);
    configureCamera(cam, W, H);
    for (const [x, y] of [
      [0, 0],
      [100, 900],
      [853, 510],
      [1707, 1019],
      [1300, 40],
    ] as const) {
      const s = toScreen(cam, new Vector3(x, H - y, 0));
      expect(s.x).toBeCloseTo(x, 1);
      expect(s.y).toBeCloseTo(y, 1);
    }
  });

  it('things nearer the camera sit a touch lower on screen (a little pitch for depth)', () => {
    const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 5000);
    configureCamera(cam, W, H);
    const near = toScreen(cam, new Vector3(500, H - 600, 40));
    const far = toScreen(cam, new Vector3(500, H - 600, -40));
    expect(near.y).toBeGreaterThan(far.y);
    expect(near.y - far.y).toBeCloseTo(80 * Math.tan(PITCH), 1);
  });

  it('a cropped camera maps its rectangle onto the matching viewport with the same scale', () => {
    const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 5000);
    configureCamera(cam, W, H);
    const rect: PxRect = { left: 300, top: 800, right: 500, bottom: 1000 };
    cropCamera(cam, rect, W, H);
    // the NDC extent of the crop is the rectangle: its corners are at +-1
    const tl = new Vector3(300, H - 800, 0).project(cam);
    const br = new Vector3(500, H - 1000, 0).project(cam);
    expect(tl.x).toBeCloseTo(-1, 3);
    expect(tl.y).toBeCloseTo(1, 3);
    expect(br.x).toBeCloseTo(1, 3);
    expect(br.y).toBeCloseTo(-1, 3);
  });

  it('front minis are drawn over back ones', () => {
    expect(laneZ(0)).toBeGreaterThan(laneZ(1));
  });
});

describe('rectangles', () => {
  const a: PxRect = { left: 0, top: 0, right: 100, bottom: 100 };
  it('overlap and union', () => {
    expect(overlaps(a, { left: 90, top: 90, right: 200, bottom: 200 })).toBe(true);
    expect(overlaps(a, { left: 110, top: 0, right: 200, bottom: 100 })).toBe(false);
    expect(overlaps(a, { left: 110, top: 0, right: 200, bottom: 100 }, 20)).toBe(true);
    expect(union(a, { left: 50, top: -10, right: 150, bottom: 50 })).toEqual({
      left: 0,
      top: -10,
      right: 150,
      bottom: 100,
    });
    expect(inflate(a, 5)).toEqual({ left: -5, top: -5, right: 105, bottom: 105 });
  });

  it('mergeRects joins overlapping rectangles and caps how many regions are drawn', () => {
    const rects: PxRect[] = [
      { left: 0, top: 0, right: 50, bottom: 50 },
      { left: 40, top: 40, right: 90, bottom: 90 },
      { left: 400, top: 0, right: 450, bottom: 50 },
      { left: 800, top: 0, right: 850, bottom: 50 },
      { left: 1200, top: 900, right: 1250, bottom: 950 },
      { left: 0, top: 0, right: 0, bottom: 0 },
    ];
    expect(mergeRects(rects, 0, 10)).toHaveLength(4);
    const capped = mergeRects(rects, 0, 2);
    expect(capped).toHaveLength(2);
    // every original rectangle is still covered by a merged one
    for (const r of rects.slice(0, 5)) {
      expect(
        capped.some(
          (c) => c.left <= r.left && c.top <= r.top && c.right >= r.right && c.bottom >= r.bottom,
        ),
      ).toBe(true);
    }
  });

  it('clampRect keeps a region inside the window, on whole pixels', () => {
    const c = clampRect({ left: -4.5, top: 10.2, right: 2000, bottom: 1030.7 }, W, H);
    expect(c).toEqual({ left: 0, top: 10, right: W, bottom: H });
    expect(rectW(c)).toBe(W);
    expect(rectH(c)).toBe(H - 10);
  });
});

describe('hit circles', () => {
  it('finds the topmost circle under the point, with a little slop', () => {
    const circles = [
      { id: 'a', circle: { x: 100, y: 100, r: 30 } },
      { id: 'b', circle: { x: 110, y: 100, r: 30 } },
    ];
    expect(hitCircle(circles, 105, 100)).toBe('b');
    expect(hitCircle(circles, 70, 100)).toBe('a');
    expect(hitCircle(circles, 300, 300)).toBeNull();
    expect(hitCircle(circles, 100, 132)).toBe('a'); // within the 3 px slop
    expect(hitCircle(circles, 100, 140)).toBeNull();
  });
});
