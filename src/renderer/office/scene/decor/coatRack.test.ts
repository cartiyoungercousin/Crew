import { describe, expect, it } from 'vitest';
import { rackHooks } from './coatRack';

describe('coat rack hooks', () => {
  const foot = { x: 2, z: 1 };
  const pole = Array.from({ length: 18 }, (_, i) => ({ x: foot.x, y: i * 0.1, z: foot.z }));
  const arms = [
    { x: foot.x + 0.2, y: 1.5, z: foot.z },
    { x: foot.x - 0.2, y: 1.5, z: foot.z },
    { x: foot.x, y: 1.62, z: foot.z + 0.2 },
    { x: foot.x, y: 1.62, z: foot.z - 0.2 },
  ];
  // the feet reach out too, but low: they are no hooks
  const feet = [
    { x: foot.x + 0.25, y: 0, z: foot.z },
    { x: foot.x, y: 0, z: foot.z + 0.25 },
  ];

  it('finds the top and the four arm ends, not the feet', () => {
    const h = rackHooks([...pole, ...arms, ...feet], foot)!;
    expect(h.top.y).toBeCloseTo(1.7);
    expect(h.tips).toHaveLength(4);
    for (const t of h.tips) expect(t.y).toBeGreaterThan(1.4);
  });

  it('puts the arm toward the camera side (+x, +z) first', () => {
    const h = rackHooks([...pole, ...arms], foot)!;
    const first = h.tips[0]!;
    expect(first.x - foot.x + (first.z - foot.z)).toBeGreaterThan(0.15);
  });

  it('gives nothing for a model that is no rack (too short, or nothing at all)', () => {
    expect(rackHooks([], foot)).toBeNull();
    expect(
      rackHooks(
        [
          { x: 0, y: 0, z: 0 },
          { x: 0.3, y: 0.2, z: 0 },
        ],
        foot,
      ),
    ).toBeNull();
  });
});
