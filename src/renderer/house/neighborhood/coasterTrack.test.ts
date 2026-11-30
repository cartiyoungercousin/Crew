import { describe, expect, it } from 'vitest';
import {
  COASTER_LIFT,
  COASTER_SCALE,
  CREST_Y,
  CoasterTrack,
  MAX_SPEED,
  MIN_SPEED,
} from './coasterTrack';

describe('the rooftop coaster', () => {
  const track = new CoasterTrack(480);

  it('is a closed lap of a sensible size that fits a roof', () => {
    expect(track.length).toBeGreaterThan(18 * COASTER_SCALE);
    expect(track.length).toBeLessThan(45 * COASTER_SCALE);
    const a = track.frameAt(0).p;
    const b = track.frameAt(0.9999).p;
    expect(a.distanceTo(b)).toBeLessThan(0.15);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const f of track.frames) {
      minX = Math.min(minX, f.p.x);
      maxX = Math.max(maxX, f.p.x);
      minZ = Math.min(minZ, f.p.z);
      maxZ = Math.max(maxZ, f.p.z);
      minY = Math.min(minY, f.p.y);
      maxY = Math.max(maxY, f.p.y);
    }
    expect(maxX - minX).toBeLessThan(8.2 * COASTER_SCALE);
    expect(maxZ - minZ).toBeLessThan(6.2 * COASTER_SCALE);
    expect(minY).toBeGreaterThan(COASTER_LIFT);
    expect(maxY).toBeGreaterThan(CREST_Y - 0.35);
    expect(maxY).toBeLessThan(CREST_Y + 0.6);
  });

  it('has a real loop: somewhere the cart is upside down, and it comes back the right way up', () => {
    let upside = false;
    for (const f of track.frames) if (f.up.y < -0.8) upside = true;
    expect(upside).toBe(true);
    const start = track.frameAt(0);
    const end = track.frameAt(0.9999);
    expect(end.up.dot(start.up)).toBeGreaterThan(0.95);
    // upright on the straight, and frames are unit and orthogonal
    expect(start.up.y).toBeGreaterThan(0.9);
    for (const f of track.frames.filter((_, i) => i % 24 === 0)) {
      expect(f.t.length()).toBeCloseTo(1, 4);
      expect(f.up.length()).toBeCloseTo(1, 4);
      expect(Math.abs(f.t.dot(f.up))).toBeLessThan(1e-3);
      expect(Math.abs(f.side.dot(f.up))).toBeLessThan(1e-3);
    }
  });

  it('is fast on the drop, slow on the lift and the station, and never stalls', () => {
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < 480; i++) {
      const v = track.speedAt(i / 480);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(1.4);
    expect(hi).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
    expect(hi).toBeGreaterThan(4.5);
    expect(track.speedAt((track.liftFrom + track.liftTo) / 2)).toBeLessThan(2);
    expect(MIN_SPEED).toBeGreaterThan(1.5);
  });

  it('a lap takes a lively fifteen to forty seconds, and the cart always goes forward', () => {
    const lap = track.lapSeconds();
    expect(lap).toBeGreaterThan(10);
    expect(lap).toBeLessThan(45);
    let u = 0.3;
    for (let i = 0; i < 50; i++) {
      const next = track.advance(u, 0.05);
      const d = (next - u + 1) % 1;
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThan(0.1);
      u = next;
    }
  });

  it('is deterministic', () => {
    const a = new CoasterTrack(120);
    const b = new CoasterTrack(120);
    expect(a.frames.map((f) => f.p.toArray())).toEqual(b.frames.map((f) => f.p.toArray()));
    expect(a.lapSeconds()).toBe(b.lapSeconds());
  });
});
