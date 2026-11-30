import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { Effects, MAX_PARTICLES } from './Effects';

function make(reduced = false): Effects {
  const e = new Effects();
  e.reduced = reduced;
  let a = 7;
  e.rand = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
  return e;
}

const cam = new PerspectiveCamera();

describe('the tools particles', () => {
  it('a sparkle is a handful of glints, and a quarter of it with reduced motion', () => {
    const full = make();
    full.sparkle(0, 1, 0, 40);
    const calm = make(true);
    calm.sparkle(0, 1, 0, 40);
    expect(full.active).toBe(40);
    expect(calm.active).toBeLessThan(full.active / 3);
  });

  it('a particle at the eye is not drawn (it would be one flat colour over the whole view), one a step away is', () => {
    const e = make();
    const eye = new PerspectiveCamera();
    eye.position.set(3, 1.6, 4);
    eye.updateMatrixWorld(true);
    e.puff(3, 1.6, 4, 6, '#F4EEE6', 0.7);
    e.update(0.01, eye);
    expect(e.active).toBeGreaterThan(0);
    const drawn = (): number => (e as unknown as { mesh: { count: number } }).mesh.count;
    expect(drawn()).toBe(0);
    e.puff(3, 1.6, 7, 4);
    e.update(0.01, eye);
    expect(drawn()).toBeGreaterThan(0);
  });

  it('never holds more than its cap, however many come at once', () => {
    const e = make();
    for (let i = 0; i < 40; i++) e.droplets(i, 1, 0, 30);
    expect(e.active).toBeLessThanOrEqual(MAX_PARTICLES);
  });

  it('the watering can pours onto its own floor: upstairs water stays upstairs', () => {
    const e = make();
    const floor = 3.2;
    e.pour(0, floor + 1.2, 0, 0.6, floor + 0.4, 0, floor);
    for (let t = 0; t < 0.3; t += 1 / 60) e.update(1 / 60, cam);
    e.droplets(0.6, floor + 0.4, 0, 20, 2, floor);
    let lowest = Infinity;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      e.update(1 / 60, cam);
      for (let i = 0; i < e.debugCount(); i++) lowest = Math.min(lowest, e.debugY(i));
    }
    expect(lowest).toBeGreaterThanOrEqual(floor - 1e-6);
  });

  it('every particle ends: after a few seconds nothing is left', () => {
    const e = make();
    e.sparkle(0, 1, 0);
    e.pour(0, 1.2, 0, 0.5, 0.3, 0, 0);
    e.droplets(0, 1, 0, 30);
    e.dirt(0, 1, 0);
    e.mist(0, 1, 0, 0, 0, 1, '#F28B82');
    e.puff(0, 1, 0);
    for (let t = 0; t < 5; t += 1 / 30) e.update(1 / 30, cam);
    expect(e.active).toBe(0);
  });
});
