import { describe, expect, it } from 'vitest';
import { EMOTES, emoteAtSlot, emoteByKey, wheelSlot } from './emotes';
import {
  ACCEL,
  JOG_SPEED,
  PITCH_LIMIT,
  WALK_SPEED,
  applyLook,
  approachVelocity,
  compassDegrees,
  compassPoint,
  easeToward,
  fovTarget,
  headBob,
  lookDirection,
  targetSpeed,
  wishDirection,
  wrapAngle,
} from './playerMath';
import { ARM_LENGTH, ARM_MIN, easeArm, resolveArm } from './springArm';

describe('mouse look', () => {
  it('moving the mouse right turns the view right (the heading swings toward -x from +z)', () => {
    const a = applyLook({ yaw: 0, pitch: 0 }, 100, 0, 1, false);
    expect(Math.sin(a.yaw)).toBeLessThan(0);
  });

  it('up looks up, inverted looks down, and the pitch is clamped short of straight up and down', () => {
    expect(applyLook({ yaw: 0, pitch: 0 }, 0, -50, 1, false).pitch).toBeGreaterThan(0);
    expect(applyLook({ yaw: 0, pitch: 0 }, 0, -50, 1, true).pitch).toBeLessThan(0);
    expect(applyLook({ yaw: 0, pitch: 0 }, 0, -1e6, 1, false).pitch).toBe(PITCH_LIMIT);
    expect(applyLook({ yaw: 0, pitch: 0 }, 0, 1e6, 1, false).pitch).toBe(-PITCH_LIMIT);
  });

  it('sensitivity scales the turn and the yaw wraps', () => {
    const slow = applyLook({ yaw: 0, pitch: 0 }, 100, 0, 0.5, false);
    const fast = applyLook({ yaw: 0, pitch: 0 }, 100, 0, 2, false);
    expect(Math.abs(fast.yaw)).toBeCloseTo(Math.abs(slow.yaw) * 4, 9);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI, 9);
    expect(Math.abs(applyLook({ yaw: 3.1, pitch: 0 }, -1000, 0, 1, false).yaw)).toBeLessThanOrEqual(
      Math.PI,
    );
  });

  it('lookDirection is the heading tilted by the pitch', () => {
    const d = lookDirection({ yaw: 0, pitch: 0 });
    expect(d.z).toBeCloseTo(1, 9);
    const up = lookDirection({ yaw: 0, pitch: Math.PI / 4 });
    expect(up.y).toBeGreaterThan(0.7);
  });
});

describe('moving', () => {
  const none = { forward: false, back: false, left: false, right: false };
  it('W goes where the player faces, D to the right, and a diagonal is not faster', () => {
    expect(wishDirection({ ...none, forward: true }, 0)).toEqual({ x: 0, z: 1 });
    const right = wishDirection({ ...none, right: true }, 0);
    expect(right.x).toBeCloseTo(-1, 9); // facing +z, the right hand is -x
    const d = wishDirection({ ...none, forward: true, right: true }, 0.7);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 9);
    expect(wishDirection({ ...none, forward: true, back: true }, 0)).toEqual({ x: 0, z: 0 });
    expect(wishDirection({ ...none, forward: true }, Math.PI / 2).x).toBeCloseTo(1, 9);
  });

  it('the speed follows the keys with a short ramp, shift jogs', () => {
    expect(targetSpeed(false)).toBe(WALK_SPEED);
    expect(targetSpeed(true)).toBe(JOG_SPEED);
    let v = { x: 0, z: 0 };
    v = approachVelocity(v, { x: 0, z: WALK_SPEED }, 1 / 60);
    expect(v.z).toBeCloseTo(ACCEL / 60, 9);
    for (let i = 0; i < 30; i++) v = approachVelocity(v, { x: 0, z: WALK_SPEED }, 1 / 60);
    expect(v.z).toBe(WALK_SPEED);
    for (let i = 0; i < 30; i++) v = approachVelocity(v, { x: 0, z: 0 }, 1 / 60);
    expect(v).toEqual({ x: 0, z: 0 });
  });
});

