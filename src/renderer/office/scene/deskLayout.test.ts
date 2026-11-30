import { describe, expect, it } from 'vitest';
import {
  DESK_TEMPLATE_CENTER,
  findOverlaps,
  LOUNGE_FROM_DESKS,
  MAX_TESTED_AGENTS,
  layoutOffice,
  rotateY,
  type OfficeLayout,
} from './deskLayout';
import { NavGrid, type Rect, type Vec2 } from './navGrid';
import { Pathfinder } from './pathfinding';

function gridFor(layout: OfficeLayout): NavGrid {
  return new NavGrid({
    width: layout.width,
    depth: layout.depth,
    cellSize: 0.25,
    agentRadius: 0.2,
    obstacles: layout.obstacles,
  });
}

const inside = (r: Rect, w: number, d: number): boolean =>
  r.minX >= 0 && r.minZ >= 0 && r.maxX <= w && r.maxZ <= d;

describe('layoutOffice', () => {
  it('keeps the one-agent room like layout.ts', () => {
    const l = layoutOffice(1);
    expect(l.width).toBe(8);
    expect(l.depth).toBe(8);
    const s = l.slots[0];
    // The desk turned half a circle and moved 1.8 east
    expect(s.center.x).toBeCloseTo(DESK_TEMPLATE_CENTER.x + 1.8);
    expect(s.center.z).toBeCloseTo(DESK_TEMPLATE_CENTER.z);
    expect(s.rotation).toBeCloseTo(Math.PI);
    expect(s.seat.x).toBeCloseTo(1.7);
    expect(s.seat.z).toBeCloseTo(2.2);
    expect(s.seat.yaw).toBeCloseTo(Math.PI / 2);
    expect(s.transform.yaw).toBeCloseTo(Math.PI);
    expect(s.deskPop.x).toBeCloseTo(1.75);
    expect(s.deskPop.z).toBeCloseTo(3.2);
    expect(l.waypoints.globe).toEqual({ x: 3.7, z: 2.6, yaw: 0 });
    expect(l.waypoints.whiteboard).toEqual({ x: 4.5, z: 1.0, yaw: Math.PI });
    expect(l.waypoints.filingCabinet).toEqual({ x: 7.0, z: 1.2, yaw: Math.PI });
    expect(l.waypoints.inbox).toEqual({ x: 6.2, z: 4.6, yaw: 0 });
    expect(l.workSpots.slice(0, 3).map((p) => [p.x, p.z])).toEqual([
      [2.6, 0.9],
      [3.4, 1.35],
      [2.2, 3.9],
    ]);
    expect(s.footprint.minX).toBeCloseTo(1.9);
    expect(s.footprint.maxX).toBeCloseTo(2.8);
    expect(s.footprint.minZ).toBeCloseTo(1.3);
    expect(s.footprint.maxZ).toBeCloseTo(3.1);
  });

  it('faces every seated agent toward the camera (the camera looks in from +x, +z)', () => {
    // The camera sits toward (1, 1) in (x, z). A character at yaw faces (sin yaw, cos yaw).
    for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
      for (const slot of layoutOffice(n).slots) {
        const toCamera = Math.sin(slot.seat.yaw) + Math.cos(slot.seat.yaw);
        expect(toCamera, `slot ${slot.index} of ${n}`).toBeGreaterThan(0.5);
        // ...and the desk is in front of the chair, the chair between the wall and the desk
        expect(slot.footprint.minX).toBeGreaterThan(slot.seat.x);
      }
    }
  });

  it('builds a valid empty office for zero agents', () => {
    const l = layoutOffice(0);
    expect(l.slots).toHaveLength(0);
    expect(l.width).toBe(8);
  });

  it('grows gracefully from 1 to 12 desks', () => {
    let prevArea = 0;
    for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
      const l = layoutOffice(n);
      expect(l.slots).toHaveLength(n);
      const area = l.width * l.depth;
      expect(area).toBeGreaterThanOrEqual(prevArea);
      prevArea = area;
      expect(l.width).toBeLessThanOrEqual(15.5);
      expect(l.depth).toBeLessThanOrEqual(13);
    }
  });

  it('leaves no walkable gap between desks stacked in a column', () => {
    const layout = layoutOffice(8);
    const grid = gridFor(layout);
    for (const a of layout.slots) {
      for (const b of layout.slots) {
        if (a.column !== b.column || b.row !== a.row + 1) continue;
        const z = (a.footprint.maxZ + b.footprint.minZ) / 2;
        for (let x = a.footprint.minX; x <= a.footprint.maxX; x += 0.05) {
          expect(grid.isWalkable({ x, z })).toBe(false);
        }
      }
    }
  });

  it('lays twelve desks out as three columns of four, not six rows of two', () => {
    const l = layoutOffice(12);
    expect(l.slots).toHaveLength(12);
    expect(Math.max(...l.slots.map((s) => s.column))).toBe(2);
    expect(Math.max(...l.slots.map((s) => s.row))).toBe(3);
    expect(l.depth).toBeLessThanOrEqual(13);
    // a 13th desk is never laid out
    expect(layoutOffice(13).slots).toHaveLength(12);
  });

  it('has a lounge of four places from nine desks (and none below, where nobody needs one)', () => {
    for (let n = 0; n < LOUNGE_FROM_DESKS; n++) expect(layoutOffice(n).lounge, `${n}`).toEqual([]);
    for (let n = LOUNGE_FROM_DESKS; n <= MAX_TESTED_AGENTS; n++) {
      const l = layoutOffice(n);
      expect(l.lounge.map((s) => s.kind)).toEqual(['sofa', 'beanbag', 'coffee', 'window']);
      expect(l.lounge.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    }
  });

  it('transforms a template desk onto its slot', () => {
    for (const slot of layoutOffice(6).slots) {
      const o = rotateY(DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z, slot.transform.yaw);
      expect(slot.transform.x + o.x).toBeCloseTo(slot.center.x);
      expect(slot.transform.z + o.z).toBeCloseTo(slot.center.z);
    }
  });

  it('rotates slots consistently', () => {
    // A rotated desk keeps the seat 0.65 from its centre, facing the desk.
    const l = layoutOffice(1);
    expect(l.slots[0].center.x - l.slots[0].seat.x).toBeCloseTo(0.65);
    expect(rotateY(1, 0, Math.PI / 2).z).toBeCloseTo(-1);
    expect(rotateY(1, 0, Math.PI).x).toBeCloseTo(-1);
  });

  for (let n = 1; n <= MAX_TESTED_AGENTS; n++) {
    describe(`with ${n} agent${n > 1 ? 's' : ''}`, () => {
      const layout = layoutOffice(n);
      const grid = gridFor(layout);

      it('has no overlapping footprints and stays inside the room', () => {
        expect(findOverlaps(layout)).toEqual([]);
        for (const o of layout.obstacles) expect(inside(o, layout.width, layout.depth)).toBe(true);
      });

      it('puts every standing spot on walkable floor', () => {
        const spots: Vec2[] = [
          ...layout.slots.map((s) => s.approach),
          ...layout.slots.map((s) => s.deskPop),
          ...Object.values(layout.waypoints),
          ...layout.workSpots,
        ];
        for (const p of spots) {
          expect(
            inside({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, layout.width, layout.depth),
          ).toBe(true);
          // pop spots may sit in the inflated ring; they snap to a walkable neighbour.
          const near = grid.nearestWalkable(p)!;
          expect(Math.hypot(near.x - p.x, near.z - p.z)).toBeLessThan(0.5);
        }
        for (const s of layout.slots) expect(grid.isWalkable(s.approach)).toBe(true);
        for (const p of Object.values(layout.waypoints)) expect(grid.isWalkable(p)).toBe(true);
        for (const p of layout.workSpots) expect(grid.isWalkable(p)).toBe(true);
      });

      it('keeps every seat, the globe and the whiteboard reachable from every other', () => {
        const pf = new Pathfinder(grid);
        const stops: { name: string; p: Vec2 }[] = [
          ...layout.slots.map((s) => ({ name: `seat ${s.index}`, p: s.seat })),
          { name: 'globe', p: layout.waypoints.globe },
          { name: 'whiteboard', p: layout.waypoints.whiteboard },
          { name: 'cabinet', p: layout.waypoints.filingCabinet },
          { name: 'inbox', p: layout.waypoints.inbox },
          ...layout.workSpots.map((p, i) => ({ name: `spot ${i}`, p })),
          ...layout.lounge.map((l) => ({ name: `lounge ${l.kind}`, p: l.seat })),
        ];
        for (const a of stops) {
          for (const b of stops) {
            if (a === b) continue;
            const r = pf.find(a.p, b.p);
            expect(r.reachedTarget, `${a.name} -> ${b.name}`).toBe(true);
            // every waypoint but a snapped seat end is on walkable floor.
            for (const w of r.waypoints.slice(1, -1)) expect(grid.isWalkable(w)).toBe(true);
          }
        }
      });

      it('puts every lounge seat inside its furniture and a walkable spot beside it', () => {
        for (const l of layout.lounge) {
          const at = layout.obstacles.some(
            (o) => l.seat.x > o.minX && l.seat.x < o.maxX && l.seat.z > o.minZ && l.seat.z < o.maxZ,
          );
          expect(at, `${l.kind} seat is on its furniture`).toBe(true);
          expect(grid.isWalkable(l.approach), `${l.kind} approach`).toBe(true);
          const stand = grid.nearestWalkable(l.seat)!;
          expect(Math.hypot(stand.x - l.seat.x, stand.z - l.seat.z)).toBeLessThan(0.9);
          expect(
            inside(
              { minX: l.seat.x, maxX: l.seat.x, minZ: l.seat.z, maxZ: l.seat.z },
              layout.width,
              layout.depth,
            ),
          ).toBe(true);
        }
      });

      it('lets a character stand beside every chair', () => {
        for (const s of layout.slots) {
          const stand = grid.nearestWalkable(s.seat)!;
          expect(Math.hypot(stand.x - s.seat.x, stand.z - s.seat.z)).toBeLessThan(0.6);
          expect(grid.isWalkable(stand)).toBe(true);
        }
      });
    });
  }
});
