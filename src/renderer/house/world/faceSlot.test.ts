import { describe, expect, it } from 'vitest';
import { faceSlot } from './faceSlot';

const painted = new Set(['wallA', 'wainA', 'wallB', 'wainB']);

describe('faceSlot', () => {
  it('keeps a slot on the A face (+z)', () => {
    expect(faceSlot('wainA', 0.05, painted, new Set(['wallA', 'wainA', 'wallB']))).toBe('wainA');
  });

  it('gives the wainscot on the B face (-z) to wainB when the kit named it wainA', () => {
    expect(faceSlot('wainA', -0.05, painted, new Set(['wallA', 'wainA', 'wallB']))).toBe('wainB');
  });

  it('leaves a part alone when the B slot is already used, painted by no one, or not an A slot', () => {
    expect(faceSlot('wainA', -0.05, painted, new Set(['wainB']))).toBe('wainA');
    expect(faceSlot('wainA', -0.05, new Set(['wainA']), new Set())).toBe('wainA');
    expect(faceSlot('wallB', -0.05, painted, new Set())).toBe('wallB');
    expect(faceSlot(null, -0.05, painted, new Set())).toBeNull();
  });

  it('ignores a part on the wall line (z about 0): trim, posts', () => {
    expect(faceSlot('wallA', 0, painted, new Set())).toBe('wallA');
  });
});
