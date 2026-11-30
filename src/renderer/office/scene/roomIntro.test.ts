import { describe, expect, it } from 'vitest';
import {
  DARK_LEVEL,
  DESK_FIRST_AT,
  DESK_SLIDE_DISTANCE,
  DESK_STEP,
  ENTRANCE_FIRST_AT,
  LIGHTS_ON_AT,
  deskAt,
  desksDoneAt,
  introLights,
  introTimeoutSeconds,
} from './roomIntro';

describe('the empty-room intro timeline', () => {
  it('starts dark, flickers, and ends at full light', () => {
    expect(introLights(0)).toBe(DARK_LEVEL);
    expect(introLights(0.5)).toBe(DARK_LEVEL);
    expect(introLights(LIGHTS_ON_AT)).toBe(1);
    expect(introLights(10)).toBe(1);
    // two false starts: it goes up, drops back, goes up, drops back, then holds
    const samples = Array.from({ length: 80 }, (_, i) => introLights(0.65 + i * 0.01));
    let peaks = 0;
    for (let i = 2; i < samples.length; i++) {
      const up = samples[i - 1]! > samples[i - 2]!;
      const down = samples[i]! < samples[i - 1]!;
      if (up && down) peaks++;
    }
    expect(peaks).toBeGreaterThanOrEqual(2);
    for (const v of samples) {
      expect(v).toBeGreaterThanOrEqual(DARK_LEVEL);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('desks arrive one after another and slide to rest', () => {
    expect(deskAt(0, 0)).toEqual({ visible: false, offsetZ: DESK_SLIDE_DISTANCE, done: false });
    const mid = deskAt(DESK_FIRST_AT + 0.2, 0);
    expect(mid.visible).toBe(true);
    expect(mid.offsetZ).toBeGreaterThan(0);
    expect(mid.offsetZ).toBeLessThan(DESK_SLIDE_DISTANCE);
    expect(deskAt(DESK_FIRST_AT + 5, 0)).toEqual({ visible: true, offsetZ: 0, done: true });
    // the second desk waits for its turn
    expect(deskAt(DESK_FIRST_AT + DESK_STEP - 0.01, 1).visible).toBe(false);
    expect(deskAt(DESK_FIRST_AT + DESK_STEP + 0.01, 1).visible).toBe(true);
  });

  it('the slide never overshoots and only ever gets closer', () => {
    let last = Infinity;
    for (let t = DESK_FIRST_AT; t < DESK_FIRST_AT + 1; t += 0.02) {
      const { offsetZ } = deskAt(t, 0);
      expect(offsetZ).toBeGreaterThanOrEqual(0);
      expect(offsetZ).toBeLessThanOrEqual(last);
      last = offsetZ;
    }
  });

  it('a desk is in place before the character that belongs to it starts walking in', () => {
    // the director starts walk-ins ENTRANCE_FIRST_AT after the intro began, 0.9 s apart
    for (let k = 0; k < 8; k++) {
      const desk = deskAt(ENTRANCE_FIRST_AT + k * 0.9, k);
      expect(desk.visible, `desk ${k}`).toBe(true);
    }
  });

  it('knows when the last desk is home and gives up waiting for a crew that never sits', () => {
    expect(desksDoneAt(1)).toBeCloseTo(DESK_FIRST_AT + 0.7);
    expect(desksDoneAt(3)).toBeGreaterThan(desksDoneAt(2));
    expect(introTimeoutSeconds(3)).toBeGreaterThan(desksDoneAt(3));
  });
});
