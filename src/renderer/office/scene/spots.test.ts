import { describe, expect, it } from 'vitest';
import { layoutOffice } from './deskLayout';
import { NavGrid } from './navGrid';
import { SpotAllocator, spotsAt, type SharedPlace } from './spots';

const PLACES: SharedPlace[] = ['globe', 'whiteboard', 'filingCabinet', 'inbox', 'work'];

function setup(n: number) {
  const layout = layoutOffice(n);
  const grid = new NavGrid({
    width: layout.width,
    depth: layout.depth,
    obstacles: layout.obstacles,
  });
  return { layout, grid };
}

describe('spotsAt', () => {
  for (const n of [1, 2, 3, 5, 8]) {
    it(`every place has several distinct walkable spots (${n} agents)`, () => {
      const { layout, grid } = setup(n);
      for (const place of PLACES) {
        const spots = spotsAt(place, layout, grid);
        expect(spots.length, place).toBeGreaterThanOrEqual(3);
        for (const s of spots) expect(grid.isWalkable(s), `${place} ${s.x},${s.z}`).toBe(true);
        // Spots are far enough apart for two walkers (radius 0.2 each) not to touch.
        for (let i = 0; i < spots.length; i++) {
          for (let j = i + 1; j < spots.length; j++) {
            const d = Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.z - spots[j]!.z);
            expect(d, `${place} ${i}/${j}`).toBeGreaterThan(0.4);
          }
        }
      }
    });
  }

  it('starts with the layout waypoint', () => {
    const { layout, grid } = setup(3);
    const first = spotsAt('globe', layout, grid)[0]!;
    expect(first.x).toBeCloseTo(layout.waypoints.globe.x);
    expect(first.z).toBeCloseTo(layout.waypoints.globe.z);
    const wb = spotsAt('whiteboard', layout, grid)[0]!;
    expect(wb.x).toBeCloseTo(layout.waypoints.whiteboard.x);
  });

  it('ring spots face the globe', () => {
    const { layout, grid } = setup(3);
    const globe = layout.furniture.find((f) => f.kind === 'globe')!;
    for (const s of spotsAt('globe', layout, grid)) {
      // Walking forward by the facing direction gets closer to the globe.
      const before = Math.hypot(globe.position.x - s.x, globe.position.z - s.z);
      const after = Math.hypot(
        globe.position.x - (s.x + Math.sin(s.yaw) * 0.1),
        globe.position.z - (s.z + Math.cos(s.yaw) * 0.1),
      );
      expect(after).toBeLessThan(before);
    }
  });
});

describe('SpotAllocator', () => {
  it('gives each owner a distinct spot at the same place', () => {
    const { layout, grid } = setup(8);
    const alloc = new SpotAllocator(layout, grid);
    const owners = ['a', 'b', 'c', 'd', 'e'];
    const spots = owners.map((o) => alloc.claim(o, 'globe'));
    const keys = new Set(spots.map((s) => `${s.x.toFixed(3)},${s.z.toFixed(3)}`));
    expect(keys.size).toBe(owners.length);
    expect(alloc.occupied('globe')).toBe(owners.length);
  });

  it('keeps the same spot when asked again, and frees it on release', () => {
    const { layout, grid } = setup(3);
    const alloc = new SpotAllocator(layout, grid);
    const first = alloc.claim('a', 'whiteboard');
    alloc.claim('b', 'whiteboard');
    expect(alloc.claim('a', 'whiteboard')).toBe(first);
    alloc.release('a');
    expect(alloc.occupied('whiteboard')).toBe(1);
    // The freed spot is the next one handed out
    expect(alloc.claim('c', 'whiteboard')).toBe(first);
  });

  it('moving an owner to another place frees its old spot', () => {
    const { layout, grid } = setup(3);
    const alloc = new SpotAllocator(layout, grid);
    alloc.claim('a', 'globe');
    alloc.claim('a', 'whiteboard');
    expect(alloc.occupied('globe')).toBe(0);
    expect(alloc.heldPlace('a')).toBe('whiteboard');
  });

  it('when every spot is taken, further owners share the first without holding one', () => {
    const { layout, grid } = setup(3);
    const alloc = new SpotAllocator(layout, grid);
    const count = alloc.spotsOf('inbox').length;
    for (let i = 0; i < count; i++) alloc.claim(`o${i}`, 'inbox');
    const extra = alloc.claim('extra', 'inbox');
    expect(extra).toBe(alloc.spotsOf('inbox')[0]);
    expect(alloc.heldPlace('extra')).toBeNull();
    expect(alloc.occupied('inbox')).toBe(count);
  });

  it('work spots (for subagent minis) are handed out one per mini', () => {
    const { layout, grid } = setup(4);
    const alloc = new SpotAllocator(layout, grid);
    const a = alloc.claim('m1', 'work');
    const b = alloc.claim('m2', 'work');
    expect(a).not.toBe(b);
  });
});
