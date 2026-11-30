import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { layoutOffice } from './deskLayout';
import { CAMERA_DIRECTION, homeFrameFor, homeRegion, homeZoom } from './homeView';

// The Bean jar stands on the coffee counter

const FORWARD = CAMERA_DIRECTION.clone().negate();
const RIGHT = new Vector3().crossVectors(FORWARD, new Vector3(0, 1, 0)).normalize();
const UP = new Vector3().crossVectors(RIGHT, FORWARD).normalize();

function view(w: number, h: number): { viewW: number; viewH: number } {
  const viewH = Math.max(9.4, 13.4 / (w / h));
  return { viewW: viewH * (w / h), viewH };
}

/** Jar position on screen, -1..1 across the view (0 = centre) */
function jarOnScreen(n: number, w: number, h: number) {
  const layout = layoutOffice(n);
  const frame = homeFrameFor(layout);
  const { viewW, viewH } = view(w, h);
  const zoom = homeZoom(frame, viewW, viewH);
  const counter = layout.furniture.find((f) => f.id === 'coffee-counter');
  if (!counter) throw new Error('no coffee counter');
  const at = (y: number) =>
    new Vector3(counter.position.x + 0.05, y, counter.position.z - 0.04).sub(frame.target);
  return [0.85, 1.04].map((y) => ({
    x: at(y).dot(RIGHT) / (viewW / 2 / zoom),
    y: at(y).dot(UP) / (viewH / 2 / zoom),
  }));
}

describe('the coffee corner at the default camera', () => {
  for (const [w, h] of [
    [1280, 800],
    [1920, 1080],
  ] as const) {
    for (let n = 1; n <= 8; n++) {
      it(`shows the jar well inside the view (${n} agents, ${w} x ${h})`, () => {
        for (const p of jarOnScreen(n, w, h)) {
          expect(Math.abs(p.x)).toBeLessThan(0.85);
          expect(Math.abs(p.y)).toBeLessThan(0.85);
        }
      });
    }
  }

  it('is done without zooming the desks out: the framed region only follows the desks', () => {
    for (let n = 1; n <= 8; n++) {
      const l = layoutOffice(n);
      const r = homeRegion(l);
      for (const s of l.slots) {
        expect(r.minX).toBeLessThanOrEqual(s.footprint.minX);
        expect(r.maxX).toBeGreaterThanOrEqual(s.footprint.maxX);
      }
    }
  });
});
