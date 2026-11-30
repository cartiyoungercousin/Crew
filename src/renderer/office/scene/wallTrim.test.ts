import { describe, expect, it } from 'vitest';
import { MAX_TESTED_AGENTS, layoutOffice } from './deskLayout';
import {
  CASING_DEPTH,
  DOOR_HEIGHT,
  WINDOW_WIDTH,
  WINDOW_Y0,
  WINDOW_Y1,
  doorSpan,
  wallTrim,
} from './wallTrim';

/** Open interval overlap: touching at an end does not count */
const overlaps = (a0: number, a1: number, b0: number, b1: number): boolean =>
  Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;

const SIZES = Array.from({ length: MAX_TESTED_AGENTS + 1 }, (_, i) => i);

describe.each(SIZES)('the wall trim of a room for %i agents', (n) => {
  const layout = layoutOffice(n);
  const trim = wallTrim(layout);
  const door = doorSpan(layout);

  it('never crosses the door opening', () => {
    for (const seg of trim.filter(
      (s) => s.wall === 'z0' && s.kind !== 'casing-side' && s.kind !== 'casing-head',
    )) {
      const crossesDoorway =
        overlaps(seg.from, seg.to, door.from, door.to) && overlaps(seg.y0, seg.y1, 0, DOOR_HEIGHT);
      expect(crossesDoorway, `${seg.kind} ${seg.from.toFixed(3)}..${seg.to.toFixed(3)}`).toBe(
        false,
      );
    }
  });

  it('puts the casing outside the opening and the head above it', () => {
    const sides = trim.filter((s) => s.kind === 'casing-side');
    expect(sides).toHaveLength(2);
    for (const side of sides) expect(overlaps(side.from, side.to, door.from, door.to)).toBe(false);
    const head = trim.find((s) => s.kind === 'casing-head')!;
    expect(head.y0).toBeGreaterThanOrEqual(DOOR_HEIGHT);
    expect(head.from).toBeLessThan(door.from);
    expect(head.to).toBeGreaterThan(door.to);
  });

  it('ends the rail and the baseboard at the casing, standing no prouder than it', () => {
    for (const seg of trim.filter(
      (s) => s.wall === 'z0' && (s.kind === 'rail' || s.kind === 'baseboard'),
    )) {
      expect(seg.depth).toBeLessThanOrEqual(CASING_DEPTH);
      expect(seg.to <= door.from - 0.05 + 1e-9 || seg.from >= door.to + 0.05 - 1e-9).toBe(true);
    }
  });

  it('still runs along the whole window wall, below every window opening', () => {
    const rail = trim.filter((s) => s.wall === 'x0' && s.kind === 'rail');
    expect(rail.length).toBeGreaterThan(0);
    for (const seg of trim.filter((s) => s.wall === 'x0')) {
      for (const zc of layout.windows) {
        const inSpan = overlaps(seg.from, seg.to, zc - WINDOW_WIDTH / 2, zc + WINDOW_WIDTH / 2);
        if (inSpan)
          expect(overlaps(seg.y0, seg.y1, WINDOW_Y0, WINDOW_Y1), `window at z ${zc}`).toBe(false);
      }
    }
  });

  it('leaves the space in front of the doorway empty', () => {
    // a walking lane the width of the door, from the wall to a body's depth into the room
    for (const item of layout.furniture) {
      if (!item.footprint) continue;
      const f = item.footprint;
      const blocks =
        overlaps(f.minX, f.maxX, door.from, door.to) && overlaps(f.minZ, f.maxZ, 0, 0.9);
      expect(blocks, `${item.id} in front of the door`).toBe(false);
    }
    for (const slot of layout.slots) {
      const f = slot.footprint;
      expect(overlaps(f.minX, f.maxX, door.from, door.to) && overlaps(f.minZ, f.maxZ, 0, 0.9)).toBe(
        false,
      );
    }
  });
});