describe('head bob and field of view', () => {
  it('bobs when walking, never when turned off, never standing, and more when jogging', () => {
    const bob = { phase: 0 };
    let maxWalk = 0;
    for (let i = 0; i < 200; i++)
      maxWalk = Math.max(maxWalk, Math.abs(headBob(bob, WALK_SPEED / 60, WALK_SPEED, true).y));
    expect(maxWalk).toBeGreaterThan(0.01);
    expect(maxWalk).toBeLessThan(0.05);
    expect(headBob({ phase: 0 }, 0, 0, true)).toEqual({ y: 0, x: 0 });
    expect(headBob({ phase: 0 }, 0.04, WALK_SPEED, false)).toEqual({ y: 0, x: 0 });
    let maxJog = 0;
    const jog = { phase: 0 };
    for (let i = 0; i < 200; i++)
      maxJog = Math.max(maxJog, Math.abs(headBob(jog, JOG_SPEED / 60, JOG_SPEED, true).y));
    expect(maxJog).toBeGreaterThan(maxWalk);
  });

  it('the view widens while jogging, never with reduced motion', () => {
    expect(fovTarget(75, false, false)).toBe(75);
    expect(fovTarget(75, true, false)).toBeGreaterThan(75);
    expect(fovTarget(75, true, true)).toBe(75);
    const next = easeToward(75, 78, 6, 1 / 60);
    expect(next).toBeGreaterThan(75);
    expect(next).toBeLessThan(78);
  });
});

describe('compass', () => {
  it('north is toward -z, east toward +x', () => {
    expect(compassDegrees(Math.PI)).toBeCloseTo(0, 6);
    expect(compassDegrees(Math.PI / 2)).toBeCloseTo(90, 6);
    expect(compassDegrees(0)).toBeCloseTo(180, 6);
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(92)).toBe('E');
    expect(compassPoint(359)).toBe('N');
    expect(compassPoint(225)).toBe('SW');
  });
});

describe('emotes', () => {
  it('the wheel has the four emotes in four directions and a dead zone in the middle', () => {
    expect(EMOTES.map((e) => e.id).sort()).toEqual(['dance', 'sit', 'thumbs', 'wave']);
    expect(wheelSlot(2, 3)).toBeNull();
    expect(wheelSlot(0, -80)).toBe(0);
    expect(wheelSlot(80, 4)).toBe(1);
    expect(wheelSlot(-3, 90)).toBe(2);
    expect(wheelSlot(-90, 0)).toBe(3);
    expect(emoteAtSlot(0)?.id).toBe('wave');
    expect(emoteAtSlot(null)).toBeNull();
    expect(emoteByKey('3')?.id).toBe('dance');
    expect(new Set(EMOTES.map((e) => e.slot)).size).toBe(4);
    expect(new Set(EMOTES.map((e) => e.key)).size).toBe(4);
  });
});

describe('the spring arm', () => {
  it('a wall pulls it in at once with a margin, and it never goes shorter than the minimum', () => {
    expect(resolveArm(ARM_LENGTH, null)).toBe(ARM_LENGTH);
    expect(resolveArm(ARM_LENGTH, 1.5)).toBeCloseTo(1.28, 9);
    expect(resolveArm(ARM_LENGTH, 0.2)).toBe(ARM_MIN);
    expect(resolveArm(1, 5)).toBe(1);
  });

  it('shortens instantly and lengthens gently (instantly with reduced motion)', () => {
    expect(easeArm(2, 1, 1 / 60)).toBe(1);
    const grown = easeArm(1, 2.6, 1 / 60);
    expect(grown).toBeGreaterThan(1);
    expect(grown).toBeLessThan(1.2);
    expect(easeArm(1, 2.6, 1 / 60, true)).toBe(2.6);
  });
});
