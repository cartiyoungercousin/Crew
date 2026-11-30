import { describe, expect, it } from 'vitest';
import { REST_LIGHT } from './cardMetal';
import { edgeLight, lightAt, restAngle, settle, tiltFor, type CardPose } from './cardSpin';

const run = (pose: CardPose, target: { rx: number; ry: number }, dt: number) => {
  let frames = 0;
  while (settle(pose, target, dt) && frames < 2000) frames++;
  return frames * dt;
};

describe('letting go of the card', () => {
  it('always comes to rest flat, front or back up', () => {
    for (const ry of [-700, -91, -20, 0, 34, 89, 91, 200, 1234])
      for (const vy of [-900, -40, 0, 40, 900]) expect(Math.abs(restAngle(ry, vy)) % 180).toBe(0);
  });

  it('a small drag goes back, a drag past the edge turns it over, a throw spins it, and never endlessly', () => {
    expect(restAngle(60, 0)).toBe(0);
    expect(restAngle(-60, 0)).toBe(0);
    expect(restAngle(110, 0)).toBe(180);
    expect(restAngle(30, 1200)).toBe(360);
    expect(restAngle(0, 1e6)).toBe(6 * 180);
  });
});

describe('settling', () => {
  it('arrives exactly, in about a second, and then reports that it is done', () => {
    const pose = { rx: 30, ry: 140, vx: 0, vy: 500 };
    expect(run(pose, { rx: 0, ry: 180 }, 1 / 60)).toBeLessThan(2);
    expect(pose).toEqual({ rx: 0, ry: 180, vx: 0, vy: 0 });
    expect(settle(pose, { rx: 0, ry: 180 }, 1 / 60)).toBe(false);
  });

  it('does not blow up on a slow frame', () => {
    const pose = { rx: 40, ry: -170, vx: 0, vy: -2000 };
    for (let i = 0; i < 40; i++) {
      settle(pose, { rx: 0, ry: 0 }, 0.034);
      expect(Math.abs(pose.ry)).toBeLessThan(500);
    }
  });
});

describe('light and lean', () => {
  it('a flat card is lit as the saved picture is, on either side', () => {
    for (const ry of [0, 180, -180, 360]) {
      expect(lightAt(0, ry).x).toBeCloseTo(REST_LIGHT.x);
      expect(lightAt(0, ry).y).toBeCloseTo(REST_LIGHT.y);
    }
  });

  it('turning it moves the lamp across, never past the edge of the scale', () => {
    expect(lightAt(0, 25).x).toBeGreaterThan(REST_LIGHT.x);
    expect(lightAt(0, -10).x).toBeLessThan(REST_LIGHT.x);
    for (let a = -400; a <= 400; a += 7) {
      const l = lightAt(a / 10, a);
      expect(Math.abs(l.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(l.y)).toBeLessThanOrEqual(1);
    }
  });

  it('the edge is brightest side on, and the card leans a little towards the pointer', () => {
    expect(edgeLight(90)).toBeCloseTo(1);
    expect(edgeLight(0)).toBeCloseTo(0.35);
    expect(tiltFor(0.5, 0.5).ry).toBeCloseTo(0);
    expect(tiltFor(1, 0).ry).toBeGreaterThan(0);
    expect(tiltFor(1, 0).rx).toBeGreaterThan(0);
    expect(Math.abs(tiltFor(9, -9).ry)).toBeLessThanOrEqual(10);
  });
});
