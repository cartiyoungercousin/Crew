// Soft mortar: only the thin raised strips get darker vertex colours

import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { softenMortar } from './mortar';

/** A box from (x0, y0, z0) to (x1, y1, z1), 8 vertices, 12 triangles, white vertex colours */
function box(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  base: number,
): { p: number[]; i: number[] } {
  const p = [
    x0,
    y0,
    z0,
    x1,
    y0,
    z0,
    x1,
    y1,
    z0,
    x0,
    y1,
    z0,
    x0,
    y0,
    z1,
    x1,
    y0,
    z1,
    x1,
    y1,
    z1,
    x0,
    y1,
    z1,
  ];
  const f = [
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2,
    6, 1, 6, 5,
  ];
  return { p, i: f.map((n) => n + base) };
}

function geometry(): BufferGeometry {
  const strip = box(-1, 0.15, -0.051, 1, 0.158, -0.049, 0);
  const slab = box(-1, 0, -0.05, 1, 1, 0.05, 8);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([...strip.p, ...slab.p]), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(16 * 3).fill(1), 3));
  g.setIndex([...strip.i, ...slab.i]);
  return g;
}

describe('softenMortar', () => {
  it('gives the thin strip vertices of its own, darkened, and leaves the wall alone', () => {
    const g = geometry();
    const out = softenMortar(g, new Matrix4(), 0.5);
    expect(out).not.toBe(g);
    const c = out.getAttribute('color');
    const index = out.getIndex()!;
    // the strip's 12 triangles point at darkened copies, the slab's 12 at the original (white)
    // vertices
    for (let i = 0; i < 36; i++) expect(c.getX(index.getX(i))).toBeCloseTo(0.5, 6);
    for (let i = 36; i < 72; i++) expect(c.getX(index.getX(i))).toBeCloseTo(1, 6);
    // positions of the copies equal the originals, and the shared asset's geometry is untouched
    expect(out.getAttribute('position').count).toBe(16 + 8);
    for (let i = 0; i < 16; i++) expect(g.getAttribute('color').getX(i)).toBe(1);
    expect(g.getAttribute('position').count).toBe(16);
  });

  it('returns the geometry itself when it has no strips or no vertex colours', () => {
    const slab = box(-1, 0, -0.05, 1, 1, 0.05, 0);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(slab.p), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(24).fill(1), 3));
    g.setIndex(slab.i);
    expect(softenMortar(g, new Matrix4())).toBe(g);
    const bare = geometry();
    bare.deleteAttribute('color');
    expect(softenMortar(bare, new Matrix4())).toBe(bare);
  });

  it('measures in the module frame (the part matrix scales the file units)', () => {
    const strip = box(-1, 0.3, -0.102, 1, 0.316, -0.098, 0);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(strip.p), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(24).fill(1), 3));
    g.setIndex(strip.i);
    expect(softenMortar(g, new Matrix4())).toBe(g);
    const out = softenMortar(g, new Matrix4().makeScale(0.5, 0.5, 0.5), 0.5);
    expect(out.getAttribute('color').getX(out.getIndex()!.getX(0))).toBeCloseTo(0.5, 6);
  });
});
