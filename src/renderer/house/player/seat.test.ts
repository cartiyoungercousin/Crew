import { describe, expect, it } from 'vitest';
import {
  SEATED_PROMPT,
  isSeated,
  lockLossStands,
  seatedKeyStands,
  standUpCandidates,
} from './seat';

describe('seated: the ways out', () => {
  it('knows which modes hold the player at a spot', () => {
    expect(isSeated('sit')).toBe(true);
    expect(isSeated('lie')).toBe(true);
    expect(isSeated('station')).toBe(true);
    expect(isSeated('walk')).toBe(false);
    expect(isSeated('glide')).toBe(false);
    expect(isSeated('cab')).toBe(false);
  });

  it('gets up on E, Esc, Space and every walking key, and on nothing else', () => {
    for (const k of [
      'e',
      'escape',
      ' ',
      'w',
      'a',
      's',
      'd',
      'arrowup',
      'arrowdown',
      'arrowleft',
      'arrowright',
    ])
      expect(seatedKeyStands(k), k).toBe(true);
    for (const k of ['q', 'tab', 'v', 'b', '1', 'shift', 'meta'])
      expect(seatedKeyStands(k), k).toBe(false);
  });

  it('gets up when Esc lets go of the mouse, not when the house or another app does', () => {
    expect(lockLossStands(true, false, true)).toBe(true);
    // a card or a panel opened (the house released the pointer)
    expect(lockLossStands(true, true, true)).toBe(false);
    // Cmd+Tab / Alt+Tab: the window lost focus
    expect(lockLossStands(true, false, false)).toBe(false);
    // walking: nothing to get up from
    expect(lockLossStands(false, false, true)).toBe(false);
  });

  it('says on screen how to get up', () => {
    expect(SEATED_PROMPT.key).toBe('E');
    expect(SEATED_PROMPT.text).toMatch(/walk/);
    expect(SEATED_PROMPT.text).toMatch(/Esc/);
  });
});

describe('seated: where the player stands up', () => {
  const feet = { x: 10, z: 10 };

  it('goes back where they walked up from first (always a place they can walk away from)', () => {
    const c = standUpCandidates('station', feet, Math.PI, { x: 12, z: 11.5 });
    expect(c[0]).toEqual({ x: 12, z: 11.5 });
  });

  it('at a station steps BACK from the thing played, never into it (the console pocket)', () => {
    // facing -z (yaw pi: the screen is at lower z)
    const [step] = standUpCandidates('station', feet, Math.PI, null);
    expect(step?.z).toBeCloseTo(10.75);
    expect(step?.x).toBeCloseTo(10);
  });

  it('from a chair or a bed steps out in front of it', () => {
    const [step] = standUpCandidates('sit', feet, Math.PI, null);
    expect(step?.z).toBeCloseTo(9.25);
    const [bed] = standUpCandidates('lie', feet, 0, null);
    expect(bed?.z).toBeCloseTo(10.75);
  });

  it('ends with where they are, so there is always somewhere to try', () => {
    const c = standUpCandidates('sit', feet, 0, { x: 1, z: 2 });
    expect(c).toHaveLength(3);
    expect(c[2]).toEqual(feet);
  });
});
