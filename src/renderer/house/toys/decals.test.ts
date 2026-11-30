// The Decals mesh builds on its first update (with nothing in it) and grows as decals come and go
// (Crew House)

import { describe, expect, it, vi } from 'vitest';
import { Decals } from './Decals';

// (no DOM in the node tests: the atlas is a stub canvas)
vi.mock('./stencilArt', async (orig) => ({
  ...(await orig<object>()),
  drawAtlas: () => undefined,
}));
vi.stubGlobal('document', { createElement: () => ({}) });

describe('Decals', () => {
  it('updates when empty, takes a decal, fades it out and drops it', () => {
    const d = new Decals();
    d.update(0.016);
    expect(d.count).toBe(0);
    expect(
      d.add({ id: 'a', cell: 0, x: 0, y: 1, z: 0, nx: 0, ny: 0, nz: 1, size: 1, spin: 0 }),
    ).toBe(true);
    d.update(0.016);
    expect(d.count).toBe(1);
    expect(d.triangles('a')).toBe(2);
    expect(d.mesh.geometry.drawRange.count).toBe(6);
    d.fadeOut('a', 0.1);
    d.update(0.2);
    expect(d.count).toBe(0);
    expect(d.mesh.geometry.drawRange.count).toBe(0);
  });

  it('follows a surface it is given, and falls back to a flat quad without one', () => {
    const d = new Decals();
    // two steps of a stair-like wall: the stencil must be cut into pieces at two depths
    const quad = (z: number, y0: number, y1: number): number[] => [
      -2,
      y0,
      z,
      2,
      y0,
      z,
      2,
      y1,
      z,
      -2,
      y0,
      z,
      2,
      y1,
      z,
      -2,
      y1,
      z,
    ];
    d.surface = () => [...quad(0, 0.4, 1.2), ...quad(-0.03, 1.2, 2)];
    d.add({ id: 'b', cell: 1, x: 0, y: 1.2, z: 0, nx: 0, ny: 0, nz: 1, size: 1, spin: 0 });
    d.update(0.016);
    expect(d.triangles('b')).toBeGreaterThanOrEqual(4);
    d.surface = () => [];
    d.add({ id: 'c', cell: 1, x: 0, y: 1.2, z: 0, nx: 0, ny: 0, nz: 1, size: 1, spin: 0 });
    expect(d.triangles('c')).toBe(2);
  });
});
