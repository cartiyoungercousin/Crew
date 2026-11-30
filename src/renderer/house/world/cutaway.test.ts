import { describe, expect, it } from 'vitest';
import {
  CUT_SCALE,
  INNER_CUT_SCALE,
  cameraDirection,
  floorChoices,
  floorName,
  isCut,
  levelBrightness,
  levelVisible,
  pitOpen,
  roofsVisible,
  scaleAt,
  stepFocus,
} from './cutaway';

describe('floor culling', () => {
  it('shows the floors up to the focus, never the ones above, and the basement only on its own', () => {
    expect([-1, 0, 1, 2].map((l) => levelVisible(l, 1))).toEqual([false, true, true, false]);
    expect([-1, 0, 1].map((l) => levelVisible(l, -1))).toEqual([true, false, false]);
    expect([-1, 0, 1, 5].map((l) => levelVisible(l, 'all'))).toEqual([false, true, true, true]);
  });

  it('draws roofs only for the whole house and opens the pit only over the basement', () => {
    expect(roofsVisible('all')).toBe(true);
    expect(roofsVisible(2)).toBe(false);
    expect(pitOpen(-1)).toBe(true);
    expect(pitOpen(0)).toBe(false);
    expect(pitOpen('all')).toBe(false);
  });

  it('dims the floors below the focus', () => {
    expect(levelBrightness(2, 2)).toBe(1);
    expect(levelBrightness(1, 2)).toBeLessThan(1);
    expect(levelBrightness(0, 2)).toBeLessThan(levelBrightness(1, 2));
    expect(levelBrightness(0, 'all')).toBe(1);
  });
});

describe('the cutaway', () => {
  const ext = (nx: number, nz: number) => ({ exterior: true, nx, nz });
  const view = (yawIndex: number, wallMode: 'cutaway' | 'up' | 'down' = 'cutaway') => ({
    focus: 1 as const,
    yawIndex,
    wallMode,
  });

  it('cuts the outside walls that face the camera, in every one of the four orbit steps', () => {
    for (let i = 0; i < 4; i++) {
      const cam = cameraDirection(i);
      expect(Math.hypot(cam.x, cam.z)).toBeCloseTo(1, 9);
      expect(isCut(ext(cam.x, cam.z), 1, view(i))).toBe(true);
      expect(isCut(ext(-cam.x, -cam.z), 1, view(i))).toBe(false);
    }
  });

  it('always cuts interior walls of the focus level, and nothing on other levels', () => {
    const inner = { exterior: false, nx: 0, nz: 0 };
    expect(isCut(inner, 1, view(0))).toBe(true);
    expect(isCut(inner, 0, view(0))).toBe(false);
    expect(isCut(ext(1, 0), 2, view(0))).toBe(false);
  });

  it('walls up cuts nothing, walls down cuts everything, and the closed house is never cut', () => {
    expect(isCut(ext(1, 1), 1, view(0, 'up'))).toBe(false);
    expect(isCut(ext(-1, -1), 1, view(0, 'down'))).toBe(true);
    expect(isCut(ext(1, 1), 1, { focus: 'all', yawIndex: 0, wallMode: 'cutaway' })).toBe(false);
  });

  it('eases walls, windows and their low-wall twins between the two states', () => {
    expect(scaleAt('always', 0)).toBe(1);
    expect(scaleAt('always', 1)).toBeCloseTo(CUT_SCALE, 9);
    expect(scaleAt('fullOnly', 0)).toBe(1);
    expect(scaleAt('fullOnly', 1)).toBeLessThan(0.001);
    expect(scaleAt('cutOnly', 0)).toBeLessThan(0.001);
    expect(scaleAt('cutOnly', 1)).toBeCloseTo(CUT_SCALE, 9);
    expect(scaleAt(undefined, 0.5)).toBeCloseTo((1 + CUT_SCALE) / 2, 9);
  });

  it('cuts the walls inside the house lower than the outside walls, so a person seated behind one is seen', () => {
    expect(INNER_CUT_SCALE).toBeLessThan(CUT_SCALE);
    expect(scaleAt('always', 1, false)).toBeCloseTo(INNER_CUT_SCALE, 9);
    expect(scaleAt('cutOnly', 1, false)).toBeCloseTo(INNER_CUT_SCALE, 9);
    expect(scaleAt('always', 0, false)).toBe(1);
    // a seated person's shoulders are about 1.1 m up: an inside wall stays under that
    expect(INNER_CUT_SCALE * 3).toBeLessThan(0.9);
  });
});

describe('the floor strip', () => {
  const choices = floorChoices([-1, 0, 1, 2]);

  it('lists the closed house first, then the floors top down, with G for the ground floor', () => {
    expect(choices.map((c) => c.label)).toEqual(['All', '2', '1', 'G', 'B1']);
  });

  it('steps up and down with PageUp / PageDown and stops at the ends', () => {
    expect(stepFocus(0, choices, 1)).toBe(1);
    expect(stepFocus(0, choices, -1)).toBe(-1);
    expect(stepFocus(-1, choices, -1)).toBe(-1);
    expect(stepFocus('all', choices, 1)).toBe('all');
    expect(stepFocus(2, choices, 1)).toBe('all');
  });
});

describe('floor names', () => {
  it('names floors for the build switcher', () => {
    expect(floorName(0)).toBe('Ground floor');
    expect(floorName(2)).toBe('Floor 2');
    expect(floorName(-1)).toBe('Basement 1');
  });
});
