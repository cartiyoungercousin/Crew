import { describe, expect, it } from 'vitest';
import { ANIM_STATES } from '@shared/character';
import { ExpressionBlender, ROLES, faceFor } from './expressions';

describe('faceFor', () => {
  it('has a face for every state, with weights between 0 and 1', () => {
    for (const state of ANIM_STATES) {
      const face = faceFor(state);
      expect(Object.keys(face).length, state).toBeGreaterThan(0);
      for (const w of Object.values(face)) {
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
      }
    }
  });

  it('happy on done, surprised on approval, sad on error, otherwise calm', () => {
    expect(faceFor('celebrate').happy).toBe(1);
    expect(faceFor('needsApproval').surprised).toBeGreaterThan(0.7);
    expect(faceFor('slump').sad).toBe(1);
    expect(faceFor('think').sad).toBeUndefined();
    expect(faceFor('type').happy).toBeUndefined();
  });
});

describe('ExpressionBlender', () => {
  it('eases toward the target instead of snapping', () => {
    const blender = new ExpressionBlender();
    blender.setTarget({ happy: 1 });
    blender.update(0.016);
    expect(blender.get('happy')).toBeGreaterThan(0);
    expect(blender.get('happy')).toBeLessThan(0.3);
    for (let i = 0; i < 60; i++) blender.update(0.016);
    expect(blender.get('happy')).toBe(1);
  });

  it('lets a smile linger a little longer than it takes to appear', () => {
    const rise = new ExpressionBlender();
    rise.setTarget({ happy: 1 });
    let up = 0;
    while (rise.get('happy') < 0.9 && up < 500) {
      rise.update(0.01);
      up++;
    }
    const fall = new ExpressionBlender();
    fall.setTarget({ happy: 1 });
    fall.snap();
    fall.setTarget({});
    let down = 0;
    while (fall.get('happy') > 0.1 && down < 500) {
      fall.update(0.01);
      down++;
    }
    expect(down).toBeGreaterThan(up);
  });

  it('snap jumps straight to the target, and every role ends at zero when the target is empty', () => {
    const blender = new ExpressionBlender();
    blender.setTarget({ sad: 0.6 });
    blender.snap();
    expect(blender.get('sad')).toBe(0.6);
    blender.setTarget({});
    for (let i = 0; i < 400; i++) blender.update(0.016);
    for (const role of ROLES) expect(blender.get(role)).toBe(0);
  });

  it('leaves less room for a blink when the face already has the eyes shut', () => {
    const blender = new ExpressionBlender();
    expect(blender.blinkRoom()).toBe(1);
    blender.setTarget({ happy: 1 });
    blender.snap();
    expect(blender.blinkRoom()).toBe(0);
    blender.setTarget({ relaxed: 0.3 });
    blender.snap();
    expect(blender.blinkRoom()).toBe(1);
  });
});
