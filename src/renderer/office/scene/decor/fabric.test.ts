import { describe, expect, it } from 'vitest';
import { fingerprint, meanRgb, seamRatio } from '../themeDetail/pixels';
import { doormatPixels, rugWeavePixels } from './fabric';

describe('woven textures', () => {
  it('draws the rug weave pale and warm, so the theme colour reads as chosen', () => {
    const p = rugWeavePixels(128);
    const [r, g, b] = meanRgb(p);
    // close to the painted jacquard it replaced (normalised to 0.95 and flattened): a pale tile the
    // tint multiplies
    expect(r / 255).toBeGreaterThan(0.82);
    expect(r / 255).toBeLessThan(0.96);
    expect(r).toBeGreaterThan(b);
    expect(g).toBeGreaterThanOrEqual(b);
  });

  it('keeps the rug weave calm: no pixel far from the mean', () => {
    const p = rugWeavePixels(128);
    const [mean] = meanRgb(p);
    let worst = 0;
    for (let i = 0; i < p.data.length; i += 4) worst = Math.max(worst, Math.abs(p.data[i]! - mean));
    expect(worst / 255).toBeLessThan(0.2);
  });

  it('tiles the rug weave without a seam', () => {
    const p = rugWeavePixels(128);
    expect(seamRatio(p, 'x')).toBeLessThan(1.05);
    expect(seamRatio(p, 'y')).toBeLessThan(1.05);
  });

  it('draws the doormat with a darker border than its field, the same bytes every time', () => {
    const p = doormatPixels(80, 48);
    const at = (x: number, y: number): number => p.data[(y * p.w + x) * 4]!;
    let border = 0;
    let field = 0;
    for (let x = 10; x < 70; x++) {
      border += at(x, 2);
      field += at(x, 24);
    }
    expect(border).toBeLessThan(field);
    expect(fingerprint(doormatPixels(80, 48))).toBe(fingerprint(p));
  });
});
