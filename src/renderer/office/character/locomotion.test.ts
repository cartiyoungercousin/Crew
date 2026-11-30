import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Walker, shortestAngle, turnToward, yawForDirection } from './locomotion';

describe('angles', () => {
  it('finds the shortest way around', () => {
    expect(shortestAngle(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(shortestAngle(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(Math.PI * 0.2);
    expect(shortestAngle(-Math.PI * 0.9, Math.PI * 0.9)).toBeCloseTo(-Math.PI * 0.2);
  });
  it('turns by at most the step', () => {
    expect(turnToward(0, 1, 0.25)).toBeCloseTo(0.25);
    expect(turnToward(0, 0.1, 0.25)).toBe(0.1);
  });
  it('yaw 0 faces +Z and yaw PI/2 faces +X', () => {
    expect(yawForDirection(0, 1)).toBe(0);
    expect(yawForDirection(1, 0)).toBeCloseTo(Math.PI / 2);
  });
});

describe('Walker', () => {
  it('walks in a straight line and stops exactly on the goal', () => {
    const w = new Walker(2, 100);
    w.teleport(new Vector3(0, 0, 0), 0);
    w.moveTo(new Vector3(3, 0, 4));
    expect(w.moving).toBe(true);
    let arrived = false;
    for (let i = 0; i < 400 && !arrived; i++) arrived = w.step(0.016);
    expect(arrived).toBe(true);
    expect(w.moving).toBe(false);
    expect(w.position.x).toBeCloseTo(3);
    expect(w.position.z).toBeCloseTo(4);
    expect(w.distance).toBeCloseTo(5, 1);
  });

  it('turns toward the heading while walking', () => {
    const w = new Walker(2, 100);
    w.teleport(new Vector3(0, 0, 0), 0);
    w.moveTo(new Vector3(5, 0, 0));
    for (let i = 0; i < 20; i++) w.step(0.016);
    expect(w.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('does nothing when already at the goal', () => {
    const w = new Walker();
    w.teleport(new Vector3(1, 0, 1), 0);
    w.moveTo(new Vector3(1, 0, 1));
    expect(w.moving).toBe(false);
  });
});
