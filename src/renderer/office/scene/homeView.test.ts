import { describe, expect, it } from 'vitest';
import { layoutOffice } from './deskLayout';
import {
  HOME_LEAN,
  HOME_ZOOM_MAX,
  HOME_ZOOM_MIN,
  homeFrameFor,
  homeRegion,
  homeZoom,
} from './homeView';

function view(w: number, h: number): { viewW: number; viewH: number } {
  const viewH = Math.max(9.4, 13.4 / (w / h));
  return { viewW: viewH * (w / h), viewH };
}

describe('home camera framing', () => {
  it('frames the desks, not the whole room', () => {
    for (let n = 0; n <= 12; n++) {
      const l = layoutOffice(n);
      const r = homeRegion(l);
      for (const s of l.slots) {
        expect(r.minX).toBeLessThanOrEqual(s.footprint.minX);
        expect(r.maxX).toBeGreaterThanOrEqual(s.footprint.maxX);
        expect(r.minZ).toBeLessThanOrEqual(s.footprint.minZ);
        expect(r.maxZ).toBeGreaterThanOrEqual(s.footprint.maxZ);
      }
      // Stays inside the room.
      expect(r.minZ).toBeGreaterThanOrEqual(0);
      expect(r.maxZ).toBeLessThanOrEqual(l.depth);
    }
  });

  it('looks at the middle of the region, leaning a little toward the globe', () => {
    const l = layoutOffice(1);
    const f = homeFrameFor(l);
    const r = homeRegion(l);
    const mid = { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
    const g = l.waypoints.globe;
    expect(f.target.x).toBeCloseTo(mid.x + (g.x - mid.x) * HOME_LEAN);
    expect(f.target.z).toBeCloseTo(mid.z + (g.z - mid.z) * HOME_LEAN);
    expect(f.halfW).toBeGreaterThan(0);
    expect(f.halfH).toBeGreaterThan(0);
  });

  it('stays between the zoom limits at both window sizes', () => {
    for (const [w, h] of [
      [1280, 800],
      [1920, 1080],
    ] as const) {
      const { viewW, viewH } = view(w, h);
      for (let n = 0; n <= 12; n++) {
        const z = homeZoom(homeFrameFor(layoutOffice(n)), viewW, viewH);
        expect(z).toBeGreaterThanOrEqual(HOME_ZOOM_MIN);
        expect(z).toBeLessThanOrEqual(HOME_ZOOM_MAX);
      }
    }
  });

  it('is much closer than the old whole-room view (zoom 1.0 for one agent, 0.83 for five)', () => {
    const { viewW, viewH } = view(1280, 800);
    expect(homeZoom(homeFrameFor(layoutOffice(1)), viewW, viewH)).toBeGreaterThanOrEqual(1.4);
    expect(homeZoom(homeFrameFor(layoutOffice(5)), viewW, viewH)).toBeGreaterThanOrEqual(1.0);
  });

  it('frames a full room (twelve desks and the lounge) without hitting the minimum zoom', () => {
    for (const [w, h] of [
      [1280, 800],
      [1920, 1080],
    ] as const) {
      const { viewW, viewH } = view(w, h);
      const l = layoutOffice(12);
      const z = homeZoom(homeFrameFor(l), viewW, viewH);
      expect(z, `${w}x${h}`).toBeGreaterThan(HOME_ZOOM_MIN);
      const r = homeRegion(l);
      for (const spot of l.lounge) {
        expect(spot.seat.x).toBeGreaterThanOrEqual(r.minX);
        expect(spot.seat.x).toBeLessThanOrEqual(r.maxX);
        expect(spot.seat.z).toBeGreaterThanOrEqual(r.minZ);
        expect(spot.seat.z).toBeLessThanOrEqual(r.maxZ);
      }
    }
  });

  it('zooms out for a bigger office and in for a smaller one', () => {
    const { viewW, viewH } = view(1280, 800);
    const one = homeZoom(homeFrameFor(layoutOffice(1)), viewW, viewH);
    const eight = homeZoom(homeFrameFor(layoutOffice(8)), viewW, viewH);
    expect(eight).toBeLessThanOrEqual(one);
  });
});
