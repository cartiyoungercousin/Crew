// SPIKE (Home H0) (b): capsule (r 0.25, h 1.6) vs static geometry through three-mesh-bvh, headless

import { BoxGeometry, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { CapsuleBody, RADIUS, staticGeometry } from './capsule';

// A box mesh from min to max corner.
function slab(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): Mesh {
  const m = new Mesh(new BoxGeometry(maxX - minX, maxY - minY, maxZ - minZ));
  m.position.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
  return m;
}

const WALL_HALF = 0.075;
const world = [
  slab(-1, -0.1, -1, 12, 0, 12), // floor, top at y = 0
  slab(-WALL_HALF, 0, -1, WALL_HALF, 2.7, 12),
  slab(2.5, 0, 2.5, 3.5, 0.6, 3.5), // desk 1 x 1, 0.6 tall
  slab(5, 0, 5, 7, 0.12, 7), // rug, 0.12 thick
  slab(8, 0, 1, 9, 0.3, 2), // a 0.3 step: too high to step onto
];

function body(): CapsuleBody {
  return new CapsuleBody(staticGeometry(world, (g) => mergeGeometries(g)!));
}

function walk(b: CapsuleBody, dir: Vector3, steps: number, speed = 1.4, dt = 1 / 60): void {
  const d = dir
    .clone()
    .normalize()
    .multiplyScalar(speed * dt);
  for (let i = 0; i < steps; i++) b.move(d);
}

describe('spike: three-mesh-bvh capsule', () => {
  it('slides along a wall instead of stopping or passing through', () => {
    const b = body();
    b.feet.set(0.6, 0, 1);
    walk(b, new Vector3(-1, 0, 1), 120);
    expect(b.feet.x).toBeGreaterThanOrEqual(WALL_HALF + RADIUS - 1e-3);
    expect(b.feet.x).toBeLessThan(WALL_HALF + RADIUS + 0.02);
    expect(b.feet.z).toBeGreaterThan(2.5); // kept moving along z
  });

  it('stops at furniture taller than the step height', () => {
    const b = body();
    b.feet.set(1.5, 0, 3);
    walk(b, new Vector3(1, 0, 0), 120);
    expect(b.feet.x).toBeCloseTo(2.5 - RADIUS, 2);
    expect(b.feet.y).toBeCloseTo(0, 6);
  });

  it('steps onto a 0.12 rug and walks across it', () => {
    const b = body();
    b.feet.set(4, 0, 6);
    walk(b, new Vector3(1, 0, 0), 60); // 1.4 m: onto the rug
    expect(b.feet.x).toBeGreaterThan(5.2);
    expect(b.feet.y).toBeCloseTo(0.12, 3);
    walk(b, new Vector3(1, 0, 0), 120); // off the far edge again
    expect(b.feet.x).toBeGreaterThan(7.5);
    expect(b.feet.y).toBeCloseTo(0, 3);
  });

  it('does not climb a 0.3 step', () => {
    const b = body();
    b.feet.set(7, 0, 1.5);
    walk(b, new Vector3(1, 0, 0), 120);
    // The lifted bottom sphere meets the 0.3 edge 0.1 above its centre: contact at sqrt(r^2 -
    // 0.1^2) = 0.229
    expect(b.feet.x).toBeCloseTo(8 - Math.sqrt(RADIUS ** 2 - 0.1 ** 2), 2);
    expect(b.feet.y).toBeCloseTo(0, 6);
  });

  it('is cheap: BVH build and per-move cost', () => {
    const t0 = performance.now();
    const b = body();
    const buildMs = performance.now() - t0;
    b.feet.set(0.6, 0, 1);
    const n = 2000;
    const t1 = performance.now();
    walk(b, new Vector3(-1, 0, 0.3), n);
    const perMove = (performance.now() - t1) / n;
    expect(perMove).toBeLessThan(0.5);
    console.info(
      `[spike b] BVH build ${buildMs.toFixed(2)} ms (5 boxes), move ${(perMove * 1000).toFixed(1)} us/step`,
    );
  });
});
