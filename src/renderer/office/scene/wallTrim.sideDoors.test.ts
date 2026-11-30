import { describe, expect, it } from 'vitest';
import { withSideDoors } from './decorSlots';
import { MAX_TESTED_AGENTS, layoutOffice } from './deskLayout';
import { CASING_WIDTH, DOOR_HEIGHT, wallOpenings, wallRuns, wallTrim } from './wallTrim';

const overlaps = (a0: number, a1: number, b0: number, b1: number): boolean =>
  Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;
const SIZES = Array.from({ length: MAX_TESTED_AGENTS + 1 }, (_, i) => i);

describe('wallRuns: the stretches of a wall between its openings', () => {
  it('is the whole wall with no opening', () => {
    expect(wallRuns(0, 8, [])).toEqual([{ from: 0, to: 8 }]);
  });

  it('cuts each opening out, widened by the casing, in any order', () => {
    const runs = wallRuns(0, 10, [
      { from: 6, to: 7 },
      { from: 2, to: 3 },
    ]);
    expect(runs).toEqual([
      { from: 0, to: 2 - CASING_WIDTH },
      { from: 3 + CASING_WIDTH, to: 6 - CASING_WIDTH },
      { from: 7 + CASING_WIDTH, to: 10 },
    ]);
  });

  it('drops a run that would be empty and lets openings touch the ends', () => {
    expect(wallRuns(0, 4, [{ from: 0.02, to: 1 }])).toEqual([{ from: 1 + CASING_WIDTH, to: 4 }]);
    expect(wallRuns(0, 4, [{ from: 1, to: 3.99 }])[0]).toEqual({ from: 0, to: 1 - CASING_WIDTH });
    expect(wallRuns(0, 4, [{ from: 1, to: 3.99 }])).toHaveLength(1);
    // the wainscot runs right up to the opening (no margin)
    expect(wallRuns(0, 8, [{ from: 3, to: 4 }], 0)).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 8 },
    ]);
  });
});

describe.each(SIZES)('the wall trim of a room for %i agents with both side doors', (n) => {
  const layout = withSideDoors(layoutOffice(n, { doorBay: true }), ['left', 'right']);
  const trim = wallTrim(layout);

  it('has a casing round each side door and none for a door the room does not have', () => {
    expect(layout.sideDoors).toHaveLength(2);
    for (const d of layout.sideDoors) {
      const posts = trim.filter((s) => s.kind === 'casing-side' && s.wall === d.wall);
      const mine = posts.filter((s) => s.to <= d.from + 1e-9 || s.from >= d.to - 1e-9);
      expect(mine.some((s) => Math.abs(s.to - d.from) < 1e-6)).toBe(true);
      expect(mine.some((s) => Math.abs(s.from - d.to) < 1e-6)).toBe(true);
      const head = trim.find(
        (s) =>
          s.kind === 'casing-head' &&
          s.wall === d.wall &&
          Math.abs(s.from - (d.from - CASING_WIDTH)) < 1e-6,
      );
      expect(head, `${d.side} head`).toBeDefined();
      expect(head!.y0).toBeGreaterThanOrEqual(DOOR_HEIGHT);
    }
    const bare = trim.filter((s) => s.kind === 'casing-head');
    // the front door and the two side doors
    expect(bare).toHaveLength(3);
    expect(wallTrim(layoutOffice(n)).filter((s) => s.kind === 'casing-head')).toHaveLength(1);
  });

  it('never runs a rail or a baseboard across a side door', () => {
    for (const d of layout.sideDoors)
      for (const seg of trim.filter(
        (s) => s.wall === d.wall && (s.kind === 'rail' || s.kind === 'baseboard'),
      )) {
        expect(
          overlaps(seg.from, seg.to, d.from, d.to) && overlaps(seg.y0, seg.y1, 0, DOOR_HEIGHT),
          `${d.side}: ${seg.kind} ${seg.from.toFixed(3)}..${seg.to.toFixed(3)}`,
        ).toBe(false);
      }
  });

  it('lists the openings of each wall: the front door and the side doors that cut it', () => {
    const z0 = wallOpenings(layout, 'z0');
    const x0 = wallOpenings(layout, 'x0');
    expect(z0).toHaveLength(2);
    expect(x0).toHaveLength(1);
    expect(wallOpenings(layoutOffice(n), 'z0')).toHaveLength(1);
    expect(wallOpenings(layoutOffice(n), 'x0')).toHaveLength(0);
  });
});
