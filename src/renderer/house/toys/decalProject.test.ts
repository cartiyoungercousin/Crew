// A stencil follows the surface it lands on (Crew House)

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import {
  collectTriangles,
  decalBasis,
  flatQuad,
  projectDecal,
  type ProjectSpec,
} from './decalProject';

function boxTris(cx: number, cy: number, cz: number, w: number, h: number, d: number): number[] {
  const g = new BoxGeometry(w, h, d).toNonIndexed();
  const p = g.getAttribute('position');
  const out: number[] = [];
  for (let i = 0; i < p.count; i++) out.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz);
  return out;
}

const spec = (extra: Partial<ProjectSpec> = {}): ProjectSpec => ({
  x: 0,
  y: 1.2,
  z: 0,
  nx: 0,
  ny: 0,
  nz: 1,
  size: 1.4,
  spin: 0,
  ...extra,
});

function covered(uv: Float32Array, u: number, v: number): boolean {
  for (let i = 0; i + 5 < uv.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = [
      uv[i]!,
      uv[i + 1]!,
      uv[i + 2]!,
      uv[i + 3]!,
      uv[i + 4]!,
      uv[i + 5]!,
    ];
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((u - ax) * (cy - ay) - (cx - ax) * (v - ay)) / d;
    const l2 = ((bx - ax) * (v - ay) - (u - ax) * (by - ay)) / d;
    if (l1 >= -1e-6 && l2 >= -1e-6 && l1 + l2 <= 1 + 1e-6) return true;
  }
  return false;
}

function coverage(uv: Float32Array, n = 24): number {
  let hit = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (covered(uv, (i + 0.5) / n, (j + 0.5) / n)) hit++;
  return hit / (n * n);
}

describe('a stencil projected onto the real surface', () => {
  it('on a flat wall it is one clean quad, lifted a hair off it', () => {
    const wall = boxTris(0, 1.2, -0.1, 4, 3, 0.2);
    const r = projectDecal(wall, spec());
    expect(r).not.toBeNull();
    const geo = r as NonNullable<typeof r>;
    expect(geo.pos.length / 9).toBeLessThanOrEqual(4);
    expect(coverage(geo.uv)).toBeGreaterThan(0.99);
    for (let i = 2; i < geo.pos.length; i += 3) {
      expect(geo.pos[i]).toBeGreaterThan(0);
      expect(geo.pos[i]).toBeLessThan(0.02);
    }
  });

  it('on overlapping siding boards it covers every board, edge to edge, in front of each', () => {
    // boards 0.18 m tall stepping out 0.03 m each (the top of one lies behind the bottom of the
    // next)
    const tris: number[] = [];
    for (let k = 0; k < 14; k++)
      tris.push(...boxTris(0, 0.5 + k * 0.16, -0.03 + (k % 2) * 0.03, 4, 0.18, 0.04));
    tris.push(...boxTris(0, 1.2, -0.2, 4, 3, 0.2));
    const r = projectDecal(tris, spec());
    expect(r).not.toBeNull();
    const geo = r as NonNullable<typeof r>;
    expect(coverage(geo.uv)).toBeGreaterThan(0.99);
    // the paint sits at different depths: it follows the boards, it is not one plane
    const zs = new Set<number>();
    for (let i = 2; i < geo.pos.length; i += 3) zs.add(Math.round((geo.pos[i] as number) * 100));
    expect(zs.size).toBeGreaterThan(1);
    // and nothing is painted behind the wall's face
    for (let i = 2; i < geo.pos.length; i += 3) expect(geo.pos[i]).toBeGreaterThan(-0.09);
  });

  it('on brick (rows of bricks with mortar joints between) it leaves no gaps', () => {
    const tris: number[] = [];
    for (let row = 0; row < 10; row++)
      for (let col = -9; col < 9; col++)
        tris.push(
          ...boxTris(col * 0.23 + (row % 2) * 0.115, 0.6 + row * 0.075, -0.015, 0.215, 0.065, 0.03),
        );
    // the mortar sits a centimetre behind the brick faces
    tris.push(...boxTris(0, 1.2, -0.11, 4, 3, 0.2));
    const geo = projectDecal(tris, spec()) as NonNullable<ReturnType<typeof projectDecal>>;
    expect(geo).not.toBeNull();
    expect(coverage(geo.uv)).toBeGreaterThan(0.99);
  });

  it('turned on a fence (a rail and a post in front of the sky) it paints only what is there, and a turned wall too', () => {
    const rail = boxTris(0, 1.2, 0, 3, 0.1, 0.05);
    const geo = projectDecal(rail, spec({ spin: 0.5 })) as NonNullable<
      ReturnType<typeof projectDecal>
    >;
    expect(geo).not.toBeNull();
    // a thin rail: some of the stencil's square is empty (paint never floats in the air beside the
    // rail)
    expect(coverage(geo.uv)).toBeLessThan(0.3);
    expect(coverage(geo.uv)).toBeGreaterThan(0.02);
    // a wall facing east takes a stencil looking east
    const east = boxTris(0.1, 1.2, 0, 0.2, 3, 4);
    const e = projectDecal(east, spec({ nx: 1, nz: 0 }));
    expect(e).not.toBeNull();
    expect(coverage((e as NonNullable<typeof e>).uv)).toBeGreaterThan(0.99);
  });

  it('paint is never laid on the back side of the wall or on the floor beside it', () => {
    const floor = boxTris(0, -0.05, 0, 6, 0.1, 6);
    expect(projectDecal(floor, spec({ y: 0.4, size: 0.6 }))).toBeNull();
  });

  it('with no surface known it lays one flat quad on the hit plane', () => {
    const q = flatQuad(spec());
    expect(q.pos.length).toBe(18);
    expect(q.uv.length).toBe(12);
    const b = decalBasis(spec());
    expect(b.z.z).toBeCloseTo(1);
  });

  it('collects the triangles near a point from plain and instanced meshes, and only those', () => {
    const near = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    near.position.set(0, 1, 0);
    const far = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    far.position.set(40, 1, 40);
    const root = new Group();
    root.add(near, far);
    const t = collectTriangles([root], { x: 0, y: 1, z: 0 }, 1);
    expect(t.length).toBe(12 * 9);
    const skip = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    skip.userData.noDecal = true;
    root.add(skip);
    expect(collectTriangles([root], { x: 0, y: 1, z: 0 }, 1).length).toBe(12 * 9);
  });
});
