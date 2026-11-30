import { describe, expect, it } from 'vitest';
import { layoutOffice } from './deskLayout';
import { NavGrid, type Vec2 } from './navGrid';
import { Pathfinder } from './pathfinding';

// the user's beanbag corner

for (let n = 0; n <= 8; n++) {
  describe(`the owner spot with ${n} agent${n === 1 ? '' : 's'}`, () => {
    const layout = layoutOffice(n);
    const grid = new NavGrid({
      width: layout.width,
      depth: layout.depth,
      cellSize: 0.25,
      agentRadius: 0.2,
      obstacles: layout.obstacles,
    });
    const { seat, approach } = layout.ownerSpot;
    const bean = layout.furniture.find((f) => f.kind === 'beanbag');

    it('is a beanbag in the room, and the seat is on it (so it is not walkable)', () => {
      expect(bean).toBeDefined();
      expect(bean!.footprint).not.toBeNull();
      const f = bean!.footprint!;
      expect(seat.x).toBeGreaterThan(f.minX);
      expect(seat.x).toBeLessThan(f.maxX);
      expect(seat.z).toBeGreaterThan(f.minZ);
      expect(seat.z).toBeLessThan(f.maxZ);
      expect(grid.isWalkable(seat)).toBe(false);
      expect(f.maxX).toBeLessThanOrEqual(layout.width);
      expect(f.maxZ).toBeLessThanOrEqual(layout.depth);
    });

    it('has a walkable approach spot that is not on the seat', () => {
      expect(grid.isWalkable(approach)).toBe(true);
      expect(Math.hypot(approach.x - seat.x, approach.z - seat.z)).toBeGreaterThan(0.6);
    });

    it('faces the camera (the camera looks in from +x, +z)', () => {
      expect(Math.sin(seat.yaw) + Math.cos(seat.yaw)).toBeGreaterThan(0.5);
    });

    it('reaches every desk approach, the whiteboard and the coffee counter, and back', () => {
      const pf = new Pathfinder(grid);
      const targets: { name: string; p: Vec2 }[] = [
        ...layout.slots.map((s) => ({ name: `desk ${s.index}`, p: s.approach })),
        { name: 'whiteboard', p: layout.waypoints.whiteboard },
        { name: 'coffee', p: layout.waypoints.coffee },
      ];
      for (const t of targets) {
        expect(pf.find(approach, t.p).reachedTarget, `to ${t.name}`).toBe(true);
        expect(pf.find(t.p, approach).reachedTarget, `back from ${t.name}`).toBe(true);
      }
    });
  });
}
