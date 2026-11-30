import { describe, expect, it } from 'vitest';
import {
  castRay,
  rayBox,
  rayGround,
  rayTarget,
  sprayable,
  type HitSolid,
  type World,
} from './ballistics';

const wall: HitSolid = {
  x: 20,
  z: 10,
  hx: 5,
  hz: 6,
  yaw: 0,
  y0: 0,
  y1: 8,
  tag: 'wall',
  house: 'pebble',
};

describe('rays', () => {
  it('hits the near face of a box with its outward normal', () => {
    const h = rayBox({ x: 20, y: 1.5, z: -2 }, { x: 0, y: 0, z: 1 }, 50, wall);
    expect(h?.t).toBeCloseTo(6, 6);
    expect(h?.normal).toEqual({ x: 0, y: 0, z: -1 });
    expect(h?.point.z).toBeCloseTo(4, 6);
  });

  it('hits an oriented box on its rotated face', () => {
    const rot = { ...wall, yaw: Math.PI / 2, hx: 6, hz: 5 };
    const h = rayBox({ x: 0, y: 1, z: 10 }, { x: 1, y: 0, z: 0 }, 50, rot);
    expect(h).not.toBeNull();
    expect(Math.abs(h?.normal.x ?? 0)).toBeCloseTo(1, 6);
  });

  it('misses above, beside and behind', () => {
    expect(rayBox({ x: 20, y: 9, z: -2 }, { x: 0, y: 0, z: 1 }, 50, wall)).toBeNull();
    expect(rayBox({ x: 40, y: 1, z: -2 }, { x: 0, y: 0, z: 1 }, 50, wall)).toBeNull();
    expect(rayBox({ x: 20, y: 1, z: -2 }, { x: 0, y: 0, z: -1 }, 50, wall)).toBeNull();
    expect(rayBox({ x: 20, y: 1, z: -2 }, { x: 0, y: 0, z: 1 }, 3, wall)).toBeNull();
  });

  it('finds the ground and a person', () => {
    const g = rayGround({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 10, 0.1);
    expect(g?.point.y).toBe(0.1);
    expect(g?.normal.y).toBe(1);
    const t = rayTarget({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 20, {
      id: 'fern',
      x: 0,
      z: 5,
      y0: 0,
      y1: 1.7,
      r: 0.35,
    });
    expect(t?.t).toBeCloseTo(4.65, 2);
    expect(t?.targetId).toBe('fern');
  });

  it('takes the nearest hit, and a garage door beats the wall it is set in', () => {
    const garage: HitSolid = { ...wall, tag: 'garage', hz: 6.0, z: 10 };
    const w: World = { solids: [wall, garage], groundY: 0 };
    const h = castRay({ x: 20, y: 1.5, z: -2 }, { x: 0, y: 0, z: 1 }, 50, w);
    expect(h?.solid?.tag).toBe('garage');
    const g: World = { solids: [wall], groundY: 0 };
    const down = castRay({ x: 20, y: 3, z: -2 }, { x: 0, y: -0.5, z: 0.866 }, 50, g);
    expect(down?.kind).toBe('ground');
  });
});

describe('what a spray can paints', () => {
  it('only the walls, garage doors and fences of a bot house, face on', () => {
    const w: World = { solids: [wall], groundY: 0 };
    const front = castRay({ x: 20, y: 1.5, z: 1 }, { x: 0, y: 0, z: 1 }, 5, w);
    expect(sprayable(front)).toBe(true);
    const top = castRay({ x: 20, y: 12, z: 10 }, { x: 0, y: -1, z: 0 }, 10, w);
    expect(sprayable(top)).toBe(false);
    const ground = castRay({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 10, {
      solids: [],
      groundY: 0,
    });
    expect(sprayable(ground)).toBe(false);
    const owner: HitSolid = { ...wall, house: null, tag: 'owner' };
    expect(
      sprayable(
        castRay({ x: 20, y: 1.5, z: 1 }, { x: 0, y: 0, z: 1 }, 5, { solids: [owner], groundY: 0 }),
      ),
    ).toBe(false);
    const car: HitSolid = { ...wall, tag: 'car' };
    expect(
      sprayable(
        castRay({ x: 20, y: 1.5, z: 1 }, { x: 0, y: 0, z: 1 }, 5, { solids: [car], groundY: 0 }),
      ),
    ).toBe(false);
    expect(sprayable(null)).toBe(false);
  });
});
